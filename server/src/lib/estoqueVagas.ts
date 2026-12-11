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
import { estoqueMaquinas, estoqueMovimentos, estoqueVagas } from '../db/schema.js'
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

// Põe a máquina na vaga (ou tira, com vagaId null).
export async function definirVaga(p: { maquinaId: number; vagaId: number | null; empresaId: number; userId: number; porte?: 'pequeno' | 'grande'; motivo?: string }) {
  const m = await buscarMaquina(p.maquinaId, p.empresaId)
  const porte = p.porte ?? m.porte
  let destino: string | null = null

  if (p.vagaId != null) {
    if (m.status === 'vendida' || (m.ordem && m.ordem.status !== 'cancelado' && etapaJaSaiu(m.ordem.stage)))
      throw new TRPCError({ code: 'BAD_REQUEST', message: `A máquina ${m.numeroSerie} já saiu do estoque` })
    const vaga = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, p.vagaId), with: { portaPallet: true, maquinas: true } })
    if (!vaga || vaga.portaPallet.empresaId !== p.empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Vaga não encontrada' })
    const ocupa = (x: string) => (x === 'grande' ? vaga.capacidade : 1)
    const usado = vaga.maquinas.filter((x) => x.id !== m.id).reduce((s, x) => s + ocupa(x.porte), 0)
    if (usado + ocupa(porte) > vaga.capacidade) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Essa máquina não cabe nesta vaga' })
    destino = textoVaga(vaga)
  }

  await db
    .update(estoqueMaquinas)
    // updatedAt de máquina vinculada a pedido é a data da venda no Dashboard
    // Odin — guardar/tirar da vaga não pode mexer nela.
    .set({ vagaId: p.vagaId, porte, ...(m.ordemId ? {} : { updatedAt: agoraSqlite() }) })
    .where(eq(estoqueMaquinas.id, m.id))

  if (m.vagaId === p.vagaId) return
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
