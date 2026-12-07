import { z } from 'zod'
import { TRPCError } from '@trpc/server'
import { and, asc, between, count, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm'
import { router, protectedProcedure, adminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { compromissos, compromissoParticipantes, empresas, funilMensal, registroContato, salasReuniao, users } from '../db/schema.js'
import { agoraSqlite, ehDiaNaoUtil } from '../lib/dataBr.js'

const TIPO_VALUES = ['ligacao', 'visita', 'reuniao', 'outro'] as const
const RECORRENCIA_VALUES = ['nenhuma', 'diaria', 'dias_uteis', 'semanal', 'quinzenal', 'mensal', 'mensal_semana'] as const

// Limite de segurança pra geração de série recorrente — sem isso um "repetir
// todo dia até 2030" digitado sem querer geraria dezenas de milhares de
// linhas de uma vez.
// 400 cobre "todo dia útil o ano inteiro" (planejamento anual de 2027).
const MAX_OCORRENCIAS_SERIE = 400

function proximaOcorrencia(dataHoraBase: string, recorrencia: (typeof RECORRENCIA_VALUES)[number], n: number): string {
  const d = new Date(`${dataHoraBase.replace(' ', 'T')}Z`)
  if (recorrencia === 'diaria') d.setUTCDate(d.getUTCDate() + n)
  else if (recorrencia === 'semanal') d.setUTCDate(d.getUTCDate() + n * 7)
  else if (recorrencia === 'quinzenal') d.setUTCDate(d.getUTCDate() + n * 14)
  else if (recorrencia === 'mensal') d.setUTCMonth(d.getUTCMonth() + n)
  else if (recorrencia === 'dias_uteis') {
    // pula sábado, domingo e feriado (mesma regra do resto do sistema)
    let falta = n
    while (falta > 0) {
      d.setUTCDate(d.getUTCDate() + 1)
      if (!ehDiaNaoUtil(d)) falta--
    }
  } else if (recorrencia === 'mensal_semana') {
    // "toda 1ª segunda do mês": mesma posição do dia da semana no mês
    // (5ª vez vira a última do mês, quando o mês não tem 5).
    const diaSemana = d.getUTCDay()
    const posicao = Math.ceil(d.getUTCDate() / 7)
    const alvo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()))
    const mes = alvo.getUTCMonth()
    alvo.setUTCDate(1 + ((diaSemana - alvo.getUTCDay() + 7) % 7) + (posicao - 1) * 7)
    if (alvo.getUTCMonth() !== mes) alvo.setUTCDate(alvo.getUTCDate() - 7)
    return alvo.toISOString().slice(0, 19).replace('T', ' ')
  }
  return d.toISOString().slice(0, 19).replace('T', ' ')
}

function filtroVendedorFunil(ctxRole: 'admin' | 'vendor' | 'gestor', ctxUserId: number, vendedorId: number | undefined) {
  if (ctxRole === 'admin') return vendedorId ? eq(funilMensal.vendedorId, vendedorId) : undefined
  return eq(funilMensal.vendedorId, ctxUserId)
}

// Agenda de uma pessoa = o que ela marcou + o que ela foi convidada (0204).
function donoOuConvidado(userId: number) {
  return or(
    eq(compromissos.vendedorId, userId),
    inArray(
      compromissos.id,
      db.select({ id: compromissoParticipantes.compromissoId }).from(compromissoParticipantes).where(eq(compromissoParticipantes.userId, userId))
    )
  )
}

function filtroVendedor(ctxRole: 'admin' | 'vendor' | 'gestor', ctxUserId: number, vendedorId: number | undefined) {
  if (ctxRole === 'admin') return vendedorId ? donoOuConvidado(vendedorId) : undefined
  return donoOuConvidado(ctxUserId)
}

// "YYYY-MM-DD HH:MM:SS" (UTC) + minutos
function somarMinutos(dataHora: string, min: number): string {
  const d = new Date(`${dataHora.replace(' ', 'T')}Z`)
  d.setUTCMinutes(d.getUTCMinutes() + min)
  return d.toISOString().slice(0, 19).replace('T', ' ')
}

const fimExpr = sql`datetime(${compromissos.dataHora}, '+' || ${compromissos.duracaoMin} || ' minutes')`

