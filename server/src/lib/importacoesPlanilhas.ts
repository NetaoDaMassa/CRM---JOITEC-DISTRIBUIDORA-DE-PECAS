import * as XLSX from 'xlsx'
import { lerCodigo, type ImpStatus } from './importacoesRegras.js'

// Importações 2.0 — leitura dos Excels (João, 2026-12-07: "as invoices com
// os itens vêm em Excel"). Invoice de fornecedor costuma ter cabeçalho da
// empresa em cima e a tabela de itens no meio, então procura a linha de
// títulos sozinha (a que mais bate com os nomes conhecidos) em vez de
// assumir a primeira linha.

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

function numero(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v !== 'string') return null
  let t = v.replace(/[^\d,.\-]/g, '')
  if (!t) return null
  // "1.234,56" (BR) × "1,234.56" (US)
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  else if (t.includes(',')) t = /,\d{3}$/.test(t) && !/,\d{1,2}$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.')
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function dataIso(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = XLSX.SSF.parse_date_code(v)
    return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null
  }
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
    if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  }
  return null
}

function linhas(buffer: Buffer): { aba: string; rows: unknown[][] }[] {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true })
  return wb.SheetNames.map((aba) => ({ aba, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[aba], { header: 1, raw: true, defval: null, blankrows: false }) }))
}

// ── Itens de invoice / PI / packing list ────────────────────────────────────
// Testado nas invoices reais da Mercury/IZE (07/12/2026): abas "CI" e "PL"
// (packing list, sem preço — ignorada), "ATTACHMENT 1" (detalhe de uma linha
// da CI — ignorada), linha "sea freight and insurance premium" (CIF) e
// cabeçalho com Sold to / Invoice number / Payment term / portos / Incoterm.
type CampoItem = 'codigo' | 'codigoSap' | 'descricao' | 'ncm' | 'quantidade' | 'precoUnitUsd' | 'total' | 'custoEstimadoUnit'
const NOMES_ITEM: Record<CampoItem, string[]> = {
  codigoSap: ['codigo sap', 'cod sap', 'sap', 'item sap', 'itemcode'],
  codigo: ['codigo', 'cod', 'code', 'item no', 'item code', 'item', 'model', 'model no', 'part no', 'part number', 'ref', 'referencia', 'sku', 'art no'],
  descricao: ['descricao', 'description', 'descricao do produto', 'product', 'product name', 'name', 'goods', 'description of goods', 'commodity', 'produto', 'nome'],
  ncm: ['ncm', 'hs code', 'hs', 'h s code', 'hscode', 'tariff', 'classificacao fiscal'],
  quantidade: ['qtd', 'qty', 'quantity', 'quantidade', 'pcs', 'qtde', 'quant', 'q ty', 'units'],
  precoUnitUsd: ['preco unit', 'preco unitario', 'unit price', 'price', 'unit price usd', 'usd unit', 'u price', 'fob unit price', 'valor unit', 'valor unitario', 'preco unit usd', 'preco', 'unitario', 'preco novo', 'new price'],
  total: ['total', 'amount', 'total usd', 'total amount', 'valor total', 'amount usd', 'fob amount', 'total price'],
  custoEstimadoUnit: ['custo estimado', 'custo estimado unit', 'estimated cost'],
}

function casarCabecalho(cel: unknown, campo: CampoItem): number {
  const t = norm(cel)
  if (!t) return 0
  let melhor = 0
  for (const nome of NOMES_ITEM[campo]) {
    if (t === nome) melhor = Math.max(melhor, 3)
    else if (t.startsWith(nome) || t.endsWith(nome)) melhor = Math.max(melhor, 2)
    else if (nome.length >= 4 && t.includes(nome)) melhor = Math.max(melhor, 1)
  }
  return melhor
}

export type ItemLido = { codigo: string | null; codigoSap: string | null; descricao: string; ncm: string | null; quantidade: number; precoUnitUsd: number; custoEstimadoUnit: number | null; eFrete: boolean }

