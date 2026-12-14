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
      getConfigBool(CONFIG_LIGADA, false),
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

  conversas: superAdminProcedure
    .input(z.object({ filtro: z.enum(['todas', 'registradas', 'fora']).default('todas') }))
    .query(async ({ input }) => {
      const registrada = or(isNotNull(beemotikConversas.registroContatoId), isNotNull(beemotikConversas.prospeccaoRegistroId), isNotNull(beemotikConversas.leadId))
      const where = input.filtro === 'registradas' ? registrada : input.filtro === 'fora' ? and(isNull(beemotikConversas.registroContatoId), isNull(beemotikConversas.prospeccaoRegistroId), isNull(beemotikConversas.leadId)) : undefined
      const rows = await db.query.beemotikConversas.findMany({ where, orderBy: desc(beemotikConversas.iniciadaEm), limit: 300 })
      const uIds = [...new Set(rows.map((r) => r.userId).filter((x): x is number => !!x))]
      const cIds = [...new Set(rows.map((r) => r.clienteId).filter((x): x is number => !!x))]
      const lIds = [...new Set(rows.map((r) => r.leadId).filter((x): x is number => !!x))]
      const nomesU = new Map((uIds.length ? await db.select({ id: users.id, n: users.name }).from(users).where(inArray(users.id, uIds)) : []).map((r) => [r.id, r.n]))
      const nomesC = new Map((cIds.length ? await db.select({ id: clientes.id, n: clientes.razaoSocial }).from(clientes).where(inArray(clientes.id, cIds)) : []).map((r) => [r.id, r.n]))
      const nomesL = new Map((lIds.length ? await db.select({ id: leads.id, n: leads.name }).from(leads).where(inArray(leads.id, lIds)) : []).map((r) => [r.id, r.n]))
      return rows.map((r) => ({
        ...r,
        vendedor: r.userId ? nomesU.get(r.userId) ?? null : null,
        cliente: r.clienteId ? nomesC.get(r.clienteId) ?? null : r.leadId ? nomesL.get(r.leadId) ?? null : null,
        onde: r.registroContatoId ? 'card' : r.prospeccaoRegistroId ? 'prospeccao' : r.leadId ? 'lead' : null,
        motivoTexto: r.motivo ? ROTULO_MOTIVO_BEEMOTIK[r.motivo] ?? r.motivo : null,
      }))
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
