// Observações do cliente / prospect / lead (João, 2026-12-14).
//
// Os contatos agora entram sozinhos (Beemotik no WhatsApp, central
// telefônica), então o campo "observação" do registro de contato virou texto
// automático. Aqui é o lugar do vendedor ESCREVER como está a tratativa:
// uma linha do tempo de observações por cliente/prospect/lead.
//
//   - cobrança: pelo menos 1 observação nova por mês de cada cliente da
//     carteira do mês, de cada prospect aberto e de cada lead aberto
//     (selo no card + contador + relatório `pendencias`);
//   - ninguém apaga; quem escreveu (ou gestor/admin) edita, e o texto
//     antigo fica guardado em `observacao_edicoes` ("editado" na tela).
import { z } from 'zod'
import { and, desc, eq, gte, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm'
import { router, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { clientes, funilMensal, leads, observacaoEdicoes, observacoes, users } from '../db/schema.js'
import { mesReferenciaAtual } from '../lib/dataBr.js'
import { idsDaPessoa } from '../lib/metaLigacoes.js'
import { ehClienteBalcao } from '../lib/consumidorFinalBalcao.js'
import { ETAPAS_ABERTAS } from '../lib/prospeccaoNova.js'
import { TERMINAL_STATUSES } from '../lib/leadsStatus.js'

type Usuario = { id: number; role: string; superAdmin?: boolean | null }
const ehGestor = (u: Usuario) => u.role !== 'vendor' || !!u.superAdmin

// Início do mês BR em UTC (Brasília = UTC-3): '2026-12-01 03:00:00'.
export function inicioMesUtc(): string {
  return `${mesReferenciaAtual()} 03:00:00`
}

const alvo = z
  .object({ clienteId: z.number().optional(), leadId: z.number().optional() })
  .refine((v) => !!v.clienteId !== !!v.leadId, 'Informe o cliente ou o lead')

// Vendedor só mexe no que é dele (ou de conta vinculada); gestor/admin, na empresa.
async function conferirAcesso(user: Usuario, empresaId: number, a: { clienteId?: number; leadId?: number }) {
  if (a.clienteId) {
    const c = await db.query.clientes.findFirst({ where: eq(clientes.id, a.clienteId), columns: { id: true, empresaId: true, vendedorAtualId: true } })
    if (!c) throw new Error('Cliente não encontrado')
    if (!ehGestor(user)) {
      const ids = await idsDaPessoa(user.id)
      if (!c.vendedorAtualId || !ids.includes(c.vendedorAtualId)) throw new Error('Esse cliente não é da sua carteira')
    } else if (c.empresaId !== empresaId && !user.superAdmin) throw new Error('Cliente de outra empresa')
    return { empresaId: c.empresaId }
  }
  const l = await db.query.leads.findFirst({ where: eq(leads.id, a.leadId!), columns: { id: true, empresaId: true, vendorId: true } })
  if (!l) throw new Error('Lead não encontrado')
  if (!ehGestor(user)) {
    const ids = await idsDaPessoa(user.id)
    if (!l.vendorId || !ids.includes(l.vendorId)) throw new Error('Esse lead não é seu')
  } else if (l.empresaId !== empresaId && !user.superAdmin) throw new Error('Lead de outra empresa')
  return { empresaId: l.empresaId }
}

// Quem deve observação neste mês. vendedorIds = null → todos da empresa.
export async function pendenciasDoMes(empresaId: number, vendedorIds: number[] | null) {
  const desde = inicioMesUtc()
  const mes = mesReferenciaAtual()

  const comObsCli = new Set(
    (
      await db
        .selectDistinct({ id: observacoes.clienteId })
        .from(observacoes)
        .where(and(eq(observacoes.empresaId, empresaId), isNotNull(observacoes.clienteId), gte(observacoes.criadoEm, desde)))
    ).map((r) => r.id!)
  )
  const comObsLead = new Set(
    (
      await db
        .selectDistinct({ id: observacoes.leadId })
        .from(observacoes)
        .where(and(eq(observacoes.empresaId, empresaId), isNotNull(observacoes.leadId), gte(observacoes.criadoEm, desde)))
    ).map((r) => r.id!)
  )

  // Carteira = card no Kanban do mês (balcão/consumidor final fica de fora).
  const cards = await db
    .select({ clienteId: funilMensal.clienteId, vendedorId: funilMensal.vendedorId, nome: clientes.razaoSocial, codigo: clientes.codigo, etapa: funilMensal.etapa })
    .from(funilMensal)
    .innerJoin(clientes, eq(clientes.id, funilMensal.clienteId))
    .where(
      and(
        eq(clientes.empresaId, empresaId),
        eq(funilMensal.mesReferencia, mes),
        isNull(funilMensal.deletedAt),
        isNull(clientes.deletedAt),
        vendedorIds ? inArray(funilMensal.vendedorId, vendedorIds) : undefined
      )
    )
  const vistos = new Set<number>()
  const carteira = cards.filter((c) => {
    if (vistos.has(c.clienteId) || ehClienteBalcao(c.codigo)) return false
    vistos.add(c.clienteId)
    return true
  })

  const prospects = await db
    .select({ clienteId: clientes.id, vendedorId: clientes.vendedorAtualId, nome: clientes.razaoSocial, etapa: clientes.prospeccaoEtapa })
    .from(clientes)
    .where(
      and(
        eq(clientes.empresaId, empresaId),
        eq(clientes.emProspeccao, true),
        isNotNull(clientes.prospeccaoOrigem),
        isNull(clientes.deletedAt),
        inArray(clientes.prospeccaoEtapa, [...ETAPAS_ABERTAS]),
        vendedorIds ? inArray(clientes.vendedorAtualId, vendedorIds) : isNotNull(clientes.vendedorAtualId)
      )
    )

  const leadsAbertos = await db
    .select({ leadId: leads.id, vendedorId: leads.vendorId, nome: leads.name, etapa: leads.status })
    .from(leads)
    .where(
      and(
        eq(leads.empresaId, empresaId),
        isNull(leads.deletedAt),
        notInArray(leads.status, TERMINAL_STATUSES),
        vendedorIds ? inArray(leads.vendorId, vendedorIds) : isNotNull(leads.vendorId)
      )
    )

  const itens = [
    ...carteira.filter((c) => !comObsCli.has(c.clienteId)).map((c) => ({ tipo: 'cliente' as const, id: c.clienteId, nome: c.nome, vendedorId: c.vendedorId, etapa: c.etapa })),
    ...prospects.filter((p) => !vistos.has(p.clienteId) && !comObsCli.has(p.clienteId)).map((p) => ({ tipo: 'prospect' as const, id: p.clienteId, nome: p.nome, vendedorId: p.vendedorId, etapa: p.etapa })),
    ...leadsAbertos.filter((l) => !comObsLead.has(l.leadId)).map((l) => ({ tipo: 'lead' as const, id: l.leadId, nome: l.nome, vendedorId: l.vendedorId, etapa: l.etapa })),
  ]
  const total = {
    cliente: carteira.length,
    prospect: prospects.filter((p) => !vistos.has(p.clienteId)).length,
    lead: leadsAbertos.length,
  }
  return { itens, total }
}

export const observacoesRouter = router({
  listar: protectedProcedure.input(alvo).query(async ({ ctx, input }) => {
    await conferirAcesso(ctx.user, ctx.empresaId, input)
    const rows = await db.query.observacoes.findMany({
      where: input.clienteId ? eq(observacoes.clienteId, input.clienteId) : eq(observacoes.leadId, input.leadId!),
      orderBy: desc(observacoes.criadoEm),
      with: { autor: { columns: { id: true, name: true } }, editadoPor: { columns: { name: true } }, edicoes: { orderBy: desc(observacaoEdicoes.editadoEm), with: { editadoPor: { columns: { name: true } } } } },
    })
    const meus = ehGestor(ctx.user) ? null : await idsDaPessoa(ctx.user.id)
    const desde = inicioMesUtc()
    return {
      temNoMes: rows.some((r) => r.criadoEm >= desde),
      lista: rows.map((r) => ({
        id: r.id,
        texto: r.texto,
        criadoEm: r.criadoEm,
        autor: r.autor?.name ?? '—',
        editadoEm: r.editadoEm,
        editadoPor: r.editadoPor?.name ?? null,
        podeEditar: !meus || (!!r.autorId && meus.includes(r.autorId)),
        edicoes: r.edicoes.map((e) => ({ textoAnterior: e.textoAnterior, textoNovo: e.textoNovo, em: e.editadoEm, por: e.editadoPor?.name ?? '—' })),
      })),
    }
  }),

  criar: protectedProcedure
    .input(z.object({ clienteId: z.number().optional(), leadId: z.number().optional(), texto: z.string().trim().min(3, 'Escreva a observação').max(4000) }))
    .mutation(async ({ ctx, input }) => {
      if (!!input.clienteId === !!input.leadId) throw new Error('Informe o cliente ou o lead')
      const { empresaId } = await conferirAcesso(ctx.user, ctx.empresaId, input)
      const [n] = await db
        .insert(observacoes)
        .values({ empresaId, clienteId: input.clienteId ?? null, leadId: input.leadId ?? null, texto: input.texto, autorId: ctx.user.id })
        .returning({ id: observacoes.id })
      return { id: n.id }
    }),

  // Quem escreveu (ou gestor/admin) corrige; o texto antigo fica guardado.
  editar: protectedProcedure
    .input(z.object({ id: z.number(), texto: z.string().trim().min(3, 'Escreva a observação').max(4000) }))
    .mutation(async ({ ctx, input }) => {
      const o = await db.query.observacoes.findFirst({ where: eq(observacoes.id, input.id) })
      if (!o) throw new Error('Observação não encontrada')
      await conferirAcesso(ctx.user, ctx.empresaId, { clienteId: o.clienteId ?? undefined, leadId: o.leadId ?? undefined })
      if (!ehGestor(ctx.user)) {
        const meus = await idsDaPessoa(ctx.user.id)
        if (!o.autorId || !meus.includes(o.autorId)) throw new Error('Só quem escreveu (ou o gestor) pode editar')
      }
      if (o.texto === input.texto) return { ok: true }
      const agora = new Date().toISOString().replace('T', ' ').slice(0, 19)
      await db.insert(observacaoEdicoes).values({ observacaoId: o.id, textoAnterior: o.texto, textoNovo: input.texto, editadoPorId: ctx.user.id, editadoEm: agora })
      await db.update(observacoes).set({ texto: input.texto, editadoEm: agora, editadoPorId: ctx.user.id }).where(eq(observacoes.id, o.id))
      return { ok: true }
    }),

  // Pros selos dos cards: quem JÁ tem observação neste mês (empresa atual).
  noMes: protectedProcedure.query(async ({ ctx }) => {
    const rows = await db
      .selectDistinct({ clienteId: observacoes.clienteId, leadId: observacoes.leadId })
      .from(observacoes)
      .where(and(eq(observacoes.empresaId, ctx.empresaId), gte(observacoes.criadoEm, inicioMesUtc())))
    return {
      clienteIds: rows.map((r) => r.clienteId).filter((x): x is number => !!x),
      leadIds: rows.map((r) => r.leadId).filter((x): x is number => !!x),
    }
  }),

  // Contador do vendedor (Painel do dia / Kanban): quantos faltam no mês.
  meuContador: protectedProcedure.query(async ({ ctx }) => {
    const ids = await idsDaPessoa(ctx.user.id)
    const { itens, total } = await pendenciasDoMes(ctx.empresaId, ids)
    const tot = total.cliente + total.prospect + total.lead
    return { faltam: itens.length, total: tot }
  }),

  // Relatório (gestor/admin): quem está devendo, por vendedor.
  relatorio: protectedProcedure.input(z.object({ vendedorId: z.number().nullable().optional() }).optional()).query(async ({ ctx, input }) => {
    const gestor = ehGestor(ctx.user)
    const ids = gestor ? (input?.vendedorId ? [input.vendedorId] : null) : await idsDaPessoa(ctx.user.id)
    const { itens, total } = await pendenciasDoMes(ctx.empresaId, ids)
    const todos = gestor && !input?.vendedorId ? await pendenciasDoMes(ctx.empresaId, null) : null
    const base = todos ?? { itens, total }
    const vIds = [...new Set(base.itens.map((i) => i.vendedorId).filter((x): x is number => !!x))]
    const nomes = new Map(
      (vIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, vIds)) : []).map((u) => [u.id, u.name])
    )
    const porVendedor = new Map<number, { vendedorId: number; nome: string; cliente: number; prospect: number; lead: number }>()
    for (const i of base.itens) {
      if (!i.vendedorId) continue
      const v = porVendedor.get(i.vendedorId) ?? { vendedorId: i.vendedorId, nome: nomes.get(i.vendedorId) ?? '—', cliente: 0, prospect: 0, lead: 0 }
      v[i.tipo]++
      porVendedor.set(i.vendedorId, v)
    }
    const nomesFiltro = new Map(
      (itens.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(itens.map((i) => i.vendedorId).filter((x): x is number => !!x))])) : []).map((u) => [u.id, u.name])
    )
    return {
      gestor,
      total,
      faltam: itens.length,
      porVendedor: [...porVendedor.values()].sort((a, b) => b.cliente + b.prospect + b.lead - (a.cliente + a.prospect + a.lead)),
      itens: itens.slice(0, 1000).map((i) => ({ ...i, vendedor: i.vendedorId ? nomesFiltro.get(i.vendedorId) ?? '—' : '—' })),
    }
  }),
})
