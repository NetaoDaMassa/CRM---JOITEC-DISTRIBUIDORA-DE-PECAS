import { z } from 'zod'
import { and, asc, desc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm'
import { router, chatProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { chatConversas, chatParticipantes, chatMensagens, users, leads, clientes, ordens, visitas, solicitacoesCredito, empresas, vendas } from '../db/schema.js'
import { agoraSqlite } from '../lib/dataBr.js'
import { atrasada, limparAvisosSemResposta, pendenciaDe } from '../lib/chatSemResposta.js'
import { emitirNovaMensagem, emitirParaUsuario, emitirParaConversa } from '../lib/chatSocket.js'
import { assuntosDasConversas } from '../lib/chatAssunto.js'
import { lerRespostas, salvarRespostas } from '../lib/chatRespostas.js'
import { sugerirRespostas, sugestaoDisponivel } from '../lib/chatSugestao.js'
import { cardsDoPedidoSap, contasDoEstoque, podeConversarSobrePedido, processoDoPedido, vendedorDonoDoPedido } from '../lib/expedicaoChat.js'

const TIPO_REGISTRO_VALUES = ['lead', 'cliente', 'pedido', 'visita', 'consulta_credito', 'pix_comprovante'] as const
// 'pix_comprovante': idOrigem é o id da venda (comprovante do PIX que o vendedor manda pra Rubia).
// 'expedicao': idOrigem é o DocEntry do pedido no SAP (ver lib/expedicaoChat.ts).
const TIPO_ORIGEM_VALUES = [...TIPO_REGISTRO_VALUES, 'expedicao'] as const

// Resolve o "do que se trata" + quem é o responsável atual do registro, pra
// auto-adicionar como participante na hora de criar a conversa e pra
// mostrar o título sempre atualizado na lista (o `tituloSnapshot` salvo no
// banco só serve de fallback se o registro tiver sido excluído depois).
// Genérico de propósito — novo tipo de origem no futuro só precisa de um
// `case` novo aqui, não mexe em mais nada do chat.
// `titulo` aqui é só a parte "do que se trata" (nome do lead/cliente, nº do
// pedido...) — quem monta o título final da conversa (abrirPorOrigem) põe
// o nome do FUNCIONÁRIO responsável na frente, pra identificar de cara
// quem tá envolvido numa lista com muitas conversas. Pedido do João,
// 2026-10-02: "mostrar primeiro quem tá de funcionário, depois o nome do
// cliente/lead".
async function resolverOrigem(
  tipoOrigem: (typeof TIPO_REGISTRO_VALUES)[number],
  idOrigem: number
): Promise<{ titulo: string; vendedorId: number | null; vendedorNome: string | null } | null> {
  switch (tipoOrigem) {
    case 'lead': {
      const l = await db.query.leads.findFirst({
        where: eq(leads.id, idOrigem),
        columns: { name: true, vendorId: true },
        with: { vendor: { columns: { name: true } } },
      })
      return l ? { titulo: l.name, vendedorId: l.vendorId, vendedorNome: l.vendor?.name ?? null } : null
    }
    case 'cliente': {
      const c = await db.query.clientes.findFirst({
        where: eq(clientes.id, idOrigem),
        columns: { razaoSocial: true, vendedorAtualId: true },
        with: { vendedorAtual: { columns: { name: true } } },
      })
      return c ? { titulo: c.razaoSocial, vendedorId: c.vendedorAtualId, vendedorNome: c.vendedorAtual?.name ?? null } : null
    }
    case 'pedido': {
      const o = await db.query.ordens.findFirst({
        where: eq(ordens.id, idOrigem),
        columns: { vendedorId: true },
        with: { cliente: { columns: { razaoSocial: true } }, vendedor: { columns: { name: true } } },
      })
      return o
        ? { titulo: `Pedido #${idOrigem}${o.cliente ? ` — ${o.cliente.razaoSocial}` : ''}`, vendedorId: o.vendedorId, vendedorNome: o.vendedor?.name ?? null }
        : null
    }
    case 'visita': {
      const v = await db.query.visitas.findFirst({
        where: eq(visitas.id, idOrigem),
        columns: { clienteNome: true, vendedorId: true },
        with: { vendedor: { columns: { name: true } } },
      })
      return v
        ? { titulo: `Visita${v.clienteNome ? ` — ${v.clienteNome}` : ''}`, vendedorId: v.vendedorId, vendedorNome: v.vendedor?.name ?? null }
        : null
    }
    case 'consulta_credito': {
      const s = await db.query.solicitacoesCredito.findFirst({
        where: eq(solicitacoesCredito.id, idOrigem),
        columns: { vendedorSolicitanteId: true, nomeAvulso: true, cnpjAvulso: true },
        with: { cliente: { columns: { razaoSocial: true } }, vendedorSolicitante: { columns: { name: true } } },
      })
      return s
        ? {
            titulo: `Consulta de crédito — ${s.cliente?.razaoSocial ?? s.nomeAvulso ?? s.cnpjAvulso ?? '—'}`,
            vendedorId: s.vendedorSolicitanteId,
            vendedorNome: s.vendedorSolicitante?.name ?? null,
          }
        : null
    }
    case 'pix_comprovante': {
      const v = await db.query.vendas.findFirst({
        where: eq(vendas.id, idOrigem),
        columns: { vendedorId: true, numeroPedido: true },
        with: { cliente: { columns: { razaoSocial: true } }, vendedor: { columns: { name: true } } },
      })
      return v
        ? {
            titulo: `Comprovante PIX — ${v.cliente?.razaoSocial ?? '—'}${v.numeroPedido ? ` · pedido ${v.numeroPedido}` : ''}`,
            vendedorId: v.vendedorId,
            vendedorNome: v.vendedor?.name ?? null,
          }
        : null
    }
  }
}

// Comprovante do PIX (João, 2026-12-01): a conversa já nasce com a Rubia
// (quem tem Adiantamento PIX e se chama Rubia).
async function contasFinanceiroDoPix(): Promise<number[]> {
  const r = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isActive, true), sql`(lower(${users.name}) like 'rubia%' or lower(${users.name}) like 'rúbia%' or lower(${users.name}) like 'rÚbia%' or lower(${users.username}) like 'rubia%')`, sql`exists (select 1 from permissoes_admin p where p.user_id = ${users.id} and p.feature in ('adiantamento_pix', 'solicitacao_credito'))`))
  return r.map((x) => x.id)
}

