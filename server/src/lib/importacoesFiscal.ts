
// Importações 2.0 — DI/DUIMP e nota fiscal (DANFE) em PDF (João, 2026-12-08:
// "temos a nota fiscal que preenche muita informação de custos e a DI —
// anexar e preencher"). Os dois PDFs têm texto (não são escaneados), então a
// leitura é exata, sem IA: cada página vira linhas (itens com o mesmo y) e os
// valores saem pelos rótulos fixos do extrato da DUIMP e do DANFE.
//
// Como cada um vira campo de Custos (conferido com a DUIMP 26BR0002485888-0 e
// a NF 650 da IZE, JOI 014.26):
//  - DUIMP: câmbio, frete US$, seguro (convertido p/ US$), II, IPI, PIS,
//    COFINS, ICMS a recolher; Siscomex + AFRMM → Taxas portuárias. Também nº,
//    data e canal da DUIMP, BL, despachante, chegada e os itens (código, NCM,
//    quantidade, US$).
//  - NF (conta e ordem): ICMS destacado na nota, II/IPI/PIS/COFINS das
//    informações complementares e "Despesas de Nacionalização" da trading.
//    Essa despesa já inclui o Siscomex (o total da nota fecha assim), então
//    Outras = nacionalização − Siscomex − AFRMM, pra não contar duas vezes.

import type { AdicaoDuimp, CamposCusto, DocumentoFiscal, ItemDuimp } from './importacoesFiscalTipos.js'
export type { DocumentoFiscal } from './importacoesFiscalTipos.js'

export async function linhasPdf(buf: Buffer | Uint8Array): Promise<string[]> {
  // Node 20 não tem Promise.withResolvers (o pdfjs usa) — completa aqui.
  const P = Promise as unknown as { withResolvers?: () => unknown }
  if (!P.withResolvers)
    P.withResolvers = function <T>() {
      let resolve!: (v: T) => void
      let reject!: (e: unknown) => void
      const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)))
      return { promise, resolve, reject }
    }
  // import na hora: se o pdfjs falhar, só esta leitura cai (não o servidor)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const tarefa = getDocument({ data: new Uint8Array(buf), useSystemFonts: true, verbosity: 0 })
  const doc = await tarefa.promise
  const out: string[] = []
  try {
    for (let p = 1; p <= Math.min(doc.numPages, 60); p++) {
      const tc = await (await doc.getPage(p)).getTextContent()
      const linhas = new Map<number, { x: number; s: string }[]>()
      for (const it of tc.items as Array<{ str?: string; transform?: number[] }>) {
        if (!it.str?.trim() || !it.transform) continue
        const y = Math.round(it.transform[5])
        const k = [...linhas.keys()].find((r) => Math.abs(r - y) <= 2) ?? y
        if (!linhas.has(k)) linhas.set(k, [])
        linhas.get(k)!.push({ x: it.transform[4], s: it.str.trim() })
      }
      for (const y of [...linhas.keys()].sort((a, b) => b - a))
        out.push(
          linhas
            .get(y)!
            .sort((a, b) => a.x - b.x)
            .map((c) => c.s)
            .join('  ')
        )
    }
  } finally {
    await tarefa.destroy().catch(() => {})
  }
  return out
}

