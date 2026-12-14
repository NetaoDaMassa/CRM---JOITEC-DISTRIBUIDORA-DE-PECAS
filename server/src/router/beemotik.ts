import { z } from 'zod'
import { desc, eq, inArray, isNotNull, isNull, and, or, sql } from 'drizzle-orm'
import { router, protectedProcedure, superAdminProcedure } from './_base.js'
import { idsDaPessoa } from '../lib/metaLigacoes.js'
import { db } from '../db/client.js'
import { agendaContatos, beemotikConversas, beemotikNumeros, clienteTelefones, clientes, empresas, leadHistory, leads, users } from '../db/schema.js'
import { getRegionIdByDDD } from '../lib/leadsRoundRobin.js'
import { chaveTelefone, contasDaPessoa } from '../lib/pabxone360.js'
import { registrarAuditoria } from '../lib/auditoria.js'
import { getConfigBool, getConfigTexto, setConfig } from '../lib/configuracoes.js'
import { acharNaAgenda, TIPOS_AGENDA, telefoneE164, CONFIG_LIGADA, CONFIG_SEGREDO, CONFIG_ULTIMO_AVISO, CONFIG_ULTIMO_TESTE, normalizarNumeroCanal, registrarConversa, ROTULO_MOTIVO_BEEMOTIK } from '../lib/beemotik.js'

const entradaConversas = z.object({
        filtro: z.enum(['todas', 'registradas', 'fora', 'outros']).default('todas'),
        empresaId: z.number().nullable().optional(),
        userId: z.number().nullable().optional(),
        de: z.string().optional(), // YYYY-MM-DD (dia BR)
        ate: z.string().optional(),
        busca: z.string().optional(),
      })

// soDe = só conversas desses vendedores (tela do vendedor); null = todas.
async function listarConversas(input: z.infer<typeof entradaConversas>, soDe: number[] | null) {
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
      const agIds = [...new Set(rows.map((r) => r.agendaContatoId).filter((x): x is number => !!x))]
      const agenda = new Map((agIds.length ? await db.query.agendaContatos.findMany({ where: inArray(agendaContatos.id, agIds) }) : []).map((a) => [a.id, a]))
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
          cliente: r.clienteId
            ? nomesC.get(r.clienteId) ?? null
            : r.leadId
              ? nomesL.get(r.leadId) ?? null
              : r.agendaContatoId && agenda.get(r.agendaContatoId)
                ? [agenda.get(r.agendaContatoId)!.nome, agenda.get(r.agendaContatoId)!.empresa].filter(Boolean).join(' · ')
                : null,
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
      const doVendedor = base.filter((c) => (!input.userId || c.vendedorId === input.userId) && (!soDe || (c.vendedorId != null && soDe.includes(c.vendedorId))))
      // 'outros' = fornecedor/transportadora/interno (Agenda de contatos): não é pendência.
      const ehOutro = (c: { onde: string | null; motivo: string | null }) => !c.onde && (TIPOS_AGENDA as readonly string[]).includes(c.motivo ?? '')
      const totais = {
        todas: doVendedor.length,
        registradas: doVendedor.filter((c) => c.onde).length,
        fora: doVendedor.filter((c) => !c.onde && !ehOutro(c)).length,
        outros: doVendedor.filter(ehOutro).length,
      }
      const lista = doVendedor.filter((c) =>
        input.filtro === 'registradas' ? !!c.onde : input.filtro === 'fora' ? !c.onde && !ehOutro(c) : input.filtro === 'outros' ? ehOutro(c) : true
      )
      return { totais, opcoesEmpresas, opcoesVendedores, lista: lista.slice(0, 500), cortou: lista.length > 500 }
    }

