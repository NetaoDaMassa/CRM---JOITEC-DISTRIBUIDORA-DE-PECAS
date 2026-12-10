// Gera client/public/mapa/brasil.json (contornos dos estados e das cidades,
// população do Censo 2022) e server/src/lib/municipiosIbge.ts a partir dos
// arquivos públicos do IBGE. Só precisa rodar de novo se o IBGE mudar a malha.
// Uso: node client/scripts/gerarMapaBrasil.mjs <pasta com mun.json, loc.json, pop.json>
//  mun: servicodados.ibge.gov.br/api/v3/malhas/paises/BR?qualidade=minima&intrarregiao=municipio (geo+json)
//  loc: /api/v1/localidades/municipios?view=nivelado · pop: apisidra tabela 4714, variável 93, 2022
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = process.argv[2]
const aqui = path.dirname(fileURLToPath(import.meta.url))
const ler = (f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8'))
const L = 10000
const LON0 = -74, LON1 = -34.7
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const Y0 = merc(5.3), k = L / (((LON1 - LON0) * Math.PI) / 180)
const proj = ([lon, lat]) => [Math.round((((lon - LON0) * Math.PI) / 180) * k), Math.round((Y0 - merc(lat)) * k)]
const H = Math.round((Y0 - merc(-33.8)) * k)
function geometria(g, converter = proj) {
  let d = '', melhor = 0, cx = 0, cy = 0
  for (const pol of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    if (converter === proj && pol[0][0][0] > -32) continue // Trindade e Martim Vaz
    pol.forEach((anel, i) => {
      const pts = anel.map(converter).filter((p, j, a) => !j || p[0] !== a[j - 1][0] || p[1] !== a[j - 1][1])
      if (pts.length < 4) return
      let a = 0, x = 0, y = 0
      d += `M${pts[0].join(' ')}l`
      const rel = []
      for (let j = 1; j < pts.length; j++) {
        const [x0, y0] = pts[j - 1], [x1, y1] = pts[j]
        const c = x0 * y1 - x1 * y0
        a += c; x += (x0 + x1) * c; y += (y0 + y1) * c
        if (j < pts.length - 1) rel.push(x1 - x0, y1 - y0)
      }
      d += rel.join(' ').replace(/ -/g, '-') + 'z'
      if (i === 0 && Math.abs(a) > melhor) { melhor = Math.abs(a); cx = x / (3 * a); cy = y / (3 * a) }
    })
  }
  return { d, c: [Math.round(cx), Math.round(cy)] }
}
const loc = ler('loc.json')
const pop = new Map(ler('pop.json').slice(1).map((l) => [l.D1C, Number(l.V) || 0]))
const info = new Map(loc.map((m) => [String(m['municipio-id']), { nome: m['municipio-nome'], uf: m['UF-sigla'] }]))
const mun = []
// Contorno do estado = trechos que só uma cidade dele usa (assim a linha do
// estado bate certinho com a das cidades, mesmo com zoom).
const trechos = new Map()
function guardarTrechos(uf, g) {
  const mapa = trechos.get(uf) ?? new Map()
  trechos.set(uf, mapa)
  for (const pol of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    if (pol[0][0][0] > -32) continue
    for (const anel of pol) {
      const pts = anel.map((p) => proj(p).join(','))
      for (let j = 1; j < pts.length; j++) {
        const [a, b] = [pts[j - 1], pts[j]]
        if (a === b) continue
        const k2 = a < b ? `${a}|${b}` : `${b}|${a}`
        const t = mapa.get(k2)
        if (t) t.n++
        else mapa.set(k2, { a, b, n: 1 })
      }
    }
  }
}
function contorno(uf) {
  const saindo = new Map()
  for (const t of trechos.get(uf).values()) if (t.n === 1) for (const [a, b] of [[t.a, t.b], [t.b, t.a]]) (saindo.get(a) ?? saindo.set(a, []).get(a)).push([b, t])
  const aneis = []
  for (const [ini, l] of saindo) {
    for (const [, t0] of l) {
      if (t0.usado) continue
      const anel = [ini]
      let p = ini
      for (;;) {
        const prox = saindo.get(p).find(([, t]) => !t.usado)
        if (!prox) break
        prox[1].usado = true
        p = prox[0]
        anel.push(p)
        if (p === ini) break
      }
      if (anel.length > 4 && p === ini) aneis.push(anel.map((x) => x.split(',').map(Number)))
    }
  }
  return aneis
}

for (const f of ler('mun.json').features) {
  const cod = String(f.properties.codarea), i = info.get(cod)
  if (!i) continue // lagoas (Mirim, dos Patos) vêm na malha mas não são município
  const g = geometria(f.geometry)
  if (!g.c[0]) g.c = proj((f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates[0])[0][0]) // ilha pequena demais
  guardarTrechos(i.uf, f.geometry)
  mun.push([Number(cod), i.nome, i.uf, pop.get(cod) ?? 0, ...g.c, g.d])
}
const ufs = [...trechos.keys()].map((uf) => ({ uf, ...geometria({ type: 'MultiPolygon', coordinates: contorno(uf).map((a) => [a]) }, (p) => p) }))
const semForma = [...info].filter(([c]) => !mun.some((m) => String(m[0]) === c))
writeFileSync(path.join(aqui, '../public/mapa/brasil.json'), JSON.stringify({ l: L, a: H, ufs, mun }))
const porUf = {}
for (const [c, i] of info) (porUf[i.uf] ??= []).push(`${c}|${i.nome}`)
const linhas = Object.entries(porUf).sort().map(([uf, l]) => `  ${uf}: ${JSON.stringify(l.join(';'))},`)
writeFileSync(path.join(aqui, '../../server/src/lib/municipiosIbge.ts'), `// GERADO por client/scripts/gerarMapaBrasil.mjs — lista oficial do IBGE (código|nome).\nexport const MUNICIPIOS_IBGE: Record<string, string> = {\n${linhas.join('\n')}\n}\n`)
console.log({ ufs: ufs.length, mun: mun.length, loc: info.size, semForma, semPop: mun.filter((m) => !m[3]).map((m) => m[1]), H })
