// Porta-pallets × Máquinas em Estoque (Odin Compressores, 2026-12-11).
// A localização da máquina é só `estoqueMaquinas.vagaId`; toda entrada e
// saída de vaga passa por aqui, pra ficar no histórico (estoqueMovimentos).
//
// Vaga: Disponível → Ocupada → Reservada (máquina vinculada a pedido, mas
// ainda no estoque). Ela só volta a Disponível quando a máquina sai de
// verdade: coleta confirmada ou pedido em Rastreio em diante. Liberar já no
// vínculo deixaria duas máquinas no mesmo lugar físico.
import { and, eq, isNotNull } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { db } from '../db/client.js'
import { estoqueCatalogoModelos, estoqueMaquinas, estoqueMovimentos, estoquePecas, estoqueVagas } from '../db/schema.js'
import { agoraSqlite } from './dataBr.js'

const ETAPAS_JA_SAIU = ['rastreio', 'qualidade', 'pos_venda', 'concluido']

// Pedido nessa etapa = máquina já foi embora.
export function etapaJaSaiu(stage: string): boolean {
  return ETAPAS_JA_SAIU.includes(stage)
}

type Lugar = { andar: number; posicao: number; portaPallet: { codigo: string; tipo?: string | null } }
const pad2 = (n: number) => String(n).padStart(2, '0')

// Estante de prateleira (João, 2026-12-16): cada vaga é uma caixa.
export const ehEstante = (v: { portaPallet: { tipo?: string | null } }) => v.portaPallet.tipo === 'estante'

export function textoVaga(v: Lugar): string {
  if (ehEstante(v)) return `Estante ${v.portaPallet.codigo} · Nível ${v.andar} · Caixa ${pad2(v.posicao)}`
  return `${v.portaPallet.codigo} · Andar ${v.andar} · Vaga ${pad2(v.posicao)}`
}

// Texto da posição de uma peça: vaga + pallet (caixa de estante não tem pallet).
export function textoPosicao(v: Lugar, pallet?: number | null): string {
  return ehEstante(v) || pallet == null ? textoVaga(v) : `${textoVaga(v)} · Pallet ${pallet}`
}

// Código curto da localização: A-1-01-P1 (porta-palete, andar, vaga, palete).
export function codigoLocal(v: Lugar, pallet?: number | null): string {
  // Estante: E01-3-C04 = estante, nível, caixa.
  if (ehEstante(v)) return `${v.portaPallet.codigo}-${v.andar}-C${pad2(v.posicao)}`
  // Porta-pallet do SAP (Joitec): PP01-01-01 = porta-pallet, posição, altura.
  if (/^PP\d+$/.test(v.portaPallet.codigo)) return `${v.portaPallet.codigo}-${pad2(v.posicao)}-${pad2(v.andar)}${pallet ? `-P${pallet}` : ''}`
  return `${v.portaPallet.codigo}-${v.andar}-${pad2(v.posicao)}${pallet ? `-P${pallet}` : ''}`
}

async function buscarMaquina(id: number, empresaId: number) {
  const m = await db.query.estoqueMaquinas.findFirst({
    where: and(eq(estoqueMaquinas.id, id), eq(estoqueMaquinas.empresaId, empresaId)),
    with: { vaga: { with: { portaPallet: true } }, ordem: { columns: { id: true, stage: true, status: true } } },
  })
  if (!m) throw new TRPCError({ code: 'NOT_FOUND', message: 'Máquina não encontrada' })
  return m
}

// ── Pallets (João, 2026-12-14) ────────────────────────────────────────
// Cada vaga tem `capacidade` pallets (2). Máquina grande ocupa a vaga
// inteira; pequena fica num pallet, e um pallet leva até `porPallet`
// máquinas do modelo (Catálogo de Modelos; sem cadastro = 1). Modelos
// diferentes no mesmo pallet somam a fração de cada um (1/3 + 1/3 ...).
export const normModelo = (s?: string | null) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

export async function mapaPorPallet(empresaId: number): Promise<Map<string, number>> {
  const cat = await db.query.estoqueCatalogoModelos.findMany({
    where: eq(estoqueCatalogoModelos.empresaId, empresaId),
    columns: { modelo: true, porPallet: true },
  })
  return new Map(cat.map((c) => [normModelo(c.modelo), Math.max(1, c.porPallet)]))
}

