import { avisarVendedorPix, exigirComprovanteNoFechamento, gravarComprovanteDoFechamento, pixImpedeFaturar } from '../lib/adiantamentoPix.js'
import { z } from 'zod'
import { and, eq, sql } from 'drizzle-orm'
import { router, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { funilMensal, clientes, itensPedido, vendas, empresas, users, caixaMovimentacoes } from '../db/schema.js'
import { agoraSqlite, mesReferenciaAtual, hojeBrString, dataFechamentoDoCard } from '../lib/dataBr.js'
import { registrarAuditoria } from '../lib/auditoria.js'
import { validarClienteFaturamento } from './vinculos.js'
import { criarOrdemPecaSeOdinCompressores } from '../lib/vendaParaOrdemPeca.js'
import { vendaJaVeioDoSap } from '../lib/sapVendasAuto.js'
import { clienteBalcaoDoVendedor } from '../lib/consumidorFinalBalcao.js'

// Só a Compretec Loja Física usa o botão de venda rápida (venda de balcão,
// consumidor final) — pedido do João depois de criar o Thiago/Marcos/Flavio
// como vendedores dessa empresa.
export const SLUG_VENDA_RAPIDA = 'compretec-loja-fisica'
// Empresas em que toda venda registrada na mão exige o nº do pedido (João,
// 2026-12-03: PIX do ELEOMAR na Joitec chegou no financeiro sem o pedido).
// Igual em client/src/components/FunilBoard.tsx (EMPRESAS_EXIGEM_NUMERO_PEDIDO).
export const EMPRESAS_EXIGEM_NUMERO_PEDIDO = [SLUG_VENDA_RAPIDA, 'joitec', 'odin-tubos', 'joitec-automacao', 'odin-compressores']
export function exigeNumeroPedido(slug: string | null | undefined) {
  return !!slug && EMPRESAS_EXIGEM_NUMERO_PEDIDO.includes(slug)
}

export const vendasRouter = router({
  // Venda de balcão (consumidor final) — card já em
  // "fechado" + venda numa tacada só, sem passar pelas etapas normais
  // (novo→abordagem→...) do funil — mas exige PDF do pedido e data do
  // pedido, igual ao fechamento normal (pedido direto do João depois de
  // vendas de balcão sem nenhum comprovante registrado).
  registrarVendaRapida: protectedProcedure
    .input(
      z.object({
        nomeCliente: z.string().min(1),
        numeroPedido: z.string().min(1),
        valorFechado: z.number().positive(),
        telefone: z.string().optional(),
        condicaoPagamento: z.string().optional(),
        numeroCupomFiscal: z.string().optional(),
        numeroNotaFiscal: z.string().optional(),
        tipoComprovante: z.enum(['cupom_fiscal', 'nota_fiscal']).optional(),
        dataPedido: z.string(),
        pdfPedidoPath: z.string().min(1),
        comprovantesPix: z.array(z.object({ path: z.string().min(1).max(500), nome: z.string().max(255).nullable() })).max(15).optional(),
        clienteBalcaoPix: z.boolean().optional(),
        // Só o admin usa isso, pra registrar em nome de um vendedor
        // específico (o board dele mostra o funil de outra pessoa) — se
        // omitido, ou se quem chama não é admin, o crédito vai sempre pro
        // próprio usuário logado.
        vendedorId: z.number().optional(),
        // Marca o cliente criado como vindo de uma ação de Marketing — mesmo
        // campo `clientes.origemMarketing` usado no "Completar cadastro",
        // pra essas vendas de balcão entrarem no filtro "Vendas — Clientes
        // de Marketing" dos Relatórios sem precisar editar o cliente depois.
        origemMarketing: z.boolean().optional(),
        origemMarketingTipo: z.enum(['padrao', 'site']).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId) })
      if (empresa?.slug !== SLUG_VENDA_RAPIDA) throw new Error('Recurso disponível só pra Compretec Loja Física')
      await exigirComprovanteNoFechamento(empresa?.slug, input.condicaoPagamento, input.comprovantesPix)

      let vendedorAlvoId = ctx.user.id
      if (input.vendedorId && input.vendedorId !== ctx.user.id) {
        if (ctx.user.role !== 'admin') throw new Error('Só um admin pode registrar venda em nome de outro vendedor')
        const alvo = await db.query.users.findFirst({ where: and(eq(users.id, input.vendedorId), eq(users.empresaId, ctx.empresaId)) })
        if (!alvo) throw new Error('Vendedor não encontrado nessa empresa')
        vendedorAlvoId = alvo.id
      }

      // `dataPedido` chega como "YYYY-MM-DD" (input type="date") — junta com
      // a hora atual pra virar o mesmo formato "YYYY-MM-DD HH:MM:SS" que o
      // resto do app usa em `dataFechamento` (nunca ISO com T/Z, senão
      // quebra os filtros de intervalo de data que comparam como texto).
      const dataFechamento = `${input.dataPedido} ${agoraSqlite().slice(11)}`

      // Não cria mais um cliente por venda (pedido do João, 2026-11-11) —
      // entra no cadastro "CONSUMIDOR FINAL" do vendedor; quem comprou fica
      // na venda (nomeComprador/telefoneComprador), assim como a origem de
      // Marketing. Ver lib/consumidorFinalBalcao.ts.
      const clienteId = await clienteBalcaoDoVendedor(ctx.empresaId, vendedorAlvoId, ctx.user.id)
      await db
        .update(clientes)
        .set({ dataUltimaCompra: sql`max(coalesce(${clientes.dataUltimaCompra}, ''), ${dataFechamento})` })
        .where(eq(clientes.id, clienteId))

      const mesReferencia = mesReferenciaAtual()
      const funilResult = await db.insert(funilMensal).values({
        clienteId,
        vendedorId: vendedorAlvoId,
        mesReferencia,
        // 'consumidor_final_loja' é etapa terminal (ver resetMensal.ts) — o
        // card fica parado aqui como registro, sem ressuscitar como "Novo"
        // no mês seguinte.
        etapa: 'consumidor_final_loja',
        dataEntradaEtapa: agoraSqlite(),
      })
      const funilMensalId = Number(funilResult.lastInsertRowid)

      const vendaResult = await db.insert(vendas).values({
        funilMensalId,
        clienteId,
        vendedorId: vendedorAlvoId,
        mesReferencia,
        valorFechado: input.valorFechado,
        condicaoPagamento: input.condicaoPagamento || null,
        numeroCupomFiscal: input.numeroCupomFiscal || null,
        numeroNotaFiscal: input.numeroNotaFiscal || null,
        tipoComprovante: input.tipoComprovante ?? null,
        numeroPedido: input.numeroPedido,
        pdfPedidoPath: input.pdfPedidoPath,
        dataFechamento,
        nomeComprador: input.nomeCliente.trim() || null,
        telefoneComprador: input.telefone?.trim() || null,
        origemMarketing: input.origemMarketing ?? false,
        origemMarketingTipo: input.origemMarketing ? (input.origemMarketingTipo ?? 'padrao') : null,
      })
      const vendaId = Number(vendaResult.lastInsertRowid)
      await gravarComprovanteDoFechamento(vendaId, input.comprovantesPix, ctx.user.id, input.clienteBalcaoPix)
      void avisarVendedorPix(vendaId)

      // Só soma no Caixa quando o pagamento foi em Dinheiro de verdade — Pix
      // e Cartão não passam pelo caixa físico da loja, ficam de fora
      // (pedido direto do João: "Caixa - somente dinheiro").
      if (input.condicaoPagamento === 'Dinheiro') {
        await db.insert(caixaMovimentacoes).values({
          empresaId: ctx.empresaId,
          tipo: 'entrada',
          valor: input.valorFechado,
          data: input.dataPedido,
          descricao: `Venda balcão — ${input.nomeCliente}`,
          origemVendaId: vendaId,
          criadoPor: ctx.user.id,
        })
      }

      await registrarAuditoria({ tabela: 'vendas', registroId: vendaId, acao: 'criar', alteradoPor: ctx.user.id })

      return { clienteId, funilMensalId, vendaId }
    }),

  // Cliente já fechou esse mês e comprou de novo — em vez de reabrir/mudar
  // etapa (o card continua "Fechado", é o mesmo relacionamento), só soma
  // mais uma venda ao mês dele. `moverEtapa` continua sendo o único jeito de
  // registrar a *primeira* venda (é o que efetivamente muda a etapa pra
  // "Fechado" e dispara a validação de "Novo" etc.).
  registrar: protectedProcedure
    .input(
      z.object({
        funilMensalId: z.number(),
        valorFechado: z.number(),
        condicaoPagamento: z.string().optional(),
        numeroPedido: z.string().optional(),
        tipoComprovante: z.enum(['cupom_fiscal', 'nota_fiscal']).optional(),
        pdfPedidoPath: z.string(),
        clienteIdFaturamento: z.number().optional(),
        comprovantesPix: z.array(z.object({ path: z.string().min(1).max(500), nome: z.string().max(255).nullable() })).max(15).optional(),
        clienteBalcaoPix: z.boolean().optional(),
        // Só pra card de mês passado (ver dataFechamentoDoCard): YYYY-MM-DD.
        dataPedido: z.string().optional(),
        itens: z
          .array(
            z.object({
              descricao: z.string().min(1),
              quantidade: z.number().optional(),
              valorUnitario: z.number().optional(),
            })
          )
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const funil = await db.query.funilMensal.findFirst({ where: eq(funilMensal.id, input.funilMensalId) })
      if (!funil) throw new Error('Card não encontrado')
      if (ctx.user.role !== 'admin' && funil.vendedorId !== ctx.user.id) throw new Error('Acesso negado')
      if (funil.etapa !== 'fechado') {
        throw new Error('Só é possível registrar uma venda adicional em um cliente que já fechou esse mês.')
      }
      const dataFechamento = dataFechamentoDoCard(funil.mesReferencia, input.dataPedido)

      // Compretec Loja Física exige número do pedido em qualquer venda, não
      // só na venda rápida — inclusive pra cliente padrão/negociado normal.
      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId) })
      if (exigeNumeroPedido(empresa?.slug) && !input.numeroPedido?.trim()) {
        throw new Error('Informe o número do pedido.')
      }
      await exigirComprovanteNoFechamento(empresa?.slug, input.condicaoPagamento, input.comprovantesPix)

      const clienteFaturamentoId = input.clienteIdFaturamento ?? funil.clienteId
      if (clienteFaturamentoId !== funil.clienteId) {
        await validarClienteFaturamento(funil.clienteId, clienteFaturamentoId, ctx.empresaId)
      }
      // Venda que já entrou sozinha pelo pedido do SAP (lib/sapVendasAuto.ts) — não duplica.
      const jaSap = await vendaJaVeioDoSap(clienteFaturamentoId, input.valorFechado)
      if (jaSap) throw new Error(`Esta venda já entrou sozinha pelo pedido ${jaSap.numeroPedido ?? ''} do SAP — não precisa registrar de novo.`)

      const vendaResult = await db.insert(vendas).values({
        funilMensalId: funil.id,
        dataFechamento,
        clienteId: clienteFaturamentoId,
        vendedorId: funil.vendedorId,
        mesReferencia: funil.mesReferencia,
        valorFechado: input.valorFechado,
        condicaoPagamento: input.condicaoPagamento ?? null,
        numeroPedido: input.numeroPedido || null,
        tipoComprovante: input.tipoComprovante ?? null,
        pdfPedidoPath: input.pdfPedidoPath,
      })
      const vendaId = Number(vendaResult.lastInsertRowid)
      await gravarComprovanteDoFechamento(vendaId, input.comprovantesPix, ctx.user.id, input.clienteBalcaoPix)
      void avisarVendedorPix(vendaId)

      // Odin Compressores (Carteira da Bruna) — mesma regra do fechamento
      // normal (`funil.moverEtapa`): também vira Pedido de verdade.
      await criarOrdemPecaSeOdinCompressores({
        empresaId: ctx.empresaId,
        vendaId,
        clienteId: clienteFaturamentoId,
        vendedorId: funil.vendedorId,
        criadoPorId: ctx.user.id,
        valorFechado: input.valorFechado,
        numeroPedido: input.numeroPedido || null,
      })

      // Mesma regra do fechamento normal (`funil.moverEtapa`) e da venda
      // rápida: venda adicional em Dinheiro também soma no Caixa da
      // Compretec Loja Física.
      if (empresa?.slug === SLUG_VENDA_RAPIDA && input.condicaoPagamento === 'Dinheiro') {
        const clienteFaturamento = await db.query.clientes.findFirst({ where: eq(clientes.id, clienteFaturamentoId) })
        await db.insert(caixaMovimentacoes).values({
          empresaId: ctx.empresaId,
          tipo: 'entrada',
          valor: input.valorFechado,
          data: hojeBrString(),
          descricao: `Venda fechada — ${clienteFaturamento?.razaoSocial ?? clienteFaturamentoId}`,
          origemVendaId: vendaId,
          criadoPor: ctx.user.id,
        })
      }

      if (input.itens?.length) {
        await db.insert(itensPedido).values(
          input.itens.map((item) => ({
            vendaId,
            clienteId: clienteFaturamentoId,
            descricao: item.descricao,
            quantidade: item.quantidade ?? null,
            valorUnitario: item.valorUnitario ?? null,
            valorTotal: item.quantidade != null && item.valorUnitario != null ? item.quantidade * item.valorUnitario : null,
          }))
        )
      }

      await db
        .update(clientes)
        .set({ dataUltimaCompra: sql`max(coalesce(${clientes.dataUltimaCompra}, ''), ${dataFechamento})` })
        .where(eq(clientes.id, clienteFaturamentoId))

      return { id: vendaId }
    }),

  // Corrige dados de uma venda já lançada (valor, condição de pagamento) —
  // pedido direto do João, pra não precisar apagar/refazer quando o
  // vendedor erra ou o valor muda depois do fechamento.
  editar: protectedProcedure
    .input(
      z.object({
        vendaId: z.number(),
        valorFechado: z.number().optional(),
        condicaoPagamento: z.string().optional(),
        numeroPedido: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const venda = await db.query.vendas.findFirst({ where: eq(vendas.id, input.vendaId) })
      if (!venda) throw new Error('Venda não encontrada')
      if (ctx.user.role !== 'admin' && venda.vendedorId !== ctx.user.id) throw new Error('Acesso negado')

      await db
        .update(vendas)
        .set({
          valorFechado: input.valorFechado ?? venda.valorFechado,
          condicaoPagamento: input.condicaoPagamento !== undefined ? input.condicaoPagamento || null : venda.condicaoPagamento,
          numeroPedido: input.numeroPedido !== undefined ? input.numeroPedido || null : venda.numeroPedido,
        })
        .where(eq(vendas.id, input.vendaId))

      return { success: true }
    }),

  // Etapa "Faturamento" (só Compretec Loja Física) — confirma se saiu cupom
  // ou nota fiscal dessa venda, e se já foi faturado de fato. Os dois campos
  // são independentes: dá pra marcar o tipo antes de confirmar que faturou.
  atualizarFaturamento: protectedProcedure
    .input(
      z.object({
        vendaId: z.number(),
        tipoComprovante: z.enum(['cupom_fiscal', 'nota_fiscal']).optional(),
        faturado: z.boolean().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const venda = await db.query.vendas.findFirst({ where: eq(vendas.id, input.vendaId) })
      if (!venda) throw new Error('Venda não encontrada')
      if (ctx.user.role !== 'admin' && venda.vendedorId !== ctx.user.id) {
        // Quem processa faturamento de todos os vendedores (ex: Daniela)
        // precisa confirmar cupom/nota fiscal em vendas que não são dela.
        if (!(await temFeature(ctx.user.id, 'faturamento_geral'))) throw new Error('Acesso negado')
      }

      const updates: { tipoComprovante?: 'cupom_fiscal' | 'nota_fiscal'; faturado?: boolean } = {}
      if (input.tipoComprovante !== undefined) updates.tipoComprovante = input.tipoComprovante
      if (input.faturado !== undefined) updates.faturado = input.faturado
      if (input.faturado === true && !venda.faturado) {
        const trava = await pixImpedeFaturar(venda.id)
        if (trava) throw new Error(trava)
      }

      await db.update(vendas).set(updates).where(eq(vendas.id, input.vendaId))
      return { success: true }
    }),
})
