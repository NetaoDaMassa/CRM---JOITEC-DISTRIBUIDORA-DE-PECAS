import { z } from 'zod'
import { and, between, eq, isNull, lte, sql } from 'drizzle-orm'
import { router, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { clientes, ordens, sapImportacoes, sapVendasHistorico, users, vendas as vendasTable } from '../db/schema.js'
import { localDoCliente } from '../lib/localBrasil.js'
import { vendasExtras } from './reports.js'

// Relatório "Mapa de clientes" (João, 2026-12-10): onde estão os clientes no
// Brasil — por região, estado e cidade — e quanto cada lugar compra.
// Admin vê a empresa toda; vendedor só a própria carteira.

const entrada = z.object({
  dataInicio: z.string(),
  dataFim: z.string(),
  // Período de comparação (queda/crescimento por cidade).
  antInicio: z.string(),
  antFim: z.string(),
  vendedorId: z.number().optional(),
  regiao: z.enum(['norte', 'nordeste', 'centro_oeste', 'sudeste', 'sul']).optional(),
  grupo: z.enum(['todos', 'carteira', 'banco', 'prospeccao']).default('todos'),
})

const REGIAO_UF: Record<string, string> = {}
for (const [r, ufs] of Object.entries({
  norte: 'AC AM AP PA RO RR TO',
  nordeste: 'AL BA CE MA PB PE PI RN SE',
  centro_oeste: 'DF GO MS MT',
  sudeste: 'ES MG RJ SP',
  sul: 'PR RS SC',
}))
  for (const uf of ufs.split(' ')) REGIAO_UF[uf] = r

type Ctx = { empresaId: number; user: { id: number; role: 'admin' | 'vendor' | 'gestor' } }

// Soma por cliente das vendas do período: Carteira + Pedidos Odin + SAP
// (mesmas fontes dos outros relatórios). Conta pra cidade do cliente, não
// importa quem vendeu.
async function vendasPorCliente(empresaId: number, inicio: string, fim: string) {
  const r = new Map<number, { valor: number; pedidos: number }>()
  const somar = (id: number, valor: number, pedidos: number) => {
    const x = r.get(id) ?? { valor: 0, pedidos: 0 }
    x.valor += valor
    x.pedidos += pedidos
    r.set(id, x)
  }
  const crm = await db
    .select({
      id: vendasTable.clienteId,
      valor: sql<number>`coalesce(sum(${vendasTable.valorFechado}), 0)`.mapWith(Number),
      pedidos: sql<number>`count(*)`.mapWith(Number),
    })
    .from(vendasTable)
    .innerJoin(clientes, eq(clientes.id, vendasTable.clienteId))
    .where(and(eq(clientes.empresaId, empresaId), isNull(vendasTable.deletedAt), between(vendasTable.dataFechamento, `${inicio} 00:00:00`, `${fim} 23:59:59`)))
    .groupBy(vendasTable.clienteId)
  for (const v of crm) somar(v.id, v.valor, v.pedidos)
  for (const v of await vendasExtras({ empresaId, dataInicio: inicio, dataFim: fim })) somar(v.clienteId, v.valor ?? 0, 1)
  return r
}

// Última compra de cada cliente até a data final (YYYY-MM-DD).
async function ultimaCompraPorCliente(empresaId: number, fim: string) {
  const r = new Map<number, string>()
  const add = (linhas: { id: number | null; data: string | null }[]) => {
    for (const l of linhas) {
      if (!l.id || !l.data) continue
      const d = l.data.slice(0, 10)
      if (d > (r.get(l.id) ?? '')) r.set(l.id, d)
    }
  }
  add(
    await db
      .select({ id: vendasTable.clienteId, data: sql<string>`max(${vendasTable.dataFechamento})` })
      .from(vendasTable)
      .innerJoin(clientes, eq(clientes.id, vendasTable.clienteId))
      .where(and(eq(clientes.empresaId, empresaId), isNull(vendasTable.deletedAt), lte(vendasTable.dataFechamento, `${fim} 23:59:59`)))
      .groupBy(vendasTable.clienteId)
  )
  add(
    await db
      .select({ id: sapVendasHistorico.clienteId, data: sql<string>`max(${sapVendasHistorico.dataPedido})` })
      .from(sapVendasHistorico)
      .innerJoin(sapImportacoes, eq(sapImportacoes.id, sapVendasHistorico.importacaoId))
      .where(and(eq(sapVendasHistorico.empresaId, empresaId), eq(sapImportacoes.ativo, true), lte(sapVendasHistorico.dataPedido, fim)))
      .groupBy(sapVendasHistorico.clienteId)
  )
  const diaBr = sql<string>`date(${ordens.createdAt}, '-3 hours')`
  add(
    await db
      .select({ id: ordens.clienteId, data: sql<string>`max(${diaBr})` })
      .from(ordens)
      .where(and(eq(ordens.empresaId, empresaId), sql`${ordens.status} != 'cancelado'`, sql`${diaBr} <= ${fim}`))
      .groupBy(ordens.clienteId)
  )
  return r
}

async function carregar(ctx: Ctx, input: z.infer<typeof entrada>) {
  const filtros = [eq(clientes.empresaId, ctx.empresaId), isNull(clientes.deletedAt)]
  if (ctx.user.role !== 'admin') filtros.push(eq(clientes.vendedorAtualId, ctx.user.id))
  else if (input.vendedorId) filtros.push(eq(clientes.vendedorAtualId, input.vendedorId))
  if (input.grupo === 'carteira') filtros.push(sql`${clientes.vendedorAtualId} is not null and ${clientes.emProspeccao} = 0`)
  if (input.grupo === 'banco') filtros.push(sql`${clientes.vendedorAtualId} is null and ${clientes.emProspeccao} = 0`)
  if (input.grupo === 'prospeccao') filtros.push(eq(clientes.emProspeccao, true))

  const [base, atual, anterior, ultimas] = await Promise.all([
    db
      .select({
        id: clientes.id,
        razaoSocial: clientes.razaoSocial,
        codigo: clientes.codigo,
        estado: clientes.estado,
        cidade: clientes.cidade,
        vendedorId: clientes.vendedorAtualId,
        vendedor: users.name,
        emProspeccao: clientes.emProspeccao,
        ultima: clientes.dataUltimaCompra,
      })
      .from(clientes)
      .leftJoin(users, eq(users.id, clientes.vendedorAtualId))
      .where(and(...filtros)),
    vendasPorCliente(ctx.empresaId, input.dataInicio, input.dataFim),
    vendasPorCliente(ctx.empresaId, input.antInicio, input.antFim),
    ultimaCompraPorCliente(ctx.empresaId, input.dataFim),
  ])

  const linhas = []
  for (const c of base) {
    const local = localDoCliente(c.estado, c.cidade)
    if (input.regiao && (!local.uf || REGIAO_UF[local.uf] !== input.regiao)) continue
    const doCadastro = c.ultima && c.ultima.slice(0, 10) <= input.dataFim ? c.ultima.slice(0, 10) : ''
    const ultima = [doCadastro, ultimas.get(c.id) ?? ''].sort()[1] || null
    const v = atual.get(c.id)
    linhas.push({ ...c, local, ultima, valor: v?.valor ?? 0, pedidos: v?.pedidos ?? 0, valorAnterior: anterior.get(c.id)?.valor ?? 0 })
  }
  return linhas
}

export const mapaClientesRouter = router({
  resumo: protectedProcedure.input(entrada).query(async ({ ctx, input }) => {
    const limite180 = new Date(new Date(`${input.dataFim}T12:00:00Z`).getTime() - 180 * 86400000).toISOString().slice(0, 10)
    type Linha = {
      uf: string | null
      cod: number | null
      nome: string | null
      clientes: number
      carteira: number
      banco: number
      prospeccao: number
      ativos: number
      compraram: number
      pedidos: number
      valor: number
      valorAnterior: number
    }
    const mapa = new Map<string, Linha>()
    for (const c of await carregar(ctx, input)) {
      // Cidade não reconhecida fica numa linha por estado.
      const chave = c.local.cod ? String(c.local.cod) : `uf:${c.local.uf ?? '-'}`
      let l = mapa.get(chave)
      if (!l) {
        l = { uf: c.local.uf, cod: c.local.cod, nome: c.local.cod ? c.local.nome : null, clientes: 0, carteira: 0, banco: 0, prospeccao: 0, ativos: 0, compraram: 0, pedidos: 0, valor: 0, valorAnterior: 0 }
        mapa.set(chave, l)
      }
      l.clientes++
      if (c.emProspeccao) l.prospeccao++
      else if (c.vendedorId) l.carteira++
      else l.banco++
      if (c.ultima && c.ultima >= limite180) l.ativos++
      if (c.pedidos) l.compraram++
      l.pedidos += c.pedidos
      l.valor += c.valor
      l.valorAnterior += c.valorAnterior
    }
    return [...mapa.values()]
  }),

  // Clientes de uma cidade (cod) ou os que ficaram sem cidade reconhecida.
  clientes: protectedProcedure
    .input(entrada.extend({ cod: z.number().nullable() }))
    .query(async ({ ctx, input }) => {
      const linhas = await carregar(ctx, input)
      return linhas
        .filter((c) => c.local.cod === input.cod)
        .map((c) => ({
          id: c.id,
          razaoSocial: c.razaoSocial,
          codigo: c.codigo,
          vendedor: c.vendedor ?? (c.emProspeccao ? 'Prospecção' : 'Banco de Clientes'),
          situacao: c.emProspeccao ? 'Prospecção' : c.vendedorId ? 'Carteira' : 'Banco de Clientes',
          cidade: c.cidade,
          estado: c.estado,
          ultima: c.ultima,
          valor: c.valor,
          pedidos: c.pedidos,
        }))
        .sort((a, b) => b.valor - a.valor || (b.ultima ?? '').localeCompare(a.ultima ?? ''))
    }),
})
