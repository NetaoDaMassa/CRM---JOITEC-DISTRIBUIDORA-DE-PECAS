import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '../db/client.js'
import { adiantamentosPix, clientes, empresas, notifications, vendas } from '../db/schema.js'
import { registrarAuditoria } from './auditoria.js'
import { getConfigTexto, setConfig } from './configuracoes.js'
import { agoraSqlite as agoraSqliteLocal, hojeBrString } from './dataBr.js'
import { filtroPiloto } from './pilotoFinanceiro.js'

// Adiantamento PIX (financeiro, 2026-11-13): toda venda à vista (PIX) ou
// entrada + boleto da Joitec, Odin Tubos e Odin Automação precisa do
// comprovante do PIX anexado pelo vendedor. Sem ele: card do Kanban mostra
// "AGUARDANDO COMPROVANTE DO PIX", a expedição não agenda nem fecha a coleta.
// O financeiro confere na tela Adiantamento PIX (À conferir → Conferido).

export const EMPRESAS_PIX = ['joitec', 'odin-tubos', 'joitec-automacao', 'compretec-loja-fisica', 'odin-compressores']
// Empresa que entrou depois na regra: só vendas a partir do dia em que entrou
// (as antigas não travam nem avisam de repente). Odin Compressores — João,
// 2026-12-16: "libera pra todas à vista da odin compressores" (venda da Bruna
// do dia 16 não aparecia).
export const PIX_EMPRESA_DESDE: Record<string, string> = { 'odin-compressores': '2026-12-16' }
// Compretec Loja Física (João, 2026-12-01): o comprovante é anexado na hora
// de registrar a venda (Ganho + forma de pagamento Pix) — sem ele não salva.
export const EMPRESAS_PIX_NO_FECHAMENTO = ['compretec-loja-fisica']
// "🏪 Cliente esperando no balcão" (prioridade + alarme do financeiro) é só da
// Compretec Loja Física (João, 2026-12-17: Joitec, Odin Tubos etc. não usam).
export const EMPRESA_CLIENTE_BALCAO = 'compretec-loja-fisica'
export async function vendaDaLojaFisica(vendaId: number): Promise<boolean> {
  const [r] = await db
    .select({ slug: empresas.slug })
    .from(vendas)
    .innerJoin(clientes, eq(clientes.id, vendas.clienteId))
    .innerJoin(empresas, eq(empresas.id, clientes.empresaId))
    .where(eq(vendas.id, vendaId))
  return r?.slug === EMPRESA_CLIENTE_BALCAO
}

export type TipoPix = 'avista' | 'entrada_boleto'
export type RegraPix = { avista: string[]; entrada: string[] }

// Palavras que, aparecendo na condição de pagamento da venda, fazem ela
// cair no PIX. O financeiro muda em Adiantamento PIX → Configuração.
const REGRA_PADRAO: RegraPix = { avista: ['vista', 'pix', 'antecipado'], entrada: ['entrada', 'sinal'] }
const CHAVE_REGRA = 'pix_condicoes'
// Só vendas a partir dessa data (YYYY-MM-DD) — as antigas não travam nada.
const CHAVE_DESDE = 'pix_desde'

export function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

export async function lerRegraPix(): Promise<RegraPix> {
  const v = await getConfigTexto(CHAVE_REGRA)
  if (!v) return REGRA_PADRAO
  try {
    const r = JSON.parse(v) as Partial<RegraPix>
    return { avista: Array.isArray(r.avista) ? r.avista : REGRA_PADRAO.avista, entrada: Array.isArray(r.entrada) ? r.entrada : REGRA_PADRAO.entrada }
  } catch {
    return REGRA_PADRAO
  }
}

export async function salvarRegraPix(r: RegraPix): Promise<void> {
  const limpar = (l: string[]) => [...new Set(l.map((x) => normalizar(x)).filter(Boolean))]
  await setConfig(CHAVE_REGRA, JSON.stringify({ avista: limpar(r.avista), entrada: limpar(r.entrada) }))
}

// Primeira vez que roda grava o dia de hoje — a regra vale dali pra frente.
export async function lerPixDesde(): Promise<string> {
  const v = await getConfigTexto(CHAVE_DESDE)
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const hoje = hojeBrString()
  await setConfig(CHAVE_DESDE, hoje)
  return hoje
}

export async function salvarPixDesde(data: string): Promise<void> {
  await setConfig(CHAVE_DESDE, data)
}

