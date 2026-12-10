import { MUNICIPIOS_IBGE } from './municipiosIbge.js'

// Descobre a cidade oficial (código do IBGE) a partir do que está escrito no
// cadastro do cliente — "SAO PAULO ", "São Paulo", "Sao Paulo/SP" são a mesma
// cidade (relatório Mapa de clientes, João 2026-12-10). Só lê, não corrige o
// cadastro.

export const NOME_UF: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AM: 'Amazonas', AP: 'Amapá', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
  MA: 'Maranhão', MG: 'Minas Gerais', MS: 'Mato Grosso do Sul', MT: 'Mato Grosso', PA: 'Pará', PB: 'Paraíba', PE: 'Pernambuco', PI: 'Piauí', PR: 'Paraná',
  RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RO: 'Rondônia', RR: 'Roraima', RS: 'Rio Grande do Sul', SC: 'Santa Catarina', SE: 'Sergipe', SP: 'São Paulo', TO: 'Tocantins',
}

const limpar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')

const UF_POR_NOME = new Map(Object.entries(NOME_UF).flatMap(([uf, nome]) => [[uf, uf], [limpar(nome), uf]] as [string, string][]))

type Cidade = { cod: number; nome: string; uf: string }
const porUf = new Map<string, Map<string, Cidade>>()
const porNome = new Map<string, Cidade[]>()
for (const [uf, texto] of Object.entries(MUNICIPIOS_IBGE)) {
  const mapa = new Map<string, Cidade>()
  for (const item of texto.split(';')) {
    const [cod, nome] = item.split('|')
    const c = { cod: Number(cod), nome, uf }
    const k = limpar(nome)
    mapa.set(k, c)
    porNome.set(k, [...(porNome.get(k) ?? []), c])
  }
  porUf.set(uf, mapa)
}

// Nomes antigos e bairros/distritos que aparecem como cidade no cadastro.
const APELIDOS: Record<string, string> = {
  'SC:PICARRAS': 'BALNEARIOPICARRAS',
  'SC:BALNEARIODEPICARRAS': 'BALNEARIOPICARRAS',
  'SC:CAMBORIUBALNEARIO': 'BALNEARIOCAMBORIU',
  'SC:BC': 'BALNEARIOCAMBORIU',
  'SC:SFS': 'SAOFRANCISCODOSUL',
  'SC:JLLE': 'JOINVILLE',
  'SC:SBS': 'SAOBENTODOSUL',
  'RN:ACU': 'ASSU',
  'RN:AUGUSTOSEVERO': 'CAMPOGRANDE',
  'SP:EMBU': 'EMBUDASARTES',
  'SP:MOJIMIRIM': 'MOGIMIRIM',
  'PA:SANTAISABELDOPARA': 'SANTAIZABELDOPARA',
  'RJ:PARATI': 'PARATY',
  'RJ:TRAJANODEMORAIS': 'TRAJANODEMORAES',
  'PB:CAMPODESANTANA': 'TACIMA',
}

function distancia(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const at = [i]
    let menor = i
    for (let j = 1; j <= b.length; j++) {
      at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      menor = Math.min(menor, at[j])
    }
    if (menor > max) return max + 1
    ant = at
  }
  return ant[b.length]
}

function parecida(uf: string, chave: string): Cidade | null {
  const max = chave.length >= 9 ? 2 : chave.length >= 6 ? 1 : 0
  if (!max) return null
  let melhor: Cidade | null = null
  let dist = max + 1
  let empate = false
  for (const [k, c] of porUf.get(uf)!) {
    const d = distancia(chave, k, max)
    if (d < dist) {
      melhor = c
      dist = d
      empate = false
    } else if (d === dist && d <= max) empate = true
  }
  // Duas cidades igualmente parecidas = não arrisca.
  return empate ? null : melhor
}

export type Local = { uf: string | null; cod: number | null; nome: string | null }
const memoria = new Map<string, Local>()

export function localDoCliente(estado: string | null, cidade: string | null): Local {
  const chaveMemoria = `${estado ?? ''}|${cidade ?? ''}`
  const salvo = memoria.get(chaveMemoria)
  if (salvo) return salvo
  const r = calcular(estado, cidade)
  if (memoria.size > 20000) memoria.clear()
  memoria.set(chaveMemoria, r)
  return r
}

function calcular(estado: string | null, cidade: string | null): Local {
  let uf = UF_POR_NOME.get(limpar(estado ?? '')) ?? null
  let texto = (cidade ?? '').trim()
  // "Joinville/SC", "Joinville - SC"
  const fim = texto.match(/^(.+?)\s*[-/,(]\s*([A-Za-z]{2})\)?\s*$/)
  if (fim && NOME_UF[fim[2].toUpperCase()]) {
    texto = fim[1]
    uf ??= fim[2].toUpperCase()
  }
  const chave = limpar(texto)
  if (!chave) return { uf, cod: null, nome: null }
  if (!uf) {
    // Sem estado: só aceita se o nome existir em um único estado do Brasil.
    const todas = porNome.get(chave) ?? []
    return todas.length === 1 ? todas[0] : { uf: null, cod: null, nome: texto }
  }
  const lista = porUf.get(uf)!
  // No DF, cidade-satélite (Taguatinga, Ceilândia...) conta como Brasília.
  if (uf === 'DF') return [...lista.values()][0]
  return lista.get(chave) ?? lista.get(APELIDOS[`${uf}:${chave}`] ?? '') ?? parecida(uf, chave) ?? { uf, cod: null, nome: texto }
}