export function porPalletDe(mapa: Map<string, number>, modelo: string | null | undefined): number {
  return mapa.get(normModelo(modelo)) ?? 1
}

type NaVaga = { id: number; porte: string; pallet: number | null; modelo: string | null }

// Quanto de cada pallet está usado (0 a 1), sem contar a máquina `ignorar`.
export function usoPallets(capacidade: number, maquinas: NaVaga[], mapa: Map<string, number>, ignorar?: number): number[] {
  const uso = Array.from({ length: capacidade }, () => 0)
  for (const x of maquinas) {
    if (x.id === ignorar) continue
    if (x.porte === 'grande') {
      for (let i = 0; i < capacidade; i++) uso[i] = 1
      continue
    }
    const i = Math.min(Math.max((x.pallet ?? 1) - 1, 0), capacidade - 1)
    uso[i] += 1 / porPalletDe(mapa, x.modelo)
  }
  return uso
}

// Põe a máquina na vaga (ou tira, com vagaId null).
export async function definirVaga(p: { maquinaId: number; vagaId: number | null; empresaId: number; userId: number; porte?: 'pequeno' | 'medio' | 'grande'; pallet?: number | null; motivo?: string; pedidoId?: number }) {
  const m = await buscarMaquina(p.maquinaId, p.empresaId)
  const porte = p.porte ?? m.porte
  let destino: string | null = null
  let pallet: number | null = null

  if (p.vagaId != null) {
    if (m.status === 'vendida' || (m.ordem && m.ordem.status !== 'cancelado' && etapaJaSaiu(m.ordem.stage)))
      throw new TRPCError({ code: 'BAD_REQUEST', message: `A máquina ${m.numeroSerie} já saiu do estoque` })
    const vaga = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, p.vagaId), with: { portaPallet: true, maquinas: true, pecas: { columns: { id: true, pallet: true } } } })
    if (!vaga || vaga.portaPallet.empresaId !== p.empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Vaga não encontrada' })
    if (ehEstante(vaga)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Estante é para itens pequenos — máquina vai no porta-pallet' })
    // Regras (João, 2026-12-14): grande = vaga inteira (os 2 paletes);
    // média = 1 palete inteiro; pequena (secadores etc.) = quantas couberem
    // no palete, sem limite fixo, desde que não tenha média/grande nele.
    const outras = vaga.maquinas.filter((x) => x.id !== m.id)
    const noPallet = (i: number) => outras.filter((x) => x.porte !== 'grande' && (x.pallet ?? 1) === i)
    const temGrande = outras.some((x) => x.porte === 'grande')
    // Palete com peça (Odin Compressores, 2026-12-17) não recebe máquina.
    const temPeca = (i: number) => vaga.pecas.some((x) => (x.pallet ?? 1) === i)
    const cabe = (i: number) => !temGrande && !temPeca(i) && (porte === 'medio' ? noPallet(i).length === 0 : noPallet(i).every((x) => x.porte === 'pequeno'))
    if (porte === 'grande') {
      if (outras.length > 0 || vaga.pecas.length > 0) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Máquina grande precisa da vaga inteira livre (os 2 paletes)' })
      pallet = null
    } else if (p.pallet != null) {
      if (p.pallet < 1 || p.pallet > vaga.capacidade) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Palete inválido' })
      if (!cabe(p.pallet)) throw new TRPCError({ code: 'BAD_REQUEST', message: temPeca(p.pallet) ? `O palete ${p.pallet} tem peças — máquina vai em palete sem peça` : temGrande ? 'Essa vaga tem uma máquina grande ocupando os 2 paletes' : porte === 'medio' ? `O palete ${p.pallet} já tem produto — máquina média precisa do palete vazio` : `O palete ${p.pallet} já está ocupado por uma máquina média` })
      pallet = p.pallet
    } else {
      const livre = Array.from({ length: vaga.capacidade }, (_, i) => i + 1).find(cabe)
      if (livre == null) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Essa máquina não cabe nesta vaga' })
      pallet = livre
    }
    destino = `${codigoLocal(vaga, pallet)} (${textoVaga(vaga)}${pallet ? ` · Palete ${pallet}` : ' · vaga inteira'})`
  }

  await db
    .update(estoqueMaquinas)
    // updatedAt de máquina vinculada a pedido é a data da venda no Dashboard
    // Odin — guardar/tirar da vaga não pode mexer nela.
    .set({ vagaId: p.vagaId, porte, pallet, ...(m.ordemId ? {} : { updatedAt: agoraSqlite() }) })
    .where(eq(estoqueMaquinas.id, m.id))

  if (m.vagaId === p.vagaId && (m.pallet ?? null) === pallet) return
  const base = { empresaId: p.empresaId, maquinaId: m.id, numeroSerie: m.numeroSerie, ordemId: m.ordemId, userId: p.userId, quantidade: 1, pedidoId: p.pedidoId ?? null }
  if (m.vaga) await db.insert(estoqueMovimentos).values({ ...base, tipo: 'saida', local: textoVaga(m.vaga), motivo: p.motivo ?? (destino ? `Mudou para ${destino}` : 'Tirada da vaga') })
  if (destino) await db.insert(estoqueMovimentos).values({ ...base, tipo: 'entrada', local: destino, motivo: m.vaga ? `Veio de ${textoVaga(m.vaga)}` : null })
}