// Liberado pra todos (João, 2026-12-01: "sim liberar para todos"). Quem não
// estava no piloto (e a Compretec Loja Física) só entra com venda a partir do
// dia em que isso subiu — as vendas antigas não travam nada de repente.
const CHAVE_TODOS_DESDE = 'pix_todos_desde'
export async function lerPixTodosDesde(): Promise<string> {
  const v = await getConfigTexto(CHAVE_TODOS_DESDE)
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const hoje = hojeBrString()
  await setConfig(CHAVE_TODOS_DESDE, hoje)
  return hoje
}

// Regra de data de cada venda: piloto = desde a data configurada; os outros
// e a Compretec Loja Física = desde o dia em que liberou pra todos.
export async function regraDataPix(): Promise<(v: { vendedorId: number; dataFechamento: string; empresaSlug?: string | null }) => boolean> {
  const [desde, todosDesde, piloto] = await Promise.all([lerPixDesde(), lerPixTodosDesde(), filtroPiloto()])
  const depois = todosDesde > desde ? todosDesde : desde
  return (v) => {
    const dia = v.dataFechamento.slice(0, 10)
    const inicioEmpresa = PIX_EMPRESA_DESDE[v.empresaSlug ?? '']
    if (inicioEmpresa) return dia >= inicioEmpresa && dia >= depois
    if (EMPRESAS_PIX_NO_FECHAMENTO.includes(v.empresaSlug ?? '')) return dia >= depois
    return dia >= (piloto(v.vendedorId) ? desde : depois)
  }
}

export function tipoPix(condicao: string | null | undefined, regra: RegraPix): TipoPix | null {
  if (!condicao) return null
  const c = normalizar(condicao)
  // Pix na maquininha (Compretec Loja Física, João 2026-12-02): sai no cupom
  // fiscal, não tem comprovante de PIX pro CNPJ — fica fora da regra.
  if (c.includes('maquininha')) return null
  // "Entrada + boleto" primeiro — "entrada à vista + 28 dias" é entrada.
  if (regra.entrada.some((p) => p && c.includes(normalizar(p)))) return 'entrada_boleto'
  if (regra.avista.some((p) => p && c.includes(normalizar(p)))) return 'avista'
  return null
}

export type StatusPix = 'aguardando' | 'anexado' | 'conferido'

// Vários comprovantes por venda (João, 2026-11-17: "poder anexar mais de uma
// imagem"). Sem migração: com 1 arquivo `comprovante_path` continua sendo o
// caminho puro (como sempre foi); com 2+ vira um JSON [{path, nome}] e
// `comprovante_nome` = "N arquivos". Ler/gravar SEMPRE por estas funções.
export type ArquivoPix = { path: string; nome: string | null }
export const MAX_COMPROVANTES_PIX = 15
export function lerComprovantes(path: string | null | undefined, nome: string | null | undefined): ArquivoPix[] {
  if (!path) return []
  if (path.startsWith('[')) {
    try {
      const a = JSON.parse(path)
      if (Array.isArray(a)) return a.filter((x) => x && typeof x.path === 'string' && x.path).map((x) => ({ path: x.path as string, nome: typeof x.nome === 'string' ? x.nome : null }))
    } catch {
      /* caminho antigo que por acaso começa com "[" — trata como arquivo único */
    }
  }
  return [{ path, nome: nome ?? null }]
}
export function gravarComprovantes(lista: ArquivoPix[]): { comprovantePath: string | null; comprovanteNome: string | null } {
  if (!lista.length) return { comprovantePath: null, comprovanteNome: null }
  if (lista.length === 1) return { comprovantePath: lista[0].path, comprovanteNome: lista[0].nome }
  return { comprovantePath: JSON.stringify(lista), comprovanteNome: `${lista.length} arquivos` }
}
export type PixDaVenda = {
  tipo: TipoPix
  status: StatusPix
  comprovantePath: string | null
  comprovanteNome: string | null
  comprovantes: ArquivoPix[]
  anexadoEm: string | null
  conferidoEm: string | null
  // Sem comprovante: vendedor marcou "é garantia" ou a observação do pedido
  // no SAP diz garantia/brinde. `motivo` diz qual dos dois.
  garantia: boolean
  motivo: MotivoSemComprovante | null
  // Cliente esperando no balcão — prioridade na conferência (2026-12-03).
  clienteBalcao: boolean
}

