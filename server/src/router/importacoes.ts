import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { router, protectedProcedure, superAdminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { empresas, impCustos, impDocumentos, impHistorico, impItens, impPagamentos, impProcessos, IMP_STATUS, users } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'
import { getConfigTexto, setConfig } from '../lib/configuracoes.js'
import { acessoImportacoes, creditosDaEmpresa, notificarImportacoes, prefixoDaEmpresa, usuariosImportacoes, type AcessoImportacoes } from '../lib/importacoesAcesso.js'
import {
  ATIVO,
  DOCUMENTOS,
  MODELOS_PAGAMENTO_PADRAO,
  resumoCondicao,
  type ModeloPagamento,
  PREFIXO_PADRAO,
  STATUS,
  alertaPagamento,
  alertasDoProcesso,
  atrasoDias,
  calcularCustos,
  fimFreeTime,
  hojeIso,
  leadTimeDias,
  lerCodigo,
  mensagemAprovacao,
  mensagemMarco,
  montarCodigo,
  somarDias,
  type Alerta,
  type ImpStatus,
} from '../lib/importacoesRegras.js'

// Importações 2.0 (João, 2026-12-07) — procedimento de 13 etapas do Grupo
// Odin dentro do CRM. Regras puras em lib/importacoesRegras.ts; acesso em
// lib/importacoesAcesso.ts; Excel em lib/importacoesPlanilhas.ts (rotas de
// upload em index.ts). Setor único do grupo: não filtra por empresa ativa.

type Tipo = 'operar' | 'aprovar' | 'ver'
function impProcedure(...algumaDe: Tipo[]) {
  return protectedProcedure.use(async ({ ctx, next }) => {
    const acesso = await acessoImportacoes(ctx.user)
    if (!algumaDe.some((t) => acesso[t])) throw new TRPCError({ code: 'FORBIDDEN', message: 'Você não tem permissão para essa ação de Importações.' })
    return next({ ctx: { ...ctx, acesso } })
  })
}

const dataZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
const numZ = z.number().finite().nullable().optional()
const txtZ = (max = 300) => z.string().max(max).nullable().optional()

const camposProcesso = z.object({
  empresaId: z.number().int().nullable().optional(),
  fornecedor: txtZ(),
  importador: txtZ(120),
  responsavelId: z.number().int().nullable().optional(),
  poPi: txtZ(120),
  numeroInvoice: txtZ(200),
  incoterm: z.enum(['EXW', 'FOB', 'CFR', 'CIF', 'DDP']).nullable().optional(),
  modal: z.enum(['maritimo', 'aereo', 'rodoviario']).optional(),
  valorFobUsd: numZ,
  condicaoPagamento: txtZ(200),
  prazoProducaoDias: z.number().int().min(0).max(1000).nullable().optional(),
  dataPedido: dataZ,
  etdPrevisto: dataZ,
  etdReal: dataZ,
  etaPrevisto: dataZ,
  etaReal: dataZ,
  dataRecebimento: dataZ,
  freeTimeDias: z.number().int().min(0).max(365).nullable().optional(),
  container: txtZ(200),
  bl: txtZ(120),
  navio: txtZ(120),
  portoOrigem: txtZ(120),
  portoDestino: txtZ(120),
  despachante: txtZ(200),
  numeroDi: txtZ(60),
  dataDi: dataZ,
  canal: z.enum(['verde', 'amarelo', 'vermelho', 'cinza']).nullable().optional(),
  observacoes: txtZ(4000),
})

const ROTULO_CAMPO: Record<string, string> = {
  empresaId: 'Empresa',
  fornecedor: 'Fornecedor',
  importador: 'Trading',
  responsavelId: 'Responsável',
  poPi: 'PO/PI',
  numeroInvoice: 'Invoice',
  incoterm: 'Incoterm',
  modal: 'Modal',
  valorFobUsd: 'Valor FOB',
  condicaoPagamento: 'Pagamento',
  prazoProducaoDias: 'Prazo de produção',
  dataPedido: 'Data do pedido',
  etdPrevisto: 'ETD previsto',
  etdReal: 'ETD real',
  etaPrevisto: 'ETA previsto',
  etaReal: 'ETA real',
  dataRecebimento: 'Recebimento',
  freeTimeDias: 'Free time',
  container: 'Container',
  bl: 'BL',
  navio: 'Navio',
  portoOrigem: 'Porto de origem',
  portoDestino: 'Porto de destino',
  despachante: 'Despachante',
  numeroDi: 'Nº DI',
  dataDi: 'Data da DI',
  canal: 'Canal',
  observacoes: 'Observações',
}

async function carregar(id: number) {
  const p = await db.query.impProcessos.findFirst({ where: and(eq(impProcessos.id, id), isNull(impProcessos.deletedAt)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Processo não encontrado' })
  return p
}

async function historico(processoId: number, userId: number | null, tipo: (typeof impHistorico.$inferInsert)['tipo'], texto: string | null, de?: string | null, para?: string | null) {
  await db.insert(impHistorico).values({ processoId, userId, tipo, texto, deStatus: de ?? null, paraStatus: para ?? null })
}

async function empresasMapa() {
  const lista = await db.select({ id: empresas.id, nome: empresas.nome, slug: empresas.slug }).from(empresas)
  return new Map(lista.map((e) => [e.id, e]))
}

async function proximaSequencia(prefixo: string, ano: number): Promise<number> {
  const r = await db
    .select({ max: sql<number>`coalesce(max(${impProcessos.sequencia}), 0)` })
    .from(impProcessos)
    .where(and(eq(impProcessos.prefixo, prefixo), eq(impProcessos.ano, ano)))
  return Number(r[0]?.max ?? 0) + 1
}

// Tudo que a lista/painel precisa de cada processo, calculado de uma vez.
async function montarResumos(ids?: number[]) {
  const procs = await db
    .select()
    .from(impProcessos)
    .where(ids ? and(isNull(impProcessos.deletedAt), inArray(impProcessos.id, ids)) : isNull(impProcessos.deletedAt))
    .orderBy(desc(impProcessos.id))
  const pids = procs.map((p) => p.id)
  const [itens, pags, custos, docs, emps, pessoas] = await Promise.all([
    pids.length ? db.select().from(impItens).where(inArray(impItens.processoId, pids)) : [],
    pids.length ? db.select().from(impPagamentos).where(inArray(impPagamentos.processoId, pids)) : [],
    pids.length ? db.select().from(impCustos).where(inArray(impCustos.processoId, pids)) : [],
    pids.length ? db.select({ processoId: impDocumentos.processoId, tipo: impDocumentos.tipo }).from(impDocumentos).where(inArray(impDocumentos.processoId, pids)) : [],
    empresasMapa(),
    db.select({ id: users.id, name: users.name }).from(users),
  ])
  const nomePessoa = new Map(pessoas.map((u) => [u.id, u.name]))
  const hoje = hojeIso()
  const creditosCache = new Map<string, Awaited<ReturnType<typeof creditosDaEmpresa>>>()
  const out = []
  for (const p of procs) {
    const its = itens.filter((i) => i.processoId === p.id)
    const pg = pags.filter((x) => x.processoId === p.id)
    const cu = custos.find((c) => c.processoId === p.id) ?? null
    const dc = docs.filter((d) => d.processoId === p.id)
    const emp = p.empresaId ? emps.get(p.empresaId) : null
    const slug = emp?.slug ?? null
    if (!creditosCache.has(slug ?? '')) creditosCache.set(slug ?? '', await creditosDaEmpresa(slug))
    const calc = calcularCustos({ incoterm: p.incoterm, valorFobUsd: p.valorFobUsd, itens: its, custos: cu, creditos: creditosCache.get(slug ?? '')! })
    const tiposDoc = new Set(dc.map((d) => d.tipo))
    const docsFaltando = DOCUMENTOS.filter((d) => !d.opcional && !tiposDoc.has(d.id)).map((d) => d.rotulo)
    const pendencias: string[] = []
    if (pg.some((x) => !x.pago)) pendencias.push('pagamentos em aberto')
    if (!calc.pronto) pendencias.push('custos')
    if (docsFaltando.length) pendencias.push(`${docsFaltando.length} documento(s)`)
    const alertas: Alerta[] = alertasDoProcesso({ ...p, custosLancados: calc.pronto, pendenciasEncerramento: pendencias }, hoje)
    for (const x of pg) {
      const a = alertaPagamento(x, hoje)
      if (a) alertas.push({ ...a, chave: `${a.chave}_${x.id}`, texto: `${a.texto}: ${x.rotulo ?? (x.tipo === 'sinal' ? 'sinal' : x.tipo === 'saldo' ? 'saldo' : 'pagamento')} ${x.moeda === 'USD' ? 'US$' : 'R$'} ${x.valor.toLocaleString('pt-BR')}` })
    }
    out.push({
      id: p.id,
      codigo: p.codigo,
      empresaId: p.empresaId,
      empresa: emp?.nome ?? 'Várias empresas',
      empresaSlug: slug,
      fornecedor: p.fornecedor,
      importador: p.importador,
      status: p.status,
      statusDesde: p.statusDesde,
      responsavelId: p.responsavelId,
      responsavel: p.responsavelId ? (nomePessoa.get(p.responsavelId) ?? null) : null,
      incoterm: p.incoterm,
      modal: p.modal,
      valorFobUsd: p.valorFobUsd,
      mercadoriaUsd: calc.mercadoriaUsd,
      dataPedido: p.dataPedido,
      etdPrevisto: p.etdPrevisto,
      etdReal: p.etdReal,
      etaPrevisto: p.etaPrevisto,
      etaReal: p.etaReal,
      fimFreeTime: fimFreeTime(p),
      atrasoDias: atrasoDias(p, hoje),
      leadTimeDias: leadTimeDias(p),
      container: p.container,
      bl: p.bl,
      numeroInvoice: p.numeroInvoice,
      poPi: p.poPi,
      itens: its.filter((i) => !i.eFrete).length,
      fator: calc.pronto ? calc.fator : null,
      pagamentos: pg.map((x) => ({ id: x.id, tipo: x.tipo, moeda: x.moeda, valor: x.valor, vencimento: x.vencimento, pago: x.pago })),
      docsFaltando,
      alertas,
      aprovadoEm: p.aprovadoEm,
      ajustePedido: p.ajustePedido,
      updatedAt: p.updatedAt,
    })
  }
  return out
}

function msgDoProcesso(p: Awaited<ReturnType<typeof montarResumos>>[number], resumoItens: string, condicao: string | null, prazo: number | null) {
  return {
    codigo: p.codigo,
    empresa: p.empresaId ? p.empresa : null,
    fornecedor: p.fornecedor,
    valorFobUsd: p.mercadoriaUsd || p.valorFobUsd,
    condicaoPagamento: condicao,
    prazoProducaoDias: prazo,
    etdPrevisto: p.etdPrevisto,
    etdReal: p.etdReal,
    etaPrevisto: p.etaPrevisto,
    container: p.container,
    freeTimeFim: p.fimFreeTime,
    fator: p.fator,
    resumoItens,
  }
}

// Quem aprova: quem tem 'importacoes_aprovar'; se ninguém tiver ainda, os
// administradores gerais (pra aprovação nunca ficar sem aviso).
async function aprovadores() {
  const ids = await usuariosImportacoes('importacoes_aprovar')
  if (ids.length) return ids
  return (await db.select({ id: users.id }).from(users).where(and(eq(users.superAdmin, true), eq(users.isActive, true)))).map((u) => u.id)
}

async function mudarStatus(p: typeof impProcessos.$inferSelect, para: ImpStatus, acesso: AcessoImportacoes, texto?: string | null, extra?: Partial<typeof impProcessos.$inferInsert>) {
  if (p.status === para && !extra) return
  const agora = agoraSqlite()
  const hoje = hojeIso()
  const set: Partial<typeof impProcessos.$inferInsert> = { status: para, statusDesde: agora, updatedAt: agora, ...extra }
  if (para === 'enviado_fornecedor' && !p.dataPedido) set.dataPedido = hoje
  if (para === 'recebido' && !p.dataRecebimento) set.dataRecebimento = hoje
  if (para === 'producao') set.producaoAtualizadaEm = agora
  await db.update(impProcessos).set(set).where(eq(impProcessos.id, p.id))
  await historico(p.id, acesso.userId, 'status', texto ?? null, p.status, para)
  const quem = await usuariosImportacoes('todos')
  if (para === 'aguardando_aprovacao')
    await notificarImportacoes(await aprovadores(), `📦 ${p.codigo} aguarda sua aprovação`, `${p.fornecedor ?? 'Fornecedor a confirmar'} — abra Importações 2.0 para aprovar ou pedir ajuste.`, acesso.userId)
  else if (['proforma_pi', 'embarcado', 'no_porto', 'recebido', 'cancelado'].includes(para))
    await notificarImportacoes([...quem, p.responsavelId], `📦 ${p.codigo}: ${STATUS[para].rotulo}`, texto || STATUS[para].significa, acesso.userId)
}

export const importacoesRouter = router({
  meuAcesso: protectedProcedure.query(({ ctx }) => acessoImportacoes(ctx.user)),

  // Quem pode ser responsável + empresas (formulários)
  apoio: impProcedure('ver').query(async () => {
    const ids = new Set(await usuariosImportacoes('todos'))
    const supers = await db.select({ id: users.id }).from(users).where(and(eq(users.superAdmin, true), eq(users.isActive, true)))
    for (const s of supers) ids.add(s.id)
    const pessoas = ids.size ? await db.select({ id: users.id, nome: users.name }).from(users).where(inArray(users.id, [...ids])) : []
    const emps = await db.select({ id: empresas.id, nome: empresas.nome, slug: empresas.slug }).from(empresas)
    const prefixos: Record<string, string> = {}
    for (const e of [...emps.map((e) => e.slug), 'varias']) prefixos[e] = await prefixoDaEmpresa(e === 'varias' ? null : e)
    return { pessoas: pessoas.sort((a, b) => a.nome.localeCompare(b.nome)), empresas: emps, prefixos }
  }),

  config: impProcedure('ver').query(async () => {
    const emps = await db.select({ id: empresas.id, nome: empresas.nome, slug: empresas.slug }).from(empresas)
    const linhas = []
    for (const e of [...emps, { id: 0, nome: 'Várias empresas', slug: 'varias' }])
      linhas.push({ ...e, prefixo: await prefixoDaEmpresa(e.slug === 'varias' ? null : e.slug), creditos: await creditosDaEmpresa(e.slug === 'varias' ? null : e.slug) })
    return linhas
  }),

  salvarConfig: superAdminProcedure
    .input(z.object({ slug: z.string().max(60), prefixo: z.string().regex(/^[A-Za-z]{2,6}$/), creditos: z.object({ ipi: z.boolean(), pis: z.boolean(), cofins: z.boolean(), icms: z.boolean() }) }))
    .mutation(async ({ input }) => {
      await setConfig(`importacoes_prefixo_${input.slug}`, input.prefixo.toUpperCase())
      await setConfig(`importacoes_creditos_${input.slug}`, JSON.stringify(input.creditos))
      return { ok: true }
    }),

  listar: impProcedure('ver').query(() => montarResumos()),

  // Painel do dono (a aba Resumo da planilha) + resumo semanal pronto.
  painel: impProcedure('ver').query(async () => {
    const todos = await montarResumos()
    const ativos = todos.filter((p) => ATIVO(p.status as ImpStatus))
    const hoje = hojeIso()
    const em14 = somarDias(hoje, 14)
    const em7 = somarDias(hoje, 7)
    const transito = ativos.filter((p) => p.status === 'embarcado' || p.status === 'em_transito')
    const pagamentosAbertos = ativos.flatMap((p) => p.pagamentos.filter((x) => !x.pago && x.vencimento).map((x) => ({ ...x, codigo: p.codigo, processoId: p.id })))
    const somaUsd = (l: { moeda: string; valor: number }[]) => l.filter((x) => x.moeda === 'USD').reduce((s, x) => s + x.valor, 0)
    const somaBrl = (l: { moeda: string; valor: number }[]) => l.filter((x) => x.moeda === 'BRL').reduce((s, x) => s + x.valor, 0)
    const vencidos = pagamentosAbertos.filter((x) => x.vencimento! < hoje)
    const semana = pagamentosAbertos.filter((x) => x.vencimento! >= hoje && x.vencimento! <= em7)
    const chegando = ativos.filter((p) => !p.etaReal && p.etaPrevisto && p.etaPrevisto <= em14).sort((a, b) => a.etaPrevisto!.localeCompare(b.etaPrevisto!))
    const leads = todos.map((p) => p.leadTimeDias).filter((x): x is number => x != null)
    const porEmpresa = new Map<string, { empresa: string; ativos: number; transitoUsd: number; atrasados: number }>()
    for (const p of ativos) {
      const e = porEmpresa.get(p.empresa) ?? { empresa: p.empresa, ativos: 0, transitoUsd: 0, atrasados: 0 }
      e.ativos++
      if (p.status === 'embarcado' || p.status === 'em_transito') e.transitoUsd += p.mercadoriaUsd || 0
      if ((p.atrasoDias ?? 0) > 0 && !p.etaReal) e.atrasados++
      porEmpresa.set(p.empresa, e)
    }
    const aguardando = ativos.filter((p) => p.status === 'aguardando_aprovacao')
    const comAlerta = todos.filter((p) => p.alertas.some((a) => a.nivel !== 'info'))
    const usdTxt = (n: number) => `US$ ${n.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`
    const dd = (d: string) => d.split('-').reverse().join('/').slice(0, 5)
    const resumoSemanal = [
      `IMPORTAÇÕES — semana de ${dd(hoje)}`,
      `Aguardando sua aprovação: ${aguardando.length}${aguardando.length ? ` (${aguardando.map((p) => p.codigo).join(', ')})` : ''}`,
      `Em produção: ${ativos.filter((p) => p.status === 'producao' || p.status === 'inspecao').length}`,
      `Em trânsito: ${transito.length} — ${usdTxt(transito.reduce((s, p) => s + (p.mercadoriaUsd || 0), 0))}`,
      `Chegam nas próximas 2 semanas: ${chegando.length ? chegando.map((p) => `${p.codigo} (${dd(p.etaPrevisto!)})`).join(', ') : 'nenhum'}`,
      `Pagamentos da semana: ${usdTxt(somaUsd(semana))}${somaBrl(semana) ? ` + R$ ${somaBrl(semana).toLocaleString('pt-BR')}` : ''}`,
      `Alertas: ${comAlerta.length ? comAlerta.map((p) => `${p.codigo} — ${p.alertas.filter((a) => a.nivel !== 'info')[0].texto}`).join('; ') : 'nenhum'}`,
    ].join('\n')
    return {
      totais: {
        aguardandoAprovacao: aguardando.length,
        ativos: ativos.length,
        emTransito: transito.length,
        valorTransitoUsd: transito.reduce((s, p) => s + (p.mercadoriaUsd || 0), 0),
        comAlerta: comAlerta.length,
        vencidosUsd: somaUsd(vencidos),
        vencidosBrl: somaBrl(vencidos),
        semanaUsd: somaUsd(semana),
        semanaBrl: somaBrl(semana),
        leadTimeMedio: leads.length ? Math.round(leads.reduce((s, x) => s + x, 0) / leads.length) : null,
        recebidos: todos.filter((p) => p.status === 'recebido').length,
      },
      aguardando: aguardando.map((p) => ({ id: p.id, codigo: p.codigo, empresa: p.empresa, fornecedor: p.fornecedor, valorUsd: p.mercadoriaUsd, desde: p.statusDesde })),
      alertas: comAlerta.flatMap((p) => p.alertas.filter((a) => a.nivel !== 'info').map((a) => ({ ...a, processoId: p.id, codigo: p.codigo, empresa: p.empresa }))),
      chegando: chegando.map((p) => ({ id: p.id, codigo: p.codigo, empresa: p.empresa, etaPrevisto: p.etaPrevisto, container: p.container, status: p.status })),
      pagamentos: [...vencidos, ...semana].sort((a, b) => a.vencimento!.localeCompare(b.vencimento!)),
      porEmpresa: [...porEmpresa.values()].sort((a, b) => b.ativos - a.ativos),
      resumoSemanal,
    }
  }),

  detalhe: impProcedure('ver')
    .input(z.object({ id: z.number().int() }))
    .query(async ({ input }) => {
      const p = await carregar(input.id)
      const [resumo] = await montarResumos([p.id])
      const itens = await db.select().from(impItens).where(eq(impItens.processoId, p.id)).orderBy(impItens.ordem, impItens.id)
      const pagamentos = await db.select().from(impPagamentos).where(eq(impPagamentos.processoId, p.id)).orderBy(impPagamentos.ordem, impPagamentos.vencimento, impPagamentos.id)
      const custos = (await db.query.impCustos.findFirst({ where: eq(impCustos.processoId, p.id) })) ?? null
      const docs = await db.select().from(impDocumentos).where(eq(impDocumentos.processoId, p.id)).orderBy(desc(impDocumentos.id))
      const hist = await db
        .select({ h: impHistorico, nome: users.name })
        .from(impHistorico)
        .leftJoin(users, eq(users.id, impHistorico.userId))
        .where(eq(impHistorico.processoId, p.id))
        .orderBy(desc(impHistorico.id))
      const emps = await empresasMapa()
      const nomesEmp = (id: number | null) => (id ? (emps.get(id)?.nome ?? null) : null)
      const creditos = await creditosDaEmpresa(p.empresaId ? (emps.get(p.empresaId)?.slug ?? null) : null)
      const calc = calcularCustos({ incoterm: p.incoterm, valorFobUsd: p.valorFobUsd, itens, custos, creditos })
      const hoje = hojeIso()
      const resumoItens = itens.length
        ? `${itens.length} item(ns): ${itens
            .slice(0, 3)
            .map((i) => `${i.quantidade}× ${i.descricao}`)
            .join('; ')}${itens.length > 3 ? '…' : ''}`
        : ''
      const msg = msgDoProcesso(resumo, resumoItens, p.condicaoPagamento, p.prazoProducaoDias)
      // 1ª parcela do fornecedor paga (sinal)
      const sinal = pagamentos.find((x) => (x.tipo === 'sinal' || x.tipo === 'parcela') && x.pago)
      return {
        processo: p,
        resumo,
        itens: itens.map((i) => ({ ...i, empresa: nomesEmp(i.empresaId), calc: calc.pronto ? calc.porItem.find((c) => c.id === i.id) ?? null : null })),
        pagamentos: pagamentos.map((x) => ({ ...x, valorBrl: x.moeda === 'BRL' ? x.valor : x.cambio ? x.valor * x.cambio : null, alerta: alertaPagamento(x, hoje) })),
        custos,
        creditos,
        calc,
        documentos: docs,
        checklist: DOCUMENTOS.map((d) => ({ ...d, arquivos: docs.filter((x) => x.tipo === d.id).length })),
        historico: hist.map(({ h, nome }) => ({ ...h, userNome: nome ?? 'Sistema' })),
        mensagens: {
          aprovacao: mensagemAprovacao(msg),
          pi: mensagemMarco('pi', msg),
          sinal: mensagemMarco('sinal', msg, { valorSinal: sinal?.valor ?? null, cambioSinal: sinal?.cambio ?? null }),
          embarque: mensagemMarco('embarque', msg),
          porto: mensagemMarco('porto', msg),
          recebido: mensagemMarco('recebido', msg),
        },
      }
    }),

  proximoCodigo: impProcedure('operar')
    .input(z.object({ empresaId: z.number().int().nullable() }))
    .query(async ({ input }) => {
      const emp = input.empresaId ? await db.query.empresas.findFirst({ where: eq(empresas.id, input.empresaId) }) : null
      const prefixo = await prefixoDaEmpresa(emp?.slug ?? null)
      const ano = Number(hojeIso().slice(0, 4))
      return montarCodigo(prefixo, await proximaSequencia(prefixo, ano), ano)
    }),

  criar: impProcedure('operar')
    .input(camposProcesso.extend({ codigo: z.string().max(30).optional(), status: z.enum(IMP_STATUS).optional() }))
    .mutation(async ({ ctx, input }) => {
      const { codigo: codigoManual, status, ...campos } = input
      const emp = campos.empresaId ? await db.query.empresas.findFirst({ where: eq(empresas.id, campos.empresaId) }) : null
      let prefixo: string
      let sequencia: number
      let ano: number
      if (codigoManual?.trim()) {
        const partes = lerCodigo(codigoManual)
        if (!partes) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Código inválido. Use o formato ODIN 017.26.' })
        ;({ prefixo, sequencia, ano } = partes)
      } else {
        prefixo = await prefixoDaEmpresa(emp?.slug ?? null)
        ano = Number(hojeIso().slice(0, 4))
        sequencia = await proximaSequencia(prefixo, ano)
      }
      const codigo = montarCodigo(prefixo, sequencia, ano)
      const existe = await db.query.impProcessos.findFirst({ where: eq(impProcessos.codigo, codigo) })
      if (existe) throw new TRPCError({ code: 'CONFLICT', message: `Já existe o processo ${codigo}.` })
      const ins = await db
        .insert(impProcessos)
        .values({ ...campos, codigo, prefixo, sequencia, ano, status: status ?? 'em_preparacao', responsavelId: campos.responsavelId ?? ctx.user.id, criadoPor: ctx.user.id })
      const id = Number(ins.lastInsertRowid)
      await historico(id, ctx.user.id, 'status', 'Processo registrado', null, status ?? 'em_preparacao')
      return { id, codigo }
    }),

  editar: impProcedure('operar')
    .input(z.object({ id: z.number().int(), campos: camposProcesso }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      const mudou: string[] = []
      for (const [k, val] of Object.entries(input.campos)) {
        if (val === undefined) continue
        const antes = (p as Record<string, unknown>)[k]
        if ((antes ?? null) !== (val ?? null)) mudou.push(ROTULO_CAMPO[k] ?? k)
      }
      if (!mudou.length) return { ok: true }
      const set: Partial<typeof impProcessos.$inferInsert> = { ...input.campos, updatedAt: agoraSqlite() }
      if (p.status === 'producao' && input.campos.etdPrevisto !== undefined && input.campos.etdPrevisto !== p.etdPrevisto) set.producaoAtualizadaEm = agoraSqlite()
      await db.update(impProcessos).set(set).where(eq(impProcessos.id, p.id))
      await historico(p.id, ctx.user.id, 'edicao', `Alterou: ${mudou.join(', ')}`)
      return { ok: true }
    }),

  mudarStatus: impProcedure('operar')
    .input(z.object({ id: z.number().int(), para: z.enum(IMP_STATUS), texto: z.string().max(1000).nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      if (input.para === 'aprovado' && !ctx.acesso.aprovar) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só o dono (permissão de aprovar) aprova o pedido.' })
      if (input.para === 'cancelado' && !input.texto?.trim()) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Diga o motivo do cancelamento.' })
      await mudarStatus(p, input.para, ctx.acesso, input.texto, input.para === 'cancelado' ? { motivoCancelamento: input.texto } : undefined)
      return { ok: true }
    }),

  aprovar: impProcedure('aprovar')
    .input(z.object({ id: z.number().int(), observacao: z.string().max(1000).nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      if (p.status !== 'aguardando_aprovacao') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse processo não está aguardando aprovação.' })
      await mudarStatus(p, 'aprovado', ctx.acesso, input.observacao ? `Aprovado: ${input.observacao}` : 'Aprovado', { aprovadoPor: ctx.user.id, aprovadoEm: agoraSqlite(), ajustePedido: null })
      await historico(p.id, ctx.user.id, 'aprovacao', input.observacao ? `APROVADO — ${input.observacao}` : 'APROVADO')
      await notificarImportacoes([...(await usuariosImportacoes('importacoes')), p.responsavelId], `✅ ${p.codigo} aprovado`, 'Enviar ao agente na China, com o código do processo, e pedir a PI.', ctx.user.id)
      return { ok: true }
    }),

  pedirAjuste: impProcedure('aprovar')
    .input(z.object({ id: z.number().int(), texto: z.string().min(2).max(2000) }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      await mudarStatus(p, 'em_preparacao', ctx.acesso, `Ajuste pedido: ${input.texto}`, { ajustePedido: input.texto })
      await historico(p.id, ctx.user.id, 'aprovacao', `PEDIU AJUSTE — ${input.texto}`)
      await notificarImportacoes([...(await usuariosImportacoes('importacoes')), p.responsavelId], `✏️ ${p.codigo}: o dono pediu ajuste`, input.texto, ctx.user.id)
      return { ok: true }
    }),

  atualizeiProducao: impProcedure('operar')
    .input(z.object({ id: z.number().int(), texto: z.string().max(1000).nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      await db.update(impProcessos).set({ producaoAtualizadaEm: agoraSqlite(), updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      await historico(p.id, ctx.user.id, 'comentario', `Atualização da produção${input.texto ? `: ${input.texto}` : ''}`)
      return { ok: true }
    }),

  comentar: impProcedure('operar', 'aprovar')
    .input(z.object({ id: z.number().int(), texto: z.string().min(1).max(2000) }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      await historico(p.id, ctx.user.id, 'comentario', input.texto)
      return { ok: true }
    }),

  excluir: impProcedure('operar')
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.id)
      if (!ctx.acesso.superAdmin && p.status !== 'em_preparacao' && p.status !== 'cancelado')
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Só dá pra excluir processo em preparação ou cancelado. Para os outros, use Cancelar.' })
      await db.update(impProcessos).set({ deletedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      return { ok: true }
    }),

  // ── Itens ──
  salvarItem: impProcedure('operar')
    .input(
      z.object({
        processoId: z.number().int(),
        id: z.number().int().optional(),
        empresaId: z.number().int().nullable().optional(),
        codigo: txtZ(80),
        codigoSap: txtZ(80),
        descricao: z.string().min(1).max(500),
        ncm: txtZ(20),
        quantidade: z.number().finite().min(0),
        precoUnitUsd: z.number().finite().min(0),
        custoEstimadoUnit: numZ,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.processoId)
      const { id, processoId, ...campos } = input
      if (id) await db.update(impItens).set(campos).where(and(eq(impItens.id, id), eq(impItens.processoId, processoId)))
      else await db.insert(impItens).values({ ...campos, processoId, empresaId: campos.empresaId ?? p.empresaId, ordem: 9999 })
      await db.update(impProcessos).set({ updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      await historico(p.id, ctx.user.id, 'itens', `${id ? 'Editou' : 'Incluiu'} item: ${input.descricao}`)
      return { ok: true }
    }),

  excluirItem: impProcedure('operar')
    .input(z.object({ processoId: z.number().int(), id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const it = await db.query.impItens.findFirst({ where: and(eq(impItens.id, input.id), eq(impItens.processoId, input.processoId)) })
      if (!it) return { ok: true }
      await db.delete(impItens).where(eq(impItens.id, it.id))
      await historico(input.processoId, ctx.user.id, 'itens', `Excluiu item: ${it.descricao}`)
      return { ok: true }
    }),

  // Para "Importar invoices": acha o processo de cada nº de invoice (a coluna
  // Invoice da planilha de processos pode ter "MST20260910 / MST20260911").
  casarInvoices: impProcedure('operar')
    .input(z.object({ numeros: z.array(z.string().max(80)).max(100) }))
    .query(async ({ input }) => {
      const procs = await db
        .select({ id: impProcessos.id, codigo: impProcessos.codigo, numeroInvoice: impProcessos.numeroInvoice, poPi: impProcessos.poPi, empresaId: impProcessos.empresaId, status: impProcessos.status })
        .from(impProcessos)
        .where(isNull(impProcessos.deletedAt))
      const tokens = (t: string | null) => (t ?? '').toUpperCase().split(/[\s\/;,|]+/).filter(Boolean)
      const jaTem = input.numeros.length
        ? await db.select({ processoId: impItens.processoId, invoice: impItens.invoice, n: sql<number>`count(*)` }).from(impItens).where(inArray(impItens.invoice, input.numeros)).groupBy(impItens.processoId, impItens.invoice)
        : []
      return input.numeros.map((num) => {
        const n = num.toUpperCase().replace(/\s+/g, '')
        const achados = procs.filter((p) => tokens(p.numeroInvoice).includes(n) || tokens(p.poPi).includes(n))
        return {
          numero: num,
          processos: achados.map((p) => ({ id: p.id, codigo: p.codigo, status: p.status, itensDessaInvoice: jaTem.find((j) => j.processoId === p.id && j.invoice === num)?.n ?? 0 })),
        }
      })
    }),

  // Itens lidos do Excel (rota /upload/importacao-planilha) → grava. Serve
  // pra 1 invoice dentro do processo e pra várias de uma vez (Importar invoices).
  importarInvoices: impProcedure('operar')
    .input(
      z.object({
        invoices: z
          .array(
            z.object({
              processoId: z.number().int(),
              // nº da invoice: reimportar a mesma troca só os itens dela
              invoice: z.string().max(80).nullable(),
              substituir: z.enum(['invoice', 'tudo', 'nada']),
              nomeArquivo: z.string().max(200).optional(),
              preencher: z
                .object({
                  numeroInvoice: z.string().max(200).nullable(),
                  fornecedor: z.string().max(300).nullable(),
                  empresaSlug: z.string().max(60).nullable(),
                  incoterm: z.enum(['EXW', 'FOB', 'CFR', 'CIF', 'DDP']).nullable(),
                  condicaoPagamento: z.string().max(200).nullable(),
                  portoOrigem: z.string().max(120).nullable(),
                  portoDestino: z.string().max(120).nullable(),
                  modal: z.enum(['maritimo', 'aereo']).nullable(),
                })
                .optional(),
              itens: z
                .array(
                  z.object({
                    codigo: z.string().max(80).nullable(),
                    codigoSap: z.string().max(80).nullable(),
                    descricao: z.string().min(1).max(500),
                    ncm: z.string().max(20).nullable(),
                    quantidade: z.number().finite().min(0),
                    precoUnitUsd: z.number().finite().min(0),
                    custoEstimadoUnit: z.number().finite().nullable(),
                    eFrete: z.boolean().optional(),
                  })
                )
                .min(1)
                .max(3000),
            })
          )
          .min(1)
          .max(100),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const emps = await db.select({ id: empresas.id, slug: empresas.slug }).from(empresas)
      const feitos: { codigo: string; invoice: string | null; itens: number; preenchidos: string[] }[] = []
      for (const inv of input.invoices) {
        const p = await carregar(inv.processoId)
        if (inv.substituir === 'tudo') await db.delete(impItens).where(eq(impItens.processoId, p.id))
        else if (inv.substituir === 'invoice' && inv.invoice) await db.delete(impItens).where(and(eq(impItens.processoId, p.id), eq(impItens.invoice, inv.invoice)))
        const base = Number((await db.select({ n: sql<number>`coalesce(max(${impItens.ordem}), -1)` }).from(impItens).where(eq(impItens.processoId, p.id)))[0].n) + 1
        for (let i = 0; i < inv.itens.length; i += 200)
          await db.insert(impItens).values(inv.itens.slice(i, i + 200).map((it, j) => ({ ...it, eFrete: !!it.eFrete, invoice: inv.invoice, processoId: p.id, empresaId: p.empresaId, ordem: base + i + j })))
        // Dados da invoice só entram em campo vazio — nunca sobrescreve.
        const set: Partial<typeof impProcessos.$inferInsert> = {}
        const preenchidos: string[] = []
        const pr = inv.preencher
        if (pr) {
          const vazio = (k: keyof typeof p) => p[k] == null || p[k] === ''
          const por = <K extends keyof typeof set>(k: K, valor: (typeof set)[K] | null | undefined, rotulo: string) => {
            if (valor != null && valor !== '' && vazio(k as keyof typeof p)) {
              set[k] = valor
              preenchidos.push(rotulo)
            }
          }
          por('numeroInvoice', pr.numeroInvoice, 'invoice')
          por('fornecedor', pr.fornecedor, 'fornecedor')
          por('empresaId', emps.find((e) => e.slug === pr.empresaSlug)?.id ?? null, 'empresa')
          por('incoterm', pr.incoterm, 'Incoterm')
          por('condicaoPagamento', pr.condicaoPagamento, 'pagamento')
          por('portoOrigem', pr.portoOrigem, 'porto de origem')
          por('portoDestino', pr.portoDestino, 'porto de destino')
          if (pr.modal === 'aereo' && p.modal !== 'aereo') {
            set.modal = 'aereo'
            preenchidos.push('modal aéreo')
          }
        }
        await db.update(impProcessos).set({ ...set, updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
        const produtos = inv.itens.filter((i) => !i.eFrete).length
        const frete = inv.itens.filter((i) => i.eFrete).reduce((s, i) => s + i.quantidade * i.precoUnitUsd, 0)
        await historico(
          p.id,
          ctx.user.id,
          'itens',
          `Importou ${produtos} item(ns)${inv.invoice ? ` da invoice ${inv.invoice}` : ''}${inv.nomeArquivo ? ` ("${inv.nomeArquivo}")` : ''}${frete ? ` + frete/seguro US$ ${frete.toLocaleString('pt-BR')}` : ''}${preenchidos.length ? `. Preencheu: ${preenchidos.join(', ')}` : ''}`
        )
        feitos.push({ codigo: p.codigo, invoice: inv.invoice, itens: produtos, preenchidos })
      }
      return { ok: true, feitos }
    }),

  // ── Pagamentos ──
  salvarPagamento: impProcedure('operar')
    .input(
      z.object({
        processoId: z.number().int(),
        id: z.number().int().optional(),
        tipo: z.enum(['parcela', 'sinal', 'saldo', 'frete_internacional', 'impostos', 'despesas_brasil', 'outro']),
        rotulo: txtZ(80),
        percentual: numZ,
        moeda: z.enum(['USD', 'BRL']),
        valor: z.number().finite().positive(),
        vencimento: dataZ,
        pago: z.boolean(),
        dataPagamento: dataZ,
        cambio: numZ,
        observacao: txtZ(500),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.processoId)
      const { id, processoId, ...campos } = input
      if (campos.pago && !campos.dataPagamento) campos.dataPagamento = hojeIso()
      if (id) await db.update(impPagamentos).set(campos).where(and(eq(impPagamentos.id, id), eq(impPagamentos.processoId, processoId)))
      else await db.insert(impPagamentos).values({ ...campos, processoId })
      await db.update(impProcessos).set({ updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      const valorTxt = `${campos.moeda === 'USD' ? 'US$' : 'R$'} ${campos.valor.toLocaleString('pt-BR')}`
      await historico(p.id, ctx.user.id, 'pagamento', `${id ? 'Atualizou' : 'Lançou'} ${campos.rotulo || campos.tipo.replace('_', ' ')} ${valorTxt}${campos.pago ? ` — pago${campos.cambio ? ` (câmbio ${campos.cambio})` : ''}` : ''}`)
      return { ok: true }
    }),

  // ── Condição de pagamento personalizável ──
  modelosPagamento: impProcedure('ver').query(async () => {
    const proprios = JSON.parse((await getConfigTexto('importacoes_modelos_pagamento')) ?? '[]') as ModeloPagamento[]
    return { padrao: MODELOS_PAGAMENTO_PADRAO, proprios }
  }),
  salvarModeloPagamento: impProcedure('operar')
    .input(z.object({ nome: z.string().trim().min(1).max(80), parcelas: z.array(z.object({ rotulo: z.string().trim().min(1).max(80), percentual: z.number().finite().min(0).max(1000), momento: z.string().max(80) })).min(1).max(20) }))
    .mutation(async ({ input }) => {
      const lista = (JSON.parse((await getConfigTexto('importacoes_modelos_pagamento')) ?? '[]') as ModeloPagamento[]).filter((m) => m.nome !== input.nome)
      await setConfig('importacoes_modelos_pagamento', JSON.stringify([...lista, input]))
      return { ok: true }
    }),
  excluirModeloPagamento: impProcedure('operar')
    .input(z.object({ nome: z.string() }))
    .mutation(async ({ input }) => {
      const lista = (JSON.parse((await getConfigTexto('importacoes_modelos_pagamento')) ?? '[]') as ModeloPagamento[]).filter((m) => m.nome !== input.nome)
      await setConfig('importacoes_modelos_pagamento', JSON.stringify(lista))
      return { ok: true }
    }),
  // Grava as parcelas do fornecedor. As que já foram pagas nunca são
  // apagadas; "substituir" troca só as em aberto (parcela/sinal/saldo).
  definirCondicao: impProcedure('operar')
    .input(
      z.object({
        processoId: z.number().int(),
        substituir: z.boolean(),
        parcelas: z
          .array(
            z.object({
              rotulo: z.string().trim().min(1).max(80),
              percentual: z.number().finite().min(0).max(1000).nullable(),
              valor: z.number().finite().positive(),
              moeda: z.enum(['USD', 'BRL']),
              vencimento: dataZ,
              momento: z.string().max(80).nullable(),
            })
          )
          .min(1)
          .max(20),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.processoId)
      const atuais = await db.select().from(impPagamentos).where(eq(impPagamentos.processoId, p.id))
      const doFornecedor = (t: string) => t === 'parcela' || t === 'sinal' || t === 'saldo'
      let removidas = 0
      if (input.substituir) {
        const ids = atuais.filter((x) => doFornecedor(x.tipo) && !x.pago).map((x) => x.id)
        if (ids.length) await db.delete(impPagamentos).where(inArray(impPagamentos.id, ids))
        removidas = ids.length
      }
      const base = atuais.filter((x) => doFornecedor(x.tipo) && (x.pago || !input.substituir)).length
      await db.insert(impPagamentos).values(
        input.parcelas.map((x, i) => ({
          processoId: p.id,
          tipo: 'parcela' as const,
          rotulo: x.rotulo,
          percentual: x.percentual,
          ordem: base + i,
          moeda: x.moeda,
          valor: Math.round(x.valor * 100) / 100,
          vencimento: x.vencimento,
          observacao: x.momento || null,
        }))
      )
      const resumo = resumoCondicao(input.parcelas)
      await db.update(impProcessos).set({ condicaoPagamento: resumo.slice(0, 200), updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      await historico(p.id, ctx.user.id, 'pagamento', `Definiu a condição de pagamento: ${resumo}${removidas ? ` (trocou ${removidas} parcela(s) em aberto)` : ''}`)
      return { ok: true, resumo }
    }),

  excluirPagamento: impProcedure('operar')
    .input(z.object({ processoId: z.number().int(), id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      await db.delete(impPagamentos).where(and(eq(impPagamentos.id, input.id), eq(impPagamentos.processoId, input.processoId)))
      await historico(input.processoId, ctx.user.id, 'pagamento', 'Excluiu um pagamento')
      return { ok: true }
    }),

  // ── Custos (DI/DUIMP + despesas) ──
  // DI/DUIMP + nota fiscal lidas do PDF (rota /upload/importacao-planilha,
  // tipo fiscal) → Custos (só os campos marcados na tela), dados da DI em
  // campo vazio e os itens da DUIMP se o processo ainda não tem itens.
  importarFiscal: impProcedure('operar')
    .input(
      z.object({
        processoId: z.number().int(),
        custos: z.record(z.enum(['cambioDi', 'freteUsd', 'seguroUsd', 'ii', 'ipi', 'pis', 'cofins', 'icms', 'taxasPortuarias', 'outras']), z.number().finite()),
        dados: z.object({
          numeroDi: z.string().max(40).optional(),
          dataDi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          canal: z.enum(['verde', 'amarelo', 'vermelho', 'cinza']).optional(),
          bl: z.string().max(60).optional(),
          despachante: z.string().max(120).optional(),
          etaReal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          importador: z.string().max(120).optional(),
        }),
        itens: z
          .array(z.object({ codigo: z.string().max(80).nullable(), descricao: z.string().min(1).max(500), ncm: z.string().max(20).nullable(), quantidade: z.number().finite().min(0), precoUnitUsd: z.number().finite().min(0) }))
          .max(3000)
          .optional(),
        arquivos: z.array(z.string().max(200)).max(20).optional(),
        duimp: z
          .object({
            numero: z.string().max(40).optional(),
            valorAduaneiro: z.number().finite().positive(),
            vmleUsd: z.number().finite().nullable(),
            freteUsd: z.number().finite().nullable(),
            seguroUsd: z.number().finite().nullable(),
            adicoes: z.array(z.object({ ncm: z.string().max(20), valorAduaneiro: z.number().finite(), ii: z.number().finite(), ipi: z.number().finite(), pis: z.number().finite(), cofins: z.number().finite() })).max(500),
            itens: z.array(z.object({ codigo: z.string().max(80).nullable(), descricao: z.string().max(500), ncm: z.string().max(20).nullable(), quantidade: z.number().finite(), totalUsd: z.number().finite() })).max(3000),
          })
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.processoId)
      const feito: string[] = []
      if (input.duimp) {
        const duimpJson = JSON.stringify(input.duimp)
        await db
          .insert(impCustos)
          .values({ processoId: p.id, duimpJson, updatedAt: agoraSqlite() })
          .onConflictDoUpdate({ target: impCustos.processoId, set: { duimpJson, updatedAt: agoraSqlite() } })
        feito.push('valor aduaneiro e itens da DUIMP (custo por item)')
      }
      const chaves = Object.keys(input.custos) as (keyof typeof input.custos)[]
      if (chaves.length) {
        const vals = Object.fromEntries(chaves.map((k) => [k, input.custos[k]]))
        await db
          .insert(impCustos)
          .values({ processoId: p.id, ...vals, updatedAt: agoraSqlite() })
          .onConflictDoUpdate({ target: impCustos.processoId, set: { ...vals, updatedAt: agoraSqlite() } })
        feito.push(`${chaves.length} campo(s) de custo`)
      }
      // Dados da DI: só campo vazio (canal sempre atualiza — é o resultado oficial)
      const set: Partial<typeof impProcessos.$inferInsert> = {}
      const d = input.dados
      const vazio = (k: keyof typeof p) => p[k] == null || p[k] === ''
      for (const k of ['numeroDi', 'dataDi', 'bl', 'despachante', 'etaReal', 'importador'] as const) if (d[k] && vazio(k)) set[k] = d[k]
      if (d.canal && p.canal !== d.canal) set.canal = d.canal
      if (Object.keys(set).length) feito.push(`dados da DI (${Object.keys(set).join(', ')})`)
      await db.update(impProcessos).set({ ...set, updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      if (input.itens?.length) {
        const ja = await db.select({ id: impItens.id }).from(impItens).where(and(eq(impItens.processoId, p.id), eq(impItens.eFrete, false))).limit(1)
        if (!ja.length) {
          await db.insert(impItens).values(input.itens.map((it, j) => ({ ...it, codigoSap: null, custoEstimadoUnit: null, eFrete: false, invoice: 'DUIMP', processoId: p.id, empresaId: p.empresaId, ordem: j })))
          feito.push(`${input.itens.length} itens da DUIMP`)
        }
      }
      await historico(p.id, ctx.user.id, 'custos', `Importou ${input.arquivos?.join(' + ') || 'DI/nota fiscal'}: ${feito.join(', ') || 'nada novo'}`)
      return { ok: true, feito }
    }),

  salvarCustos: impProcedure('operar')
    .input(
      z.object({
        processoId: z.number().int(),
        cambioDi: numZ,
        freteUsd: numZ,
        seguroUsd: numZ,
        ii: numZ,
        ipi: numZ,
        pis: numZ,
        cofins: numZ,
        icms: numZ,
        taxasPortuarias: numZ,
        armazenagem: numZ,
        despachante: numZ,
        freteInterno: numZ,
        outras: numZ,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await carregar(input.processoId)
      const { processoId, ...campos } = input
      const limpo = Object.fromEntries(Object.entries(campos).map(([k, x]) => [k, x ?? null]))
      await db
        .insert(impCustos)
        .values({ processoId, ...limpo, updatedAt: agoraSqlite() })
        .onConflictDoUpdate({ target: impCustos.processoId, set: { ...limpo, updatedAt: agoraSqlite() } })
      await db.update(impProcessos).set({ updatedAt: agoraSqlite() }).where(eq(impProcessos.id, p.id))
      await historico(p.id, ctx.user.id, 'custos', 'Atualizou os custos (DI/despesas)')
      return { ok: true }
    }),

  excluirDocumento: impProcedure('operar')
    .input(z.object({ processoId: z.number().int(), id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const d = await db.query.impDocumentos.findFirst({ where: and(eq(impDocumentos.id, input.id), eq(impDocumentos.processoId, input.processoId)) })
      if (!d) return { ok: true }
      await db.delete(impDocumentos).where(eq(impDocumentos.id, d.id))
      await historico(input.processoId, ctx.user.id, 'documento', `Excluiu o documento "${d.nomeOriginal}"`)
      return { ok: true }
    }),

  // Planilha de processos que já usam (PROCESSOS ODIN - JOITEC) → processos.
  importarProcessos: impProcedure('operar')
    .input(
      z.object({
        processos: z
          .array(
            z.object({
              codigo: z.string().max(30),
              empresaSlug: z.string().nullable(),
              importador: z.string().nullable(),
              fornecedor: z.string().nullable(),
              numeroInvoice: z.string().nullable(),
              status: z.enum(IMP_STATUS),
              posicaoOriginal: z.string().nullable(),
              bl: z.string().nullable(),
              container: z.string().nullable(),
              modal: z.enum(['maritimo', 'aereo']),
              incoterm: z.enum(['CIF', 'FOB', 'CFR', 'EXW']).nullable(),
              freeTimeDias: z.number().int().nullable(),
              etdPrevisto: z.string().nullable(),
              etdReal: z.string().nullable(),
              etaPrevisto: z.string().nullable(),
              responsavelTrading: z.string().nullable(),
            })
          )
          .min(1)
          .max(500),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const emps = await db.select({ id: empresas.id, slug: empresas.slug }).from(empresas)
      const r = { criados: [] as string[], jaExistiam: [] as string[], invalidos: [] as string[] }
      for (const x of input.processos) {
        const partes = lerCodigo(x.codigo)
        if (!partes) {
          r.invalidos.push(x.codigo)
          continue
        }
        const codigo = montarCodigo(partes.prefixo, partes.sequencia, partes.ano)
        if (await db.query.impProcessos.findFirst({ where: eq(impProcessos.codigo, codigo) })) {
          r.jaExistiam.push(codigo)
          continue
        }
        const obs = [x.posicaoOriginal ? `Posição na planilha: ${x.posicaoOriginal}` : null, x.responsavelTrading ? `Responsável na trading: ${x.responsavelTrading}` : null].filter(Boolean).join('\n')
        const ins = await db.insert(impProcessos).values({
          codigo,
          ...partes,
          empresaId: emps.find((e) => e.slug === x.empresaSlug)?.id ?? null,
          importador: x.importador,
          fornecedor: x.fornecedor,
          numeroInvoice: x.numeroInvoice,
          poPi: x.numeroInvoice,
          status: x.status,
          bl: x.bl,
          container: x.container,
          modal: x.modal,
          incoterm: x.incoterm,
          freeTimeDias: x.freeTimeDias,
          etdPrevisto: x.etdPrevisto,
          etdReal: x.etdReal,
          etaPrevisto: x.etaPrevisto,
          observacoes: obs || null,
          responsavelId: ctx.user.id,
          criadoPor: ctx.user.id,
          producaoAtualizadaEm: x.status === 'producao' ? agoraSqlite() : null,
        })
        await historico(Number(ins.lastInsertRowid), ctx.user.id, 'status', 'Importado da planilha de processos', null, x.status)
        r.criados.push(codigo)
      }
      return r
    }),
})


// Aviso diário (7h, seg–sex): um sininho por processo com alerta para todo
// mundo que tem acesso às Importações (+ responsável). Uma vez por dia —
// grava a data em configuracoes pra não repetir se o servidor reiniciar.
export async function avisosDiariosImportacoes() {
  const hoje = hojeIso()
  if ((await getConfigTexto('importacoes_avisos_ultimo_dia')) === hoje) return 0
  await setConfig('importacoes_avisos_ultimo_dia', hoje)
  const todos = await montarResumos()
  const quem = await usuariosImportacoes('todos')
  let n = 0
  for (const p of todos) {
    const alertas = p.alertas.filter((a) => a.nivel !== 'info')
    if (!alertas.length) continue
    const urg = alertas.some((a) => a.nivel === 'perigo')
    await notificarImportacoes([...quem, p.responsavelId], `${urg ? '🚨' : '⚠️'} ${p.codigo}: ${alertas[0].texto}`, alertas.map((a) => `• ${a.texto} — ${a.oQueFazer}`).join('\n'))
    n++
  }
  return n
}
