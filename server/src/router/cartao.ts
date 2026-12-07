import { z } from 'zod'
import { desc, eq } from 'drizzle-orm'
import { router, protectedProcedure, featureProcedure } from './_base.js'
import { db } from '../db/client.js'
import { cartaoGastos, cartaoGastoAnexos } from '../db/schema.js'
import { CATEGORIAS_CARTAO, FORMAS_CARTAO, buscarGastosCartao, vendedoresComGasto } from '../lib/cartaoRelatorio.js'
import { mesReferenciaAtual } from '../lib/dataBr.js'
import { removerFechamento, salvarFechamento, salvarLimite, situacaoLimites } from '../lib/cartaoLimite.js'

const anexoInput = z.object({
  urlArquivo: z.string().min(1),
  nomeArquivo: z.string().min(1),
  tipoArquivo: z.string().optional(),
})

function exigirDescricao(input: { categoria: string; descricao?: string }) {
  if (input.categoria === 'outro' && !input.descricao?.trim()) throw new Error('Escreva o que foi o gasto (tipo "Outro")')
}

// Controle de gastos do cartão corporativo — pensado pro vendedor EXTERNO
// da Odin Compressores (visita → proposta → venda), mas não trava por
// canalVenda/empresa aqui no backend: quem decide quem usa é a permissão
// concedida em Permissões (mesmo espírito do resto do CRM — ver
// Sidebar.tsx). Cada gasto exige pelo menos 1 anexo (nota fiscal/cupom).
export const cartaoRouter = router({
  meusGastos: protectedProcedure.query(async ({ ctx }) => {
    const gastos = await db.query.cartaoGastos.findMany({
      where: eq(cartaoGastos.vendedorId, ctx.user.id),
      with: { anexos: true },
      orderBy: desc(cartaoGastos.data),
    })
    return gastos
  }),

  criar: protectedProcedure
    .input(
      z.object({
        data: z.string(),
        valor: z.number().positive('Valor precisa ser maior que zero'),
        // Obrigatório desde 2026-11-24 (pedido do João): tem que dizer o que é
        // o cupom/NF — almoço, gasolina etc. "Outro" exige a descrição.
        categoria: z.enum(CATEGORIAS_CARTAO, { errorMap: () => ({ message: 'Escolha o tipo do gasto (almoço, gasolina...)' }) }),
        descricao: z.string().optional(),
        // Cartão ou dinheiro (João, 2026-11-25) — obrigatório.
        formaPagamento: z.enum(FORMAS_CARTAO, { errorMap: () => ({ message: 'Diga se pagou no cartão de crédito ou em dinheiro' }) }),
        anexos: z.array(anexoInput).min(1, 'Anexe a nota fiscal ou o cupom fiscal'),
      })
    )
    .mutation(async ({ ctx, input }) => {
      exigirDescricao(input)
      const [gasto] = await db
        .insert(cartaoGastos)
        .values({
          vendedorId: ctx.user.id,
          data: input.data,
          valor: input.valor,
          categoria: input.categoria,
          descricao: input.descricao || null,
          formaPagamento: input.formaPagamento,
        })
        .returning()

      await db.insert(cartaoGastoAnexos).values(input.anexos.map((a) => ({ ...a, gastoId: gasto.id })))
      return { success: true }
    }),

  editar: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        data: z.string(),
        valor: z.number().positive('Valor precisa ser maior que zero'),
        // Obrigatório desde 2026-11-24 (pedido do João): tem que dizer o que é
        // o cupom/NF — almoço, gasolina etc. "Outro" exige a descrição.
        categoria: z.enum(CATEGORIAS_CARTAO, { errorMap: () => ({ message: 'Escolha o tipo do gasto (almoço, gasolina...)' }) }),
        descricao: z.string().optional(),
        formaPagamento: z.enum(FORMAS_CARTAO, { errorMap: () => ({ message: 'Diga se pagou no cartão de crédito ou em dinheiro' }) }),
      })
    )
    .mutation(async ({ ctx, input }) => {
      exigirDescricao(input)
      const gasto = await db.query.cartaoGastos.findFirst({ where: eq(cartaoGastos.id, input.id) })
      if (!gasto) throw new Error('Gasto não encontrado')
      if (gasto.vendedorId !== ctx.user.id) throw new Error('Acesso negado')

      await db
        .update(cartaoGastos)
        .set({ data: input.data, valor: input.valor, categoria: input.categoria, descricao: input.descricao || null, formaPagamento: input.formaPagamento })
        .where(eq(cartaoGastos.id, input.id))
      return { success: true }
    }),

  excluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const gasto = await db.query.cartaoGastos.findFirst({ where: eq(cartaoGastos.id, input.id) })
    if (!gasto) throw new Error('Gasto não encontrado')
    if (gasto.vendedorId !== ctx.user.id) throw new Error('Acesso negado')

    await db.delete(cartaoGastos).where(eq(cartaoGastos.id, input.id))
    return { success: true }
  }),

  // O admin principal (superAdmin) sempre viu o relatório geral (todas as
  // empresas juntas). Virou permissão delegável em 2026-09-22 (pedido do
  // João) — um admin comum concedido só vê os gastos da própria empresa
  // (senão vazaria gasto de vendedor de outra empresa pra quem não devia).
  // 2026-11-24: filtro por período (de/até) e por vendedor, agrupado por
  // vendedor — ver lib/cartaoRelatorio.ts (o PDF com anexos usa o mesmo).
  relatorio: featureProcedure('cartao_credito_relatorio')
    .input(z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), vendedorId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const mes = mesReferenciaAtual().slice(0, 7)
      const filtro = { de: input.de ?? `${mes}-01`, ate: input.ate ?? `${mes}-31`, vendedorId: input.vendedorId }
      // 2026-11-25: quem tem a permissão vê o grupo inteiro (Rubia/financeiro;
      // Sergio lança de várias empresas).
      const escopo = { superAdmin: true, empresaId: ctx.empresaId ?? null }
      const [dados, vendedores] = await Promise.all([buscarGastosCartao(escopo, filtro), vendedoresComGasto(escopo)])
      return { ...filtro, ...dados, vendedores }
    }),

  // ── Limite do cartão + fechamento da fatura (João/Jessica, 2026-12-07) ──
  // Cada um vê o próprio limite: quanto tem, quanto já usou no cartão nesta
  // fatura e quanto sobra. Dinheiro não desconta do limite.
  meuLimite: protectedProcedure.query(async ({ ctx }) => {
    const { ciclo, lista } = await situacaoLimites([ctx.user.id])
    const eu = lista.find((l) => l.userId === ctx.user.id)
    return { ciclo, limite: eu?.limite ?? null, usadoCartao: eu?.usadoCartao ?? 0, gastoDinheiro: eu?.gastoDinheiro ?? 0, disponivel: eu?.disponivel ?? null }
  }),

  // Financeiro (quem tem o relatório do cartão) vê e configura o limite de
  // cada um e informa o dia em que a fatura fechou.
  limites: featureProcedure('cartao_credito_relatorio').query(() => situacaoLimites()),

  salvarLimite: featureProcedure('cartao_credito_relatorio')
    .input(z.object({ userId: z.number(), limite: z.number().min(0).nullable() }))
    .mutation(async ({ input }) => {
      await salvarLimite(input.userId, input.limite)
      return { ok: true }
    }),

  salvarFechamento: featureProcedure('cartao_credito_relatorio')
    .input(z.object({ data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), remover: z.boolean().optional() }))
    .mutation(async ({ input }) => {
      if (input.remover) await removerFechamento(input.data)
      else await salvarFechamento(input.data)
      return { ok: true }
    }),
})