// Consulta de crédito: a conversa já nasce com a Rubia (financeiro) e com
// quem respondeu a consulta — o vendedor não precisa procurar ninguém
// (João, 2026-11-27).
async function contasFinanceiroDaConsulta(solicitacaoId: number): Promise<number[]> {
  const ids = new Set<number>()
  const rubia = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isActive, true), sql`(lower(${users.name}) like 'rubia%' or lower(${users.name}) like 'rúbia%' or lower(${users.name}) like 'rÚbia%' or lower(${users.username}) like 'rubia%')`, sql`exists (select 1 from permissoes_admin p where p.user_id = ${users.id} and p.feature = 'solicitacao_credito')`))
  for (const r of rubia) ids.add(r.id)
  const s = await db.query.solicitacoesCredito.findFirst({ where: eq(solicitacoesCredito.id, solicitacaoId), columns: { decididoPor: true } })
  if (s?.decididoPor) ids.add(s.decididoPor)
  return [...ids]
}

async function garantirParticipante(conversaId: number, userId: number) {
  const existente = await db.query.chatParticipantes.findFirst({
    where: and(eq(chatParticipantes.conversaId, conversaId), eq(chatParticipantes.userId, userId)),
  })
  if (!existente) await db.insert(chatParticipantes).values({ conversaId, userId })
}

// Com o chat aberto pra todos, vendedor só entra pela origem em conversa de
// registro que ele pode ver — mesmas regras das telas de cada registro.
// Quem já participa (foi convidado) continua entrando.
async function vendedorPodeVerOrigem(tipoOrigem: (typeof TIPO_REGISTRO_VALUES)[number], idOrigem: number, userId: number): Promise<boolean> {
  switch (tipoOrigem) {
    case 'lead': {
      const l = await db.query.leads.findFirst({ where: eq(leads.id, idOrigem), columns: { vendorId: true } })
      if (!l) return false
      if (l.vendorId === null || l.vendorId === userId) return true
      return (await temFeature(userId, 'leads_transferir')) || (await temFeature(userId, 'leads_excluir')) || (await temFeature(userId, 'leads_gerenciar_todos'))
    }
    case 'cliente': {
      const c = await db.query.clientes.findFirst({ where: eq(clientes.id, idOrigem), columns: { vendedorAtualId: true } })
      return c?.vendedorAtualId === userId
    }
    case 'pedido': {
      const o = await db.query.ordens.findFirst({ where: eq(ordens.id, idOrigem), columns: { vendedorId: true } })
      return o?.vendedorId === userId
    }
    case 'visita': {
      const v = await db.query.visitas.findFirst({ where: eq(visitas.id, idOrigem), columns: { vendedorId: true } })
      return v?.vendedorId === userId
    }
    case 'consulta_credito': {
      const s = await db.query.solicitacoesCredito.findFirst({ where: eq(solicitacoesCredito.id, idOrigem), columns: { vendedorSolicitanteId: true } })
      return s?.vendedorSolicitanteId === userId
    }
    case 'pix_comprovante': {
      const v = await db.query.vendas.findFirst({ where: eq(vendas.id, idOrigem), columns: { vendedorId: true } })
      return v?.vendedorId === userId
    }
  }
}

// Citação (responder mensagem, igual WhatsApp): resumo da mensagem original.
async function citacoesDe(ids: number[]) {
  const unicos = [...new Set(ids.filter((x): x is number => !!x))]
  if (!unicos.length) return new Map<number, { id: number; autorNome: string; tipo: string; texto: string | null; nomeArquivo: string | null }>()
  const rows = await db
    .select({ id: chatMensagens.id, autorNome: users.name, tipo: chatMensagens.tipo, texto: chatMensagens.texto, nomeArquivo: chatMensagens.nomeArquivo })
    .from(chatMensagens)
    .innerJoin(users, eq(users.id, chatMensagens.autorId))
    .where(inArray(chatMensagens.id, unicos))
  return new Map(rows.map((r) => [r.id, r]))
}

