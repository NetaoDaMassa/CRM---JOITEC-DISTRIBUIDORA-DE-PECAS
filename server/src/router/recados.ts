import { z } from 'zod'
import { and, asc, count, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { empresas, recadoDestinatarios, recados, users } from '../db/schema.js'
import { agoraSqlite, hojeBrString } from '../lib/dataBr.js'
import { idsDaPessoa } from '../lib/metaLigacoes.js'

// Recados (João, 2026-12-10). Os destinatários são fotografados no envio
// (nome e empresa), então o histórico não muda se a pessoa sair ou trocar
// de empresa, e quem entrar depois não recebe recado velho.
export const FEATURE_RECADOS = 'dar_recados'

export async function podeDarRecado(user: { id: number; superAdmin?: boolean }): Promise<boolean> {
  return !!user.superAdmin || (await temFeature(user.id, FEATURE_RECADOS))
}

const senderProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!(await podeDarRecado(ctx.user))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Você não tem permissão para dar recados.' })
  return next({ ctx })
})

const imagemSchema = z.object({
  // Só arquivo que saiu do /upload/recado-imagem.
  path: z.string().regex(/^\/uploads\/recado-[0-9a-f-]{36}\.(jpg|png|webp|gif)$/),
  nome: z.string().max(200),
})
type Imagem = z.infer<typeof imagemSchema>

function lerImagens(v: string): Imagem[] {
  try {
    return JSON.parse(v) as Imagem[]
  } catch {
    return []
  }
}

const alvoSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('todas') }),
  z.object({ tipo: z.literal('empresas'), ids: z.array(z.number()).min(1, 'Escolha pelo menos uma empresa') }),
  z.object({ tipo: z.literal('pessoas'), ids: z.array(z.number()).min(1, 'Escolha pelo menos uma pessoa') }),
])

const camposRecado = {
  id: recados.id,
  titulo: recados.titulo,
  mensagem: recados.mensagem,
  imagens: recados.imagens,
  expiraEm: recados.expiraEm,
  autorNome: recados.autorNome,
  createdAt: recados.createdAt,
}

// Recado que a pessoa pode gerenciar: o autor ou o superAdmin.
async function recadoDoAutor(user: { id: number; superAdmin?: boolean }, id: number) {
  const r = await db.query.recados.findFirst({ where: eq(recados.id, id) })
  if (!r || (r.autorId !== user.id && !user.superAdmin)) throw new TRPCError({ code: 'NOT_FOUND', message: 'Recado não encontrado.' })
  return r
}

