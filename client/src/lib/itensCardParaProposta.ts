// "Itens selecionados" do card da proposta (seletor Produtos/Serviços) →
// itens do Gerar proposta, com a ficha técnica certa de cada um (João,
// 2026-12-04: "enviar os itens selecionados para gerar proposta sem precisar
// colocar novamente lá"). O seletor guarda {modelo, qtd, voltagem} com os nomes
// do catálogo do Almoxarifado ("OD20F", "SEC20", "SEP210 AP", '1" (Pré/Pós)');
// as fichas vêm dos PowerPoints da Odin ("Compressor a Parafuso OD20 F – 380V",
// 'Filtro CoalescenteFCO PRÉ 1" (Q)'). O que não tiver ficha entra só na
// tabela de condições (dreno, boia, purgador…).

export type FichaModelo = { id: string; familia: string; titulo: string; modelo?: string; codigo: string; descricao: string }
export type ConjuntoModelo = { id: string; nome: string }
export type ItemCard = { modelo: string; qtd: number; voltagem?: string }
export type ItemGerado = { ficha: string | null; descricao: string; qtd: number }

const norm = (s: string) =>
  s
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/½/g, '1/2')
    .replace(/¾/g, '3/4')
    .replace(/[”″]/g, '"')
    .replace(/[\s.]+/g, '')

const volt = (s: string | undefined | null) => (s ?? '').match(/(127|220|380|440)/)?.[1] ?? ''

// Chave do modelo a partir do título da ficha (o campo "Modelo:" de alguns
// PowerPoints está errado — OD15 marcado como OD10, ver avisos da biblioteca).
function chaveDaFicha(f: FichaModelo): string {
  const t = norm(f.titulo)
  const od = t.match(/OD\d+(?:AP|F|S)?(?=[^A-Z]|$)/)
  if (od) return od[0]
  const sec = t.match(/SEC\d+(?:AP)?/)
  if (sec) return sec[0]
  const sep = t.match(/SEP\d+(?:AP)?/)
  if (sep) return sep[0]
  const ciclos = t.match(/5CICLOS([\d/]+)"/)
  if (ciclos) return `5CICLOS${ciclos[1]}`
  const fco = t.match(/FCO(PRE|POS)([\d/]+)"/)
  if (fco) return `FCO${fco[1]}${fco[2]}`
  return norm(f.modelo ?? '')
}

// Mais de uma ficha pra mesma chave: código I… (atual) antes de C… (antigo),
// a voltagem pedida, e 8 bar antes de 10 bar (padrão dos conjuntos).
function melhor(cands: FichaModelo[], v: string): FichaModelo | null {
  if (!cands.length) return null
  const nota = (f: FichaModelo) =>
    (/^I\d/.test(f.codigo) ? 4 : 0) + (v && volt(f.titulo) === v ? 8 : 0) + (!v && volt(f.titulo) === '380' ? 1 : 0) - (/10\s*BAR/i.test(`${f.titulo} ${f.descricao}`) ? 2 : 0)
  return [...cands].sort((a, b) => nota(b) - nota(a))[0]
}

export function itensDoCard(card: ItemCard[], fichas: FichaModelo[]): ItemGerado[] {
  const porChave = new Map<string, FichaModelo[]>()
  for (const f of fichas) {
    const k = chaveDaFicha(f)
    if (k) porChave.set(k, [...(porChave.get(k) ?? []), f])
  }
  const saida: ItemGerado[] = []
  const comFicha = (f: FichaModelo | null, qtd: number, fallback: string) => saida.push(f ? { ficha: f.id, descricao: f.descricao || f.titulo, qtd } : { ficha: null, descricao: fallback, qtd })
  for (const it of card) {
    const qtd = Math.max(1, Math.round(Number(it.qtd) || 1))
    const v = volt(it.voltagem)
    const m = norm(it.modelo)
    const textoLivre = `${it.modelo}${it.voltagem?.trim() ? ` ${it.voltagem.trim()}` : ''}`
    // Filtro coalescente Pré/Pós: um item do card = 2 fichas (PRÉ e PÓS).
    const prePos = m.match(/^([\d/]+)"\(PRE\/POS\)$/)
    if (prePos) {
      const pre = melhor(porChave.get(`FCOPRE${prePos[1]}`) ?? [], '')
      const pos = melhor(porChave.get(`FCOPOS${prePos[1]}`) ?? [], '')
      if (pre || pos) {
        comFicha(pre, qtd, `Filtro Coalescente PRÉ ${it.modelo.replace(/\s*\(.*\)/, '')}`)
        comFicha(pos, qtd, `Filtro Coalescente PÓS ${it.modelo.replace(/\s*\(.*\)/, '')}`)
      } else comFicha(null, qtd, `Filtro Coalescente ${it.modelo}`)
      continue
    }
    // Filtro 5 ciclos: no catálogo é só a bitola ('1"', '3/4"').
    const ciclos = m.match(/^([\d/]+)"$/)
    if (ciclos) {
      comFicha(melhor(porChave.get(`5CICLOS${ciclos[1]}`) ?? [], ''), qtd, `Filtro Coalescente 5 Ciclos ${it.modelo}`)
      continue
    }
    comFicha(melhor(porChave.get(m) ?? [], v), qtd, textoLivre)
  }
  return saida
}

// Conjunto (capa + página da linha) do 1º compressor do card:
// "OD20F" 380 → "Conjunto OD20F 380V"; "OD30" → "Conjunto OD30 8BAR …".
export function conjuntoDoCard(card: ItemCard[], conjuntos: ConjuntoModelo[]): string | null {
  for (const it of card) {
    const m = norm(it.modelo)
    if (!/^OD\d|^SCROLL/.test(m)) continue
    const v = volt(it.voltagem)
    const cands = conjuntos.filter((c) => {
      const primeiro = norm(c.nome.replace(/^Conjunto\s+/i, '').split(/\s+/)[0] ?? '')
      return m.startsWith('SCROLL') ? primeiro.startsWith('SCROLL') : primeiro === m
    })
    if (!cands.length) continue
    const nota = (c: ConjuntoModelo) => (v && volt(c.nome) === v ? 4 : 0) + (/8\s*BAR/i.test(c.nome) ? 1 : 0) + (!v && volt(c.nome) === '380' ? 1 : 0)
    return [...cands].sort((a, b) => nota(b) - nota(a))[0].id
  }
  return null
}

export function lerItensCard(json: string | null | undefined): ItemCard[] {
  if (!json) return []
  try {
    const l = JSON.parse(json)
    return Array.isArray(l) ? l.filter((x) => x && typeof x.modelo === 'string' && x.modelo.trim()) : []
  } catch {
    return []
  }
}
