import { and, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { db } from '../db/client.js'
import { clientes, clienteVinculos, empresas, funilMensal, sapCotacoesItens, sapImportacoes, users } from '../db/schema.js'
import { diasDesde, mesReferenciaAtual } from './dataBr.js'

// Orçamentos em aberto (João, 2026-12-11): "isso pode ser de acordo com o que
// tá no portal?". Nas empresas que usam o SAP, orçamento em aberto é a
// COTAÇÃO ABERTA no Portal (sap_cotacoes_itens, atualizada a cada 2 min) —
// cancelou ou virou pedido lá, sai sozinha daqui. Card em Negociação de
// cliente sem cotação aberta vem separado em `semPortal` e NÃO entra no total.
// Compretec não usa o SAP e da Odin Compressores só vêm as cotações da
// Bruna: continuam pelo Kanban.
export const SLUGS_ORCAMENTO_PELO_PORTAL = ['joitec', 'odin-tubos', 'joitec-automacao']

// No SAP ninguém cancela cotação velha: em novembro/2026 havia 1.201 abertas na
// Joitec (R$ 3,5 mi) e 2.280 na Odin Tubos (R$ 8,8 mi), desde abril. Só as
// destes últimos dias entram no total; as mais velhas ficam em `antigas`.
export const DIAS_ORCAMENTO_EM_ABERTO = 30

export interface OrcamentoAberto {
  chave: string
  clienteId: number
  razaoSocial: string
  vendedorNome: string
  valorOrcado: number | null
  // Cotação: dia dela no SAP. Card: quando entrou em Negociação.
  dataEntradaEtapa: string
  diasEmAberto: number | null
  numeroCotacao: string | null
}

type Filtro = { vendedorId?: number; regiao?: (typeof clientes.$inferSelect)['regiao'] }

export async function orcamentosEmAberto(empresaId: number, filtro: Filtro = {}) {
  const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId), columns: { slug: true } })
  const peloPortal = !!empresa && SLUGS_ORCAMENTO_PELO_PORTAL.includes(empresa.slug)
  const cards = await cardsEmNegociacao(empresaId, filtro)
  if (!peloPortal) return montar('kanban', cards, [], [])

  // A busca é da empresa toda: o card pode ser de um vendedor e a cotação
  // estar num cadastro (vinculado) de outro.
  const cotacoes = await cotacoesAbertas(empresaId)
  const comCotacao = new Set(cotacoes.map((c) => c.clienteId))
  // Cadastros vinculados (matriz/filial, CNPJ duplicado): a cotação aberta em
  // um deles vale pro card do outro.
  const idsCards = [...new Set(cards.map((c) => c.clienteId))]
  for (let i = 0; i < idsCards.length; i += 400) {
    const parte = idsCards.slice(i, i + 400)
    const vinculos = await db.query.clienteVinculos.findMany({
      where: or(inArray(clienteVinculos.clienteId, parte), inArray(clienteVinculos.clienteVinculadoId, parte)),
    })
    for (const v of vinculos) {
      if (cotacoes.some((c) => c.clienteId === v.clienteId)) comCotacao.add(v.clienteVinculadoId)
      if (cotacoes.some((c) => c.clienteId === v.clienteVinculadoId)) comCotacao.add(v.clienteId)
    }
  }

  const linhas = cotacoes
    .filter((c) => (!filtro.vendedorId || c.vendedorId === filtro.vendedorId) && (!filtro.regiao || c.regiao === filtro.regiao))
    .map(({ vendedorId, regiao, ...c }) => c)
  const antiga = (c: OrcamentoAberto) => (c.diasEmAberto ?? 0) > DIAS_ORCAMENTO_EM_ABERTO
  return montar('portal', linhas.filter((c) => !antiga(c)), cards.filter((c) => !comCotacao.has(c.clienteId)), linhas.filter(antiga))
}

function montar(fonte: 'portal' | 'kanban', linhas: OrcamentoAberto[], semPortal: OrcamentoAberto[], antigas: OrcamentoAberto[]) {
  const somar = (l: OrcamentoAberto[]) => l.reduce((acc, x) => acc + (x.valorOrcado ?? 0), 0)
  // Maior valor primeiro (o Painel de TV mostra os de cima).
  const porValor = (a: OrcamentoAberto, b: OrcamentoAberto) => (b.valorOrcado ?? -1) - (a.valorOrcado ?? -1)
  linhas.sort(porValor)
  return { fonte, linhas, quantidade: linhas.length, valorTotal: somar(linhas), semPortal, valorSemPortal: somar(semPortal), antigas, quantidadeAntigas: antigas.length, valorAntigas: somar(antigas) }
}