// Garantia ou brinde não têm PIX (João, 2026-12-14: pedido vem "à vista" no
// SAP, mas a observação diz que é garantia/brinde — estava caindo pro
// financeiro conferir). Os dois liberam igual: sem comprovante, conferido.
export type MotivoSemComprovante = 'garantia' | 'brinde'
export function ehSemComprovante(m: string | null | undefined): m is MotivoSemComprovante {
  return m === 'garantia' || m === 'brinde'
}

// Lê a observação (Comments) do pedido do SAP. "Prazo de garantia", "12 meses
// de garantia" etc. é texto de venda normal — não conta.
export function motivoPelaObservacao(obs: string | null | undefined): MotivoSemComprovante | null {
  const c = normalizar(obs ?? '').replace(/\s+/g, ' ')
  if (!c) return null
  if (/\b(brinde|brindes|bonificacao|bonificado|bonificada)\b/.test(c)) return 'brinde'
  const semPrazo = c
    .replace(/(prazo|termo|certificado|tempo|periodo) d[eao]s? garantia/g, ' ')
    .replace(/garantia d[eao]s? \d+/g, ' ')
    .replace(/\d+ ?(dias?|mes|meses|anos?) d[eao]s? garantia/g, ' ')
  if (/\bgarantia\b/.test(semPrazo)) return 'garantia'
  return null
}

const trechoObs = (obs: string) => {
  const t = obs.replace(/\s+/g, ' ').trim()
  return t.length > 160 ? `${t.slice(0, 157)}…` : t
}

// Venda do SAP cuja observação diz garantia/brinde: libera o PIX sozinha
// (igual ao botão "é garantia" do vendedor). Só se ninguém mexeu ainda no PIX
// dessa venda — se o vendedor desfez ("não era garantia"), a linha existe e
// não marca de novo. Devolve true quando liberou. Nunca derruba quem chamou.
export async function liberarPixPelaObservacao(vendaId: number, comments: string | null | undefined, numeroPedido: number | string): Promise<boolean> {
  try {
    const motivo = motivoPelaObservacao(comments)
    if (!motivo || !comments) return false
    const ja = await db.query.adiantamentosPix.findFirst({ where: eq(adiantamentosPix.vendaId, vendaId), columns: { id: true } })
    if (ja) return false
    const v = await db.query.vendas.findFirst({ where: eq(vendas.id, vendaId) })
    if (!v) return false
    const pix = (await pixDasVendas([v])).get(v.id)
    if (!pix || pix.status !== 'aguardando') return false
    const agora = agoraSqliteLocal()
    const observacao = `Automático: a observação do pedido ${numeroPedido} no SAP diz ${motivo} — "${trechoObs(comments)}"`
    const res = await db
      .insert(adiantamentosPix)
      .values({ vendaId, semComprovanteMotivo: motivo, anexadoEm: agora, conferidoEm: agora, observacao })
      .onConflictDoNothing()
      .returning({ id: adiantamentosPix.id })
    if (!res.length) return false
    await registrarAuditoria({ tabela: 'adiantamentos_pix', registroId: res[0].id, acao: 'editar', campo: 'sem_comprovante_motivo', valorNovo: `${motivo} pela observação do pedido ${numeroPedido} — sem comprovante, conferido automático (venda ${vendaId})`, alteradoPor: null })
    return true
  } catch (e) {
    console.error('[pix] liberar pela observação falhou', e)
    return false
  }
}

type VendaBase = { id: number; condicaoPagamento: string | null; dataFechamento: string; clienteId: number; vendedorId: number }

