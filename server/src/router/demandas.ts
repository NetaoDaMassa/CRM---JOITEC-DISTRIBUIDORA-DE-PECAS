import { z } from 'zod'
import { TRPCError } from '@trpc/server'
import { and, asc, desc, eq, inArray, isNull, max, ne, or, sql } from 'drizzle-orm'
import { router, protectedProcedure, adminProcedure, featureProcedure } from './_base.js'
import { db } from '../db/client.js'
import {
  demandaEstagios,
  demandas,
  demandaAnexos,
  demandaComentarios,
  demandaQuadros,
  demandaQuadroMembros,
  demandaRotinas,
  demandaChecklist,
  demandaFechamentos,
  demandaParticipantes,
  users,
  empresas,
  notifications,
} from '../db/schema.js'
import { agoraSqlite, ehDiaNaoUtil, hojeBrString } from '../lib/dataBr.js'
import { registrarAuditoria } from '../lib/auditoria.js'

// Demandas estilo Trello (João/Jéssica, 2026-12-07). Antes: 1 board por
// empresa, só admin criava. Agora: vários quadros por empresa (sem membros =
// todo mundo da empresa vê; com membros = só eles + superAdmin), qualquer um
// cria cartão, prioridade em 4 níveis, checklist, "esperando alguém" /
// "precisa de aprovação", rotinas que geram cartão sozinhas, Meu dia,
// fechamento do dia e revisão de sexta.
//
// Ajuste do João (mesmo dia): o cartão é PESSOAL. Só aparece pra quem criou,
// pro responsável, pra quem está sendo esperado e pras pessoas adicionadas
// no cartão. Ninguém começa vendo o dos outros. O líder (admin) não vê no
// quadro: acompanha pela aba Acompanhamento e pelas Rotinas.

const FASES_PADRAO = ['A Fazer', 'Em Andamento', 'Aguardando', 'Concluído']
const PRIORIDADES = ['critica', 'alta', 'normal', 'programada'] as const
type Ctx = { user: { id: number; role: string; empresaId: number; superAdmin: boolean }; empresaId: number }

async function criarFasesPadrao(quadroId: number, empresaId: number) {
  await db.insert(demandaEstagios).values(FASES_PADRAO.map((nome, i) => ({ empresaId, quadroId, nome, ordem: i, concluido: nome === 'Concluído' })))
}

// Toda empresa tem pelo menos o quadro "Geral" (nasce na primeira visita).
async function garantirQuadroPadrao(empresaId: number) {
  const existe = await db.query.demandaQuadros.findFirst({ where: eq(demandaQuadros.empresaId, empresaId) })
  if (existe) return
  const [q] = await db.insert(demandaQuadros).values({ empresaId, nome: 'Geral' }).returning({ id: demandaQuadros.id })
  // Fases antigas sem quadro (empresa criada entre a migração e agora) entram nele.
  const soltas = await db.query.demandaEstagios.findMany({ where: and(eq(demandaEstagios.empresaId, empresaId), isNull(demandaEstagios.quadroId)) })
  if (soltas.length) {
    await db.update(demandaEstagios).set({ quadroId: q.id }).where(and(eq(demandaEstagios.empresaId, empresaId), isNull(demandaEstagios.quadroId)))
    await db.update(demandas).set({ quadroId: q.id }).where(and(eq(demandas.empresaId, empresaId), isNull(demandas.quadroId)))
  } else {
    await criarFasesPadrao(q.id, empresaId)
  }
}

async function fasesDoQuadro(quadroId: number) {
  return db.query.demandaEstagios.findMany({ where: eq(demandaEstagios.quadroId, quadroId), orderBy: (e, { asc }) => [asc(e.ordem)] })
}

async function membrosDe(quadroId: number) {
  return (await db.select({ userId: demandaQuadroMembros.userId }).from(demandaQuadroMembros).where(eq(demandaQuadroMembros.quadroId, quadroId))).map((m) => m.userId)
}

function podeVerQuadro(ctx: Ctx, quadro: { empresaId: number; criadoPorId: number | null }, membros: number[]) {
  if (ctx.user.superAdmin) return true
  if (membros.length === 0) return quadro.empresaId === ctx.user.empresaId || quadro.empresaId === ctx.empresaId
  return membros.includes(ctx.user.id) || quadro.criadoPorId === ctx.user.id
}