async function cotacoesAbertas(empresaId: number): Promise<(OrcamentoAberto & { vendedorId: number | null; regiao: Filtro['regiao'] | null })[]> {
  const brutas = await db
    .selectDistinct({
      numero: sapCotacoesItens.numeroCotacao,
      data: sapCotacoesItens.dataCotacao,
      valor: sapCotacoesItens.valorCotacao,
      clienteId: sapCotacoesItens.clienteId,
      razaoSocial: clientes.razaoSocial,
      regiao: clientes.regiao,
      vendedorId: clientes.vendedorAtualId,
      vendedorNome: users.name,
    })
    .from(sapCotacoesItens)
    .innerJoin(sapImportacoes, eq(sapImportacoes.id, sapCotacoesItens.importacaoId))
    .innerJoin(clientes, eq(clientes.id, sapCotacoesItens.clienteId))
    .leftJoin(users, eq(users.id, clientes.vendedorAtualId))
    .where(and(eq(sapCotacoesItens.empresaId, empresaId), eq(sapImportacoes.ativo, true), eq(sapCotacoesItens.status, 'aberto'), isNull(clientes.deletedAt)))
  // A mesma cotação pode estar em 2 lotes ou 2 empresas (PPR da Joitec que
  // foi pra Odin Tubos) e só uma cópia é atualizada: se em qualquer cópia ela
  // já fechou/cancelou, não está mais em aberto. O nº é único no SAP.
  const numeros = [...new Set(brutas.map((b) => b.numero))]
  const encerradas = new Set<string>()
  const empresasSap = (await db.query.empresas.findMany({ where: inArray(empresas.slug, SLUGS_ORCAMENTO_PELO_PORTAL), columns: { id: true } })).map((e) => e.id)
  for (let i = 0; i < numeros.length; i += 500) {
    const ls = await db
      .selectDistinct({ numero: sapCotacoesItens.numeroCotacao })
      .from(sapCotacoesItens)
      .innerJoin(sapImportacoes, eq(sapImportacoes.id, sapCotacoesItens.importacaoId))
      .where(and(inArray(sapCotacoesItens.empresaId, empresasSap), inArray(sapCotacoesItens.numeroCotacao, numeros.slice(i, i + 500)), eq(sapImportacoes.ativo, true), ne(sapCotacoesItens.status, 'aberto')))
    for (const l of ls) encerradas.add(l.numero)
  }
  const unicas = new Map<string, (typeof brutas)[number]>()
  for (const b of brutas) if (!encerradas.has(b.numero) && !unicas.has(b.numero)) unicas.set(b.numero, b)
  return [...unicas.values()].map((b) => {
    // Só a data (meia-noite de Brasília = 03:00 UTC).
    const desde = `${b.data.slice(0, 10)} 03:00:00`
    return {
      chave: `cot-${b.numero}`,
      clienteId: b.clienteId,
      razaoSocial: b.razaoSocial,
      vendedorNome: b.vendedorNome ?? 'Sem vendedor',
      valorOrcado: b.valor,
      dataEntradaEtapa: desde,
      diasEmAberto: diasDesde(desde),
      numeroCotacao: b.numero,
      vendedorId: b.vendedorId,
      regiao: b.regiao,
    }
  })
}

async function cardsEmNegociacao(empresaId: number, filtro: Filtro): Promise<OrcamentoAberto[]> {
  const linhas = await db
    .select({
      id: funilMensal.id,
      clienteId: funilMensal.clienteId,
      razaoSocial: clientes.razaoSocial,
      vendedorNome: users.name,
      valorOrcado: funilMensal.valorOrcado,
      dataEntradaEtapa: funilMensal.dataEntradaEtapa,
      carregado: funilMensal.carregadoMesAnterior,
    })
    .from(funilMensal)
    .innerJoin(clientes, eq(clientes.id, funilMensal.clienteId))
    .innerJoin(users, eq(users.id, funilMensal.vendedorId))
    .where(
      and(
        eq(funilMensal.etapa, 'negociacao'),
        eq(funilMensal.mesReferencia, mesReferenciaAtual()),
        isNull(funilMensal.deletedAt),
        // Igual ao Kanban: cliente excluído não aparece.
        isNull(clientes.deletedAt),
        eq(users.empresaId, empresaId),
        filtro.vendedorId ? eq(funilMensal.vendedorId, filtro.vendedorId) : undefined,
        filtro.regiao ? eq(clientes.regiao, filtro.regiao) : undefined
      )
    )
    .orderBy(desc(funilMensal.valorOrcado))

  // Card que passou de um mês pro outro ainda em Negociação (resetMensal)
  // nasce com dataEntradaEtapa = dia 1º — o orçamento parecia "novo" todo
  // mês (achado do João, 2026-10-20). Volta mês a mês enquanto o cliente
  // tinha card em Negociação e usa a data de entrada do primeiro.
  const idsCarregados = [...new Set(linhas.filter((l) => l.carregado).map((l) => l.clienteId))]
  const entradaReal = new Map<number, string>()
  const mesAnterior = (mes: string) => {
    const [a, m] = mes.split('-').map(Number)
    return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`
  }
  const historico = new Map<number, Map<string, { data: string; carregado: boolean }>>()
  for (let i = 0; i < idsCarregados.length; i += 900) {
    const antigos = await db
      .select({ clienteId: funilMensal.clienteId, mes: funilMensal.mesReferencia, data: funilMensal.dataEntradaEtapa, carregado: funilMensal.carregadoMesAnterior })
      .from(funilMensal)
      .where(and(inArray(funilMensal.clienteId, idsCarregados.slice(i, i + 900)), eq(funilMensal.etapa, 'negociacao'), isNull(funilMensal.deletedAt)))
    for (const c of antigos) {
      const porMes = historico.get(c.clienteId) ?? new Map()
      const atual = porMes.get(c.mes)
      if (!atual || c.data < atual.data) porMes.set(c.mes, { data: c.data, carregado: !!c.carregado })
      historico.set(c.clienteId, porMes)
    }
  }
  for (const clienteId of idsCarregados) {
    const porMes = historico.get(clienteId)
    let mes = mesReferenciaAtual()
    let card = porMes?.get(mes)
    while (card?.carregado && porMes?.get(mesAnterior(mes))) {
      mes = mesAnterior(mes)
      card = porMes.get(mes)
    }
    if (card) entradaReal.set(clienteId, card.data)
  }

  // Dias parado em negociação desde que entrou na etapa — pedido do João
  // pra enxergar quais orçamentos estão esfriando, não só o valor.
  return linhas.map(({ id, carregado, ...l }) => {
    const desde = (carregado && entradaReal.get(l.clienteId)) || l.dataEntradaEtapa
    return { ...l, chave: `card-${id}`, dataEntradaEtapa: desde, diasEmAberto: diasDesde(desde), numeroCotacao: null }
  })
}