export type CabecalhoInvoice = {
  numero: string | null
  data: string | null
  comprador: string | null
  empresaSlug: string | null
  exportador: string | null
  fabricante: string | null
  pagamento: string | null
  incoterm: 'EXW' | 'FOB' | 'CFR' | 'CIF' | 'DDP' | null
  localIncoterm: string | null
  portoOrigem: string | null
  portoDestino: string | null
  modal: 'maritimo' | 'aereo' | null
}

export type InvoiceLida = {
  aba: string
  linhaCabecalho: number
  colunas: Record<string, string>
  itens: ItemLido[]
  avisos: string[]
  cabecalho: CabecalhoInvoice
  totalProdutosUsd: number
  freteSeguroUsd: number
  totalInvoiceUsd: number | null
  // true quando veio de PDF lido por IA (a tela pede pra conferir)
  lidoPorIa?: boolean
}

const MESES: Record<string, number> = { jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12 }
function dataInvoice(v: unknown): string | null {
  const d = dataIso(v)
  if (d) return d
  const t = String(v ?? '').toLowerCase()
  // "Sep. 28th, 2026" / "SEP 8th, 2026" / "28 Sep 2026"
  let m = t.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/)
  if (m && MESES[m[1]]) return `${m[3]}-${String(MESES[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`
  m = t.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/)
  if (m && MESES[m[2]]) return `${m[3]}-${String(MESES[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

// Empresa compradora (Sold to) → empresa do CRM
export function empresaPorNome(texto: string | null): string | null {
  const t = norm(texto)
  if (!t) return null
  if (/odin compressores|08 149 518/.test(t)) return 'odin-compressores'
  if (/odin tubos|odin tc\b|tubos e conexoes/.test(t)) return 'odin-tubos'
  if (/automacao/.test(t)) return 'joitec-automacao'
  if (/joitec|21 940 961/.test(t)) return 'joitec'
  if (/comprefer/.test(t)) return 'comprefer'
  return null
}

const RX_FRETE = /\b(freight|frete|insurance|seguro|shipping cost|ocean fee|sea fee)\b/

function lerCabecalho(rows: unknown[][], ate: number, colunasCab: unknown[]): CabecalhoInvoice {
  const cab: CabecalhoInvoice = { numero: null, data: null, comprador: null, empresaSlug: null, exportador: null, fabricante: null, pagamento: null, incoterm: null, localIncoterm: null, portoOrigem: null, portoDestino: null, modal: null }
  const cel = (r: number, c: number) => String(rows[r]?.[c] ?? '').trim()
  const valorDoRotulo = (r: number, c: number, txt: string, rx: RegExp) => {
    const resto = txt.replace(rx, '').replace(/^[\s:：]+/, '').trim()
    if (resto) return resto
    // Valor à direita (pulando célula vazia) — mas se à direita vem outro
    // rótulo ("Date:"), o valor está embaixo.
    const rotulo = (t: string) => /[:：]\s*$/.test(t)
    for (let k = 1; k <= 3; k++) {
      const t = cel(r, c + k)
      if (!t) continue
      if (rotulo(t)) break
      return t
    }
    return cel(r + 1, c) || null
  }
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] ?? []
    for (let c = 0; c < row.length; c++) {
      const txt = String(row[c] ?? '').trim()
      if (!txt) continue
      const n = norm(txt)
      if (r < ate) {
        if (!cab.exportador && r < 3 && n.length > 5 && !/invoice|packing/.test(n)) cab.exportador = txt.split('\n')[0].trim()
        if (/^invoice (number|no)\b/.test(n) && !cab.numero) cab.numero = valorDoRotulo(r, c, txt, /^invoice\s*(number|no\.?)/i)?.split('\n')[0].trim() ?? null
        if (/^date\b/.test(n) && !cab.data) cab.data = dataInvoice(valorDoRotulo(r, c, txt, /^date/i))
        if (/^sold to\b/.test(n) && !cab.comprador) {
          const v = valorDoRotulo(r, c, txt, /^sold\s*to/i)
          cab.comprador = v ? v.split('\n')[0].trim() : null
          cab.empresaSlug = empresaPorNome(v)
        }
        if (/loading port/.test(n)) cab.portoOrigem = valorDoRotulo(r, c, txt, /^.*loading port/i)
        if (/discharging port|destination port|port of discharge/.test(n)) cab.portoDestino = valorDoRotulo(r, c, txt, /^.*(discharging port|destination port|port of discharge)/i)
        if (/shipped per|shipment by|ship via/.test(n)) {
          const v = norm(valorDoRotulo(r, c, txt, /^.*(shipped per|shipment by|ship via)/i))
          cab.modal = /air/.test(v) ? 'aereo' : /sea|ocean|vessel/.test(v) ? 'maritimo' : cab.modal
        }
        if (!cab.pagamento && /t t|down payment|before shipping|b l date|l c\b|advance|deposit/.test(n) && !/payment term$/.test(n)) cab.pagamento = txt.replace(/\s+/g, ' ').trim()
      }
      const inc = txt.match(/incoterms?\s*[:：]?\s*(EXW|FOB|CFR|CIF|DDP)\s*([A-Za-z ,]*)/i)
      if (inc && !cab.incoterm) {
        cab.incoterm = inc[1].toUpperCase() as CabecalhoInvoice['incoterm']
        cab.localIncoterm = inc[2].split('\n')[0].trim() || null
      }
      const fab = txt.match(/manufacturer\s*[:：]\s*([^\n]+)/i)
      if (fab && !cab.fabricante) cab.fabricante = fab[1].trim()
    }
  }
  // "Amount（CIF NAVEGANTES)" no título da coluna também diz o Incoterm
  if (!cab.incoterm)
    for (const t of colunasCab) {
      const m = String(t ?? '').match(/\b(EXW|FOB|CFR|CIF|DDP)\b\s*([A-Za-z ]*)/i)
      if (m) {
        cab.incoterm = m[1].toUpperCase() as CabecalhoInvoice['incoterm']
        cab.localIncoterm = m[2].trim() || null
        break
      }
    }
  if (cab.numero) cab.numero = cab.numero.replace(/\s+/g, '')
  return cab
}

export function lerItensInvoice(buffer: Buffer): InvoiceLida {
  const avisos: string[] = []
  let melhor: { aba: string; idx: number; mapa: Partial<Record<CampoItem, number>>; nota: number; rows: unknown[][] } | null = null
  for (const { aba, rows } of linhas(buffer)) {
    // Packing list e anexos têm tabela parecida, mas não são a invoice.
    const topo = norm(rows.slice(0, 12).flat().join(' '))
    let bonusAba = 0
    if (/commercial invoice|proforma|\binvoice\b/.test(topo) || /^(ci|pi)\b|invoice/.test(norm(aba))) bonusAba += 4
    if (/packing list/.test(topo) || /^pl\b|packing/.test(norm(aba))) bonusAba -= 4
    if (/attachment|anexo/.test(norm(aba))) bonusAba -= 3
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const r = rows[i] ?? []
      const mapa: Partial<Record<CampoItem, number>> = {}
      let nota = bonusAba
      const usados = new Set<number>()
      // Mais específicos primeiro (código SAP antes de código, total antes de preço)
      for (const campo of ['codigoSap', 'custoEstimadoUnit', 'ncm', 'quantidade', 'total', 'precoUnitUsd', 'descricao', 'codigo'] as CampoItem[]) {
        let col = -1
        let pts = 0
        r.forEach((cel, j) => {
          if (usados.has(j)) return
          const p = casarCabecalho(cel, campo)
          if (p > pts) {
            pts = p
            col = j
          }
        })
        if (col >= 0) {
          mapa[campo] = col
          usados.add(col)
          nota += pts
        }
      }
      if (mapa.descricao != null && mapa.quantidade != null && (mapa.precoUnitUsd != null || mapa.total != null) && (!melhor || nota > melhor.nota))
        melhor = { aba, idx: i, mapa, nota, rows }
    }
  }
  const cabVazio = lerCabecalho([], 0, [])
  if (!melhor)
    return { aba: '', linhaCabecalho: -1, colunas: {}, itens: [], avisos: ['Não achei a tabela de itens. A planilha precisa ter colunas de descrição, quantidade e preço (ou total).'], cabecalho: cabVazio, totalProdutosUsd: 0, freteSeguroUsd: 0, totalInvoiceUsd: null }

  const { mapa, rows, idx } = melhor
  const cab = rows[idx] ?? []
  const colunas: Record<string, string> = {}
  for (const [campo, col] of Object.entries(mapa)) colunas[campo] = String(cab[col as number] ?? '')
  const itens: ItemLido[] = []
  let vazias = 0
  let totalInvoiceUsd: number | null = null
  for (let i = idx + 1; i < rows.length; i++) {
    const r = rows[i] ?? []
    const desc = mapa.descricao != null ? String(r[mapa.descricao] ?? '').replace(/\s+/g, ' ').trim() : ''
    const qtdBruta = mapa.quantidade != null ? r[mapa.quantidade] : null
    const qtd = numero(qtdBruta)
    let preco = mapa.precoUnitUsd != null ? numero(r[mapa.precoUnitUsd]) : null
    const total = mapa.total != null ? numero(r[mapa.total]) : null
    const primeira = norm(r.find((x) => String(x ?? '').trim() !== ''))
    if (!desc && qtd == null) {
      if (/^(sub ?)?total\b|^grand total/.test(primeira)) {
        totalInvoiceUsd = total
        break
      }
      if (++vazias >= 3) break
      continue
    }
    vazias = 0
    // Linha de total da invoice ("TOTAL", "SAY US DOLLARS...") encerra a tabela
    if (/^(sub ?)?total\b|^say\b|^grand total/.test(norm(desc)) || /^(sub ?)?total\b|^grand total/.test(primeira)) {
      totalInvoiceUsd = total
      break
    }
    // Frete/seguro dentro da invoice (CIF): "sea freight and insurance premium | 1 BILL | 7079"
    if (desc && RX_FRETE.test(norm(desc))) {
      const valor = total ?? (preco != null ? preco * (qtd || 1) : null)
      if (valor) itens.push({ codigo: null, codigoSap: null, descricao: desc.slice(0, 500), ncm: null, quantidade: 1, precoUnitUsd: valor, custoEstimadoUnit: null, eFrete: true })
      continue
    }
    if (!desc && qtd != null) {
      avisos.push(`Linha ${i + 1}: tem quantidade (${qtd}) mas não tem descrição — não importei.`)
      continue
    }
    if (!desc || qtd == null || qtd <= 0) continue
    if ((preco == null || preco === 0) && total != null && qtd) preco = total / qtd
    if (preco != null && total != null && Math.abs(preco * qtd - total) > Math.max(1, total * 0.01))
      avisos.push(`Linha ${i + 1} (${desc.slice(0, 40)}): quantidade × preço (${(preco * qtd).toFixed(2)}) não bate com o total (${total.toFixed(2)}).`)
    if (!preco) avisos.push(`Linha ${i + 1} (${desc.slice(0, 40)}): sem preço (US$ 0).`)
    itens.push({
      codigo: mapa.codigo != null ? String(r[mapa.codigo] ?? '').trim() || null : null,
      codigoSap: mapa.codigoSap != null ? String(r[mapa.codigoSap] ?? '').trim() || null : null,
      descricao: desc.slice(0, 500),
      ncm: mapa.ncm != null ? String(r[mapa.ncm] ?? '').replace(/[^\d.]/g, '') || null : null,
      quantidade: qtd,
      precoUnitUsd: preco ?? 0,
      custoEstimadoUnit: mapa.custoEstimadoUnit != null ? numero(r[mapa.custoEstimadoUnit]) : null,
      eFrete: false,
    })
  }
  const produtos = itens.filter((i) => !i.eFrete)
  const totalProdutosUsd = produtos.reduce((s, i) => s + i.quantidade * i.precoUnitUsd, 0)
  const freteSeguroUsd = itens.filter((i) => i.eFrete).reduce((s, i) => s + i.precoUnitUsd, 0)
  if (!produtos.length) avisos.push('Achei os títulos das colunas, mas nenhuma linha de item com descrição e quantidade.')
  if (mapa.precoUnitUsd == null) avisos.push('Não achei a coluna de preço unitário: calculei pelo total ÷ quantidade.')
  if (totalInvoiceUsd != null && Math.abs(totalProdutosUsd + freteSeguroUsd - totalInvoiceUsd) > 1)
    avisos.push(`A soma lida (US$ ${(totalProdutosUsd + freteSeguroUsd).toFixed(2)}) não bate com o TOTAL da invoice (US$ ${totalInvoiceUsd.toFixed(2)}). Confira se alguma linha ficou de fora.`)
  return {
    aba: melhor.aba.trim(),
    linhaCabecalho: idx + 1,
    colunas,
    itens,
    avisos: avisos.slice(0, 30),
    cabecalho: lerCabecalho(rows, idx, cab),
    totalProdutosUsd,
    freteSeguroUsd,
    totalInvoiceUsd,
  }
}

// ── Planilha de processos que Compras/trading já usa (PROCESSOS ODIN - JOITEC) ──
// Blocos "EMPRESA X" → títulos → linhas → "RESPONSAVEL: NOME".
export type ProcessoLido = {
  codigo: string
  prefixo: string
  sequencia: number
  ano: number
  empresaTexto: string
  empresaSlug: string | null
  importador: string | null
  fornecedor: string | null
  numeroInvoice: string | null
  status: ImpStatus
  posicaoOriginal: string | null
  bl: string | null
  container: string | null
  modal: 'maritimo' | 'aereo'
  incoterm: 'CIF' | 'FOB' | 'CFR' | 'EXW' | null
  freeTimeDias: number | null
  etdPrevisto: string | null
  etdReal: string | null
  etaPrevisto: string | null
  responsavelTrading: string | null
}

function empresaPorTexto(t: string): string | null {
  const n = norm(t)
  if (n.includes('compressor')) return 'odin-compressores'
  if (n.includes('tubo')) return 'odin-tubos'
  if (n.includes('automa')) return 'joitec-automacao'
  if (n.includes('compretec')) return 'compretec-ecommerce'
  if (n.includes('comprefer')) return 'comprefer'
  if (n.includes('joitec')) return 'joitec'
  return null
}

function statusPorPosicao(t: string): ImpStatus {
  const n = norm(t)
  if (/recebid|estoque|finaliz|encerr/.test(n)) return 'recebido'
  if (/cancel/.test(n)) return 'cancelado'
  if (/desembara|fechamento|liberac|registro di|duimp/.test(n)) return 'desembaraco'
  if (/porto|chegou|atracad/.test(n)) return 'no_porto'
  if (/chegada|transito|navegando/.test(n)) return 'em_transito'
  if (/embarcad/.test(n)) return 'embarcado'
  if (/inspec/.test(n)) return 'inspecao'
  if (/previsao de embarque|producao|produzindo|embarque/.test(n)) return 'producao'
  if (/sinal/.test(n)) return 'sinal_pago'
  if (/\bpi\b|proforma/.test(n)) return 'proforma_pi'
  return 'enviado_fornecedor'
}

const NAO_TEM = (v: unknown) => /nao foi|nao temos|ainda|foi aereo|a confirmar|^-+$|^$/.test(norm(v))

export function lerPlanilhaProcessos(buffer: Buffer): { processos: ProcessoLido[]; avisos: string[] } {
  const avisos: string[] = []
  const processos: ProcessoLido[] = []
  for (const { aba, rows } of linhas(buffer)) {
    let empresaTexto = ''
    let titulos: string[] | null = null
    let bloco: ProcessoLido[] = []
    const fecharBloco = (resp: string | null) => {
      for (const p of bloco) p.responsavelTrading = resp
      processos.push(...bloco)
      bloco = []
    }
    for (const r of rows) {
      const cels = (r ?? []).map((c) => (c == null ? '' : c))
      const texto = cels.map((c) => String(c)).join(' ').trim()
      if (!texto) continue
      const empresaCel = cels.find((c) => /^empresa\b/i.test(String(c).trim()))
      if (empresaCel) {
        fecharBloco(null)
        empresaTexto = String(empresaCel).replace(/^empresa\s*/i, '').trim()
        titulos = null
        continue
      }
      const resp = cels.find((c) => /^respo/i.test(String(c).trim()))
      if (resp) {
        fecharBloco(String(resp).split(':').slice(1).join(':').trim() || null)
        continue
      }
      if (cels.some((c) => /refer/i.test(String(c))) && cels.some((c) => /export|import/i.test(String(c)))) {
        titulos = cels.map((c) => norm(c))
        continue
      }
      if (!titulos) continue
      const col = (...nomes: string[]) => {
        const i = titulos!.findIndex((t) => nomes.some((n) => t.startsWith(n)))
        return i >= 0 ? cels[i] : null
      }
      const codigo = String(col('referencia') ?? '').trim()
      const partes = lerCodigo(codigo)
      if (!partes) {
        if (codigo) avisos.push(`${aba}: "${codigo}" não parece um código de processo (ex.: ODIN 014.26) — linha ignorada.`)
        continue
      }
      const posicao = String(col('posicao') ?? '').trim() || null
      const status = posicao ? statusPorPosicao(posicao) : 'enviado_fornecedor'
      const containerTxt = String(col('container') ?? '').trim()
      const freeTxt = String(col('free time') ?? '').trim()
      const aereo = /aereo/.test(norm(containerTxt)) || /aereo/.test(norm(freeTxt))
      const incoterm = /^(cif|fob|cfr|exw)$/i.test(freeTxt) ? (freeTxt.toUpperCase() as 'CIF') : null
      const freeNum = !incoterm && /\d/.test(freeTxt) ? Number(freeTxt.match(/\d+/)![0]) : null
      const etd = col('etd')
      const eta = col('eta')
      const embarcou = ['embarcado', 'em_transito', 'no_porto', 'desembaraco', 'recebido'].includes(status)
      const blTxt = String(col('bl') ?? '').trim()
      bloco.push({
        codigo: codigo.toUpperCase().replace(/\s+/g, ' '),
        ...partes,
        empresaTexto,
        empresaSlug: empresaPorTexto(empresaTexto),
        importador: String(col('importador') ?? '').trim() || null,
        fornecedor: String(col('exportador') ?? '').trim() || null,
        numeroInvoice: String(col('numero da invoice', 'invoice') ?? '').trim() || null,
        status,
        posicaoOriginal: posicao,
        bl: blTxt && !NAO_TEM(blTxt) ? blTxt : null,
        container: containerTxt && !NAO_TEM(containerTxt) ? containerTxt : null,
        modal: aereo ? 'aereo' : 'maritimo',
        incoterm,
        freeTimeDias: freeNum,
        etdPrevisto: embarcou ? null : dataIso(etd),
        etdReal: embarcou ? dataIso(etd) : null,
        etaPrevisto: dataIso(eta),
        responsavelTrading: null,
      })
    }
    fecharBloco(null)
  }
  if (!processos.length) avisos.push('Não achei nenhum processo. A planilha precisa ter os blocos "EMPRESA ..." com a coluna REFERÊNCIA (ex.: ODIN 014.26).')
  return { processos, avisos }
}
