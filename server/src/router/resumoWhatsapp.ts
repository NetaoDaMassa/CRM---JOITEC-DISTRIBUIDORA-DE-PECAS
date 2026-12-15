// Resumo do dia do WhatsApp (João, 2026-12-15) — lib/resumoWhatsappDia.ts.
// Vendedor vê só o dele (todas as contas vinculadas); gestor/admin vê de
// quem é das empresas dele; superAdmin vê todos.
import { z } from 'zod'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { router, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { beemotikConversas, beemotikResumosDia, empresas, users } from '../db/schema.js'
import { idsDaPessoa } from '../lib/metaLigacoes.js'
import { contasDaPessoa } from '../lib/pabxone360.js'
import { conversasDoDia, gerarResumoDia, ontemBrString, pessoasDoDia, ResumoDiaSchema } from '../lib/resumoWhatsappDia.js'
import { agoraSqlite, hojeBrString } from '../lib/dataBr.js'

type Usuario = { id: number; role: string; superAdmin?: boolean | null }
const ehGestor = (u: Usuario) => u.role !== 'vendor' || !!u.superAdmin
const dataZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

// null = sem filtro (superAdmin). Gestor: todo mundo das empresas dele + ele mesmo.
async function quemPodeVer(u: Usuario): Promise<{ gestor: boolean; ids: number[] | null }> {
  if (u.superAdmin) return { gestor: true, ids: null }
  const proprios = await idsDaPessoa(u.id)
  if (!ehGestor(u)) return { gestor: false, ids: proprios }
  const empresaIds = [...new Set((await contasDaPessoa(u.id)).map((c) => c.empresaId))]
  const daEmpresa = empresaIds.length ? (await db.select({ id: users.id }).from(users).where(inArray(users.empresaId, empresaIds))).map((x) => x.id) : []
  return { gestor: true, ids: [...new Set([...proprios, ...daEmpresa])] }
}

async function garantirAcesso(u: Usuario, userId: number) {
  const { ids } = await quemPodeVer(u)
  if (ids && !ids.includes(userId)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Esse resumo é de outra pessoa' })
}

function lerDados(t: string | null) {
  if (!t) return null
  try {
    return ResumoDiaSchema.parse(JSON.parse(t))
  } catch {
    return null
  }
}

export const resumoWhatsappRouter = router({
  // Dias com conversa (últimos 30), mais novo primeiro — pro seletor.
  dias: protectedProcedure.query(async ({ ctx }) => {
    const { gestor, ids } = await quemPodeVer(ctx.user)
    const dono = sql<number>`coalesce(${beemotikConversas.transferidoParaId}, ${beemotikConversas.userId})`
    const dia = sql<string>`date(${beemotikConversas.iniciadaEm}, '-3 hours')`
    const desde = new Date(Date.now() - 31 * 86400e3).toISOString().slice(0, 19).replace('T', ' ')
    const rows = await db
      .selectDistinct({ dia })
      .from(beemotikConversas)
      .where(and(gte(beemotikConversas.iniciadaEm, desde), ids ? inArray(dono, ids) : undefined))
      .orderBy(sql`1 desc`)
    return { gestor, dias: rows.map((r) => r.dia).filter(Boolean), ontem: ontemBrString() }
  }),

  // Pessoas com conversa no dia + o resumo de cada uma.
  doDia: protectedProcedure.input(z.object({ data: dataZ })).query(async ({ ctx, input }) => {
    const { gestor, ids } = await quemPodeVer(ctx.user)
    const pessoas = await pessoasDoDia(input.data, ids)
    const uids = pessoas.map((p) => p.userId).filter(Boolean)
    const nomes = new Map(
      (uids.length
        ? await db.select({ id: users.id, nome: users.name, empresa: empresas.nome }).from(users).leftJoin(empresas, eq(empresas.id, users.empresaId)).where(inArray(users.id, uids))
        : []
      ).map((u) => [u.id, u])
    )
    const resumos = new Map(
      (uids.length ? await db.select().from(beemotikResumosDia).where(and(eq(beemotikResumosDia.data, input.data), inArray(beemotikResumosDia.userId, uids))) : []).map((r) => [r.userId, r])
    )
    return {
      gestor,
      pessoas: pessoas
        .map((p) => {
          const r = resumos.get(p.userId)
          const dados = lerDados(r?.dados ?? null)
          return {
            userId: p.userId,
            nome: nomes.get(p.userId)?.nome ?? '—',
            empresa: nomes.get(p.userId)?.empresa ?? null,
            total: Number(p.total),
            contatoMandou: Number(p.contatoMandou ?? 0),
            semCadastro: Number(p.semCadastro ?? 0),
            situacao: r?.situacao ?? null,
            erro: r?.erro ?? null,
            geradoEm: r?.geradoEm ?? null,
            lidoEm: r?.lidoEm ?? null,
            esperando: dados?.esperandoResposta.length ?? null,
            orcamentos: dados?.orcamentos.length ?? null,
            fechamentos: dados?.fechamentos.length ?? null,
            retornar: dados?.retornarHoje.length ?? null,
          }
        })
        .sort((a, b) => b.total - a.total),
    }
  }),

  // Resumo completo de uma pessoa num dia, com as conversas (pra mostrar
  // quem é cada número que a IA citou e abrir o resumo da Beemotik).
  detalhe: protectedProcedure.input(z.object({ data: dataZ, userId: z.number() })).query(async ({ ctx, input }) => {
    await garantirAcesso(ctx.user, input.userId)
    const r = await db.query.beemotikResumosDia.findFirst({ where: and(eq(beemotikResumosDia.userId, input.userId), eq(beemotikResumosDia.data, input.data)) })
    const conversas = await conversasDoDia(input.userId, input.data)
    return {
      situacao: r?.situacao ?? null,
      erro: r?.erro ?? null,
      geradoEm: r?.geradoEm ?? null,
      conversasNoResumo: r?.conversas ?? null,
      dados: lerDados(r?.dados ?? null),
      conversas,
    }
  }),

  // Aviso que trava a tela (igual Recados, João 2026-12-15): resumo pronto,
  // da própria pessoa, de dia que já acabou (últimos 3 dias), ainda não lido.
  pendenteLeitura: protectedProcedure.query(async ({ ctx }) => {
    const ids = await idsDaPessoa(ctx.user.id)
    const hoje = hojeBrString()
    const desde = new Date(Date.now() - 3 * 3600e3 - 3 * 86400e3).toISOString().slice(0, 10)
    const r = await db.query.beemotikResumosDia.findFirst({
      where: and(
        inArray(beemotikResumosDia.userId, ids),
        eq(beemotikResumosDia.situacao, 'ok'),
        isNull(beemotikResumosDia.lidoEm),
        lt(beemotikResumosDia.data, hoje),
        gte(beemotikResumosDia.data, desde)
      ),
      orderBy: desc(beemotikResumosDia.data),
    })
    return r ? { data: r.data, userId: r.userId } : null
  }),

  // Só a própria pessoa marca como lido (gestor abrindo não conta).
  marcarLido: protectedProcedure.input(z.object({ data: dataZ, userId: z.number() })).mutation(async ({ ctx, input }) => {
    const ids = await idsDaPessoa(ctx.user.id)
    if (!ids.includes(input.userId)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Esse resumo é de outra pessoa' })
    // Lê junto os dias anteriores ainda pendentes — o aviso mostra só o mais recente.
    await db
      .update(beemotikResumosDia)
      .set({ lidoEm: agoraSqlite() })
      .where(and(inArray(beemotikResumosDia.userId, ids), sql`${beemotikResumosDia.data} <= ${input.data}`, isNull(beemotikResumosDia.lidoEm), eq(beemotikResumosDia.situacao, 'ok')))
    return { ok: true }
  }),

  // "Gerar agora" / "Gerar de novo": roda em segundo plano; a tela fica
  // perguntando até sair de 'gerando'.
  gerar: protectedProcedure.input(z.object({ data: dataZ, userId: z.number() })).mutation(async ({ ctx, input }) => {
    await garantirAcesso(ctx.user, input.userId)
    void gerarResumoDia(input.userId, input.data).catch((e) => console.error('[resumo-whatsapp] gerar:', e))
    return { ok: true }
  }),
})
