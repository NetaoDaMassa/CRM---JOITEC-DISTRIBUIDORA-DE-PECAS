import { z } from 'zod'
import { criarFiltroLead } from '../lib/leadBusca.js'
import fs from 'fs'
import path from 'path'
import { eq, and, isNull, isNotNull, inArray, sql } from 'drizzle-orm'
import { conversaDoLead } from '../lib/whatsapp/capturaLeads.js'
import { router, protectedProcedure, adminProcedure, superAdminProcedure, gestorFeatureProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import {
  leads,
  leadNotes,
  leadHistory, leadTelefones,
  leadAttachments,
  leadContactAttempts,
  leadTrackingVisitors,
  users,
  notifications,
  empresas,
  clientes,
  carteiraHistorico,
  funilMensal,
  propostas,
  ordemDetalhes,
  leadCampaigns,
  leadRegionVendedores,
} from '../db/schema.js'
import { getVendorByDDD, getRegionIdByDDD, assignNextVendor } from '../lib/leadsRoundRobin.js'
import { validateNextContactLimit, LEADS_MAX_DIAS_PROXIMO_CONTATO_PADRAO, toLocalDateKey, toUtcISO } from '../lib/businessHours.js'
import { getConfigNumero } from '../lib/configuracoes.js'
import { enviarEventoMeta } from '../lib/metaConversionsApi.js'
import { cnpjValido, limparCnpj } from '../lib/cnpj.js'
import { documentoValido, normalizarDocumento } from '../lib/documentoCliente.js'
import { conferirPreCadastro, garantirCodigoL } from '../lib/preCadastroOdin.js'
import { cpfValido, limparCpf } from '../lib/cpf.js'
import { REGIAO_VALUES } from '../lib/regiao.js'
import { mesReferenciaAtual, hojeBrString } from '../lib/dataBr.js'
import { notificarGestores, sincronizarPropostaDoLead } from '../lib/propostasGates.js'
import { historicoLojaDoLead } from '../lib/lojaLeadHistorico.js'
import { lerLeadDoPrint } from '../lib/leadPorPrint.js'
import {
  STATUS_VALUES,
  SEGMENT_VALUES,
  CHANNEL_VALUES,
  RESULT_VALUES,
  PAYMENT_METHOD_VALUES,
  STATUS_FIELD_LABELS,
  isTerminalStatus,
  isStatusAllowedForCompany,
  getMissingRequiredFields,
  getLeadEffectiveDate,
  empresaSemSap,
  leadSemCodigoSap,
} from '../lib/leadsStatus.js'
import { travarDuplicado } from '../lib/clienteDuplicado.js'

// Portado de /Users/weslley/Documents/odin-tubos-crm--master/server/src/router/leads.ts
// (fase 1 do plano em /Users/weslley/.claude/plans/stateful-soaring-moore.md — núcleo
// só, sem SLA dashboard/histórico de transferências/motor de alertas automáticos).
//
// Adaptações deliberadas em relação ao sistema de origem:
// 1. Reaproveita a tabela `notifications` que já existe aqui (vendedorId/clienteId
//    opcional/type livre/title/message) em vez de portar a tabela própria do sistema
//    antigo — por isso as notificações daqui não têm link direto pro lead (sem coluna
//    `leadId`), são só um aviso ("você tem um lead novo"), sem deep-link.
// 2. Fila de revisão de "desqualificado": o sistema antigo usava o campo `read` da
//    notificação (não linkada aqui) pra saber se um lead desqualificado ainda estava
//    pendente de revisão. Aqui isso é decidido direto pelo `leadHistory`: o evento mais
//    recente do lead entre "entrou em desqualificado" e "desqualificação aprovada" —
//    se o mais recente for a entrada, ainda está pendente.
// 3. "Admin da empresa" pra quem o lead desqualificado é reatribuído (na Odin
//    Compressores, desde 2026-11-25, o lead não muda de dono — só o aviso vai
//    pra esse admin): o sistema antigo
//    tinha sempre um usuário fixo `username: 'admin'` por empresa. Aqui uma empresa pode
//    ter mais de um admin, então prioriza o superAdmin "dono" da empresa (se existir) e
//    cai pro primeiro admin comum encontrado.

// Quantos dias úteis pra frente dá pra agendar o próximo contato de um lead
// em "Abordagem". Por empresa (chave `leads_max_dias_proximo_contato_<id>`
// em Configurações) — a Odin Compressores tem ciclo mais longo, pedido do
// João 2026-09-09. Sem config própria, cai no padrão do businessHours.
async function abordagemMaxDiasUteis(empresaId: number): Promise<number> {
  return getConfigNumero(`leads_max_dias_proximo_contato_${empresaId}`, LEADS_MAX_DIAS_PROXIMO_CONTATO_PADRAO)
}

// Etapas a partir das quais dá pra transferir um lead da Odin Compressores
// pra Propostas (ver transferirParaPropostas abaixo) — pedido do João,
// 2026-08-31: libera já em "Em Negociação", não só em "Ganho".
const ETAPAS_TRANSFERIVEIS_PROPOSTA = ['em_negociacao', 'ganho']

// Mesmo critério de "atrasado" usado na exibição (getLeadContactUrgency em
// leadsShared.ts — compara só a data, ignora hora). Usado pra não deixar o
// lead preso "atrasado pra sempre": se ele já estava atrasado e o vendedor
// registra outro contato sem marcar um novo próximo contato, o atraso
// velho é limpo em vez de carregado adiante (achado do João, 2026-09-01).
function isNextContactOverdue(nextContactAt: string | null): boolean {
  if (!nextContactAt) return false
  const data = new Date(nextContactAt.replace(' ', 'T'))
  data.setHours(0, 0, 0, 0)
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  return data.getTime() < hoje.getTime()
}

async function validateLeadNextContact(
  lead: { status: string; empresaId: number },
  nextContactAt: string | null | undefined
): Promise<void> {
  if (nextContactAt && lead.status === 'abordagem') {
    const error = validateNextContactLimit(nextContactAt, await abordagemMaxDiasUteis(lead.empresaId))
    if (error) throw new Error(error)
  }
}

async function empresaSlug(empresaId: number): Promise<string> {
  const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId), columns: { slug: true } })
  if (!empresa) throw new Error('Empresa não encontrada')
  return empresa.slug
}

// Ver adaptação (3) acima.
async function findEmpresaAdmin(empresaId: number): Promise<{ id: number; name: string } | null> {
  return (
    (await db.query.users.findFirst({
      where: and(eq(users.empresaId, empresaId), eq(users.role, 'admin')),
      orderBy: (u, { desc }) => [desc(u.superAdmin)],
      columns: { id: true, name: true },
    })) ?? null
  )
}

// Vendedor com qualquer poder de gestor liberado em Permissões (pedido do
// João, 2026-09-30 — a Emily é vendedora E gestora numa conta só) enxerga
// lead de qualquer um, igual admin — sem nenhuma das features, continua
// restrito à própria carteira.
async function vendedorVeTudo(userId: number): Promise<boolean> {
  return (
    (await temFeature(userId, 'leads_transferir')) ||
    (await temFeature(userId, 'leads_excluir')) ||
    (await temFeature(userId, 'leads_gerenciar_todos'))
  )
}

