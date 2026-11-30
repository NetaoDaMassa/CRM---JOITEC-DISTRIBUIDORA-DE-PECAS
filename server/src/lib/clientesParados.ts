import { and, eq, isNull, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { clientes, funilMensal } from '../db/schema.js'
import { mesReferenciaAtual } from './dataBr.js'

// Cliente "parado": o último card dele ficou em "Consumidor Final / Repassado".
// O reset mensal (lib/resetMensal.ts, ETAPAS_TERMINAIS_SEM_CARD) não cria card
// novo pra esses, então ele some do Kanban pra sempre, mesmo continuando na
// carteira do vendedor. Caso real: C011671 da Evelin, repassado em out/26
// (João, 2026-11-30: "acho bom criar um botão" pra trazer de volta).
// Faturamento / Consumidor Final da loja ficam de fora de propósito: são da
// Compretec Loja Física e ficam parados por regra do balcão.
const ETAPA_PARADA = 'consumidor_final'

export interface ClienteParado {
  clienteId: number
  razaoSocial: string
  codigo: string | null
  vendedorId: number
  vendedorNome: string | null
  mesParado: string
  empresaRepasse: string | null
  dataRepasse: string | null
}

export async function listarClientesParados(empresaId: number, vendedorId?: number, clienteId?: number): Promise<ClienteParado[]> {
  const mesAtual = mesReferenciaAtual()
  const linhas = await db.all<{
    cliente_id: number
    razao_social: string
    codigo: string | null
    vendedor_id: number
    vendedor_nome: string | null
    mes: string
    empresa_repasse: string | null
    data_repasse: string | null
  }>(sql`
    select c.id cliente_id, c.razao_social, c.codigo, c.vendedor_atual_id vendedor_id, u.name vendedor_nome, m.mes,
      (select f.empresa_repasse from funil_mensal f where f.cliente_id = c.id and f.mes_referencia = m.mes and f.deleted_at is null order by f.id desc limit 1) empresa_repasse,
      (select f.data_entrada_etapa from funil_mensal f where f.cliente_id = c.id and f.mes_referencia = m.mes and f.deleted_at is null order by f.id desc limit 1) data_repasse
    from clientes c
    join (select cliente_id, max(mes_referencia) mes from funil_mensal where deleted_at is null group by cliente_id) m on m.cliente_id = c.id
    left join users u on u.id = c.vendedor_atual_id
    where c.empresa_id = ${empresaId}
      and c.deleted_at is null
      and c.vendedor_atual_id is not null
      and c.em_prospeccao = 0
      and m.mes < ${mesAtual}
      and not exists (
        select 1 from funil_mensal f
        where f.cliente_id = c.id and f.mes_referencia = m.mes and f.deleted_at is null and f.etapa <> ${ETAPA_PARADA}
      )
      ${vendedorId ? sql`and c.vendedor_atual_id = ${vendedorId}` : sql``}
      ${clienteId ? sql`and c.id = ${clienteId}` : sql``}
    order by m.mes desc, c.razao_social
  `)
  return linhas.map((l) => ({
    clienteId: Number(l.cliente_id),
    razaoSocial: l.razao_social,
    codigo: l.codigo,
    vendedorId: Number(l.vendedor_id),
    vendedorNome: l.vendedor_nome,
    mesParado: l.mes,
    empresaRepasse: l.empresa_repasse,
    dataRepasse: l.data_repasse,
  }))
}

// Cria o card do mês atual em "Novo" na carteira do vendedor atual. Daí pra
// frente o reset mensal leva ele normalmente.
export async function voltarClienteParadoParaCarteira(empresaId: number, clienteId: number): Promise<{ funilMensalId: number; vendedorId: number }> {
  const [parado] = await listarClientesParados(empresaId, undefined, clienteId)
  if (!parado) {
    const cl = await db.query.clientes.findFirst({ where: and(eq(clientes.id, clienteId), eq(clientes.empresaId, empresaId)) })
    if (!cl || cl.deletedAt) throw new Error('Cliente não encontrado')
    const card = await db.query.funilMensal.findFirst({
      where: and(eq(funilMensal.clienteId, clienteId), eq(funilMensal.mesReferencia, mesReferenciaAtual()), isNull(funilMensal.deletedAt)),
    })
    if (card) throw new Error('Este cliente já está no Kanban deste mês')
    throw new Error('Este cliente não está parado em Consumidor Final')
  }
  const [r] = await db
    .insert(funilMensal)
    .values({ clienteId, vendedorId: parado.vendedorId, mesReferencia: mesReferenciaAtual(), etapa: 'novo' })
    .returning({ id: funilMensal.id })
  return { funilMensalId: r.id, vendedorId: parado.vendedorId }
}
