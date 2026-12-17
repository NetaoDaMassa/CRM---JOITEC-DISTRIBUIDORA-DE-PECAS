import { and, eq, gte, isNull } from 'drizzle-orm'
import { router, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { adiantamentosPix, clientes, empresas, solicitacoesCredito, users, vendas } from '../db/schema.js'
import { pixDasVendas, EMPRESA_CLIENTE_BALCAO } from '../lib/adiantamentoPix.js'

// Alarme do balcão (João, 2026-12-09): "imagina o cliente tá esperando na
// loja". Comprovante PIX e consulta de crédito de cliente no balcão — toda a
// Compretec Loja Física, e qualquer empresa quando o vendedor marcou
// "cliente esperando no balcão" — apitam pra quem confere, até alguém
// conferir/responder. Só pega o que é recente (não apita por pendência velha).
// João 2026-12-14: antes a Compretec Loja Física apitava por TUDO (PIX,
// consulta, confirmar pagamento). Agora só apita o que o vendedor marcou
// "🏪 cliente esperando no balcão", em qualquer empresa.
const JANELA_HORAS = 12

export const alertaBalcaoRouter = router({
  pendentes: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user
    // Só quem tem a permissão de verdade (quem confere) — superadmin sem a
    // permissão não fica ouvindo apito.
    const vePix = u.role === 'admin' && (await temFeature(u.id, 'adiantamento_pix'))
    // Crédito só pro financeiro (quem também confere PIX): gestor comercial com
    // 'solicitacao_credito' (Jaciel, marcio, Victor) não apita (João, 2026-12-09).
    const veCredito = vePix && (await temFeature(u.id, 'solicitacao_credito'))
    const desdeUtc = new Date(Date.now() - JANELA_HORAS * 3600_000).toISOString().replace('T', ' ').slice(0, 19)
    const desdeDia = desdeUtc.slice(0, 10)

    const pix: { vendaId: number; cliente: string; vendedor: string; empresa: string; valor: number | null; desde: string | null }[] = []
    if (vePix) {
      const linhas = await db
        .select({
          id: vendas.id,
          condicaoPagamento: vendas.condicaoPagamento,
          dataFechamento: vendas.dataFechamento,
          clienteId: vendas.clienteId,
          vendedorId: vendas.vendedorId,
          valor: vendas.valorFechado,
          cliente: clientes.razaoSocial,
          empresa: empresas.nome,
          vendedor: users.name,
          anexadoEm: adiantamentosPix.anexadoEm,
        })
        .from(adiantamentosPix)
        .innerJoin(vendas, eq(vendas.id, adiantamentosPix.vendaId))
        .innerJoin(clientes, eq(clientes.id, vendas.clienteId))
        .innerJoin(empresas, eq(empresas.id, clientes.empresaId))
        .innerJoin(users, eq(users.id, vendas.vendedorId))
        .where(
          and(
            isNull(vendas.deletedAt),
            isNull(adiantamentosPix.conferidoEm),
            gte(vendas.dataFechamento, desdeDia),
            eq(adiantamentosPix.clienteBalcao, true),
            eq(empresas.slug, EMPRESA_CLIENTE_BALCAO)
          )
        )
      const situacao = await pixDasVendas(linhas.map((l) => ({ ...l, condicaoPagamento: l.condicaoPagamento ?? null })))
      for (const l of linhas) {
        const s = situacao.get(l.id)
        if (!s || s.status !== 'anexado' || s.garantia) continue
        pix.push({ vendaId: l.id, cliente: l.cliente, vendedor: l.vendedor, empresa: l.empresa, valor: l.valor, desde: l.anexadoEm })
      }
    }

    const credito: { id: number; cliente: string; vendedor: string; empresa: string; tipo: string; desde: string }[] = []
    if (veCredito) {
      const linhas = await db
        .select({
          id: solicitacoesCredito.id,
          tipo: solicitacoesCredito.tipo,
          cliente: clientes.razaoSocial,
          nomeAvulso: solicitacoesCredito.nomeAvulso,
          empresa: empresas.nome,
          vendedor: users.name,
          desde: solicitacoesCredito.createdAt,
        })
        .from(solicitacoesCredito)
        .innerJoin(empresas, eq(empresas.id, solicitacoesCredito.empresaId))
        .innerJoin(users, eq(users.id, solicitacoesCredito.vendedorSolicitanteId))
        .leftJoin(clientes, eq(clientes.id, solicitacoesCredito.clienteId))
        .where(
          and(
            eq(solicitacoesCredito.status, 'pendente'),
            gte(solicitacoesCredito.createdAt, desdeUtc),
            eq(solicitacoesCredito.clienteBalcao, true),
            eq(empresas.slug, EMPRESA_CLIENTE_BALCAO)
          )
        )
      for (const l of linhas) credito.push({ id: l.id, cliente: l.cliente ?? l.nomeAvulso ?? 'Cliente', vendedor: l.vendedor, empresa: l.empresa, tipo: l.tipo, desde: l.desde })
    }
    return { pix, credito }
  }),
})
