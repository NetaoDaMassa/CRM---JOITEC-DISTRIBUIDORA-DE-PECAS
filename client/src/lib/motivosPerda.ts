// Mesma regra do server (server/src/lib/motivosPerda.ts) — mude os dois.
// Motivo de perda do Kanban de clientes, refeito em 2026-11-25.

export const CATEGORIAS_PERDA = [
  'preco_concorrente',
  'falta_peca',
  'restricao_credito',
  'prazo_entrega',
  'sem_retorno',
  'cliente_final',
  'adiou',
  'cadastro_errado',
] as const
export type CategoriaPerda = (typeof CATEGORIAS_PERDA)[number]

// Rótulo de todas, inclusive as 3 antigas (perdidos de antes de 25/11).
export const ROTULO_CATEGORIA_PERDA: Record<string, string> = {
  preco_concorrente: 'Preço / concorrente',
  falta_peca: 'Falta de peça / não temos o item',
  restricao_credito: 'Restrição / crédito',
  prazo_entrega: 'Prazo de entrega',
  sem_retorno: 'Cliente sumiu / sem retorno',
  cliente_final: 'Cliente final não aprovou',
  adiou: 'Adiou a compra',
  cadastro_errado: 'Cadastro errado / duplicado (não é perda)',
  estoque: 'Estoque (antigo)',
  financeiro: 'Financeiro (antigo)',
  compras: 'Compras (antigo)',
}

export const DICA_CATEGORIA_PERDA: Record<CategoriaPerda, string> = {
  preco_concorrente: 'Achou mais barato em outro lugar (concorrente, Mercado Livre, site, fábrica). Diga com quem fechou e a diferença, se souber.',
  falta_peca: 'Não tínhamos a peça (ou não tínhamos todas). Diga qual item faltou — vai pro setor de Compras.',
  restricao_credito: 'Restrição no Serasa, só à vista, entrada, parcelamento não liberado, boleto em atraso. Vai pro Financeiro.',
  prazo_entrega: 'O prazo de chegada/despacho não atendeu. Diga o prazo que o cliente precisava — vai pro setor de Compras.',
  sem_retorno: 'Parou de responder. Conte quantas vezes e por onde tentou (ligação, WhatsApp) e desde quando.',
  cliente_final: 'O cliente do seu cliente não aprovou. Conte o que ele alegou (preço, prazo, outro fornecedor).',
  adiou: 'Vai comprar mais pra frente. Diga quando e por quê.',
  cadastro_errado: 'Card duplicado, aberto errado, teste, número errado. Não conta como perda de venda.',
}

export type SetorPerda = 'financeiro' | 'compras'
export const SETOR_DA_CATEGORIA: Record<string, SetorPerda | null> = {
  restricao_credito: 'financeiro',
  financeiro: 'financeiro',
  falta_peca: 'compras',
  prazo_entrega: 'compras',
  estoque: 'compras',
  compras: 'compras',
}

export const OPCOES_CATEGORIA_PERDA = CATEGORIAS_PERDA.map((c) => ({ value: c, label: ROTULO_CATEGORIA_PERDA[c] }))

export const MIN_CARACTERES_MOTIVO = 40
const MIN_PALAVRAS_MOTIVO = 6

// Frases que sozinhas não explicam nada. Tirando elas do texto, precisa
// sobrar conteúdo de verdade.
const FRASES_VAZIAS = [
  'cliente nao fechou', 'nao fechou', 'sem retorno', 'nao retornou', 'nao deu retorno', 'sem resposta', 'nao responde',
  'orcamento', 'erro de sistema', 'sem interesse', 'nao tem interesse', 'sem motivo aparente', 'sem motivo', 'nao quis',
  'desistiu', 'cliente desistiu', 'perdido', 'cliente', 'motivo', 'nao comprou', 'nao vai comprar', 'nesse momento', 'no momento',
]