// Quem já está usando a sala nesse intervalo (ignorando a própria série/linha
// que está sendo editada).
async function choqueSala(salaId: number, inicio: string, duracaoMin: number, ignorarIds: number[] = []) {
  const fim = somarMinutos(inicio, duracaoMin)
  const filtros = [
    eq(compromissos.salaId, salaId),
    isNull(compromissos.deletedAt),
    lt(compromissos.dataHora, fim),
    sql`${fimExpr} > ${inicio}`,
  ]
  if (ignorarIds.length) filtros.push(sql`${compromissos.id} NOT IN (${sql.join(ignorarIds.map((i) => sql`${i}`), sql`, `)})`)
  const [c] = await db
    .select({ id: compromissos.id, titulo: compromissos.titulo, dataHora: compromissos.dataHora, duracaoMin: compromissos.duracaoMin, dono: users.name })
    .from(compromissos)
    .innerJoin(users, eq(users.id, compromissos.vendedorId))
    .where(and(...filtros))
    .limit(1)
  return c ?? null
}

function horaBr(dataHora: string) {
  return new Date(`${dataHora.replace(' ', 'T')}Z`).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

async function garantirSalaLivre(salaId: number | null | undefined, ocorrencias: string[], duracaoMin: number, ignorarIds: number[] = []) {
  if (!salaId) return
  for (const inicio of ocorrencias) {
    const c = await choqueSala(salaId, inicio, duracaoMin, ignorarIds)
    if (c) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `A sala já está reservada em ${horaBr(c.dataHora)} (${c.titulo} — ${c.dono}). Escolha outro horário ou outra sala.`,
      })
    }
  }
}

async function podeMexer(ctx: { user: { id: number; role: string } }, id: number) {
  const compromisso = await db.query.compromissos.findFirst({ where: eq(compromissos.id, id) })
  if (!compromisso) throw new Error('Compromisso não encontrado')
  if (ctx.user.role !== 'admin' && compromisso.vendedorId !== ctx.user.id) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Só quem marcou o compromisso pode alterar. Você pode responder ao convite.' })
  }
  return compromisso
}

