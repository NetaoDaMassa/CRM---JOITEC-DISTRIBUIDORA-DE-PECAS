// Odin Compressores (João, 2026-12-04): a consulta / limite de crédito sai da
// proposta. O vendedor (de leads ou externo) clica "Solicitar consulta/limite
// de crédito" na proposta; o pedido cai na caixa de quem tem a chave
// credito_propostas_odin (Agatha), que faz a solicitação de verdade em
// Consulta/Solicitação de Crédito (solicitacaoCredito.solicitar com
// pedidoPropostaId). Ainda NÃO bloqueia o vendedor de pedir direto.
import { z } from 'zod'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { empresas, notifications, pedidosCreditoProposta, permissoesAdmin, propostaHistorico, propostas, solicitacoesCredito, users } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'

export const FEATURE_CREDITO_PROPOSTAS = 'credito_propostas_odin'
const SLUG_ODIN = 'odin-compressores'

const proc = protectedProcedure.use(async ({ ctx, next }) => {
  const e = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
  if (e?.slug !== SLUG_ODIN) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só para a Odin Compressores' })
  return next({ ctx })
})

async function ehResponsavel(user: { id: number; superAdmin?: boolean | null }) {
  return !!user.superAdmin || (await temFeature(user.id, FEATURE_CREDITO_PROPOSTAS))
}

async function responsaveis(): Promise<number[]> {
  const l = await db
    .selectDistinct({ id: users.id })
    .from(users)
    .innerJoin(permissoesAdmin, eq(permissoesAdmin.userId, users.id))
    .where(and(eq(permissoesAdmin.feature, FEATURE_CREDITO_PROPOSTAS), eq(users.isActive, true)))
  return l.map((u) => u.id)
}