// Situação do PIX de cada venda (só as que entram na regra). Map vendaId → pix.
export async function pixDasVendas(lista: VendaBase[]): Promise<Map<number, PixDaVenda>> {
  const out = new Map<number, PixDaVenda>()
  if (!lista.length) return out
  const [regra, desde] = await Promise.all([lerRegraPix(), lerPixDesde()])
  const candidatas = lista.filter((v) => v.dataFechamento.slice(0, 10) >= desde && tipoPix(v.condicaoPagamento, regra))
  if (!candidatas.length) return out
  // Só as 3 empresas (pela empresa do cliente da venda).
  const clienteIds = [...new Set(candidatas.map((v) => v.clienteId))]
  const doCliente = new Map(
    (
      await db
        .select({ id: clientes.id, slug: empresas.slug })
        .from(clientes)
        .innerJoin(empresas, eq(empresas.id, clientes.empresaId))
        .where(inArray(clientes.id, clienteIds))
    ).map((c) => [c.id, c.slug])
  )
  const dataOk = await regraDataPix()
  const validas = candidatas.filter((v) => EMPRESAS_PIX.includes(doCliente.get(v.clienteId) ?? '') && dataOk({ ...v, empresaSlug: doCliente.get(v.clienteId) }))
  if (!validas.length) return out
  const linhas = new Map(
    (await db.select().from(adiantamentosPix).where(inArray(adiantamentosPix.vendaId, validas.map((v) => v.id)))).map((l) => [l.vendaId, l])
  )
  for (const v of validas) {
    const l = linhas.get(v.id)
    const comprovantes = lerComprovantes(l?.comprovantePath, l?.comprovanteNome)
    out.set(v.id, {
      tipo: tipoPix(v.condicaoPagamento, regra)!,
      status: l?.conferidoEm ? 'conferido' : comprovantes.length || l?.semComprovanteMotivo ? 'anexado' : 'aguardando',
      comprovantePath: comprovantes[0]?.path ?? null,
      comprovanteNome: comprovantes[0]?.nome ?? null,
      comprovantes,
      anexadoEm: l?.anexadoEm ?? null,
      conferidoEm: l?.conferidoEm ?? null,
      garantia: ehSemComprovante(l?.semComprovanteMotivo),
      motivo: ehSemComprovante(l?.semComprovanteMotivo) ? (l!.semComprovanteMotivo as MotivoSemComprovante) : null,
      clienteBalcao: !!l?.clienteBalcao,
    })
  }
  return out
}

// Pedidos do SAP (DocEntry) cujo PIX ainda NÃO foi conferido pelo financeiro
// — a expedição trava esses (agendar coleta / marcar coletado). João,
// 2026-11-16: a trava só sai quando o financeiro confere (não ao anexar).
export async function pedidosAguardandoPix(entries: number[]): Promise<Map<number, { vendaId: number; tipo: TipoPix; status: 'aguardando' | 'anexado' }>> {
  const out = new Map<number, { vendaId: number; tipo: TipoPix; status: 'aguardando' | 'anexado' }>()
  const unicos = [...new Set(entries.filter((e) => Number.isFinite(e)))]
  if (!unicos.length) return out
  const vs = await db
    .select({ id: vendas.id, condicaoPagamento: vendas.condicaoPagamento, dataFechamento: vendas.dataFechamento, clienteId: vendas.clienteId, vendedorId: vendas.vendedorId, entry: vendas.pedidoSapEntry })
    .from(vendas)
    .where(and(inArray(vendas.pedidoSapEntry, unicos), isNull(vendas.deletedAt)))
  const pix = await pixDasVendas(vs)
  for (const v of vs) {
    const p = pix.get(v.id)
    if (p && p.status !== 'conferido' && v.entry != null) out.set(v.entry, { vendaId: v.id, tipo: p.tipo, status: p.status })
  }
  return out
}

