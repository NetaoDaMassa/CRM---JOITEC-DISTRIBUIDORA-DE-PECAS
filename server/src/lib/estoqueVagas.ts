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
import { estoqueCatalogoModelos, estoqueMaquinas, estoqueMovimentos, estoqueVagas } from '../db/schema.js'
import { agoraSqlite } from './dataBr.js'

const ETAPAS_JA_SAIU = ['rastreio', 'qualidade', 'pos_venda', 'concluido']

// Pedido nessa etapa = máquina já foi embora.
export function etapaJaSaiu(stage: string): boolean {
  return ETAPAS_JA_SAIU.includes(stage)
}

export function textoVaga(v: { andar: number; posicao: number; portaPallet: { codigo: string } }): string {
  return `${v.portaPallet.codigo} · Andar ${v.andar} · Vaga ${v.posicao}`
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
export async function definirVaga(p: { maquinaId: number; vagaId: number | null; empresaId: number; userId: number; porte?: 'pequeno' | 'grande'; pallet?: number | null; motivo?: string }) {
  const m = await buscarMaquina(p.maquinaId, p.empresaId)
  const porte = p.porte ?? m.porte
  let destino: string | null = null
  let pallet: number | null = null

  if (p.vagaId != null) {
    if (m.status === 'vendida' || (m.ordem && m.ordem.status !== 'cancelado' && etapaJaSaiu(m.ordem.stage)))
      throw new TRPCError({ code: 'BAD_REQUEST', message: `A máquina ${m.numeroSerie} já saiu do estoque` })
    const vaga = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, p.vagaId), with: { portaPallet: true, maquinas: true } })
    if (!vaga || vaga.portaPallet.empresaId !== p.empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Vaga não encontrada' })
    const mapa = await mapaPorPallet(p.empresaId)
    const uso = usoPallets(vaga.capacidade, vaga.maquinas, mapa, m.id)
    const EPS = 1e-6
    if (porte === 'grande') {
      if (uso.some((u) => u > EPS)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Máquina grande precisa da vaga inteira livre' })
      pallet = null
    } else {
      const fatia = 1 / porPalletDe(mapa, m.modelo)
      const cabe = (i: number) => uso[i] + fatia <= 1 + EPS
      if (p.pallet != null) {
        if (p.pallet < 1 || p.pallet > vaga.capacidade) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pallet inválido' })
        if (!cabe(p.pallet - 1)) throw new TRPCError({ code: 'BAD_REQUEST', message: `O pallet ${p.pallet} dessa vaga não tem espaço para essa máquina` })
        pallet = p.pallet
      } else {
        const livre = uso.findIndex((_, i) => cabe(i))
        if (livre < 0) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Essa máquina não cabe nesta vaga' })
        pallet = livre + 1
      }
    }
    destino = textoVaga(vaga) + (pallet ? ` · Pallet ${pallet}` : '')
  }

  await db
    .update(estoqueMaquinas)
    // updatedAt de máquina vinculada a pedido é a data da venda no Dashboard
    // Odin — guardar/tirar da vaga não pode mexer nela.
    .set({ vagaId: p.vagaId, porte, pallet, ...(m.ordemId ? {} : { updatedAt: agoraSqlite() }) })
    .where(eq(estoqueMaquinas.id, m.id))

  if (m.vagaId === p.vagaId && (m.pallet ?? null) === pallet) return
  const base = { empresaId: p.empresaId, maquinaId: m.id, numeroSerie: m.numeroSerie, ordemId: m.ordemId, userId: p.userId }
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