// Quem pode mexer numa conversa: superAdmin, ou o vendedor dela.
async function conversaDaPessoa(sessaoId: string, user: { id: number; superAdmin?: boolean | null }) {
  const conv = await db.query.beemotikConversas.findFirst({ where: eq(beemotikConversas.sessaoId, sessaoId) })
  if (!conv) throw new Error('Conversa não encontrada')
  const dono = conv.userId ?? (conv.canalNumero ? (await db.query.beemotikNumeros.findFirst({ where: eq(beemotikNumeros.numero, conv.canalNumero) }))?.userId ?? null : null)
  const ids = user.superAdmin ? null : await idsDaPessoa(user.id)
  if (ids && (!dono || !ids.includes(dono))) throw new Error('Essa conversa não é sua')
  return { conv, dono, ids }
}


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
  conversas: superAdminProcedure.input(entradaConversas).query(({ input }) => listarConversas(input, null)),

  // Tela do vendedor "Meu WhatsApp" (João, 2026-12-14): cada um vê só as
  // conversas dele e vincula o telefone a cliente da carteira dele.
  meuResumo: protectedProcedure.query(async ({ ctx }) => {
    const ids = await idsDaPessoa(ctx.user.id)
    const nums = await db.query.beemotikNumeros.findMany({ where: inArray(beemotikNumeros.userId, ids) })
    if (!nums.length) return { temNumero: false, pendentes: 0 }
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)` })
      .from(beemotikConversas)
      .where(and(eq(beemotikConversas.motivo, 'cliente_nao_encontrado'), or(inArray(beemotikConversas.userId, ids), inArray(beemotikConversas.canalNumero, nums.map((x) => x.numero)))))
    return { temNumero: true, pendentes: Number(n) }
  }),

  minhasConversas: protectedProcedure
    .input(entradaConversas)
    .query(async ({ ctx, input }) => listarConversas({ ...input, empresaId: null, userId: null }, await idsDaPessoa(ctx.user.id))),

  // Telefone que não está em cliente nenhum (João, 2026-12-14): busca o
  // cliente nas empresas do vendedor da conversa e grava o telefone no
  // cadastro dele — daí a conversa (e as próximas desse número) registram.
  buscarClientes: protectedProcedure
    .input(z.object({ sessaoId: z.string(), termo: z.string().min(2) }))
    .query(async ({ ctx, input }) => {
      const { dono, ids } = await conversaDaPessoa(input.sessaoId, ctx.user)
      const empresaIds = dono ? [...new Set((await contasDaPessoa(dono)).map((c) => c.empresaId))] : []
      const t = `%${input.termo.trim()}%`
      const dig = input.termo.replace(/\D/g, '')
      const rows = await db
        .select({
          id: clientes.id,
          razaoSocial: clientes.razaoSocial,
          codigo: clientes.codigo,
          cnpj: clientes.cnpj,
          cpf: clientes.cpf,
          cidade: clientes.cidade,
          estado: clientes.estado,
          telefone: clientes.telefoneWhatsapp,
          empresa: empresas.nome,
          vendedor: users.name,
        })
        .from(clientes)
        .innerJoin(empresas, eq(empresas.id, clientes.empresaId))
        .leftJoin(users, eq(users.id, clientes.vendedorAtualId))
        .where(
          and(
            isNull(clientes.deletedAt),
            empresaIds.length ? inArray(clientes.empresaId, empresaIds) : undefined,
            // Vendedor só vincula a cliente da carteira dele.
            ids ? inArray(clientes.vendedorAtualId, ids) : undefined,
            or(
              sql`${clientes.razaoSocial} like ${t}`,
              sql`${clientes.codigo} like ${t}`,
              dig.length >= 5 ? sql`replace(replace(replace(coalesce(${clientes.cnpj}, ${clientes.cpf}, ''), '.', ''), '/', ''), '-', '') like ${'%' + dig + '%'}` : undefined
            )
          )
        )
        .orderBy(clientes.razaoSocial)
        .limit(20)
      return { soDoVendedor: empresaIds.length > 0, soCarteira: !!ids, clientes: rows }
    }),

  vincularCliente: protectedProcedure
    .input(z.object({ sessaoId: z.string(), clienteId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const { conv, ids } = await conversaDaPessoa(input.sessaoId, ctx.user)
      if (!conv.contatoTelefone) throw new Error('Essa conversa não tem telefone do cliente')
      const cli = await db.query.clientes.findFirst({ where: eq(clientes.id, input.clienteId) })
      if (!cli || cli.deletedAt) throw new Error('Cliente não encontrado')
      if (ids && (!cli.vendedorAtualId || !ids.includes(cli.vendedorAtualId))) throw new Error('Esse cliente não é da sua carteira')
      const chave = chaveTelefone(conv.contatoTelefone)
      if (!chave) throw new Error('Telefone inválido')
      // "+5547996493773" → "(47) 99649-3773", igual o resto do cadastro.
      const d = conv.contatoTelefone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
      const formatado = d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : conv.contatoTelefone
      const extras = await db.query.clienteTelefones.findMany({ where: eq(clienteTelefones.clienteId, cli.id) })
      const jaTem = [cli.telefoneWhatsapp, ...extras.map((e) => e.numero)].some((n) => n && chaveTelefone(n) === chave)
      if (!jaTem) {
        if (!cli.telefoneWhatsapp?.trim()) {
          await db.update(clientes).set({ telefoneWhatsapp: formatado }).where(eq(clientes.id, cli.id))
          await registrarAuditoria({ tabela: 'clientes', registroId: cli.id, acao: 'editar', campo: 'telefoneWhatsapp', valorAnterior: cli.telefoneWhatsapp, valorNovo: `${formatado} (Beemotik)`, alteradoPor: ctx.user.id })
        } else {
          await db.insert(clienteTelefones).values({ clienteId: cli.id, numero: formatado, rotulo: 'WhatsApp (Beemotik)' })
          await registrarAuditoria({ tabela: 'cliente_telefones', registroId: cli.id, acao: 'criar', campo: 'numero', valorNovo: `${formatado} (Beemotik)`, alteradoPor: ctx.user.id })
        }
      }
      // Esta e as outras conversas desse telefone que tinham ficado de fora.
      const mesmas = await db.query.beemotikConversas.findMany({
        where: and(eq(beemotikConversas.contatoTelefone, conv.contatoTelefone), isNotNull(beemotikConversas.motivo), ids ? or(inArray(beemotikConversas.userId, ids), eq(beemotikConversas.sessaoId, conv.sessaoId)) : undefined),
        columns: { sessaoId: true },
      })
      for (const m of mesmas) await registrarConversa(m.sessaoId)
      const depois = await db.query.beemotikConversas.findFirst({ where: eq(beemotikConversas.sessaoId, input.sessaoId) })
      return {
        telefoneGravado: !jaTem,
        conversas: mesmas.length,
        registrada: !!(depois?.registroContatoId || depois?.prospeccaoRegistroId || depois?.leadId),
        motivo: depois?.motivo ? ROTULO_MOTIVO_BEEMOTIK[depois.motivo] ?? depois.motivo : null,
      }
    }),

  // "Criar como lead" (João, 2026-12-14): telefone que não é de cliente
  // nenhum vira lead do vendedor da conversa — já com o contato contado.
  opcoesLead: protectedProcedure.input(z.object({ sessaoId: z.string() })).query(async ({ ctx, input }) => {
    const { dono } = await conversaDaPessoa(input.sessaoId, ctx.user)
    if (!dono) return { empresas: [] as { id: number; nome: string }[] }
    const contas = await contasDaPessoa(dono)
    const es = await db.select({ id: empresas.id, nome: empresas.nome }).from(empresas).where(inArray(empresas.id, contas.map((c) => c.empresaId)))
    const dele = (await db.query.users.findFirst({ where: eq(users.id, dono), columns: { empresaId: true } }))?.empresaId
    return { empresas: es.sort((a, b) => Number(b.id === dele) - Number(a.id === dele) || a.nome.localeCompare(b.nome, 'pt-BR')) }
  }),

  criarLead: protectedProcedure
    .input(z.object({ sessaoId: z.string(), nome: z.string().trim().min(2, 'Escreva o nome do lead'), empresaId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      const { conv, dono, ids } = await conversaDaPessoa(input.sessaoId, ctx.user)
      if (!dono) throw new Error('Ligue o número dessa conversa a um vendedor antes')
      if (!conv.contatoTelefone) throw new Error('Essa conversa não tem telefone do cliente')
      const contas = await contasDaPessoa(dono)
      const conta = input.empresaId ? contas.find((c) => c.empresaId === input.empresaId) : contas.find((c) => c.id === dono) ?? contas[0]
      if (!conta) throw new Error('O vendedor não tem conta nessa empresa')
      const d = conv.contatoTelefone.replace(/\D/g, '')
      const br = d.startsWith('55') && (d.length === 12 || d.length === 13)
      const ddd = br ? Number(d.slice(2, 4)) : null
      const phone = br ? d.slice(4) : `+${d}`
      // Mesmo telefone já em lead dessa empresa: não duplica.
      const chave = chaveTelefone(conv.contatoTelefone)
      const existentes = await db.query.leads.findMany({
        where: and(eq(leads.empresaId, conta.empresaId), isNull(leads.deletedAt)),
        columns: { id: true, ddd: true, phone: true, name: true },
      })
      const igual = existentes.find((l) => {
        const t = l.phone ? (l.phone.replace(/\D/g, '').length <= 9 && l.ddd ? `${l.ddd}${l.phone}` : l.phone) : null
        return t && chave && chaveTelefone(t) === chave
      })
      if (igual) throw new Error(`Esse telefone já é do lead "${igual.name}" — atualize a página que a conversa deve entrar sozinha.`)
      const agoraIso = new Date().toISOString()
      const [novo] = await db
        .insert(leads)
        .values({
          empresaId: conta.empresaId,
          name: input.nome,
          phone,
          ddd,
          source: 'whatsapp',
          observations: `Criado a partir de conversa no WhatsApp lida pela Beemotik.${conv.resumo ? `\nResumo: ${conv.resumo}` : ''}`,
          status: 'novo',
          vendorId: conta.id,
          regionId: ddd ? await getRegionIdByDDD(ddd, conta.empresaId) : null,
          assignedAt: agoraIso,
          statusChangedAt: agoraIso,
        })
        .returning({ id: leads.id })
      await db.insert(leadHistory).values({
        empresaId: conta.empresaId,
        leadId: novo.id,
        userId: ctx.user.id,
        action: 'criado',
        toStatus: 'novo',
        details: 'Lead criado a partir de conversa no WhatsApp (Beemotik)',
      })
      const mesmas = await db.query.beemotikConversas.findMany({
        where: and(eq(beemotikConversas.contatoTelefone, conv.contatoTelefone), isNotNull(beemotikConversas.motivo), ids ? or(inArray(beemotikConversas.userId, ids), eq(beemotikConversas.sessaoId, conv.sessaoId)) : undefined),
        columns: { sessaoId: true },
      })
      for (const m of mesmas) await registrarConversa(m.sessaoId)
      const depois = await db.query.beemotikConversas.findFirst({ where: eq(beemotikConversas.sessaoId, input.sessaoId) })
      return { leadId: novo.id, registrada: !!depois?.leadId, conversas: mesmas.length }
    }),

  // "Não é cliente" (João, 2026-12-14): fornecedor, transportadora ou
  // contato interno. Vai pra Agenda de contatos e as conversas desse número
  // (essa e as próximas) ficam marcadas com o tipo, sem virar pendência.
  classificarContato: protectedProcedure
    .input(
      z.object({
        sessaoId: z.string(),
        tipo: z.enum(TIPOS_AGENDA),
        nome: z.string().trim().min(2, 'Escreva o nome do contato'),
        empresa: z.string().trim().max(120).optional(),
        observacao: z.string().trim().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { conv } = await conversaDaPessoa(input.sessaoId, ctx.user)
      if (!conv.contatoTelefone) throw new Error('Essa conversa não tem telefone')
      const tel = telefoneE164(conv.contatoTelefone) ?? conv.contatoTelefone
      const ja = await acharNaAgenda(tel)
      const campos = { tipo: input.tipo, nome: input.nome, empresa: input.empresa || null, observacao: input.observacao || null, atualizadoEm: sql`(datetime('now'))` }
      let id: number
      if (ja) {
        await db.update(agendaContatos).set(campos).where(eq(agendaContatos.id, ja.id))
        id = ja.id
      } else {
        const [n] = await db.insert(agendaContatos).values({ ...campos, telefone: tel, criadoPorId: ctx.user.id }).returning({ id: agendaContatos.id })
        id = n.id
      }
      const mesmas = await db.query.beemotikConversas.findMany({
        where: and(eq(beemotikConversas.contatoTelefone, conv.contatoTelefone), isNotNull(beemotikConversas.motivo)),
        columns: { sessaoId: true },
      })
      for (const m of mesmas) await registrarConversa(m.sessaoId)
      return { agendaContatoId: id, conversas: mesmas.length }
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
