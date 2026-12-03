// Odin Compressores — pré-cadastro L00001… + "Completar cadastro" no Fechado
// (João, 2026-12-03). Ver lib/preCadastroOdin.ts. O cadastro completo vai pro
// SAP INATIVO na filial 1 e entra na mesma fila da Isa (cadastros_clientes_sap
// 'aguardando'); a aprovação de verdade é ela ativar no SAP, igual às outras
// empresas (a rodada de 10 min percebe).
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { cadastrosClientesSap, empresas, notifications, permissoesAdmin, preCadastrosOdin, propostas, sapListasPreco, sapPrazosPagamento, users } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'
import { buscarCep, buscarCnpj } from '../lib/brasilApi.js'
import { buscarInscricaoEstadual } from '../lib/inscricaoEstadual.js'
import { cnpjValido } from '../lib/cnpj.js'
import { cpfValido } from '../lib/cpf.js'
import { formasPagamentoDaFilial } from '../lib/sapCotacoesEscrita.js'
import { vendedoresLigados } from '../lib/sapClientes.js'
import { sapConfigurado } from '../lib/sapServiceLayer.js'
import { registrarAuditoria } from '../lib/auditoria.js'
import { FILIAIS_SAP, GRUPOS_TRIBUTARIOS, INDICADORES_CONSUMIDOR, INDICADORES_IE, corrigirClienteSap, criarClienteSap, faltando, procurarNoSap, type DadosCadastro } from '../lib/sapCadastroCliente.js'
import { SLUG_ODIN, codigoSapDoDocumento, garantirCodigoL } from '../lib/preCadastroOdin.js'

const FILIAL_ODIN = 1
const so = (s: string) => (s ?? '').replace(/\D/g, '')

async function avisarAprovadores(autorId: number, mensagem: string, titulo: string) {
  const aprovadores = await db
    .selectDistinct({ id: users.id })
    .from(users)
    .innerJoin(permissoesAdmin, eq(permissoesAdmin.userId, users.id))
    .where(and(eq(permissoesAdmin.feature, 'aprovacao_cadastro_cliente'), eq(users.isActive, true)))
  for (const a of aprovadores) if (a.id !== autorId) await db.insert(notifications).values({ vendedorId: a.id, clienteId: null, type: 'cadastro_para_aprovar', title: titulo, message: mensagem })
}

// Igual ao router de propostas: qualquer usuário da Odin Compressores (vendedor
// só mexe nas propostas dele — ver proposta()). Antes exigia a chave
// propostas_odin e os vendedores de leads (Emily/Matheus/Rodrigo) não viam.
const proc = protectedProcedure.use(async ({ ctx, next }) => {
  const e = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
  if (e?.slug !== SLUG_ODIN) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só para a Odin Compressores' })
  return next({ ctx })
})