async function propostaAlcancavel(id: number, ctx: { empresaId: number; user: { id: number; role: string; superAdmin?: boolean | null } }) {
  const p = await db.query.propostas.findFirst({ where: and(eq(propostas.id, id), eq(propostas.empresaId, ctx.empresaId)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Proposta não encontrada' })
  if (ctx.user.role !== 'admin' && p.vendedorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'propostas_odin')) && !(await ehResponsavel(ctx.user)))
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Proposta de outro vendedor' })
  return p
}

const ROTULO = { consulta: 'consulta de crédito', limite: 'limite de crédito' } as const

// Liga o pedido da proposta à solicitação feita (chamado de solicitacaoCredito.solicitar).
export async function marcarPedidoPropostaFeito(pedidoId: number, solicitacaoId: number, autor: { id: number; name: string }, empresaId: number) {
  const pedido = await db.query.pedidosCreditoProposta.findFirst({ where: and(eq(pedidosCreditoProposta.id, pedidoId), eq(pedidosCreditoProposta.empresaId, empresaId)) })
  if (!pedido || pedido.status !== 'aguardando') return
  await db.update(pedidosCreditoProposta).set({ status: 'feito', solicitacaoCreditoId: solicitacaoId, feitoPorId: autor.id, feitoEm: agoraSqlite() }).where(eq(pedidosCreditoProposta.id, pedido.id))
  await db.insert(propostaHistorico).values({ propostaId: pedido.propostaId, userId: autor.id, etapaNova: 'credito', nota: `${autor.name} fez a solicitação de ${ROTULO[pedido.tipo]} (#${solicitacaoId}) — agora é com o financeiro` })
  if (pedido.solicitanteId && pedido.solicitanteId !== autor.id) {
    const p = await db.query.propostas.findFirst({ where: eq(propostas.id, pedido.propostaId), columns: { clienteNome: true } })
    await db.insert(notifications).values({ vendedorId: pedido.solicitanteId, clienteId: null, type: 'credito_proposta', title: 'Solicitação de crédito feita', message: `${autor.name} pediu a ${ROTULO[pedido.tipo]} de ${p?.clienteNome ?? 'sua proposta'} ao financeiro.` })
  }
}

export const pedidosCreditoPropostaRouter = router({
  // Pedidos de uma proposta + andamento da solicitação no financeiro.
  daProposta: proc.input(z.object({ propostaId: z.number().int() })).query(async ({ ctx, input }) => {
    await propostaAlcancavel(input.propostaId, ctx)
    const ls = await db.select().from(pedidosCreditoProposta).where(eq(pedidosCreditoProposta.propostaId, input.propostaId)).orderBy(desc(pedidosCreditoProposta.id))
    const sIds = ls.map((l) => l.solicitacaoCreditoId).filter((x): x is number => x != null)
    const sols = sIds.length
      ? await db.select({ id: solicitacoesCredito.id, status: solicitacoesCredito.status, valorLiberado: solicitacoesCredito.valorLiberado, serasaLimpo: solicitacoesCredito.serasaLimpo, motivo: solicitacoesCredito.motivoResposta }).from(solicitacoesCredito).where(inArray(solicitacoesCredito.id, sIds))
      : []
    const porId = new Map(sols.map((s) => [s.id, s]))
    return {
      podeFazer: await ehResponsavel(ctx.user),
      pedidos: ls.map((l) => ({ ...l, solicitacao: l.solicitacaoCreditoId ? porId.get(l.solicitacaoCreditoId) ?? null : null })),
    }
  }),

  pedir: proc
    .input(z.object({ propostaId: z.number().int(), tipo: z.enum(['consulta', 'limite']), valorPedido: z.number().positive().optional(), observacao: z.string().trim().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await propostaAlcancavel(input.propostaId, ctx)
      const ja = await db.query.pedidosCreditoProposta.findFirst({
        where: and(eq(pedidosCreditoProposta.propostaId, p.id), eq(pedidosCreditoProposta.tipo, input.tipo), eq(pedidosCreditoProposta.status, 'aguardando')),
      })
      if (ja) throw new TRPCError({ code: 'BAD_REQUEST', message: `Já tem um pedido de ${ROTULO[input.tipo]} esperando a Agatha nesta proposta` })
      const [novo] = await db
        .insert(pedidosCreditoProposta)
        .values({ empresaId: ctx.empresaId, propostaId: p.id, solicitanteId: ctx.user.id, tipo: input.tipo, valorPedido: input.valorPedido ?? null, observacao: input.observacao || null })
        .returning({ id: pedidosCreditoProposta.id })
      await db.insert(propostaHistorico).values({ propostaId: p.id, userId: ctx.user.id, etapaNova: 'credito', nota: `${ctx.user.name} pediu ${ROTULO[input.tipo]}${input.valorPedido ? ` (pedido de R$ ${input.valorPedido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})` : ''}${input.observacao ? ` — ${input.observacao}` : ''}` })
      for (const uid of await responsaveis())
        if (uid !== ctx.user.id)
          await db.insert(notifications).values({ vendedorId: uid, clienteId: null, type: 'credito_proposta', title: `Pedido de ${ROTULO[input.tipo]}`, message: `${ctx.user.name} pediu ${ROTULO[input.tipo]} para ${p.clienteNome} (proposta #${p.id}). Faça em Consulta/Solicitação de Crédito.` })
      return { id: novo.id }
    }),

  cancelar: proc.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const l = await db.query.pedidosCreditoProposta.findFirst({ where: and(eq(pedidosCreditoProposta.id, input.id), eq(pedidosCreditoProposta.empresaId, ctx.empresaId)) })
    if (!l) throw new TRPCError({ code: 'NOT_FOUND', message: 'Pedido não encontrado' })
    if (l.status !== 'aguardando') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse pedido já foi feito' })
    if (l.solicitanteId !== ctx.user.id && ctx.user.role !== 'admin' && !(await ehResponsavel(ctx.user))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Pedido de outra pessoa' })
    await db.update(pedidosCreditoProposta).set({ status: 'cancelado' }).where(eq(pedidosCreditoProposta.id, l.id))
    await db.insert(propostaHistorico).values({ propostaId: l.propostaId, userId: ctx.user.id, etapaNova: 'credito', nota: `${ctx.user.name} cancelou o pedido de ${ROTULO[l.tipo]}` })
    return { ok: true }
  }),

  // Caixa da Agatha na tela Consulta/Solicitação de Crédito.
  fila: proc.query(async ({ ctx }) => {
    if (!(await ehResponsavel(ctx.user))) return []
    const ls = await db
      .select({
        id: pedidosCreditoProposta.id,
        tipo: pedidosCreditoProposta.tipo,
        valorPedido: pedidosCreditoProposta.valorPedido,
        observacao: pedidosCreditoProposta.observacao,
        createdAt: pedidosCreditoProposta.createdAt,
        solicitanteId: pedidosCreditoProposta.solicitanteId,
        propostaId: propostas.id,
        clienteNome: propostas.clienteNome,
        cnpj: propostas.cnpj,
        vendedorId: propostas.vendedorId,
      })
      .from(pedidosCreditoProposta)
      .innerJoin(propostas, eq(propostas.id, pedidosCreditoProposta.propostaId))
      .where(and(eq(pedidosCreditoProposta.empresaId, ctx.empresaId), eq(pedidosCreditoProposta.status, 'aguardando')))
      .orderBy(pedidosCreditoProposta.id)
    const ids = [...new Set(ls.flatMap((l) => [l.solicitanteId, l.vendedorId]).filter((x): x is number => x != null))]
    const nomes = new Map((ids.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)) : []).map((u) => [u.id, u.name]))
    return ls.map((l) => ({ ...l, solicitante: l.solicitanteId ? nomes.get(l.solicitanteId) ?? '—' : '—', vendedor: l.vendedorId ? nomes.get(l.vendedorId) ?? '—' : '—' }))
  }),
})
