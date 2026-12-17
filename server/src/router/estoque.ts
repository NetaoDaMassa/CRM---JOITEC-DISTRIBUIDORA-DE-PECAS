// Almoxarifado (Odin Compressores) — porta-pallets, vagas, máquinas em
// estoque e catálogo de modelos. Portado de app/routers/inventory.py do
// odincrm. No sistema original, TUDO aqui (incl. listar) é gestor-only,
// exceto o catálogo de modelos (leitura aberta pra qualquer autenticado —
// usado pra sugerir o campo "modelo" em outras telas).
import { z } from 'zod'
import { and, desc, eq, inArray, like, or } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, adminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { configuracoes, empresas, estoquePortaPallets, estoqueVagas, estoqueMaquinas, estoqueMovimentos, estoqueCatalogoModelos, estoquePecas, estoquePedidosMudanca, sapCatalogoItens, sapEstoqueItens, users } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'
import { anotarVinculoPedido, codigoLocal, definirVaga, ehEstante, guardarPeca, mapaPorPallet, moverPeca, normModelo, porPalletDe, tirarPeca } from '../lib/estoqueVagas.js'
import { filialDaEmpresa } from '../lib/sapEstoque.js'
import { getConfigTexto } from '../lib/configuracoes.js'
import { fotosDosItens } from '../lib/fotosProdutos.js'
import { fotoDoModelo, fotosParaModelos } from '../lib/fotosModelosOdin.js'

// Odin Compressores guarda máquinas (número de série); Joitec e Odin Tubos
// guardam peças do SAP (João, 2026-12-14) — mesmos porta-pallets e 3D.
const MODO_POR_SLUG: Record<string, 'maquinas' | 'pecas'> = { 'odin-compressores': 'maquinas', joitec: 'pecas', 'odin-tubos': 'pecas' }
// Odin Compressores guarda também as peças do SAP (João, 2026-12-17): no
// mesmo porta-pallet (cada palete tem máquina OU peça) e em estantes. As
// máquinas do SAP ficam de fora (já são controladas pela série).
const TAMBEM_PECAS = ['odin-compressores']

export async function assertEmpresaEstoque(empresaId: number) {
  const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId) })
  const modo = empresa ? MODO_POR_SLUG[empresa.slug] : undefined
  if (!empresa || !modo) throw new TRPCError({ code: 'FORBIDDEN', message: 'Almoxarifado disponível só pra Odin Compressores, Joitec e Odin Tubos' })
  const filial = filialDaEmpresa(empresa.slug)
  return { modo, slug: empresa.slug, filial, comPecas: filial != null && (modo === 'pecas' || TAMBEM_PECAS.includes(empresa.slug)) }
}

// Item do SAP que é máquina (Odin Compressores) — não entra como peça.
export const ehMaquinaSap = (nome: string | null | undefined) => /^\s*(COMPRESSOR (ODIN|PARAFUSO|\d+ ?HP)|SECADOR DE AR|MOTOCOMPRESSOR)/i.test(nome ?? '')
const soPecas = <T extends { itemNome?: string | null; nome?: string | null }>(modo: string, l: T[]) => (modo === 'pecas' ? l : l.filter((i) => !ehMaquinaSap(i.itemNome ?? i.nome)))

async function assertPecas(empresaId: number) {
  const e = await assertEmpresaEstoque(empresaId)
  if (!e.comPecas || e.filial == null) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Essa empresa guarda máquinas, não peças' })
  return { ...e, filial: e.filial }
}