export const recadosRouter = router({
  podeDar: protectedProcedure.query(({ ctx }) => podeDarRecado(ctx.user)),

  // O que falta a pessoa ver — vira o aviso grande na tela.
  pendentes: protectedProcedure.query(async ({ ctx }) => {
    const linhas = await db
      .select(camposRecado)
      .from(recadoDestinatarios)
      .innerJoin(recados, eq(recados.id, recadoDestinatarios.recadoId))
      .where(and(eq(recadoDestinatarios.userId, ctx.user.id), isNull(recadoDestinatarios.vistoEm), isNull(recados.retiradoEm), or(isNull(recados.expiraEm), gte(recados.expiraEm, hojeBrString()))))
      .orderBy(asc(recados.id))
    return linhas.map((l) => ({ ...l, imagens: lerImagens(l.imagens) }))
  }),

  // Quem tem 2 logins (contas vinculadas) marca uma vez só.
  marcarVisto: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const ids = await idsDaPessoa(ctx.user.id)
    await db
      .update(recadoDestinatarios)
      .set({ vistoEm: agoraSqlite() })
      .where(and(eq(recadoDestinatarios.recadoId, input.id), inArray(recadoDestinatarios.userId, [ctx.user.id, ...ids]), isNull(recadoDestinatarios.vistoEm)))
    return { ok: true }
  }),

  recebidos: protectedProcedure.query(async ({ ctx }) => {
    const linhas = await db
      .select({ ...camposRecado, vistoEm: recadoDestinatarios.vistoEm })
      .from(recadoDestinatarios)
      .innerJoin(recados, eq(recados.id, recadoDestinatarios.recadoId))
      .where(and(eq(recadoDestinatarios.userId, ctx.user.id), isNull(recados.retiradoEm)))
      .orderBy(desc(recados.id))
      .limit(200)
    return linhas.map((l) => ({ ...l, imagens: lerImagens(l.imagens) }))
  }),

  opcoes: senderProcedure.query(async ({ ctx }) => {
    const [emps, pessoas] = await Promise.all([
      db.select({ id: empresas.id, nome: empresas.nome }).from(empresas).orderBy(asc(empresas.nome)),
      db
        .select({ id: users.id, nome: users.name, empresaId: users.empresaId })
        .from(users)
        .where(and(eq(users.isActive, true), ne(users.id, ctx.user.id)))
        .orderBy(asc(users.name)),
    ])
    return { empresas: emps, pessoas }
  }),

  criar: senderProcedure
    .input(
      z.object({
        titulo: z.string().trim().min(1, 'Escreva o título').max(120),
        mensagem: z.string().trim().max(5000),
        imagens: z.array(imagemSchema).max(10),
        alvo: alvoSchema,
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (!input.mensagem && !input.imagens.length) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Escreva o recado ou anexe uma imagem.' })
      const { alvo } = input
      const filtro = alvo.tipo === 'empresas' ? inArray(users.empresaId, alvo.ids) : alvo.tipo === 'pessoas' ? inArray(users.id, alvo.ids) : undefined
      const pessoas = await db
        .select({ id: users.id, nome: users.name, empresa: empresas.nome })
        .from(users)
        .innerJoin(empresas, eq(empresas.id, users.empresaId))
        .where(and(eq(users.isActive, true), ne(users.id, ctx.user.id), filtro))
      if (!pessoas.length) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Ninguém para receber esse recado.' })

      let alvoDescricao = 'Todas as empresas'
      if (alvo.tipo === 'empresas') alvoDescricao = [...new Set(pessoas.map((p) => p.empresa))].join(', ')
      if (alvo.tipo === 'pessoas') alvoDescricao = pessoas.length <= 3 ? pessoas.map((p) => p.nome).join(', ') : `${pessoas.length} pessoas escolhidas`

      const autor = await db.query.users.findFirst({ where: eq(users.id, ctx.user.id), columns: { name: true } })
      const [novo] = await db
        .insert(recados)
        .values({
          autorId: ctx.user.id,
          autorNome: autor?.name ?? 'Grupo Odin',
          titulo: input.titulo,
          mensagem: input.mensagem,
          imagens: JSON.stringify(input.imagens),
          alvo: alvo.tipo,
          alvoDescricao,
        })
        .returning({ id: recados.id })
      try {
        await db.insert(recadoDestinatarios).values(pessoas.map((p) => ({ recadoId: novo.id, userId: p.id, userNome: p.nome, empresaNome: p.empresa })))
      } catch (e) {
        await db.delete(recados).where(eq(recados.id, novo.id))
        throw e
      }
      return { id: novo.id, total: pessoas.length }
    }),

  // Autor vê os dele; superAdmin vê de todo mundo.
  enviados: senderProcedure.query(async ({ ctx }) => {
    const linhas = await db
      .select({
        ...camposRecado,
        alvoDescricao: recados.alvoDescricao,
        retiradoEm: recados.retiradoEm,
        retiradoPorNome: recados.retiradoPorNome,
        total: count(recadoDestinatarios.id),
        vistos: sql<number>`count(${recadoDestinatarios.vistoEm})`,
      })
      .from(recados)
      .leftJoin(recadoDestinatarios, eq(recadoDestinatarios.recadoId, recados.id))
      .where(ctx.user.superAdmin ? undefined : eq(recados.autorId, ctx.user.id))
      .groupBy(recados.id)
      .orderBy(desc(recados.id))
      .limit(300)
    return linhas.map((l) => ({ ...l, imagens: lerImagens(l.imagens) }))
  }),

  // Histórico de quem viu e quem falta.
  quemViu: senderProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    await recadoDoAutor(ctx.user, input.id)
    return db
      .select({ id: recadoDestinatarios.id, nome: recadoDestinatarios.userNome, empresa: recadoDestinatarios.empresaNome, vistoEm: recadoDestinatarios.vistoEm })
      .from(recadoDestinatarios)
      .where(eq(recadoDestinatarios.recadoId, input.id))
      .orderBy(asc(recadoDestinatarios.empresaNome), asc(recadoDestinatarios.userNome))
  }),

  // Tira da tela de quem ainda não viu; o histórico continua guardado.
  retirar: senderProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await recadoDoAutor(ctx.user, input.id)
    const quem = await db.query.users.findFirst({ where: eq(users.id, ctx.user.id), columns: { name: true } })
    await db.update(recados).set({ retiradoEm: agoraSqlite(), retiradoPorNome: quem?.name ?? null }).where(and(eq(recados.id, input.id), isNull(recados.retiradoEm)))
    return { ok: true }
  }),
})
