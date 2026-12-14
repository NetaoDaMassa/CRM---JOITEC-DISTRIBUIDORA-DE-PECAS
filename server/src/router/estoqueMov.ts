// Almoxarifado — ficha do item, pedido de mudança e relatórios (João,
// 2026-12-14). Vale pras 3 empresas: Odin Compressores (máquinas) e
// Joitec/Odin Tubos (peças do SAP).
//
// Pedido de mudança = registro de tudo que muda de lugar: alguém pede
// (mover X un. de A pra B, ou retirar), fica "pendente" até quem fez marcar
// "feito" — aí o sistema muda de verdade e grava no histórico com o nº do
// pedido. "Já fiz" cria e conclui na hora.
import { z } from 'zod'
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { TRPCError } from '@trpc/server'
import { router, adminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { estoqueMaquinas, estoqueMovimentos, estoquePecas, estoquePedidosMudanca, estoquePortaPallets, estoqueVagas, sapEstoqueItens, users } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'
import { codigoLocal, definirVaga, etapaJaSaiu, mapaPorPallet, moverParteDaPeca, porPalletDe, retirarParteDaPeca, textoVaga, usoPallets } from '../lib/estoqueVagas.js'
import { assertEmpresaEstoque } from './estoque.js'

const criador = alias(users, 'criador')
const executor = alias(users, 'executor')
const r3 = (n: number) => Math.round(n * 1000) / 1000

// Data BR (YYYY-MM-DD) → limite em UTC no formato do SQLite.
function utcDoDiaBr(dia: string, somarDias = 0): string {
  const d = new Date(`${dia}T03:00:00Z`)
  d.setUTCDate(d.getUTCDate() + somarDias)
  return d.toISOString().slice(0, 19).replace('T', ' ')
}
const horasEntre = (a: string, b: string) => (new Date(b.replace(' ', 'T') + 'Z').getTime() - new Date(a.replace(' ', 'T') + 'Z').getTime()) / 3_600_000
const diasDesde = (iso: string) => Math.floor(horasEntre(iso, agoraSqlite()) / 24)

async function vagaDestino(vagaId: number, empresaId: number) {
  const v = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, vagaId), with: { portaPallet: true } })
  if (!v || v.portaPallet.empresaId !== empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Vaga de destino não encontrada' })
  return v
}