async function quadroComAcesso(ctx: Ctx, quadroId: number) {
  const quadro = await db.query.demandaQuadros.findFirst({ where: eq(demandaQuadros.id, quadroId) })
  if (!quadro) throw new TRPCError({ code: 'NOT_FOUND', message: 'Quadro não encontrado' })
  const membros = await membrosDe(quadroId)
  if (!podeVerQuadro(ctx, quadro, membros)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Você não participa deste quadro' })
  return { quadro, membros }
}

function podeGerenciarQuadro(ctx: Ctx, quadro: { criadoPorId: number | null }) {
  return ctx.user.superAdmin || ctx.user.role === 'admin' || quadro.criadoPorId === ctx.user.id
}

function ehLider(ctx: Ctx) {
  return ctx.user.superAdmin || ctx.user.role === 'admin'
}

// Cartões em que a pessoa está envolvida.
function envolvido(userId: number) {
  return or(
    eq(demandas.criadoPorId, userId),
    eq(demandas.atribuidoParaId, userId),
    eq(demandas.aguardandoUserId, userId),
    sql`${demandas.id} IN (SELECT demanda_id FROM demanda_participantes WHERE user_id = ${userId})`
  )
}

async function participantesDe(demandaId: number) {
  return (await db.select({ userId: demandaParticipantes.userId }).from(demandaParticipantes).where(eq(demandaParticipantes.demandaId, demandaId))).map((p) => p.userId)
}

async function demandaComAcesso(ctx: Ctx, id: number) {
  const demanda = await db.query.demandas.findFirst({ where: eq(demandas.id, id) })
  if (!demanda) throw new TRPCError({ code: 'NOT_FOUND', message: 'Demanda não encontrada' })
  if (demanda.quadroId) await quadroComAcesso(ctx, demanda.quadroId)
  else if (demanda.empresaId !== ctx.empresaId && !ctx.user.superAdmin) throw new TRPCError({ code: 'NOT_FOUND', message: 'Demanda não encontrada' })
  const u = ctx.user.id
  const meu = demanda.criadoPorId === u || demanda.atribuidoParaId === u || demanda.aguardandoUserId === u || (await participantesDe(id)).includes(u)
  // líder abre pelo Acompanhamento/Rotinas pra acompanhar
  if (!meu && !ehLider(ctx)) throw new TRPCError({ code: 'NOT_FOUND', message: 'Este cartão não é seu' })
  return demanda
}

async function salvarParticipantes(demandaId: number, ids: number[], ctx: Ctx, titulo: string) {
  const antes = await participantesDe(demandaId)
  const novos = [...new Set(ids)]
  await db.delete(demandaParticipantes).where(eq(demandaParticipantes.demandaId, demandaId))
  if (novos.length) await db.insert(demandaParticipantes).values(novos.map((userId) => ({ demandaId, userId })))
  for (const id of novos.filter((n) => !antes.includes(n))) await avisar(id, 'Você foi adicionado numa demanda', titulo, ctx.user.id)
}

function podeEditarDemanda(ctx: Ctx, d: { criadoPorId: number; atribuidoParaId: number | null }) {
  return ctx.user.superAdmin || ctx.user.role === 'admin' || d.criadoPorId === ctx.user.id || d.atribuidoParaId === ctx.user.id
}

async function avisar(userId: number | null | undefined, title: string, message: string, exceto?: number) {
  if (!userId || userId === exceto) return
  await db.insert(notifications).values({ vendedorId: userId, type: 'demanda_atribuida', title, message })
}

// ── Rotinas ──────────────────────────────────────────────────────────────
// Roda "preguiçoso" (ao abrir o quadro ou o Meu dia): cria o cartão de hoje
// das rotinas que vencem hoje e ainda não foram geradas. Sem processo 24h.
function rotinaVenceHoje(r: { frequencia: string; diaSemana: number | null; diaMes: number | null }, hoje: string) {
  const d = new Date(`${hoje}T12:00:00Z`)
  if (r.frequencia === 'diaria') return !ehDiaNaoUtil(d)
  if (r.frequencia === 'semanal') return d.getUTCDay() === (r.diaSemana ?? 1)
  if (r.frequencia === 'mensal') {
    const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    return d.getUTCDate() === Math.min(r.diaMes ?? 1, ultimoDia)
  }
  return false
}

async function gerarRotinas(quadroIds: number[]) {
  if (!quadroIds.length) return
  const hoje = hojeBrString()
  const pendente = or(isNull(demandaRotinas.ultimaGeracao), ne(demandaRotinas.ultimaGeracao, hoje))
  const rotinas = await db.query.demandaRotinas.findMany({
    where: and(eq(demandaRotinas.ativo, true), pendente, inArray(demandaRotinas.quadroId, quadroIds)),
    with: { quadro: true },
  })
  for (const r of rotinas) {
    if (!rotinaVenceHoje(r, hoje)) continue
    // marca antes de inserir: duas abas abrindo juntas não geram 2 cartões
    const marcou = await db
      .update(demandaRotinas)
      .set({ ultimaGeracao: hoje })
      .where(and(eq(demandaRotinas.id, r.id), pendente))
      .returning({ id: demandaRotinas.id })
    if (!marcou.length) continue
    const fases = await fasesDoQuadro(r.quadroId)
    if (!fases.length) continue
    await db.insert(demandas).values({
      empresaId: r.quadro.empresaId,
      quadroId: r.quadroId,
      estagioId: fases[0].id,
      titulo: r.titulo,
      descricao: r.descricao,
      criadoPorId: r.criadoPorId ?? r.responsavelId ?? 1,
      atribuidoParaId: r.responsavelId,
      prioridade: r.prioridade,
      dataLimite: hoje,
      rotinaId: r.id,
      ordem: 0,
    })
  }
}

// Quadros que a pessoa enxerga (só da empresa ativa, ou de todas pro Meu dia).
async function quadrosVisiveis(ctx: Ctx, soEmpresaAtiva: boolean) {
  const quadros = await db.query.demandaQuadros.findMany({
    where: and(eq(demandaQuadros.arquivado, false), soEmpresaAtiva ? eq(demandaQuadros.empresaId, ctx.empresaId) : undefined),
    with: { membros: { columns: { userId: true } } },
    orderBy: (q, { asc }) => [asc(q.id)],
  })
  return quadros.filter((q) => {
    const membros = q.membros.map((m) => m.userId)
    // No Meu dia (todas as empresas) quadro aberto só conta se for da empresa da pessoa.
    if (!soEmpresaAtiva && membros.length === 0 && !ctx.user.superAdmin) return q.empresaId === ctx.user.empresaId || q.empresaId === ctx.empresaId
    return podeVerQuadro(ctx, q, membros)
  })
}

function foraDasFinais(finais: number[]) {
  return finais.length ? sql`${demandas.estagioId} NOT IN (${sql.join(finais.map((f) => sql`${f}`), sql`, `)})` : sql`1=1`
}

async function fasesFinais(quadroIds: number[]) {
  if (!quadroIds.length) return []
  return (
    await db
      .select({ id: demandaEstagios.id })
      .from(demandaEstagios)
      .where(and(inArray(demandaEstagios.quadroId, quadroIds), eq(demandaEstagios.concluido, true)))
  ).map((f) => f.id)
}

const cardWith = {
  atribuidoPara: { columns: { id: true, name: true } },
  criadoPor: { columns: { id: true, name: true } },
  aguardandoUser: { columns: { id: true, name: true } },
  anexos: { columns: { id: true } },
  comentarios: { columns: { id: true } },
  checklist: { columns: { id: true, feito: true } },
  participantes: { columns: { userId: true } },
} as const

export const demandasRouter = router({
  // ── Quadros ────────────────────────────────────────────────────────────
  quadros: router({
    listar: protectedProcedure.query(async ({ ctx }) => {
      await garantirQuadroPadrao(ctx.empresaId)
      const lista = await quadrosVisiveis(ctx, true)
      const ids = lista.map((q) => q.id)
      const nomes = ids.length
        ? await db
            .select({ quadroId: demandaQuadroMembros.quadroId, id: users.id, name: users.name })
            .from(demandaQuadroMembros)
            .innerJoin(users, eq(users.id, demandaQuadroMembros.userId))
            .where(inArray(demandaQuadroMembros.quadroId, ids))
        : []
      return lista.map((q) => ({
        id: q.id,
        nome: q.nome,
        cor: q.cor,
        criadoPorId: q.criadoPorId,
        membros: nomes.filter((n) => n.quadroId === q.id).map((n) => ({ id: n.id, name: n.name })),
        podeGerenciar: podeGerenciarQuadro(ctx, q),
      }))
    }),

    salvar: protectedProcedure
      .input(z.object({ id: z.number().optional(), nome: z.string().min(1).max(60), cor: z.string().optional(), membrosIds: z.array(z.number()).default([]) }))
      .mutation(async ({ ctx, input }) => {
        let quadroId = input.id
        if (quadroId) {
          const { quadro } = await quadroComAcesso(ctx, quadroId)
          if (!podeGerenciarQuadro(ctx, quadro)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem criou o quadro ou um administrador pode alterar.' })
          await db.update(demandaQuadros).set({ nome: input.nome.trim(), ...(input.cor && { cor: input.cor }) }).where(eq(demandaQuadros.id, quadroId))
        } else {
          const [q] = await db
            .insert(demandaQuadros)
            .values({ empresaId: ctx.empresaId, nome: input.nome.trim(), cor: input.cor ?? 'gold', criadoPorId: ctx.user.id })
            .returning({ id: demandaQuadros.id })
          quadroId = q.id
          await criarFasesPadrao(quadroId, ctx.empresaId)
        }
        // Quadro privado: quem cria entra junto, senão perderia o acesso.
        const membros = [...new Set(input.membrosIds)]
        if (membros.length && !membros.includes(ctx.user.id)) membros.push(ctx.user.id)
        await db.delete(demandaQuadroMembros).where(eq(demandaQuadroMembros.quadroId, quadroId))
        if (membros.length) await db.insert(demandaQuadroMembros).values(membros.map((userId) => ({ quadroId: quadroId!, userId })))
        return { id: quadroId }
      }),

    arquivar: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
      const { quadro } = await quadroComAcesso(ctx, input.id)
      if (!podeGerenciarQuadro(ctx, quadro)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem criou o quadro ou um administrador pode arquivar.' })
      await db.update(demandaQuadros).set({ arquivado: true }).where(eq(demandaQuadros.id, input.id))
      return { success: true }
    }),
  }),

  // ── Fases ──────────────────────────────────────────────────────────────
  estagiosListar: protectedProcedure.input(z.object({ quadroId: z.number() })).query(async ({ ctx, input }) => {
    await quadroComAcesso(ctx, input.quadroId)
    return fasesDoQuadro(input.quadroId)
  }),

  estagioCriar: protectedProcedure.input(z.object({ quadroId: z.number(), nome: z.string().min(1).max(40) })).mutation(async ({ ctx, input }) => {
    const { quadro } = await quadroComAcesso(ctx, input.quadroId)
    if (!podeGerenciarQuadro(ctx, quadro)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Sem permissão para mudar as fases deste quadro.' })
    const fases = await fasesDoQuadro(input.quadroId)
    const final = fases.find((e) => e.concluido)
    const ordem = final ? final.ordem : (fases.at(-1)?.ordem ?? -1) + 1
    await db.insert(demandaEstagios).values({ empresaId: quadro.empresaId, quadroId: input.quadroId, nome: input.nome.trim(), ordem })
    if (final) await db.update(demandaEstagios).set({ ordem: ordem + 1 }).where(eq(demandaEstagios.id, final.id))
    return { success: true }
  }),

  estagioRenomear: protectedProcedure.input(z.object({ id: z.number(), nome: z.string().min(1).max(40) })).mutation(async ({ ctx, input }) => {
    const estagio = await db.query.demandaEstagios.findFirst({ where: eq(demandaEstagios.id, input.id) })
    if (!estagio?.quadroId) throw new Error('Fase não encontrada')
    const { quadro } = await quadroComAcesso(ctx, estagio.quadroId)
    if (!podeGerenciarQuadro(ctx, quadro)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Sem permissão para mudar as fases deste quadro.' })
    await db.update(demandaEstagios).set({ nome: input.nome.trim() }).where(eq(demandaEstagios.id, input.id))
    return { success: true }
  }),

  estagioExcluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const estagio = await db.query.demandaEstagios.findFirst({ where: eq(demandaEstagios.id, input.id) })
    if (!estagio?.quadroId) throw new Error('Fase não encontrada')
    const { quadro } = await quadroComAcesso(ctx, estagio.quadroId)
    if (!podeGerenciarQuadro(ctx, quadro)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Sem permissão para mudar as fases deste quadro.' })
    const emUso = await db.query.demandas.findFirst({ where: eq(demandas.estagioId, input.id) })
    if (emUso) throw new Error('Só dá pra excluir uma fase sem nenhuma demanda dentro. Mova ou exclua as demandas primeiro.')
    await db.delete(demandaEstagios).where(eq(demandaEstagios.id, input.id))
    return { success: true }
  }),

  // Pessoas do grupo todo (responsável / esperando / membros do quadro).
  pessoas: protectedProcedure.query(async () => {
    return db
      .select({ id: users.id, name: users.name, empresaNome: empresas.nome })
      .from(users)
      .innerJoin(empresas, eq(empresas.id, users.empresaId))
      .where(eq(users.isActive, true))
      .orderBy(asc(users.name))
  }),

  // ── Cartões ────────────────────────────────────────────────────────────
  listar: protectedProcedure.input(z.object({ quadroId: z.number() })).query(async ({ ctx, input }) => {
    await quadroComAcesso(ctx, input.quadroId)
    await gerarRotinas([input.quadroId])
    return db.query.demandas.findMany({
      where: and(eq(demandas.quadroId, input.quadroId), envolvido(ctx.user.id)),
      with: cardWith,
      orderBy: [asc(demandas.ordem), desc(demandas.createdAt)],
    })
  }),

  detalhe: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    await demandaComAcesso(ctx, input.id)
    const demanda = await db.query.demandas.findFirst({
      where: eq(demandas.id, input.id),
      with: {
        atribuidoPara: { columns: { id: true, name: true } },
        criadoPor: { columns: { id: true, name: true } },
        aguardandoUser: { columns: { id: true, name: true } },
        empresa: { columns: { id: true, nome: true } },
        quadro: { columns: { id: true, nome: true } },
        estagio: { columns: { id: true, nome: true, concluido: true } },
        checklist: { orderBy: (c, { asc }) => [asc(c.ordem), asc(c.id)] },
        participantes: { with: { user: { columns: { id: true, name: true } } } },
        anexos: { with: { enviadoPor: { columns: { id: true, name: true } } }, orderBy: (a, { desc }) => [desc(a.createdAt)] },
        comentarios: { with: { user: { columns: { id: true, name: true } } }, orderBy: (c, { asc }) => [asc(c.createdAt)] },
      },
    })
    if (!demanda) throw new Error('Demanda não encontrada')
    return {
      ...demanda,
      podeEditar: podeEditarDemanda(ctx, demanda),
      podeExcluir: ctx.user.superAdmin || ctx.user.role === 'admin' || demanda.criadoPorId === ctx.user.id,
    }
  }),

  criar: protectedProcedure
    .input(
      z.object({
        quadroId: z.number(),
        estagioId: z.number().optional(),
        titulo: z.string().min(1, 'Dê um título pra demanda'),
        descricao: z.string().optional(),
        atribuidoParaId: z.number().optional(),
        prioridade: z.enum(PRIORIDADES).optional(),
        dataLimite: z.string().optional(),
        lembreteEm: z.string().optional(),
        aguardandoTipo: z.enum(['pessoa', 'aprovacao']).nullable().optional(),
        aguardandoUserId: z.number().nullable().optional(),
        mostrarPainelFinanceiro: z.boolean().optional(),
        checklist: z.array(z.string()).optional(),
        participantesIds: z.array(z.number()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { quadro } = await quadroComAcesso(ctx, input.quadroId)
      const fases = await fasesDoQuadro(input.quadroId)
      const fase = fases.find((f) => f.id === input.estagioId) ?? fases[0]
      if (!fase) throw new Error('Quadro sem fases')

      const [{ maiorOrdem }] = await db.select({ maiorOrdem: max(demandas.ordem) }).from(demandas).where(eq(demandas.estagioId, fase.id))
      const [nova] = await db
        .insert(demandas)
        .values({
          empresaId: quadro.empresaId,
          quadroId: input.quadroId,
          estagioId: fase.id,
          titulo: input.titulo.trim(),
          descricao: input.descricao?.trim() || null,
          criadoPorId: ctx.user.id,
          // sem escolher ninguém, o cartão é de quem criou
          atribuidoParaId: input.atribuidoParaId ?? ctx.user.id,
          prioridade: input.prioridade ?? 'normal',
          dataLimite: input.dataLimite || null,
          lembreteEm: input.lembreteEm || null,
          aguardandoTipo: input.aguardandoUserId ? (input.aguardandoTipo ?? 'pessoa') : null,
          aguardandoUserId: input.aguardandoUserId ?? null,
          mostrarPainelFinanceiro: ctx.user.role === 'admin' ? (input.mostrarPainelFinanceiro ?? false) : false,
          ordem: (maiorOrdem ?? -1) + 1,
        })
        .returning({ id: demandas.id })

      const itens = (input.checklist ?? []).map((t) => t.trim()).filter(Boolean)
      if (itens.length) await db.insert(demandaChecklist).values(itens.map((texto, ordem) => ({ demandaId: nova.id, texto, ordem })))
      if (input.participantesIds?.length) await salvarParticipantes(nova.id, input.participantesIds, ctx, input.titulo.trim())

      await avisar(input.atribuidoParaId, 'Nova demanda pra você', input.titulo.trim(), ctx.user.id)
      if (input.aguardandoUserId)
        await avisar(input.aguardandoUserId, input.aguardandoTipo === 'aprovacao' ? 'Precisa da sua aprovação' : 'Estão esperando por você', input.titulo.trim(), ctx.user.id)

      await registrarAuditoria({ tabela: 'demandas', registroId: nova.id, acao: 'criar', alteradoPor: ctx.user.id })
      return { success: true, id: nova.id }
    }),

  editar: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        titulo: z.string().min(1).optional(),
        descricao: z.string().optional(),
        atribuidoParaId: z.number().nullable().optional(),
        prioridade: z.enum(PRIORIDADES).optional(),
        dataLimite: z.string().nullable().optional(),
        lembreteEm: z.string().nullable().optional(),
        aguardandoTipo: z.enum(['pessoa', 'aprovacao']).nullable().optional(),
        aguardandoUserId: z.number().nullable().optional(),
        mostrarPainelFinanceiro: z.boolean().optional(),
        participantesIds: z.array(z.number()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const demanda = await demandaComAcesso(ctx, input.id)
      if (!podeEditarDemanda(ctx, demanda)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem criou, o responsável ou um administrador pode alterar.' })

      const reatribuiu = input.atribuidoParaId !== undefined && input.atribuidoParaId !== demanda.atribuidoParaId
      const novoAguardando = input.aguardandoUserId !== undefined && input.aguardandoUserId !== demanda.aguardandoUserId

      await db
        .update(demandas)
        .set({
          ...(input.titulo !== undefined && { titulo: input.titulo.trim() }),
          ...(input.descricao !== undefined && { descricao: input.descricao.trim() || null }),
          ...(input.atribuidoParaId !== undefined && { atribuidoParaId: input.atribuidoParaId }),
          ...(input.prioridade !== undefined && { prioridade: input.prioridade }),
          ...(input.dataLimite !== undefined && { dataLimite: input.dataLimite }),
          ...(input.lembreteEm !== undefined && { lembreteEm: input.lembreteEm }),
          ...(input.aguardandoUserId !== undefined && {
            aguardandoUserId: input.aguardandoUserId,
            aguardandoTipo: input.aguardandoUserId ? (input.aguardandoTipo ?? 'pessoa') : null,
          }),
          ...(input.mostrarPainelFinanceiro !== undefined && ctx.user.role === 'admin' && { mostrarPainelFinanceiro: input.mostrarPainelFinanceiro }),
          updatedAt: agoraSqlite(),
        })
        .where(eq(demandas.id, input.id))

      const titulo = input.titulo?.trim() ?? demanda.titulo
      if (input.participantesIds) await salvarParticipantes(input.id, input.participantesIds, ctx, titulo)
      if (reatribuiu) await avisar(input.atribuidoParaId, 'Nova demanda pra você', titulo, ctx.user.id)
      if (novoAguardando)
        await avisar(
          input.aguardandoUserId,
          (input.aguardandoTipo ?? demanda.aguardandoTipo) === 'aprovacao' ? 'Precisa da sua aprovação' : 'Estão esperando por você',
          titulo,
          ctx.user.id
        )

      await registrarAuditoria({ tabela: 'demandas', registroId: input.id, acao: 'editar', alteradoPor: ctx.user.id })
      return { success: true }
    }),

  // Quem estava sendo esperado responde: "Feito / Aprovado" libera o cartão.
  liberarEspera: protectedProcedure.input(z.object({ id: z.number(), comentario: z.string().optional() })).mutation(async ({ ctx, input }) => {
    const demanda = await demandaComAcesso(ctx, input.id)
    if (demanda.aguardandoUserId !== ctx.user.id && !podeEditarDemanda(ctx, demanda)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Sem permissão' })
    await db.update(demandas).set({ aguardandoUserId: null, aguardandoTipo: null, updatedAt: agoraSqlite() }).where(eq(demandas.id, input.id))
    const texto = `${demanda.aguardandoTipo === 'aprovacao' ? '✅ Aprovado' : '✅ Feito'}${input.comentario?.trim() ? `: ${input.comentario.trim()}` : ''}`
    await db.insert(demandaComentarios).values({ demandaId: input.id, userId: ctx.user.id, texto })
    await avisar(
      demanda.atribuidoParaId ?? demanda.criadoPorId,
      demanda.aguardandoTipo === 'aprovacao' ? 'Demanda aprovada' : 'Pode seguir com a demanda',
      demanda.titulo,
      ctx.user.id
    )
    return { success: true }
  }),

  mover: protectedProcedure.input(z.object({ id: z.number(), estagioId: z.number(), ordem: z.number() })).mutation(async ({ ctx, input }) => {
    const demanda = await demandaComAcesso(ctx, input.id)
    const novaFase = await db.query.demandaEstagios.findFirst({ where: eq(demandaEstagios.id, input.estagioId) })
    if (!novaFase || novaFase.quadroId !== demanda.quadroId) throw new Error('Fase não encontrada')
    await db
      .update(demandas)
      .set({
        estagioId: input.estagioId,
        ordem: input.ordem,
        concluidoEm: novaFase.concluido ? demanda.concluidoEm ?? agoraSqlite() : null,
        updatedAt: agoraSqlite(),
      })
      .where(eq(demandas.id, input.id))
    if (novaFase.id !== demanda.estagioId) await registrarAuditoria({ tabela: 'demandas', registroId: input.id, acao: 'mudar_etapa', alteradoPor: ctx.user.id })
    return { success: true }
  }),

  // Atalho do Meu dia: manda o cartão pra fase "Concluído" do quadro dele.
  concluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const demanda = await demandaComAcesso(ctx, input.id)
    const final = (await fasesDoQuadro(demanda.quadroId!)).find((f) => f.concluido)
    if (!final) throw new Error('Este quadro não tem fase de concluído')
    await db.update(demandas).set({ estagioId: final.id, concluidoEm: agoraSqlite(), updatedAt: agoraSqlite() }).where(eq(demandas.id, input.id))
    await registrarAuditoria({ tabela: 'demandas', registroId: input.id, acao: 'mudar_etapa', alteradoPor: ctx.user.id })
    return { success: true }
  }),

  excluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const demanda = await demandaComAcesso(ctx, input.id)
    if (!(ctx.user.superAdmin || ctx.user.role === 'admin' || demanda.criadoPorId === ctx.user.id))
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem criou ou um administrador pode excluir.' })
    await db.delete(demandas).where(eq(demandas.id, input.id))
    await registrarAuditoria({ tabela: 'demandas', registroId: input.id, acao: 'excluir', alteradoPor: ctx.user.id })
    return { success: true }
  }),

  // ── Checklist ──────────────────────────────────────────────────────────
  checklistAdicionar: protectedProcedure.input(z.object({ demandaId: z.number(), texto: z.string().min(1).max(300) })).mutation(async ({ ctx, input }) => {
    await demandaComAcesso(ctx, input.demandaId)
    const [{ m }] = await db.select({ m: max(demandaChecklist.ordem) }).from(demandaChecklist).where(eq(demandaChecklist.demandaId, input.demandaId))
    await db.insert(demandaChecklist).values({ demandaId: input.demandaId, texto: input.texto.trim(), ordem: (m ?? -1) + 1 })
    return { success: true }
  }),
  checklistMarcar: protectedProcedure.input(z.object({ id: z.number(), feito: z.boolean() })).mutation(async ({ ctx, input }) => {
    const item = await db.query.demandaChecklist.findFirst({ where: eq(demandaChecklist.id, input.id) })
    if (!item) throw new Error('Item não encontrado')
    await demandaComAcesso(ctx, item.demandaId)
    await db
      .update(demandaChecklist)
      .set({ feito: input.feito, feitoPorId: input.feito ? ctx.user.id : null, feitoEm: input.feito ? agoraSqlite() : null })
      .where(eq(demandaChecklist.id, input.id))
    return { success: true }
  }),
  checklistExcluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const item = await db.query.demandaChecklist.findFirst({ where: eq(demandaChecklist.id, input.id) })
    if (!item) throw new Error('Item não encontrado')
    await demandaComAcesso(ctx, item.demandaId)
    await db.delete(demandaChecklist).where(eq(demandaChecklist.id, input.id))
    return { success: true }
  }),

  comentar: protectedProcedure.input(z.object({ demandaId: z.number(), texto: z.string().min(1) })).mutation(async ({ ctx, input }) => {
    const demanda = await demandaComAcesso(ctx, input.demandaId)
    await db.insert(demandaComentarios).values({ demandaId: input.demandaId, userId: ctx.user.id, texto: input.texto.trim() })
    await avisar(demanda.atribuidoParaId, 'Comentário numa demanda sua', demanda.titulo, ctx.user.id)
    if (demanda.criadoPorId !== demanda.atribuidoParaId) await avisar(demanda.criadoPorId, 'Comentário numa demanda sua', demanda.titulo, ctx.user.id)
    return { success: true }
  }),

  anexar: protectedProcedure
    .input(z.object({ demandaId: z.number(), nomeArquivo: z.string(), path: z.string(), tamanho: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      await demandaComAcesso(ctx, input.demandaId)
      await db.insert(demandaAnexos).values({
        demandaId: input.demandaId,
        nomeArquivo: input.nomeArquivo,
        path: input.path,
        tamanho: input.tamanho ?? null,
        enviadoPorId: ctx.user.id,
      })
      return { success: true }
    }),

  excluirAnexo: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const anexo = await db.query.demandaAnexos.findFirst({ where: eq(demandaAnexos.id, input.id) })
    if (!anexo) throw new Error('Anexo não encontrado')
    await demandaComAcesso(ctx, anexo.demandaId)
    await db.delete(demandaAnexos).where(eq(demandaAnexos.id, input.id))
    return { success: true }
  }),

  // ── Meu dia ────────────────────────────────────────────────────────────
  // Tudo que é da pessoa nos quadros que ela vê (de todas as empresas).
  meuDia: protectedProcedure.query(async ({ ctx }) => {
    const hoje = hojeBrString()
    const sexta = new Date(`${hoje}T12:00:00Z`).getUTCDay() === 5
    const quadros = await quadrosVisiveis(ctx, false)
    const ids = quadros.map((q) => q.id)
    await gerarRotinas(ids)
    const fech = await db.query.demandaFechamentos.findMany({ where: and(eq(demandaFechamentos.userId, ctx.user.id), eq(demandaFechamentos.data, hoje)) })
    const base = { hoje, sexta, fechouDia: fech.some((f) => f.tipo === 'dia'), fechouSemana: fech.some((f) => f.tipo === 'semana') }
    if (!ids.length) return { ...base, minhas: [], esperandoMim: [], concluidasHoje: [] }

    const finais = await fasesFinais(ids)
    const withMeuDia = { ...cardWith, quadro: { columns: { id: true, nome: true } }, estagio: { columns: { id: true, nome: true } } } as const
    const minhas = await db.query.demandas.findMany({
      where: and(
        inArray(demandas.quadroId, ids),
        or(
          eq(demandas.atribuidoParaId, ctx.user.id),
          and(isNull(demandas.atribuidoParaId), eq(demandas.criadoPorId, ctx.user.id)),
          sql`${demandas.id} IN (SELECT demanda_id FROM demanda_participantes WHERE user_id = ${ctx.user.id})`
        ),
        foraDasFinais(finais)
      ),
      with: withMeuDia,
    })
    const esperandoMim = await db.query.demandas.findMany({
      where: and(inArray(demandas.quadroId, ids), eq(demandas.aguardandoUserId, ctx.user.id), foraDasFinais(finais)),
      with: withMeuDia,
    })
    const concluidasHoje = finais.length
      ? await db.query.demandas.findMany({
          where: and(
            inArray(demandas.quadroId, ids),
            eq(demandas.atribuidoParaId, ctx.user.id),
            inArray(demandas.estagioId, finais),
            sql`date(datetime(${demandas.concluidoEm}, '-3 hours')) = ${hoje}`
          ),
          columns: { id: true, titulo: true },
        })
      : []
    return { ...base, minhas, esperandoMim, concluidasHoje }
  }),

  fecharDia: protectedProcedure
    .input(
      z.object({
        tipo: z.enum(['dia', 'semana']),
        concluidas: z.string().optional(),
        pendentes: z.string().optional(),
        repassar: z.string().optional(),
        riscos: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const data = hojeBrString()
      const valores = { concluidas: input.concluidas ?? null, pendentes: input.pendentes ?? null, repassar: input.repassar ?? null, riscos: input.riscos ?? null }
      await db
        .insert(demandaFechamentos)
        .values({ userId: ctx.user.id, tipo: input.tipo, data, ...valores })
        .onConflictDoUpdate({ target: [demandaFechamentos.userId, demandaFechamentos.tipo, demandaFechamentos.data], set: valores })
      return { success: true }
    }),

  // ── Acompanhamento (gestor) ────────────────────────────────────────────
  // Por pessoa com cartão aberto na empresa ativa: abertas, atrasadas,
  // urgentes, esperando alguém, se fechou o dia e se fez a revisão de sexta.
  acompanhamento: adminProcedure.input(z.object({ data: z.string().optional() })).query(async ({ ctx, input }) => {
    const data = input.data ?? hojeBrString()
    const quadros = await quadrosVisiveis(ctx, true)
    const ids = quadros.map((q) => q.id)
    if (!ids.length) return { data, sexta: data, pessoas: [] }
    await gerarRotinas(ids)
    const finais = await fasesFinais(ids)
    const rotinasDoDia = await db
      .select({ atribuidoParaId: demandas.atribuidoParaId, estagioId: demandas.estagioId })
      .from(demandas)
      .where(and(inArray(demandas.quadroId, ids), sql`${demandas.rotinaId} IS NOT NULL`, sql`substr(${demandas.dataLimite}, 1, 10) = ${data}`))
    const abertas = await db
      .select({ atribuidoParaId: demandas.atribuidoParaId, dataLimite: demandas.dataLimite, prioridade: demandas.prioridade, aguardandoUserId: demandas.aguardandoUserId })
      .from(demandas)
      .where(and(inArray(demandas.quadroId, ids), foraDasFinais(finais)))
    // sexta-feira da semana (seg–dom) da data
    const d = new Date(`${data}T12:00:00Z`)
    const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
    d.setUTCDate(d.getUTCDate() + (5 - dow))
    const sexta = d.toISOString().slice(0, 10)
    const fechamentos = await db.query.demandaFechamentos.findMany({
      where: or(and(eq(demandaFechamentos.tipo, 'dia'), eq(demandaFechamentos.data, data)), and(eq(demandaFechamentos.tipo, 'semana'), eq(demandaFechamentos.data, sexta))),
    })
    const pessoasIds = [...new Set(abertas.map((a) => a.atribuidoParaId).filter((x): x is number => !!x))]
    const todos = [...new Set([...pessoasIds, ...fechamentos.map((f) => f.userId), ...rotinasDoDia.map((r) => r.atribuidoParaId).filter((x): x is number => !!x)])]
    const nomes = todos.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, todos)) : []
    return {
      data,
      sexta,
      pessoas: todos
        .map((id) => {
          const minhas = abertas.filter((a) => a.atribuidoParaId === id)
          return {
            id,
            nome: nomes.find((n) => n.id === id)?.name ?? `#${id}`,
            abertas: minhas.length,
            atrasadas: minhas.filter((a) => a.dataLimite && a.dataLimite.slice(0, 10) < data).length,
            urgentes: minhas.filter((a) => a.prioridade === 'critica' || a.prioridade === 'alta').length,
            esperando: minhas.filter((a) => a.aguardandoUserId).length,
            rotinasDia: rotinasDoDia.filter((r) => r.atribuidoParaId === id).length,
            rotinasFeitas: rotinasDoDia.filter((r) => r.atribuidoParaId === id && finais.includes(r.estagioId)).length,
            fechamentoDia: fechamentos.find((f) => f.userId === id && f.tipo === 'dia') ?? null,
            fechamentoSemana: fechamentos.find((f) => f.userId === id && f.tipo === 'semana') ?? null,
          }
        })
        .sort((a, b) => b.atrasadas - a.atrasadas || b.abertas - a.abertas),
    }
  }),

  // Líder clica na pessoa no Acompanhamento: cartões abertos dela.
  cartoesDaPessoa: adminProcedure.input(z.object({ userId: z.number() })).query(async ({ ctx, input }) => {
    const ids = (await quadrosVisiveis(ctx, true)).map((q) => q.id)
    if (!ids.length) return []
    const finais = await fasesFinais(ids)
    return db.query.demandas.findMany({
      where: and(inArray(demandas.quadroId, ids), eq(demandas.atribuidoParaId, input.userId), foraDasFinais(finais)),
      columns: { id: true, titulo: true, prioridade: true, dataLimite: true, quadroId: true, rotinaId: true, aguardandoUserId: true },
      with: { quadro: { columns: { nome: true } } },
      orderBy: (d, { asc }) => [asc(d.dataLimite)],
    })
  }),

  // ── Rotinas ────────────────────────────────────────────────────────────
  // Líder (admin) cria rotina pra qualquer pessoa e vê todas do quadro, com
  // "está sendo feita?". A pessoa cria as próprias e vê só as dela.
  rotinas: router({
    listar: protectedProcedure.input(z.object({ quadroId: z.number() })).query(async ({ ctx, input }) => {
      await quadroComAcesso(ctx, input.quadroId)
      await gerarRotinas([input.quadroId])
      const lider = ehLider(ctx)
      const lista = await db.query.demandaRotinas.findMany({
        where: and(
          eq(demandaRotinas.quadroId, input.quadroId),
          lider ? undefined : or(eq(demandaRotinas.responsavelId, ctx.user.id), eq(demandaRotinas.criadoPorId, ctx.user.id))
        ),
        with: { responsavel: { columns: { id: true, name: true } }, criadoPor: { columns: { id: true, name: true } } },
        orderBy: (r, { asc }) => [asc(r.titulo)],
      })
      if (!lista.length) return { lider, rotinas: [] }

      // Está sendo feita? Olha os cartões gerados nos últimos 30 dias.
      const hoje = hojeBrString()
      const inicio = new Date(`${hoje}T12:00:00Z`)
      inicio.setUTCDate(inicio.getUTCDate() - 29)
      const inicioIso = inicio.toISOString().slice(0, 10)
      const finais = await fasesFinais([input.quadroId])
      const cartoes = await db
        .select({ id: demandas.id, rotinaId: demandas.rotinaId, dataLimite: demandas.dataLimite, estagioId: demandas.estagioId, concluidoEm: demandas.concluidoEm })
        .from(demandas)
        .where(and(inArray(demandas.rotinaId, lista.map((r) => r.id)), sql`substr(${demandas.dataLimite}, 1, 10) >= ${inicioIso}`))

      return {
        lider,
        rotinas: lista.map((r) => {
          const meus = cartoes.filter((c) => c.rotinaId === r.id)
          const feito = (c: (typeof meus)[number]) => finais.includes(c.estagioId)
          const deHoje = meus.find((c) => c.dataLimite?.slice(0, 10) === hoje)
          const venceHoje = rotinaVenceHoje(r, hoje)
          // dias que deveriam ter acontecido (antes de hoje), desde que a rotina existe
          const criadaEm = r.createdAt.slice(0, 10)
          let esperadas = 0
          let feitas = 0
          let atrasadas = 0
          for (let d = new Date(`${inicioIso}T12:00:00Z`); d.toISOString().slice(0, 10) < hoje; d.setUTCDate(d.getUTCDate() + 1)) {
            const dia = d.toISOString().slice(0, 10)
            if (dia < criadaEm || !rotinaVenceHoje(r, dia)) continue
            esperadas++
            const c = meus.find((x) => x.dataLimite?.slice(0, 10) === dia)
            if (c && feito(c)) {
              feitas++
              const conclBr = c.concluidoEm ? new Date(new Date(c.concluidoEm.replace(' ', 'T') + 'Z').getTime() - 3 * 3600_000).toISOString().slice(0, 10) : dia
              if (conclBr > dia) atrasadas++
            }
          }
          return {
            ...r,
            podeMexer: lider || r.criadoPorId === ctx.user.id,
            hoje: !venceHoje ? 'nao_e_dia' : !deHoje ? 'nao_gerado' : feito(deHoje) ? 'feito' : 'pendente',
            cartaoHojeId: deHoje?.id ?? null,
            esperadas,
            feitas,
            feitasAtrasadas: atrasadas,
          }
        }),
      }
    }),
    salvar: protectedProcedure
      .input(
        z.object({
          id: z.number().optional(),
          quadroId: z.number(),
          titulo: z.string().min(1).max(120),
          descricao: z.string().optional(),
          responsavelId: z.number().nullable().optional(),
          frequencia: z.enum(['diaria', 'semanal', 'mensal']),
          diaSemana: z.number().int().min(1).max(5).nullable().optional(),
          diaMes: z.number().int().min(1).max(31).nullable().optional(),
          prioridade: z.enum(PRIORIDADES).default('normal'),
          ativo: z.boolean().default(true),
        })
      )
      .mutation(async ({ ctx, input }) => {
        await quadroComAcesso(ctx, input.quadroId)
        const lider = ehLider(ctx)
        if (input.id) {
          const r = await db.query.demandaRotinas.findFirst({ where: eq(demandaRotinas.id, input.id) })
          if (!r) throw new Error('Rotina não encontrada')
          if (!lider && r.criadoPorId !== ctx.user.id) throw new TRPCError({ code: 'FORBIDDEN', message: 'Esta rotina foi criada pelo seu líder — só ele pode mudar.' })
        }
        const { id, ...dados } = input
        const valores = {
          ...dados,
          descricao: dados.descricao?.trim() || null,
          // quem não é líder só cria rotina pra si mesmo
          responsavelId: lider ? (dados.responsavelId ?? null) : ctx.user.id,
          diaSemana: dados.frequencia === 'semanal' ? (dados.diaSemana ?? 1) : null,
          diaMes: dados.frequencia === 'mensal' ? (dados.diaMes ?? 1) : null,
        }
        if (id) await db.update(demandaRotinas).set(valores).where(eq(demandaRotinas.id, id))
        else {
          await db.insert(demandaRotinas).values({ ...valores, criadoPorId: ctx.user.id })
          if (valores.responsavelId) await avisar(valores.responsavelId, 'Nova rotina pra você', input.titulo.trim(), ctx.user.id)
        }
        return { success: true }
      }),
    excluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
      const r = await db.query.demandaRotinas.findFirst({ where: eq(demandaRotinas.id, input.id) })
      if (!r) throw new Error('Rotina não encontrada')
      await quadroComAcesso(ctx, r.quadroId)
      if (!ehLider(ctx) && r.criadoPorId !== ctx.user.id) throw new TRPCError({ code: 'FORBIDDEN', message: 'Esta rotina foi criada pelo seu líder — só ele pode excluir.' })
      await db.delete(demandaRotinas).where(eq(demandaRotinas.id, input.id))
      return { success: true }
    }),
  }),

  // Demandas marcadas "mostrar no Painel Financeiro", de todas as empresas
  // que entram no painel — widget dentro de PainelFinanceiro.tsx.
  painelFinanceiro: featureProcedure('painel_financeiro').query(async () => {
    const abertas = await db.query.demandaEstagios.findMany({ where: eq(demandaEstagios.concluido, false), columns: { id: true } })
    const idsAbertos = abertas.map((e) => e.id)
    if (idsAbertos.length === 0) return []
    return db.query.demandas.findMany({
      where: and(eq(demandas.mostrarPainelFinanceiro, true), inArray(demandas.estagioId, idsAbertos)),
      with: {
        empresa: { columns: { id: true, nome: true } },
        atribuidoPara: { columns: { id: true, name: true } },
        estagio: { columns: { id: true, nome: true } },
      },
      orderBy: (d, { asc }) => [asc(d.dataLimite)],
    })
  }),
})