// Caixas de estante com mínimo e abaixo dele (inclui caixa vazia).
export async function caixasParaRepor(empresaId: number) {
  const [racks, pendentes] = await Promise.all([
    db.query.estoquePortaPallets.findMany({ where: eq(estoquePortaPallets.empresaId, empresaId), with: { vagas: { with: { pecas: true } } } }),
    db.query.estoquePedidosMudanca.findMany({ where: and(eq(estoquePedidosMudanca.empresaId, empresaId), eq(estoquePedidosMudanca.status, 'pendente')), columns: { id: true, destinoVagaId: true } }),
  ])
  // Onde o item está fora das estantes (reserva nos porta-pallets).
  const reservas = new Map<string, { pecaId: number; codigo: string; quantidade: number | null }[]>()
  for (const r of racks) {
    if (r.tipo === 'estante') continue
    for (const v of r.vagas) for (const p of v.pecas) {
      const l = reservas.get(p.itemCodigo) ?? []
      l.push({ pecaId: p.id, codigo: codigoLocal({ andar: v.andar, posicao: v.posicao, portaPallet: r }, p.pallet), quantidade: p.quantidade })
      reservas.set(p.itemCodigo, l)
    }
  }
  const lista = []
  for (const r of racks) {
    if (r.tipo !== 'estante') continue
    for (const v of r.vagas) {
      if (v.minimo == null || !v.itemMinimo) continue
      const doItem = v.pecas.filter((p) => p.itemCodigo === v.itemMinimo)
      const atual = Math.round(doItem.reduce((s, p) => s + (p.quantidade ?? 0), 0) * 1000) / 1000
      if (doItem.some((p) => p.quantidade == null) || atual >= v.minimo) continue
      lista.push({
        vagaId: v.id, rackId: r.id, codigo: codigoLocal({ andar: v.andar, posicao: v.posicao, portaPallet: r }), itemCodigo: v.itemMinimo, itemNome: doItem[0]?.itemNome ?? null,
        atual, minimo: v.minimo, reservas: reservas.get(v.itemMinimo) ?? [], pedidoPendente: pendentes.find((p) => p.destinoVagaId === v.id)?.id ?? null,
      })
    }
  }
  return lista.sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }))
}

