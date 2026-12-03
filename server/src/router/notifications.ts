import { z } from 'zod'
import { and, desc, eq, inArray, like, not, or, sql } from 'drizzle-orm'
import { router, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { notifications } from '../db/schema.js'

// Avisos do Financeiro vão num sino próprio, separado do sininho geral
// (João, 2026-11-30): resposta de consulta/limite de crédito, crédito da
// cotação, comprovante de PIX e link de pagamento.
const ehFinanceiro = or(
  like(notifications.type, 'credito%'),
  inArray(notifications.type, ['pix_comprovante', 'link_pagamento']),
  and(eq(notifications.type, 'info'), like(notifications.title, 'Crédito %'))
)!

// Cadastro de cliente (João, 2026-12-03: "nas notificações separar isso
// também"): sino próprio — para aprovar (Isa), aprovado e devolvido (vendedor).
// Os avisos antigos eram type 'info' com título "Cadastro …".
const ehCadastro = or(like(notifications.type, 'cadastro_%'), and(eq(notifications.type, 'info'), like(notifications.title, 'Cadastro %')))!
const ehGeral = and(not(ehFinanceiro), not(ehCadastro))!

export const notificationsRouter = router({
  // Cada grupo com o seu limite — um monte de aviso de lead não empurra os
  // do Financeiro pra fora da lista (e vice-versa).
  list: protectedProcedure.query(async ({ ctx }) => {
    const [geral, financeiro, cadastro] = await Promise.all([
      db.query.notifications.findMany({
        where: and(eq(notifications.vendedorId, ctx.user.id), ehGeral),
        orderBy: [desc(notifications.createdAt)],
        limit: 50,
      }),
      db.query.notifications.findMany({
        where: and(eq(notifications.vendedorId, ctx.user.id), ehFinanceiro),
        orderBy: [desc(notifications.createdAt)],
        limit: 30,
      }),
      db.query.notifications.findMany({
        where: and(eq(notifications.vendedorId, ctx.user.id), ehCadastro),
        orderBy: [desc(notifications.createdAt)],
        limit: 30,
      }),
    ])
    return [
      ...geral.map((n) => ({ ...n, categoria: 'geral' as const })),
      ...financeiro.map((n) => ({ ...n, categoria: 'financeiro' as const })),
      ...cadastro.map((n) => ({ ...n, categoria: 'cadastro' as const })),
    ]
  }),

  markRead: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      await db
        .update(notifications)
        .set({ read: true })
        .where(and(eq(notifications.id, input.id), eq(notifications.vendedorId, ctx.user.id)))
      return { success: true }
    }),

  // "Marcar todas como lidas" de cada sino só mexe nos avisos daquele sino.
  markAllRead: protectedProcedure
    .input(z.object({ categoria: z.enum(['geral', 'financeiro', 'cadastro']) }).optional())
    .mutation(async ({ ctx, input }) => {
      const filtroCategoria = input?.categoria === 'financeiro' ? ehFinanceiro : input?.categoria === 'cadastro' ? ehCadastro : input?.categoria === 'geral' ? ehGeral : sql`1 = 1`
      await db
        .update(notifications)
        .set({ read: true })
        .where(and(eq(notifications.vendedorId, ctx.user.id), eq(notifications.read, false), filtroCategoria))
      return { success: true }
    }),
})
