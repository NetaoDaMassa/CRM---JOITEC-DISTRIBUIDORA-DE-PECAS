import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { router, adminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { metasMensais, users } from '../db/schema.js'
import { mesReferenciaAtual } from '../lib/dataBr.js'
import { getConfigNumero } from '../lib/configuracoes.js'
import { metasVigentesPorVendedor } from '../lib/metasVigentes.js'

export const metasRouter = router({
  listaMesCorrente: adminProcedure.query(async ({ ctx }) => {
    const mesAtual = mesReferenciaAtual()
    // Admin com carteira própria (ex: Pamela na Joitec Automação) também
    // entra na lista de metas — só o superAdmin fica de fora.
    // Inativo também fica de fora: o diretor (Guilherme Henrique, conta
    // inativa) aparecia na lista e ganhou meta de outro por engano em
    // 01/12/2026 (João: "tirar da tela de metas").
    const vendedores = await db.query.users.findMany({
      where: and(eq(users.empresaId, ctx.empresaId), eq(users.superAdmin, false), eq(users.isActive, true)),
      orderBy: (u, { asc }) => [asc(u.name)],
    })

    // Traz a meta vigente (a do mês, ou a mais recente de um mês anterior se
    // ninguém redefiniu ainda). `meta.herdadaDe` != null = veio de mês
    // passado, a tela mostra isso pro gestor.
    const metaPorVendedor = await metasVigentesPorVendedor(mesAtual)

    return vendedores.map((v) => ({
      vendedorId: v.id,
      nome: v.name,
      isActive: v.isActive,
      meta: metaPorVendedor.get(v.id) ?? null,
    }))
  }),

  definir: adminProcedure
    .input(
      z.object({
        vendedorId: z.number(),
        metaFaturamento: z.number().min(0).optional(),
        metaPctCarteiraAtivada: z.number().min(0).max(100).optional(),
        metaLigacoesDia: z.number().min(0).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const vendedor = await db.query.users.findFirst({ where: eq(users.id, input.vendedorId) })
      if (!vendedor || vendedor.empresaId !== ctx.empresaId) throw new Error('Vendedor inválido')

      const mesAtual = mesReferenciaAtual()
      const existente = await db.query.metasMensais.findFirst({
        where: and(eq(metasMensais.vendedorId, input.vendedorId), eq(metasMensais.mesReferencia, mesAtual)),
      })

      if (existente) {
        await db
          .update(metasMensais)
          .set({
            metaFaturamento: input.metaFaturamento,
            metaPctCarteiraAtivada: input.metaPctCarteiraAtivada,
            metaLigacoesDia: input.metaLigacoesDia ?? existente.metaLigacoesDia,
          })
          .where(eq(metasMensais.id, existente.id))
      } else {
        const metaLigacoesPadrao = await getConfigNumero('meta_ligacoes_dia_padrao', 25)
        await db.insert(metasMensais).values({
          vendedorId: input.vendedorId,
          mesReferencia: mesAtual,
          metaFaturamento: input.metaFaturamento,
          metaPctCarteiraAtivada: input.metaPctCarteiraAtivada,
          metaLigacoesDia: input.metaLigacoesDia ?? metaLigacoesPadrao,
        })
      }
      return { success: true }
    }),
})