export function entriesDoCard(orderEntriesSap: string | null | undefined): number[] {
  return (orderEntriesSap ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
}

export const MSG_TRAVA_PIX = 'PIX AINDA NÃO CONFERIDO — o vendedor anexa o comprovante no card do cliente e o financeiro confere em Adiantamento PIX. Só depois sai a NF / termina a expedição.'

// Aviso pro vendedor logo que a venda à vista/entrada entra (manual ou SAP).
// Nunca derruba quem chamou.
export async function avisarVendedorPix(vendaId: number): Promise<void> {
  try {
    const v = await db.query.vendas.findFirst({ where: eq(vendas.id, vendaId) })
    if (!v) return
    const pix = (await pixDasVendas([v])).get(v.id)
    if (!pix || pix.status !== 'aguardando') return
    const cli = await db.query.clientes.findFirst({ where: eq(clientes.id, v.clienteId), columns: { razaoSocial: true } })
    await db.insert(notifications).values({
      vendedorId: v.vendedorId,
      clienteId: v.clienteId,
      type: 'pix_comprovante',
      title: `Anexe o comprovante do PIX — ${cli?.razaoSocial ?? 'Cliente'}`,
      message: `${v.numeroPedido ? `Pedido ${v.numeroPedido} · ` : ''}venda ${pix.tipo === 'entrada_boleto' ? 'com entrada + boleto' : 'à vista'}. Sem o comprovante este pedido NÃO SERÁ FATURADO: fica travado até você anexar no card do cliente.`,
    })
  } catch (e) {
    console.error('[pix] aviso ao vendedor falhou', e)
  }
}

// Compretec Loja Física: venda com forma de pagamento Pix só salva com o
// comprovante (vai direto pra Rubia conferir em Adiantamento PIX).
export async function exigirComprovanteNoFechamento(empresaSlug: string | null | undefined, condicao: string | null | undefined, arquivos: ArquivoPix[] | undefined): Promise<void> {
  if (!EMPRESAS_PIX_NO_FECHAMENTO.includes(empresaSlug ?? '')) return
  if (!tipoPix(condicao, await lerRegraPix())) return
  if (!arquivos?.length) throw new Error('Venda no PIX: anexe o comprovante do PIX para registrar a venda.')
}

export async function gravarComprovanteDoFechamento(vendaId: number, arquivos: ArquivoPix[] | undefined, userId: number, clienteBalcao?: boolean): Promise<void> {
  if (!arquivos?.length) return
  const dados = { ...gravarComprovantes(arquivos.slice(0, MAX_COMPROVANTES_PIX)), anexadoEm: agoraSqliteLocal(), anexadoPor: userId, clienteBalcao: !!clienteBalcao && (await vendaDaLojaFisica(vendaId)) }
  await db.insert(adiantamentosPix).values({ vendaId, ...dados }).onConflictDoUpdate({ target: adiantamentosPix.vendaId, set: dados })
}

// Não fatura sem o PIX conferido pela Rubia (João, 2026-12-01).
export async function pixImpedeFaturar(vendaId: number): Promise<string | null> {
  const v = await db.query.vendas.findFirst({ where: eq(vendas.id, vendaId) })
  if (!v) return null
  const pix = (await pixDasVendas([v])).get(v.id)
  if (!pix || pix.status === 'conferido') return null
  return pix.status === 'aguardando'
    ? 'FALTA O COMPROVANTE DO PIX — sem ele a venda não é faturada. Anexe no card do cliente.'
    : 'COMPROVANTE DO PIX AGUARDANDO A CONFERÊNCIA DO FINANCEIRO — só fatura depois que a Rubia conferir em Adiantamento PIX.'
}

// Entrada do pedido no SAP (João, 2026-12-08: pedido 10388 "à vista + 28",
// total R$ 1.282,79 mas o PIX é só a entrada de R$ 384,84). O SAP guarda a
// entrada como Nota de adiantamento (DownPayments) "baseada no pedido" —
// linha com BaseType 17 + BaseEntry = DocEntry do pedido. Cache curto.
const cacheEntrada = new Map<number, { em: number; v: { valor: number; numeros: number[] } | null }>()
export async function entradaDoPedidoSap(orderEntry: number): Promise<{ valor: number; numeros: number[] } | null> {
  const c = cacheEntrada.get(orderEntry)
  if (c && Date.now() - c.em < (c.v ? 10 : 2) * 60_000) return c.v
  const { comSessaoSap, sapConfigurado } = await import('./sapServiceLayer.js')
  if (!sapConfigurado()) return null
  const v = await comSessaoSap(async (sap) => {
    const ped = await sap.get<{ CardCode: string }>(`/Orders(${orderEntry})?$select=CardCode`)
    const cod = ped.CardCode.replace(/'/g, "''")
    const r = await sap.get<{ value: { DocNum: number; DocTotal: number; Cancelled: string; DocumentLines: { BaseType: number; BaseEntry: number | null }[] }[] }>(
      `/DownPayments?$filter=CardCode eq '${cod}'&$select=DocNum,DocTotal,Cancelled,DocumentLines&$orderby=DocEntry desc&$top=15`
    )
    const doPedido = (r.value ?? []).filter((d) => d.Cancelled !== 'tYES' && d.DocumentLines.some((l) => l.BaseType === 17 && l.BaseEntry === orderEntry))
    if (!doPedido.length) return null
    return { valor: Math.round(doPedido.reduce((s, d) => s + d.DocTotal, 0) * 100) / 100, numeros: doPedido.map((d) => d.DocNum) }
  })
  cacheEntrada.set(orderEntry, { em: Date.now(), v })
  return v
}
