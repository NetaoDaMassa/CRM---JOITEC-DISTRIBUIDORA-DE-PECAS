// Almoxarifado (Odin Compressores) — porta-pallets, vagas, máquinas em
// estoque e catálogo de modelos. Portado de app/routers/inventory.py do
// odincrm. No sistema original, TUDO aqui (incl. listar) é gestor-only,
// exceto o catálogo de modelos (leitura aberta pra qualquer autenticado —
// usado pra sugerir o campo "modelo" em outras telas).
import { z } from 'zod'
import { and, desc, eq } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, adminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { configuracoes, empresas, estoquePortaPallets, estoqueVagas, estoqueMaquinas, estoqueMovimentos, estoqueCatalogoModelos, users } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'
import { anotarVinculoPedido, definirVaga, mapaPorPallet, porPalletDe } from '../lib/estoqueVagas.js'

const SLUG_ESTOQUE = 'odin-compressores'

async function assertEmpresaEstoque(empresaId: number) {
  const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId) })
  if (empresa?.slug !== SLUG_ESTOQUE) throw new TRPCError({ code: 'FORBIDDEN', message: 'Módulo disponível só pra Odin Compressores' })
}

export const estoqueRouter = router({
  // ── Porta-pallets ──────────────────────────────────────────────────────
  listarRacks: adminProcedure.query(async ({ ctx }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const [racks, mapa] = await Promise.all([db.query.estoquePortaPallets.findMany({
      where: eq(estoquePortaPallets.empresaId, ctx.empresaId),
      with: { vagas: { with: { maquinas: { columns: { id: true, numeroSerie: true, modelo: true, voltagem: true, pressaoBar: true, container: true, porte: true, pallet: true, dataEntrada: true, createdAt: true }, with: { ordem: { columns: { id: true, stage: true, status: true }, with: { cliente: { columns: { razaoSocial: true } } } } } } } } },
      orderBy: (r, { asc }) => [asc(r.codigo)],
    }), mapaPorPallet(ctx.empresaId)])
    // porPallet: quantas desse modelo cabem num pallet (Catálogo de Modelos).
    return racks.map((r) => ({
      ...r,
      vagas: r.vagas.map((v) => ({ ...v, maquinas: v.maquinas.map((m) => ({ ...m, porPallet: porPalletDe(mapa, m.modelo) })) })),
    }))
  }),

  criarRack: adminProcedure.input(z.object({ codigo: z.string().min(1), andaresCount: z.number().min(1).default(1), observacoes: z.string().optional() })).mutation(async ({ ctx, input }) => {
    await assertEmpresaEstoque(ctx.empresaId)
    const result = await db.insert(estoquePortaPallets).values({ empresaId: ctx.empresaId, ...input })
    return { id: Number(result.lastInsertRowid) }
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
    .input(z.object({ portaPalletId: z.number(), andar: z.number(), quantidade: z.number().min(1).max(50), capacidade: z.number().min(1).default(2) }))
    .mutation(async ({ input }) => {
      const existentes = await db.query.estoqueVagas.findMany({ where: and(eq(estoqueVagas.portaPalletId, input.portaPalletId), eq(estoqueVagas.andar, input.andar)) })
      const proximaPosicao = existentes.reduce((acc, v) => Math.max(acc, v.posicao), 0) + 1
      const criadas = []
      for (let i = 0; i < input.quantidade; i++) {
        const result = await db.insert(estoqueVagas).values({ portaPalletId: input.portaPalletId, andar: input.andar, posicao: proximaPosicao + i, capacidade: input.capacidade })
        criadas.push(Number(result.lastInsertRowid))
      }
      return { ids: criadas }
    }),

  excluirVaga: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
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
    const todas = lista.map((m) => ({ ...m, porPallet: porPalletDe(mapa, m.modelo) }))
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
        porte: z.enum(['pequeno', 'grande']).optional(),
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
        porte: z.enum(['pequeno', 'grande']).optional(),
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

  alocarVaga: adminProcedure.input(z.object({ id: z.number(), vagaId: z.number().nullable(), porte: z.enum(['pequeno', 'grande']).optional(), pallet: z.number().int().min(1).max(10).nullable().optional() })).mutation(async ({ ctx, input }) => {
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
})
