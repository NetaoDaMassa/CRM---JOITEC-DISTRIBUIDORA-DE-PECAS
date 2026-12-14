import { z } from 'zod'
import { desc, eq, inArray } from 'drizzle-orm'
import { router, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { agendaContatos, beemotikConversas, users } from '../db/schema.js'
import { acharNaAgenda, registrarConversa, telefoneE164, TIPOS_AGENDA } from '../lib/beemotik.js'
import { chaveTelefone } from '../lib/pabxone360.js'

// Agenda de contatos que não são clientes (João, 2026-12-14): fornecedor,
// transportadora, contato interno. Todo mundo logado vê e cadastra (é pra
// "podermos entrar em contato"); editar/excluir: quem cadastrou ou superAdmin.
export const agendaContatosRouter = router({
  listar: protectedProcedure
    .input(z.object({ tipo: z.enum(TIPOS_AGENDA).nullable().optional(), busca: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const rows = await db.query.agendaContatos.findMany({
        where: input.tipo ? eq(agendaContatos.tipo, input.tipo) : undefined,
        orderBy: desc(agendaContatos.atualizadoEm),
      })
      const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      const b = input.busca?.trim() ? sem(input.busca.trim()) : ''
      const dig = input.busca?.replace(/\D/g, '') ?? ''
      const filtrados = rows.filter(
        (r) => !b || sem(`${r.nome} ${r.empresa ?? ''} ${r.observacao ?? ''}`).includes(b) || (dig.length >= 4 && r.telefone.replace(/\D/g, '').includes(dig))
      )
      const uIds = [...new Set(filtrados.map((r) => r.criadoPorId).filter((x): x is number => !!x))]
      const nomes = new Map((uIds.length ? await db.select({ id: users.id, n: users.name }).from(users).where(inArray(users.id, uIds)) : []).map((u) => [u.id, u.n]))
      const contagem = { fornecedor: 0, transportadora: 0, interno: 0 }
      for (const r of await db.query.agendaContatos.findMany({ columns: { tipo: true } })) contagem[r.tipo]++
      return {
        contagem,
        contatos: filtrados.map((r) => ({
          ...r,
          criadoPor: r.criadoPorId ? nomes.get(r.criadoPorId) ?? null : null,
          podeEditar: !!ctx.user.superAdmin || r.criadoPorId === ctx.user.id,
        })),
      }
    }),

  salvar: protectedProcedure
    .input(
      z.object({
        id: z.number().optional(),
        tipo: z.enum(TIPOS_AGENDA),
        nome: z.string().trim().min(2, 'Escreva o nome'),
        empresa: z.string().trim().max(120).optional(),
        telefone: z.string().min(8),
        observacao: z.string().trim().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const tel = telefoneE164(input.telefone)
      if (!tel || !chaveTelefone(tel)) throw new Error('Telefone inválido — use DDD + número, ex. (47) 99999-8888')
      const ja = await acharNaAgenda(tel)
      if (ja && ja.id !== input.id) throw new Error('Esse telefone já está na agenda')
      const campos = { tipo: input.tipo, nome: input.nome, empresa: input.empresa || null, telefone: tel, observacao: input.observacao || null, atualizadoEm: new Date().toISOString().replace('T', ' ').slice(0, 19) }
      let id = input.id
      if (id) {
        const atual = await db.query.agendaContatos.findFirst({ where: eq(agendaContatos.id, id) })
        if (!atual) throw new Error('Contato não encontrado')
        if (!ctx.user.superAdmin && atual.criadoPorId !== ctx.user.id) throw new Error('Só quem cadastrou ou o gestor pode mudar')
        await db.update(agendaContatos).set(campos).where(eq(agendaContatos.id, id))
      } else {
        const [n] = await db.insert(agendaContatos).values({ ...campos, criadoPorId: ctx.user.id }).returning({ id: agendaContatos.id })
        id = n.id
      }
      // Conversas desse número que estavam "de fora" passam a ficar marcadas.
      const chave = chaveTelefone(tel)
      const pend = (await db.query.beemotikConversas.findMany({ where: eq(beemotikConversas.motivo, 'cliente_nao_encontrado'), columns: { sessaoId: true, contatoTelefone: true } })).filter(
        (c) => c.contatoTelefone && chaveTelefone(c.contatoTelefone) === chave
      )
      for (const c of pend) await registrarConversa(c.sessaoId)
      return { id }
    }),

  excluir: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const atual = await db.query.agendaContatos.findFirst({ where: eq(agendaContatos.id, input.id) })
    if (!atual) return { ok: true }
    if (!ctx.user.superAdmin && atual.criadoPorId !== ctx.user.id) throw new Error('Só quem cadastrou ou o gestor pode excluir')
    await db.delete(agendaContatos).where(eq(agendaContatos.id, input.id))
    // Conversas desse número voltam pra pendência (de novo "telefone não encontrado").
    const marcadas = await db.query.beemotikConversas.findMany({ where: eq(beemotikConversas.agendaContatoId, input.id), columns: { sessaoId: true } })
    for (const c of marcadas) await registrarConversa(c.sessaoId)
    return { ok: true }
  }),
})