export const compromissosRouter = router({
  // Lista compromissos num intervalo de datas (usado pelo calendário —
  // mês, semana ou dia, o front que decide o intervalo) — vendedor só vê
  // os próprios, admin pode ver de um vendedor específico ou de todos (sem
  // vendedorId).
  listar: protectedProcedure
    .input(z.object({ dataInicio: z.string(), dataFim: z.string(), vendedorId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const filtros = [
        between(compromissos.dataHora, `${input.dataInicio} 00:00:00`, `${input.dataFim} 23:59:59`),
        isNull(compromissos.deletedAt),
      ]
      const filtroVend = filtroVendedor(ctx.user.role, ctx.user.id, input.vendedorId)
      if (filtroVend) filtros.push(filtroVend)

      return db.query.compromissos.findMany({
        where: and(...filtros),
        orderBy: (c, { asc }) => [asc(c.dataHora)],
        with: {
          cliente: { columns: { id: true, razaoSocial: true } },
          vendedor: { columns: { id: true, name: true } },
          sala: { columns: { id: true, nome: true } },
          participantes: { columns: { userId: true, resposta: true }, with: { user: { columns: { id: true, name: true } } } },
        },
      })
    }),

  // Resumo por dia de vendas fechadas + contatos registrados no intervalo —
  // alimenta os indicadores de "histórico" do calendário (o que já
  // aconteceu), junto com os compromissos futuros de `listar`.
  historico: protectedProcedure
    .input(z.object({ dataInicio: z.string(), dataFim: z.string(), vendedorId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const inicio = `${input.dataInicio} 00:00:00`
      const fim = `${input.dataFim} 23:59:59`

      const filtrosVendas = [
        // 'faturamento' entra aqui também — card de Compretec Loja Física
        // que já vendeu (fechado) e avançou pra Faturamento continua
        // contando como venda no histórico do dia que fechou.
        inArray(funilMensal.etapa, ['fechado', 'faturamento']),
        between(funilMensal.dataEntradaEtapa, inicio, fim),
        isNull(funilMensal.deletedAt),
      ]
      const filtroVendVendas = filtroVendedorFunil(ctx.user.role, ctx.user.id, input.vendedorId)
      if (filtroVendVendas) filtrosVendas.push(filtroVendVendas)

      const vendasPorDia = await db
        .select({ dia: sql<string>`substr(${funilMensal.dataEntradaEtapa}, 1, 10)`, quantidade: count() })
        .from(funilMensal)
        .where(and(...filtrosVendas))
        .groupBy(sql`substr(${funilMensal.dataEntradaEtapa}, 1, 10)`)

      const filtrosContatos = [between(registroContato.dataHora, inicio, fim), isNull(registroContato.deletedAt)]
      if (ctx.user.role === 'admin') {
        if (input.vendedorId) filtrosContatos.push(eq(registroContato.vendedorId, input.vendedorId))
      } else {
        filtrosContatos.push(eq(registroContato.vendedorId, ctx.user.id))
      }

      const contatosPorDia = await db
        .select({ dia: sql<string>`substr(${registroContato.dataHora}, 1, 10)`, quantidade: count() })
        .from(registroContato)
        .where(and(...filtrosContatos))
        .groupBy(sql`substr(${registroContato.dataHora}, 1, 10)`)

      return { vendasPorDia, contatosPorDia }
    }),

  // Compromissos que vencem nos próximos minutos e ainda não notificaram —
  // o front consulta isso periodicamente pra disparar a notificação do
  // navegador (Notification API), já que o horário exato só existe no
  // navegador do próprio vendedor (sem processo de servidor 24h rodando).
  pendentesNotificacao: protectedProcedure.query(async ({ ctx }) => {
    // Janela de -15min a +5min: sem esse recuo pro passado, um compromisso
    // só notifica se o navegador do vendedor estiver aberto no segundo exato
    // em que ele entra na janela futura — qualquer recarregamento de página,
    // aba fechada momentaneamente ou latência de rede faz o aviso se perder
    // pra sempre (já que "notificado" nunca vira true e o item sai da janela
    // assim que o horário passa).
    const ha15Min = new Date(Date.now() - 15 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)
    const daquiA5Min = new Date(Date.now() + 5 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)

    const meus = await db.query.compromissos.findMany({
      where: and(
        eq(compromissos.vendedorId, ctx.user.id),
        eq(compromissos.concluido, false),
        eq(compromissos.notificado, false),
        between(compromissos.dataHora, ha15Min, daquiA5Min),
        isNull(compromissos.deletedAt)
      ),
      with: { cliente: { columns: { id: true, razaoSocial: true } } },
    })
    // Convidado também é avisado (cada um tem seu "notificado"), menos quem
    // já disse que não vai.
    const convites = await db
      .select({ id: compromissos.id, tipo: compromissos.tipo, titulo: compromissos.titulo, descricao: compromissos.descricao })
      .from(compromissoParticipantes)
      .innerJoin(compromissos, eq(compromissos.id, compromissoParticipantes.compromissoId))
      .where(
        and(
          eq(compromissoParticipantes.userId, ctx.user.id),
          eq(compromissoParticipantes.notificado, false),
          ne(compromissoParticipantes.resposta, 'nao'),
          eq(compromissos.concluido, false),
          between(compromissos.dataHora, ha15Min, daquiA5Min),
          isNull(compromissos.deletedAt)
        )
      )
    return [...meus, ...convites.map((c) => ({ ...c, cliente: null }))]
  }),

  marcarNotificado: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await db
      .update(compromissos)
      .set({ notificado: true })
      .where(and(eq(compromissos.id, input.id), eq(compromissos.vendedorId, ctx.user.id)))
    await db
      .update(compromissoParticipantes)
      .set({ notificado: true })
      .where(and(eq(compromissoParticipantes.compromissoId, input.id), eq(compromissoParticipantes.userId, ctx.user.id)))
    return { success: true }
  }),

  criar: protectedProcedure
    .input(
      z.object({
        clienteId: z.number().optional(),
        tipo: z.enum(TIPO_VALUES),
        titulo: z.string().min(1, 'O título é obrigatório.'),
        descricao: z.string().optional(),
        dataHora: z.string(),
        vendedorId: z.number().optional(),
        recorrencia: z.enum(RECORRENCIA_VALUES).optional().default('nenhuma'),
        recorrenciaAte: z.string().optional(),
        duracaoMin: z.number().int().min(5).max(24 * 60).optional().default(60),
        salaId: z.number().nullable().optional(),
        participantesIds: z.array(z.number()).optional().default([]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const vendedorId = ctx.user.role === 'admin' && input.vendedorId ? input.vendedorId : ctx.user.id
      const base = {
        vendedorId,
        clienteId: input.clienteId,
        tipo: input.tipo,
        titulo: input.titulo,
        descricao: input.descricao,
        duracaoMin: input.duracaoMin,
        salaId: input.salaId ?? null,
      }

      const datas = [input.dataHora]
      if (input.recorrencia !== 'nenhuma' && input.recorrenciaAte) {
        const ateString = `${input.recorrenciaAte} 23:59:59`
        for (let n = 1; n <= MAX_OCORRENCIAS_SERIE; n++) {
          const proxima = proximaOcorrencia(input.dataHora, input.recorrencia, n)
          if (proxima > ateString) break
          datas.push(proxima)
        }
      }
      // "Todo dia útil" começando num feriado/fim de semana: o primeiro também pula.
      if (input.recorrencia === 'dias_uteis' && datas.length > 1 && ehDiaNaoUtil(new Date(`${datas[0].replace(' ', 'T')}Z`))) datas.shift()
      await garantirSalaLivre(base.salaId, datas, input.duracaoMin)

      const primeiro = await db.insert(compromissos).values({ ...base, dataHora: datas[0] }).returning({ id: compromissos.id })
      const primeiroId = primeiro[0].id
      const ids = [primeiroId]

      if (datas.length > 1) {
        await db.update(compromissos).set({ recorrenciaGrupoId: primeiroId, recorrencia: input.recorrencia }).where(eq(compromissos.id, primeiroId))
        const linhas = datas.slice(1).map((dataHora) => ({ ...base, dataHora, recorrencia: input.recorrencia, recorrenciaGrupoId: primeiroId }))
        for (let i = 0; i < linhas.length; i += 100) {
          const r = await db.insert(compromissos).values(linhas.slice(i, i + 100)).returning({ id: compromissos.id })
          ids.push(...r.map((x) => x.id))
        }
      }

      const convidados = [...new Set(input.participantesIds)].filter((u) => u !== vendedorId)
      if (convidados.length) {
        const linhas = ids.flatMap((compromissoId) => convidados.map((userId) => ({ compromissoId, userId })))
        for (let i = 0; i < linhas.length; i += 200) await db.insert(compromissoParticipantes).values(linhas.slice(i, i + 200))
      }

      return { id: primeiroId, ocorrencias: ids.length }
    }),

  // Antes de salvar: a sala está livre? algum convidado já tem compromisso
  // nesse horário? (só aviso pros convidados; a sala bloqueia de verdade)
  verificarHorario: protectedProcedure
    .input(
      z.object({
        dataHora: z.string(),
        duracaoMin: z.number().int().min(5),
        salaId: z.number().nullable().optional(),
        participantesIds: z.array(z.number()).default([]),
        ignorarId: z.number().optional(),
      })
    )
    .query(async ({ input }) => {
      const ignorar = input.ignorarId ? [input.ignorarId] : []
      const sala = input.salaId ? await choqueSala(input.salaId, input.dataHora, input.duracaoMin, ignorar) : null
      const fim = somarMinutos(input.dataHora, input.duracaoMin)
      const ocupados: { userId: number; nome: string; titulo: string }[] = []
      for (const userId of input.participantesIds) {
        const filtros = [donoOuConvidado(userId)!, isNull(compromissos.deletedAt), lt(compromissos.dataHora, fim), sql`${fimExpr} > ${input.dataHora}`]
        if (input.ignorarId) filtros.push(ne(compromissos.id, input.ignorarId))
        const [c] = await db.select({ titulo: compromissos.titulo }).from(compromissos).where(and(...filtros)).limit(1)
        if (c) {
          const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { name: true } })
          ocupados.push({ userId, nome: u?.name ?? '', titulo: c.titulo })
        }
      }
      return { sala: sala ? { ...sala, quando: horaBr(sala.dataHora) } : null, ocupados }
    }),

  // Pessoas que podem ser convidadas — grupo inteiro (igual o chat).
  pessoas: protectedProcedure.query(async () => {
    return db
      .select({ id: users.id, name: users.name, empresaNome: empresas.nome })
      .from(users)
      .innerJoin(empresas, eq(empresas.id, users.empresaId))
      .where(eq(users.isActive, true))
      .orderBy(asc(users.name))
  }),

  // Convidado responde (Vou / Não vou / Talvez) — esta ocorrência ou a série toda daqui pra frente.
  responder: protectedProcedure
    .input(z.object({ id: z.number(), resposta: z.enum(['sim', 'nao', 'talvez']), escopo: z.enum(['somente_este', 'futuros']).default('somente_este') }))
    .mutation(async ({ ctx, input }) => {
      const c = await db.query.compromissos.findFirst({ where: eq(compromissos.id, input.id) })
      if (!c) throw new Error('Compromisso não encontrado')
      let ids = [c.id]
      if (input.escopo === 'futuros' && c.recorrenciaGrupoId) {
        const serie = await db
          .select({ id: compromissos.id })
          .from(compromissos)
          .where(and(eq(compromissos.recorrenciaGrupoId, c.recorrenciaGrupoId), gte(compromissos.dataHora, c.dataHora), isNull(compromissos.deletedAt)))
        ids = serie.map((x) => x.id)
      }
      const r = await db
        .update(compromissoParticipantes)
        .set({ resposta: input.resposta, respondidoEm: sql`(datetime('now'))` })
        .where(and(inArray(compromissoParticipantes.compromissoId, ids), eq(compromissoParticipantes.userId, ctx.user.id)))
        .returning({ id: compromissoParticipantes.id })
      if (!r.length) throw new Error('Você não está convidado para este compromisso.')
      return { success: true }
    }),

  // Convites que ainda esperam resposta (badge no topo da agenda).
  convitesPendentes: protectedProcedure.query(async ({ ctx }) => {
    const agora = new Date().toISOString().slice(0, 19).replace('T', ' ')
    return db
      .select({ id: compromissos.id, titulo: compromissos.titulo, dataHora: compromissos.dataHora, dono: users.name, recorrenciaGrupoId: compromissos.recorrenciaGrupoId })
      .from(compromissoParticipantes)
      .innerJoin(compromissos, eq(compromissos.id, compromissoParticipantes.compromissoId))
      .innerJoin(users, eq(users.id, compromissos.vendedorId))
      .where(
        and(
          eq(compromissoParticipantes.userId, ctx.user.id),
          eq(compromissoParticipantes.resposta, 'pendente'),
          gt(compromissos.dataHora, agora),
          isNull(compromissos.deletedAt)
        )
      )
      .orderBy(asc(compromissos.dataHora))
      .limit(50)
  }),

  salas: router({
    listar: protectedProcedure.input(z.object({ incluirInativas: z.boolean().optional() }).optional()).query(async ({ input }) => {
      return db.query.salasReuniao.findMany({
        where: input?.incluirInativas ? undefined : eq(salasReuniao.ativo, true),
        orderBy: (s, { asc }) => [asc(s.nome)],
      })
    }),
    salvar: adminProcedure
      .input(z.object({ id: z.number().optional(), nome: z.string().min(1), local: z.string().optional(), capacidade: z.number().int().optional(), ativo: z.boolean().optional() }))
      .mutation(async ({ input }) => {
        const { id, ...dados } = input
        if (id) await db.update(salasReuniao).set(dados).where(eq(salasReuniao.id, id))
        else await db.insert(salasReuniao).values(dados)
        return { success: true }
      }),
    // Ocupação das salas num intervalo (tela "Salas de reunião").
    ocupacao: protectedProcedure.input(z.object({ dataInicio: z.string(), dataFim: z.string() })).query(async ({ input }) => {
      return db
        .select({
          id: compromissos.id,
          salaId: compromissos.salaId,
          titulo: compromissos.titulo,
          dataHora: compromissos.dataHora,
          duracaoMin: compromissos.duracaoMin,
          dono: users.name,
        })
        .from(compromissos)
        .innerJoin(users, eq(users.id, compromissos.vendedorId))
        .where(
          and(
            sql`${compromissos.salaId} IS NOT NULL`,
            isNull(compromissos.deletedAt),
            between(compromissos.dataHora, `${input.dataInicio} 00:00:00`, `${input.dataFim} 23:59:59`)
          )
        )
        .orderBy(asc(compromissos.dataHora))
    }),
  }),

  atualizar: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        tipo: z.enum(TIPO_VALUES).optional(),
        titulo: z.string().min(1).optional(),
        descricao: z.string().optional(),
        dataHora: z.string().optional(),
        concluido: z.boolean().optional(),
        duracaoMin: z.number().int().min(5).max(24 * 60).optional(),
        salaId: z.number().nullable().optional(),
        participantesIds: z.array(z.number()).optional(),
        // "futuros" só se aplica a tipo/titulo/descricao — mudar dataHora
        // ou concluido sempre afeta só esta ocorrência (não faz sentido
        // empurrar a mesma nova data pra toda a série de uma vez).
        escopo: z.enum(['somente_este', 'futuros']).optional().default('somente_este'),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { id, escopo, participantesIds, ...dados } = input
      const compromisso = await podeMexer(ctx, id)

      // Linhas afetadas (pra checar sala e trocar convidados)
      let alvo = [{ id: compromisso.id, dataHora: dados.dataHora ?? compromisso.dataHora }]
      if (escopo === 'futuros' && compromisso.recorrenciaGrupoId && dados.dataHora === undefined && dados.concluido === undefined) {
        alvo = await db
          .select({ id: compromissos.id, dataHora: compromissos.dataHora })
          .from(compromissos)
          .where(and(eq(compromissos.recorrenciaGrupoId, compromisso.recorrenciaGrupoId), gte(compromissos.dataHora, compromisso.dataHora), isNull(compromissos.deletedAt)))
      }
      const salaFinal = dados.salaId !== undefined ? dados.salaId : compromisso.salaId
      if (salaFinal && (dados.salaId !== undefined || dados.dataHora !== undefined || dados.duracaoMin !== undefined)) {
        await garantirSalaLivre(salaFinal, alvo.map((a) => a.dataHora), dados.duracaoMin ?? compromisso.duracaoMin, alvo.map((a) => a.id))
      }
      if (participantesIds) {
        const novos = [...new Set(participantesIds)].filter((u) => u !== compromisso.vendedorId)
        for (const a of alvo) {
          const atuais = await db.select({ userId: compromissoParticipantes.userId }).from(compromissoParticipantes).where(eq(compromissoParticipantes.compromissoId, a.id))
          const atuaisIds = atuais.map((x) => x.userId)
          const remover = atuaisIds.filter((u) => !novos.includes(u))
          const adicionar = novos.filter((u) => !atuaisIds.includes(u))
          if (remover.length) await db.delete(compromissoParticipantes).where(and(eq(compromissoParticipantes.compromissoId, a.id), inArray(compromissoParticipantes.userId, remover)))
          if (adicionar.length) await db.insert(compromissoParticipantes).values(adicionar.map((userId) => ({ compromissoId: a.id, userId })))
        }
      }

      const atualizacoes: Record<string, unknown> = { updatedAt: agoraSqlite() }
      for (const [chave, valor] of Object.entries(dados)) {
        if (valor !== undefined) atualizacoes[chave] = valor
      }
      // Reagendar (mudar dataHora) reabre a notificação, senão um compromisso
      // adiado nunca mais avisaria (já teria sido marcado como notificado).
      if (dados.dataHora !== undefined) {
        atualizacoes.notificado = false
        await db.update(compromissoParticipantes).set({ notificado: false }).where(eq(compromissoParticipantes.compromissoId, id))
      }

      if (escopo === 'futuros' && compromisso.recorrenciaGrupoId && dados.dataHora === undefined && dados.concluido === undefined) {
        const { dataHora: _dh, concluido: _c, ...aplicaveis } = atualizacoes
        await db
          .update(compromissos)
          .set(aplicaveis)
          .where(
            and(
              eq(compromissos.recorrenciaGrupoId, compromisso.recorrenciaGrupoId),
              gte(compromissos.dataHora, compromisso.dataHora),
              isNull(compromissos.deletedAt)
            )
          )
      } else {
        await db.update(compromissos).set(atualizacoes).where(eq(compromissos.id, id))
      }
      return { success: true }
    }),

  excluir: protectedProcedure
    .input(z.object({ id: z.number(), escopo: z.enum(['somente_este', 'futuros', 'todos']).optional().default('somente_este') }))
    .mutation(async ({ ctx, input }) => {
      const compromisso = await podeMexer(ctx, input.id)

      const agora = agoraSqlite()

      if (input.escopo !== 'somente_este' && compromisso.recorrenciaGrupoId) {
        const filtros = [eq(compromissos.recorrenciaGrupoId, compromisso.recorrenciaGrupoId), isNull(compromissos.deletedAt)]
        if (input.escopo === 'futuros') filtros.push(gte(compromissos.dataHora, compromisso.dataHora))
        await db.update(compromissos).set({ deletedAt: agora }).where(and(...filtros))
      } else {
        await db.update(compromissos).set({ deletedAt: agora }).where(eq(compromissos.id, input.id))
      }
      return { success: true }
    }),
})
