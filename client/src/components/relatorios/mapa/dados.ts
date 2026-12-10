import { useEffect, useState } from 'react'

// Contornos do Brasil (IBGE) — arquivo gerado por client/scripts/gerarMapaBrasil.mjs.

export type Caixa = { x0: number; y0: number; x1: number; y1: number }
export type CidadeMapa = { cod: number; nome: string; uf: string; pop: number; x: number; y: number; forma: Path2D; caixa: Caixa }
export type EstadoMapa = { uf: string; x: number; y: number; forma: Path2D; caixa: Caixa }
export type Brasil = { l: number; a: number; estados: Map<string, EstadoMapa>; cidades: Map<number, CidadeMapa>; porUf: Map<string, CidadeMapa[]>; popUf: Map<string, number> }

export const REGIAO_DO_UF: Record<string, string> = {}
export const NOME_REGIAO: Record<string, string> = { norte: 'Norte', nordeste: 'Nordeste', centro_oeste: 'Centro-Oeste', sudeste: 'Sudeste', sul: 'Sul' }
const UFS_REGIAO: Record<string, string> = { norte: 'AC AM AP PA RO RR TO', nordeste: 'AL BA CE MA PB PE PI RN SE', centro_oeste: 'DF GO MS MT', sudeste: 'ES MG RJ SP', sul: 'PR RS SC' }
for (const [r, ufs] of Object.entries(UFS_REGIAO)) for (const uf of ufs.split(' ')) REGIAO_DO_UF[uf] = r

export const NOME_UF: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AM: 'Amazonas', AP: 'Amapá', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
  MA: 'Maranhão', MG: 'Minas Gerais', MS: 'Mato Grosso do Sul', MT: 'Mato Grosso', PA: 'Pará', PB: 'Paraíba', PE: 'Pernambuco', PI: 'Piauí', PR: 'Paraná',
  RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RO: 'Rondônia', RR: 'Roraima', RS: 'Rio Grande do Sul', SC: 'Santa Catarina', SE: 'Sergipe', SP: 'São Paulo', TO: 'Tocantins',
}

// O contorno vem como "Mx yl dx dy ..." (números inteiros relativos).
function caixaDe(d: string): Caixa {
  const c = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const anel of d.split('M').slice(1)) {
    const [ini, resto = ''] = anel.replace('z', '').split('l')
    let [x, y] = (ini.match(/-?\d+/g) ?? []).map(Number)
    const n = (resto.match(/-?\d+/g) ?? []).map(Number)
    for (let i = -2; i < n.length; i += 2) {
      if (i >= 0) {
        x += n[i]
        y += n[i + 1]
      }
      c.x0 = Math.min(c.x0, x)
      c.y0 = Math.min(c.y0, y)
      c.x1 = Math.max(c.x1, x)
      c.y1 = Math.max(c.y1, y)
    }
  }
  return c
}

type Arquivo = { l: number; a: number; ufs: { uf: string; d: string; c: [number, number] }[]; mun: [number, string, string, number, number, number, string][] }
let guardado: Promise<Brasil> | null = null

function carregar(): Promise<Brasil> {
  guardado ??= fetch('/mapa/brasil.json')
    .then((r) => {
      if (!r.ok) throw new Error('mapa não carregou')
      return r.json() as Promise<Arquivo>
    })
    .then((j) => {
      const b: Brasil = { l: j.l, a: j.a, estados: new Map(), cidades: new Map(), porUf: new Map(), popUf: new Map() }
      for (const u of j.ufs) b.estados.set(u.uf, { uf: u.uf, x: u.c[0], y: u.c[1], forma: new Path2D(u.d), caixa: caixaDe(u.d) })
      for (const [cod, nome, uf, pop, x, y, d] of j.mun) {
        const c = { cod, nome, uf, pop, x, y, forma: new Path2D(d), caixa: caixaDe(d) }
        b.cidades.set(cod, c)
        b.porUf.set(uf, [...(b.porUf.get(uf) ?? []), c])
        b.popUf.set(uf, (b.popUf.get(uf) ?? 0) + pop)
      }
      return b
    })
    .catch((e) => {
      guardado = null
      throw e
    })
  return guardado
}

