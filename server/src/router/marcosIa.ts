import { z } from 'zod'
import { TRPCError } from '@trpc/server'
import { router, protectedProcedure, superAdminProcedure } from './_base.js'
import { conversaMarcos, minhasConversasMarcos, ErroMarcos, listarConversas, verConversa, marcosTemChave, MAX_LETRAS, perguntarAoMarcos, podeUsarMarcos, salvarConfigMarcos, situacaoMarcos, usoMarcos } from '../lib/marcosIa.js'
import { adicionarArquivos, arquivosDisponiveis, listarBase, relerFonte, removerFonte, salvarNota } from '../lib/marcosBase.js'

const marcosProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!(await podeUsarMarcos(ctx.user))) throw new TRPCError({ code: 'FORBIDDEN', message: 'O Marcos é só para o comercial.' })
  return next({ ctx })
})

export const marcosIaRouter = router({
  situacao: protectedProcedure.query(async ({ ctx }) => {
    // Sem a chave no servidor o botão só aparece pra direção.
    if (!(await podeUsarMarcos(ctx.user)) || (!marcosTemChave() && !ctx.user.superAdmin)) return { pode: false as const, bloqueio: null, restantes: 0, arquivosRestantes: 0 }
    return { pode: true as const, ...(await situacaoMarcos(ctx.user)) }
  }),
  conversa: marcosProcedure.input(z.object({ conversaId: z.string().uuid() })).query(({ ctx, input }) => conversaMarcos({ user: ctx.user, empresaId: ctx.empresaId }, input.conversaId)),
  minhasConversas: marcosProcedure.query(({ ctx }) => minhasConversasMarcos({ user: ctx.user, empresaId: ctx.empresaId })),
  perguntar: marcosProcedure
    .input(z.object({ conversaId: z.string().uuid(), pergunta: z.string().trim().min(1).max(MAX_LETRAS) }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await perguntarAoMarcos({ user: ctx.user, empresaId: ctx.empresaId }, input.conversaId, input.pergunta)
      } catch (e) {
        if (e instanceof ErroMarcos) throw new TRPCError({ code: 'BAD_REQUEST', message: e.message })
        throw e
      }
    }),
  conversas: superAdminProcedure
    .input(z.object({ userId: z.number().int().optional(), busca: z.string().trim().max(80).optional(), de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), soFora: z.boolean().optional(), pagina: z.number().int().min(1).default(1) }))
    .query(({ input }) => listarConversas(input)),
  verConversa: superAdminProcedure.input(z.object({ conversaId: z.string().uuid(), userId: z.number().int().nullable() })).query(({ input }) => verConversa(input.conversaId, input.userId)),
  uso: superAdminProcedure.query(() => usoMarcos()),
  // Base de conhecimento (só direção): catálogos de Arquivos/Mídia + anotações.
  base: superAdminProcedure.query(() => listarBase()),
  baseArquivos: superAdminProcedure.input(z.object({ busca: z.string().trim().max(80).optional() })).query(({ input }) => arquivosDisponiveis(input.busca)),
  baseAdicionar: superAdminProcedure.input(z.object({ arquivoIds: z.array(z.number().int()).min(1).max(50) })).mutation(({ ctx, input }) => adicionarArquivos(input.arquivoIds, ctx.user.id)),
  baseNota: superAdminProcedure
    .input(z.object({ id: z.number().int().optional(), titulo: z.string().trim().min(1).max(120), texto: z.string().trim().min(1).max(20_000), empresaId: z.number().int().nullable() }))
    .mutation(async ({ ctx, input }) => {
      try {
        await salvarNota(input, ctx.user.id)
      } catch (e) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: (e as Error).message })
      }
    }),
  baseRemover: superAdminProcedure.input(z.object({ id: z.number().int() })).mutation(({ input }) => removerFonte(input.id)),
  baseReler: superAdminProcedure.input(z.object({ id: z.number().int() })).mutation(({ input }) => relerFonte(input.id)),
  salvarConfig: superAdminProcedure
    .input(z.object({ ligado: z.boolean(), orcamento: z.number().min(0).max(5000), dias: z.number().int().min(1).max(365), porPessoa: z.number().int().min(1).max(500), reiniciar: z.boolean().default(false) }))
    .mutation(({ input }) => salvarConfigMarcos(input)),
})
