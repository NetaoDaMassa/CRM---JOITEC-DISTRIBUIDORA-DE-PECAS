import { z } from 'zod'
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, lte, ne, notInArray, or, sql } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, featureProcedure, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { clientes, empresas, expedicaoAgendamentos, funilMensal, expedicaoColaboradores, expedicaoErros, expedicaoFotos, expedicaoItens, expedicaoKits, expedicaoPausas, expedicaoPedidos, sapCatalogoItens, sapEstoqueItens, sapPedidosPendentes, users, vendas } from '../db/schema.js'
import { agoraSqlite, hojeBrString } from '../lib/dataBr.js'
import { sincronizarExpedicaoSap } from '../lib/sapExpedicao.js'
import { gerarPickingSap, posicoesParaConferenciaSap, registrarConferenciaSap } from '../lib/sapExpedicaoEscrita.js'
import { filialDaEmpresa } from '../lib/sapEstoque.js'
import { slugDoPedidoSap, vendedoresOdinTubosSap } from '../lib/sapVendasAuto.js'
import { vendedoresAutomacaoSap } from '../lib/sapSyncItens.js'
import { kitsDosItens, type ComponenteKit } from '../lib/sapKits.js'
import { fotosDosItens } from '../lib/fotosProdutos.js'
import { getConfigTexto, setConfig } from '../lib/configuracoes.js'
import { ehRetiraBalcao, horasUteisEntre, prazoLimitePedido } from '../lib/expedicaoPrazo.js'
import { ROTULO_PAUSA, TIPOS_PAUSA, vendedoresComProblemas } from '../lib/expedicaoVendedores.js'
import { agendamentosPorCard, type AgendamentoColeta } from '../lib/expedicaoAgendamentos.js'
import { ETAPAS_CONFERE_TUBO, SQL_EH_TUBO, ehTubo, lerCodigoColeta, tuboNaNf, pedidoSoTubos, SQL_PEDIDO_SO_TUBOS } from '../lib/expedicaoTubos.js'
import { MSG_TRAVA_PIX, entriesDoCard, pedidosAguardandoPix } from '../lib/adiantamentoPix.js'
import { lerComprovantes } from '../lib/comprovantesIsento.js'

// Controle do Estoque / Expedição — ver expedicaoPedidos em schema.ts. Cada
// empresa vê só a própria fila e a própria equipe (estoques separados). Os 3
// computadores do estoque entram com um login que tem a permissão
// `controle_estoque`; quem está trabalhando escolhe o próprio nome a cada
// ação (não precisa de login por pessoa).
const FEATURE = 'controle_estoque'
const gerandoPicking = new Set<string>()
const FEATURE_DESCARTAR = 'expedicao_descartar'
const FEATURE_PAINEL = 'painel_logistica'

const ETAPAS = ['separacao', 'conferencia', 'embalagem', 'nf', 'agendamento', 'coleta', 'coletado'] as const
type Etapa = (typeof ETAPAS)[number]
const ETAPAS_COM_PESSOA = ['separacao', 'conferencia', 'embalagem'] as const
type EtapaPessoa = (typeof ETAPAS_COM_PESSOA)[number]
const CARGO_DA_ETAPA: Record<EtapaPessoa, string> = { separacao: 'separador', conferencia: 'conferente', embalagem: 'embalador' }
// Erro achado na etapa X conta pra quem fez a etapa anterior.
const ETAPA_ANTERIOR: Record<'conferencia' | 'embalagem' | 'expedicao', EtapaPessoa> = {
  conferencia: 'separacao',
  embalagem: 'conferencia',
  expedicao: 'embalagem',
}

const campos = {
  separacao: { pessoa: 'separacaoColaboradorId', inicio: 'separacaoInicio', fim: 'separacaoFim' },
  conferencia: { pessoa: 'conferenciaColaboradorId', inicio: 'conferenciaInicio', fim: 'conferenciaFim' },
  embalagem: { pessoa: 'embalagemColaboradorId', inicio: 'embalagemInicio', fim: 'embalagemFim' },
} as const

// SQLite "YYYY-MM-DD HH:MM:SS" (UTC) → ms.
const ms = (s: string | null) => (s ? Date.parse(`${s.replace(' ', 'T')}Z`) : NaN)
// 48h contando só dia útil (fim de semana e feriado não contam) — ver lib/expedicaoPrazo.ts.
// Cliente balcão/retira não tem prazo (Infinity) — ver ehRetiraBalcao.
const prazoLimite = prazoLimitePedido

export const TIPOS_ERRO = ['faltou', 'sobrou', 'trocado', 'quantidade', 'avaria', 'outro', 'volume_ficou', 'envio_errado', 'nao_despachado', 'etiqueta_errada', 'embalagem_mal_feita'] as const

// Quem descarta pedido: 'admin' = tem a permissão (qualquer pedido);
// 'estoque' = equipe das empresas abaixo (só pedido que ainda está na fila).
const EMPRESAS_ESTOQUE_DESCARTA = ['odin-tubos']
async function podeDescartarPedido(ctx: { user: { id: number; superAdmin: boolean }; empresaId: number }): Promise<'admin' | 'estoque' | false> {
  if (ctx.user.superAdmin || (await temFeature(ctx.user.id, FEATURE_DESCARTAR))) return 'admin'
  const e = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
  return EMPRESAS_ESTOQUE_DESCARTA.includes(e?.slug ?? '') ? 'estoque' : false
}