export const estoqueRouter = router({
  // ── Porta-pallets ──────────────────────────────────────────────────────
  // Odin Compressores = máquinas; Joitec/Odin Tubos = peças do SAP.
  modo: adminProcedure.query(async ({ ctx }) => {
    const e = await assertEmpresaEstoque(ctx.empresaId)
    return { modo: e.modo, comPecas: e.comPecas, filial: e.filial, fotoSapEm: e.comPecas ? await getConfigTexto('sap_estoque_atualizado_em') : null }
  }),

  listarRacks: adminProcedure.query(async ({ ctx }) => {
    const { modo, comPecas } = await assertEmpresaEstoque(ctx.empresaId)
    if (modo === 'pecas') {
      // Mesmo formato das máquinas (a tela e o 3D são os mesmos): código do
      // item no lugar da série, descrição no lugar do modelo.
      const [racks, mapa] = await Promise.all([db.query.estoquePortaPallets.findMany({
        where: eq(estoquePortaPallets.empresaId, ctx.empresaId),
        with: { vagas: { with: { pecas: true } } },
        orderBy: (r, { asc }) => [asc(r.codigo)],
      }), mapaPorPallet(ctx.empresaId)])
      const fotos = await fotosDosItens(racks.flatMap((r) => r.vagas.flatMap((v) => v.pecas.map((p) => p.itemCodigo))))
      return racks.map(({ vagas, ...r }) => ({
        ...r,
        vagas: vagas.map(({ pecas, ...v }) => ({
          ...v,
          maquinas: pecas.map((p) => ({
            id: p.id, pecaId: p.id as number | null, numeroSerie: p.itemCodigo, modelo: p.itemNome, voltagem: null as string | null, pressaoBar: null as string | null, container: null as string | null,
            porte: 'peca' as string, pallet: p.pallet as number | null, dataEntrada: null as string | null, createdAt: p.createdAt, quantidade: p.quantidade,
            observacoes: p.observacoes, porPallet: porPalletDe(mapa, p.itemCodigo), foto: fotos.get(p.itemCodigo)?.url ?? null, ordem: null as null | { id: number; stage: string; status: string; cliente: { razaoSocial: string } | null },
          })),
        })),
      }))
    }
    const [racks, mapa, pecas] = await Promise.all([db.query.estoquePortaPallets.findMany({
      where: eq(estoquePortaPallets.empresaId, ctx.empresaId),
      with: { vagas: { with: { maquinas: { columns: { id: true, numeroSerie: true, modelo: true, voltagem: true, pressaoBar: true, container: true, porte: true, pallet: true, dataEntrada: true, createdAt: true }, with: { ordem: { columns: { id: true, stage: true, status: true }, with: { cliente: { columns: { razaoSocial: true } } } } } } } } },
      orderBy: (r, { asc }) => [asc(r.codigo)],
    }), mapaPorPallet(ctx.empresaId), comPecas ? db.query.estoquePecas.findMany({ where: eq(estoquePecas.empresaId, ctx.empresaId) }) : Promise.resolve([])])
    // porPallet: quantas desse modelo cabem num pallet (Catálogo de Modelos).
    const fotosModelo = await fotosParaModelos(racks.flatMap((r) => r.vagas.flatMap((v) => v.maquinas.map((m) => m.modelo))))
    const fotosPecas = pecas.length ? await fotosDosItens(pecas.map((p) => p.itemCodigo)) : new Map<string, { url: string }>()
    const pecasDaVaga = new Map<number, typeof pecas>()
    for (const p of pecas) pecasDaVaga.set(p.vagaId, [...(pecasDaVaga.get(p.vagaId) ?? []), p])
    return racks.map((r) => ({
      ...r,
      vagas: r.vagas.map((v) => ({
        ...v,
        maquinas: [
          ...v.maquinas.map((m) => ({ ...m, pecaId: null as number | null, quantidade: null as number | null, observacoes: null as string | null, porPallet: porPalletDe(mapa, m.modelo), foto: fotoDoModelo(fotosModelo, m.modelo), local: codigoLocal({ andar: v.andar, posicao: v.posicao, portaPallet: { codigo: r.codigo, tipo: r.tipo } }, m.pallet) })),
          // Peças (Odin Compressores): id negativo pra não bater com o da
          // máquina na tela; o id de verdade vai em pecaId.
          ...(pecasDaVaga.get(v.id) ?? []).map((p) => ({
            id: -p.id, pecaId: p.id as number | null, numeroSerie: p.itemCodigo, modelo: p.itemNome, voltagem: null as string | null, pressaoBar: null as string | null, container: null as string | null,
            porte: 'peca' as string, pallet: p.pallet as number | null, dataEntrada: null as string | null, createdAt: p.createdAt, ordem: null as null | { id: number; stage: string; status: string; cliente: { razaoSocial: string } | null },
            quantidade: p.quantidade, observacoes: p.observacoes, porPallet: porPalletDe(mapa, p.itemCodigo), foto: fotosPecas.get(p.itemCodigo)?.url ?? null,
            local: codigoLocal({ andar: v.andar, posicao: v.posicao, portaPallet: { codigo: r.codigo, tipo: r.tipo } }, p.pallet),
          })),
        ],
      })),
    }))
  }),

  // Estante (João, 2026-12-16): já cria as caixas — `caixasPorNivel` em
  // cada nível (dá pra pôr mais/menos caixas num nível depois).
  criarRack: adminProcedure.input(z.object({ codigo: z.string().trim().min(1).max(20), andaresCount: z.number().int().min(1).max(30).default(1), observacoes: z.string().optional(), tipo: z.enum(['porta_pallet', 'estante']).default('porta_pallet'), caixasPorNivel: z.number().int().min(1).max(60).optional() })).mutation(async ({ ctx, input }) => {
    const { comPecas } = await assertEmpresaEstoque(ctx.empresaId)
    if (input.tipo === 'estante' && !comPecas) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Estante é para peças' })
    const ja = await db.query.estoquePortaPallets.findFirst({ where: and(eq(estoquePortaPallets.empresaId, ctx.empresaId), eq(estoquePortaPallets.codigo, input.codigo)) })
    if (ja) throw new TRPCError({ code: 'CONFLICT', message: `Já existe ${ja.tipo === 'estante' ? 'uma estante' : 'um porta-pallet'} com o código ${input.codigo}` })
    const { caixasPorNivel, ...valores } = input
    const result = await db.insert(estoquePortaPallets).values({ empresaId: ctx.empresaId, ...valores })
    const id = Number(result.lastInsertRowid)
    if (input.tipo === 'estante' && caixasPorNivel) {
      for (let andar = 1; andar <= input.andaresCount; andar++)
        for (let posicao = 1; posicao <= caixasPorNivel; posicao++)
          await db.insert(estoqueVagas).values({ portaPalletId: id, andar, posicao, capacidade: 1 })
    }
    return { id }
  }),

  atualizarRack: adminProcedure.input(z.object({ id: z.number(), codigo: z.string().optional(), andaresCount: z.number().optional(), observacoes: z.string().optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const { id, ...values } = input
    await db.update(estoquePortaPallets).set({ ...values, updatedAt: agoraSqlite() }).where(and(eq(estoquePortaPallets.id, id), eq(estoquePortaPallets.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  excluirRack: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    // Tira as máquinas das vagas antes, pra saída ficar no histórico.
    const rack = await db.query.estoquePortaPallets.findFirst({
      where: and(eq(estoquePortaPallets.id, input.id), eq(estoquePortaPallets.empresaId, ctx.empresaId)),
      with: { vagas: { with: { maquinas: { columns: { id: true } } } } },
    })
    if (!rack) throw new TRPCError({ code: 'NOT_FOUND', message: 'Porta-pallet não encontrado' })
    const pecasNoRack = await db.select({ id: estoquePecas.id }).from(estoquePecas).where(and(eq(estoquePecas.empresaId, ctx.empresaId), inArray(estoquePecas.vagaId, rack.vagas.map((v) => v.id).concat(-1))))
    for (const p of pecasNoRack) await tirarPeca({ id: p.id, empresaId: ctx.empresaId, userId: ctx.user.id, motivo: `Porta-pallet ${rack.codigo} excluído` })
    for (const m of rack.vagas.flatMap((v) => v.maquinas)) await definirVaga({ maquinaId: m.id, vagaId: null, empresaId: ctx.empresaId, userId: ctx.user.id, motivo: `Porta-pallet ${rack.codigo} excluído` })
    await db.delete(estoqueVagas).where(eq(estoqueVagas.portaPalletId, input.id))
    await db.delete(estoquePortaPallets).where(and(eq(estoquePortaPallets.id, input.id), eq(estoquePortaPallets.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  // ── Visão 3D (João, 2026-12-14) ───────────────────────────────────────
  // Onde cada porta-pallet fica no chão do galpão, em metros, e se está
  // girado. Guardado em `configuracoes` (um JSON por empresa) — é só a
  // planta do desenho, não muda nada nas vagas. Porta-pallet sem posição
  // salva entra numa disposição padrão na tela.
  layout3d: adminProcedure.query(async ({ ctx }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const linha = await db.query.configuracoes.findFirst({ where: eq(configuracoes.chave, `estoque_layout_3d:${ctx.empresaId}`) })
    try {
      return (linha ? JSON.parse(linha.valor) : {}) as Record<string, { x: number; z: number; rot: number }>
    } catch {
      return {} as Record<string, { x: number; z: number; rot: number }>
    }
  }),

  salvarLayout3d: adminProcedure
    .input(z.record(z.string(), z.object({ x: z.number().min(-500).max(500), z: z.number().min(-500).max(500), rot: z.number().min(0).max(359) })))
    .mutation(async ({ ctx, input }) => {
      await assertEmpresaEstoque(ctx.empresaId)
      const chave = `estoque_layout_3d:${ctx.empresaId}`
      const valor = JSON.stringify(input)
      await db.insert(configuracoes).values({ chave, valor }).onConflictDoUpdate({ target: configuracoes.chave, set: { valor, updatedAt: agoraSqlite() } })
      return { ok: true }
    }),

  // ── Vagas ──────────────────────────────────────────────────────────────
  criarVagas: adminProcedure
    .input(z.object({ portaPalletId: z.number(), andar: z.number(), quantidade: z.number().min(1).max(60), capacidade: z.number().min(1).default(2) }))
    .mutation(async ({ ctx, input }) => {
      await assertEmpresaEstoque(ctx.empresaId)
      const rack = await db.query.estoquePortaPallets.findFirst({ where: and(eq(estoquePortaPallets.id, input.portaPalletId), eq(estoquePortaPallets.empresaId, ctx.empresaId)) })
      if (!rack) throw new TRPCError({ code: 'NOT_FOUND', message: 'Porta-pallet não encontrado' })
      const existentes = await db.query.estoqueVagas.findMany({ where: and(eq(estoqueVagas.portaPalletId, input.portaPalletId), eq(estoqueVagas.andar, input.andar)) })
      const proximaPosicao = existentes.reduce((acc, v) => Math.max(acc, v.posicao), 0) + 1
      const criadas = []
      for (let i = 0; i < input.quantidade; i++) {
        const result = await db.insert(estoqueVagas).values({ portaPalletId: input.portaPalletId, andar: input.andar, posicao: proximaPosicao + i, capacidade: rack.tipo === 'estante' ? 1 : input.capacidade })
        criadas.push(Number(result.lastInsertRowid))
      }
      return { ids: criadas }
    }),

  // Mínimo da caixa (estante): abaixo dele aparece "Repor" e o alerta no
  // relatório. null = sem mínimo.
  definirMinimo: adminProcedure.input(z.object({ vagaId: z.number(), itemCodigo: z.string().trim().min(1).nullable(), minimo: z.number().min(0).nullable() })).mutation(async ({ ctx, input }) => {
    await assertPecas(ctx.empresaId)
    const v = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, input.vagaId), with: { portaPallet: true } })
    if (!v || v.portaPallet.empresaId !== ctx.empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Caixa não encontrada' })
    if (!ehEstante(v)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Mínimo é só para caixa de estante' })
    const sem = input.minimo == null || input.minimo <= 0 || !input.itemCodigo
    await db.update(estoqueVagas).set({ minimo: sem ? null : input.minimo, itemMinimo: sem ? null : input.itemCodigo }).where(eq(estoqueVagas.id, v.id))
    return { ok: true }
  }),

  // Caixas abaixo do mínimo + onde tem o mesmo item nos porta-pallets pra
  // repor (pedido de mudança sugerido).
  caixasParaRepor: adminProcedure.query(async ({ ctx }) => {
    await assertPecas(ctx.empresaId)
    return caixasParaRepor(ctx.empresaId)
  }),

  excluirVaga: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const v = await db.query.estoqueVagas.findFirst({ where: eq(estoqueVagas.id, input.id), with: { portaPallet: true, pecas: { columns: { id: true } }, maquinas: { columns: { id: true } } } })
    if (!v || v.portaPallet.empresaId !== ctx.empresaId) throw new TRPCError({ code: 'NOT_FOUND', message: 'Vaga não encontrada' })
    if (v.pecas.length || v.maquinas.length) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Tire o que está guardado antes de excluir' })
    await db.delete(estoqueVagas).where(eq(estoqueVagas.id, input.id))
    return { ok: true }
  }),

  // ── Máquinas em estoque ────────────────────────────────────────────────
  listarMaquinas: adminProcedure.input(z.object({ q: z.string().optional(), status: z.string().optional() })).query(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const [lista, mapa] = await Promise.all([db.query.estoqueMaquinas.findMany({
      where: eq(estoqueMaquinas.empresaId, ctx.empresaId),
      with: { vaga: { with: { portaPallet: true } }, ordem: { columns: { id: true, stage: true, status: true } } },
      orderBy: (m, { desc }) => [desc(m.createdAt)],
    }), mapaPorPallet(ctx.empresaId)])
    const fotosModelo = await fotosParaModelos(lista.map((m) => m.modelo))
    const todas = lista.map((m) => ({ ...m, porPallet: porPalletDe(mapa, m.modelo), foto: fotoDoModelo(fotosModelo, m.modelo), local: m.vaga ? codigoLocal(m.vaga, m.pallet) : null }))
    return todas.filter((m) => {
      if (input.status && m.status !== input.status) return false
      if (input.q) {
        const q = input.q.toLowerCase()
        if (!m.numeroSerie.toLowerCase().includes(q) && !m.modelo?.toLowerCase().includes(q) && !m.container?.toLowerCase().includes(q)) return false
      }
      return true
    })
  }),

  criarMaquina: adminProcedure
    .input(
      z.object({
        numeroSerie: z.string().min(1),
        modelo: z.string().optional(),
        voltagem: z.string().optional(),
        pressaoBar: z.string().optional(),
        porte: z.enum(['pequeno', 'medio', 'grande']).optional(),
        dataEntrada: z.string().optional(),
        container: z.string().optional(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await assertEmpresaEstoque(ctx.empresaId)
      const result = await db.insert(estoqueMaquinas).values({ empresaId: ctx.empresaId, criadoPor: ctx.user.id, ...input })
      return { id: Number(result.lastInsertRowid) }
    }),

  atualizarMaquina: adminProcedure
    .input(
      z.object({
        id: z.number(),
        numeroSerie: z.string().optional(),
        modelo: z.string().optional(),
        voltagem: z.string().optional(),
        pressaoBar: z.string().optional(),
        porte: z.enum(['pequeno', 'medio', 'grande']).optional(),
        status: z.enum(['estoque', 'reservada', 'alocada', 'vendida']).optional(),
        dataEntrada: z.string().optional(),
        container: z.string().optional(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await assertEmpresaEstoque(ctx.empresaId)
      const { id, ...values } = input
      await db.update(estoqueMaquinas).set({ ...values, updatedAt: agoraSqlite() }).where(and(eq(estoqueMaquinas.id, id), eq(estoqueMaquinas.empresaId, ctx.empresaId)))
      return { ok: true }
    }),

  alocarVaga: adminProcedure.input(z.object({ id: z.number(), vagaId: z.number().nullable(), porte: z.enum(['pequeno', 'medio', 'grande']).optional(), pallet: z.number().int().min(1).max(10).nullable().optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    await definirVaga({ maquinaId: input.id, vagaId: input.vagaId, porte: input.porte, pallet: input.pallet, empresaId: ctx.empresaId, userId: ctx.user.id })
    return { ok: true }
  }),

  // Por onde a máquina passou nos porta-pallets.
  historicoMaquina: adminProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    return db
      .select({ id: estoqueMovimentos.id, tipo: estoqueMovimentos.tipo, local: estoqueMovimentos.local, motivo: estoqueMovimentos.motivo, createdAt: estoqueMovimentos.createdAt, quem: users.name })
      .from(estoqueMovimentos)
      .leftJoin(users, eq(users.id, estoqueMovimentos.userId))
      .where(and(eq(estoqueMovimentos.maquinaId, input.id), eq(estoqueMovimentos.empresaId, ctx.empresaId)))
      .orderBy(desc(estoqueMovimentos.id))
  }),

  alocarOrdem: adminProcedure.input(z.object({ id: z.number(), ordemId: z.number().nullable() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    await anotarVinculoPedido(input.id, ctx.empresaId, input.ordemId, ctx.user.id)
    await db
      .update(estoqueMaquinas)
      .set({ ordemId: input.ordemId, status: input.ordemId ? 'alocada' : 'estoque', updatedAt: agoraSqlite() })
      .where(and(eq(estoqueMaquinas.id, input.id), eq(estoqueMaquinas.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  excluirMaquina: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    await db.delete(estoqueMaquinas).where(and(eq(estoqueMaquinas.id, input.id), eq(estoqueMaquinas.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  // ── Catálogo de modelos ────────────────────────────────────────────────
  listarCatalogo: adminProcedure.input(z.object({ q: z.string().optional() }).optional()).query(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const todos = await db.query.estoqueCatalogoModelos.findMany({ where: eq(estoqueCatalogoModelos.empresaId, ctx.empresaId), orderBy: (c, { asc }) => [asc(c.categoria), asc(c.modelo)] })
    if (!input?.q) return todos
    const q = input.q.toLowerCase()
    return todos.filter((c) => c.modelo.toLowerCase().includes(q) || c.categoria.toLowerCase().includes(q))
  }),

  criarCatalogo: adminProcedure.input(z.object({ categoria: z.string().min(1), linha: z.string().optional(), modelo: z.string().min(1), especificacoes: z.string().optional(), porPallet: z.number().int().min(1).max(50).optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const result = await db.insert(estoqueCatalogoModelos).values({ empresaId: ctx.empresaId, ...input })
    return { id: Number(result.lastInsertRowid) }
  }),

  atualizarCatalogo: adminProcedure.input(z.object({ id: z.number(), categoria: z.string().optional(), linha: z.string().optional(), modelo: z.string().optional(), especificacoes: z.string().optional(), porPallet: z.number().int().min(1).max(50).optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const { id, ...values } = input
    await db.update(estoqueCatalogoModelos).set({ ...values, updatedAt: agoraSqlite() }).where(and(eq(estoqueCatalogoModelos.id, id), eq(estoqueCatalogoModelos.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  excluirCatalogo: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    await db.delete(estoqueCatalogoModelos).where(and(eq(estoqueCatalogoModelos.id, input.id), eq(estoqueCatalogoModelos.empresaId, ctx.empresaId)))
    return { ok: true }
  }),
  // ── Peças (Joitec e Odin Tubos) ────────────────────────────────────────
  // Tudo que o SAP tem no estoque de Revenda da filial (foto de hora em
  // hora, lib/sapEstoque.ts) + onde cada item está guardado.
  pecasSap: adminProcedure.input(z.object({ q: z.string().optional(), filtro: z.enum(['todos', 'sem_lugar', 'guardados']).default('todos') })).query(async ({ ctx, input }) => {
    const { filial, modo } = await assertPecas(ctx.empresaId)
    const [estoqueTodo, guardadas, mapa] = await Promise.all([
      db.select().from(sapEstoqueItens).where(eq(sapEstoqueItens.filial, filial)),
      db.query.estoquePecas.findMany({ where: eq(estoquePecas.empresaId, ctx.empresaId), with: { vaga: { with: { portaPallet: true } } } }),
      mapaPorPallet(ctx.empresaId),
    ])
    const estoque = soPecas(modo, estoqueTodo)
    const onde = new Map<string, { id: number; vagaId: number; local: string; quantidade: number | null }[]>()
    for (const p of guardadas) {
      const l = onde.get(p.itemCodigo) ?? []
      const local = /^PP\d+$/.test(p.vaga.portaPallet.codigo) || ehEstante(p.vaga) ? codigoLocal(p.vaga) : `${p.vaga.portaPallet.codigo} · Andar ${p.vaga.andar} · Vaga ${p.vaga.posicao} · Pallet ${p.pallet}`
      l.push({ id: p.id, vagaId: p.vagaId, local, quantidade: p.quantidade })
      onde.set(p.itemCodigo, l)
    }
    const termo = normModelo(input.q)
    const texto = (input.q ?? '').trim().toLowerCase()
    const lista = estoque
      .map((e) => ({ itemCodigo: e.itemCodigo, itemNome: e.itemNome, codigoAntigo: e.codigoAntigo, quantidade: e.quantidade, disponivel: e.disponivel, porPallet: porPalletDe(mapa, e.itemCodigo), locais: onde.get(e.itemCodigo) ?? [] }))
      // Guardado na prateleira mas o SAP já não tem: aparece também (pra tirar).
      .concat([...onde.entries()].filter(([cod]) => !estoque.some((e) => e.itemCodigo === cod)).map(([cod, locais]) => ({ itemCodigo: cod, itemNome: guardadas.find((g) => g.itemCodigo === cod)?.itemNome ?? null, codigoAntigo: null, quantidade: 0, disponivel: 0, porPallet: porPalletDe(mapa, cod), locais })))
      // Quanto já foi posto nas posições e quanto ainda falta guardar (João,
      // 2026-12-14: guarda a quantia exata num pallet, o resto vai do lado).
      // Posição sem quantidade anotada = não dá pra saber → conta como tudo.
      .map((i) => {
        const guardado = i.locais.reduce((s, l) => s + (l.quantidade ?? 0), 0)
        const semQtd = i.locais.some((l) => l.quantidade == null)
        return { ...i, guardado, falta: semQtd ? 0 : Math.max(0, Math.round((i.quantidade - guardado) * 1000) / 1000) }
      })
      .filter((i) => input.filtro === 'todos' || (input.filtro === 'guardados' ? i.locais.length > 0 : i.falta > 0))
      .filter((i) => !texto || [i.itemCodigo, i.codigoAntigo].some((c) => normModelo(c).includes(termo)) || (i.itemNome ?? '').toLowerCase().includes(texto))
      .sort((a, b) => (a.itemNome ?? a.itemCodigo).localeCompare(b.itemNome ?? b.itemCodigo, 'pt-BR'))
    const pagina = lista.slice(0, 300)
    const fotos = await fotosDosItens(pagina.map((i) => i.itemCodigo))
    return { total: lista.length, itens: pagina.map((i) => ({ ...i, foto: fotos.get(i.itemCodigo)?.url ?? null })), semLugar: estoque.filter((e) => !onde.has(e.itemCodigo)).length,
      faltaGuardar: estoque.filter((e) => { const l = onde.get(e.itemCodigo) ?? []; return !l.some((x) => x.quantidade == null) && e.quantidade - l.reduce((s, x) => s + (x.quantidade ?? 0), 0) > 1e-6 }).length, guardados: onde.size, totalSap: estoque.length }
  }),

  // Catálogo de itens do SAP (todos os ativos) com o "cabem por pallet".
  catalogoItens: adminProcedure.input(z.object({ q: z.string().optional() })).query(async ({ ctx, input }) => {
    const { filial, modo } = await assertPecas(ctx.empresaId)
    const q = (input.q ?? '').trim()
    const filtro = q ? or(like(sapCatalogoItens.itemCodigo, `%${q}%`), like(sapCatalogoItens.nome, `%${q}%`), like(sapCatalogoItens.codigoAntigo, `%${q}%`)) : undefined
    const [itens, estoque, cat] = await Promise.all([
      db.select().from(sapCatalogoItens).where(and(eq(sapCatalogoItens.ativo, true), filtro)).orderBy(sapCatalogoItens.nome).limit(200),
      db.select({ itemCodigo: sapEstoqueItens.itemCodigo, quantidade: sapEstoqueItens.quantidade }).from(sapEstoqueItens).where(eq(sapEstoqueItens.filial, filial)),
      db.query.estoqueCatalogoModelos.findMany({ where: eq(estoqueCatalogoModelos.empresaId, ctx.empresaId) }),
    ])
    const qtd = new Map(estoque.map((e) => [e.itemCodigo, e.quantidade]))
    const porCod = new Map(cat.map((c) => [normModelo(c.modelo), c]))
    return soPecas(modo, itens).map((i) => {
      const c = porCod.get(normModelo(i.itemCodigo))
      return { itemCodigo: i.itemCodigo, nome: i.nome, codigoAntigo: i.codigoAntigo, grupo: i.grupo, unidade: i.unidade, pesoKg: i.pesoKg, estoque: qtd.get(i.itemCodigo) ?? 0, porPallet: c?.porPallet ?? 1, observacao: c?.especificacoes ?? null }
    })
  }),

  definirItemCatalogo: adminProcedure.input(z.object({ itemCodigo: z.string().min(1), nome: z.string().optional(), porPallet: z.number().int().min(1).max(500), observacao: z.string().optional() })).mutation(async ({ ctx, input }) => {
    await assertPecas(ctx.empresaId)
    const valores = { porPallet: input.porPallet, especificacoes: input.observacao || null, linha: input.nome?.slice(0, 200) || null, updatedAt: agoraSqlite() }
    await db.insert(estoqueCatalogoModelos).values({ empresaId: ctx.empresaId, categoria: 'Peça SAP', modelo: input.itemCodigo, ...valores })
      .onConflictDoUpdate({ target: [estoqueCatalogoModelos.empresaId, estoqueCatalogoModelos.modelo], set: valores })
    return { ok: true }
  }),

  guardarPeca: adminProcedure.input(z.object({ vagaId: z.number(), itemCodigo: z.string().min(1), quantidade: z.number().min(0).nullable().optional(), pallet: z.number().int().min(1).max(10).nullable().optional(), observacoes: z.string().optional() })).mutation(async ({ ctx, input }) => {
    const { filial, modo } = await assertPecas(ctx.empresaId)
    const sap = await db.query.sapEstoqueItens.findFirst({ where: and(eq(sapEstoqueItens.filial, filial), eq(sapEstoqueItens.itemCodigo, input.itemCodigo)) })
    const cat = sap ? null : await db.query.sapCatalogoItens.findFirst({ where: eq(sapCatalogoItens.itemCodigo, input.itemCodigo) })
    if (!sap && !cat) throw new TRPCError({ code: 'NOT_FOUND', message: 'Item não encontrado no SAP' })
    if (modo !== 'pecas' && ehMaquinaSap(sap?.itemNome ?? cat?.nome)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse item é máquina — guarde pela série (Máquinas em Estoque)' })
    return guardarPeca({ empresaId: ctx.empresaId, userId: ctx.user.id, vagaId: input.vagaId, itemCodigo: input.itemCodigo, itemNome: sap?.itemNome ?? cat?.nome ?? null, quantidade: input.quantidade ?? null, pallet: input.pallet, observacoes: input.observacoes })
  }),

  tirarPeca: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await assertPecas(ctx.empresaId)
    await tirarPeca({ id: input.id, empresaId: ctx.empresaId, userId: ctx.user.id })
    return { ok: true }
  }),

  moverPeca: adminProcedure.input(z.object({ id: z.number(), vagaId: z.number(), pallet: z.number().int().min(1).max(10).nullable().optional() })).mutation(async ({ ctx, input }) => {
    await assertPecas(ctx.empresaId)
    return moverPeca({ id: input.id, vagaId: input.vagaId, pallet: input.pallet, empresaId: ctx.empresaId, userId: ctx.user.id })
  }),

  atualizarPeca: adminProcedure.input(z.object({ id: z.number(), quantidade: z.number().min(0).nullable(), observacoes: z.string().optional() })).mutation(async ({ ctx, input }) => {
    await assertPecas(ctx.empresaId)
    await db.update(estoquePecas).set({ quantidade: input.quantidade, observacoes: input.observacoes || null, updatedAt: agoraSqlite() }).where(and(eq(estoquePecas.id, input.id), eq(estoquePecas.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  historicoPeca: adminProcedure.input(z.object({ itemCodigo: z.string() })).query(async ({ ctx, input }) => {
    await assertPecas(ctx.empresaId)
    return db
      .select({ id: estoqueMovimentos.id, tipo: estoqueMovimentos.tipo, local: estoqueMovimentos.local, motivo: estoqueMovimentos.motivo, createdAt: estoqueMovimentos.createdAt, quem: users.name })
      .from(estoqueMovimentos)
      .leftJoin(users, eq(users.id, estoqueMovimentos.userId))
      .where(and(eq(estoqueMovimentos.numeroSerie, input.itemCodigo), eq(estoqueMovimentos.empresaId, ctx.empresaId)))
      .orderBy(desc(estoqueMovimentos.id))
  }),
})