async function souParticipanteDe(conversaId: number, userId: number) {
  return !!(await db.query.chatParticipantes.findFirst({ where: and(eq(chatParticipantes.conversaId, conversaId), eq(chatParticipantes.userId, userId)) }))
}

export const chatRouter = router({
  // Respostas prontas (cada pessoa a sua lista) + sugestão da IA.
  respostas: router({
    listar: chatProcedure.query(async ({ ctx }) => ({ lista: await lerRespostas(ctx.user.id), iaDisponivel: sugestaoDisponivel() })),
    salvar: chatProcedure.input(z.object({ lista: z.array(z.string().max(1000)) })).mutation(async ({ ctx, input }) => ({ lista: await salvarRespostas(ctx.user.id, input.lista) })),
    sugerir: chatProcedure.input(z.object({ conversaId: z.number() })).mutation(async ({ ctx, input }) => {
      if (!(await souParticipanteDe(input.conversaId, ctx.user.id))) throw new Error('Você não participa dessa conversa.')
      const conversa = await db.query.chatConversas.findFirst({ where: eq(chatConversas.id, input.conversaId) })
      if (!conversa) throw new Error('Conversa não encontrada')
      const msgs = await db
        .select({ autorId: chatMensagens.autorId, autorNome: users.name, tipo: chatMensagens.tipo, texto: chatMensagens.texto })
        .from(chatMensagens)
        .innerJoin(users, eq(users.id, chatMensagens.autorId))
        .where(and(eq(chatMensagens.conversaId, input.conversaId), isNull(chatMensagens.deletedAt)))
        .orderBy(desc(chatMensagens.createdAt))
        .limit(15)
      if (!msgs.length) throw new Error('Ainda não tem mensagem nessa conversa pra sugerir resposta.')
      const assunto = (await assuntosDasConversas([conversa])).get(conversa.id)
      const partes = [conversa.tituloSnapshot, assunto?.clienteCodigo ? `cód. ${assunto.clienteCodigo}` : null, assunto?.pedidoSap ? `pedido ${assunto.pedidoSap}` : null].filter(Boolean)
      const sugestoes = await sugerirRespostas({
        eu: ctx.user.name,
        assunto: partes.join(' · '),
        mensagens: msgs.reverse().map((m) => ({
          autor: m.autorNome,
          minha: m.autorId === ctx.user.id,
          texto: m.tipo === 'texto' ? (m.texto ?? '') : m.tipo === 'imagem' ? `[mandou uma foto]${m.texto ? ` ${m.texto}` : ''}` : m.tipo === 'audio' ? '[mandou um áudio]' : `[mandou um arquivo]${m.texto ? ` ${m.texto}` : ''}`,
        })),
      })
      return { sugestoes }
    }),
  }),

  // Cross-empresa de propósito — "todo mundo, grupo inteiro" (pedido do
  // João, 2026-10-02): qualquer um pode começar uma conversa direta com
  // qualquer outro, não só gente da própria empresa.
  usuarios: chatProcedure.query(async ({ ctx }) => {
    return db
      .select({
        id: users.id,
        name: users.name,
        empresaId: users.empresaId,
        empresaNome: empresas.nome,
        chatOnline: users.chatOnline,
        chatUltimaAtividadeEm: users.chatUltimaAtividadeEm,
        fotoUrl: users.fotoUrl,
      })
      .from(users)
      .innerJoin(empresas, eq(empresas.id, users.empresaId))
      .where(and(eq(users.isActive, true), ne(users.id, ctx.user.id)))
      .orderBy(asc(users.name))
  }),

  // Acha (ou cria na hora) a conversa vinculada a um registro — é o que
  // alimenta o botão "Conversar sobre isso", sempre idempotente: clicar de
  // novo no mesmo registro sempre volta pra mesma conversa, nunca duplica.
  conversas: router({
    abrirPorOrigem: chatProcedure
      .input(z.object({ tipoOrigem: z.enum(TIPO_ORIGEM_VALUES), idOrigem: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const existente = await db.query.chatConversas.findFirst({
          where: and(eq(chatConversas.tipoOrigem, input.tipoOrigem), eq(chatConversas.idOrigem, input.idOrigem)),
        })
        const jaParticipa = existente
          ? !!(await db.query.chatParticipantes.findFirst({ where: and(eq(chatParticipantes.conversaId, existente.id), eq(chatParticipantes.userId, ctx.user.id)) }))
          : false

        // Pedido na expedição: a conversa já nasce com a conta do estoque
        // daquela empresa e o vendedor dono do cliente, sem escolher pessoa.
        if (input.tipoOrigem === 'expedicao') {
          const cards = await cardsDoPedidoSap(input.idOrigem)
          if (!cards.length) throw new Error('Pedido não encontrado na expedição.')
          if (!jaParticipa && !(await podeConversarSobrePedido(ctx.user, cards))) throw new Error('Esse pedido é de um cliente de outro vendedor.')
          const estoque = await contasDoEstoque(cards[0].empresaId)
          if (!estoque.length) throw new Error('Essa empresa ainda não tem conta do estoque no CRM.')
          const dono = await vendedorDonoDoPedido(cards)
          let id = existente?.id
          if (!id) {
            const r = await db.insert(chatConversas).values({
              tipoOrigem: 'expedicao',
              idOrigem: input.idOrigem,
              tituloSnapshot: `${dono ? `${dono.nome} — ` : ''}Pedido ${cards[0].pedidosSap}${cards[0].clienteNome ? ` — ${cards[0].clienteNome}` : ''}`,
              criadoPor: ctx.user.id,
            })
            id = Number(r.lastInsertRowid)
          }
          for (const userId of new Set([ctx.user.id, ...estoque, ...(dono ? [dono.id] : [])])) {
            await garantirParticipante(id, userId)
            if (userId !== ctx.user.id) emitirParaUsuario(userId, 'chat:conversaAtualizada', { conversaId: id })
          }
          return { id, precisaEscolherComQuemFalar: false }
        }

        if (ctx.user.role === 'vendor' && !ctx.user.superAdmin && !jaParticipa && !(await vendedorPodeVerOrigem(input.tipoOrigem, input.idOrigem, ctx.user.id))) {
          throw new Error('Esse registro é de outro vendedor.')
        }

        let conversaId: number
        if (existente) {
          conversaId = existente.id
          await garantirParticipante(conversaId, ctx.user.id)
        } else {
          const origem = await resolverOrigem(input.tipoOrigem, input.idOrigem)
          // "Fulano — Lead/Cliente/Pedido tal": o funcionário responsável
          // primeiro, pra identificar de cara numa lista com muitas
          // conversas quem está envolvido, antes mesmo do que se trata.
          const titulo = origem ? (origem.vendedorNome ? `${origem.vendedorNome} — ${origem.titulo}` : origem.titulo) : null
          const result = await db.insert(chatConversas).values({
            tipoOrigem: input.tipoOrigem,
            idOrigem: input.idOrigem,
            tituloSnapshot: titulo,
            criadoPor: ctx.user.id,
          })
          conversaId = Number(result.lastInsertRowid)

          await garantirParticipante(conversaId, ctx.user.id)
          if (origem?.vendedorId && origem.vendedorId !== ctx.user.id) {
            await garantirParticipante(conversaId, origem.vendedorId)
            emitirParaUsuario(origem.vendedorId, 'chat:conversaAtualizada', { conversaId })
          }
        }

        if (input.tipoOrigem === 'consulta_credito' || input.tipoOrigem === 'pix_comprovante') {
          const contas = input.tipoOrigem === 'consulta_credito' ? await contasFinanceiroDaConsulta(input.idOrigem) : await contasFinanceiroDoPix()
          for (const userId of contas) {
            if (userId === ctx.user.id) continue
            const ja = await db.query.chatParticipantes.findFirst({ where: and(eq(chatParticipantes.conversaId, conversaId), eq(chatParticipantes.userId, userId)) })
            if (ja) continue
            await garantirParticipante(conversaId, userId)
            emitirParaUsuario(userId, 'chat:conversaAtualizada', { conversaId })
          }
        }

        // O vendedor costuma já SER o responsável do lead/cliente — auto-
        // adicionar "o dono do registro" não ajuda em nada nesse caso comum.
        // Em vez de adivinhar quem mais deveria entrar, avisa o front que
        // essa conversa ainda está "sozinha" (só quem abriu) pra oferecer
        // escolher com quem falar (financeiro, gestor, admin, marketing,
        // qualquer um) — pedido do João, 2026-10-02.
        const totalParticipantes = await db.query.chatParticipantes.findMany({ where: eq(chatParticipantes.conversaId, conversaId) })
        return { id: conversaId, precisaEscolherComQuemFalar: totalParticipantes.length <= 1 }
      }),

    // Conversa direta (sem vínculo com registro nenhum) entre duas pessoas
    // — mesma lógica de idempotência: já existindo uma entre os dois, volta
    // pra ela em vez de criar outra.
    abrirDireta: chatProcedure.input(z.object({ outroUserId: z.number() })).mutation(async ({ ctx, input }) => {
      if (input.outroUserId === ctx.user.id) throw new Error('Não dá pra abrir uma conversa consigo mesmo.')

      // Achar a conversa 'direta' que já existe entre os dois, se tiver,
      // numa única consulta — antes fazia 1 consulta POR conversa que o
      // usuário já tinha (loop com await dentro), ficando mais lento à
      // medida que "muitas conversas" se acumulavam (achado do João,
      // 2026-10-02, testando com várias conversas já abertas).
      const minhas = await db.query.chatParticipantes.findMany({
        where: eq(chatParticipantes.userId, ctx.user.id),
        columns: { conversaId: true },
      })
      const conversaIds = minhas.map((m) => m.conversaId)
      if (conversaIds.length) {
        const [existente] = await db
          .select({ conversaId: chatParticipantes.conversaId })
          .from(chatParticipantes)
          .innerJoin(chatConversas, eq(chatConversas.id, chatParticipantes.conversaId))
          .where(
            and(
              eq(chatParticipantes.userId, input.outroUserId),
              eq(chatConversas.tipoOrigem, 'direta'),
              inArray(chatParticipantes.conversaId, conversaIds)
            )
          )
          .limit(1)
        if (existente) return { id: existente.conversaId }
      }

      const outro = await db.query.users.findFirst({ where: eq(users.id, input.outroUserId), columns: { name: true } })
      if (!outro) throw new Error('Usuário não encontrado')

      const result = await db.insert(chatConversas).values({
        tipoOrigem: 'direta',
        tituloSnapshot: outro.name,
        criadoPor: ctx.user.id,
      })
      const conversaId = Number(result.lastInsertRowid)
      await garantirParticipante(conversaId, ctx.user.id)
      await garantirParticipante(conversaId, input.outroUserId)
      emitirParaUsuario(input.outroUserId, 'chat:conversaAtualizada', { conversaId })
      return { id: conversaId }
    }),

    // "Mini grupo": conversa com título escolhido na hora e várias pessoas
    // de uma vez (ao contrário de 'direta', que é sempre par a par) — não
    // tem vínculo com nenhum registro do CRM. Pedido do João, 2026-10-03.
    criarGrupo: chatProcedure
      .input(z.object({ titulo: z.string().trim().min(1, 'Dá um título pro grupo'), participantesIds: z.array(z.number()).min(1, 'Escolhe pelo menos mais uma pessoa') }))
      .mutation(async ({ ctx, input }) => {
        const result = await db.insert(chatConversas).values({
          tipoOrigem: 'grupo',
          tituloSnapshot: input.titulo,
          criadoPor: ctx.user.id,
        })
        const conversaId = Number(result.lastInsertRowid)
        await garantirParticipante(conversaId, ctx.user.id)
        for (const userId of new Set(input.participantesIds)) {
          if (userId === ctx.user.id) continue
          await garantirParticipante(conversaId, userId)
          emitirParaUsuario(userId, 'chat:conversaAtualizada', { conversaId })
        }
        return { id: conversaId }
      }),

    // Excluir um grupo — poder de admin (ver comentário na coluna
    // `deletedAt` em schema.ts). Conversa 'direta' ou vinculada a registro
    // não entra aqui: "não pode apagar, só admin mesmo" foi pedido
    // especificamente pros mini grupos (pedido do João, 2026-10-03).
    // Soft-delete (não perde o histórico) — some da lista de todo mundo.
    excluir: chatProcedure.input(z.object({ conversaId: z.number() })).mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== 'admin' && !ctx.user.superAdmin) throw new Error('Só admin pode excluir um grupo.')
      const souParticipante = await db.query.chatParticipantes.findFirst({
        where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
      })
      if (!souParticipante) throw new Error('Você não participa dessa conversa.')
      const conversa = await db.query.chatConversas.findFirst({ where: eq(chatConversas.id, input.conversaId) })
      if (!conversa || conversa.tipoOrigem !== 'grupo') throw new Error('Só dá pra excluir um grupo.')

      await db.update(chatConversas).set({ deletedAt: agoraSqlite() }).where(eq(chatConversas.id, input.conversaId))
      const participantes = await db.query.chatParticipantes.findMany({ where: eq(chatParticipantes.conversaId, input.conversaId) })
      for (const p of participantes) {
        if (p.userId === ctx.user.id) continue
        emitirParaUsuario(p.userId, 'chat:conversaExcluida', { conversaId: input.conversaId })
      }
      return { success: true }
    }),

    // Adiciona mais alguém numa conversa já existente (igual entrar num
    // grupo de WhatsApp) — qualquer participante atual pode convidar.
    adicionarParticipante: chatProcedure
      .input(z.object({ conversaId: z.number(), userId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const souParticipante = await db.query.chatParticipantes.findFirst({
          where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
        })
        if (!souParticipante) throw new Error('Você não participa dessa conversa.')
        await garantirParticipante(input.conversaId, input.userId)
        emitirParaUsuario(input.userId, 'chat:conversaAtualizada', { conversaId: input.conversaId })
        return { success: true }
      }),

    // Dados do registro de origem, pra mostrar direto na janela do chat
    // (sem precisar sair pra ficha do cliente) — hoje só 'cliente' traz
    // informação extra (telefone, código, vendedor); os outros tipos só
    // confirmam tipoOrigem/idOrigem. Pedido do João, 2026-10-02: conversa
    // sobre cliente da carteira (ou aberta pelo Kanban) já vem com os
    // dados dele.
    detalhe: chatProcedure.input(z.object({ conversaId: z.number() })).query(async ({ ctx, input }) => {
      const souParticipante = await db.query.chatParticipantes.findFirst({
        where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
      })
      if (!souParticipante) throw new Error('Você não participa dessa conversa.')
      const conversa = await db.query.chatConversas.findFirst({ where: eq(chatConversas.id, input.conversaId) })
      if (!conversa) throw new Error('Conversa não encontrada')

      const assunto = (await assuntosDasConversas([conversa])).get(conversa.id) ?? null
      if (conversa.tipoOrigem !== 'cliente' || !conversa.idOrigem) {
        return { tipoOrigem: conversa.tipoOrigem, idOrigem: conversa.idOrigem, cliente: null, assunto }
      }
      const c = await db.query.clientes.findFirst({
        where: eq(clientes.id, conversa.idOrigem),
        columns: { id: true, razaoSocial: true, codigo: true, telefoneWhatsapp: true, email: true, vendedorAtualId: true },
      })
      if (!c) return { tipoOrigem: conversa.tipoOrigem, idOrigem: conversa.idOrigem, cliente: null, assunto }
      const vendedor = c.vendedorAtualId ? await db.query.users.findFirst({ where: eq(users.id, c.vendedorAtualId), columns: { name: true } }) : null
      return {
        tipoOrigem: conversa.tipoOrigem,
        idOrigem: conversa.idOrigem,
        assunto,
        cliente: {
          id: c.id,
          razaoSocial: c.razaoSocial,
          codigo: c.codigo,
          telefoneWhatsapp: c.telefoneWhatsapp,
          email: c.email,
          vendedorNome: vendedor?.name ?? null,
        },
      }
    }),

    // Situação atual do pedido na expedição, pro quadro no topo da conversa.
    processoExpedicao: chatProcedure.input(z.object({ conversaId: z.number() })).query(async ({ ctx, input }) => {
      const souParticipante = await db.query.chatParticipantes.findFirst({
        where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
      })
      if (!souParticipante) throw new Error('Você não participa dessa conversa.')
      const conversa = await db.query.chatConversas.findFirst({ where: eq(chatConversas.id, input.conversaId) })
      if (conversa?.tipoOrigem !== 'expedicao' || !conversa.idOrigem) return null
      const verErros = !!ctx.user.superAdmin || (await temFeature(ctx.user.id, 'controle_estoque'))
      return processoDoPedido(conversa.idOrigem, verErros)
    }),

    // Quem participa de uma conversa — alimenta o cabeçalho da janela de
    // chat (avatares) e o botão "+" de adicionar mais gente a qualquer
    // momento (não só na criação).
    participantes: chatProcedure.input(z.object({ conversaId: z.number() })).query(async ({ ctx, input }) => {
      const souParticipante = await db.query.chatParticipantes.findFirst({
        where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
      })
      if (!souParticipante) throw new Error('Você não participa dessa conversa.')
      const todos = await db.query.chatParticipantes.findMany({ where: eq(chatParticipantes.conversaId, input.conversaId) })
      const pessoas = await db.query.users.findMany({
        where: inArray(
          users.id,
          todos.map((p) => p.userId)
        ),
        columns: { id: true, name: true, fotoUrl: true, chatOnline: true },
      })
      const leituraPorUser = new Map(todos.map((p) => [p.userId, p.ultimaLeituraEm]))
      // `ultimaLeituraEm` de cada um — alimenta o "✓✓ Lido" nas MINHAS
      // mensagens (comparado com a data de cada uma, ver ChatJanela.tsx).
      return pessoas.map((p) => ({ ...p, ultimaLeituraEm: leituraPorUser.get(p.id) ?? null }))
    }),

    // Lista as conversas do usuário logado, mais recente primeiro, com
    // prévia da última mensagem + contagem de não lidas.
    listar: chatProcedure.query(async ({ ctx }) => {
      const minhas = await db.query.chatParticipantes.findMany({ where: eq(chatParticipantes.userId, ctx.user.id) })
      if (!minhas.length) return []

      const conversas = await db.query.chatConversas.findMany({
        where: and(
          inArray(
            chatConversas.id,
            minhas.map((m) => m.conversaId)
          ),
          isNull(chatConversas.deletedAt)
        ),
        orderBy: (c, { desc }) => [desc(c.ultimaMensagemEm), desc(c.createdAt)],
      })
      const leituraPorConversa = new Map(minhas.map((m) => [m.conversaId, m.ultimaLeituraEm]))

      const conversaIds = conversas.map((c) => c.id)
      const todosParticipantes = conversaIds.length
        ? await db.query.chatParticipantes.findMany({ where: inArray(chatParticipantes.conversaId, conversaIds) })
        : []
      const outrosIds = [...new Set(todosParticipantes.map((p) => p.userId).filter((id) => id !== ctx.user.id))]
      const outrosUsers = outrosIds.length
        ? await db.query.users.findMany({ where: inArray(users.id, outrosIds), columns: { id: true, name: true, chatOnline: true, fotoUrl: true } })
        : []
      const userPorId = new Map(outrosUsers.map((u) => [u.id, u]))
      const participantesPorConversa = new Map<number, number[]>()
      for (const p of todosParticipantes) {
        const lista = participantesPorConversa.get(p.conversaId) ?? []
        lista.push(p.userId)
        participantesPorConversa.set(p.conversaId, lista)
      }

      const ultimasMensagens = conversaIds.length
        ? await db.query.chatMensagens.findMany({
            where: and(inArray(chatMensagens.conversaId, conversaIds), isNull(chatMensagens.deletedAt)),
            orderBy: (m, { desc }) => [desc(m.createdAt)],
          })
        : []
      const ultimaPorConversa = new Map<number, (typeof ultimasMensagens)[number]>()
      for (const m of ultimasMensagens) {
        if (!ultimaPorConversa.has(m.conversaId)) ultimaPorConversa.set(m.conversaId, m)
      }
      const msgsPorConversa = new Map<number, (typeof ultimasMensagens)[number][]>()
      for (const m of ultimasMensagens) {
        const l = msgsPorConversa.get(m.conversaId) ?? []
        if (l.length < 30) l.push(m)
        msgsPorConversa.set(m.conversaId, l)
      }
      const assuntos = await assuntosDasConversas(conversas)
      const agoraIso = new Date().toISOString()
      const naoLidasPorConversa = new Map<number, number>()
      for (const m of ultimasMensagens) {
        if (m.autorId === ctx.user.id) continue
        const ultimaLeitura = leituraPorConversa.get(m.conversaId)
        if (!ultimaLeitura || m.createdAt > ultimaLeitura) {
          naoLidasPorConversa.set(m.conversaId, (naoLidasPorConversa.get(m.conversaId) ?? 0) + 1)
        }
      }

      return conversas.map((c) => {
        const outrosDaConversa = (participantesPorConversa.get(c.id) ?? [])
          .filter((id) => id !== ctx.user.id)
          .map((id) => userPorId.get(id))
          .filter((u): u is NonNullable<typeof u> => !!u)
        const ultima = ultimaPorConversa.get(c.id)
        const pend = pendenciaDe(msgsPorConversa.get(c.id) ?? [])
        const autorPend = pend && pend.autorId !== ctx.user.id ? userPorId.get(pend.autorId) : undefined
        return {
          // "Falta responder" (João, 2026-11-17): eu devo resposta / espero resposta.
          faltaResponder: !!pend && pend.autorId !== ctx.user.id,
          aguardandoResposta: !!pend && pend.autorId === ctx.user.id,
          semRespostaDesde: pend?.desde ?? null,
          semRespostaAtrasada: !!pend && atrasada(pend.desde, agoraIso),
          semRespostaAutor: autorPend ? { id: autorPend.id, name: autorPend.name, fotoUrl: autorPend.fotoUrl } : null,
          id: c.id,
          tipoOrigem: c.tipoOrigem,
          idOrigem: c.idOrigem,
          titulo:
            c.tipoOrigem === 'direta' && outrosDaConversa.length
              ? outrosDaConversa.map((u) => u.name).join(', ')
              : c.tituloSnapshot ?? 'Conversa',
          outrosParticipantes: outrosDaConversa,
          assunto: assuntos.get(c.id) ?? null,
          ultimaMensagem: ultima
            ? { texto: ultima.texto, tipo: ultima.tipo, autorId: ultima.autorId, createdAt: ultima.createdAt }
            : null,
          naoLidas: naoLidasPorConversa.get(c.id) ?? 0,
          ultimaMensagemEm: c.ultimaMensagemEm,
        }
      })
    }),
  }),

  mensagens: router({
    // `antesDe` pagina pra trás no histórico (mensagem mais antiga já
    // carregada) — a tela pede mais 50 ao rolar pro topo da conversa, até
    // acabar. Sem isso, "histórico completo" só valeria pras últimas 50
    // mensagens. Pedido do João, 2026-10-02.
    listar: chatProcedure
      .input(z.object({ conversaId: z.number(), antesDe: z.string().optional() }))
      .query(async ({ ctx, input }) => {
        const souParticipante = await db.query.chatParticipantes.findFirst({
          where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
        })
        if (!souParticipante) throw new Error('Você não participa dessa conversa.')

        const filtros = [eq(chatMensagens.conversaId, input.conversaId), isNull(chatMensagens.deletedAt)]
        if (input.antesDe) filtros.push(lt(chatMensagens.createdAt, input.antesDe))
        const msgs = await db.query.chatMensagens.findMany({
          where: and(...filtros),
          orderBy: (m, { desc }) => [desc(m.createdAt)],
          limit: 50,
          with: { autor: { columns: { id: true, name: true, fotoUrl: true } } },
        })
        const cit = await citacoesDe(msgs.map((m) => m.respondeAId!))
        return {
          mensagens: msgs.reverse().map((m) => ({ ...m, respondeA: m.respondeAId ? cit.get(m.respondeAId) ?? null : null })),
          temMais: msgs.length === 50,
        }
      }),

    enviar: chatProcedure
      .input(
        z.object({
          conversaId: z.number(),
          tipo: z.enum(['texto', 'arquivo', 'imagem', 'video', 'audio']).default('texto'),
          texto: z.string().trim().optional(),
          urlArquivo: z.string().optional(),
          nomeArquivo: z.string().optional(),
          tipoArquivoMime: z.string().optional(),
          duracaoAudioSegundos: z.number().optional(),
          respondeAId: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const souParticipante = await db.query.chatParticipantes.findFirst({
          where: and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)),
        })
        if (!souParticipante) throw new Error('Você não participa dessa conversa.')
        const conversa = await db.query.chatConversas.findFirst({ where: eq(chatConversas.id, input.conversaId), columns: { deletedAt: true } })
        if (conversa?.deletedAt) throw new Error('Esse grupo foi excluído.')
        if (input.tipo === 'texto' && !input.texto?.trim()) throw new Error('Mensagem vazia.')
        let respondeA: { id: number; autorNome: string; tipo: string; texto: string | null; nomeArquivo: string | null } | null = null
        if (input.respondeAId) {
          const orig = await db.query.chatMensagens.findFirst({ where: eq(chatMensagens.id, input.respondeAId), columns: { conversaId: true } })
          if (orig?.conversaId === input.conversaId) respondeA = (await citacoesDe([input.respondeAId])).get(input.respondeAId) ?? null
        }

        const agora = agoraSqlite()
        const result = await db.insert(chatMensagens).values({
          conversaId: input.conversaId,
          autorId: ctx.user.id,
          tipo: input.tipo,
          texto: input.texto?.trim(),
          urlArquivo: input.urlArquivo,
          nomeArquivo: input.nomeArquivo,
          tipoArquivoMime: input.tipoArquivoMime,
          duracaoAudioSegundos: input.duracaoAudioSegundos,
          respondeAId: respondeA?.id ?? null,
          createdAt: agora,
        })
        await db.update(chatConversas).set({ ultimaMensagemEm: agora }).where(eq(chatConversas.id, input.conversaId))
        await limparAvisosSemResposta(input.conversaId)
        // Marca como lida pra quem acabou de mandar — senão a própria
        // mensagem aparece como "não lida" pro autor.
        await db
          .update(chatParticipantes)
          .set({ ultimaLeituraEm: agora })
          .where(and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)))

        const participantes = await db.query.chatParticipantes.findMany({ where: eq(chatParticipantes.conversaId, input.conversaId) })
        // Busca a foto fresca do banco — o JWT não carrega fotoUrl (pode ter
        // mudado depois do login), e a bolha da própria mensagem enviada
        // agora precisa mostrar a foto certa sem esperar um F5.
        const autorAtual = await db.query.users.findFirst({ where: eq(users.id, ctx.user.id), columns: { fotoUrl: true } })
        const mensagem = {
          id: Number(result.lastInsertRowid),
          conversaId: input.conversaId,
          autorId: ctx.user.id,
          autor: { id: ctx.user.id, name: ctx.user.name, fotoUrl: autorAtual?.fotoUrl ?? null },
          tipo: input.tipo,
          texto: input.texto?.trim() ?? null,
          urlArquivo: input.urlArquivo ?? null,
          nomeArquivo: input.nomeArquivo ?? null,
          tipoArquivoMime: input.tipoArquivoMime ?? null,
          duracaoAudioSegundos: input.duracaoAudioSegundos ?? null,
          respondeAId: respondeA?.id ?? null,
          respondeA,
          createdAt: agora,
        }
        emitirNovaMensagem(
          input.conversaId,
          participantes.map((p) => p.userId),
          mensagem
        )

        // Pop-up (toast) pra quem NÃO está com essa conversa aberta na hora
        // — ChatContext decide se mostra (compara com qual conversa está
        // aberta agora) ou ignora. Pedido do João, 2026-10-02.
        const preview =
          input.tipo === 'texto'
            ? (input.texto?.trim() ?? '').slice(0, 80)
            : input.tipo === 'imagem'
              ? '📷 Foto'
              : input.tipo === 'video'
                ? '🎥 Vídeo'
                : input.tipo === 'audio'
                  ? '🎤 Áudio'
                  : `📎 ${input.nomeArquivo ?? 'Arquivo'}`
        for (const p of participantes) {
          if (p.userId === ctx.user.id) continue
          emitirParaUsuario(p.userId, 'chat:mensagemRecebida', {
            conversaId: input.conversaId,
            autorNome: ctx.user.name,
            autorFotoUrl: autorAtual?.fotoUrl ?? null,
            preview,
          })
        }

        return mensagem
      }),

    marcarLida: chatProcedure.input(z.object({ conversaId: z.number() })).mutation(async ({ ctx, input }) => {
      const agora = agoraSqlite()
      await db
        .update(chatParticipantes)
        .set({ ultimaLeituraEm: agora })
        .where(and(eq(chatParticipantes.conversaId, input.conversaId), eq(chatParticipantes.userId, ctx.user.id)))
      // Avisa quem está com essa conversa aberta AGORA (ex: quem mandou a
      // mensagem) pra atualizar o "✓✓ Lido" na hora, sem precisar sair e
      // voltar da tela.
      emitirParaConversa(input.conversaId, 'chat:lida', { conversaId: input.conversaId, userId: ctx.user.id, ultimaLeituraEm: agora })
      return { success: true }
    }),
  }),
})