export function useBrasil() {
  const [brasil, setBrasil] = useState<Brasil | null>(null)
  const [erro, setErro] = useState(false)
  useEffect(() => {
    let vivo = true
    carregar()
      .then((b) => vivo && setBrasil(b))
      .catch(() => vivo && setErro(true))
    return () => {
      vivo = false
    }
  }, [])
  return { brasil, erro }
}

export type Numeros = { clientes: number; carteira: number; banco: number; prospeccao: number; ativos: number; compraram: number; pedidos: number; valor: number; valorAnterior: number; pop: number }
export const ZERO: Numeros = { clientes: 0, carteira: 0, banco: 0, prospeccao: 0, ativos: 0, compraram: 0, pedidos: 0, valor: 0, valorAnterior: 0, pop: 0 }
export function somar(a: Numeros, b: Omit<Numeros, 'pop'>): Numeros {
  return {
    clientes: a.clientes + b.clientes, carteira: a.carteira + b.carteira, banco: a.banco + b.banco, prospeccao: a.prospeccao + b.prospeccao, ativos: a.ativos + b.ativos,
    compraram: a.compraram + b.compraram, pedidos: a.pedidos + b.pedidos, valor: a.valor + b.valor, valorAnterior: a.valorAnterior + b.valorAnterior, pop: a.pop,
  }
}

// O que o mapa pinta.
export type Medida = 'clientes' | 'valor' | 'compraram' | 'densidade'
export const MEDIDAS: { valor: Medida; rotulo: string }[] = [
  { valor: 'clientes', rotulo: 'Clientes' },
  { valor: 'valor', rotulo: 'Faturamento' },
  { valor: 'compraram', rotulo: 'Compraram' },
  { valor: 'densidade', rotulo: 'Clientes por 100 mil hab.' },
]
export function medir(n: Numeros | undefined, m: Medida): number {
  if (!n) return 0
  if (m === 'valor') return n.valor
  if (m === 'compraram') return n.compraram
  if (m === 'densidade') return n.pop ? (n.clientes / n.pop) * 100000 : 0
  return n.clientes
}

// Faixas de cor: limites "redondos" pelos quantis, só de quem tem algo.
export function faixas(valores: number[], quantas = 6): number[] {
  const v = valores.filter((x) => x > 0).sort((a, b) => a - b)
  if (!v.length) return []
  const r: number[] = []
  for (let i = 0; i < quantas; i++) {
    // Quantis que abrem no fim: cidade pequena é maioria, o que interessa é o topo.
    const q = [0, 0.3, 0.55, 0.75, 0.9, 0.97][i] ?? i / quantas
    const x = v[Math.min(v.length - 1, Math.floor(q * v.length))]
    const p = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1)
    const limite = i === 0 ? 0 : x >= 1 ? Math.round(x / p) * p : x
    if (!r.length || limite > Math.max(1, r[r.length - 1])) r.push(limite)
  }
  return r
}
export function faixaDe(limites: number[], v: number): number {
  if (v <= 0) return -1
  let i = 0
  while (i + 1 < limites.length && v >= limites[i + 1]) i++
  return i
}

// Azul de uma cor só, do fraco pro forte. No escuro o forte é o mais claro.
const ESCURO = ['#16375f', '#1a4f8f', '#256abf', '#3987e5', '#6da7ec', '#b7d3f6']
const CLARO = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#1c5cab', '#0d366b']
export function rampa(claro: boolean, n: number) {
  const base = claro ? CLARO : ESCURO
  if (n <= 1) return [base[3]]
  return Array.from({ length: n }, (_, i) => base[Math.round((i / (n - 1)) * (base.length - 1))])
}
