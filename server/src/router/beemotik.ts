import { z } from 'zod'
import { desc, eq, inArray, isNotNull, isNull, and, or, sql } from 'drizzle-orm'
import { router, superAdminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { beemotikConversas, beemotikNumeros, clientes, empresas, leads, users } from '../db/schema.js'
import { getConfigBool, getConfigTexto, setConfig } from '../lib/configuracoes.js'
import { CONFIG_LIGADA, CONFIG_SEGREDO, CONFIG_ULTIMO_AVISO, CONFIG_ULTIMO_TESTE, normalizarNumeroCanal, registrarConversa, ROTULO_MOTIVO_BEEMOTIK } from '../lib/beemotik.js'

// Tela /admin/beemotik (só superAdmin): segredo, ligar/desligar, número de
// WhatsApp × vendedor e as conversas que chegaram. Ver lib/beemotik.ts.
export const beemotikRouter = router({
  status: superAdminProcedure.query(async () => {
    const [segredo, ligada, ultimoAviso, ultimoTeste] = await Promise.all([
      getConfigTexto(CONFIG_SEGREDO),
      getConfigBool(CONFIG_LIGADA, true),
      getConfigTexto(CONFIG_ULTIMO_AVISO),
      getConfigTexto(CONFIG_ULTIMO_TESTE),
    ])
    return { segredoConfigurado: !!segredo, ligada, ultimoAviso, ultimoTeste }
  }),

  salvarConfig: superAdminProcedure
    .input(z.object({ segredo: z.string().optional(), ligada: z.boolean() }))
    .mutation(async ({ input }) => {
      const s = input.segredo?.trim()
      if (s) {
        if (!/^whsec_[A-Za-z0-9+/=]+$/.test(s)) throw new Error('O segredo da Beemotik começa com "whsec_". Confira se copiou inteiro.')
        await setConfig(CONFIG_SEGREDO, s)
      }
      if (input.ligada && !(await getConfigTexto(CONFIG_SEGREDO))) throw new Error('Cole o segredo antes de ligar.')
      await setConfig(CONFIG_LIGADA, input.ligada ? '1' : '0')
      return { ok: true }
    }),

  numeros: superAdminProcedure.query(async () => {
    const nums = await db.query.beemotikNumeros.findMany()
    const contagem = new Map(
      (
        await db
          .select({ numero: beemotikConversas.canalNumero, total: sql<number>`count(*)` })
          .from(beemotikConversas)
          .groupBy(beemotikConversas.canalNumero)
      ).map((r) => [r.numero, Number(r.total)])
    )
    const usuarios = await db
      .select({ id: users.id, name: users.name, role: users.role, empresa: empresas.nome })
      .from(users)
      .innerJoin(empresas, eq(empresas.id, users.empresaId))
      .where(eq(users.isActive, true))
      .orderBy(users.name)
    return {
      numeros: nums
        .map((n) => ({ numero: n.numero, userId: n.userId, conversas: contagem.get(n.numero) ?? 0 }))
        .sort((a, b) => Number(!!a.userId) - Number(!!b.userId) || a.numero.localeCompare(b.numero)),
      usuarios,
    }
  }),

  salvarNumero: superAdminProcedure
    .input(z.object({ numero: z.string().min(8), userId: z.number().nullable() }))
    .mutation(async ({ input }) => {
      const numero = normalizarNumeroCanal(input.numero)
      if (numero.length < 12) throw new Error('Número incompleto: use DDI + DDD + número, ex. +55 47 99999-8888')
      await db
        .insert(beemotikNumeros)
        .values({ numero, userId: input.userId })
        .onConflictDoUpdate({ target: beemotikNumeros.numero, set: { userId: input.userId, atualizadoEm: sql`(datetime('now'))` } })
      // Conversas desse número que ficaram de fora por falta de vendedor.
      let registradas = 0
      if (input.userId) {
        const pend = await db.query.beemotikConversas.findMany({
          where: and(eq(beemotikConversas.canalNumero, numero), eq(beemotikConversas.motivo, 'numero_sem_vendedor')),
          columns: { sessaoId: true },
        })
        for (const p of pend) {
          await registrarConversa(p.sessaoId)
          registradas++
        }
      }
      return { ok: true, reprocessadas: registradas }
    }),

  removerNumero: superAdminProcedure.input(z.object({ numero: z.string() })).mutation(async ({ input }) => {
    await db.delete(beemotikNumeros).where(eq(beemotikNumeros.numero, input.numero))
    return { ok: true }
  }),

  // Lista com filtros (João, 2026-12-14): empresa, vendedor, período,
  // situação e busca. Empresa = a do cliente/lead; sem cliente, a do vendedor.
  // Vendedor = quem conversou; sem isso, o dono atual do número.
  conversas: superAdminProcedure
    .input(
      z.object({
        filtro: z.enum(['todas', 'registradas', 'fora']).default('todas'),
        empresaId: z.number().nullable().optional(),
        userId: z.number().nullable().optional(),
        de: z.string().optional(), // YYYY-MM-DD (dia BR)
        ate: z.string().optional(),
        busca: z.string().optional(),
      })
    )
    .query(async ({ input }) => {
      // Dia BR → UTC (Brasília = UTC-3).
      const deUtc = input.de ? `${input.de} 03:00:00` : null
      const ateUtc = input.ate ? new Date(new Date(`${input.ate}T03:00:00Z`).getTime() + 864e5).toISOString().replace('T', ' ').slice(0, 19) : null
      const conds = [
        deUtc ? sql`${beemotikConversas.iniciadaEm} >= ${deUtc}` : undefined,
        ateUtc ? sql`${beemotikConversas.iniciadaEm} < ${ateUtc}` : undefined,
      ].filter(Boolean)
      const rows = await db.query.beemotikConversas.findMany({
        where: conds.length ? and(...(conds as never[])) : undefined,
        orderBy: desc(beemotikConversas.iniciadaEm),
        limit: 5000,
      })
      const donoNumero = new Map((await db.query.beemotikNumeros.findMany()).map((n) => [n.numero, n.userId]))
      const vendedorDe = (r: (typeof rows)[number]) => r.userId ?? (r.canalNumero ? donoNumero.get(r.canalNumero) ?? null : null)
      const uIds = [...new Set(rows.map(vendedorDe).filter((x): x is number => !!x))]
      const cIds = [...new Set(rows.map((r) => r.clienteId).filter((x): x is number => !!x))]
      const lIds = [...new Set(rows.map((r) => r.leadId).filter((x): x is number => !!x))]
      const us = uIds.length ? await db.select({ id: users.id, n: users.name, e: users.empresaId }).from(users).where(inArray(users.id, uIds)) : []
      const nomesU = new Map(us.map((r) => [r.id, r.n]))
      const empU = new Map(us.map((r) => [r.id, r.e]))
      const nomesC = new Map((cIds.length ? await db.select({ id: clientes.id, n: clientes.razaoSocial }).from(clientes).where(inArray(clientes.id, cIds)) : []).map((r) => [r.id, r.n]))
      const nomesL = new Map((lIds.length ? await db.select({ id: leads.id, n: leads.name }).from(leads).where(inArray(leads.id, lIds)) : []).map((r) => [r.id, r.n]))
      const todasEmpresas = await db.select({ id: empresas.id, nome: empresas.nome }).from(empresas)
      const nomeEmp = new Map(todasEmpresas.map((e) => [e.id, e.nome]))

      const completas = rows.map((r) => {
        const vend = vendedorDe(r)
        const empresaId = r.empresaId ?? (vend ? empU.get(vend) ?? null : null)
        const onde = r.registroContatoId ? 'card' : r.prospeccaoRegistroId ? 'prospeccao' : r.leadId ? 'lead' : null
        return {
          ...r,
          vendedorId: vend,
          vendedor: vend ? nomesU.get(vend) ?? null : null,
          empresaId,
          empresa: empresaId ? nomeEmp.get(empresaId) ?? null : null,
          cliente: r.clienteId ? nomesC.get(r.clienteId) ?? null : r.leadId ? nomesL.get(r.leadId) ?? null : null,
          onde,
          motivoTexto: r.motivo ? ROTULO_MOTIVO_BEEMOTIK[r.motivo] ?? r.motivo : null,
        }
      })
      const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      const busca = input.busca?.trim() ? semAcento(input.busca.trim()) : ''
      const buscaDig = input.busca?.replace(/\D/g, '') ?? ''
      // Opções dos filtros saem do período inteiro (antes de empresa/vendedor).
      const opcoesEmpresas = [...new Map(completas.filter((c) => c.empresaId).map((c) => [c.empresaId!, c.empresa ?? `#${c.empresaId}`])).entries()]
        .map(([id, nome]) => ({ id, nome }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      const base = completas.filter(
        (c) =>
          (!input.empresaId || c.empresaId === input.empresaId) &&
          (!busca ||
            semAcento(`${c.cliente ?? ''} ${c.contatoNome ?? ''} ${c.vendedor ?? ''} ${c.resumo ?? ''}`).includes(busca) ||
            (buscaDig.length >= 4 && `${c.contatoTelefone ?? ''} ${c.canalNumero ?? ''}`.replace(/\D/g, '').includes(buscaDig)))
      )
      const opcoesVendedores = [...new Map(base.filter((c) => c.vendedorId).map((c) => [c.vendedorId!, c.vendedor ?? `#${c.vendedorId}`])).entries()]
        .map(([id, nome]) => ({ id, nome }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      const doVendedor = base.filter((c) => !input.userId || c.vendedorId === input.userId)
      const totais = {
        todas: doVendedor.length,
        registradas: doVendedor.filter((c) => c.onde).length,
        fora: doVendedor.filter((c) => !c.onde).length,
      }
      const lista = doVendedor.filter((c) => (input.filtro === 'registradas' ? !!c.onde : input.filtro === 'fora' ? !c.onde : true))
      return { totais, opcoesEmpresas, opcoesVendedores, lista: lista.slice(0, 500), cortou: lista.length > 500 }
    }),

  // Tenta de novo as que ficaram de fora (ex.: depois de ligar a integração
  // ou cadastrar o cliente). Não registra nada 2x.
  tentarDeNovo: superAdminProcedure.input(z.object({ sessaoId: z.string().optional() })).mutation(async ({ input }) => {
    const alvos = input.sessaoId
      ? [{ sessaoId: input.sessaoId }]
      : await db.query.beemotikConversas.findMany({ where: isNotNull(beemotikConversas.motivo), columns: { sessaoId: true }, limit: 1000 })
    for (const a of alvos) await registrarConversa(a.sessaoId)
    const [{ fora }] = await db.select({ fora: sql<number>`count(*)` }).from(beemotikConversas).where(isNotNull(beemotikConversas.motivo))
    return { tentadas: alvos.length, aindaFora: Number(fora) }
  }),
})