export const leadsRouter = router({
  // Leads parados em "Novo" por vendedor — pro slide "Leads aguardando" do
  // Painel de TV. Antes vinha do CRM de marketing externo (odin-tubos-crm,
  // cruzado por username); trocado 2026-08-28 pra ler direto da tabela
  // `leads` daqui, já que os leads de verdade agora moram no Joitec CRM (o
  // sistema antigo tinha dado desatualizado — ex: vendedor sem lead nenhum
  // aqui ainda aparecia lá).
  aguardandoPorVendedor: protectedProcedure.query(async ({ ctx }) => {
    const abertos = await db.query.leads.findMany({
      where: and(eq(leads.empresaId, ctx.empresaId), eq(leads.status, 'novo'), isNull(leads.deletedAt)),
      columns: { id: true, vendorId: true },
    })

    const vendedoresLocais = await db.query.users.findMany({
      where: eq(users.empresaId, ctx.empresaId),
      columns: { id: true, name: true, fotoUrl: true },
    })
    const porId = new Map(vendedoresLocais.map((v) => [v.id, v]))

    const contagemPorVendedor = new Map<number, number>()
    let semVendedor = 0
    for (const l of abertos) {
      if (l.vendorId == null) {
        semVendedor++
        continue
      }
      contagemPorVendedor.set(l.vendorId, (contagemPorVendedor.get(l.vendorId) ?? 0) + 1)
    }

    const vendedores = [...contagemPorVendedor.entries()]
      .map(([vendorId, leadsNovo]) => {
        const local = porId.get(vendorId)
        return { id: vendorId, nome: local?.name ?? `Vendedor #${vendorId}`, fotoUrl: local?.fotoUrl ?? null, leadsNovo }
      })
      .sort((a, b) => b.leadsNovo - a.leadsNovo)

    return { totalLeadsNovo: abertos.length, semVendedor, vendedores }
  }),

  list: protectedProcedure
    .input(
      z.object({
        status: z.enum(STATUS_VALUES).optional(),
        vendorId: z.number().optional(),
        segment: z.enum(SEGMENT_VALUES).optional(),
        search: z.string().optional(),
        dateFrom: z.string().optional(),
        dateTo: z.string().optional(),
        fromSite: z.boolean().optional(),
        fromEmailMarketing: z.boolean().optional(),
        page: z.number().default(1),
        pageSize: z.number().default(50),
      })
    )
    .query(async ({ ctx, input }) => {
      const { page, pageSize, search, status, vendorId, segment, dateFrom, dateTo, fromSite, fromEmailMarketing } = input
      const offset = (page - 1) * pageSize

      const rawLeads = await db.query.leads.findMany({
        where: and(eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt)),
        with: {
          vendor: { columns: { passwordHash: false } },
          repasseVendedor: { columns: { id: true, name: true } },
          region: true,
        },
        orderBy: (l, { desc }) => [desc(l.createdAt)],
      })

      // Leads com visitante rastreado vinculado vieram do site (identificado por
      // telefone num form_submit/ebook/blog) — diferente de `source` (texto livre,
      // não confiável pra distinguir origem).
      const siteVisitorRows = await db
        .select({ leadId: leadTrackingVisitors.leadId })
        .from(leadTrackingVisitors)
        .where(and(eq(leadTrackingVisitors.empresaId, ctx.empresaId), isNotNull(leadTrackingVisitors.leadId)))
      const siteLeadIds = new Set(siteVisitorRows.map((r) => r.leadId))

      // Leads vindos da Brevo (email marketing) já gravam a origem no próprio
      // `source` na hora da criação (`brevo_<tipo do evento>` — ver
      // processarEventoBrevo em leadsBrevo.ts), diferente do site (que
      // precisa do join acima porque `source` sozinho não é confiável lá).
      const allLeads = rawLeads.map((l) => ({
        ...l,
        // 'meta_ads_lead' também cria um leadTrackingVisitors (visitante
        // sintético da planilha, não alguém navegando no site) — sem essa
        // exclusão, lead vindo de Instant Form do Meta Ads aparecia com a
        // etiqueta errada "Veio do site". Pedido do João, 2026-10-16.
        fromSite: siteLeadIds.has(l.id) && l.source !== 'meta_ads_lead',
        fromEmailMarketing: l.source?.startsWith('brevo_') ?? false,
      }))

      let filtered = allLeads

      const podeVerTudo = ctx.user.role === 'vendor' && (await vendedorVeTudo(ctx.user.id))

      if (ctx.user.role === 'vendor' && !podeVerTudo) {
        // Além dos próprios, o vendedor também vê a fila de "Novo (Consumidor
        // Final)" das regiões que ele atende — sem dono, é isso que dá pra
        // ele "pegar" (ver assumirConsumidorFinal). Pedido do João, 2026-09-21.
        const minhasRegioes = await db.query.leadRegionVendedores.findMany({
          where: eq(leadRegionVendedores.vendorId, ctx.user.id),
          columns: { regionId: true },
        })
        const regioesIds = new Set(minhasRegioes.map((r) => r.regionId))
        filtered = filtered.filter(
          (l) => l.vendorId === ctx.user.id || (l.status === 'novo_consumidor_final' && l.regionId != null && regioesIds.has(l.regionId))
        )
      } else if (vendorId) {
        filtered = filtered.filter((l) => l.vendorId === vendorId)
      }

      if (status) filtered = filtered.filter((l) => l.status === status)
      if (segment) filtered = filtered.filter((l) => l.segment === segment)
      if (fromSite) filtered = filtered.filter((l) => l.fromSite)
      if (fromEmailMarketing) filtered = filtered.filter((l) => l.fromEmailMarketing)

      if (search) {
        // Busca revisada (João, 2026-12-14): número inteiro, com/sem DDD,
        // máscara ou +55; telefones a mais do lead também (lib/leadBusca.ts).
        const combina = criarFiltroLead(search)
        const extras = new Map<number, string[]>()
        for (const t of await db.select({ leadId: leadTelefones.leadId, numero: leadTelefones.numero }).from(leadTelefones)) extras.set(t.leadId, [...(extras.get(t.leadId) ?? []), t.numero])
        filtered = filtered.filter((l) => combina(l, extras.get(l.id)))
      }

      // Busca ignora o filtro de data de propósito — pedido do João
      // (2026-09-03): "De/Até" esquecido ligado de uma consulta anterior
      // fazia parecer que a busca não achava um lead que só tava fora do
      // intervalo. Quem digita um nome/telefone quer achar, não importa
      // quando o lead entrou.
      if (!search) {
        // Comparação era com objetos Date direto sobre o horário cru em UTC
        // do banco, sem converter pra Brasília — divergia da aba "Vendas"
        // de Relatórios de Leads pro mesmo período (achado do João,
        // 2026-09-30). Agora converte pra data local antes de comparar,
        // igual leadsRelatorios.ts (reportGeral/buscarVendasLeads) já faz.
        if (dateFrom) {
          filtered = filtered.filter((l) => toLocalDateKey(toUtcISO(getLeadEffectiveDate(l))) >= dateFrom)
        }
        if (dateTo) {
          filtered = filtered.filter((l) => toLocalDateKey(toUtcISO(getLeadEffectiveDate(l))) <= dateTo)
        }
      }

      const total = filtered.length
      const page1 = filtered.slice(offset, offset + pageSize)

      // Pro vendedor entender de onde o lead veio quando cai na mão dele por rodízio ou
      // transferência — olha só o evento mais recente de troca de vendedor de cada lead,
      // e só usa se ele terminou com o vendedor atual (senão é história de uma troca
      // anterior).
      const pageIds = page1.map((l) => l.id)
      const reassignMap = new Map<number, { name: string; type: 'rodizio' | 'transferencia'; at: string; stage: string | null }>()
      if (pageIds.length > 0) {
        const events = await db.query.leadHistory.findMany({
          where: and(inArray(leadHistory.leadId, pageIds), inArray(leadHistory.action, ['reatribuicao_automatica', 'transferido'])),
          orderBy: (h, { desc }) => [desc(h.createdAt)],
        })
        const fromVendorIds = [...new Set(events.map((e) => e.fromVendorId).filter((id): id is number => id != null))]
        const fromVendorRows = fromVendorIds.length
          ? await db.query.users.findMany({ where: inArray(users.id, fromVendorIds), columns: { id: true, name: true } })
          : []
        const fromVendorNameById = new Map(fromVendorRows.map((u) => [u.id, u.name]))

        for (const ev of events) {
          if (reassignMap.has(ev.leadId)) continue
          const lead = page1.find((l) => l.id === ev.leadId)
          if (!lead || ev.toVendorId !== lead.vendorId || ev.fromVendorId == null) continue
          const fromVendorName = fromVendorNameById.get(ev.fromVendorId)
          if (!fromVendorName) continue
          reassignMap.set(ev.leadId, {
            name: fromVendorName,
            type: ev.action === 'reatribuicao_automatica' ? 'rodizio' : 'transferencia',
            at: ev.createdAt,
            stage: ev.fromStatus,
          })
        }
      }

      // Prévia de mensagem/anexo no card do Kanban — pedido do João,
      // 2026-10-13: mostrar de cara o que o lead mandou (texto/foto/áudio)
      // pra induzir o vendedor a abrir o card. `observations` já vem no
      // lead inteiro (sem restrição de columns acima); só falta o resumo
      // dos anexos, buscado numa query só pra toda a página (não 1 por
      // lead). O card decide sozinho o que mostrar: mensagem > foto > áudio.
      const attachmentRows = pageIds.length
        ? await db.query.leadAttachments.findMany({
            where: inArray(leadAttachments.leadId, pageIds),
            orderBy: (a, { asc }) => [asc(a.createdAt)],
            columns: { id: true, leadId: true, filename: true, mimeType: true, originalName: true },
          })
        : []
      const attachmentsByLead = new Map<number, typeof attachmentRows>()
      for (const a of attachmentRows) {
        const lista = attachmentsByLead.get(a.leadId) ?? []
        lista.push(a)
        attachmentsByLead.set(a.leadId, lista)
      }

      const data = page1.map((l) => ({
        ...l,
        reassignedFrom: reassignMap.get(l.id) ?? null,
        attachments: attachmentsByLead.get(l.id) ?? [],
      }))

      return { data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) }
    }),

  get: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const lead = await db.query.leads.findFirst({
      where: and(eq(leads.id, input.id), isNull(leads.deletedAt)),
      with: {
        vendor: { columns: { passwordHash: false } },
        repasseVendedor: { columns: { id: true, name: true } },
        region: true,
        notes: { with: { user: { columns: { passwordHash: false } } }, orderBy: (n, { desc }) => [desc(n.createdAt)] },
        contactAttempts: { with: { user: { columns: { passwordHash: false } } }, orderBy: (a, { desc }) => [desc(a.createdAt)] },
        attachments: { with: { user: { columns: { passwordHash: false } } }, orderBy: (a, { desc }) => [desc(a.createdAt)] },
        history: { with: { user: { columns: { passwordHash: false } } }, orderBy: (h, { desc }) => [desc(h.createdAt)] },
        convertidoParaCliente: { columns: { id: true, razaoSocial: true } },
        convertidoParaProposta: { columns: { id: true } },
        campaign: { columns: { id: true, name: true } },
      },
    })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if (ctx.user.role === 'vendor' && lead.vendorId !== ctx.user.id && !(await vendedorVeTudo(ctx.user.id))) {
      throw new Error('Acesso negado')
    }
    return lead
  }),

  trackingHistory: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const lead = await db.query.leads.findFirst({ where: eq(leads.id, input.id) })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if (ctx.user.role === 'vendor' && lead.vendorId !== ctx.user.id && !(await vendedorVeTudo(ctx.user.id))) {
      throw new Error('Acesso negado')
    }

    const visitors = await db.query.leadTrackingVisitors.findMany({
      where: eq(leadTrackingVisitors.leadId, input.id),
      with: { events: { orderBy: (e, { desc }) => [desc(e.createdAt)] } },
    })

    return visitors
      .flatMap((v) =>
        v.events.map((e) => ({
          id: e.id,
          eventType: e.eventType,
          pageUrl: e.pageUrl,
          pageTitle: e.pageTitle,
          metadata: e.metadata ? (JSON.parse(e.metadata) as Record<string, unknown>) : null,
          createdAt: e.createdAt,
          utmSource: v.utmSource,
          utmMedium: v.utmMedium,
          utmCampaign: v.utmCampaign,
        }))
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  }),

  // Conversa do WhatsApp capturada pelo CRM (WhatsApp → captura de leads).
  whatsappConversa: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const lead = await db.query.leads.findFirst({ where: eq(leads.id, input.id), columns: { id: true, empresaId: true, vendorId: true } })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if (ctx.user.role === 'vendor' && lead.vendorId !== ctx.user.id && !(await vendedorVeTudo(ctx.user.id))) {
      throw new Error('Acesso negado')
    }
    return conversaDoLead(lead.empresaId, lead.id)
  }),

  // Tudo o que o lead fez na loja virtual nova (Compretec) — lib/lojaLeadHistorico.ts.
  lojaVirtual: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const lead = await db.query.leads.findFirst({ where: eq(leads.id, input.id), columns: { id: true, empresaId: true, vendorId: true } })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if (ctx.user.role === 'vendor' && lead.vendorId !== ctx.user.id && !(await vendedorVeTudo(ctx.user.id))) {
      throw new Error('Acesso negado')
    }
    return historicoLojaDoLead(lead.empresaId, lead.id)
  }),

  // "Novo lead por print" (João, 2026-11-16): lê print(s) e/ou texto da
  // conversa de WhatsApp com IA e devolve os campos pra tela de Criar lead
  // pré-preencher. NÃO grava nada — quem salva continua sendo leads.create,
  // depois que a pessoa confere. Também procura lead/cliente com o mesmo
  // telefone na empresa ativa, pra avisar antes de criar repetido.
  lerPrint: protectedProcedure
    .input(
      z.object({
        imagens: z
          .array(z.object({ mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']), base64: z.string().min(100).max(3_500_000) }))
          .max(6),
        texto: z.string().max(60_000).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role === 'gestor') throw new Error('Acesso negado')
      if (!input.imagens.length && !input.texto?.trim()) throw new Error('Mande pelo menos um print ou cole o texto da conversa')

      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { nome: true } })
      const campanhasAtivas = await db.query.leadCampaigns.findMany({
        where: and(eq(leadCampaigns.empresaId, ctx.empresaId), eq(leadCampaigns.isActive, true)),
        columns: { id: true, name: true },
      })

      const lido = await lerLeadDoPrint({
        imagens: input.imagens,
        texto: input.texto,
        nomeEmpresa: empresa?.nome ?? 'empresa',
        campanhas: campanhasAtivas.map((c) => c.name),
      })

      // Telefone: tira 55 do começo e qualquer coisa que não seja dígito;
      // só aceita DDD + 8/9 dígitos (formato de todo o resto do sistema).
      let ddd: number | null = null
      let phone: string | null = null
      let digitos = (lido.telefone ?? '').replace(/\D/g, '')
      if (digitos.length >= 12 && digitos.startsWith('55')) digitos = digitos.slice(2)
      if (digitos.startsWith('0')) digitos = digitos.slice(1)
      if ((digitos.length === 10 || digitos.length === 11) && Number(digitos.slice(0, 2)) >= 11) {
        ddd = Number(digitos.slice(0, 2))
        phone = digitos.slice(2)
      }

      const campaignId = lido.campanha ? (campanhasAtivas.find((c) => c.name.trim().toLowerCase() === lido.campanha!.trim().toLowerCase())?.id ?? null) : null

      // Repetidos: compara pelos últimos 8 dígitos (ignora o 9 extra e a
      // formatação, que varia muito no cadastro de clientes).
      const leadsIguais: { id: number; name: string; status: string; vendedor: string | null }[] = []
      const clientesIguais: { id: number; razaoSocial: string; vendedor: string | null }[] = []
      if (phone) {
        const final8 = phone.slice(-8)
        const somenteDigitos = (col: unknown) =>
          sql`replace(replace(replace(replace(replace(replace(coalesce(${col}, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '+', ''), '.', '')`
        const ls = await db
          .select({ id: leads.id, name: leads.name, status: leads.status, vendedor: users.name })
          .from(leads)
          .leftJoin(users, eq(users.id, leads.vendorId))
          .where(and(eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt), sql`${somenteDigitos(leads.phone)} like ${'%' + final8}`))
          .limit(5)
        leadsIguais.push(...ls)
        const cs = await db
          .select({ id: clientes.id, razaoSocial: clientes.razaoSocial, vendedor: users.name })
          .from(clientes)
          .leftJoin(users, eq(users.id, clientes.vendedorAtualId))
          .where(and(eq(clientes.empresaId, ctx.empresaId), isNull(clientes.deletedAt), sql`${somenteDigitos(clientes.telefoneWhatsapp)} like ${'%' + final8}`))
          .limit(5)
        clientesIguais.push(...cs)
      }

      return {
        nome: lido.nome?.trim() || null,
        ddd,
        phone,
        telefoneLido: lido.telefone,
        email: lido.email?.trim() || null,
        empresa: lido.empresa?.trim() || null,
        cnpj: (lido.cnpj ?? '').replace(/\D/g, '') || null,
        cidade: [lido.cidade?.trim(), lido.uf?.trim()?.toUpperCase()].filter(Boolean).join(' - ') || null,
        segmento: lido.segmento,
        produtoInteresse: lido.produtoInteresse?.trim() || null,
        resumo: lido.resumo?.trim() || null,
        conversa: lido.conversa?.trim() || null,
        campaignId,
        leadsIguais,
        clientesIguais,
      }
    }),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(2),
        phone: z.string().min(8),
        // Sem DDD só pra número de outro país ("+595...", ver abaixo).
        ddd: z.number().min(11).max(99).optional(),
        email: z.string().email().optional().or(z.literal('')),
        company: z.string().optional(),
        city: z.string().optional(),
        segment: z.enum(SEGMENT_VALUES).optional(),
        source: z.string().optional(),
        observations: z.string().optional(),
        vendorId: z.number().optional(),
        autoAssign: z.boolean().default(true),
        campaignId: z.number().optional(),
        // 'novo_consumidor_final' = cai na fila sem vendedor, visível pra
        // toda a região (ver assumirConsumidorFinal) — pedido do João,
        // 2026-09-21, só Joitec. Qualquer outro valor (ou ausência) segue o
        // fluxo de sempre.
        status: z.enum(['novo', 'novo_consumidor_final']).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role === 'gestor') throw new Error('Acesso negado')
      // Lead de outro país (ex: Paraguai, Odin Compressores — João,
      // 2026-11-25): número inteiro com código do país em phone ("+595..."),
      // sem DDD. Sem DDD não tem região/rodízio — fica com quem cadastrou
      // (vendedor) ou com o vendedor escolhido pelo admin.
      const estrangeiro = input.phone.trim().startsWith('+') && !input.phone.trim().startsWith('+55')
      let ddd: number | null = null
      let phone = input.phone
      if (estrangeiro) {
        const d = input.phone.replace(/\D/g, '')
        if (d.length < 8 || d.length > 15) throw new Error('Telefone internacional inválido — use + código do país + número (ex: +595 981 898124)')
        phone = `+${d}`
      } else {
        if (!input.ddd) throw new Error('Informe o DDD do telefone')
        ddd = input.ddd
      }
      const paraFilaConsumidorFinal = input.status === 'novo_consumidor_final'
      let vendorId: number | null = null

      if (paraFilaConsumidorFinal) {
        if (ctx.user.role !== 'admin') throw new Error('Só admin pode cadastrar lead na fila de Consumidor Final')
        const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
        if (empresa?.slug !== 'joitec') throw new Error('Etapa "Novo (Consumidor Final)" disponível só pra Joitec Distribuidora de Peças')
        // vendorId fica null de propósito — é o ponto da fila: ninguém é
        // dono até um vendedor da região pegar (assumirConsumidorFinal).
      } else if (ctx.user.role === 'vendor') {
        // Vendedor só cadastra lead pra si mesmo — nunca escolhe outro vendedor nem rodízio.
        vendorId = ctx.user.id
      } else if (input.vendorId) {
        const targetVendor = await db.query.users.findFirst({ where: eq(users.id, input.vendorId) })
        if (!targetVendor || targetVendor.empresaId !== ctx.empresaId || targetVendor.role !== 'vendor') {
          throw new Error('Vendedor inválido')
        }
        vendorId = input.vendorId
      } else if (input.autoAssign && ddd) {
        vendorId = await getVendorByDDD(ddd, ctx.empresaId)
      }

      // Região vem sempre do DDD, com ou sem vendedor atribuído — precisa
      // dela mesmo sem dono pra a fila de Consumidor Final aparecer pra
      // quem atende aquela região (antes só era calculada quando um
      // vendedor também era definido).
      const regionId = ddd ? await getRegionIdByDDD(ddd, ctx.empresaId) : null

      if (input.campaignId) {
        const campanha = await db.query.leadCampaigns.findFirst({ where: eq(leadCampaigns.id, input.campaignId) })
        if (!campanha || campanha.empresaId !== ctx.empresaId) throw new Error('Campanha inválida')
      }

      const status = paraFilaConsumidorFinal ? 'novo_consumidor_final' : 'novo'

      const result = await db.insert(leads).values({
        empresaId: ctx.empresaId,
        name: input.name,
        phone,
        ddd,
        email: input.email || null,
        company: input.company || null,
        city: input.city || null,
        segment: input.segment,
        source: input.source || null,
        observations: input.observations || null,
        status,
        vendorId,
        regionId,
        campaignId: input.campaignId ?? null,
        assignedAt: vendorId ? new Date().toISOString() : null,
        statusChangedAt: new Date().toISOString(),
      })

      const leadId = Number(result.lastInsertRowid)

      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId,
        userId: ctx.user.id,
        action: 'criado',
        toStatus: status,
        details: paraFilaConsumidorFinal
          ? 'Lead criado na fila de Consumidor Final (sem vendedor)'
          : `Lead criado${vendorId ? ' e atribuído ao vendedor' : ' sem vendedor'}`,
      })

      if (vendorId && vendorId !== ctx.user.id) {
        await db.insert(notifications).values({
          vendedorId: vendorId,
          type: 'lead_assigned',
          title: 'Novo lead atribuído',
          message: `${input.name} foi distribuído para você agora.`,
        })
      }

      return { id: leadId }
    }),

  // "Pegar" um lead da fila de Consumidor Final — pedido do João, 2026-09-21:
  // sem rodízio por tempo, o primeiro vendedor da região que clicar fica com
  // ele. Vira lead "Novo" comum a partir daqui (segue o funil normal). A
  // condição extra no UPDATE (status + vendorId IS NULL) fecha a corrida: se
  // dois vendedores clicarem juntos, só o primeiro UPDATE realmente muda a
  // linha — o segundo recebe rowsAffected 0 e sabe na hora que perdeu (mesmo
  // padrão de carteira.transferirCliente).
  assumirConsumidorFinal: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    if (ctx.user.role !== 'vendor') throw new Error('Só vendedor pode pegar um lead da fila')

    const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if (lead.status !== 'novo_consumidor_final') throw new Error('Esse lead não está mais na fila de Consumidor Final')

    if (lead.regionId) {
      const vinculo = await db.query.leadRegionVendedores.findFirst({
        where: and(eq(leadRegionVendedores.regionId, lead.regionId), eq(leadRegionVendedores.vendorId, ctx.user.id)),
      })
      if (!vinculo) throw new Error('Você não atende a região desse lead')
    }

    const agora = new Date().toISOString()
    const resultado = await db
      .update(leads)
      .set({ status: 'novo', vendorId: ctx.user.id, assignedAt: agora, statusChangedAt: agora, updatedAt: agora })
      .where(and(eq(leads.id, input.id), eq(leads.status, 'novo_consumidor_final'), isNull(leads.vendorId)))
    if (resultado.rowsAffected === 0) throw new Error('Esse lead já foi pego por outro vendedor')

    await db.insert(leadHistory).values({
      empresaId: ctx.empresaId,
      leadId: input.id,
      userId: ctx.user.id,
      action: 'assumido_fila_consumidor_final',
      fromStatus: 'novo_consumidor_final',
      toStatus: 'novo',
      toVendorId: ctx.user.id,
      details: `${ctx.user.name} pegou o lead da fila de Consumidor Final`,
    })

    return { success: true }
  }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        name: z.string().min(2).optional(),
        phone: z.string().optional(),
        ddd: z.number().optional(),
        email: z.string().optional(),
        company: z.string().optional(),
        city: z.string().optional(),
        segment: z.enum(SEGMENT_VALUES).optional(),
        source: z.string().optional(),
        observations: z.string().optional(),
        nextContactAt: z.string().optional().nullable(),
        campaignId: z.number().nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, nextContactAt, ...rest } = input

      const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, id), isNull(leads.deletedAt)) })
      if (!existing) throw new Error('Lead não encontrado')
      if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && existing.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      const updates: Record<string, unknown> = { ...rest }
      // Telefone (João, 2026-11-17): a central telefônica acha o lead por
      // DDD + telefone. Aceita o número colado de qualquer jeito ("(11)
      // 98888-7777", "+55 11 9...") e guarda no padrão do sistema: DDD no
      // campo próprio e só os 8/9 dígitos locais em phone.
      if (rest.phone !== undefined && !rest.phone.trim() && !existing.phone) {
        // Lead sem telefone (e-mail marketing) e o campo continuou vazio.
        delete updates.phone
        delete updates.ddd
      } else if (rest.phone !== undefined && rest.phone.trim().startsWith('+') && !rest.phone.trim().startsWith('+55')) {
        // Número de outro país (ex: Paraguai): fica inteiro, sem DDD.
        const d = rest.phone.replace(/\D/g, '')
        if (d.length < 8 || d.length > 15) throw new Error('Telefone internacional inválido — use + código do país + número (ex: +595 981 898124)')
        updates.phone = `+${d}`
        updates.ddd = null
      } else if (rest.phone !== undefined) {
        let d = rest.phone.replace(/\D/g, '')
        if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
        if (d.startsWith('0')) d = d.slice(1)
        let ddd = rest.ddd ?? existing.ddd ?? null
        if (d.length === 10 || d.length === 11) {
          ddd = Number(d.slice(0, 2))
          d = d.slice(2)
        }
        if (d.length !== 8 && d.length !== 9) throw new Error('Telefone inválido — use DDD + número (ex: 11 98888-7777)')
        if (!ddd || ddd < 11 || ddd > 99) throw new Error('Informe o DDD do telefone')
        updates.phone = d
        updates.ddd = ddd
        if (ddd !== existing.ddd) updates.regionId = await getRegionIdByDDD(ddd, existing.empresaId)
      }
      if (rest.name !== undefined) updates.name = rest.name.trim()
      if (nextContactAt !== undefined) {
        if (nextContactAt === null && !isTerminalStatus(existing.status)) {
          throw new Error('Todo lead ativo precisa manter uma data de próximo contato agendada')
        }
        if (nextContactAt !== null && existing.status === 'abordagem') {
          const error = validateNextContactLimit(nextContactAt, await abordagemMaxDiasUteis(existing.empresaId))
          if (error) throw new Error(error)
        }
        updates.nextContactAt = nextContactAt
      }

      updates.updatedAt = sql`(datetime('now'))`
      await db.update(leads).set(updates).where(eq(leads.id, id))
      return { success: true }
    }),

  // Correção manual dos valores de venda pelo admin — o vendedor só grava esses campos
  // durante changeStatus; depois de fechado, só o admin corrige.
  updateSaleValues: adminProcedure
    .input(
      z.object({
        id: z.number(),
        codSap: z.string().optional(),
        orderValue: z.number().positive().max(10_000_000).optional().nullable(),
        finalOrderValue: z.number().positive().max(10_000_000).optional().nullable(),
        paymentMethod: z.enum(PAYMENT_METHOD_VALUES).optional().nullable(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...updates } = input
      const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, id), isNull(leads.deletedAt)) })
      if (!existing) throw new Error('Lead não encontrado')
      if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')

      await db
        .update(leads)
        .set({ ...updates, updatedAt: sql`(datetime('now'))` })
        .where(eq(leads.id, id))
      return { success: true }
    }),

  changeStatus: protectedProcedure
    .input(
      z
        .object({
          id: z.number(),
          status: z.enum(STATUS_VALUES),
          nextContactAt: z.string().optional().nullable(),
          codSap: z.string().optional(),
          orderValue: z.number().positive().max(10_000_000).optional(),
          finalOrderValue: z.number().positive().max(10_000_000).optional(),
          paymentMethod: z.enum(PAYMENT_METHOD_VALUES).optional(),
          lossReason: z.string().optional(),
          disqualifyReason: z.string().optional(),
          finalConsumerReason: z.string().optional(),
          // Vendedor externo que recebe o lead na etapa "Repasse Comercial".
          repasseVendedorId: z.number().optional(),
        })
        .superRefine((input, ctx) => {
          // Código SAP é conferido no corpo (depende da empresa: Compretec não usa SAP).
          const missing = getMissingRequiredFields(input.status, input).filter((k) => k !== 'codSap')
          for (const key of missing) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${STATUS_FIELD_LABELS[key]} é obrigatório para essa etapa` })
          }
          if (input.status === 'repasse_comercial' && !input.repasseVendedorId) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['repasseVendedorId'], message: 'Escolha o vendedor externo que vai receber o lead' })
          }
          if (!isTerminalStatus(input.status) && !input.nextContactAt) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nextContactAt'], message: 'É necessário agendar o próximo contato para manter o lead ativo' })
          }
          // O limite de "quantos dias úteis pra frente" é por empresa, então
          // depende de um getConfig (async) — não cabe no superRefine síncrono.
          // Validado no corpo da mutation, logo abaixo.
        })
    )
    .mutation(async ({ ctx, input }) => {
      const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
      if (!existing) throw new Error('Lead não encontrado')
      if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && existing.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      // "Novo (Consumidor Final)" só entra na criação (leads.create) — não é
      // uma etapa pra onde dá pra mover um lead manualmente (é uma fila sem
      // dono; um lead já atribuído indo pra lá quebraria essa premissa). Sair
      // dela é só via leads.assumirConsumidorFinal.
      if (input.status === 'novo_consumidor_final') throw new Error('Essa etapa não pode ser escolhida manualmente')

      // Lead já transferido pra Carteira trava a etapa — mudar o status aqui
      // não desfaz o cliente já criado, só deixaria os dois registros
      // contando histórias diferentes.
      if (existing.convertidoParaClienteId) {
        throw new Error('Este lead já foi transferido — a etapa não pode mais mudar por aqui')
      }
      // Lead transferido pra Propostas (Odin Compressores) — antes travava
      // igual; pedido do João, 2026-11-11: cliente recebe a proposta e some,
      // o lead ficava preso em "Em Negociação" pra sempre. Agora pode voltar
      // pra Abordagem/Qualificado/etc. e a proposta acompanha sozinha (ver
      // sincronizarPropostaDoLead). "Ganho" continua pelo botão próprio
      // (marcarGanhoPosProposta), que não pede valor — o valor vive no pedido.
      if (existing.convertidoParaPropostaId && input.status === 'ganho') {
        throw new Error('Use o botão "Marcar como Ganho" deste lead')
      }

      let repasseVendedor: { id: number; name: string } | null = null
      if (input.status === 'repasse_comercial') {
        repasseVendedor =
          (await db.query.users.findFirst({
            where: and(eq(users.id, input.repasseVendedorId!), eq(users.empresaId, ctx.empresaId), eq(users.isActive, true)),
            columns: { id: true, name: true },
          })) ?? null
        if (!repasseVendedor) throw new Error('Vendedor externo não encontrado')
      }

      const slug = await empresaSlug(ctx.empresaId)
      if (!isStatusAllowedForCompany(input.status, slug)) {
        throw new Error('Essa etapa não está disponível para a sua empresa')
      }
      if (getMissingRequiredFields(input.status, input).includes('codSap') && !leadSemCodigoSap(slug)) {
        throw new Error(`${STATUS_FIELD_LABELS.codSap} é obrigatório para essa etapa`)
      }

      if (input.status === 'abordagem' && input.nextContactAt) {
        const error = validateNextContactLimit(input.nextContactAt, await abordagemMaxDiasUteis(existing.empresaId))
        if (error) throw new Error(error)
      }

      const now = new Date().toISOString()
      const updates: Record<string, unknown> = {
        status: input.status,
        statusChangedAt: now,
        updatedAt: sql`(datetime('now'))`,
        idleAlertSentAt: null,
        autoReassignedAt: null,
        followUpCount: 0,
        requiresAttachment: false,
        attemptCount: 0,
        slaStatus: null,
        abordagem4hAlertSentAt: null,
        lastContactStaleAlertSentAt: null,
        nextContactAt: input.nextContactAt ?? null,
      }
      if (input.codSap !== undefined) updates.codSap = input.codSap
      if (input.orderValue !== undefined) updates.orderValue = input.orderValue
      if (input.finalOrderValue !== undefined) updates.finalOrderValue = input.finalOrderValue
      if (input.paymentMethod !== undefined) updates.paymentMethod = input.paymentMethod
      if (input.lossReason !== undefined) updates.lossReason = input.lossReason
      if (input.disqualifyReason !== undefined) updates.disqualifyReason = input.disqualifyReason
      if (input.finalConsumerReason !== undefined) updates.finalConsumerReason = input.finalConsumerReason
      if (repasseVendedor) {
        updates.repasseVendedorId = repasseVendedor.id
        updates.repasseEm = now
      }

      // Desqualificado cai pro admin da empresa revisar (ver adaptação 3 no topo
      // do arquivo) — EXCETO na Odin Compressores: lá o lead CONTINUA no nome de
      // quem já era dono e o admin só recebe o aviso (a fila de revisão é da
      // empresa toda, não depende do dono). Antes ia pro "primeiro admin" (o
      // Roberto): os desqualificados da Emily sumiam do nome dela e, se ela
      // trazia o lead de volta e transferia pra Propostas, a proposta nascia no
      // nome do Roberto. Pedido do João, 2026-11-25 (só Odin Compressores).
      let reassignedAdmin: { id: number; name: string } | null = null
      if (input.status === 'desqualificado') {
        reassignedAdmin = await findEmpresaAdmin(ctx.empresaId)
        if (slug === 'odin-compressores') {
          if (!existing.vendorId) updates.vendorId = ctx.user.id
        } else if (reassignedAdmin) {
          updates.vendorId = reassignedAdmin.id
        }
      }

      await db.update(leads).set(updates).where(eq(leads.id, input.id))

      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.id,
        userId: ctx.user.id,
        action: 'status_alterado',
        fromStatus: existing.status,
        toStatus: input.status,
        details: repasseVendedor
          ? `Repasse Comercial para ${repasseVendedor.name} (vendedor externo) — por ${ctx.user.name}`
          : `Status alterado de "${existing.status}" para "${input.status}"`,
      })

      if (repasseVendedor && repasseVendedor.id !== ctx.user.id) {
        await db.insert(notifications).values({
          vendedorId: repasseVendedor.id,
          type: 'info',
          title: 'Lead repassado pra você',
          message: `${ctx.user.name} repassou o lead "${existing.name}" pra visita/negociação (comissão dividida).`,
        })
      }

      if (existing.convertidoParaPropostaId && existing.status !== input.status) {
        await sincronizarPropostaDoLead({
          propostaId: existing.convertidoParaPropostaId,
          empresaId: ctx.empresaId,
          userId: ctx.user.id,
          novoStatus: input.status,
          nextContactAt: input.nextContactAt ?? null,
          motivo: input.lossReason ?? input.disqualifyReason ?? input.finalConsumerReason ?? null,
        })
      }

      if (reassignedAdmin && reassignedAdmin.id !== ctx.user.id) {
        await db.insert(notifications).values({
          vendedorId: reassignedAdmin.id,
          type: 'lead_desqualificado_revisao',
          title: 'Lead desqualificado precisa de revisão',
          message: slug === 'odin-compressores'
            ? `O lead "${existing.name}" foi desqualificado por ${ctx.user.name} — revise o motivo.`
            : `O lead "${existing.name}" foi desqualificado e caiu pra você revisar o motivo.`,
        })
      }

      // Fecha o loop com o Meta Ads: lead que veio de lá e virou
      // qualificado/venda de verdade manda esse sinal de volta, pro
      // algoritmo aprender a trazer mais gente parecida (em vez de só
      // otimizar pra "preencheu o formulário"). Só pra leads de origem
      // meta_ads_lead — não dispara erro nem trava a troca de etapa se a
      // integração não estiver configurada ou falhar. Pedido do João,
      // 2026-10-16.
      if (existing.source === 'meta_ads_lead') {
        if (input.status === 'em_negociacao') {
          void enviarEventoMeta({
            empresaId: existing.empresaId,
            eventName: 'Lead',
            phone: existing.phone,
            ddd: existing.ddd,
            email: existing.email,
            eventId: `lead-${existing.id}-qualificado`,
          })
        } else if (input.status === 'ganho') {
          void enviarEventoMeta({
            empresaId: existing.empresaId,
            eventName: 'Purchase',
            phone: existing.phone,
            ddd: existing.ddd,
            email: existing.email,
            value: input.finalOrderValue,
            eventId: `lead-${existing.id}-ganho`,
          })
        }
      }

      return { success: true }
    }),

  reopenDisqualified: adminProcedure
    .input(z.object({ id: z.number(), status: z.enum(STATUS_VALUES), observation: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
      if (!existing) throw new Error('Lead não encontrado')
      if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if (existing.status !== 'desqualificado') throw new Error('Esse lead não está desqualificado')
      if (isTerminalStatus(input.status)) throw new Error('Escolha uma etapa ativa do funil pra reabrir o lead')

      const slug = await empresaSlug(ctx.empresaId)
      if (!isStatusAllowedForCompany(input.status, slug)) {
        throw new Error('Essa etapa não está disponível para a sua empresa')
      }

      const now = new Date().toISOString()
      const newVendorId = existing.regionId ? await assignNextVendor(existing.regionId) : null

      await db
        .update(leads)
        .set({
          status: input.status,
          statusChangedAt: now,
          updatedAt: sql`(datetime('now'))`,
          vendorId: newVendorId ?? existing.vendorId,
          assignedAt: newVendorId ? now : existing.assignedAt,
          disqualifyReason: null,
          nextContactAt: null,
          idleAlertSentAt: null,
          autoReassignedAt: null,
          followUpCount: 0,
          requiresAttachment: false,
          attemptCount: 0,
          slaStatus: null,
          abordagem4hAlertSentAt: null,
          lastContactStaleAlertSentAt: null,
        })
        .where(eq(leads.id, input.id))

      await db.insert(leadNotes).values({ leadId: input.id, userId: ctx.user.id, type: 'nota', content: input.observation })

      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.id,
        userId: ctx.user.id,
        action: 'reaberto_desqualificado',
        fromStatus: 'desqualificado',
        toStatus: input.status,
        details: `Reaberto de "Desqualificado" para "${input.status}": ${input.observation}`,
      })

      if (newVendorId) {
        await db.insert(notifications).values({
          vendedorId: newVendorId,
          type: 'lead_reassigned',
          title: 'Lead reaberto atribuído a você',
          message: `O lead "${existing.name}" foi reaberto e atribuído a você via rodízio.`,
        })
      }

      return { success: true }
    }),

  // Fila de revisão: leads desqualificados cujo evento mais recente relevante ainda é a
  // própria desqualificação (ver adaptação 2 no topo do arquivo — sem coluna leadId em
  // notifications pra rastrear "lido/não lido" como o sistema antigo fazia).
  pendingDisqualificationReviews: adminProcedure.query(async ({ ctx }) => {
    const pendingLeads = await db.query.leads.findMany({
      where: and(eq(leads.empresaId, ctx.empresaId), eq(leads.status, 'desqualificado'), isNull(leads.deletedAt)),
    })
    if (pendingLeads.length === 0) return []

    const leadIds = pendingLeads.map((l) => l.id)
    const relevantHistory = await db.query.leadHistory.findMany({
      where: and(
        inArray(leadHistory.leadId, leadIds),
        inArray(leadHistory.action, ['status_alterado', 'desqualificacao_aprovada'])
      ),
      with: { user: { columns: { passwordHash: false } } },
      orderBy: (h, { desc }) => [desc(h.createdAt)],
    })

    const latestRelevantByLead = new Map<number, (typeof relevantHistory)[number]>()
    for (const h of relevantHistory) {
      if (h.action === 'status_alterado' && h.toStatus !== 'desqualificado') continue
      if (!latestRelevantByLead.has(h.leadId)) latestRelevantByLead.set(h.leadId, h)
    }

    const stillPending = pendingLeads.filter((l) => latestRelevantByLead.get(l.id)?.action === 'status_alterado')

    return stillPending
      .map((l) => ({
        id: l.id,
        name: l.name,
        phone: l.phone,
        ddd: l.ddd,
        company: l.company,
        disqualifyReason: l.disqualifyReason,
        statusChangedAt: l.statusChangedAt,
        disqualifiedBy: latestRelevantByLead.get(l.id)?.user?.name ?? 'Desconhecido',
      }))
      .sort((a, b) => (b.statusChangedAt ?? '').localeCompare(a.statusChangedAt ?? ''))
  }),

  // "Aprovar": admin concorda com a desqualificação, sai da fila de revisão sem mudar de
  // etapa. Pra devolver pro Kanban usa reopenDisqualified.
  approveDisqualification: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
    if (!existing) throw new Error('Lead não encontrado')
    if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if (existing.status !== 'desqualificado') throw new Error('Esse lead não está desqualificado')

    await db.insert(leadHistory).values({
      empresaId: ctx.empresaId,
      leadId: input.id,
      userId: ctx.user.id,
      action: 'desqualificacao_aprovada',
      details: `Desqualificação confirmada por ${ctx.user.name}`,
    })

    return { success: true }
  }),

  setNegotiationTag: protectedProcedure
    .input(z.object({ id: z.number(), tag: z.enum(['vermelho', 'amarelo']).nullable() }))
    .mutation(async ({ ctx, input }) => {
      const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
      if (!existing) throw new Error('Lead não encontrado')
      if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && existing.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      await db
        .update(leads)
        .set({ negotiationTag: input.tag, updatedAt: sql`(datetime('now'))` })
        .where(eq(leads.id, input.id))
      return { success: true }
    }),

  // Etiqueta de linha de produto (PPR Verde / Outras Linhas) — só Odin Tubos
  // e Conexões usa, pra marcar lead qualificado com interesse fora do
  // catálogo normal e depois tirar relatório disso (ver leadsRelatorios.
  // reportGeral). Dois booleanos porque um lead pode ter as duas.
  setProductLineTags: protectedProcedure
    .input(z.object({ id: z.number(), pprVerde: z.boolean(), outrasLinhas: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const existing = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
      if (!existing) throw new Error('Lead não encontrado')
      if (existing.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && existing.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId) })
      if (empresa?.slug !== 'odin-tubos') {
        throw new Error('Etiqueta de linha de produto disponível só pra Odin Tubos e Conexões.')
      }

      await db
        .update(leads)
        .set({ tagPprVerde: input.pprVerde, tagOutrasLinhas: input.outrasLinhas, updatedAt: sql`(datetime('now'))` })
        .where(eq(leads.id, input.id))
      return { success: true }
    }),

  addNote: protectedProcedure
    .input(z.object({ leadId: z.number(), type: z.enum(['nota', 'lembrete']), content: z.string().min(1), nextContactAt: z.string().optional().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      if (input.type === 'lembrete') await validateLeadNextContact(lead, input.nextContactAt)

      await db.insert(leadNotes).values({
        leadId: input.leadId,
        userId: ctx.user.id,
        type: input.type,
        content: input.content,
        nextContactAt: input.nextContactAt ?? null,
      })

      if (input.type === 'lembrete' && input.nextContactAt) {
        await db
          .update(leads)
          .set({ nextContactAt: input.nextContactAt, updatedAt: sql`(datetime('now'))` })
          .where(eq(leads.id, input.leadId))
      }

      return { success: true }
    }),

  updateNote: protectedProcedure
    .input(z.object({ id: z.number(), content: z.string().min(1), nextContactAt: z.string().optional().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const note = await db.query.leadNotes.findFirst({ where: eq(leadNotes.id, input.id) })
      if (!note) throw new Error('Anotação não encontrada')

      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, note.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      if (note.type === 'lembrete') await validateLeadNextContact(lead, input.nextContactAt)

      await db
        .update(leadNotes)
        .set({ content: input.content, nextContactAt: input.nextContactAt ?? null })
        .where(eq(leadNotes.id, input.id))

      if (note.type === 'lembrete' && input.nextContactAt) {
        await db
          .update(leads)
          .set({ nextContactAt: input.nextContactAt, updatedAt: sql`(datetime('now'))` })
          .where(eq(leads.id, note.leadId))
      }

      return { success: true }
    }),

  addContactAttempt: protectedProcedure
    .input(z.object({ leadId: z.number(), channel: z.enum(CHANNEL_VALUES), result: z.enum(RESULT_VALUES), nextActionAt: z.string().optional().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      if (!isTerminalStatus(lead.status) && !input.nextActionAt && !lead.nextContactAt) {
        throw new Error('Registrar uma tentativa requer uma data de próximo contato para leads ativos')
      }
      // Data de próximo contato já vencida: registrar a tentativa sem uma
      // nova deixava o lead "ATRASADO" mesmo depois de atendido (o form nem
      // mostrava o campo quando já existia data). Pedido do João, 2026-10-20.
      if (!isTerminalStatus(lead.status) && !input.nextActionAt && lead.nextContactAt && lead.nextContactAt.slice(0, 10) < hojeBrString()) {
        throw new Error('O próximo contato deste lead já venceu — informe a nova data de próximo contato')
      }
      if (lead.status === 'abordagem' && input.nextActionAt) {
        const error = validateNextContactLimit(input.nextActionAt, await abordagemMaxDiasUteis(lead.empresaId))
        if (error) throw new Error(error)
      }

      await db.insert(leadContactAttempts).values({
        leadId: input.leadId,
        userId: ctx.user.id,
        channel: input.channel,
        result: input.result,
        nextActionAt: input.nextActionAt ?? null,
      })

      const now = new Date().toISOString()
      const newCount = (lead.attemptCount ?? 0) + 1

      await db
        .update(leads)
        .set({
          lastContactAt: now,
          updatedAt: sql`(datetime('now'))`,
          attemptCount: newCount,
          lastContactStaleAlertSentAt: null,
          slaStatus: null,
          abordagem4hAlertSentAt: null,
          nextContactAt: input.nextActionAt ?? (isNextContactOverdue(lead.nextContactAt) ? null : lead.nextContactAt),
        })
        .where(eq(leads.id, input.leadId))

      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.leadId,
        userId: ctx.user.id,
        action: 'tentativa_contato',
        details: `Tentativa #${newCount} via ${input.channel}: ${input.result}`,
      })

      return { success: true }
    }),

  updateContactAttempt: protectedProcedure
    .input(z.object({ id: z.number(), channel: z.enum(CHANNEL_VALUES), result: z.enum(RESULT_VALUES), nextActionAt: z.string().optional().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const attempt = await db.query.leadContactAttempts.findFirst({ where: eq(leadContactAttempts.id, input.id) })
      if (!attempt) throw new Error('Tentativa não encontrada')

      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, attempt.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      await validateLeadNextContact(lead, input.nextActionAt)

      await db
        .update(leadContactAttempts)
        .set({ channel: input.channel, result: input.result, nextActionAt: input.nextActionAt ?? null })
        .where(eq(leadContactAttempts.id, input.id))

      if (input.nextActionAt) {
        await db
          .update(leads)
          .set({ nextContactAt: input.nextActionAt, updatedAt: sql`(datetime('now'))` })
          .where(eq(leads.id, attempt.leadId))
      }

      return { success: true }
    }),

  // Chamado quando o botão de Ligar/WhatsApp é clicado (abre o tel:/wa.me em
  // paralelo) — registra a tentativa com resultado pendente (null), pra
  // depois o vendedor confirmar na ficha do lead se ligou/mandou de verdade.
  // Mesmo esquema da Carteira (contatos.registrarWhatsapp), estendido aqui
  // pra também cobrir ligação — ver `confirmarContato` abaixo, que é onde
  // isso de fato passa a contar. Pedido do João, 2026-09-02.
  registrarContatoPendente: protectedProcedure
    .input(z.object({ leadId: z.number(), channel: z.enum(['whatsapp', 'ligacao']) }))
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      const result = await db.insert(leadContactAttempts).values({
        leadId: input.leadId,
        userId: ctx.user.id,
        channel: input.channel,
        result: null,
      })
      return { id: Number(result.lastInsertRowid) }
    }),

  // Botão "Confirmar" da tentativa pendente — só aqui a tentativa passa a
  // contar de verdade: soma no attemptCount do lead (o que o motor de SLA
  // usa pra saber se já teve 1º contato) e vira o registro que a métrica de
  // "tempo até 1º contato" enxerga (ver leadsRelatorios.ts, reportGeral —
  // filtra por resultado preenchido). Se o lead ainda estiver em "Novo",
  // confirmar já move ele pra "Abordagem" sozinho — pedido explícito do
  // João, sem exigir os campos normais de mudar etapa (próximo contato etc,
  // que são pro fluxo manual de mudança de etapa, não pra esse atalho).
  confirmarContato: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const attempt = await db.query.leadContactAttempts.findFirst({ where: eq(leadContactAttempts.id, input.id) })
    if (!attempt) throw new Error('Tentativa não encontrada')
    if (attempt.result !== null) throw new Error('Essa tentativa já foi confirmada')

    const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, attempt.leadId), isNull(leads.deletedAt)) })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

    const now = new Date().toISOString()

    await db.update(leadContactAttempts).set({ result: 'confirmado' }).where(eq(leadContactAttempts.id, input.id))

    const movedToAbordagem = lead.status === 'novo'
    await db
      .update(leads)
      .set({
        lastContactAt: now,
        updatedAt: sql`(datetime('now'))`,
        attemptCount: (lead.attemptCount ?? 0) + 1,
        idleAlertSentAt: null,
        slaStatus: null,
        abordagem4hAlertSentAt: null,
        lastContactStaleAlertSentAt: null,
        // Mesma regra do `addContactAttempt`: confirmar o contato disparado
        // pelo botão de Ligar/WhatsApp também resolve o badge "Atrasado". Se
        // o lead já estava com o próximo contato vencido e ninguém marcou uma
        // nova data, o atraso velho é limpo em vez de carregado adiante — o
        // vendedor fez contato, só não bateu na hora marcada (pedido do João,
        // 2026-09-08; antes só o registro manual de tentativa limpava).
        nextContactAt: isNextContactOverdue(lead.nextContactAt) ? null : lead.nextContactAt,
        ...(movedToAbordagem ? { status: 'abordagem' as const, statusChangedAt: now } : {}),
      })
      .where(eq(leads.id, attempt.leadId))

    await db.insert(leadHistory).values({
      empresaId: ctx.empresaId,
      leadId: attempt.leadId,
      userId: ctx.user.id,
      action: 'tentativa_contato',
      details: `Contato confirmado via ${attempt.channel === 'whatsapp' ? 'WhatsApp' : 'ligação'}`,
    })
    if (movedToAbordagem) {
      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: attempt.leadId,
        userId: ctx.user.id,
        action: 'status_alterado',
        fromStatus: 'novo',
        toStatus: 'abordagem',
        details: 'Movido automaticamente para Abordagem ao confirmar o 1º contato',
      })
    }

    return { success: true, movedToAbordagem }
  }),

  // Anexo já foi enviado por multipart pra /upload/lead-attachment (tRPC não
  // suporta multipart) — aqui só grava os metadados retornados por aquele
  // endpoint. Mesmo padrão de Cliente/Devolução no resto do CRM.
  addAttachment: protectedProcedure
    .input(
      z.object({
        leadId: z.number(),
        filename: z.string(),
        originalName: z.string(),
        mimeType: z.string(),
        size: z.number(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

      const { leadId, ...rest } = input
      await db.insert(leadAttachments).values({ leadId, userId: ctx.user.id, ...rest })
      return { success: true }
    }),

  deleteAttachment: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const attachment = await db.query.leadAttachments.findFirst({ where: eq(leadAttachments.id, input.id) })
    if (!attachment) throw new Error('Anexo não encontrado')

    const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, attachment.leadId), isNull(leads.deletedAt)) })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')

    await db.delete(leadAttachments).where(eq(leadAttachments.id, input.id))
    fs.unlink(path.join(process.env.UPLOADS_DIR ?? './uploads', attachment.filename), () => {})
    return { success: true }
  }),

  transfer: gestorFeatureProcedure('leads_transferir')
    .input(z.object({ leadId: z.number(), newVendorId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')

      const newVendor = await db.query.users.findFirst({ where: eq(users.id, input.newVendorId) })
      if (!newVendor || newVendor.empresaId !== ctx.empresaId) throw new Error('Vendedor de destino inválido')

      const previousVendor = lead.vendorId
      await db
        .update(leads)
        .set({
          vendorId: input.newVendorId,
          assignedAt: new Date().toISOString(),
          updatedAt: sql`(datetime('now'))`,
          // Reseta o relógio do rodízio pro novo vendedor — sem isso um lead que já
          // passou por rodízio automático antes ficaria travado fora da rotação.
          idleAlertSentAt: null,
          autoReassignedAt: null,
        })
        .where(eq(leads.id, input.leadId))

      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.leadId,
        userId: ctx.user.id,
        action: 'transferido',
        fromStatus: lead.status,
        toStatus: lead.status,
        fromVendorId: previousVendor,
        toVendorId: input.newVendorId,
        details: `Transferido do vendedor #${previousVendor} para #${input.newVendorId}. ${input.reason ?? ''}`,
      })

      await db.insert(notifications).values({
        vendedorId: input.newVendorId,
        type: 'lead_assigned',
        title: 'Lead transferido para você',
        message: `${lead.name} foi transferido para você agora.`,
      })

      return { success: true }
    }),

  // Transferência em massa — mesma lógica do `transfer` de 1 lead só (reseta
  // relógio de rodízio, grava histórico por lead), rodada em loop pra cada
  // id marcado na tela de Leads. 1 notificação só no final (em vez de 1 por
  // lead) pra não inundar o vendedor de destino.
  transferMuitos: gestorFeatureProcedure('leads_transferir')
    .input(z.object({ leadIds: z.array(z.number()).min(1), newVendorId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const newVendor = await db.query.users.findFirst({ where: eq(users.id, input.newVendorId) })
      if (!newVendor || newVendor.empresaId !== ctx.empresaId) throw new Error('Vendedor de destino inválido')

      const leadsAlvo = await db.query.leads.findMany({
        where: and(inArray(leads.id, input.leadIds), eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt)),
      })
      if (!leadsAlvo.length) throw new Error('Nenhum lead válido selecionado')

      for (const lead of leadsAlvo) {
        const previousVendor = lead.vendorId
        await db
          .update(leads)
          .set({
            vendorId: input.newVendorId,
            assignedAt: new Date().toISOString(),
            updatedAt: sql`(datetime('now'))`,
            idleAlertSentAt: null,
            autoReassignedAt: null,
          })
          .where(eq(leads.id, lead.id))

        await db.insert(leadHistory).values({
          empresaId: ctx.empresaId,
          leadId: lead.id,
          userId: ctx.user.id,
          action: 'transferido',
          fromStatus: lead.status,
          toStatus: lead.status,
          fromVendorId: previousVendor,
          toVendorId: input.newVendorId,
          details: `Transferido em massa do vendedor #${previousVendor} para #${input.newVendorId}. ${input.reason ?? ''}`,
        })
      }

      await db.insert(notifications).values({
        vendedorId: input.newVendorId,
        type: 'lead_assigned',
        title: 'Leads transferidos para você',
        message: `${leadsAlvo.length} lead(s) foram transferidos para você agora.`,
      })

      return { success: true, total: leadsAlvo.length }
    }),

  // Mudar o lead de EMPRESA (não só de vendedor) — ex.: lead que caiu na
  // empresa errada, ou decisão de negócio de rotear pra outro time. Só
  // superAdmin, igual todo endpoint que atravessa empresa (ver
  // superAdminProcedure em _base.ts). O vendedor de destino não é escolhido
  // na mão — segue o mesmo rodízio por DDD/região que um lead novo teria
  // naquela empresa (getVendorByDDD), pra não bagunçar a distribuição de
  // quem já está de plantão lá. regionId é recalculado pra empresa nova
  // (o antigo não existe lá) e campaignId é zerado (campanha é por
  // empresa, a antiga não faz sentido na nova). Cada lead roda num
  // try/catch próprio — um problema pontual (ex: origemLeadId duplicado na
  // empresa de destino, unique constraint) não trava o resto do lote.
  transferirParaOutraEmpresa: superAdminProcedure
    .input(z.object({ leadIds: z.array(z.number()).min(1), empresaDestinoId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const empresaDestino = await db.query.empresas.findFirst({ where: eq(empresas.id, input.empresaDestinoId) })
      if (!empresaDestino) throw new Error('Empresa de destino inválida')

      const leadsAlvo = await db.query.leads.findMany({
        where: and(inArray(leads.id, input.leadIds), isNull(leads.deletedAt)),
      })
      if (!leadsAlvo.length) throw new Error('Nenhum lead válido selecionado')

      let semVendedor = 0
      const falhas: { id: number; nome: string; motivo: string }[] = []

      for (const lead of leadsAlvo) {
        if (lead.empresaId === input.empresaDestinoId) continue

        try {
          const empresaOrigemId = lead.empresaId
          // Lead sem DDD (veio só de e-mail, sem telefone) não tem como
          // rodar rodízio por região — vai sem vendedor, igual nasceu.
          const vendorId = lead.ddd !== null ? await getVendorByDDD(lead.ddd, input.empresaDestinoId) : null
          const regionId = lead.ddd !== null ? await getRegionIdByDDD(lead.ddd, input.empresaDestinoId) : null
          if (!vendorId) semVendedor++

          await db
            .update(leads)
            .set({
              empresaId: input.empresaDestinoId,
              vendorId,
              regionId,
              campaignId: null,
              assignedAt: vendorId ? new Date().toISOString() : null,
              updatedAt: sql`(datetime('now'))`,
              idleAlertSentAt: null,
              autoReassignedAt: null,
            })
            .where(eq(leads.id, lead.id))

          await db.insert(leadHistory).values({
            empresaId: input.empresaDestinoId,
            leadId: lead.id,
            userId: ctx.user.id,
            action: 'transferido_empresa',
            fromStatus: lead.status,
            toStatus: lead.status,
            fromVendorId: lead.vendorId,
            toVendorId: vendorId,
            details: `Transferido da empresa #${empresaOrigemId} para "${empresaDestino.nome}" (rodízio automático)${vendorId ? '' : ' — sem vendedor no rodízio dessa região'}. ${input.reason ?? ''}`,
          })

          if (vendorId) {
            await db.insert(notifications).values({
              vendedorId: vendorId,
              type: 'lead_assigned',
              title: 'Novo lead atribuído',
              message: `${lead.name} foi transferido pra você agora (de outra empresa).`,
            })
          }
        } catch (err) {
          falhas.push({ id: lead.id, nome: lead.name, motivo: err instanceof Error ? err.message : 'erro desconhecido' })
        }
      }

      return { success: true, total: leadsAlvo.length - falhas.length, semVendedor, falhas }
    }),

  // Diferente de transferirParaOutraEmpresa (move, some da origem): aqui o
  // lead original fica intacto e nasce uma CÓPIA nova em cada empresa de
  // destino — pedido do João, 2026-09-24: tem lead que serve pra mais de
  // uma empresa do grupo ao mesmo tempo (ex: contato interessado tanto em
  // Tubos quanto em Compressores), então precisa aparecer nos dois funis
  // sem duplicar o trabalho de recadastrar na mão. Mesmo rodízio por
  // DDD/região da transferência pra escolher o vendedor em cada destino.
  duplicarParaOutrasEmpresas: superAdminProcedure
    .input(z.object({ leadIds: z.array(z.number()).min(1), empresaDestinoIds: z.array(z.number()).min(1) }))
    .mutation(async ({ ctx, input }) => {
      const empresasDestino = await db.query.empresas.findMany({ where: inArray(empresas.id, input.empresaDestinoIds) })
      if (empresasDestino.length !== input.empresaDestinoIds.length) throw new Error('Empresa de destino inválida')

      const leadsAlvo = await db.query.leads.findMany({
        where: and(inArray(leads.id, input.leadIds), isNull(leads.deletedAt)),
      })
      if (!leadsAlvo.length) throw new Error('Nenhum lead válido selecionado')

      let criados = 0
      let semVendedor = 0
      const falhas: { id: number; nome: string; empresaDestino: string; motivo: string }[] = []

      for (const lead of leadsAlvo) {
        for (const empresaDestino of empresasDestino) {
          if (lead.empresaId === empresaDestino.id) continue // já está lá, não duplica pra própria empresa

          try {
            const vendorId = lead.ddd !== null ? await getVendorByDDD(lead.ddd, empresaDestino.id) : null
            const regionId = lead.ddd !== null ? await getRegionIdByDDD(lead.ddd, empresaDestino.id) : null
            if (!vendorId) semVendedor++

            const result = await db.insert(leads).values({
              empresaId: empresaDestino.id,
              name: lead.name,
              phone: lead.phone,
              ddd: lead.ddd,
              email: lead.email,
              company: lead.company,
              city: lead.city,
              segment: lead.segment,
              observations: lead.observations,
              source: 'duplicado',
              vendorId,
              regionId,
              assignedAt: vendorId ? new Date().toISOString() : null,
              statusChangedAt: new Date().toISOString(),
            })
            const novoLeadId = Number(result.lastInsertRowid)
            criados++

            await db.insert(leadHistory).values({
              empresaId: empresaDestino.id,
              leadId: novoLeadId,
              userId: ctx.user.id,
              action: 'criado',
              toStatus: 'novo',
              details: `Duplicado do lead #${lead.id} (empresa #${lead.empresaId})${vendorId ? ' e atribuído ao vendedor' : ' sem vendedor no rodízio dessa região'}.`,
            })
            await db.insert(leadHistory).values({
              empresaId: lead.empresaId,
              leadId: lead.id,
              userId: ctx.user.id,
              action: 'duplicado_empresa',
              details: `Duplicado para "${empresaDestino.nome}" — novo lead #${novoLeadId}.`,
            })

            if (vendorId) {
              await db.insert(notifications).values({
                vendedorId: vendorId,
                type: 'lead_assigned',
                title: 'Novo lead atribuído',
                message: `${lead.name} foi duplicado pra você agora (de outra empresa).`,
              })
            }
          } catch (err) {
            falhas.push({
              id: lead.id,
              nome: lead.name,
              empresaDestino: empresaDestino.nome,
              motivo: err instanceof Error ? err.message : 'erro desconhecido',
            })
          }
        }
      }

      return { success: true, criados, semVendedor, falhas }
    }),

  delete: gestorFeatureProcedure('leads_excluir').input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const existing = await db.query.leads.findFirst({
      where: and(eq(leads.id, input.id), eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt)),
    })
    if (!existing) throw new Error('Lead não encontrado')

    const now = new Date().toISOString()
    await db.update(leads).set({ deletedAt: now, deletedBy: ctx.user.id }).where(eq(leads.id, input.id))

    await db.insert(leadHistory).values({
      empresaId: ctx.empresaId,
      leadId: input.id,
      userId: ctx.user.id,
      action: 'excluido',
      details: `Lead "${existing.name}" excluído por ${ctx.user.name}`,
    })

    return { success: true }
  }),

  deleteAll: adminProcedure.input(z.object({ vendorId: z.number().optional() })).mutation(async ({ ctx, input }) => {
    const where = input.vendorId
      ? and(eq(leads.vendorId, input.vendorId), eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt))
      : and(eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt))

    const toDelete = await db.query.leads.findMany({ where })
    if (toDelete.length === 0) return { success: true }

    const now = new Date().toISOString()
    await db.update(leads).set({ deletedAt: now, deletedBy: ctx.user.id }).where(where)

    await db.insert(leadHistory).values(
      toDelete.map((l) => ({
        empresaId: ctx.empresaId,
        leadId: l.id,
        userId: ctx.user.id,
        action: 'excluido' as const,
        details: `Lead "${l.name}" excluído por ${ctx.user.name} (limpeza em massa)`,
      }))
    )

    return { success: true }
  }),

  todayQueue: protectedProcedure.query(async ({ ctx }) => {
    const abordagemLeads = await db.query.leads.findMany({
      where: and(eq(leads.status, 'abordagem'), eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt)),
      with: { vendor: { columns: { passwordHash: false } } },
    })

    const mine = ctx.user.role === 'vendor' ? abordagemLeads.filter((l) => l.vendorId === ctx.user.id) : abordagemLeads

    const severity = (l: (typeof mine)[number]) => (l.slaStatus === 'critico' ? 2 : l.slaStatus === 'em_risco' ? 1 : 0)

    return mine.slice().sort((a, b) => {
      const severityDiff = severity(b) - severity(a)
      if (severityDiff !== 0) return severityDiff
      const aStarted = a.statusChangedAt ?? a.updatedAt
      const bStarted = b.statusChangedAt ?? b.updatedAt
      return aStarted.localeCompare(bStarted)
    })
  }),

  stats: protectedProcedure
    .input(z.object({ dateFrom: z.string().optional(), dateTo: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const allLeadsRaw = await db.query.leads.findMany({
        where: and(eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt)),
        with: { vendor: { columns: { passwordHash: false } } },
      })

      let allLeads = allLeadsRaw
      if (input?.dateFrom) {
        allLeads = allLeads.filter((l) => toLocalDateKey(toUtcISO(getLeadEffectiveDate(l))) >= input.dateFrom!)
      }
      if (input?.dateTo) {
        allLeads = allLeads.filter((l) => toLocalDateKey(toUtcISO(getLeadEffectiveDate(l))) <= input.dateTo!)
      }

      const myLeads = ctx.user.role === 'vendor' ? allLeads.filter((l) => l.vendorId === ctx.user.id) : allLeads

      const byStatus = STATUS_VALUES.reduce((acc, s) => {
        acc[s] = myLeads.filter((l) => l.status === s).length
        return acc
      }, {} as Record<string, number>)

      const byVendor = allLeads.reduce((acc, l) => {
        const name = l.vendor?.name ?? 'Sem vendedor'
        acc[name] = (acc[name] ?? 0) + 1
        return acc
      }, {} as Record<string, number>)

      const total = myLeads.length
      const ganhos = byStatus['ganho'] ?? 0
      const conversion = total > 0 ? Math.round((ganhos / total) * 100) : 0

      return { total, byStatus, byVendor, conversion }
    }),

  // Leads com próximo contato agendado num intervalo de datas — alimenta a
  // Agenda (CalendarBoard.tsx), mesclado ali junto com `compromissos.listar`
  // como uma fonte de dado a mais (não vira linha em `compromissos`, ver
  // plano fase 2 bloco D). Mesmo formato de input de `compromissos.listar`.
  listReminders: protectedProcedure
    .input(z.object({ dataInicio: z.string(), dataFim: z.string(), vendedorId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const rows = await db.query.leads.findMany({
        where: and(eq(leads.empresaId, ctx.empresaId), isNull(leads.deletedAt), isNotNull(leads.nextContactAt)),
        with: { vendor: { columns: { id: true, name: true } } },
      })

      const inicio = new Date(`${input.dataInicio}T00:00:00`)
      const fim = new Date(`${input.dataFim}T23:59:59`)

      const filtrados = rows.filter((l) => {
        if (!l.nextContactAt) return false
        const data = new Date(l.nextContactAt.replace(' ', 'T'))
        if (data < inicio || data > fim) return false
        if (ctx.user.role === 'vendor') return l.vendorId === ctx.user.id
        if (input.vendedorId) return l.vendorId === input.vendedorId
        return true
      })

      return filtrados.map((l) => ({
        id: l.id,
        name: l.name,
        phone: l.phone,
        status: l.status,
        nextContactAt: l.nextContactAt,
        vendor: l.vendor,
      }))
    }),

  // Lead "Ganho" vira cliente de verdade — pedido do João: Joitec/Odin Tubos
  // usam Carteira (esse cadastro completo aqui é o "vendedor obrigado a
  // completar o cadastro" antes do cliente entrar de vez). Odin Compressores
  // NÃO usa Carteira (ver transferirParaPropostas abaixo) — bloqueado aqui.
  transferirParaCarteira: protectedProcedure
    .input(
      z.object({
        leadId: z.number(),
        razaoSocial: z.string().min(2),
        cnpj: z.string().optional(),
        cpf: z.string().optional(),
        inscricaoEstadual: z.string().optional(),
        regiao: z.enum(REGIAO_VALUES),
        estado: z.string().optional(),
        cidade: z.string().optional(),
        nomeContato: z.string().optional(),
        // Gestor confirmou que é outro cliente (nome/telefone igual, CNPJ de outra raiz).
        confirmarOutroCliente: z.boolean().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')
      if (lead.status !== 'ganho') throw new Error('Só dá pra transferir um lead que já está na etapa Ganho')
      if (lead.convertidoParaClienteId || lead.convertidoParaPropostaId) throw new Error('Este lead já foi transferido')
      if (!lead.vendorId) throw new Error('Este lead não tem vendedor atribuído')

      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId) })
      if (empresa?.slug === 'odin-compressores') throw new Error('Odin Compressores não usa Carteira — transfira pra Propostas')

      let cnpjLimpo: string | undefined
      if (input.cnpj) {
        if (!cnpjValido(input.cnpj)) throw new Error('CNPJ inválido')
        cnpjLimpo = limparCnpj(input.cnpj)
        const existente = await db.query.clientes.findFirst({ where: and(eq(clientes.cnpj, cnpjLimpo), eq(clientes.empresaId, ctx.empresaId)) })
        if (existente && !existente.deletedAt) throw new Error('Já existe um cliente com este CNPJ')
      }
      let cpfLimpo: string | undefined
      if (input.cpf) {
        if (!cpfValido(input.cpf)) throw new Error('CPF inválido')
        cpfLimpo = limparCpf(input.cpf)
        const existente = await db.query.clientes.findFirst({ where: and(eq(clientes.cpf, cpfLimpo), eq(clientes.empresaId, ctx.empresaId)) })
        if (existente && !existente.deletedAt) throw new Error('Já existe um cliente com este CPF')
      }

      const vendedorAtualId = lead.vendorId
      // Regra única de duplicado (CNPJ, nome, telefone do lead) — lib/clienteDuplicado.ts.
      await travarDuplicado(ctx.empresaId, {
        doc: cnpjLimpo || cpfLimpo,
        nomes: [input.razaoSocial],
        telefones: [`${lead.ddd ?? ''}${lead.phone ?? ''}`],
        podeForcar: !!input.confirmarOutroCliente && ctx.user.role !== 'vendor',
      })
      const result = await db.insert(clientes).values({
        empresaId: ctx.empresaId,
        razaoSocial: input.razaoSocial,
        cnpj: cnpjLimpo,
        cpf: cpfLimpo,
        codigo: `M${Date.now()}`,
        inscricaoEstadual: input.inscricaoEstadual,
        regiao: input.regiao,
        estado: input.estado,
        cidade: input.cidade || lead.city,
        telefoneWhatsapp: `${lead.ddd}${lead.phone}`,
        email: lead.email || undefined,
        nomeContato: input.nomeContato || lead.name,
        cadastradoPor: ctx.user.id,
        vendedorAtualId,
        origemMarketing: true,
        // Lead da loja virtual/site conta no canal "site" dos relatórios de Marketing.
        origemMarketingTipo: /^(ecommerce|site|loja)/.test(lead.source || '') ? 'site' : 'padrao',
      })
      const clienteId = Number(result.lastInsertRowid)

      await db.insert(carteiraHistorico).values({ clienteId, vendedorId: vendedorAtualId })
      await db.insert(funilMensal).values({ clienteId, vendedorId: vendedorAtualId, mesReferencia: mesReferenciaAtual() })
      await db.update(leads).set({ convertidoParaClienteId: clienteId }).where(eq(leads.id, input.leadId))
      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.leadId,
        userId: ctx.user.id,
        action: 'transferido_carteira',
        details: `Transferido pra Carteira como "${input.razaoSocial}" por ${ctx.user.name}`,
      })

      return { clienteId }
    }),

  // Mesma ideia, só que pra Odin Compressores: não vira cliente de Carteira,
  // vira uma Proposta (dali pra frente segue o funil normal de Propostas —
  // ver propostas.ts). Pedido do João: diferente da "Nova Proposta" comum
  // (que só exige nome), aqui exige produto/serviço já na transferência —
  // o vendedor não pode jogar o lead pra Propostas sem dizer o que está
  // sendo proposto.
  transferirParaPropostas: protectedProcedure
    .input(
      z.object({
        leadId: z.number(),
        produtosDescricao: z.string().min(1, 'Descreva o que está sendo proposto'),
        produtosItens: z.string().optional(),
        clienteWhatsapp: z.string().optional(),
        formaPagamento: z.string().optional(),
        // Opcional — se o lead ainda não tem código SAP (leads.codSap), o
        // vendedor pode digitar aqui na hora de transferir, sem precisar
        // voltar pro cadastro do lead antes. Pedido do João, 2026-09-11.
        codSap: z.string().optional(),
        // CNPJ/CPF do cliente — obrigatório na proposta desde 2026-11-17.
        // Vem do lead (leads.cnpj, formulário da Meta) se não digitar.
        cnpj: z.string().optional(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')
      // Pedido do João, 2026-08-31: pra Odin Compressores o botão de
      // transferir pra Propostas libera já em "Em Negociação", não só em
      // "Ganho" — o time quer levar o lead pro módulo de Propostas (que já
      // acompanha revenda/comissão/arquivo) assim que a negociação começa
      // de verdade, sem esperar fechar antes de começar a trabalhar a
      // proposta formal. "Ganho" continua valendo também, pra não travar
      // quem já tinha passado direto dessa etapa antes da mudança.
      if (!ETAPAS_TRANSFERIVEIS_PROPOSTA.includes(lead.status)) throw new Error('Só dá pra transferir um lead que já está em Negociação ou Ganho')
      if (lead.convertidoParaClienteId || lead.convertidoParaPropostaId) throw new Error('Este lead já foi transferido')
      if (!lead.vendorId) throw new Error('Este lead não tem vendedor atribuído')

      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId) })
      if (empresa?.slug !== 'odin-compressores') throw new Error('Essa empresa usa Carteira, não Propostas — transfira pra Carteira')

      // Se o vendedor digitou o código SAP agora (campo é opcional, o lead
      // pode já ter vindo com um de leads.codSap), prevalece o que foi
      // digitado — mas sem apagar um valor já existente por engano.
      const codSap = input.codSap?.trim() || lead.codSap || undefined
      const docCliente = normalizarDocumento(input.cnpj?.trim() || lead.cnpj || '')
      if (!documentoValido(docCliente)) throw new Error('Informe um CNPJ (ou CPF, ou RUC do exterior) válido do cliente')
      // Pré-cadastro L00001… (2026-12-03): CNPJ de outro vendedor trava aqui.
      await conferirPreCadastro(ctx.empresaId, docCliente, lead.vendorId)

      const result = await db.insert(propostas).values({
        empresaId: ctx.empresaId,
        vendedorId: lead.vendorId,
        clienteNome: lead.name,
        clienteWhatsapp: input.clienteWhatsapp || `${lead.ddd}${lead.phone}`,
        produtosDescricao: input.produtosDescricao,
        produtosItens: input.produtosItens || undefined,
        formaPagamento: input.formaPagamento || undefined,
        observacoes: input.observacoes || undefined,
        codSap,
        cnpj: docCliente,
        stage: 'proposta',
      })
      const propostaId = Number(result.lastInsertRowid)
      await garantirCodigoL({ empresaId: ctx.empresaId, documento: docCliente, nome: lead.name, vendedorId: lead.vendorId, criadoPorId: ctx.user.id, propostaId, leadId: lead.id })

      const updatesLead: Record<string, unknown> = { convertidoParaPropostaId: propostaId }
      // Grava de volta no lead também — se ele ainda não tinha código SAP,
      // fica registrado lá igual se tivesse sido preenchido em LeadDetail.
      if (input.codSap?.trim() && !lead.codSap) updatesLead.codSap = input.codSap.trim()
      await db.update(leads).set(updatesLead).where(eq(leads.id, input.leadId))
      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.leadId,
        userId: ctx.user.id,
        action: 'transferido_propostas',
        details: `Transferido pra Propostas por ${ctx.user.name}`,
      })
      await notificarGestores(ctx.empresaId, 'Nova proposta (via Lead ganho)', `${lead.name} — proposta criada a partir do lead ganho por ${ctx.user.name}`)

      return { propostaId }
    }),

  // Pedido do João, 2026-09-04: depois que o lead da Odin Compressores é
  // transferido pra Propostas, `changeStatus` trava a etapa dele por
  // completo (ver o bloqueio de `convertidoParaPropostaId` lá) — não dava
  // pra marcar esse lead como "Ganho", mesmo a negociação tendo ido pra
  // frente de verdade. Esse endpoint é a única exceção àquele bloqueio:
  // só muda a etapa pra "Ganho", sem pedir valor final/forma de pagamento
  // (REQUIRED_FIELDS_BY_STATUS de 'ganho' não se aplica aqui — esses
  // números vivem na Proposta/Pedido, não no lead, pra essa empresa).
  // Valor do pedido (João, 2026-12-04, reclamação da Emily: "quando eu
  // coloco como ganho o CRM não dá a opção de colocar o valor") — fica no
  // lead e vai pro pedido que nasce da proposta (se o pedido ainda estiver
  // sem valor; o valor da etapa Pedido continua valendo por cima).
  marcarGanhoPosProposta: protectedProcedure.input(z.object({ id: z.number(), valor: z.number().positive('Informe o valor do pedido').optional() })).mutation(async ({ ctx, input }) => {
    const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')
    if (!lead.convertidoParaPropostaId) throw new Error('Só dá pra marcar como Ganho depois de transferir o lead pra Propostas')
    if (lead.status === 'ganho') throw new Error('Este lead já está marcado como Ganho')

    await db
      .update(leads)
      .set({
        status: 'ganho',
        statusChangedAt: sql`(datetime('now'))`,
        updatedAt: sql`(datetime('now'))`,
        nextContactAt: null,
        idleAlertSentAt: null,
        autoReassignedAt: null,
        followUpCount: 0,
        requiresAttachment: false,
        attemptCount: 0,
        slaStatus: null,
        abordagem4hAlertSentAt: null,
        lastContactStaleAlertSentAt: null,
        ...(input.valor ? { finalOrderValue: input.valor } : {}),
      })
      .where(eq(leads.id, input.id))
    if (input.valor) await valorNoPedidoDaProposta(lead.convertidoParaPropostaId, input.valor)

    await db.insert(leadHistory).values({
      empresaId: ctx.empresaId,
      leadId: input.id,
      userId: ctx.user.id,
      action: 'status_alterado',
      fromStatus: lead.status,
      toStatus: 'ganho',
      details: `Marcado como Ganho por ${ctx.user.name} (já transferido pra Proposta #${lead.convertidoParaPropostaId})${input.valor ? ` — valor do pedido R$ ${input.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : ''}`,
    })

    return { success: true }
  }),

  // Lead que já estava Ganho antes do valor ser pedido (Emily, 2026-12-04:
  // "mas onde coloco o valor agora?") — põe/corrige o valor do pedido.
  valorGanhoPosProposta: protectedProcedure.input(z.object({ id: z.number(), valor: z.number().positive('Informe o valor do pedido') })).mutation(async ({ ctx, input }) => {
    const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
    if (!lead) throw new Error('Lead não encontrado')
    if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
    if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')
    if (!lead.convertidoParaPropostaId || lead.status !== 'ganho') throw new Error('Só para lead Ganho já transferido pra Propostas')
    await db.update(leads).set({ finalOrderValue: input.valor, updatedAt: sql`(datetime('now'))` }).where(eq(leads.id, input.id))
    await valorNoPedidoDaProposta(lead.convertidoParaPropostaId, input.valor)
    await db.insert(leadHistory).values({
      empresaId: ctx.empresaId,
      leadId: input.id,
      userId: ctx.user.id,
      action: 'status_alterado',
      fromStatus: 'ganho',
      toStatus: 'ganho',
      details: `Valor do pedido ${lead.finalOrderValue ? 'corrigido' : 'informado'} por ${ctx.user.name}: R$ ${input.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
    })
    return { success: true }
  }),

  // Mesma exceção do marcarGanhoPosProposta, pro outro lado: o lead da Odin
  // Compressores transferido pra Propostas não tinha como ir pra "Perdido"
  // (João, 2026-11-06: "queria pôr como perdido mas não tem a opção").
  marcarPerdidoPosProposta: protectedProcedure
    .input(z.object({ id: z.number(), lossReason: z.string().trim().min(3, 'Escreva o motivo da perda') }))
    .mutation(async ({ ctx, input }) => {
      const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.id), isNull(leads.deletedAt)) })
      if (!lead) throw new Error('Lead não encontrado')
      if (lead.empresaId !== ctx.empresaId) throw new Error('Acesso negado')
      if ((ctx.user.role === 'vendor' || ctx.user.role === 'gestor') && lead.vendorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'leads_gerenciar_todos'))) throw new Error('Acesso negado')
      if (!lead.convertidoParaPropostaId) throw new Error('Use as etapas do lead pra marcar como Perdido')
      if (lead.status === 'perdido') throw new Error('Este lead já está como Perdido')

      await db
        .update(leads)
        .set({
          status: 'perdido',
          lossReason: input.lossReason,
          statusChangedAt: sql`(datetime('now'))`,
          updatedAt: sql`(datetime('now'))`,
          nextContactAt: null,
          idleAlertSentAt: null,
          autoReassignedAt: null,
          followUpCount: 0,
          requiresAttachment: false,
          attemptCount: 0,
          slaStatus: null,
          abordagem4hAlertSentAt: null,
          lastContactStaleAlertSentAt: null,
        })
        .where(eq(leads.id, input.id))

      await db.insert(leadHistory).values({
        empresaId: ctx.empresaId,
        leadId: input.id,
        userId: ctx.user.id,
        action: 'status_alterado',
        fromStatus: lead.status,
        toStatus: 'perdido',
        details: `Marcado como Perdido por ${ctx.user.name} (já transferido pra Proposta #${lead.convertidoParaPropostaId}) — motivo: ${input.lossReason}`,
      })

      // A proposta acompanha (vira Perdida com o mesmo motivo) — ver
      // sincronizarPropostaDoLead. Pedido do João, 2026-11-11.
      await sincronizarPropostaDoLead({
        propostaId: lead.convertidoParaPropostaId,
        empresaId: ctx.empresaId,
        userId: ctx.user.id,
        novoStatus: 'perdido',
        nextContactAt: null,
        motivo: input.lossReason,
      })

      return { success: true }
    }),
})

// Pedido já criado a partir da proposta e ainda sem valor: recebe o valor do
// lead ganho. Pedido com valor (etapa Pedido preenchida) não é mexido.
export async function valorNoPedidoDaProposta(propostaId: number, valor: number) {
  const proposta = await db.query.propostas.findFirst({ where: eq(propostas.id, propostaId), columns: { convertidoParaOrdemId: true } })
  const ordemId = proposta?.convertidoParaOrdemId
  if (!ordemId) return
  const det = await db.query.ordemDetalhes.findFirst({ where: eq(ordemDetalhes.ordemId, ordemId) })
  if (!det) await db.insert(ordemDetalhes).values({ ordemId, valorPedido: valor })
  else if (!det.valorPedido) await db.update(ordemDetalhes).set({ valorPedido: valor }).where(eq(ordemDetalhes.id, det.id))
}