async function proposta(id: number, empresaId: number, user: { id: number; role: string }) {
  const p = await db.query.propostas.findFirst({ where: and(eq(propostas.id, id), eq(propostas.empresaId, empresaId)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Proposta não encontrada' })
  if (user.role !== 'admin' && p.vendedorId !== user.id) throw new TRPCError({ code: 'FORBIDDEN', message: 'Proposta de outro vendedor' })
  return p
}

async function situacao(empresaId: number, documento: string | null) {
  if (!documento) return { codigoL: null, codigoSap: null, cadastro: null }
  const pre = await db.query.preCadastrosOdin.findFirst({ where: and(eq(preCadastrosOdin.empresaId, empresaId), eq(preCadastrosOdin.documento, documento)) })
  const cad = pre?.cadastroSapId ? await db.query.cadastrosClientesSap.findFirst({ where: eq(cadastrosClientesSap.id, pre.cadastroSapId) }) : null
  return {
    codigoL: pre?.codigo ?? null,
    codigoSap: cad?.cardCode ?? (await codigoSapDoDocumento(empresaId, documento)),
    cadastro: cad ? { id: cad.id, status: cad.status, cardCode: cad.cardCode, motivoDevolucao: cad.motivoDevolucao } : null,
  }
}

const endereco = z.object({ cep: z.string(), rua: z.string(), numero: z.string(), complemento: z.string().default(''), bairro: z.string(), cidade: z.string(), uf: z.string() })
const dadosInput = z.object({
  pessoa: z.enum(['juridica', 'fisica']),
  nome: z.string(),
  fantasia: z.string().default(''),
  documento: z.string(),
  ie: z.string().default(''),
  ieIsento: z.boolean().default(false),
  grupoTributario: z.string(),
  indicadorIE: z.string(),
  indicadorConsumidor: z.string(),
  dddCelular: z.string(),
  celular: z.string(),
  email: z.string(),
  emailFinanceiro: z.string(),
  contatoNome: z.string().default(''),
  cobranca: endereco,
  prazoCodigo: z.number().int(),
  listaPreco: z.number().int(),
  observacoes: z.string().default(''),
})

export const preCadastroOdinRouter = router({
  // Código L / C de cada CNPJ das propostas (selo no card).
  codigos: proc.query(async ({ ctx }) => {
    const ls = await db.select({ documento: preCadastrosOdin.documento, codigo: preCadastrosOdin.codigo, cadastroSapId: preCadastrosOdin.cadastroSapId }).from(preCadastrosOdin).where(eq(preCadastrosOdin.empresaId, ctx.empresaId))
    const cads = await db.select({ id: cadastrosClientesSap.id, status: cadastrosClientesSap.status, cardCode: cadastrosClientesSap.cardCode }).from(cadastrosClientesSap).where(eq(cadastrosClientesSap.empresaId, ctx.empresaId))
    const porId = new Map(cads.map((c) => [c.id, c]))
    return ls.map((l) => {
      const c = l.cadastroSapId ? porId.get(l.cadastroSapId) : undefined
      return { documento: l.documento, codigo: l.codigo, cadastroStatus: c?.status ?? null, cardCode: c?.cardCode ?? null }
    })
  }),

  // Abre o "Completar cadastro": dados da proposta + Receita + listas.
  doProposta: proc.input(z.object({ propostaId: z.number().int() })).query(async ({ ctx, input }) => {
    const p = await proposta(input.propostaId, ctx.empresaId, ctx.user)
    const doc = so(p.cnpj ?? '')
    if (doc && p.cnpj && !p.cnpj.startsWith('RUC')) await garantirCodigoL({ empresaId: ctx.empresaId, documento: doc, nome: p.clienteNome, vendedorId: p.vendedorId, criadoPorId: ctx.user.id, propostaId: p.id })
    const [sit, receita, ie, prazos, listas] = await Promise.all([
      situacao(ctx.empresaId, doc || null),
      doc.length === 14 ? buscarCnpj(doc).catch(() => null) : null,
      doc.length === 14 ? buscarInscricaoEstadual(doc).catch(() => null) : null,
      db.select().from(sapPrazosPagamento),
      db.select().from(sapListasPreco),
    ])
    const fone = so(p.clienteWhatsapp ?? '').replace(/^55(?=\d{10,11}$)/, '')
    return {
      ...sit,
      proposta: { id: p.id, stage: p.stage, clienteNome: p.clienteNome },
      sugestao: {
        pessoa: doc.length === 11 ? 'fisica' : 'juridica',
        nome: receita?.razaoSocial || p.clienteNome,
        fantasia: receita?.nomeFantasia ?? '',
        documento: doc,
        ie: ie?.sugerida ?? '',
        dddCelular: fone.length >= 10 ? fone.slice(0, 2) : '',
        celular: fone.length >= 10 ? fone.slice(2) : fone,
        email: receita?.email ?? '',
        cobranca: { cep: so(receita?.cep ?? ''), rua: receita?.logradouro ?? '', numero: receita?.numero ?? '', complemento: receita?.complemento ?? '', bairro: receita?.bairro ?? '', cidade: receita?.municipio ?? '', uf: receita?.uf ?? '' },
      },
      opcoes: {
        gruposTributarios: GRUPOS_TRIBUTARIOS,
        indicadoresIE: INDICADORES_IE,
        indicadoresConsumidor: INDICADORES_CONSUMIDOR,
        prazos: prazos.sort((a, b) => (a.codigo === -1 ? -1 : b.codigo === -1 ? 1 : a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))).map((x) => ({ v: x.codigo, l: x.nome })),
        listas: listas.sort((a, b) => a.numero - b.numero).map((x) => ({ v: x.numero, l: x.nome })),
      },
    }
  }),

  buscarCep: proc.input(z.object({ cep: z.string() })).query(({ input }) => buscarCep(input.cep)),

  // Envia: cria INATIVO no SAP (filial 1 + as outras, igual ao padrão) e põe na fila da Isa.
  enviar: proc.input(z.object({ propostaId: z.number().int(), dados: dadosInput })).mutation(async ({ ctx, input }) => {
    const p = await proposta(input.propostaId, ctx.empresaId, ctx.user)
    if (p.stage !== 'fechado' && p.stage !== 'convertido') throw new TRPCError({ code: 'BAD_REQUEST', message: 'O cadastro é completado quando a proposta está em Fechado' })
    const i = input.dados
    const doc = so(i.documento)
    const sit = await situacao(ctx.empresaId, doc)
    if (sit.cadastro && sit.cadastro.status !== 'devolvido') throw new TRPCError({ code: 'BAD_REQUEST', message: `Esse cliente já foi enviado (${sit.cadastro.cardCode ?? ''} — ${sit.cadastro.status === 'aprovado' ? 'aprovado' : 'esperando a Isa'})` })
    if (sit.codigoSap && !sit.cadastro) throw new TRPCError({ code: 'CONFLICT', message: `Esse cliente já tem cadastro no SAP: ${sit.codigoSap}` })
    const vazio = { cep: '', tipoLogradouro: 'Rua', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' }
    const d: DadosCadastro = {
      pessoa: i.pessoa,
      nome: i.nome.trim(),
      fantasia: i.fantasia.trim(),
      cnpj: i.pessoa === 'juridica' ? doc : '',
      cpf: i.pessoa === 'fisica' ? doc : '',
      ie: i.ieIsento ? '' : i.ie.trim(),
      ieIsento: i.ieIsento,
      suframa: '',
      regiaoSuframa: '0',
      grupoTributario: i.grupoTributario,
      indicadorIE: i.indicadorIE,
      indicadorConsumidor: i.indicadorConsumidor,
      grupoCliente: i.ieIsento ? 118 : 100,
      ultimaConsultaSerasa: '',
      ddd: '',
      telefone: '',
      dddCelular: so(i.dddCelular),
      celular: so(i.celular),
      email: i.email.trim(),
      site: '',
      indicador: '2',
      observacoes: [i.observacoes.trim(), `Pré-cadastro ${sit.codigoL ?? ''} · proposta #${p.id}`].filter(Boolean).join(' — '),
      contatoNome: i.contatoNome.trim(),
      contatoTelefone: '',
      contatoEmail: '',
      contatos: i.contatoNome.trim() ? [{ nome: i.contatoNome.trim(), cargo: '', telefone: '', celular: `${so(i.dddCelular)}${so(i.celular)}`, email: i.email.trim() }] : [],
      respComercial: null,
      usoPrincipal: 10,
      limiteCredito: 0,
      segmento: null,
      territorio: null,
      formasPagamento: null,
      filiais: FILIAIS_SAP.map((f) => f.v),
      emailFinanceiro: i.emailFinanceiro.trim(),
      anexos: [],
      cobranca: { ...vazio, ...i.cobranca, uf: i.cobranca.uf.trim().toUpperCase() },
      entregaIgual: true,
      entrega: { ...vazio, ...i.cobranca, uf: i.cobranca.uf.trim().toUpperCase() },
      prazoCodigo: i.prazoCodigo,
      listaPreco: i.listaPreco,
    }
    const falta = faltando(d, true)
    if (falta.length) throw new TRPCError({ code: 'BAD_REQUEST', message: `Falta preencher: ${falta.join(', ')}` })
    if (d.pessoa === 'juridica' && !cnpjValido(d.cnpj)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'CNPJ inválido' })
    if (d.pessoa === 'fisica' && !cpfValido(d.cpf)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'CPF inválido' })
    if (!sapConfigurado()) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'SAP não configurado' })

    const codigoL = sit.codigoL ?? (await garantirCodigoL({ empresaId: ctx.empresaId, documento: doc, nome: d.nome, vendedorId: p.vendedorId, criadoPorId: ctx.user.id, propostaId: p.id }))
    const mapa = await vendedoresLigados()
    const vendSap = Object.entries(mapa).find(([, uid]) => uid === p.vendedorId)?.[0]
    const agora = agoraSqlite()
    const hist = (acao: string, detalhe?: string) => ({ em: agora, por: ctx.user.name, acao, ...(detalhe ? { detalhe } : {}) })

    // Devolvido pela Isa: corrige o mesmo cadastro no SAP e volta pra fila.
    if (sit.cadastro?.status === 'devolvido' && sit.cadastro.cardCode) {
      const cc = sit.cadastro.cardCode
      try {
        await corrigirClienteSap(cc, d, vendSap ? Number(vendSap) : null)
      } catch (e) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: `O SAP recusou: ${(e instanceof Error ? e.message : String(e)).slice(0, 500)}` })
      }
      const atual = await db.query.cadastrosClientesSap.findFirst({ where: eq(cadastrosClientesSap.id, sit.cadastro.id) })
      const antigos = (() => { try { return JSON.parse(atual?.historico ?? '[]') as unknown[] } catch { return [] } })()
      await db
        .update(cadastrosClientesSap)
        .set({ status: 'aguardando', dados: JSON.stringify(d), erroSap: null, enviadoEm: agora, updatedAt: agora, historico: JSON.stringify([...antigos, hist('Corrigiu e reenviou ao SAP', cc)]) })
        .where(eq(cadastrosClientesSap.id, sit.cadastro.id))
      await avisarAprovadores(ctx.user.id, `${ctx.user.name} corrigiu ${d.nome.toUpperCase()} (${cc}) — Odin Compressores, ${codigoL ?? ''}. Confira em Aprovação de cadastros.`, 'Cadastro corrigido para aprovar')
      return { cardCode: cc, codigoL }
    }

    let cardCode: string
    try {
      const existe = await procurarNoSap(d)
      if (existe) throw new TRPCError({ code: 'CONFLICT', message: `Já existe no SAP: ${existe.nome} (${existe.codigo}, ${existe.tipo}${existe.ativo ? '' : ', inativo'}).` })
      const formas = (await formasPagamentoDaFilial(FILIAL_ODIN).catch(() => [])).map((f) => f.codigo)
      cardCode = await criarClienteSap(d, vendSap ? Number(vendSap) : null, formas)
    } catch (e) {
      if (e instanceof TRPCError) throw e
      throw new TRPCError({ code: 'BAD_REQUEST', message: `O SAP recusou: ${(e instanceof Error ? e.message : String(e)).slice(0, 500)}` })
    }

    const [cad] = await db
      .insert(cadastrosClientesSap)
      .values({
        empresaId: ctx.empresaId,
        vendedorId: p.vendedorId,
        status: 'aguardando',
        cardCode,
        dados: JSON.stringify(d),
        enviadoEm: agora,
        historico: JSON.stringify([hist('Começou o cadastro', `Pré-cadastro ${codigoL ?? ''} da proposta #${p.id} (Fechado)`), hist('Enviou ao SAP', `${cardCode} criado inativo — esperando aprovação do financeiro`)]),
      })
      .returning({ id: cadastrosClientesSap.id })
    if (codigoL) await db.update(preCadastrosOdin).set({ cadastroSapId: cad.id }).where(and(eq(preCadastrosOdin.empresaId, ctx.empresaId), eq(preCadastrosOdin.documento, doc)))
    await db.update(propostas).set({ codSap: cardCode, updatedAt: agora }).where(eq(propostas.id, p.id))
    await registrarAuditoria({ tabela: 'propostas', registroId: p.id, acao: 'editar', alteradoPor: ctx.user.id, campo: 'codSap', valorAnterior: p.codSap ?? null, valorNovo: `${cardCode} (cadastro completado, ${codigoL ?? 'sem L'})` })

    await avisarAprovadores(ctx.user.id, `${ctx.user.name} cadastrou ${d.nome.toUpperCase()} (${cardCode}) — Odin Compressores, ${codigoL ?? ''}. Confira em Aprovação de cadastros.`, 'Cadastro de cliente para aprovar')
    return { cardCode, codigoL }
  }),
})