// "1.234,56" → 1234.56
export function numBr(s: string | null | undefined): number | null {
  if (!s) return null
  const t = s.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')
  if (!t || t === '-' || t === '.') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
const NUM = String.raw`-?\d{1,3}(?:\.\d{3})*,\d+|-?\d+,\d+`
const dataIso = (s: string | null | undefined) => {
  const m = s?.match(/(\d{2})\/(\d{2})\/(\d{4})/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined
}
const r2 = (n: number) => Math.round(n * 100) / 100
const brl = (n: number) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Código de processo do CRM no texto: "JOI 014.26", "ODIN 017.26", "TH980/26 & JOI 014.26"
function codigosProcesso(texto: string): string[] {
  const s = new Set<string>()
  for (const m of texto.matchAll(/\b([A-Z]{2,6})\s?(\d{3})\.(\d{2})\b/g)) s.add(`${m[1]} ${m[2]}.${m[3]}`)
  return [...s]
}

// Valor de "ROTULO ....... R$ 1.234,56" / "ROTULO: R$ 1.234,56" / "ROTULO R$ 1.234,56"
function valorRotulo(linhas: string[], rotulo: RegExp): number | null {
  for (const l of linhas) {
    const m = l.match(rotulo)
    if (!m) continue
    const resto = l.slice((m.index ?? 0) + m[0].length)
    const n = resto.match(new RegExp(`^[\\s.:]*(?:R\\$)?\\s*(${NUM})`))
    if (n) return numBr(n[1])
  }
  return null
}

// Valor na linha seguinte ao rótulo, na mesma "coluna" (extrato em 2 colunas)
function valorAbaixo(linhas: string[], i: number, rotulo: RegExp): string | null {
  const l = linhas[i]
  const m = l?.match(rotulo)
  if (!m) return null
  const cols = l.split(/\s{2,}/)
  const col = cols.findIndex((c) => rotulo.test(c))
  const abaixo = (linhas[i + 1] ?? '').split(/\s{2,}/)
  if (cols.length > 1 && abaixo.length >= cols.length) return abaixo[col] ?? null
  if (cols.length > 1 && col > 0) return abaixo[abaixo.length - 1] ?? null
  return abaixo[0] ?? null
}

export function lerDuimp(linhas: string[]): DocumentoFiscal {
  const texto = linhas.join('\n')
  const avisos: string[] = []
  const info: string[] = []
  const custos: CamposCusto = {}
  const origem: DocumentoFiscal['origem'] = {}
  const numero = texto.match(/Extrato da Duimp\s+(\d{2}BR\d{10}-\d)/i)?.[1] ?? texto.match(/\b(\d{2}BR\d{10}-\d)\b/)?.[1]
  const cambio = numBr(texto.match(/USD\s*-\s*DOLAR DOS EUA:\s*R\$\s*([\d.,]+)/i)?.[1])
  const cambioData = dataIso(texto.match(/USD\s*-\s*DOLAR DOS EUA:[^(\n]*\((\d{2}\/\d{2}\/\d{4})\)/i)?.[1])
  if (cambio) (custos.cambioDi = cambio), (origem.cambioDi = 'Câmbio do dólar no extrato')
  else avisos.push('Não achei o câmbio do dólar no extrato.')

  const vmleUsd = valorRotulo(linhas, /^VMLE USD:/i)
  const freteUsd = valorRotulo(linhas, /^FRETE USD:/i)
  const freteBrl = valorRotulo(linhas, /^FRETE R\$:/i)
  if (freteUsd != null) (custos.freteUsd = freteUsd), (origem.freteUsd = 'FRETE USD')
  else if (freteBrl != null && cambio) (custos.freteUsd = r2(freteBrl / cambio)), (origem.freteUsd = `FRETE ${brl(freteBrl)} ÷ câmbio`)
  const seguroUsd = valorRotulo(linhas, /^SEGURO USD:/i)
  const seguroBrl = valorRotulo(linhas, /^SEGURO R\$:/i)
  if (seguroUsd != null) (custos.seguroUsd = seguroUsd), (origem.seguroUsd = 'SEGURO USD')
  else if (seguroBrl != null && cambio) (custos.seguroUsd = Math.round((seguroBrl / cambio) * 10000) / 10000), (origem.seguroUsd = `SEGURO ${brl(seguroBrl)} ÷ câmbio`)

  const va = valorRotulo(linhas, /^VALOR ADUANEIRO\b/i)
  for (const [k, rx, nome] of [
    ['ii', /^II\b/, 'II'],
    ['ipi', /^IPI\b/, 'IPI'],
    ['pis', /^PIS\b/, 'PIS'],
    ['cofins', /^COFINS\b/, 'COFINS'],
  ] as const) {
    const v = valorRotulo(linhas, rx)
    if (v != null) (custos[k] = v), (origem[k] = `${nome} no extrato`)
  }
  const icms = valorRotulo(linhas, /^ICMS A RECOLHER\b/i)
  const icmsDiferido = /ICMS DIFERIDO/i.test(texto)
  if (icms != null) (custos.icms = icms), (origem.icms = icms === 0 && icmsDiferido ? 'ICMS a recolher (diferido na importação — o ICMS vem na nota)' : 'ICMS a recolher')
  const siscomex = valorRotulo(linhas, /^TAXA DE UTILIZA[ÇC][ÃA]O:/i) ?? valorRotulo(linhas, /^TAXA UTILIZA[ÇC][ÃA]O\b/i) ?? 0
  const afrmm = valorRotulo(linhas, /^A\.?F\.?R\.?M\.?M\.?:/i) ?? 0
  if (siscomex || afrmm) (custos.taxasPortuarias = r2(siscomex + afrmm)), (origem.taxasPortuarias = `Siscomex ${brl(siscomex)}${afrmm ? ` + AFRMM ${brl(afrmm)}` : ''}`)
  const cbs = valorRotulo(linhas, /^CBS\b/)
  const ibsUf = valorRotulo(linhas, /^IBS ESTADUAL\b/i)
  const ibsMun = valorRotulo(linhas, /^IBS MUNICIPAL\b/i)
  if (cbs || ibsUf || ibsMun) info.push(`CBS ${brl(cbs ?? 0)} + IBS ${brl((ibsUf ?? 0) + (ibsMun ?? 0))} (reforma tributária, fase de teste — viram crédito; não entram no custo).`)

  // Itens: bloco "Extrato da Duimp ... : Item 0000N"
  const itens: ItemDuimp[] = []
  const inicios = linhas.map((l, i) => (/:\s*Item\s+\d{5}\b/i.test(l) ? i : -1)).filter((i) => i >= 0)
  for (const [n, ini] of inicios.entries()) {
    const fim = inicios[n + 1] ?? linhas.length
    const bloco = linhas.slice(ini, fim)
    let codigo: string | null = null
    let nome = ''
    let ncm: string | null = null
    let qtd: number | null = null
    let unit: number | null = null
    let total: number | null = null
    let detalhe = ''
    bloco.forEach((l, j) => {
      if (/^C[óo]digo do produto:/i.test(l)) {
        const v = (bloco[j + 1] ?? '').split(/\s{2,}/)[0]
        const m = v.match(/^(\S+)\s*-\s*(.+)$/)
        codigo = m?.[1] ?? null
        nome = (m?.[2] ?? v).trim()
      }
      if (/^NCM:/i.test(l)) ncm = (bloco[j + 1] ?? '').match(/(\d{4}\.?\d{2}\.?\d{2})/)?.[1]?.replace(/\./g, '') ?? null
      if (/Quantidade na unidade comercializada:/i.test(l)) qtd = numBr(valorAbaixo(bloco, j, /Quantidade na unidade comercializada:/i))
      if (/Valor unit[áa]rio na condi[çc][ãa]o de venda:/i.test(l)) unit = numBr(valorAbaixo(bloco, j, /Valor unit[áa]rio na condi[çc][ãa]o de venda:/i))
      if (/^Valor total na condi[çc][ãa]o de venda:/i.test(l)) total = numBr((bloco[j + 1] ?? '').split(/\s{2,}/)[0])
      if (/^Detalhamento do Produto:/i.test(l)) detalhe = (bloco[j + 1] ?? '').trim()
    })
    const q = qtd as number | null
    const t = total as number | null
    let u = unit as number | null
    if (!q) {
      avisos.push(`Item ${n + 1} da DUIMP: não achei a quantidade.`)
      continue
    }
    if (u == null && t != null) u = t / q
    const ref = detalhe.match(/^(\S+)\s+-\s/)?.[1]
    itens.push({
      codigo,
      descricao: `${nome}${ref && !nome.includes(ref) ? ` (${ref})` : ''}`.slice(0, 500),
      ncm,
      quantidade: q,
      precoUnitUsd: u ?? 0,
      totalUsd: t,
    })
  }
  // O valor do item na DUIMP é na condição de venda (CFR/CIF: já tem o frete
  // rateado), então a soma bate com VMLE + frete + seguro, não só com o VMLE.
  const somaItens = itens.reduce((s, i) => s + (i.totalUsd ?? i.quantidade * i.precoUnitUsd), 0)
  const cifUsd = (vmleUsd ?? 0) + (custos.freteUsd ?? 0) + (custos.seguroUsd ?? 0)
  if (vmleUsd != null && itens.length && Math.abs(somaItens - vmleUsd) > 1 && Math.abs(somaItens - cifUsd) > 1)
    avisos.push(`A soma dos itens da DUIMP (US$ ${somaItens.toFixed(2)}) não bate com o VMLE (US$ ${vmleUsd.toFixed(2)}) nem com VMLE + frete + seguro (US$ ${cifUsd.toFixed(2)}).`)

  // Adições: "ADIÇÃO ...: 001  NCM: 84148019" seguida de VALOR ADUANEIRO, II, IPI, PIS, COFINS (valor depois do "R$")
  const adicoes: AdicaoDuimp[] = []
  const valorRs = (l: string) => numBr(l.match(new RegExp(`R\\$\\s*(${NUM})\\s*$`))?.[1])
  linhas.forEach((l, i) => {
    const m = l.match(/^ADI[ÇC][ÃA]O\b.*?NCM:\s*([\d.]+)/i)
    if (!m) return
    const a: AdicaoDuimp = { ncm: m[1].replace(/\./g, ''), valorAduaneiro: 0, ii: 0, ipi: 0, pis: 0, cofins: 0 }
    for (const x of linhas.slice(i + 1, i + 40)) {
      if (/^ADI[ÇC][ÃA]O\b/i.test(x) || /^VALORES TOTAIS/i.test(x)) break
      const v = valorRs(x)
      if (v == null) continue
      if (/^VALOR ADUANEIRO\b/i.test(x)) a.valorAduaneiro = v
      else if (/^II\b/.test(x)) a.ii = v
      else if (/^IPI\b/.test(x)) a.ipi = v
      else if (/^PIS\b/.test(x)) a.pis = v
      else if (/^COFINS\b/.test(x)) a.cofins = v
    }
    if (a.valorAduaneiro > 0) adicoes.push(a)
  })
  const somaAdicoes = adicoes.reduce((s, a) => s + a.valorAduaneiro, 0)
  if (adicoes.length && va != null && Math.abs(somaAdicoes - va) > 1) avisos.push(`A soma das adições (${brl(somaAdicoes)}) não bate com o valor aduaneiro (${brl(va)}).`)
  if (va != null && cambio && vmleUsd != null) {
    const calc = (vmleUsd + (custos.freteUsd ?? 0) + (custos.seguroUsd ?? 0)) * cambio
    if (Math.abs(calc - va) > 2) avisos.push(`(Mercadoria + frete + seguro) × câmbio = ${brl(calc)}, mas o valor aduaneiro da DUIMP é ${brl(va)}. Confira frete/seguro.`)
    else info.push(`Valor aduaneiro ${brl(va)} — confere com mercadoria + frete + seguro × câmbio.`)
  }

  const canalTxt = texto.match(/Canal\s+(Verde|Amarelo|Vermelho|Cinza)\b/i)?.[1]?.toLowerCase() as DocumentoFiscal['dados']['canal']
  const registro = linhas.find((l) => /Declara[çc][ãa]o registrada/i.test(l))
  const despachante = texto.match(/COMISS[ÁA]RIA:\s*([^\n]+)/i)?.[1]?.trim()
  const bl = texto.match(/CONHECIMENTO DE EMBARQUE:\s*(\S+)/i)?.[1]
  const situacao = texto.match(/Situa[çc][ãa]o da Duimp:\s*\n?\s*([^\n]+)/i)?.[1]?.trim()
  const invoices = [...texto.matchAll(/FATURA COMERCIAL:\s*(\S+)/gi)].map((m) => m[1])
  const iNome = linhas.findIndex((l) => /Nome do importador:/i.test(l))
  const importador = iNome >= 0 ? valorAbaixo(linhas, iNome, /Nome do importador:/i)?.trim() : undefined
  return {
    tipo: 'duimp',
    codigosProcesso: codigosProcesso(texto),
    invoices,
    resumo: `DUIMP ${numero ?? '?'}${canalTxt ? ` · canal ${canalTxt}` : ''}${situacao ? ` · ${situacao}` : ''}`,
    custos,
    origem,
    dados: {
      numeroDi: numero,
      dataDi: dataIso(registro) ?? cambioData,
      canal: canalTxt,
      bl,
      despachante: despachante?.slice(0, 120),
      etaReal: dataIso(texto.match(/DATA DE CHEGADA:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]),
      importador: importador?.slice(0, 120),
    },
    itens,
    duimp:
      va != null && va > 0
        ? {
            numero,
            valorAduaneiro: va,
            vmleUsd,
            freteUsd: custos.freteUsd ?? null,
            seguroUsd: custos.seguroUsd ?? null,
            adicoes,
            itens: itens.map((i) => ({ codigo: i.codigo, descricao: i.descricao, ncm: i.ncm, quantidade: i.quantidade, totalUsd: i.totalUsd ?? i.quantidade * i.precoUnitUsd })),
          }
        : undefined,
    info,
    avisos,
  }
}

export function lerDanfe(linhas: string[]): DocumentoFiscal {
  const texto = linhas.join('\n')
  const avisos: string[] = []
  const info: string[] = []
  const custos: CamposCusto = {}
  const origem: DocumentoFiscal['origem'] = {}
  const numero = texto.match(/N[ºo°]\.?\s*([\d.]{5,})/)?.[1]?.replace(/\./g, '').replace(/^0+/, '')
  const emitente = texto.match(/RECEBEMOS DE\s+(.+?)\s+OS PRODUTOS/i)?.[1]?.trim()
  const emissao = dataIso(texto.match(/EMISS[ÃA]O:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1])
  // Linha de valores embaixo de "BASE DE CÁLC. DO ICMS  VALOR DO ICMS ..."
  let icmsNota: number | null = null
  let ipiNota: number | null = null
  let totalNota: number | null = null
  linhas.forEach((l, i) => {
    if (/BASE DE C[ÁA]LC\. DO ICMS/i.test(l) && /VALOR DO ICMS/i.test(l)) {
      const nums = (linhas[i + 1] ?? '').match(new RegExp(NUM, 'g')) ?? []
      if (nums.length >= 2) icmsNota = numBr(nums[1])
      if (nums.length >= 5) ipiNota = numBr(nums[4])
    }
    if (/TOTAL DA NOTA/i.test(l) && totalNota == null) {
      const nums = (linhas[i + 1] ?? '').match(new RegExp(NUM, 'g')) ?? []
      if (nums.length) totalNota = numBr(nums[nums.length - 1])
    }
  })
  if (icmsNota != null) (custos.icms = icmsNota), (origem.icms = 'ICMS destacado na nota')
  const ii = valorRotulo(linhas, /Valor II\b/i)
  const ipi = valorRotulo(linhas, /Valor IPI\b/i)
  const pis = valorRotulo(linhas, /Valor PIS\b/i)
  const cofins = valorRotulo(linhas, /Valor COFINS\b/i)
  if (ii != null) (custos.ii = ii), (origem.ii = 'Valor II (informações complementares)')
  if (ipi != null) (custos.ipi = ipi), (origem.ipi = 'Valor IPI (informações complementares)')
  else if (ipiNota != null) (custos.ipi = ipiNota), (origem.ipi = 'IPI da nota')
  if (pis != null) (custos.pis = pis), (origem.pis = 'Valor PIS (informações complementares)')
  if (cofins != null) (custos.cofins = cofins), (origem.cofins = 'Valor COFINS (informações complementares)')
  const siscomex = valorRotulo(linhas, /Taxa Siscomex\b/i) ?? 0
  const afrmm = valorRotulo(linhas, /AFRMM\b/i) ?? 0
  const nacionalizacao = valorRotulo(linhas, /Despesas de Nacionaliza[çc][ãa]o:?/i)
  if (siscomex || afrmm) (custos.taxasPortuarias = r2(siscomex + afrmm)), (origem.taxasPortuarias = `Siscomex ${brl(siscomex)}${afrmm ? ` + AFRMM ${brl(afrmm)}` : ''}`)
  if (nacionalizacao != null) {
    custos.outras = r2(Math.max(0, nacionalizacao - siscomex - afrmm))
    origem.outras = `Despesas de nacionalização ${brl(nacionalizacao)}${siscomex || afrmm ? ` − Siscomex/AFRMM (já estão em Taxas portuárias)` : ''}`
  }
  const duimp = texto.match(/N[úu]mero DUIMP:\s*(\S+)/i)?.[1] ?? texto.match(/N[úu]mero DI:\s*(\S+)/i)?.[1]
  const dataDuimp = dataIso(texto.match(/Data de Registro D(?:UIMP|I):\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1])
  if (totalNota != null) info.push(`Nota ${numero ?? ''} de ${emissao?.split('-').reverse().join('/') ?? '?'}: total ${brl(totalNota)}.`)
  if (!Object.keys(custos).length) avisos.push('Não achei valores de imposto/despesa nessa nota.')
  return {
    tipo: 'nfe',
    codigosProcesso: codigosProcesso(texto),
    invoices: [],
    resumo: `NF ${numero ?? '?'}${emitente ? ` · ${emitente}` : ''}${emissao ? ` · ${emissao.split('-').reverse().join('/')}` : ''}`,
    custos,
    origem,
    dados: { numeroDi: duimp, dataDi: dataDuimp, importador: emitente?.slice(0, 120) },
    itens: [],
    info,
    avisos,
  }
}

export async function lerDocumentoFiscal(buf: Buffer): Promise<DocumentoFiscal> {
  const linhas = await linhasPdf(buf)
  const texto = linhas.join('\n')
  if (texto.replace(/\s/g, '').length < 50) throw new Error('Esse PDF não tem texto (é imagem escaneada). Baixe o extrato/DANFE original do sistema.')
  if (/Extrato da Duimp|Extrato da Declara[çc][ãa]o de Importa[çc][ãa]o|VALOR ADUANEIRO/i.test(texto)) return lerDuimp(linhas)
  if (/DANFE|NF-e|NOTA FISCAL ELETR[ÔO]NICA/i.test(texto)) return lerDanfe(linhas)
  throw new Error('Não reconheci esse PDF como extrato da DI/DUIMP nem como nota fiscal (DANFE).')
}