// Pedido saiu (coleta confirmada / Rastreio em diante): libera as vagas.
// Nunca derruba a ação do pedido.
export async function liberarVagasDoPedido(ordemId: number, empresaId: number, userId: number): Promise<void> {
  try {
    const lista = await db.query.estoqueMaquinas.findMany({
      where: and(eq(estoqueMaquinas.empresaId, empresaId), eq(estoqueMaquinas.ordemId, ordemId), isNotNull(estoqueMaquinas.vagaId)),
      columns: { id: true },
    })
    for (const m of lista) await definirVaga({ maquinaId: m.id, vagaId: null, empresaId, userId, motivo: `Saiu no pedido #${ordemId}` })
  } catch (e) {
    console.error('[estoque] liberar vagas do pedido', ordemId, e)
  }
}

// Marca no histórico o vínculo (ou a volta) com o pedido, se ela tem vaga.
export async function anotarVinculoPedido(maquinaId: number, empresaId: number, ordemId: number | null, userId: number): Promise<void> {
  const m = await buscarMaquina(maquinaId, empresaId)
  if (!m.vaga || m.ordemId === ordemId) return
  await db.insert(estoqueMovimentos).values({
    empresaId, maquinaId, numeroSerie: m.numeroSerie, userId, ordemId: ordemId ?? m.ordemId, local: textoVaga(m.vaga),
    tipo: ordemId ? 'reservada' : 'desvinculada',
    motivo: ordemId ? `Vinculada ao pedido #${ordemId}` : `Saiu do pedido #${m.ordemId} e voltou a ficar disponível`,
  })
}

// ── Peças (Joitec e Odin Tubos, João 2026-12-14) ───────────────────────
// Mesma vaga/pallet das máquinas, mas na vaga vai um item do SAP com a
// quantidade. "Cabem por pallet" do item fica no mesmo Catálogo (modelo =
// código do item); sem cadastro = 1 (o item ocupa o pallet inteiro).
async function vagaDaEmpresa(vagaId: number, empresaId: number) {
  const vaga = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, vagaId), with: { portaPallet: true, pecas: true, maquinas: { columns: { id: true, porte: true, pallet: true } } } })
  if (!vaga || vaga.portaPallet.empresaId !== empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Vaga não encontrada' })
  return vaga
}

const pecaComoNaVaga = (p: { id: number; pallet: number; itemCodigo: string }): NaVaga => ({ id: p.id, porte: 'pequeno', pallet: p.pallet, modelo: p.itemCodigo })

