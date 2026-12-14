// Foto de cada MODELO de máquina da Odin Compressores (OD20, SEC30, SEP210 AP…)
// tirada das fichas dos PowerPoints de proposta (biblioteca do Gerar
// proposta). Pedido do João, 2026-12-14: ver a foto ao clicar no item do
// Almoxarifado.
//
// Em cada ficha a foto da máquina é a imagem maior; o logo/fundo se repete em
// quase todas as fichas e fica de fora. As imagens vão pra
// uploads/fotos-modelos/<MODELO>.<ext> e o mapa é refeito quando a
// biblioteca muda.
import fs from 'fs'
import path from 'path'
import { carregarBiblioteca } from './propostaModelo/gerar.js'
import { lerRels, lerTexto, relsDe } from './propostaModelo/pptx.js'
import { normModelo } from './estoqueVagas.js'
import { fotosDosItens } from './fotosProdutos.js'

const PASTA = 'fotos-modelos'
let cache: { mtime: number; mapa: Map<string, string> } | null = null

export function fotosDosModelos(): Map<string, string> {
  const b = carregarBiblioteca()
  if (!b) return new Map()
  if (cache && cache.mtime === b.mtime) return cache.mapa
  const { arquivos, catalogo } = b
  const fichas = catalogo.fichas.map((f) => {
    const slide = f.slide.includes('/') ? f.slide : `ppt/slides/${f.slide}`
    const rels = arquivos.has(relsDe(slide)) ? lerRels(lerTexto(arquivos, relsDe(slide))) : []
    const imgs = rels.filter((r) => r.type === 'image' && !r.external).map((r) => 'ppt/' + r.target.replace(/^\.\.\//, ''))
    return { modelo: normModelo(f.modelo), imgs }
  })
  // Imagem que aparece em mais de 1/3 das fichas = logo/fundo.
  const uso = new Map<string, number>()
  for (const f of fichas) for (const i of new Set(f.imgs)) uso.set(i, (uso.get(i) ?? 0) + 1)
  const limite = Math.max(5, fichas.length / 3)

  const dir = path.resolve(process.env.UPLOADS_DIR ?? './uploads', PASTA)
  fs.mkdirSync(dir, { recursive: true })
  const mapa = new Map<string, string>()
  for (const f of fichas) {
    if (!f.modelo || mapa.has(f.modelo)) continue // modelo repetido: fica a 1ª ficha
    const melhor = f.imgs
      .filter((i) => (uso.get(i) ?? 0) <= limite && /\.(png|jpe?g|gif|webp)$/i.test(i))
      .map((i) => ({ i, tam: arquivos.get(i)?.length ?? 0 }))
      .filter((x) => x.tam > 8 * 1024)
      .sort((a, b) => b.tam - a.tam)[0]
    if (!melhor) continue
    const nome = `${f.modelo}.${melhor.i.split('.').pop()!.toLowerCase()}`
    const destino = path.join(dir, nome)
    const dados = arquivos.get(melhor.i)!
    if (!fs.existsSync(destino) || fs.statSync(destino).size !== dados.length) fs.writeFileSync(destino, dados)
    mapa.set(f.modelo, `/uploads/${PASTA}/${nome}`)
  }
  cache = { mtime: b.mtime, mapa }
  return mapa
}

// Foto posta à mão pro modelo (tela do Almoxarifado) fica em item_fotos com
// a chave MODELO-<modelo> e vale mais que a da ficha.
export const chaveFotoModelo = (modelo: string | null | undefined) => `MODELO-${normModelo(modelo)}`

export async function fotosParaModelos(modelos: (string | null | undefined)[]): Promise<Map<string, string>> {
  let fichas = new Map<string, string>()
  try {
    fichas = fotosDosModelos()
  } catch (e) {
    console.error('[fotos-modelos]', e instanceof Error ? e.message : e) // sem foto, mas a tela abre
  }
  const normais = [...new Set(modelos.map(normModelo).filter(Boolean))]
  const postas = await fotosDosItens(normais.map((m) => `MODELO-${m}`))
  const r = new Map<string, string>()
  for (const m of normais) {
    const url = postas.get(`MODELO-${m}`)?.url ?? fichas.get(m)
    if (url) r.set(m, url)
  }
  return r
}

export function fotoDoModelo(mapa: Map<string, string>, modelo: string | null | undefined): string | null {
  return mapa.get(normModelo(modelo)) ?? null
}