function normalizar(t: string): string {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export const PREFIXO_NAO_COMPRAMOS = 'NÃO COMPRAMOS: '

// Vários itens no mesmo motivo (João, 2026-12-16): um por linha no campo
// motivo_perda_item. Perda com 1 item só continua igual a antes.
export function itensDoMotivo(item: string | null | undefined): string[] {
  return (item ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
}
export function juntarItens(itens: string[]): string {
  return itens.map((l) => l.trim()).filter(Boolean).join('\n')
}
// Pra mostrar numa linha só (relatórios, card, painel).
export function itensEmLinha(item: string | null | undefined): string {
  return itensDoMotivo(item).join(' · ')
}

// "Não compramos" virou a saída pra escrever qualquer coisa ("cilindros",
// "várias peças como polia entre outras", o modelo do compressor...). Agora
// precisa dizer QUAL peça — nome + medida/modelo, uma por linha.
const PALAVRAS_GENERICAS = ['varias', 'varios', 'outras', 'outros', 'entre', 'informou', 'cliente', 'algumas', 'alguns', 'todas', 'todos', 'diversas', 'diversos', 'etc']
export function erroNaoCompramos(descricao: string): string | null {
  const n = normalizar(descricao)
  const palavras = n.split(' ').filter(Boolean)
  if (palavras.length < 2 || n.length < 6) {
    return `"${descricao}" não diz qual peça é. Escreva o nome + medida/modelo (ex: "Rolamento 33309", "Kit reparo placa de válvula W900").`
  }
  if (palavras.some((p) => PALAVRAS_GENERICAS.includes(p))) {
    return `"${descricao}" é genérico. Coloque uma peça por vez (nome + medida/modelo) — se foram várias, adicione cada uma.`
  }
  return null
}

export function itemPerdaValido(item: string): boolean {
  const itens = itensDoMotivo(item)
  if (!itens.length) return false
  return itens.every((t) => {
    if (t.startsWith(PREFIXO_NAO_COMPRAMOS.trim())) return erroNaoCompramos(t.slice(PREFIXO_NAO_COMPRAMOS.trim().length).trim()) === null
    return /^\S+ — .+/.test(t)
  })
}

// O texto fala que faltou peça/item mas o vendedor escolheu outra categoria
// e não informou o item (ex: "Sem retorno ... vários itens que ela pediu nós
// não tínhamos"). Aí o item passa a ser obrigatório também.
const FALA_DE_FALTA = /\b(falta(va|ram|ndo)?( de)? (o |a |os |as |algumas |alguns |varias |varios )?(item|itens|peca|pecas|produto|produtos|estoque|material)|faltando|sem estoque|esgot\w*|nao (tinha|tinhamos|temos|tem|tinham) (todos |todas )?(os |as |o |a )?(item|itens|peca|pecas|produto|produtos|estoque|material)|nao tinhamos)\b/
export function textoFalaDeFalta(observacao: string | null | undefined): boolean {
  return FALA_DE_FALTA.test(normalizar(observacao ?? ''))
}

// Devolve a mensagem de erro, ou null se o motivo está bom.
export function erroMotivoPerda(categoria: string | null | undefined, observacao: string | null | undefined, concorrente?: string | null, item?: string | null): string | null {
  if (!categoria || !(CATEGORIAS_PERDA as readonly string[]).includes(categoria)) return 'Escolha a categoria do motivo de perda.'
  const obs = (observacao ?? '').trim()
  if (categoria === 'preco_concorrente' && (concorrente ?? '').trim().length < 2) {
    return 'Preço/Concorrente: informe pra quem perdeu (nome do concorrente, Mercado Livre, site...).'
  }
  if ((categoria === 'falta_peca' || categoria === 'prazo_entrega') && (item ?? '').trim().length < 2) {
    return 'Informe qual peça/item faltou (ou atrasou) — é isso que o setor de Compras precisa saber.'
  }
  // Item escolhido da lista do SAP ("CÓDIGO — Nome") ou, só se a gente não
  // compra esse item, "NÃO COMPRAMOS: descrição" (João, 2026-12-02).
  if ((categoria === 'falta_peca' || categoria === 'prazo_entrega') && !itemPerdaValido(item ?? '')) {
    const ruim = itensDoMotivo(item).find((t) => t.startsWith(PREFIXO_NAO_COMPRAMOS.trim()))
    const erroNc = ruim ? erroNaoCompramos(ruim.slice(PREFIXO_NAO_COMPRAMOS.trim().length).trim()) : null
    return erroNc ?? 'Escolha o item na lista do estoque (pode adicionar vários). "Não compramos" só pra item que não existe no SAP.'
  }
  if (categoria !== 'cadastro_errado' && !itensDoMotivo(item).length && textoFalaDeFalta(obs)) {
    return 'Seu texto diz que faltou peça/item. Informe qual item faltou (escolha na lista) — se a perda foi por isso, use a categoria "Falta de peça".'
  }
  if (categoria !== 'cadastro_errado' && itensDoMotivo(item).length && !itemPerdaValido(item ?? '')) {
    return 'Escolha o item na lista do estoque. "Não compramos" só pra item que não existe no SAP, com nome + medida/modelo.'
  }
  // Card duplicado/aberto errado não é perda de venda — basta dizer o que houve.
  if (categoria === 'cadastro_errado') {
    return obs.length >= 15 ? null : 'Explique o que houve com o cadastro (ex: "card duplicado do mesmo cliente").'
  }
  if (obs.length < MIN_CARACTERES_MOTIVO) {
    return `Escreva o motivo detalhado — mínimo ${MIN_CARACTERES_MOTIVO} caracteres (faltam ${MIN_CARACTERES_MOTIVO - obs.length}). Conte o que o cliente disse, com quem fechou, qual item faltou...`
  }
  const norm = normalizar(obs)
  if (norm.split(' ').filter((p) => p.length > 1).length < MIN_PALAVRAS_MOTIVO) {
    return 'Escreva uma frase explicando o motivo, não só palavras soltas.'
  }
  let resto = ` ${norm} `
  for (const f of [...FRASES_VAZIAS].sort((a, b) => b.length - a.length)) resto = resto.split(` ${f} `).join(' ')
  if (resto.replace(/\s+/g, '').length < 25) {
    return 'Só "sem retorno", "não fechou", "orçamento" não explica o motivo. Conte o que aconteceu: o que o cliente disse, quantas vezes tentou contato, com quem fechou...'
  }
  return null
}