export async function guardarPeca(p: { empresaId: number; userId: number; vagaId: number; itemCodigo: string; itemNome: string | null; quantidade: number | null; pallet?: number | null; observacoes?: string | null; motivo?: string | null; pecaId?: number; pedidoId?: number }) {
  const vaga = await vagaDaEmpresa(p.vagaId, p.empresaId)
  const mapa = await mapaPorPallet(p.empresaId)
  const uso = usoPallets(vaga.capacidade, vaga.pecas.map(pecaComoNaVaga), mapa, p.pecaId)
  // Palete com máquina (Odin Compressores) não recebe peça; grande ocupa a vaga.
  for (const m of vaga.maquinas) {
    if (m.porte === 'grande') uso.fill(1)
    else uso[Math.min(Math.max((m.pallet ?? 1) - 1, 0), vaga.capacidade - 1)] = 1
  }
  const fatia = 1 / porPalletDe(mapa, p.itemCodigo)
  const cabe = (i: number) => uso[i] + fatia <= 1 + 1e-6
  let pallet: number
  if (ehEstante(vaga)) {
    // Caixa de estante: um lugar só, sem conta de "cabe por pallet" — o
    // almoxarife sabe se cabe; pode misturar itens na mesma caixa.
    pallet = 1
  } else if (p.pallet != null) {
    if (p.pallet < 1 || p.pallet > vaga.capacidade) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pallet inválido' })
    if (!cabe(p.pallet - 1)) throw new TRPCError({ code: 'BAD_REQUEST', message: `O pallet ${p.pallet} dessa vaga não tem espaço para esse item` })
    pallet = p.pallet
  } else {
    const livre = uso.findIndex((_, i) => cabe(i))
    if (livre < 0) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse item não cabe nesta vaga' })
    pallet = livre + 1
  }
  const local = textoPosicao(vaga, pallet)
  let id = p.pecaId
  if (id) {
    await db.update(estoquePecas).set({ vagaId: vaga.id, pallet, updatedAt: agoraSqlite() }).where(and(eq(estoquePecas.id, id), eq(estoquePecas.empresaId, p.empresaId)))
  } else {
    const r = await db.insert(estoquePecas).values({ empresaId: p.empresaId, vagaId: vaga.id, pallet, itemCodigo: p.itemCodigo, itemNome: p.itemNome, quantidade: p.quantidade, observacoes: p.observacoes ?? null, criadoPor: p.userId })
    id = Number(r.lastInsertRowid)
  }
  const qtd = p.quantidade != null ? ` (${p.quantidade} un.)` : ''
  await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: p.itemCodigo, userId: p.userId, tipo: 'entrada', local, motivo: p.motivo ?? (qtd ? `Guardado${qtd}` : null), quantidade: p.quantidade, pedidoId: p.pedidoId ?? null })
  return { id, pallet }
}

async function buscarPeca(id: number, empresaId: number) {
  const peca = await db.query.estoquePecas.findFirst({ where: and(eq(estoquePecas.id, id), eq(estoquePecas.empresaId, empresaId)), with: { vaga: { with: { portaPallet: true } } } })
  if (!peca) throw new TRPCError({ code: 'NOT_FOUND', message: 'Item não encontrado na vaga' })
  return peca
}

export async function tirarPeca(p: { id: number; empresaId: number; userId: number; motivo?: string; pedidoId?: number }) {
  const peca = await buscarPeca(p.id, p.empresaId)
  await db.delete(estoquePecas).where(eq(estoquePecas.id, peca.id))
  const qtd = peca.quantidade != null ? ` (${peca.quantidade} un.)` : ''
  await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: peca.itemCodigo, userId: p.userId, tipo: 'saida', local: textoPosicao(peca.vaga, peca.pallet), motivo: p.motivo ?? `Tirado da vaga${qtd}`, quantidade: peca.quantidade, pedidoId: p.pedidoId ?? null })
}

export async function moverPeca(p: { id: number; empresaId: number; userId: number; vagaId: number; pallet?: number | null; pedidoId?: number }) {
  const peca = await buscarPeca(p.id, p.empresaId)
  const de = textoPosicao(peca.vaga, peca.pallet)
  // Saída antes da entrada no histórico; se não couber no destino, desfaz.
  const [saida] = await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: peca.itemCodigo, userId: p.userId, tipo: 'saida', local: de, motivo: 'Mudou de lugar', quantidade: peca.quantidade, pedidoId: p.pedidoId ?? null }).returning({ id: estoqueMovimentos.id })
  try {
    return await guardarPeca({ empresaId: p.empresaId, userId: p.userId, vagaId: p.vagaId, pallet: p.pallet, itemCodigo: peca.itemCodigo, itemNome: peca.itemNome, quantidade: peca.quantidade, pecaId: peca.id, motivo: `Veio de ${de}`, pedidoId: p.pedidoId })
  } catch (e) {
    await db.delete(estoqueMovimentos).where(eq(estoqueMovimentos.id, saida.id))
    throw e
  }
}