// Faz a mudança do pedido (chamado ao marcar "feito").
async function executar(pedidoId: number, empresaId: number, userId: number) {
  const p = await db.query.estoquePedidosMudanca.findFirst({ where: and(eq(estoquePedidosMudanca.id, pedidoId), eq(estoquePedidosMudanca.empresaId, empresaId)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Pedido não encontrado' })
  if (p.status !== 'pendente') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse pedido já foi concluído ou cancelado' })
  const motivo = `Pedido de mudança #${p.id}${p.motivo ? ` — ${p.motivo}` : ''}`
  if (p.maquinaId) {
    await definirVaga({ maquinaId: p.maquinaId, vagaId: p.tipo === 'retirar' ? null : p.destinoVagaId, pallet: p.destinoPallet, empresaId, userId, motivo: p.tipo === 'retirar' ? motivo : undefined, pedidoId: p.id })
  } else {
    if (!p.pecaId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pedido sem posição de origem' })
    const existe = await db.query.estoquePecas.findFirst({ where: and(eq(estoquePecas.id, p.pecaId), eq(estoquePecas.empresaId, empresaId)) })
    if (!existe) throw new TRPCError({ code: 'BAD_REQUEST', message: 'O item não está mais nessa posição de origem — cancele o pedido ou faça outro' })
    if (p.tipo === 'retirar') await retirarParteDaPeca({ id: p.pecaId, empresaId, userId, quantidade: p.quantidade, motivo, pedidoId: p.id })
    else await moverParteDaPeca({ id: p.pecaId, empresaId, userId, vagaId: p.destinoVagaId!, pallet: p.destinoPallet, quantidade: p.quantidade, pedidoId: p.id })
  }
  await db.update(estoquePedidosMudanca).set({ status: 'feito', feitoPor: userId, feitoEm: agoraSqlite() }).where(eq(estoquePedidosMudanca.id, p.id))
}

function listarPedidos(where: ReturnType<typeof and>) {
  return db
    .select({
      id: estoquePedidosMudanca.id, tipo: estoquePedidosMudanca.tipo, itemCodigo: estoquePedidosMudanca.itemCodigo, itemNome: estoquePedidosMudanca.itemNome,
      maquinaId: estoquePedidosMudanca.maquinaId, pecaId: estoquePedidosMudanca.pecaId, origem: estoquePedidosMudanca.origem, destino: estoquePedidosMudanca.destino,
      quantidade: estoquePedidosMudanca.quantidade, motivo: estoquePedidosMudanca.motivo, status: estoquePedidosMudanca.status, createdAt: estoquePedidosMudanca.createdAt,
      feitoEm: estoquePedidosMudanca.feitoEm, obsExecucao: estoquePedidosMudanca.obsExecucao, criadoPorNome: criador.name, feitoPorNome: executor.name,
    })
    .from(estoquePedidosMudanca)
    .leftJoin(criador, eq(criador.id, estoquePedidosMudanca.criadoPor))
    .leftJoin(executor, eq(executor.id, estoquePedidosMudanca.feitoPor))
    .where(where)
    .orderBy(desc(estoquePedidosMudanca.id))
}

function historico(where: ReturnType<typeof and>) {
  return db
    .select({ id: estoqueMovimentos.id, tipo: estoqueMovimentos.tipo, local: estoqueMovimentos.local, motivo: estoqueMovimentos.motivo, quantidade: estoqueMovimentos.quantidade, pedidoId: estoqueMovimentos.pedidoId, createdAt: estoqueMovimentos.createdAt, quem: users.name })
    .from(estoqueMovimentos)
    .leftJoin(users, eq(users.id, estoqueMovimentos.userId))
    .where(where)
    .orderBy(desc(estoqueMovimentos.id))
}

export const estoqueMovRouter = router({
  // Ficha do item (peça): quanto o SAP tem, como está dividido nas posições,
  // por onde passou e os pedidos de mudança dele.
  fichaPeca: adminProcedure.input(z.object({ itemCodigo: z.string().min(1) })).query(async ({ ctx, input }) => {
    const { filial } = await assertEmpresaEstoque(ctx.empresaId)
    const [sap, posicoes, hist, pedidos] = await Promise.all([
      filial != null ? db.query.sapEstoqueItens.findFirst({ where: and(eq(sapEstoqueItens.filial, filial), eq(sapEstoqueItens.itemCodigo, input.itemCodigo)) }) : null,
      db.query.estoquePecas.findMany({ where: and(eq(estoquePecas.empresaId, ctx.empresaId), eq(estoquePecas.itemCodigo, input.itemCodigo)), with: { vaga: { with: { portaPallet: true } } } }),
      historico(and(eq(estoqueMovimentos.numeroSerie, input.itemCodigo), eq(estoqueMovimentos.empresaId, ctx.empresaId))),
      listarPedidos(and(eq(estoquePedidosMudanca.empresaId, ctx.empresaId), eq(estoquePedidosMudanca.itemCodigo, input.itemCodigo))),
    ])
    const guardado = r3(posicoes.reduce((s, p) => s + (p.quantidade ?? 0), 0))
    const semQtd = posicoes.some((p) => p.quantidade == null)
    const sapQtd = sap?.quantidade ?? 0
    return {
      itemCodigo: input.itemCodigo, itemNome: sap?.itemNome ?? posicoes[0]?.itemNome ?? null, sap: sapQtd, disponivel: sap?.disponivel ?? 0, guardado, semQtd,
      falta: semQtd ? 0 : Math.max(0, r3(sapQtd - guardado)), aMais: semQtd ? 0 : Math.max(0, r3(guardado - sapQtd)),
      posicoes: posicoes
        .map((p) => ({ id: p.id, vagaId: p.vagaId, rackId: p.vaga.portaPallet.id, pallet: p.pallet, codigo: codigoLocal(p.vaga, p.pallet), local: `${textoVaga(p.vaga)} · Pallet ${p.pallet}`, quantidade: p.quantidade, desde: p.createdAt, atualizado: p.updatedAt, dias: diasDesde(p.updatedAt) }))
        .sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })),
      historico: hist, pedidos,
    }
  }),

  fichaMaquina: adminProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const m = await db.query.estoqueMaquinas.findFirst({ where: and(eq(estoqueMaquinas.id, input.id), eq(estoqueMaquinas.empresaId, ctx.empresaId)), with: { vaga: { with: { portaPallet: true } }, ordem: { columns: { id: true, stage: true, status: true } } } })
    if (!m) throw new TRPCError({ code: 'NOT_FOUND', message: 'Máquina não encontrada' })
    const [hist, pedidos] = await Promise.all([
      historico(and(eq(estoqueMovimentos.maquinaId, m.id), eq(estoqueMovimentos.empresaId, ctx.empresaId))),
      listarPedidos(and(eq(estoquePedidosMudanca.empresaId, ctx.empresaId), eq(estoquePedidosMudanca.maquinaId, m.id))),
    ])
    const entrou = hist.find((h) => h.tipo === 'entrada')?.createdAt ?? null
    return {
      id: m.id, numeroSerie: m.numeroSerie, modelo: m.modelo, porte: m.porte, status: m.status, container: m.container, voltagem: m.voltagem, pressaoBar: m.pressaoBar,
      ordem: m.ordem, vagaId: m.vagaId, pallet: m.pallet,
      codigo: m.vaga ? codigoLocal(m.vaga, m.pallet) : null, local: m.vaga ? textoVaga(m.vaga) + (m.pallet ? ` · Palete ${m.pallet}` : ' · vaga inteira') : null,
      naPosicaoDesde: m.vaga ? entrou : null, dias: m.vaga && entrou ? diasDesde(entrou) : null, historico: hist, pedidos,
    }
  }),

  pedidos: adminProcedure.input(z.object({ status: z.enum(['pendente', 'feito', 'cancelado', 'todos']).default('pendente') })).query(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const lista = await listarPedidos(and(eq(estoquePedidosMudanca.empresaId, ctx.empresaId), input.status === 'todos' ? undefined : eq(estoquePedidosMudanca.status, input.status)))
    return lista.slice(0, 500).map((p) => ({ ...p, horasAberto: p.status === 'pendente' ? Math.round(horasEntre(p.createdAt, agoraSqlite())) : null }))
  }),

  contarPendentes: adminProcedure.query(async ({ ctx }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const l = await db.select({ id: estoquePedidosMudanca.id }).from(estoquePedidosMudanca).where(and(eq(estoquePedidosMudanca.empresaId, ctx.empresaId), eq(estoquePedidosMudanca.status, 'pendente')))
    return l.length
  }),

  criarPedido: adminProcedure
    .input(z.object({
      tipo: z.enum(['mover', 'retirar']),
      pecaId: z.number().optional(), maquinaId: z.number().optional(),
      destinoVagaId: z.number().nullable().optional(), destinoPallet: z.number().int().min(1).max(10).nullable().optional(),
      quantidade: z.number().positive().nullable().optional(), motivo: z.string().max(500).optional(),
      jaFeito: z.boolean().default(false),
    }))
    .mutation(async ({ ctx, input }) => {
      await assertEmpresaEstoque(ctx.empresaId)
      if (!input.pecaId === !input.maquinaId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Escolha o item' })
      if (input.tipo === 'mover' && !input.destinoVagaId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Escolha a vaga de destino' })
      let itemCodigo: string, itemNome: string | null, origem: string | null, quantidade: number | null = input.quantidade ?? null
      if (input.pecaId) {
        const p = await db.query.estoquePecas.findFirst({ where: and(eq(estoquePecas.id, input.pecaId), eq(estoquePecas.empresaId, ctx.empresaId)), with: { vaga: { with: { portaPallet: true } } } })
        if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Posição de origem não encontrada' })
        if (quantidade != null && p.quantidade != null && quantidade > p.quantidade + 1e-9) throw new TRPCError({ code: 'BAD_REQUEST', message: `Nessa posição só tem ${p.quantidade}` })
        itemCodigo = p.itemCodigo; itemNome = p.itemNome; origem = `${codigoLocal(p.vaga, p.pallet)} (${textoVaga(p.vaga)} · Pallet ${p.pallet})`
      } else {
        const m = await db.query.estoqueMaquinas.findFirst({ where: and(eq(estoqueMaquinas.id, input.maquinaId!), eq(estoqueMaquinas.empresaId, ctx.empresaId)), with: { vaga: { with: { portaPallet: true } } } })
        if (!m) throw new TRPCError({ code: 'NOT_FOUND', message: 'Máquina não encontrada' })
        if (input.tipo === 'retirar' && !m.vaga) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Essa máquina não está em nenhuma vaga' })
        itemCodigo = m.numeroSerie; itemNome = m.modelo; quantidade = 1; origem = m.vaga ? codigoLocal(m.vaga, m.pallet) : 'Sem lugar'
      }
      let destino: string | null = null
      if (input.tipo === 'mover') {
        const v = await vagaDestino(input.destinoVagaId!, ctx.empresaId)
        destino = `${codigoLocal(v, input.destinoPallet)} (${textoVaga(v)}${input.destinoPallet ? ` · Pallet ${input.destinoPallet}` : ''})`
      }
      const [novo] = await db.insert(estoquePedidosMudanca).values({
        empresaId: ctx.empresaId, tipo: input.tipo, itemCodigo, itemNome, maquinaId: input.maquinaId ?? null, pecaId: input.pecaId ?? null, origem,
        destinoVagaId: input.tipo === 'mover' ? input.destinoVagaId! : null, destinoPallet: input.tipo === 'mover' ? input.destinoPallet ?? null : null, destino,
        quantidade, motivo: input.motivo?.trim() || null, criadoPor: ctx.user.id,
      }).returning({ id: estoquePedidosMudanca.id })
      if (input.jaFeito) {
        try { await executar(novo.id, ctx.empresaId, ctx.user.id) } catch (e) {
          // Não deu pra fazer (sem espaço etc.): não fica pedido pela metade.
          await db.delete(estoquePedidosMudanca).where(eq(estoquePedidosMudanca.id, novo.id))
          throw e
        }
      }
      return { id: novo.id }
    }),

  concluirPedido: adminProcedure.input(z.object({ id: z.number(), obs: z.string().max(500).optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    await executar(input.id, ctx.empresaId, ctx.user.id)
    if (input.obs?.trim()) await db.update(estoquePedidosMudanca).set({ obsExecucao: input.obs.trim() }).where(eq(estoquePedidosMudanca.id, input.id))
    return { ok: true }
  }),

  cancelarPedido: adminProcedure.input(z.object({ id: z.number(), obs: z.string().max(500).optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const p = await db.query.estoquePedidosMudanca.findFirst({ where: and(eq(estoquePedidosMudanca.id, input.id), eq(estoquePedidosMudanca.empresaId, ctx.empresaId)) })
    if (!p || p.status !== 'pendente') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Só dá pra cancelar pedido pendente' })
    await db.update(estoquePedidosMudanca).set({ status: 'cancelado', feitoPor: ctx.user.id, feitoEm: agoraSqlite(), obsExecucao: input.obs?.trim() || null }).where(eq(estoquePedidosMudanca.id, input.id))
    return { ok: true }
  }),

  // Relatórios do almoxarifado: período (movimentos, pedidos, por pessoa) +
  // retrato de agora (ocupação, alertas).
  relatorio: adminProcedure.input(z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).query(async ({ ctx, input }) => {
    const { modo, filial } = await assertEmpresaEstoque(ctx.empresaId)
    const ini = utcDoDiaBr(input.de), fim = utcDoDiaBr(input.ate, 1)
    const agora = agoraSqlite()
    const [movs, pedidosPeriodo, pendentes, racks, mapa] = await Promise.all([
      historico(and(eq(estoqueMovimentos.empresaId, ctx.empresaId), gte(estoqueMovimentos.createdAt, ini), lt(estoqueMovimentos.createdAt, fim))),
      listarPedidos(and(eq(estoquePedidosMudanca.empresaId, ctx.empresaId), gte(estoquePedidosMudanca.createdAt, ini), lt(estoquePedidosMudanca.createdAt, fim))),
      listarPedidos(and(eq(estoquePedidosMudanca.empresaId, ctx.empresaId), eq(estoquePedidosMudanca.status, 'pendente'))),
      db.query.estoquePortaPallets.findMany({
        where: eq(estoquePortaPallets.empresaId, ctx.empresaId),
        with: { vagas: { with: { maquinas: { columns: { id: true, porte: true, pallet: true, modelo: true, numeroSerie: true } }, pecas: true } } },
        orderBy: (r, { asc }) => [asc(r.codigo)],
      }),
      mapaPorPallet(ctx.empresaId),
    ])
    // Movimentos com o nº de série/código (a consulta `historico` não traz).
    const ids = movs.map((m) => m.id)
    const extra = ids.length ? await db.select({ id: estoqueMovimentos.id, numeroSerie: estoqueMovimentos.numeroSerie, maquinaId: estoqueMovimentos.maquinaId }).from(estoqueMovimentos).where(inArray(estoqueMovimentos.id, ids)) : []
    const serie = new Map(extra.map((e) => [e.id, e]))
    const movimentos = movs.map((m) => ({ ...m, item: serie.get(m.id)?.numeroSerie ?? '', maquinaId: serie.get(m.id)?.maquinaId ?? null }))

    // Resumo do período.
    const feitos = pedidosPeriodo.filter((p) => p.status === 'feito' && p.feitoEm)
    const tempoMedioHoras = feitos.length ? Math.round((feitos.reduce((s, p) => s + horasEntre(p.createdAt, p.feitoEm!), 0) / feitos.length) * 10) / 10 : null
    const resumo = {
      entradas: movimentos.filter((m) => m.tipo === 'entrada').length,
      saidas: movimentos.filter((m) => m.tipo === 'saida').length,
      qtdEntrou: r3(movimentos.filter((m) => m.tipo === 'entrada').reduce((s, m) => s + (m.quantidade ?? 0), 0)),
      qtdSaiu: r3(movimentos.filter((m) => m.tipo === 'saida').reduce((s, m) => s + (m.quantidade ?? 0), 0)),
      pedidosCriados: pedidosPeriodo.length, pedidosFeitos: feitos.length, pedidosCancelados: pedidosPeriodo.filter((p) => p.status === 'cancelado').length,
      pendentesAgora: pendentes.length, tempoMedioHoras,
    }

    // Por pessoa.
    const pessoas = new Map<string, { nome: string; entradas: number; saidas: number; pedidosFeitos: number; pedidosCriados: number }>()
    const pessoa = (n: string | null) => { const k = n ?? '—'; if (!pessoas.has(k)) pessoas.set(k, { nome: k, entradas: 0, saidas: 0, pedidosFeitos: 0, pedidosCriados: 0 }); return pessoas.get(k)! }
    for (const m of movimentos) { if (m.tipo === 'entrada') pessoa(m.quem).entradas++; else if (m.tipo === 'saida') pessoa(m.quem).saidas++ }
    for (const p of pedidosPeriodo) { pessoa(p.criadoPorNome).pedidosCriados++; if (p.status === 'feito') pessoa(p.feitoPorNome).pedidosFeitos++ }
    const porPessoa = [...pessoas.values()].sort((a, b) => b.entradas + b.saidas - (a.entradas + a.saidas))

    // Ocupação de agora, por porta-pallet.
    const ocupacao = racks.map((r) => {
      let paletes = 0, usados = 0, vagasVazias = 0
      for (const v of r.vagas) {
        paletes += v.capacidade
        let uso: number[]
        if (modo === 'pecas') uso = usoPallets(v.capacidade, v.pecas.map((p) => ({ id: p.id, porte: 'pequeno', pallet: p.pallet, modelo: p.itemCodigo })), mapa)
        else {
          uso = Array.from({ length: v.capacidade }, () => 0)
          for (const m of v.maquinas) { if (m.porte === 'grande') uso.fill(1); else uso[Math.min(Math.max((m.pallet ?? 1) - 1, 0), v.capacidade - 1)] = 1 }
        }
        usados += uso.reduce((s, u) => s + Math.min(u, 1), 0)
        if ((modo === 'pecas' ? v.pecas.length : v.maquinas.length) === 0) vagasVazias++
      }
      return { id: r.id, codigo: r.codigo, vagas: r.vagas.length, vagasVazias, paletes, paletesUsados: Math.round(usados * 10) / 10, pct: paletes ? Math.round((usados / paletes) * 100) : 0 }
    })

    // Alertas (retrato de agora).
    type Alerta = { chave: string; titulo: string; explicacao: string; linhas: { item: string; nome: string | null; detalhe: string; maquinaId?: number }[] }
    const alertas: Alerta[] = []
    alertas.push({
      chave: 'pendentes', titulo: 'Pedidos de mudança pendentes há mais de 24h', explicacao: 'Alguém pediu e ninguém marcou como feito ainda.',
      linhas: pendentes.filter((p) => horasEntre(p.createdAt, agora) > 24).map((p) => ({ item: p.itemCodigo, nome: p.itemNome, detalhe: `#${p.id} ${p.tipo === 'mover' ? `${p.origem} → ${p.destino}` : `retirar de ${p.origem}`} · há ${Math.round(horasEntre(p.createdAt, agora) / 24)} dia(s) · pediu ${p.criadoPorNome ?? '—'}` })),
    })
    if (modo === 'pecas') {
      const sap = filial != null ? await db.select().from(sapEstoqueItens).where(eq(sapEstoqueItens.filial, filial)) : []
      const pecas = racks.flatMap((r) => r.vagas.flatMap((v) => v.pecas.map((p) => ({ ...p, codigo: codigoLocal({ andar: v.andar, posicao: v.posicao, portaPallet: { codigo: r.codigo } }, p.pallet) }))))
      const porItem = new Map<string, typeof pecas>()
      for (const p of pecas) porItem.set(p.itemCodigo, [...(porItem.get(p.itemCodigo) ?? []), p])
      const sapPor = new Map(sap.map((s) => [s.itemCodigo, s]))
      const faltam: Alerta['linhas'] = [], aMais: Alerta['linhas'] = [], espalhado: Alerta['linhas'] = [], parado: Alerta['linhas'] = []
      for (const s of sap) {
        const l = porItem.get(s.itemCodigo) ?? []
        if (l.some((x) => x.quantidade == null) || s.quantidade <= 0) continue
        const g = l.reduce((t, x) => t + (x.quantidade ?? 0), 0)
        if (s.quantidade - g > 1e-6) faltam.push({ item: s.itemCodigo, nome: s.itemNome, detalhe: `SAP ${s.quantidade} · guardado ${r3(g)} · falta ${r3(s.quantidade - g)}` })
      }
      for (const [cod, l] of porItem) {
        const s = sapPor.get(cod)
        const g = l.reduce((t, x) => t + (x.quantidade ?? 0), 0)
        if (!l.some((x) => x.quantidade == null) && g - (s?.quantidade ?? 0) > 1e-6) aMais.push({ item: cod, nome: l[0].itemNome, detalhe: `Na prateleira ${r3(g)} · SAP ${s?.quantidade ?? 0} — conferir (saiu sem registrar ou o SAP está errado)` })
        if (l.length >= 3) espalhado.push({ item: cod, nome: l[0].itemNome, detalhe: `${l.length} posições: ${l.map((x) => `${x.codigo}${x.quantidade != null ? ` (${x.quantidade})` : ''}`).join(', ')}` })
        for (const x of l) if (diasDesde(x.updatedAt) >= 90) parado.push({ item: cod, nome: x.itemNome, detalhe: `${x.codigo} · sem mexer há ${diasDesde(x.updatedAt)} dias${x.quantidade != null ? ` · ${x.quantidade} un.` : ''}` })
      }
      alertas.push({ chave: 'falta', titulo: 'Falta guardar', explicacao: 'O SAP tem mais do que está anotado nos porta-pallets.', linhas: faltam })
      alertas.push({ chave: 'amais', titulo: 'Prateleira com mais que o SAP', explicacao: 'Anotado nas posições mais do que o SAP tem: saiu sem registrar a retirada, ou o SAP está errado.', linhas: aMais })
      alertas.push({ chave: 'espalhado', titulo: 'Item espalhado em 3 ou mais posições', explicacao: 'Dá pra juntar com um pedido de mudança e liberar espaço.', linhas: espalhado })
      alertas.push({ chave: 'parado', titulo: 'Parado há 90 dias ou mais', explicacao: 'Posição sem nenhuma mudança há 90+ dias.', linhas: parado })
    } else {
      const maquinas = await db.query.estoqueMaquinas.findMany({ where: eq(estoqueMaquinas.empresaId, ctx.empresaId), with: { vaga: { with: { portaPallet: true } }, ordem: { columns: { id: true, stage: true, status: true } } } })
      const ultimaEntrada = new Map<number, string>()
      const ents = await db.select({ maquinaId: estoqueMovimentos.maquinaId, createdAt: estoqueMovimentos.createdAt }).from(estoqueMovimentos).where(and(eq(estoqueMovimentos.empresaId, ctx.empresaId), eq(estoqueMovimentos.tipo, 'entrada'))).orderBy(estoqueMovimentos.id)
      for (const e of ents) if (e.maquinaId) ultimaEntrada.set(e.maquinaId, e.createdAt)
      const ativa = (m: (typeof maquinas)[number]) => !!m.ordem && m.ordem.status !== 'cancelado'
      alertas.push({
        chave: 'semlugar', titulo: 'Máquinas sem lugar', explicacao: 'Em estoque, sem vaga no porta-pallet.',
        linhas: maquinas.filter((m) => m.status !== 'vendida' && !m.vagaId && !(ativa(m) && etapaJaSaiu(m.ordem!.stage))).map((m) => ({ item: m.numeroSerie, nome: m.modelo, detalhe: ativa(m) ? `Reservada no pedido #${m.ordem!.id}` : 'Sem pedido', maquinaId: m.id })),
      })
      alertas.push({
        chave: 'reservadas', titulo: 'Reservadas ainda na prateleira', explicacao: 'Vinculadas a pedido de venda, esperando coleta.',
        linhas: maquinas.filter((m) => m.vaga && ativa(m)).map((m) => ({ item: m.numeroSerie, nome: m.modelo, detalhe: `${codigoLocal(m.vaga!, m.pallet)} · pedido #${m.ordem!.id}`, maquinaId: m.id })),
      })
      alertas.push({
        chave: 'parado', titulo: 'Paradas há 90 dias ou mais', explicacao: 'Na mesma vaga há 90+ dias, sem pedido de venda.',
        linhas: maquinas.filter((m) => m.vaga && !ativa(m) && ultimaEntrada.has(m.id) && diasDesde(ultimaEntrada.get(m.id)!) >= 90).map((m) => ({ item: m.numeroSerie, nome: m.modelo, detalhe: `${codigoLocal(m.vaga!, m.pallet)} · ${diasDesde(ultimaEntrada.get(m.id)!)} dias`, maquinaId: m.id })),
      })
    }
    return { modo, resumo, movimentos: movimentos.slice(0, 2000), totalMovimentos: movimentos.length, pedidos: pedidosPeriodo, porPessoa, ocupacao, alertas }
  }),
})