async function acharPedido(empresaId: number, id: number) {
  const p = await db.query.expedicaoPedidos.findFirst({ where: and(eq(expedicaoPedidos.id, id), eq(expedicaoPedidos.empresaId, empresaId)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Pedido não encontrado' })
  return p
}

async function acharColaborador(empresaId: number, id: number) {
  const c = await db.query.expedicaoColaboradores.findFirst({
    where: and(eq(expedicaoColaboradores.id, id), eq(expedicaoColaboradores.empresaId, empresaId)),
  })
  if (!c) throw new TRPCError({ code: 'NOT_FOUND', message: 'Colaborador não encontrado' })
  return c
}

// Regra do João: cada pessoa faz um pedido por vez — não pode iniciar outro
// com uma etapa (separação, conferência ou embalagem) ainda aberta.
async function pedidoEmAndamento(colaboradorId: number): Promise<{ pedido: string; etapa: string } | null> {
  for (const etapa of ETAPAS_COM_PESSOA) {
    const c = campos[etapa]
    const [p] = await db
      .select({ pedido: expedicaoPedidos.pedidosSap })
      .from(expedicaoPedidos)
      .where(
        and(
          eq(expedicaoPedidos.etapa, etapa),
          eq(expedicaoPedidos[c.pessoa], colaboradorId),
          isNotNull(expedicaoPedidos[c.inicio]),
          isNull(expedicaoPedidos[c.fim])
        )
      )
      .limit(1)
    if (p) return { pedido: p.pedido, etapa }
  }
  return null
}

const NOME_ETAPA: Record<EtapaPessoa, string> = { separacao: 'separando', conferencia: 'conferindo', embalagem: 'embalando' }

// Jornada do pedido pro vendedor (pedido do João, 2026-10-29): do "aguardando
// financeiro" até "coletado", de todos os pedidos em andamento do cliente
// (código do SAP = mesmo nas empresas do grupo). Coletado some depois de 3 dias.
type PassoJornada = {
  pedido: string; empresaSlug: string | null; etapa: string; texto: string; detalhe: string | null; data: string | null; atrasado: boolean; entrySap?: number; agendamentos?: AgendamentoColeta[]
  // Odin Tubos: quem agenda a coleta é o próprio vendedor, pelo card do
  // Kanban (João 2026-11-12). Só com a NF emitida.
  expedicaoId?: number; podeAgendar?: boolean; transportadora?: string | null; transportadoraFixa?: boolean; coletaAgendada?: string | null
  volumes?: number | null; packs?: number | null; sacos?: number | null; caixas?: number | null
  // Fotos que a expedição tirou (bancada na conferência + pedido com a NF) —
  // o vendedor vê no card/ficha (João, 2026-11-17: "disponibilizar pra equipe de vendas").
  fotos?: { url: string; tipo: 'conferencia' | 'nf'; data: string }[]
}

// Empresas onde o vendedor agenda a coleta pelo card (não o estoque).
const EMPRESAS_VENDEDOR_AGENDA = ['odin-tubos']

// "3 volumes (2 packs · 1 saco)" — Odin Tubos detalha packs/sacos/caixas.
function volumesTexto(p: { volumes: number | null; packs: number | null; sacos: number | null; caixas: number | null }): string | null {
  if (!p.volumes) return null
  const partes = [p.packs ? `${p.packs} pack(s)` : null, p.sacos ? `${p.sacos} saco(s)` : null, p.caixas ? `${p.caixas} caixa(s)` : null].filter(Boolean)
  return `${p.volumes} volume(s)${partes.length ? ` (${partes.join(' · ')})` : ''}`
}

// `porEntry` (João, 2026-11-16: "temos 103 pedidos fechados na Odin TC,
// precisava aparecer nesses pedidos"): pedido do SAP da VENDA do cliente →
// chave onde o passo entra. Esses aparecem sempre — coletado há mais de 3
// dias, finalizado como "já expedido" (histórico) ou com o cliente
// cadastrado com outro código —, porque é o processo da venda fechada.
async function jornadaPorCodigos(
  // Empresa do cadastro: o mesmo código do SAP existe na Joitec, Odin Tubos e
  // Odin Automação — pelo código só entra pedido DESSA empresa (João,
  // 2026-11-18: pedido da Odin TC aparecendo no cliente da Joitec).
  empresaId: number,
  codigos: string[],
  porEntry: Map<number, string> = new Map(),
  // Pedido ainda sem picking (sap_pedidos_pendentes só tem o nº): nº do pedido da venda → chave.
  porNumero: Map<string, string> = new Map()
): Promise<Map<string, PassoJornada[]>> {
  const mapa = new Map<string, PassoJornada[]>()
  if (!codigos.length && !porEntry.size) return mapa
  const add = (codigo: string, p: PassoJornada) => mapa.set(codigo, [...(mapa.get(codigo) ?? []), p])
  const slugEmpresa = (await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId), columns: { slug: true } }))?.slug ?? null
  const pendentes = await db
    .select()
    .from(sapPedidosPendentes)
    .where(or(codigos.length ? inArray(sapPedidosPendentes.codigoCliente, codigos) : undefined, porNumero.size ? inArray(sapPedidosPendentes.numero, [...porNumero.keys()]) : undefined))
  for (const p of pendentes) {
    const daEmpresa = !p.empresaSlug || p.empresaSlug === slugEmpresa
    const chaves = [...new Set([daEmpresa && codigos.includes(p.codigoCliente) ? p.codigoCliente : null, porNumero.get(p.numero) ?? null].filter((x): x is string => !!x))]
    for (const chave of chaves) add(chave, {
      pedido: p.numero,
      empresaSlug: p.empresaSlug,
      etapa: p.tipo,
      texto: p.tipo === 'aprovacao' ? 'Aguardando liberação do financeiro' : 'Pedido fechado — aguardando o estoque gerar o picking',
      detalhe: p.valor ? `R$ ${p.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : null,
      data: p.data,
      atrasado: false,
    })
  }
  const tresDias = new Date(Date.now() - 3 * 86400_000).toISOString().replace('T', ' ').slice(0, 19)
  const porCodigo = codigos.length
    ? await db
        .select()
        .from(expedicaoPedidos)
        .where(
          and(
            inArray(expedicaoPedidos.clienteCodigo, codigos),
            eq(expedicaoPedidos.empresaId, empresaId),
            eq(expedicaoPedidos.historico, false),
            notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado']),
            or(ne(expedicaoPedidos.etapa, 'coletado'), gte(expedicaoPedidos.coletadoEm, tresDias))
          )
        )
    : []
  // Pela venda: cards dos últimos 90 dias (a tabela é pequena), filtrados
  // aqui pelo pedido — order_entries_sap pode juntar mais de um ("a,b").
  const chaveExtra = new Map<number, string>()
  if (porEntry.size) {
    const desde = new Date(Date.now() - 90 * 86400_000).toISOString().replace('T', ' ').slice(0, 19)
    const candidatos = await db
      .select()
      .from(expedicaoPedidos)
      .where(and(notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado']), gte(expedicaoPedidos.inicioPrazo, desde)))
    const ja = new Set(porCodigo.map((p) => p.id))
    // Pedido refeito (picking novo): fica só o card mais novo de cada pedido.
    const maisNovo = new Map<string, (typeof candidatos)[number]>()
    for (const p of candidatos) {
      const chave = p.orderEntriesSap
        .split(',')
        .map((e) => porEntry.get(Number(e)))
        .find(Boolean)
      if (!chave) continue
      const k = `${chave}|${p.orderEntriesSap}`
      const atual = maisNovo.get(k)
      if (!atual || p.id > atual.id) maisNovo.set(k, p)
      chaveExtra.set(p.id, chave)
    }
    for (const p of maisNovo.values()) if (!ja.has(p.id)) porCodigo.push(p)
  }
  const exp = porCodigo
  const ids = [...new Set(exp.flatMap((p) => [p.separacaoColaboradorId, p.conferenciaColaboradorId, p.embalagemColaboradorId]).filter((x): x is number => !!x))]
  const nomes = new Map(ids.length ? (await db.select({ id: expedicaoColaboradores.id, nome: expedicaoColaboradores.nome }).from(expedicaoColaboradores).where(inArray(expedicaoColaboradores.id, ids))).map((c) => [c.id, c.nome]) : [])
  const nome = (id: number | null) => (id ? nomes.get(id) ?? '' : '')
  const agendamentos = await agendamentosPorCard(exp.map((p) => p.id))
  const fotosPorCard = new Map<number, NonNullable<PassoJornada['fotos']>>()
  if (exp.length) {
    const fotos = await db
      .select({ expedicaoId: expedicaoFotos.expedicaoId, url: expedicaoFotos.url, tipo: expedicaoFotos.tipo, data: expedicaoFotos.createdAt })
      .from(expedicaoFotos)
      .where(inArray(expedicaoFotos.expedicaoId, exp.map((p) => p.id)))
      .orderBy(asc(expedicaoFotos.id))
    for (const f of fotos) fotosPorCard.set(f.expedicaoId, [...(fotosPorCard.get(f.expedicaoId) ?? []), { url: f.url, tipo: f.tipo, data: f.data }])
  }
  const empresasVendedorAgenda = new Set(
    (await db.select({ id: empresas.id }).from(empresas).where(inArray(empresas.slug, EMPRESAS_VENDEDOR_AGENDA))).map((e) => e.id)
  )
  const agora = Date.now()
  for (const p of exp) {
    const tentativas = agendamentos.get(p.id) ?? []
    const atrasado = p.etapa !== 'coletado' && !p.historico && agora > prazoLimite(p)
    const nf = p.nfNumero ? `NF ${p.nfNumero}` : null
    const [texto, detalhe] = ((): [string, string | null] => {
      // Histórico (picking já fechado no SAP quando entrou, ou "finalizar já
      // expedido" no quadro): a etapa guardada pode ser velha — já saiu.
      if (p.historico && p.etapa !== 'coletado') return ['Já expedido', [nf, p.transportadora].filter(Boolean).join(' · ') || null]
      switch (p.etapa) {
        case 'separacao':
          return p.separacaoInicio ? [`No estoque — separando (${nome(p.separacaoColaboradorId)})`, null] : ['No estoque — na fila de separação', null]
        case 'conferencia':
          return [p.conferenciaInicio ? `Em conferência (${nome(p.conferenciaColaboradorId)})` : 'Separado — aguardando conferência', `separou: ${nome(p.separacaoColaboradorId)}`]
        case 'embalagem':
          return [p.embalagemInicio ? `Embalando (${nome(p.embalagemColaboradorId)})` : 'Conferido — aguardando embalagem', nf]
        case 'nf':
          return p.nfNumero
            ? [`Faturado ${nf} — liberado para a coleta`, volumesTexto(p)]
            : ['Embalado — aguardando a NF', volumesTexto(p)]
        case 'agendamento':
          return [`Faturado ${nf} — aguardando agendar a coleta`, volumesTexto(p)]
        case 'coleta':
          return [`Coleta agendada ${p.coletaAgendada ? `${p.coletaAgendada.slice(8, 10)}/${p.coletaAgendada.slice(5, 7)} ${p.coletaAgendada.slice(11, 16)}` : ''}${tentativas.length > 1 ? ` · ${tentativas.length}ª tentativa` : ''}`, [nf, p.transportadora].filter(Boolean).join(' · ') || null]
        default:
          return [tentativas.length > 1 ? `Coletado · ${tentativas.length} agendamentos` : 'Coletado', [nf, p.transportadora].filter(Boolean).join(' · ') || null]
      }
    })()
    // Entra no cadastro do código do pedido E no da venda (o mesmo cliente às
    // vezes tem 2 cadastros: card Fechado num, código do SAP no outro).
    const codigoDoPedido = p.clienteCodigo ?? ''
    const chaves = [...new Set([p.empresaId === empresaId && codigos.includes(codigoDoPedido) ? codigoDoPedido : null, chaveExtra.get(p.id) ?? null].filter((x): x is string => !!x))]
    if (!chaves.length) chaves.push(codigoDoPedido)
    const passo: PassoJornada = {
      pedido: p.pedidosSap,
      empresaSlug: null,
      // Histórico = já saiu: a barra de etapas mostra tudo feito.
      etapa: p.historico ? 'coletado' : p.etapa,
      texto,
      detalhe,
      data: p.coletadoEm ?? p.inicioPrazo,
      atrasado,
      entrySap: Number(p.orderEntriesSap.split(',')[0]),
      agendamentos: tentativas,
      expedicaoId: p.id,
      podeAgendar: !p.historico && empresasVendedorAgenda.has(p.empresaId) && !!p.nfNumero && ['nf', 'agendamento', 'coleta'].includes(p.etapa),
      transportadora: p.transportadoraSap ?? p.transportadora ?? null,
      transportadoraFixa: !!p.transportadoraSap,
      coletaAgendada: p.coletaAgendada,
      volumes: p.volumes,
      packs: p.packs,
      sacos: p.sacos,
      caixas: p.caixas,
      fotos: fotosPorCard.get(p.id) ?? [],
    }
    for (const k of chaves) add(k, passo)
  }
  return mapa
}

const POR_PAGINA_COLETADOS = 100

// Código antigo do item (Items.U_CodigoAntigo no SAP, ex.: POD05, ACM1) pra
// etiqueta — só Odin Tubos (João, 2026-11-17). Vem do catálogo copiado do SAP;
// item fora do catálogo de venda cai na foto do estoque.
const EMPRESAS_CODIGO_ANTIGO_ETIQUETA = ['odin-tubos']
async function codigosAntigosItens(empresaId: number, codigos: (string | null)[]): Promise<Map<string, string>> {
  const lista = [...new Set(codigos.filter((c): c is string => !!c))]
  const mapa = new Map<string, string>()
  if (!lista.length) return mapa
  const emp = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId), columns: { slug: true } })
  if (!EMPRESAS_CODIGO_ANTIGO_ETIQUETA.includes(emp?.slug ?? '')) return mapa
  const [cat, est] = await Promise.all([
    db.select({ c: sapCatalogoItens.itemCodigo, a: sapCatalogoItens.codigoAntigo }).from(sapCatalogoItens).where(inArray(sapCatalogoItens.itemCodigo, lista)),
    db.select({ c: sapEstoqueItens.itemCodigo, a: sapEstoqueItens.codigoAntigo }).from(sapEstoqueItens).where(inArray(sapEstoqueItens.itemCodigo, lista)),
  ])
  for (const r of [...est, ...cat]) if (r.a?.trim()) mapa.set(r.c, r.a.trim())
  return mapa
}

// Nomes de quem fez cada etapa, erros e prazo: o que a tela usa de cada pedido.
// Ordem de separação (pedido do João, 2026-11-09): o admin escolhe qual
// pedido o estoque separa primeiro. Guardada em configuracoes como a lista de
// ids da coluna Separação, por empresa (sem migração). Quem não está na lista
// (picking que chegou depois) vai pro fim, pelo mais antigo — sem ordem
// salva, fica como sempre foi (mais antigo primeiro).
const chaveOrdemSeparacao = (empresaId: number) => `expedicao_ordem_separacao_${empresaId}`
async function lerOrdemSeparacao(empresaId: number): Promise<number[]> {
  try {
    const v = JSON.parse((await getConfigTexto(chaveOrdemSeparacao(empresaId))) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []
  } catch {
    return []
  }
}
// Reordena só os cards em separação, nas mesmas posições que eles ocupavam
// (as outras etapas não mudam). Lista de entrada já vem pelo inicioPrazo.
async function aplicarOrdemSeparacao<T extends { id: number; empresaId: number; etapa: string }>(pedidos: T[]): Promise<T[]> {
  const empresasIds = [...new Set(pedidos.filter((p) => p.etapa === 'separacao').map((p) => p.empresaId))]
  if (!empresasIds.length) return pedidos
  const rank = new Map<number, number>()
  for (const e of empresasIds) (await lerOrdemSeparacao(e)).forEach((id, i) => rank.set(id, i))
  const sep = pedidos.filter((p) => p.etapa === 'separacao')
  const ordenados = sep
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (rank.get(a.p.id) ?? Infinity) - (rank.get(b.p.id) ?? Infinity) || a.i - b.i)
    .map((x) => x.p)
  let k = 0
  return pedidos.map((p) => (p.etapa === 'separacao' ? ordenados[k++] : p))
}

async function comCalculos(empresaId: number, pedidos: (typeof expedicaoPedidos.$inferSelect)[]) {
  const ids = pedidos.map((p) => p.id)
  const erros = ids.length
    ? await db
        .select({ id: expedicaoErros.expedicaoId, n: sql<number>`count(*)` })
        .from(expedicaoErros)
        .where(inArray(expedicaoErros.expedicaoId, ids))
        .groupBy(expedicaoErros.expedicaoId)
    : []
  const errosPor = new Map(erros.map((e) => [e.id, Number(e.n)]))
  const pessoas = new Map((await db.query.expedicaoColaboradores.findMany({ where: eq(expedicaoColaboradores.empresaId, empresaId) })).map((c) => [c.id, c.nome]))
  const agendamentos = await agendamentosPorCard(ids)
  // Adiantamento PIX: venda à vista/entrada sem comprovante trava a NF e o
  // fim da expedição (financeiro, 2026-11-13).
  const semPix = await pedidosAguardandoPix(pedidos.filter((p) => p.etapa !== 'coletado').flatMap((p) => entriesDoCard(p.orderEntriesSap)))
  // Selo "CLIENTE ISENTO" no card (João, 2026-11-06): vem do Status fiscal do
  // cadastro do cliente, achado pelo código do SAP. Vale o cadastro da empresa
  // do pedido; sem status lá, o de outra empresa com o mesmo código (é o mesmo
  // parceiro no SAP — ex.: Automação vende pelo cadastro da Joitec).
  const codigos = [...new Set(pedidos.map((p) => p.clienteCodigo).filter((c): c is string => !!c))]
  const cadastros = codigos.length
    ? await db
        .select({ codigo: clientes.codigo, codigoAntigo: clientes.codigoAntigo, empresaId: clientes.empresaId, statusFiscal: clientes.statusFiscal })
        .from(clientes)
        .where(and(isNull(clientes.deletedAt), or(inArray(clientes.codigo, codigos), inArray(clientes.codigoAntigo, codigos))))
    : []
  const clienteIsento = (codigo: string | null) => {
    if (!codigo) return false
    const doCodigo = cadastros.filter((c) => c.statusFiscal && (c.codigo === codigo || c.codigoAntigo === codigo))
    const daEmpresa = doCodigo.filter((c) => c.empresaId === empresaId)
    return (daEmpresa.length ? daEmpresa : doCodigo).some((c) => c.statusFiscal === 'isento')
  }
  // NF do isento só baixa depois do "Pago" com comprovante (2026-12-01).
  const travadosIsento = new Set<number>()
  for (const p of pedidos) if (p.pagamentoStatus !== 'pago' && p.pagamentoStatus !== 'removido' && clienteIsento(p.clienteCodigo) && p.nfNumero && (await isentoAguardandoPagamento(p))) travadosIsento.add(p.id)
  // Pedido da Odin Tubos tirado pela filial Joitec (sai do estoque 2-REV,
  // nota da Joitec) — selo no card pra equipe saber de onde vem a peça.
  const daJoitec = ids.length
    ? new Set(
        (
          await db
            .selectDistinct({ id: expedicaoItens.expedicaoId })
            .from(expedicaoItens)
            .where(and(inArray(expedicaoItens.expedicaoId, ids), like(expedicaoItens.deposito, '2-%')))
        ).map((x) => x.id)
      )
    : new Set<number>()
  const tubos = await db.query.empresas.findFirst({ where: eq(empresas.slug, 'odin-tubos'), columns: { id: true } })
  // Odin Tubos: tubos ainda não conferidos (são conferidos na etapa da NF).
  const tubosFaltando =
    ids.length && (await tuboNaNf(empresaId))
      ? new Map(
          (
            await db
              .select({ id: expedicaoItens.expedicaoId, n: sql<number>`count(*)` })
              .from(expedicaoItens)
              .where(and(inArray(expedicaoItens.expedicaoId, ids), isNull(expedicaoItens.conferidoEm), sql.raw(SQL_EH_TUBO)))
              .groupBy(expedicaoItens.expedicaoId)
          ).map((x) => [x.id, Number(x.n)])
        )
      : new Map<number, number>()
  // Pedido só de tubos (pula a conferência): selo no card.
  const soTubos =
    ids.length && (await tuboNaNf(empresaId))
      ? new Set(
          (await db.all<{ id: number }>(sql.raw(`select p.id from expedicao_pedidos p where p.id in (${ids.map(Number).join(',')}) and ${SQL_PEDIDO_SO_TUBOS('p')}`))).map((x) => Number(x.id))
        )
      : new Set<number>()
  // Outros pedidos do mesmo cliente ainda na fila desta empresa: despachar junto.
  const naFila = pedidos.filter((p) => p.etapa !== 'coletado' && p.clienteCodigo)
  const agora = Date.now()
  return pedidos.map((p) => {
    const limite = prazoLimite(p)
    return {
      ...p,
      clienteIsento: clienteIsento(p.clienteCodigo),
      nfBloqueadaIsento: travadosIsento.has(p.id),
      pagamentoComprovantes: lerComprovantes(p.pagamentoComprovantes),
      // 'aguardando' = falta o comprovante; 'anexado' = falta o financeiro conferir.
      aguardandoPix: (p.etapa === 'coletado'
        ? null
        : (() => {
            const st = entriesDoCard(p.orderEntriesSap).map((e) => semPix.get(e)?.status).filter(Boolean)
            return st.includes('aguardando') ? 'aguardando' : st.length ? 'anexado' : null
          })()) as 'aguardando' | 'anexado' | null,
      notaPelaJoitec: p.empresaId === tubos?.id && daJoitec.has(p.id),
      mesmoClienteNaFila:
        p.etapa === 'coletado' || !p.clienteCodigo
          ? []
          : naFila.filter((o) => o.id !== p.id && o.clienteCodigo === p.clienteCodigo).map((o) => ({ id: o.id, pedidosSap: o.pedidosSap, etapa: o.etapa })),
      separador: p.separacaoColaboradorId ? pessoas.get(p.separacaoColaboradorId) ?? null : null,
      conferente: p.conferenciaColaboradorId ? pessoas.get(p.conferenciaColaboradorId) ?? null : null,
      embalador: p.embalagemColaboradorId ? pessoas.get(p.embalagemColaboradorId) ?? null : null,
      conferenteTubos: p.tubosColaboradorId ? pessoas.get(p.tubosColaboradorId) ?? null : null,
      erros: errosPor.get(p.id) ?? 0,
      tubosFaltando: tubosFaltando.get(p.id) ?? 0,
      soTubos: soTubos.has(p.id),
      agendamentos: agendamentos.get(p.id) ?? [],
      // Balcão: sem prazo — horasRestantes alto pra nunca virar "atrasado".
      balcao: !Number.isFinite(limite),
      prazoLimite: Number.isFinite(limite) ? new Date(limite).toISOString() : null,
      horasRestantes: Number.isFinite(limite) ? Math.round(horasUteisEntre(p.coletadoEm ? ms(p.coletadoEm) : agora, limite) * 10) / 10 : 9999,
      noPrazo: p.coletadoEm && Number.isFinite(limite) ? ms(p.coletadoEm) <= limite : null,
    }
  })
}

// Fotos obrigatórias do pedido por empresa: na conferência (bancada) e com a
// NF (pedido completo). Config `expedicao_fotos_min_<empresaId>` e
// `expedicao_fotos_nf_min_<empresaId>`; sem config: Odin Tubos 1 + 1 (João,
// 2026-11-12: "mínimo 2 — 1 da bancada na conferência e 1 na NF com o pedido
// completo"), outras empresas 0 (podem tirar, não é obrigatório).
export async function regraFotosPedido(empresaId: number): Promise<{ conferencia: number; nf: number }> {
  const e = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId), columns: { slug: true } })
  const padrao = e?.slug === 'odin-tubos' ? 1 : 0
  const ler = async (chave: string) => {
    const v = await getConfigTexto(chave)
    return v != null && v.trim() !== '' ? Math.max(0, Math.floor(Number(v) || 0)) : padrao
  }
  return { conferencia: await ler(`expedicao_fotos_min_${empresaId}`), nf: await ler(`expedicao_fotos_nf_min_${empresaId}`) }
}
async function contarFotos(expedicaoId: number, tipo: 'conferencia' | 'nf'): Promise<number> {
  const [f] = await db.select({ n: sql<number>`count(*)` }).from(expedicaoFotos).where(and(eq(expedicaoFotos.expedicaoId, expedicaoId), eq(expedicaoFotos.tipo, tipo)))
  return Number(f.n)
}


// O que ainda segura a coleta: NF, foto do pedido completo com a NF e (Odin
// Tubos) os tubos que são conferidos na etapa da NF.
async function pendenciasColeta(empresaId: number, p: typeof expedicaoPedidos.$inferSelect): Promise<string[]> {
  const faltas: string[] = []
  if (!p.nfNumero) faltas.push('A NF ainda não saiu no SAP')
  const minimoNf = (await regraFotosPedido(empresaId)).nf
  if (minimoNf > 0 && (await contarFotos(p.id, 'nf')) < minimoNf) faltas.push('Falta a foto do pedido completo com a NF')
  if (await tuboNaNf(empresaId)) {
    const [t] = await db
      .select({ n: sql<number>`count(*)` })
      .from(expedicaoItens)
      .where(and(eq(expedicaoItens.expedicaoId, p.id), isNull(expedicaoItens.conferidoEm), sql.raw(SQL_EH_TUBO)))
    if (Number(t.n) > 0) faltas.push(`Faltam conferir ${t.n} tubo(s) (etapa da NF)`)
  }
  return faltas
}

// Agendar (ou reagendar) a coleta — pelo estoque (agendar) ou, na Odin
// Tubos, pelo vendedor (agendarPeloVendedor). Só com a NF emitida.
async function travaPix(p: typeof expedicaoPedidos.$inferSelect) {
  const semPix = await pedidosAguardandoPix(entriesDoCard(p.orderEntriesSap))
  if (semPix.size) throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_TRAVA_PIX })
}

// Cliente ISENTO (Joitec, Odin Tubos, Odin Automação): sem o "Pago" da
// faturista em Faturamento isentos a coleta não agenda nem fecha (João,
// 2026-11-16 — antes só avisava). Mesma regra do selo CLIENTE ISENTO.
const EMPRESAS_TRAVA_ISENTO = ['joitec', 'odin-tubos', 'joitec-automacao']
// Também trava o download da NF na Expedição (João, 2026-12-01): a NF do
// isento só sai depois que a faturista marca "Pago" com o comprovante.
export async function isentoAguardandoPagamento(
  p: Pick<typeof expedicaoPedidos.$inferSelect, 'pagamentoStatus' | 'clienteCodigo' | 'empresaId' | 'etapa'>
): Promise<boolean> {
  // Já coletado = já saiu (pedidos antigos): não trava mais nada.
  // 'removido' = o financeiro tirou da lista de isentos (João, 2026-12-08): não trava a NF.
  if (p.pagamentoStatus === 'pago' || p.pagamentoStatus === 'removido' || !p.clienteCodigo || p.etapa === 'coletado') return false
  const emp = await db.query.empresas.findFirst({ where: eq(empresas.id, p.empresaId), columns: { slug: true } })
  if (!emp || !EMPRESAS_TRAVA_ISENTO.includes(emp.slug)) return false
  // Vale para TODOS os vendedores (João, 2026-12-01: "pode liberar para todo
  // mundo") — antes só travava pedido de vendedor no piloto do financeiro.
  const cads = await db
    .select({ empresaId: clientes.empresaId, statusFiscal: clientes.statusFiscal })
    .from(clientes)
    .where(and(isNull(clientes.deletedAt), isNotNull(clientes.statusFiscal), or(eq(clientes.codigo, p.clienteCodigo), eq(clientes.codigoAntigo, p.clienteCodigo))))
  const daEmpresa = cads.filter((c) => c.empresaId === p.empresaId)
  return (daEmpresa.length ? daEmpresa : cads).some((c) => c.statusFiscal === 'isento')
}
async function travaIsento(p: typeof expedicaoPedidos.$inferSelect) {
  if (await isentoAguardandoPagamento(p))
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'CLIENTE ISENTO AGUARDANDO PAGAMENTO — a coleta só agenda/fecha depois que o financeiro marcar "Pago" em Faturamento isentos.' })
}

async function gravarAgendamento(
  p: typeof expedicaoPedidos.$inferSelect,
  input: { transportadora: string; coletaAgendada: string; observacao?: string },
  userId: number
) {
  await travaPix(p)
  await travaIsento(p)
  if (!['nf', 'agendamento', 'coleta'].includes(p.etapa)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Só dá pra agendar depois da embalagem.' })
  if (!p.nfNumero) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A NF ainda não saiu no SAP — a coleta só é agendada depois da NF.' })
  // Transportadora do pedido no SAP manda (João 2026-11-13); digitada só quando o pedido não tem.
  input = { ...input, transportadora: p.transportadoraSap || input.transportadora }
  return db.transaction(async (tx) => {

        await tx
          .update(expedicaoPedidos)
          .set({
            etapa: 'coleta',
            transportadora: input.transportadora,
            coletaAgendada: input.coletaAgendada,
            agendadoEm: p.agendadoEm ?? agoraSqlite(),
            ...(input.observacao !== undefined ? { observacao: input.observacao.trim() || null } : {}),
            updatedAt: agoraSqlite(),
          })
          .where(eq(expedicaoPedidos.id, p.id))
        const anteriores = await tx
          .select({ transportadora: expedicaoAgendamentos.transportadora, coletaAgendada: expedicaoAgendamentos.coletaAgendada })
          .from(expedicaoAgendamentos)
          .where(eq(expedicaoAgendamentos.expedicaoId, p.id))
          .orderBy(asc(expedicaoAgendamentos.id))
        // Mesma data e transportadora (clique duplo, por exemplo) não é nova tentativa.
        const ultimo = anteriores[anteriores.length - 1]
        if (ultimo?.coletaAgendada === input.coletaAgendada && ultimo.transportadora === input.transportadora) return { tentativa: anteriores.length, nova: false }
        await tx.insert(expedicaoAgendamentos).values({
          expedicaoId: p.id,
          transportadora: input.transportadora,
          coletaAgendada: input.coletaAgendada,
          registradoEm: agoraSqlite(),
          registradoPor: userId,
        })
        return { tentativa: anteriores.length + 1, nova: true }
      })
}

// Pedidos do SAP das vendas (últimos 45 dias) — de uns clientes ou da empresa toda.
async function entriesDasVendas(clienteIds: number[] | null, empresaId?: number): Promise<{ entry: number; clienteId: number; numero: string | null }[]> {
  const desde = new Date(Date.now() - 45 * 86400_000).toISOString().replace('T', ' ').slice(0, 19)
  const linhas = await db
    .select({ entry: vendas.pedidoSapEntry, clienteId: vendas.clienteId, numero: vendas.numeroPedido })
    .from(vendas)
    .innerJoin(clientes, eq(clientes.id, vendas.clienteId))
    .where(
      and(
        isNull(vendas.deletedAt),
        isNotNull(vendas.pedidoSapEntry),
        gte(vendas.dataFechamento, desde),
        clienteIds ? inArray(vendas.clienteId, clienteIds) : eq(clientes.empresaId, empresaId ?? -1)
      )
    )
  return linhas.filter((l): l is { entry: number; clienteId: number; numero: string | null } => l.entry != null)
}

export const expedicaoRouter = router({
  // Card aberto / ficha do cliente — o vendedor só vê cliente da carteira dele.
  jornadaCliente: protectedProcedure.input(z.object({ clienteId: z.number() })).query(async ({ ctx, input }) => {
    const c = await db.query.clientes.findFirst({
      where: and(eq(clientes.id, input.clienteId), eq(clientes.empresaId, ctx.empresaId), isNull(clientes.deletedAt)),
      columns: { codigo: true, codigoAntigo: true, vendedorAtualId: true },
    })
    if (!c) throw new TRPCError({ code: 'NOT_FOUND', message: 'Cliente não encontrado' })
    // Vendedor: dono do cadastro OU quem tem venda/card nele (a venda do SAP vai
    // pra quem fez o pedido, às vezes no cadastro de outra vendedora).
    if (ctx.user.role !== 'admin' && c.vendedorAtualId !== ctx.user.id) {
      const [venda] = await db.select({ id: vendas.id }).from(vendas).where(and(eq(vendas.clienteId, input.clienteId), eq(vendas.vendedorId, ctx.user.id), isNull(vendas.deletedAt))).limit(1)
      const [card] = venda ? [venda] : await db.select({ id: funilMensal.id }).from(funilMensal).where(and(eq(funilMensal.clienteId, input.clienteId), eq(funilMensal.vendedorId, ctx.user.id), isNull(funilMensal.deletedAt))).limit(1)
      if (!card) throw new TRPCError({ code: 'FORBIDDEN', message: 'Acesso negado' })
    }
    const codigos = [c.codigo, c.codigoAntigo].filter((x): x is string => !!x)
    // + os pedidos do SAP das vendas do cliente (aparecem sempre — ver jornadaPorCodigos).
    const doCliente = await entriesDasVendas([input.clienteId])
    const chave = codigos[0] ?? `cliente-${input.clienteId}`
    const porEntry = new Map(doCliente.map((v) => [v.entry, chave]))
    const porNumero = new Map(doCliente.filter((v) => v.numero).map((v) => [v.numero!, chave]))
    const mapa = await jornadaPorCodigos(ctx.empresaId, codigos, porEntry, porNumero)
    const chaves = codigos.length ? codigos : [`cliente-${input.clienteId}`]
    return chaves.flatMap((k) => mapa.get(k) ?? [])
  }),

  // Kanban: { clienteId → passo mais recente } pra etiqueta no card.
  jornadaMapa: protectedProcedure.query(async ({ ctx }) => {
    const [pend, exp] = await Promise.all([
      db.selectDistinct({ c: sapPedidosPendentes.codigoCliente }).from(sapPedidosPendentes),
      db
        .selectDistinct({ c: expedicaoPedidos.clienteCodigo })
        .from(expedicaoPedidos)
        .where(and(eq(expedicaoPedidos.historico, false), notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado']))),
    ])
    const codigos = [...new Set([...pend.map((x) => x.c), ...exp.map((x) => x.c)].filter((x): x is string => !!x))]
    // + clientes com venda do SAP nos últimos 45 dias (card Fechado mostra o
    // processo do pedido da venda mesmo depois de coletado).
    const vendasSap = await entriesDasVendas(null, ctx.empresaId)
    const idsComVenda = [...new Set(vendasSap.map((v) => v.clienteId))]
    if (!codigos.length && !idsComVenda.length) return []
    const lista = await db.query.clientes.findMany({
      where: and(
        eq(clientes.empresaId, ctx.empresaId),
        isNull(clientes.deletedAt),
        or(codigos.length ? inArray(clientes.codigo, codigos) : undefined, idsComVenda.length ? inArray(clientes.id, idsComVenda) : undefined),
        ctx.user.role === 'admin' ? undefined : eq(clientes.vendedorAtualId, ctx.user.id)
      ),
      columns: { id: true, codigo: true },
    })
    const chaveDe = (c: { id: number; codigo: string | null }) => c.codigo || `cliente-${c.id}`
    const chavePorId = new Map(lista.map((c) => [c.id, chaveDe(c)]))
    const porEntry = new Map(vendasSap.filter((v) => chavePorId.has(v.clienteId)).map((v) => [v.entry, chavePorId.get(v.clienteId)!]))
    const porNumero = new Map(vendasSap.filter((v) => v.numero && chavePorId.has(v.clienteId)).map((v) => [v.numero!, chavePorId.get(v.clienteId)!]))
    const mapa = await jornadaPorCodigos(
      ctx.empresaId,
      lista.map((c) => c.codigo).filter((x): x is string => !!x && codigos.includes(x)),
      porEntry,
      porNumero
    )
    return lista.flatMap((c) => {
      const passos = mapa.get(chaveDe(c)) ?? []
      // O que está em andamento primeiro; coletado só se não tiver outro.
      // Odin Tubos: pedido esperando o vendedor agendar a coleta vem antes de tudo.
      // Depois, coleta agendada que passou da hora (reagendar) — 2026-11-18.
      const coletaVencida = (x: PassoJornada) => x.podeAgendar && x.etapa === 'coleta' && !!x.coletaAgendada && Date.parse(`${x.coletaAgendada}:00-03:00`) < Date.now()
      const p =
        passos.find((x) => x.podeAgendar && x.etapa !== 'coleta') ?? passos.find(coletaVencida) ?? passos.find((x) => x.etapa !== 'coletado') ?? passos[0]
      if (!p) return []
      const { agendamentos: _lista, fotos: _fotos, ...etiqueta } = p
      return [{ clienteId: c.id, total: passos.length, ...etiqueta }]
    })
  }),

  // `ocupadoCom`: pedido que a pessoa está fazendo agora (não pode pegar outro).
  colaboradores: featureProcedure(FEATURE).query(async ({ ctx }) => {
    const lista = await db.query.expedicaoColaboradores.findMany({
      where: eq(expedicaoColaboradores.empresaId, ctx.empresaId),
      orderBy: [desc(expedicaoColaboradores.ativo), asc(expedicaoColaboradores.cargo), asc(expedicaoColaboradores.nome)],
    })
    return Promise.all(lista.map(async (c) => ({ ...c, ocupadoCom: c.ativo ? await pedidoEmAndamento(c.id) : null })))
  }),

  salvarColaborador: featureProcedure(FEATURE)
    .input(
      z.object({
        id: z.number().optional(),
        nome: z.string().trim().min(1),
        cargo: z.enum(['separador', 'conferente', 'embalador', 'conferente_embalador', 'expedicao', 'geral']),
        limiteErro: z.number().min(0).max(1),
        limiteErrosQtd: z.number().int().min(0).nullable().optional(),
        ativo: z.boolean(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...dados } = input
      if (id) {
        await acharColaborador(ctx.empresaId, id)
        await db.update(expedicaoColaboradores).set(dados).where(eq(expedicaoColaboradores.id, id))
      } else {
        await db.insert(expedicaoColaboradores).values({ ...dados, empresaId: ctx.empresaId })
      }
    }),

  // Fila: tudo que não foi coletado + o que foi coletado hoje.
  fila: featureProcedure(FEATURE).query(async ({ ctx }) => {
    const inicioHojeUtc = new Date(`${hojeBrString()}T00:00:00-03:00`).toISOString().replace('T', ' ').slice(0, 19)
    const pedidos = await db
      .select()
      .from(expedicaoPedidos)
      .where(
        and(
          eq(expedicaoPedidos.empresaId, ctx.empresaId),
          eq(expedicaoPedidos.historico, false),
          notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado']),
          or(ne(expedicaoPedidos.etapa, 'coletado'), gte(expedicaoPedidos.coletadoEm, inicioHojeUtc))
        )
      )
      .orderBy(asc(expedicaoPedidos.inicioPrazo))
    return comCalculos(ctx.empresaId, await aplicarOrdemSeparacao(pedidos))
  }),

  // Admin muda a ordem da coluna Separação: recebe os ids na ordem nova.
  ordenarSeparacao: featureProcedure(FEATURE_DESCARTAR)
    .input(z.object({ ids: z.array(z.number()).max(1000) }))
    .mutation(async ({ ctx, input }) => {
      const naFila = input.ids.length
        ? await db
            .select({ id: expedicaoPedidos.id })
            .from(expedicaoPedidos)
            .where(and(eq(expedicaoPedidos.empresaId, ctx.empresaId), eq(expedicaoPedidos.etapa, 'separacao'), inArray(expedicaoPedidos.id, input.ids)))
        : []
      const validos = new Set(naFila.map((p) => p.id))
      const ids = [...new Set(input.ids)].filter((id) => validos.has(id))
      await setConfig(chaveOrdemSeparacao(ctx.empresaId), JSON.stringify(ids))
      return { ok: true }
    }),

  // Aba "Coletados": todos os pedidos que já saíram, do mais recente pro mais antigo.
  coletados: featureProcedure(FEATURE)
    .input(
      z.object({
        busca: z.string().trim().optional(),
        de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        pagina: z.number().int().min(1).default(1),
      })
    )
    .query(async ({ ctx, input }) => {
      const termo = input.busca ? `%${input.busca}%` : null
      const filtro = and(
        eq(expedicaoPedidos.empresaId, ctx.empresaId),
        eq(expedicaoPedidos.etapa, 'coletado'),
        // Sem data = já estava fechado no SAP ao entrar na fila: ninguém anotou a coleta.
        isNotNull(expedicaoPedidos.coletadoEm),
        input.de ? gte(expedicaoPedidos.coletadoEm, new Date(`${input.de}T00:00:00-03:00`).toISOString().replace('T', ' ').slice(0, 19)) : undefined,
        input.ate ? lte(expedicaoPedidos.coletadoEm, new Date(`${input.ate}T23:59:59-03:00`).toISOString().replace('T', ' ').slice(0, 19)) : undefined,
        termo
          ? or(
              like(expedicaoPedidos.pedidosSap, termo),
              like(expedicaoPedidos.clienteNome, termo),
              like(expedicaoPedidos.nfNumero, termo),
              like(expedicaoPedidos.vendedorSap, termo),
              like(expedicaoPedidos.transportadora, termo),
              sql`cast(${expedicaoPedidos.pickListSap} as text) like ${termo}`
            )
          : undefined
      )
      const [{ total }] = await db.select({ total: sql<number>`count(*)` }).from(expedicaoPedidos).where(filtro)
      const pedidos = await db
        .select()
        .from(expedicaoPedidos)
        .where(filtro)
        .orderBy(desc(expedicaoPedidos.coletadoEm), desc(expedicaoPedidos.id))
        .limit(POR_PAGINA_COLETADOS)
        .offset((input.pagina - 1) * POR_PAGINA_COLETADOS)
      return { total: Number(total), porPagina: POR_PAGINA_COLETADOS, lista: await comCalculos(ctx.empresaId, pedidos) }
    }),

  // Fotos gerais do pedido no fim da conferência — ver expedicaoFotos no schema.
  detalhe: featureProcedure(FEATURE)
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const [itens, erros] = await Promise.all([
        db.select().from(expedicaoItens).where(eq(expedicaoItens.expedicaoId, p.id)).orderBy(asc(expedicaoItens.localizacao), asc(expedicaoItens.itemCodigo)),
        db.select().from(expedicaoErros).where(eq(expedicaoErros.expedicaoId, p.id)).orderBy(asc(expedicaoErros.id)),
      ])
      const [comKits, fotos, fotosPedido, minimoFotos] = await Promise.all([
        kitsDosItens(itens),
        fotosDosItens(itens.map((i) => i.itemCodigo)),
        db
          .select({ id: expedicaoFotos.id, url: expedicaoFotos.url, tipo: expedicaoFotos.tipo, createdAt: expedicaoFotos.createdAt, colaborador: expedicaoColaboradores.nome })
          .from(expedicaoFotos)
          .leftJoin(expedicaoColaboradores, eq(expedicaoColaboradores.id, expedicaoFotos.colaboradorId))
          .where(eq(expedicaoFotos.expedicaoId, p.id))
          .orderBy(asc(expedicaoFotos.id)),
        regraFotosPedido(ctx.empresaId),
      ])
      const tubosNaNf = await tuboNaNf(ctx.empresaId)
      // Pedido SÓ de tubos (Odin Tubos, João 2026-12-14): sem foto da bancada —
      // a única foto é a do pedido com a NF.
      const soTubos = tubosNaNf && itens.length > 0 && itens.every((i) => ehTubo(i.descricao))
      if (soTubos) minimoFotos.conferencia = 0
      const antigos = await codigosAntigosItens(ctx.empresaId, itens.map((i) => i.itemCodigo))
      return {
        itens: comKits.map((i) => ({ ...i, foto: (i.itemCodigo && fotos.get(i.itemCodigo)) || null, tubo: tubosNaNf && ehTubo(i.descricao), codigoAntigo: (i.itemCodigo && antigos.get(i.itemCodigo)) || null })),
        erros,
        fotosPedido,
        minimoFotos,
        tubosNaNf,
        soTubos,
      }
    }),

  // Apaga uma foto do pedido (tirou errado). O estoque só enquanto confere;
  // depois disso, só quem descarta (admin).
  removerFotoPedido: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), fotoId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const foto = await db.query.expedicaoFotos.findFirst({ where: and(eq(expedicaoFotos.id, input.fotoId), eq(expedicaoFotos.expedicaoId, p.id)) })
      if (!foto) return
      // Estoque apaga a da bancada enquanto confere e a da NF até a coleta; depois, só admin.
      const livre = foto.tipo === 'nf' ? p.etapa !== 'coletado' : p.etapa === 'conferencia'
      if (!livre && !ctx.user.superAdmin && !(await temFeature(ctx.user.id, FEATURE_DESCARTAR)))
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Agora só um administrador apaga essa foto.' })
      await db.delete(expedicaoFotos).where(and(eq(expedicaoFotos.id, input.fotoId), eq(expedicaoFotos.expedicaoId, p.id)))
    }),

  // Kits do SAP (estruturas) e como o estoque separa cada um. Ver lib/sapKits.ts.
  kits: featureProcedure(FEATURE).query(async () => {
    const kits = await db.select().from(expedicaoKits).orderBy(asc(expedicaoKits.descricao))
    return kits.map((k) => ({ ...k, componentes: JSON.parse(k.componentes) as ComponenteKit[] }))
  }),

  definirModoKit: featureProcedure(FEATURE_DESCARTAR)
    .input(z.object({ itemCodigo: z.string(), modo: z.enum(['kit', 'peca']) }))
    .mutation(async ({ ctx, input }) => {
      const r = await db
        .update(expedicaoKits)
        .set({ modo: input.modo, alteradoPor: ctx.user.id, alteradoEm: agoraSqlite() })
        .where(eq(expedicaoKits.itemCodigo, input.itemCodigo))
      if (!r.rowsAffected) throw new TRPCError({ code: 'NOT_FOUND', message: 'Kit não encontrado' })
      return { ok: true }
    }),

  iniciar: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), etapa: z.enum(ETAPAS_COM_PESSOA), colaboradorId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      if (p.etapa !== input.etapa) throw new TRPCError({ code: 'BAD_REQUEST', message: 'O pedido não está nessa etapa (a tela pode estar desatualizada).' })
      if (p.pausadoEm) throw new TRPCError({ code: 'BAD_REQUEST', message: `Pedido pausado (${p.pausaMotivo ?? 'sem motivo'}) — retome antes de iniciar.` })
      const pessoa = await acharColaborador(ctx.empresaId, input.colaboradorId)
      const ocupado = await pedidoEmAndamento(pessoa.id)
      if (ocupado)
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `${pessoa.nome} ainda está ${NOME_ETAPA[ocupado.etapa as EtapaPessoa]} o pedido ${ocupado.pedido} — termine esse antes de pegar outro.`,
        })
      const c = campos[input.etapa]
      await db
        .update(expedicaoPedidos)
        .set({ [c.pessoa]: input.colaboradorId, [c.inicio]: agoraSqlite(), [c.fim]: null, updatedAt: agoraSqlite() })
        .where(eq(expedicaoPedidos.id, p.id))
    }),

  terminar: featureProcedure(FEATURE)
    .input(
      z.object({
        id: z.number(),
        etapa: z.enum(ETAPAS_COM_PESSOA),
        volumes: z.number().int().min(0).optional(),
        cabecotes: z.number().int().min(0).optional(),
        paletes: z.number().int().min(0).optional(),
        packs: z.number().int().min(0).optional(),
        sacos: z.number().int().min(0).optional(),
        caixas: z.number().int().min(0).optional(),
        transportadora: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const c = campos[input.etapa]
      // Odin Tubos: volumes = packs + sacos + caixas.
      const porTipo = input.packs !== undefined || input.sacos !== undefined || input.caixas !== undefined
      if (porTipo) input.volumes = (input.packs ?? 0) + (input.sacos ?? 0) + (input.caixas ?? 0)
      if (p.etapa !== input.etapa || !p[c.inicio]) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Essa etapa ainda não foi iniciada.' })
      if (input.etapa === 'embalagem' && !input.volumes && !input.paletes) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Informe os volumes (ou paletes) embalados.' })
      if (input.etapa === 'conferencia') {
        // Odin Tubos: tubo fica pra etapa da NF (ver lib/expedicaoTubos.ts).
        const semTubo = await tuboNaNf(ctx.empresaId)
        const [falta] = await db
          .select({ n: sql<number>`count(*)` })
          .from(expedicaoItens)
          .where(and(eq(expedicaoItens.expedicaoId, p.id), isNull(expedicaoItens.conferidoEm), ...(semTubo ? [sql.raw(`not (${SQL_EH_TUBO})`)] : [])))
        if (Number(falta.n) > 0) throw new TRPCError({ code: 'BAD_REQUEST', message: `Faltam ${falta.n} item(ns) para conferir.` })
        const minimo = (await pedidoSoTubos(p.id, ctx.empresaId)) ? 0 : (await regraFotosPedido(ctx.empresaId)).conferencia
        const tem = minimo > 0 ? await contarFotos(p.id, 'conferencia') : 0
        if (tem < minimo) throw new TRPCError({ code: 'BAD_REQUEST', message: `Tire a foto da bancada antes de terminar a conferência (mínimo ${minimo}, tem ${tem}).` })
      }
      // Embalagem → etapa NF: o pedido fica lá até agendarem a coleta —
      // "aguardando NF" ou, com a nota emitida, "liberado próxima etapa"
      // (João, 2026-10-29). 'agendamento' ficou só pra card antigo.
      let proxima: Etapa = ETAPAS[ETAPAS.indexOf(input.etapa) + 1]
      // Odin Tubos: pedido só de tubos pula a conferência (lib/expedicaoTubos.ts).
      if (input.etapa === 'separacao' && (await pedidoSoTubos(p.id, ctx.empresaId))) proxima = 'embalagem'
      await db
        .update(expedicaoPedidos)
        .set({
          [c.fim]: agoraSqlite(),
          etapa: proxima,
          ...(input.etapa === 'embalagem'
            ? {
                volumes: input.volumes ?? 0,
                cabecotes: input.cabecotes ?? 0,
                paletes: input.paletes ?? 0,
                ...(porTipo ? { packs: input.packs ?? 0, sacos: input.sacos ?? 0, caixas: input.caixas ?? 0 } : {}),
                transportadora: p.transportadoraSap || input.transportadora?.trim() || p.transportadora,
              }
            : {}),
          updatedAt: agoraSqlite(),
        })
        .where(eq(expedicaoPedidos.id, p.id))
    }),

  // Volta uma etapa (clicou errado). Limpa o que a etapa desfeita anotou.
  voltar: featureProcedure(FEATURE)
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const agora = agoraSqlite()
      const soTubos = p.etapa === 'embalagem' && (await pedidoSoTubos(p.id, ctx.empresaId))
      const set: Partial<typeof expedicaoPedidos.$inferInsert> = (() => {
        switch (p.etapa) {
          case 'coletado':
            return { etapa: 'coleta', coletadoEm: null, coletadoColaboradorId: null }
          case 'coleta':
            return { etapa: 'agendamento', agendadoEm: null }
          case 'agendamento':
          case 'nf':
            return { etapa: 'embalagem', embalagemFim: null }
          case 'embalagem':
            // Pulou a conferência (só tubos): volta direto pra separação.
            if (!p.conferenciaInicio && soTubos)
              return { etapa: 'separacao', embalagemColaboradorId: null, embalagemInicio: null, separacaoFim: null }
            return { etapa: 'conferencia', embalagemColaboradorId: null, embalagemInicio: null, conferenciaFim: null }
          case 'conferencia':
            return { etapa: 'separacao', conferenciaColaboradorId: null, conferenciaInicio: null, separacaoFim: null }
          default:
            return { separacaoColaboradorId: null, separacaoInicio: null, separacaoFim: null }
        }
      })()
      await db.update(expedicaoPedidos).set({ ...set, updatedAt: agora }).where(eq(expedicaoPedidos.id, p.id))
      // Desfez a conferência: os itens voltam a ser conferidos do zero.
      if (p.etapa === 'conferencia') {
        await db
          .update(expedicaoItens)
          .set({ qtdConferida: null, conferidoEm: null, tentativasConferencia: 0 })
          .where(eq(expedicaoItens.expedicaoId, p.id))
      }
    }),

  // Conferência às cegas: confere se a quantidade contada bate com a do
  // pedido, sem devolver a quantidade certa.
  // Odin Tubos: quem está conferindo os tubos na etapa da NF (João,
  // 2026-11-16). Escolhe antes de contar; dá pra trocar enquanto falta tubo.
  // Depois de tudo conferido, só o admin troca (pelo Editar).
  conferenteTubos: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), colaboradorId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      if (!(await tuboNaNf(ctx.empresaId))) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Nessa empresa os tubos são conferidos junto com o resto.' })
      if (p.tubosConferidosEm && !(ctx.user.superAdmin || (await temFeature(ctx.user.id, FEATURE_DESCARTAR))))
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Os tubos já foram conferidos — trocar a pessoa agora só o administrador.' })
      await acharColaborador(ctx.empresaId, input.colaboradorId)
      await db.update(expedicaoPedidos).set({ tubosColaboradorId: input.colaboradorId, updatedAt: agoraSqlite() }).where(eq(expedicaoPedidos.id, p.id))
    }),

  conferirItem: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), itemId: z.number(), quantidade: z.number().min(0) }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const item = await db.query.expedicaoItens.findFirst({ where: and(eq(expedicaoItens.id, input.itemId), eq(expedicaoItens.expedicaoId, p.id)) })
      if (!item) throw new TRPCError({ code: 'NOT_FOUND', message: 'Item não encontrado' })
      // Conferido é conferido uma vez só (João 2026-11-13: "conferir de novo não pode acontecer").
      if (item.conferidoEm) return { confere: true }
      const ehTuboNaNf = (await tuboNaNf(ctx.empresaId)) && ehTubo(item.descricao)
      if (ehTuboNaNf) {
        if (!(ETAPAS_CONFERE_TUBO as readonly string[]).includes(p.etapa))
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'Tubo é conferido na etapa da NF — na conferência, conte só as conexões.' })
        if (!p.tubosColaboradorId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Escolha quem está conferindo os tubos antes de contar.' })
      } else if (p.etapa !== 'conferencia' || !p.conferenciaInicio || p.conferenciaFim)
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Inicie a conferência antes de conferir os itens.' })
      // Kit sai do estoque por KIT: conta kits montados (5 PC4 = 5, não 20).
      const esperado = item.ehKit && item.qtdVenda != null ? item.qtdVenda : item.quantidade
      const confere = Math.abs(esperado - input.quantidade) < 0.0001
      await db
        .update(expedicaoItens)
        .set(confere ? { qtdConferida: input.quantidade, conferidoEm: agoraSqlite() } : { tentativasConferencia: item.tentativasConferencia + 1 })
        .where(eq(expedicaoItens.id, item.id))
      if (confere && ehTuboNaNf) {
        const [r] = await db.all<{ n: number }>(
          sql.raw(`select count(*) as n from expedicao_itens where expedicao_id = ${Number(p.id)} and conferido_em is null and ${SQL_EH_TUBO}`)
        )
        if (Number(r?.n ?? 0) === 0) await db.update(expedicaoPedidos).set({ tubosConferidosEm: agoraSqlite() }).where(eq(expedicaoPedidos.id, p.id))
      }
      return { confere }
    }),

  registrarErro: featureProcedure(FEATURE)
    .input(
      z.object({
        id: z.number(),
        etapa: z.enum(['conferencia', 'embalagem', 'expedicao']),
        registradoPorId: z.number().optional(),
        itemCodigo: z.string().optional(),
        descricao: z.string().optional(),
        tipo: z.enum(TIPOS_ERRO),
        quantidade: z.number().optional(),
        observacao: z.string().optional(),
        // Normalmente quem fez a etapa anterior (expedição → embalador).
        // Dá pra apontar outra pessoa quando foi outro que embalou/despachou.
        responsavelId: z.number().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      // Embalagem de pedido que pulou a conferência (só tubos): o erro é de quem separou.
      let responsavelId = p[campos[ETAPA_ANTERIOR[input.etapa]].pessoa] ?? (input.etapa === 'embalagem' ? p.separacaoColaboradorId : null)
      if (input.responsavelId) responsavelId = (await acharColaborador(ctx.empresaId, input.responsavelId)).id
      await db.insert(expedicaoErros).values({
        expedicaoId: p.id,
        etapa: input.etapa,
        responsavelId,
        registradoPorId: input.registradoPorId ?? null,
        itemCodigo: input.itemCodigo || null,
        descricao: input.descricao || null,
        tipo: input.tipo,
        quantidade: input.quantidade ?? null,
        observacao: input.observacao?.trim() || null,
      })
    }),

  removerErro: featureProcedure(FEATURE)
    .input(z.object({ erroId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const e = await db.query.expedicaoErros.findFirst({ where: eq(expedicaoErros.id, input.erroId) })
      if (!e) return
      await acharPedido(ctx.empresaId, e.expedicaoId)
      await db.delete(expedicaoErros).where(eq(expedicaoErros.id, e.id))
    }),

  // Agendar (ou reagendar) a coleta — só com a NF já emitida no SAP.
  agendar: featureProcedure(FEATURE)
    .input(
      z.object({
        id: z.number(),
        transportadora: z.string().trim().min(1, 'Informe a transportadora'),
        coletaAgendada: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Informe dia e hora da coleta'),
        observacao: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => gravarAgendamento(await acharPedido(ctx.empresaId, input.id), input, ctx.user.id)),

  // Odin Tubos: o vendedor dono do cliente agenda a coleta pelo card do
  // Kanban (João 2026-11-12). Mesma regra do estoque: só com a NF emitida.
  agendarPeloVendedor: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        transportadora: z.string().trim().min(1, 'Informe a transportadora'),
        coletaAgendada: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Informe dia e hora da coleta'),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, p.empresaId), columns: { slug: true } })
      if (!EMPRESAS_VENDEDOR_AGENDA.includes(empresa?.slug ?? '')) throw new TRPCError({ code: 'FORBIDDEN', message: 'Nessa empresa quem agenda a coleta é o estoque.' })
      if (ctx.user.role !== 'admin') {
        const dono = p.clienteCodigo
          ? await db.query.clientes.findFirst({
              where: and(eq(clientes.empresaId, p.empresaId), isNull(clientes.deletedAt), eq(clientes.vendedorAtualId, ctx.user.id), or(eq(clientes.codigo, p.clienteCodigo), eq(clientes.codigoAntigo, p.clienteCodigo))),
              columns: { id: true },
            })
          : null
        // O cadastro no CRM pode ter outro código que o do pedido no SAP
        // (código antigo da planilha de representante, cliente em 2 cadastros
        // — João 2026-11-16, Star Engenharia "10669" × pedido 9430). Vale
        // também quem tem a venda do pedido no card: a vendedora da venda ou
        // a dona do cadastro onde a venda caiu (é o mesmo card que mostra o
        // botão de agendar).
        const entries = p.orderEntriesSap.split(',').map((e) => Number(e.trim())).filter((n) => Number.isFinite(n) && n > 0)
        const numeros = p.pedidosSap.split(',').map((n) => n.trim()).filter(Boolean)
        const daVenda =
          dono || (!entries.length && !numeros.length)
            ? null
            : await db
                .select({ id: vendas.id })
                .from(vendas)
                .innerJoin(clientes, eq(clientes.id, vendas.clienteId))
                .where(
                  and(
                    isNull(vendas.deletedAt),
                    eq(clientes.empresaId, p.empresaId),
                    or(
                      entries.length ? inArray(vendas.pedidoSapEntry, entries) : undefined,
                      numeros.length ? inArray(vendas.numeroPedido, numeros) : undefined
                    ),
                    or(eq(vendas.vendedorId, ctx.user.id), eq(clientes.vendedorAtualId, ctx.user.id))
                  )
                )
                .limit(1)
                .then((r) => r[0] ?? null)
        if (!dono && !daVenda) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só o vendedor do cliente agenda essa coleta.' })
      }
      return gravarAgendamento(p, input, ctx.user.id)
    }),

  // pelaLeitura: liberado pelo leitor de código de barras na hora que a
  // transportadora chega — vale também sem a coleta agendada (NF emitida).
  coletar: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), colaboradorId: z.number().optional(), pelaLeitura: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const pendencias = await pendenciasColeta(ctx.empresaId, p)
      const etapaOk = p.etapa === 'coleta' || (input.pelaLeitura && ['nf', 'agendamento'].includes(p.etapa))
      if (!etapaOk) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Só dá pra marcar coleta com a NF emitida e a coleta agendada.' })
      await travaPix(p)
      await travaIsento(p)
      if (pendencias.length) throw new TRPCError({ code: 'BAD_REQUEST', message: pendencias.join(' · ') })
      await db
        .update(expedicaoPedidos)
        .set({
          etapa: 'coletado',
          coletadoEm: agoraSqlite(),
          coletadoColaboradorId: input.colaboradorId ?? null,
          transportadora: p.transportadora ?? p.transportadoraSap,
          updatedAt: agoraSqlite(),
        })
        .where(eq(expedicaoPedidos.id, p.id))
    }),

  // Leitor de código de barras (João, 2026-11-13): bipa a etiqueta de volume
  // (V<pedido>-<n>), o código da DANFE ou digita pedido/NF → acha o pedido
  // pronto pra sair. A tela junta os volumes bipados e libera a coleta.
  leitorColeta: featureProcedure(FEATURE)
    .input(z.object({ codigo: z.string().trim().min(1).max(80) }))
    .mutation(async ({ ctx, input }) => {
      const l = lerCodigoColeta(input.codigo)
      if (!l) throw new TRPCError({ code: 'BAD_REQUEST', message: `Código não reconhecido: ${input.codigo}` })
      const candidatos = await db
        .select()
        .from(expedicaoPedidos)
        .where(and(eq(expedicaoPedidos.empresaId, ctx.empresaId), notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado'])))
        .orderBy(desc(expedicaoPedidos.id))
      const doPedido = (n: string) => candidatos.filter((c) => c.pedidosSap.split(',').map((x) => x.trim()).includes(n))
      const achados =
        l.tipo === 'volume' ? doPedido(l.pedido) : l.tipo === 'nf' ? candidatos.filter((c) => c.nfNumero === l.nf) : [...doPedido(l.numero), ...candidatos.filter((c) => c.nfNumero === l.numero)]
      // Prefere o card ainda na fila; senão o mais recente (pra avisar "já coletado").
      const p = achados.find((c) => c.etapa !== 'coletado') ?? achados[0]
      if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: l.tipo === 'nf' ? `NF ${l.nf} não está no quadro` : `Pedido ${l.tipo === 'volume' ? l.pedido : l.numero} não está no quadro` })
      if (l.tipo === 'volume' && p.volumes != null && (l.volume < 1 || l.volume > p.volumes))
        throw new TRPCError({ code: 'BAD_REQUEST', message: `Pedido ${p.pedidosSap} tem ${p.volumes} volume(s) — etiqueta ${l.volume} não é dele (reimprima as etiquetas)` })
      const pendencias = p.etapa === 'coletado' ? [] : await pendenciasColeta(ctx.empresaId, p)
      if (!['nf', 'agendamento', 'coleta', 'coletado'].includes(p.etapa)) pendencias.unshift(`Ainda está na ${p.etapa === 'separacao' ? 'separação' : p.etapa === 'conferencia' ? 'conferência' : 'embalagem'}`)
      return {
        id: p.id,
        pedidosSap: p.pedidosSap,
        clienteNome: p.clienteNome,
        etapa: p.etapa,
        nfNumero: p.nfNumero,
        volumes: p.volumes,
        volumeLido: l.tipo === 'volume' ? l.volume : null,
        transportadora: p.transportadora ?? p.transportadoraSap,
        coletadoEm: p.coletadoEm,
        pendencias,
      }
    }),

  sincronizarAgora: featureProcedure(FEATURE).mutation(() => sincronizarExpedicaoSap()),

  // Pedidos de venda abertos no SAP (últimos 15 dias) que ainda não têm
  // picking — a mesma foto que alimenta a jornada do vendedor.
  pedidosSemPicking: featureProcedure(FEATURE).query(async ({ ctx }) => {
    const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
    if (!empresa) return []
    const linhas = await db
      .select()
      .from(sapPedidosPendentes)
      .where(and(eq(sapPedidosPendentes.tipo, 'pedido'), eq(sapPedidosPendentes.empresaSlug, empresa.slug)))
      .orderBy(asc(sapPedidosPendentes.data))
    const codigos = [...new Set(linhas.map((l) => l.codigoCliente))]
    const nomes = codigos.length
      ? await db.select({ codigo: clientes.codigo, nome: clientes.razaoSocial }).from(clientes).where(and(eq(clientes.empresaId, ctx.empresaId), inArray(clientes.codigo, codigos)))
      : []
    const nomeDe = new Map(nomes.map((n) => [n.codigo, n.nome]))
    return linhas.map((l) => ({ numero: l.numero, codigoCliente: l.codigoCliente, cliente: nomeDe.get(l.codigoCliente) ?? null, data: l.data, valor: l.valor, vendedorSap: l.vendedorSap }))
  }),

  // Gera a lista de picking no SAP (todas as linhas em aberto do pedido) e
  // já roda a sincronização pra o card aparecer na Expedição.
  gerarPicking: featureProcedure(FEATURE)
    .input(z.object({ numero: z.string().regex(/^\d+$/) }))
    .mutation(async ({ ctx, input }) => {
      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
      const filial = empresa ? filialDaEmpresa(empresa.slug) : null
      if (!filial || ![3, 4].includes(filial)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Gerar picking só na Joitec, Odin Automação e Odin Tubos' })
      // Um picking por pedido de cada vez (clique duplo criava dois).
      const chave = `${filial}:${input.numero}`
      if (gerandoPicking.has(chave)) throw new TRPCError({ code: 'CONFLICT', message: 'Esse picking já está sendo gerado — aguarde' })
      gerandoPicking.add(chave)
      let r
      try {
        if (empresa!.slug === 'odin-tubos') {
          const [automacao, odinTubos] = await Promise.all([vendedoresAutomacaoSap(), vendedoresOdinTubosSap()])
          r = await gerarPickingSap([4, 3], Number(input.numero), ctx.user.name, (o) => slugDoPedidoSap(o.BPL_IDAssignedToInvoice, o.SalesPersonCode, automacao, odinTubos) === 'odin-tubos')
        } else {
          r = await gerarPickingSap([filial], Number(input.numero), ctx.user.name)
        }
      } catch (e) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: `SAP: ${(e as Error).message}` })
      } finally {
        gerandoPicking.delete(chave)
      }
      await db.delete(sapPedidosPendentes).where(and(eq(sapPedidosPendentes.tipo, 'pedido'), eq(sapPedidosPendentes.numero, input.numero), eq(sapPedidosPendentes.empresaSlug, empresa!.slug)))
      await sincronizarExpedicaoSap().catch((e) => console.error('[expedicao] sincronizar depois do picking:', e))
      return r
    }),

  // Depois da conferência no CRM: marca o picking como separado no SAP.
  posicoesConferenciaSap: featureProcedure(FEATURE)
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      try {
        return await posicoesParaConferenciaSap(p.id)
      } catch (e) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: `SAP: ${(e as Error).message}` })
      }
    }),

  registrarConferenciaSap: featureProcedure(FEATURE)
    .input(z.object({ id: z.number().int(), bins: z.record(z.string(), z.string()).optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      if (!p.conferenciaFim) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Termine a conferência no CRM antes' })
      let r
      try {
        r = await registrarConferenciaSap(p.id, p.pickListSap, input.bins ?? {})
      } catch (e) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: `SAP: ${(e as Error).message}` })
      }
      await db.update(expedicaoPedidos).set({ statusPickingSap: 'ps_Picked', updatedAt: agoraSqlite() }).where(eq(expedicaoPedidos.id, p.id))
      return r
    }),

  // ---- Ações pra resolver de uma vez (pedido do João, 2026-11-02, na
  // subida: "pedidos que já foram feitos mas quero finalizar o processo
  // todo"; cancelar, voltar, pausar, editar). Finalizar, mover, cancelar e
  // reabrir: só quem tem `expedicao_descartar` (admin); pausar e editar:
  // o estoque (trocar a pessoa de uma etapa: só admin).

  // Fecha sem passar pelas etapas (já saiu antes da fila existir, foi feito
  // no papel...). Vai como histórico: fora do desempenho e do % no prazo.
  finalizar: featureProcedure(FEATURE_DESCARTAR)
    .input(z.object({ ids: z.array(z.number()).min(1).max(500), motivo: z.string().trim().optional() }))
    .mutation(async ({ ctx, input }) => {
      const agora = agoraSqlite()
      let n = 0
      for (const id of input.ids) {
        const p = await acharPedido(ctx.empresaId, id)
        if (['coletado', 'cancelado', 'descartado'].includes(p.etapa)) continue
        const nota = `Finalizado manualmente por ${ctx.user.name} em ${agora.slice(8, 10)}/${agora.slice(5, 7)}${input.motivo ? ` — ${input.motivo}` : ''}`
        await db
          .update(expedicaoPedidos)
          .set({
            etapa: 'coletado',
            coletadoEm: agora,
            finalizadoManual: true,
            historico: true,
            pausadoEm: null,
            pausaMotivo: null,
            pausadoPor: null,
            observacao: [p.observacao, nota].filter(Boolean).join(' · '),
            updatedAt: agora,
          })
          .where(eq(expedicaoPedidos.id, p.id))
        n++
      }
      return { finalizados: n }
    }),

  // Pula pra uma etapa (ex.: já separado no papel → direto pra conferência).
  // Não preenche quem fez — a etapa pulada não conta no desempenho.
  moverPara: featureProcedure(FEATURE_DESCARTAR)
    .input(z.object({ ids: z.array(z.number()).min(1).max(500), etapa: z.enum(['separacao', 'conferencia', 'embalagem', 'nf', 'coleta']) }))
    .mutation(async ({ ctx, input }) => {
      let n = 0
      for (const id of input.ids) {
        const p = await acharPedido(ctx.empresaId, id)
        if (['coletado', 'cancelado', 'descartado'].includes(p.etapa) || p.etapa === input.etapa) continue
        if (input.etapa === 'coleta' && !p.nfNumero) continue
        const alvo = ETAPAS.indexOf(input.etapa)
        // Etapas com pessoa a partir do destino ficam em aberto de novo.
        const limpar: Partial<typeof expedicaoPedidos.$inferInsert> = {}
        for (const e of ETAPAS_COM_PESSOA)
          if (ETAPAS.indexOf(e) >= alvo) Object.assign(limpar, { [campos[e].pessoa]: null, [campos[e].inicio]: null, [campos[e].fim]: null })
        await db
          .update(expedicaoPedidos)
          .set({ ...limpar, etapa: input.etapa, ...(alvo < ETAPAS.indexOf('coleta') ? { agendadoEm: null } : {}), updatedAt: agoraSqlite() })
          .where(eq(expedicaoPedidos.id, p.id))
        if (alvo <= ETAPAS.indexOf('conferencia'))
          await db.update(expedicaoItens).set({ qtdConferida: null, conferidoEm: null, tentativasConferencia: 0 }).where(eq(expedicaoItens.expedicaoId, p.id))
        n++
      }
      return { movidos: n }
    }),

  // Cancela sem recriar (diferente do descarte). Fica na lista com o motivo.
  cancelar: featureProcedure(FEATURE_DESCARTAR)
    .input(z.object({ ids: z.array(z.number()).min(1).max(500), motivo: z.string().trim().min(3, 'Escreva o motivo') }))
    .mutation(async ({ ctx, input }) => {
      let n = 0
      for (const id of input.ids) {
        const p = await acharPedido(ctx.empresaId, id)
        if (['cancelado', 'descartado'].includes(p.etapa)) continue
        await db
          .update(expedicaoPedidos)
          .set({ etapa: 'cancelado', etapaAntesCancelar: p.etapa, descartadoEm: agoraSqlite(), descartadoPor: ctx.user.id, motivoDescarte: input.motivo, updatedAt: agoraSqlite() })
          .where(eq(expedicaoPedidos.id, p.id))
        n++
      }
      return { cancelados: n }
    }),

  reabrir: featureProcedure(FEATURE_DESCARTAR)
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      if (p.etapa !== 'cancelado') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Só pedido cancelado pode ser reaberto (descartado é recriado sozinho pelo SAP).' })
      const etapa = (p.etapaAntesCancelar && (ETAPAS as readonly string[]).includes(p.etapaAntesCancelar) ? p.etapaAntesCancelar : 'separacao') as Etapa
      await db
        .update(expedicaoPedidos)
        .set({ etapa, etapaAntesCancelar: null, descartadoEm: null, descartadoPor: null, motivoDescarte: null, updatedAt: agoraSqlite() })
        .where(eq(expedicaoPedidos.id, p.id))
    }),

  pausar: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), tipo: z.enum(TIPOS_PAUSA), motivo: z.string().trim().optional() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      if (['coletado', 'cancelado', 'descartado'].includes(p.etapa)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse pedido já saiu da fila.' })
      if (p.pausadoEm) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse pedido já está pausado.' })
      const detalhe = input.motivo || null
      if (input.tipo === 'outro' && (detalhe?.length ?? 0) < 3) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Escreva o motivo da pausa' })
      const agora = agoraSqlite()
      const texto = input.tipo === 'outro' ? detalhe : `${ROTULO_PAUSA[input.tipo]}${detalhe ? ` — ${detalhe}` : ''}`
      await db.transaction(async (tx) => {
        await tx.update(expedicaoPedidos).set({ pausadoEm: agora, pausadoPor: ctx.user.id, pausaMotivo: texto, updatedAt: agora }).where(eq(expedicaoPedidos.id, p.id))
        await tx.insert(expedicaoPausas).values({ expedicaoId: p.id, tipo: input.tipo, motivo: texto, pausadoEm: agora, pausadoPor: ctx.user.id })
      })
    }),

  retomar: featureProcedure(FEATURE)
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const agora = agoraSqlite()
      await db.transaction(async (tx) => {
        await tx.update(expedicaoPedidos).set({ pausadoEm: null, pausadoPor: null, pausaMotivo: null, updatedAt: agora }).where(eq(expedicaoPedidos.id, p.id))
        await tx.update(expedicaoPausas).set({ retomadoEm: agora }).where(and(eq(expedicaoPausas.expedicaoId, p.id), isNull(expedicaoPausas.retomadoEm)))
      })
    }),

  // Corrige o que foi anotado errado. Trocar quem fez uma etapa muda o
  // desempenho — só admin.
  editar: featureProcedure(FEATURE)
    .input(
      z.object({
        id: z.number(),
        volumes: z.number().int().min(0).nullable().optional(),
        cabecotes: z.number().int().min(0).nullable().optional(),
        paletes: z.number().int().min(0).nullable().optional(),
        packs: z.number().int().min(0).nullable().optional(),
        sacos: z.number().int().min(0).nullable().optional(),
        caixas: z.number().int().min(0).nullable().optional(),
        transportadora: z.string().nullable().optional(),
        observacao: z.string().nullable().optional(),
        separacaoColaboradorId: z.number().nullable().optional(),
        conferenciaColaboradorId: z.number().nullable().optional(),
        embalagemColaboradorId: z.number().nullable().optional(),
        tubosColaboradorId: z.number().nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const p = await acharPedido(ctx.empresaId, input.id)
      const { id: _id, separacaoColaboradorId, conferenciaColaboradorId, embalagemColaboradorId, tubosColaboradorId, ...resto } = input
      const pessoas = { separacaoColaboradorId, conferenciaColaboradorId, embalagemColaboradorId, tubosColaboradorId }
      const trocaPessoa = Object.values(pessoas).some((v) => v !== undefined)
      if (trocaPessoa && !(ctx.user.superAdmin || (await temFeature(ctx.user.id, FEATURE_DESCARTAR))))
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Trocar quem fez a etapa é só para administrador.' })
      for (const v of Object.values(pessoas)) if (v) await acharColaborador(ctx.empresaId, v)
      const set: Record<string, unknown> = {}
      for (const [k, v] of Object.entries({ ...resto, ...pessoas })) if (v !== undefined) set[k] = typeof v === 'string' ? v.trim() || null : v
      // Odin Tubos: mexeu em packs/sacos/caixas → volumes = soma.
      if (input.packs !== undefined || input.sacos !== undefined || input.caixas !== undefined) {
        const n = (v: number | null | undefined, atual: number | null) => (v === undefined ? atual ?? 0 : v ?? 0)
        set.volumes = n(input.packs, p.packs) + n(input.sacos, p.sacos) + n(input.caixas, p.caixas)
      }
      if (!Object.keys(set).length) return
      await db.update(expedicaoPedidos).set({ ...set, updatedAt: agoraSqlite() }).where(eq(expedicaoPedidos.id, p.id))
    }),


  // Painel de TV "Controle Logístico" (pedido do João, 2026-10-29, pro
  // Financeiro, TV de 75"): as 3 empresas juntas (Joitec, Odin Tubos, Odin
  // Automação), quantidade e pedidos em cada etapa. Agendamento entra em
  // "Aguardando coleta"; coletados = hoje. `desde` = quando entrou na etapa.
  painelTv: featureProcedure(FEATURE_PAINEL).query(async () => {
    const lista = await db.query.empresas.findMany({ where: inArray(empresas.slug, ['joitec', 'odin-tubos', 'joitec-automacao']) })
    const nomeEmpresa = new Map(lista.map((e) => [e.id, e.slug === 'joitec' ? 'Joitec' : e.slug === 'odin-tubos' ? 'Odin Tubos' : 'Automação']))
    const inicioHojeUtc = new Date(`${hojeBrString()}T00:00:00-03:00`).toISOString().replace('T', ' ').slice(0, 19)
    const pedidos = await db
      .select()
      .from(expedicaoPedidos)
      .where(
        and(
          inArray(expedicaoPedidos.empresaId, lista.map((e) => e.id)),
          eq(expedicaoPedidos.historico, false),
          notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado']),
          or(ne(expedicaoPedidos.etapa, 'coletado'), gte(expedicaoPedidos.coletadoEm, inicioHojeUtc))
        )
      )
      .orderBy(asc(expedicaoPedidos.inicioPrazo))
      .then(aplicarOrdemSeparacao)
    const ids = [...new Set(pedidos.flatMap((p) => [p.separacaoColaboradorId, p.conferenciaColaboradorId, p.embalagemColaboradorId]).filter((x): x is number => !!x))]
    const nomes = new Map(ids.length ? (await db.select({ id: expedicaoColaboradores.id, nome: expedicaoColaboradores.nome }).from(expedicaoColaboradores).where(inArray(expedicaoColaboradores.id, ids))).map((c) => [c.id, c.nome]) : [])
    const agora = Date.now()
    const coluna = (etapa: string) => (etapa === 'agendamento' ? 'nf' : etapa)
    const linhas = pedidos.map((p) => {
      const [desde, quem] = ((): [string | null, number | null] => {
        switch (p.etapa) {
          case 'separacao':
            return [p.separacaoInicio ?? p.inicioPrazo, p.separacaoInicio ? p.separacaoColaboradorId : null]
          case 'conferencia':
            return [p.conferenciaInicio ?? p.separacaoFim, p.conferenciaInicio ? p.conferenciaColaboradorId : null]
          case 'embalagem':
            return [p.embalagemInicio ?? p.conferenciaFim, p.embalagemInicio ? p.embalagemColaboradorId : null]
          case 'nf':
            return [p.embalagemFim, null]
          case 'coletado':
            return [p.coletadoEm, null]
          default:
            return [p.agendadoEm ?? p.nfEmissao ?? p.embalagemFim, null]
        }
      })()
      const limite = prazoLimite(p)
      return {
        id: p.id,
        coluna: coluna(p.etapa),
        pedido: p.pedidosSap,
        cliente: p.clienteNome ?? '',
        empresa: nomeEmpresa.get(p.empresaId) ?? '',
        desde,
        trabalhando: quem ? nomes.get(quem) ?? null : null,
        nf: p.nfNumero,
        coletaAgendada: p.etapa === 'coleta' ? p.coletaAgendada : null,
        liberado: (p.etapa === 'nf' || p.etapa === 'agendamento') && !!p.nfNumero,
        atrasado: p.etapa !== 'coletado' && agora > limite,
        noPrazo: p.coletadoEm ? ms(p.coletadoEm) <= limite : null,
      }
    })
    return {
      linhas,
      atualizadoEm: new Date().toISOString(),
    }
  }),

  // Telas extras dos painéis de TV (pedido do João, 2026-11-02): resumo por
  // empresa (Joitec, Odin Tubos, Odin Automação) — inclusive quantas notas
  // estão esperando o Financeiro emitir —, a equipe do dia e as coletas da
  // semana. Serve o painel do estoque (`painel_logistica`) e o Painel
  // Financeiro (`painel_financeiro`).
  painelResumo: protectedProcedure.query(async ({ ctx }) => {
    if (!ctx.user.superAdmin && !(await temFeature(ctx.user.id, FEATURE_PAINEL)) && !(await temFeature(ctx.user.id, 'painel_financeiro')))
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Acesso restrito a esse setor' })
    const lista = await db.query.empresas.findMany({ where: inArray(empresas.slug, ['joitec', 'odin-tubos', 'joitec-automacao']) })
    const ordem = ['joitec', 'odin-tubos', 'joitec-automacao']
    lista.sort((a, b) => ordem.indexOf(a.slug) - ordem.indexOf(b.slug))
    const nome = (slug: string) => (slug === 'joitec' ? 'Joitec' : slug === 'odin-tubos' ? 'Odin Tubos' : 'Odin Automação')
    const hoje = hojeBrString()
    const inicioDia = (dia: string) => new Date(`${dia}T00:00:00-03:00`).toISOString().replace('T', ' ').slice(0, 19)
    const seteDias = new Date(`${hoje}T12:00:00Z`)
    seteDias.setUTCDate(seteDias.getUTCDate() - 6)
    const desde7 = inicioDia(seteDias.toISOString().slice(0, 10))
    const inicioHoje = inicioDia(hoje)
    const agora = Date.now()
    const pedidos = await db
      .select()
      .from(expedicaoPedidos)
      .where(
        and(
          inArray(expedicaoPedidos.empresaId, lista.map((e) => e.id)),
          eq(expedicaoPedidos.historico, false),
          notInArray(expedicaoPedidos.etapa, ['cancelado', 'descartado']),
          or(ne(expedicaoPedidos.etapa, 'coletado'), gte(expedicaoPedidos.coletadoEm, desde7))
        )
      )
    const ativos = pedidos.filter((p) => p.etapa !== 'coletado')
    const diaBr = (utc: string) => new Date(Date.parse(`${utc.replace(' ', 'T')}Z`) - 3 * 3600_000).toISOString().slice(0, 10)

    const empresasResumo = lista.map((e) => {
      const dela = ativos.filter((p) => p.empresaId === e.id)
      const col = (etapa: string) => dela.filter((p) => p.etapa === etapa)
      const aguardandoNf = dela.filter((p) => (p.etapa === 'nf' || p.etapa === 'agendamento') && !p.nfNumero)
      const coletadosHoje = pedidos.filter((p) => p.empresaId === e.id && p.etapa === 'coletado' && p.coletadoEm && p.coletadoEm >= inicioHoje)
      return {
        slug: e.slug,
        nome: nome(e.slug),
        separacao: col('separacao').length,
        conferencia: col('conferencia').length,
        embalagem: col('embalagem').length,
        aguardandoNf: aguardandoNf.length,
        liberados: dela.filter((p) => (p.etapa === 'nf' || p.etapa === 'agendamento') && !!p.nfNumero).length,
        coleta: col('coleta').length,
        coletadosHoje: coletadosHoje.length,
        noPrazoHoje: coletadosHoje.filter((p) => ms(p.coletadoEm) <= prazoLimite(p)).length,
        atrasados: dela.filter((p) => agora > prazoLimite(p)).length,
        pausados: dela.filter((p) => !!p.pausadoEm).length,
        emAndamento: dela.length,
        // Notas que o Financeiro precisa emitir: embalado, sem NF ainda.
        notasAguardando: aguardandoNf
          .map((p) => ({ pedido: p.pedidosSap, cliente: p.clienteNome ?? '', desde: p.embalagemFim, volumes: p.volumes, atrasado: agora > prazoLimite(p) }))
          .sort((a, b) => (a.desde ?? '').localeCompare(b.desde ?? '')),
      }
    })

    // Equipe hoje: etapas terminadas hoje por pessoa + erros de hoje.
    const pessoas = await db.query.expedicaoColaboradores.findMany({ where: inArray(expedicaoColaboradores.empresaId, lista.map((e) => e.id)) })
    const feitosHoje = await db
      .select()
      .from(expedicaoPedidos)
      .where(
        and(
          inArray(expedicaoPedidos.empresaId, lista.map((e) => e.id)),
          eq(expedicaoPedidos.historico, false),
          or(gte(expedicaoPedidos.separacaoFim, inicioHoje), gte(expedicaoPedidos.conferenciaFim, inicioHoje), gte(expedicaoPedidos.embalagemFim, inicioHoje))
        )
      )
    const errosHoje = await db.select({ responsavelId: expedicaoErros.responsavelId }).from(expedicaoErros).where(gte(expedicaoErros.createdAt, inicioHoje))
    const empresaSlug = new Map(lista.map((e) => [e.id, e.slug]))
    const equipe = pessoas
      .filter((c) => c.ativo)
      .map((c) => {
        const conta = (fim: 'separacaoFim' | 'conferenciaFim' | 'embalagemFim', quem: 'separacaoColaboradorId' | 'conferenciaColaboradorId' | 'embalagemColaboradorId') =>
          feitosHoje.filter((p) => p[quem] === c.id && p[fim] && p[fim]! >= inicioHoje)
        const sep = conta('separacaoFim', 'separacaoColaboradorId')
        const conf = conta('conferenciaFim', 'conferenciaColaboradorId')
        const emb = conta('embalagemFim', 'embalagemColaboradorId')
        const agoraFazendo = ativos.find(
          (p) =>
            (p.etapa === 'separacao' && p.separacaoColaboradorId === c.id && p.separacaoInicio && !p.separacaoFim) ||
            (p.etapa === 'conferencia' && p.conferenciaColaboradorId === c.id && p.conferenciaInicio && !p.conferenciaFim) ||
            (p.etapa === 'embalagem' && p.embalagemColaboradorId === c.id && p.embalagemInicio && !p.embalagemFim)
        )
        return {
          id: c.id,
          nome: c.nome,
          empresa: nome(empresaSlug.get(c.empresaId) ?? ''),
          separados: sep.length,
          conferidos: conf.length,
          embalados: emb.length,
          pecas: [...sep, ...conf, ...emb].reduce((s, p) => s + p.pecas, 0),
          erros: errosHoje.filter((e) => e.responsavelId === c.id).length,
          agora: agoraFazendo ? `${agoraFazendo.etapa === 'separacao' ? 'separando' : agoraFazendo.etapa === 'conferencia' ? 'conferindo' : 'embalando'} ${agoraFazendo.pedidosSap}` : null,
        }
      })
      .filter((p) => p.separados + p.conferidos + p.embalados > 0 || p.agora)
      .sort((a, b) => b.separados + b.conferidos + b.embalados - (a.separados + a.conferidos + a.embalados))

    // Coletas: agendadas pra hoje por transportadora + últimos 7 dias.
    const agendadasHoje = ativos.filter((p) => p.etapa === 'coleta' && p.coletaAgendada?.slice(0, 10) === hoje)
    const porTransp = new Map<string, { transportadora: string; agendadas: number; coletadas: number; volumes: number }>()
    for (const p of [...agendadasHoje, ...pedidos.filter((p) => p.etapa === 'coletado' && p.coletadoEm && p.coletadoEm >= inicioHoje)]) {
      const t = (p.transportadora ?? 'Sem transportadora').trim() || 'Sem transportadora'
      const x = porTransp.get(t) ?? { transportadora: t, agendadas: 0, coletadas: 0, volumes: 0 }
      if (p.etapa === 'coletado') x.coletadas++
      else x.agendadas++
      x.volumes += p.volumes ?? 0
      porTransp.set(t, x)
    }
    const dias = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(seteDias)
      d.setUTCDate(d.getUTCDate() + i)
      return d.toISOString().slice(0, 10)
    })
    const semana = dias.map((dia) => {
      const doDia = pedidos.filter((p) => p.etapa === 'coletado' && p.coletadoEm && diaBr(p.coletadoEm) === dia)
      return { dia, coletados: doDia.length, noPrazo: doDia.filter((p) => ms(p.coletadoEm) <= prazoLimite(p)).length }
    })

    return {
      empresas: empresasResumo,
      equipe,
      transportadoras: [...porTransp.values()].sort((a, b) => b.agendadas + b.coletadas - (a.agendadas + a.coletadas)),
      semana,
      atualizadoEm: new Date().toISOString(),
    }
  }),

  // Descartar = pedido que voltou (o SAP mudou o picking): sai da fila, fica
  // em "Descartados" com o motivo, e a busca no SAP já cria o card novo com
  // o picking atual. `expedicao_descartar` (admin) — ver podeDescartarPedido; pedido do
  // João, 2026-10-29.
  podeDescartar: featureProcedure(FEATURE).query(({ ctx }) => (ctx.user.superAdmin ? true : temFeature(ctx.user.id, FEATURE_DESCARTAR))),

  // Só o descarte (o resto do `expedicao_descartar` segue só do admin): na
  // Odin Tubos, todo o estoque descarta (João, 2026-12-11).
  podeDescartarPedido: featureProcedure(FEATURE).query(({ ctx }) => podeDescartarPedido(ctx)),

  descartar: featureProcedure(FEATURE)
    .input(z.object({ id: z.number(), motivo: z.string().trim().min(3, 'Escreva o motivo do descarte') }))
    .mutation(async ({ ctx, input }) => {
      const acesso = await podeDescartarPedido(ctx)
      if (!acesso) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só um administrador descarta o pedido.' })
      const p = await acharPedido(ctx.empresaId, input.id)
      if (p.etapa === 'descartado') return { recriado: false }
      if (acesso === 'estoque' && ['coletado', 'cancelado'].includes(p.etapa))
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Pedido coletado ou cancelado: só um administrador descarta.' })
      await db
        .update(expedicaoPedidos)
        .set({ etapa: 'descartado', etapaAntesCancelar: p.etapa, descartadoEm: agoraSqlite(), descartadoPor: ctx.user.id, motivoDescarte: input.motivo, updatedAt: agoraSqlite() })
        .where(eq(expedicaoPedidos.id, p.id))
      const r = await sincronizarExpedicaoSap().catch(() => null)
      return { recriado: !!r?.novas }
    }),

  descartados: featureProcedure(FEATURE).query(async ({ ctx }) => {
    const lista = await db
      .select({
        id: expedicaoPedidos.id,
        pedidosSap: expedicaoPedidos.pedidosSap,
        pickListSap: expedicaoPedidos.pickListSap,
        clienteNome: expedicaoPedidos.clienteNome,
        descartadoEm: expedicaoPedidos.descartadoEm,
        motivoDescarte: expedicaoPedidos.motivoDescarte,
        alteracaoSap: expedicaoPedidos.alteracaoSap,
        separacaoFim: expedicaoPedidos.separacaoFim,
        conferenciaFim: expedicaoPedidos.conferenciaFim,
        embalagemFim: expedicaoPedidos.embalagemFim,
        etapa: expedicaoPedidos.etapa,
        etapaAntesCancelar: expedicaoPedidos.etapaAntesCancelar,
        por: users.name,
      })
      .from(expedicaoPedidos)
      .leftJoin(users, eq(users.id, expedicaoPedidos.descartadoPor))
      .where(and(eq(expedicaoPedidos.empresaId, ctx.empresaId), inArray(expedicaoPedidos.etapa, ['descartado', 'cancelado'])))
      .orderBy(desc(expedicaoPedidos.descartadoEm))
      .limit(200)
    return lista
  }),

  // Lista dos erros do período (tela Desempenho): quando, pedido, tipo e pra
  // quem contou — pra ver e corrigir o "placar" de cada um.
  errosPeriodo: featureProcedure(FEATURE)
    .input(z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(async ({ ctx, input }) => {
      const deUtc = new Date(`${input.de}T00:00:00-03:00`).toISOString().replace('T', ' ').slice(0, 19)
      const ateUtc = new Date(`${input.ate}T23:59:59-03:00`).toISOString().replace('T', ' ').slice(0, 19)
      return db
        .select({
          id: expedicaoErros.id,
          createdAt: expedicaoErros.createdAt,
          etapa: expedicaoErros.etapa,
          tipo: expedicaoErros.tipo,
          itemCodigo: expedicaoErros.itemCodigo,
          descricao: expedicaoErros.descricao,
          quantidade: expedicaoErros.quantidade,
          observacao: expedicaoErros.observacao,
          responsavelId: expedicaoErros.responsavelId,
          responsavelNome: expedicaoColaboradores.nome,
          expedicaoId: expedicaoPedidos.id,
          pedidosSap: expedicaoPedidos.pedidosSap,
          clienteNome: expedicaoPedidos.clienteNome,
          nfNumero: expedicaoPedidos.nfNumero,
        })
        .from(expedicaoErros)
        .innerJoin(expedicaoPedidos, eq(expedicaoPedidos.id, expedicaoErros.expedicaoId))
        .leftJoin(expedicaoColaboradores, eq(expedicaoColaboradores.id, expedicaoErros.responsavelId))
        .where(and(eq(expedicaoPedidos.empresaId, ctx.empresaId), gte(expedicaoErros.createdAt, deUtc), lte(expedicaoErros.createdAt, ateUtc)))
        .orderBy(desc(expedicaoErros.createdAt))
    }),

  vendedoresProblemas: featureProcedure(FEATURE)
    .input(z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(({ ctx, input }) => vendedoresComProblemas(ctx.empresaId, input.de, input.ate)),

  // Substitui o "Painel Diário"/"Painel Mensal" da planilha. Cada etapa
  // terminada no período conta 1 pedido pra quem fez; peças/itens do
  // pedido; erros = registrados no período em que a pessoa é a responsável.
  // Bonificação: erros ÷ pedidos ≤ limite da pessoa.
  desempenho: featureProcedure(FEATURE)
    .input(z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(async ({ ctx, input }) => {
      const deUtc = new Date(`${input.de}T00:00:00-03:00`).toISOString().replace('T', ' ').slice(0, 19)
      const ateUtc = new Date(`${input.ate}T23:59:59-03:00`).toISOString().replace('T', ' ').slice(0, 19)
      const pessoas = await db.query.expedicaoColaboradores.findMany({ where: eq(expedicaoColaboradores.empresaId, ctx.empresaId) })
      const pedidos = await db
        .select()
        .from(expedicaoPedidos)
        .where(
          and(
            eq(expedicaoPedidos.empresaId, ctx.empresaId),
            eq(expedicaoPedidos.historico, false),
            or(
              and(gte(expedicaoPedidos.separacaoFim, deUtc), lte(expedicaoPedidos.separacaoFim, ateUtc)),
              and(gte(expedicaoPedidos.conferenciaFim, deUtc), lte(expedicaoPedidos.conferenciaFim, ateUtc)),
              and(gte(expedicaoPedidos.embalagemFim, deUtc), lte(expedicaoPedidos.embalagemFim, ateUtc)),
              and(gte(expedicaoPedidos.coletadoEm, deUtc), lte(expedicaoPedidos.coletadoEm, ateUtc))
            )
          )
        )
      const erros = await db
        .select({ responsavelId: expedicaoErros.responsavelId, etapa: expedicaoErros.etapa, n: sql<number>`count(*)` })
        .from(expedicaoErros)
        .innerJoin(expedicaoPedidos, eq(expedicaoPedidos.id, expedicaoErros.expedicaoId))
        .where(and(eq(expedicaoPedidos.empresaId, ctx.empresaId), gte(expedicaoErros.createdAt, deUtc), lte(expedicaoErros.createdAt, ateUtc)))
        .groupBy(expedicaoErros.responsavelId, expedicaoErros.etapa)
      const errosPor = new Map<number | null, number>()
      // Erro por etapa do trabalho que errou (Joitec, 2026-11-17): achado na
      // conferência = erro de separação; na embalagem = de conferência; na
      // expedição = de embalagem (mesma regra do ETAPA_ANTERIOR).
      const errosEtapaPor = new Map<number | null, Record<EtapaPessoa, number>>()
      for (const e of erros) {
        errosPor.set(e.responsavelId, (errosPor.get(e.responsavelId) ?? 0) + Number(e.n))
        const r = errosEtapaPor.get(e.responsavelId) ?? { separacao: 0, conferencia: 0, embalagem: 0 }
        r[ETAPA_ANTERIOR[e.etapa]] += Number(e.n)
        errosEtapaPor.set(e.responsavelId, r)
      }
      const dentro = (s: string | null) => !!s && s >= deUtc && s <= ateUtc

      const linhas = pessoas.map((c) => {
        let qtd = 0
        let pecas = 0
        let itens = 0
        let volumes = 0
        let cabecotes = 0
        let paletes = 0
        let minutos = 0
        // Pedidos por etapa (Joitec, João 2026-11-16: "separar Pedidos em
        // Separados / Conferidos / Embalados") — a soma das 3 = `pedidos`.
        const porEtapa: Record<EtapaPessoa, number> = { separacao: 0, conferencia: 0, embalagem: 0 }
        const pecasEtapa: Record<EtapaPessoa, number> = { separacao: 0, conferencia: 0, embalagem: 0 }
        for (const p of pedidos) {
          for (const etapa of ETAPAS_COM_PESSOA) {
            const f = campos[etapa]
            if (p[f.pessoa] !== c.id || !dentro(p[f.fim])) continue
            qtd++
            porEtapa[etapa]++
            pecasEtapa[etapa] += p.pecas
            pecas += p.pecas
            itens += p.itens
            minutos += (ms(p[f.fim]) - ms(p[f.inicio])) / 60_000
            if (etapa === 'embalagem') {
              volumes += p.volumes ?? 0
              cabecotes += p.cabecotes ?? 0
              paletes += p.paletes ?? 0
            }
          }
        }
        const nErros = errosPor.get(c.id) ?? 0
        const errosEtapa = errosEtapaPor.get(c.id) ?? { separacao: 0, conferencia: 0, embalagem: 0 }
        const taxa = qtd ? nErros / qtd : 0
        return {
          id: c.id,
          nome: c.nome,
          cargo: c.cargo,
          ativo: c.ativo,
          pedidos: qtd,
          separados: porEtapa.separacao,
          conferidos: porEtapa.conferencia,
          embalados: porEtapa.embalagem,
          pecasSeparadas: pecasEtapa.separacao,
          pecasConferidas: pecasEtapa.conferencia,
          pecasEmbaladas: pecasEtapa.embalagem,
          errosSeparacao: errosEtapa.separacao,
          errosConferencia: errosEtapa.conferencia,
          errosEmbalagem: errosEtapa.embalagem,
          itens,
          pecas,
          erros: nErros,
          volumes,
          cabecotes,
          paletes,
          minutosPorPedido: qtd ? Math.round(minutos / qtd) : null,
          taxaErro: taxa,
          limiteErro: c.limiteErro,
          limiteErrosQtd: c.limiteErrosQtd,
          // Limite em quantidade (por pessoa, no período) vale no lugar da %.
          status: qtd === 0 ? 'sem_producao' : (c.limiteErrosQtd != null ? nErros <= c.limiteErrosQtd : taxa <= c.limiteErro) ? 'elegivel' : 'nao_elegivel',
        }
      })

      // Balcão fica fora do "% no prazo" e do tempo médio (cliente retira quando quer).
      const coletados = pedidos.filter((p) => dentro(p.coletadoEm) && !ehRetiraBalcao(p))
      const noPrazo = coletados.filter((p) => ms(p.coletadoEm) <= prazoLimite(p)).length
      const horas = coletados.map((p) => (ms(p.coletadoEm) - ms(p.inicioPrazo)) / 3600_000)
      return {
        linhas: linhas.filter((l) => l.ativo || l.pedidos > 0),
        coletados: coletados.length,
        noPrazo,
        horasMediasAteColeta: horas.length ? Math.round((horas.reduce((s, h) => s + h, 0) / horas.length) * 10) / 10 : null,
        erros: [...errosPor.values()].reduce((s, n) => s + n, 0),
      }
    }),
})