// ── Parte da quantidade (pedido de mudança, João 2026-12-14) ───────────
// Tira só `quantidade` de uma posição (o resto fica). Se for tudo, tira.
export async function retirarParteDaPeca(p: { id: number; empresaId: number; userId: number; quantidade: number | null; motivo?: string; pedidoId?: number }) {
  const peca = await buscarPeca(p.id, p.empresaId)
  if (p.quantidade == null || peca.quantidade == null || p.quantidade >= peca.quantidade - 1e-9) return tirarPeca({ id: peca.id, empresaId: p.empresaId, userId: p.userId, motivo: p.motivo, pedidoId: p.pedidoId })
  const resto = Math.round((peca.quantidade - p.quantidade) * 1000) / 1000
  await db.update(estoquePecas).set({ quantidade: resto, updatedAt: agoraSqlite() }).where(eq(estoquePecas.id, peca.id))
  await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: peca.itemCodigo, userId: p.userId, tipo: 'saida', local: textoPosicao(peca.vaga, peca.pallet), motivo: p.motivo ?? `Tirado ${p.quantidade} un. (ficaram ${resto})`, quantidade: p.quantidade, pedidoId: p.pedidoId ?? null })
}

// Move `quantidade` (ou tudo) de uma posição pra outra. Se o mesmo item já
// está no palete de destino, soma lá em vez de abrir outra posição.
export async function moverParteDaPeca(p: { id: number; empresaId: number; userId: number; vagaId: number; pallet?: number | null; quantidade: number | null; pedidoId?: number }) {
  const peca = await buscarPeca(p.id, p.empresaId)
  const tudo = p.quantidade == null || peca.quantidade == null || p.quantidade >= peca.quantidade - 1e-9
  const qtd = tudo ? peca.quantidade : p.quantidade!
  const de = textoPosicao(peca.vaga, peca.pallet)
  const destinoVaga = await vagaDaEmpresa(p.vagaId, p.empresaId)
  const palletDestino = ehEstante(destinoVaga) ? 1 : p.pallet
  const ja = palletDestino != null
    ? await db.query.estoquePecas.findFirst({ where: and(eq(estoquePecas.empresaId, p.empresaId), eq(estoquePecas.vagaId, p.vagaId), eq(estoquePecas.pallet, palletDestino), eq(estoquePecas.itemCodigo, peca.itemCodigo)), with: { vaga: { with: { portaPallet: true } } } })
    : null
  if (ja && ja.id === peca.id) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Origem e destino são o mesmo lugar' })
  if (ja) {
    // Junta com o que já está lá.
    if (tudo) await db.delete(estoquePecas).where(eq(estoquePecas.id, peca.id))
    else await db.update(estoquePecas).set({ quantidade: Math.round((peca.quantidade! - qtd!) * 1000) / 1000, updatedAt: agoraSqlite() }).where(eq(estoquePecas.id, peca.id))
    await db.update(estoquePecas).set({ quantidade: ja.quantidade != null && qtd != null ? Math.round((ja.quantidade + qtd) * 1000) / 1000 : ja.quantidade, updatedAt: agoraSqlite() }).where(eq(estoquePecas.id, ja.id))
    const para = textoPosicao(ja.vaga, ja.pallet)
    await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: peca.itemCodigo, userId: p.userId, tipo: 'saida', local: de, motivo: `Mudou para ${para}`, quantidade: qtd, pedidoId: p.pedidoId ?? null })
    await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: peca.itemCodigo, userId: p.userId, tipo: 'entrada', local: para, motivo: `Veio de ${de} (juntou com o que já estava)`, quantidade: qtd, pedidoId: p.pedidoId ?? null })
    return { pallet: ja.pallet }
  }
  if (tudo) return moverPeca({ id: peca.id, empresaId: p.empresaId, userId: p.userId, vagaId: p.vagaId, pallet: p.pallet, pedidoId: p.pedidoId })
  // Parte: guarda a parte no destino (checa espaço) e só então baixa a origem.
  const r = await guardarPeca({ empresaId: p.empresaId, userId: p.userId, vagaId: p.vagaId, pallet: p.pallet, itemCodigo: peca.itemCodigo, itemNome: peca.itemNome, quantidade: qtd, motivo: `Veio de ${de}`, pedidoId: p.pedidoId })
  const resto = Math.round((peca.quantidade! - qtd!) * 1000) / 1000
  await db.update(estoquePecas).set({ quantidade: resto, updatedAt: agoraSqlite() }).where(eq(estoquePecas.id, peca.id))
  await db.insert(estoqueMovimentos).values({ empresaId: p.empresaId, numeroSerie: peca.itemCodigo, userId: p.userId, tipo: 'saida', local: de, motivo: `Mudou ${qtd} un. (ficaram ${resto})`, quantidade: qtd, pedidoId: p.pedidoId ?? null })
  return r
}
