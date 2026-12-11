// Tipos + junção da DI/DUIMP e da nota fiscal (puro: a tela também usa).
// Ver importacoesFiscal.ts (leitura do PDF).

export const CAMPOS_FISCAIS = ['cambioDi', 'freteUsd', 'seguroUsd', 'ii', 'ipi', 'pis', 'cofins', 'icms', 'taxasPortuarias', 'outras'] as const
export type CampoFiscal = (typeof CAMPOS_FISCAIS)[number]
export type CamposCusto = Partial<Record<CampoFiscal, number>>
export type ItemDuimp = { codigo: string | null; descricao: string; ncm: string | null; quantidade: number; precoUnitUsd: number; totalUsd: number | null }
// Grupo de tributação da DUIMP (uma "adição" por NCM) e o resumo que vai pro
// custo: valor aduaneiro oficial + impostos de cada NCM + valor de cada item.
// Com isso o custo por peça fecha com a nota da trading (ODIN 014.26, NF 686).
export type AdicaoDuimp = { ncm: string; valorAduaneiro: number; ii: number; ipi: number; pis: number; cofins: number }
export type ItemResumoDuimp = { codigo: string | null; descricao: string; ncm: string | null; quantidade: number; totalUsd: number }
export type ResumoDuimp = { numero?: string; valorAduaneiro: number; vmleUsd: number | null; freteUsd: number | null; seguroUsd: number | null; adicoes: AdicaoDuimp[]; itens: ItemResumoDuimp[] }
export type DadosFiscais = { numeroDi?: string; dataDi?: string; canal?: 'verde' | 'amarelo' | 'vermelho' | 'cinza'; bl?: string; despachante?: string; etaReal?: string; importador?: string }
export type DocumentoFiscal = {
  tipo: 'duimp' | 'nfe'
  nomeArquivo?: string
  // códigos de processo citados (ex.: "JOI 014.26") e nº de invoice, pra achar o processo
  codigosProcesso: string[]
  invoices: string[]
  resumo: string
  custos: CamposCusto
  // De onde saiu cada valor (mostrado na tela)
  origem: Partial<Record<CampoFiscal, string>>
  dados: DadosFiscais
  itens: ItemDuimp[]
  duimp?: ResumoDuimp
  // Só informativo (não tem campo): CBS/IBS da reforma, conferências
  info: string[]
  avisos: string[]
}

// ICMS e "Outras" (nacionalização da trading) valem da nota; o resto, da
// DUIMP (é a fonte oficial dos impostos federais). Se as duas trazem o mesmo
// imposto com valor diferente, avisa.
export function juntarFiscais(docs: DocumentoFiscal[]) {
  const custos: CamposCusto = {}
  const origem: Partial<Record<CampoFiscal, string>> = {}
  const avisos: string[] = []
  const rot = (d: DocumentoFiscal) => (d.tipo === 'duimp' ? 'DUIMP' : 'Nota')
  for (const k of CAMPOS_FISCAIS) {
    const tem = docs.filter((d) => d.custos[k] != null)
    if (!tem.length) continue
    const preferNota = k === 'icms' || k === 'outras'
    const ordenados = [...tem].sort((a, b) => Number(preferNota ? b.tipo === 'nfe' : b.tipo === 'duimp') - Number(preferNota ? a.tipo === 'nfe' : a.tipo === 'duimp'))
    const esc = ordenados[0]
    custos[k] = esc.custos[k]
    origem[k] = `${rot(esc)}: ${esc.origem[k] ?? ''}`
    if (k !== 'icms') {
      const dif = tem.find((d) => Math.abs((d.custos[k] ?? 0) - (esc.custos[k] ?? 0)) > 0.01)
      if (dif) avisos.push(`${k.toUpperCase()}: a ${rot(esc)} diz ${esc.custos[k]} e a ${rot(dif)} diz ${dif.custos[k]} — usei o da ${rot(esc)}. Confira.`)
    }
  }
  const dados: DadosFiscais = {}
  for (const d of [...docs].sort((a, b) => Number(b.tipo === 'duimp') - Number(a.tipo === 'duimp')))
    for (const [k, v] of Object.entries(d.dados) as [keyof DadosFiscais, string][]) if (v && !dados[k]) (dados as Record<string, string>)[k] = v
  const nums = new Set(docs.map((d) => d.dados.numeroDi).filter(Boolean))
  if (nums.size > 1) avisos.push(`Os arquivos são de DUIMPs diferentes (${[...nums].join(', ')}). Confira se são do mesmo processo.`)
  const itens = docs.find((d) => d.tipo === 'duimp' && d.itens.length)?.itens ?? []
  const duimp = docs.find((d) => d.tipo === 'duimp' && d.duimp)?.duimp ?? null
  return { custos, origem, dados, itens, avisos, duimp }
}
