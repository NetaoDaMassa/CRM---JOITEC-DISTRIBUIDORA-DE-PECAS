// Resumo do dia do WhatsApp (João, 2026-12-15). A Beemotik já manda um
// resumo por conversa (beemotik_conversas.resumo); aqui a IA junta as
// conversas do dia de cada vendedor num resumo só, com o que importa pra
// manhã seguinte: quem ficou esperando resposta, quem pediu orçamento, o que
// fechou/vai fechar e o que retornar hoje. Só fica no CRM (tela Resumo do
// WhatsApp); o vendedor vê o dele, o gestor vê de todos.
//
// Dono da conversa = quem recebeu a transferência, senão o dono do número
// (mesma regra da contagem em lib/beemotik.ts). Dia = data em Brasília do
// início da conversa. Roda todo dia 7h10 pro dia anterior (scheduler.ts) e
// sob demanda pelo botão "Gerar agora".
import { z } from 'zod/v4'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { agendaContatos, beemotikConversas, beemotikResumosDia, clientes, empresas, leads, users } from '../db/schema.js'
import { agoraSqlite } from './dataBr.js'

// Paga como principal pra não falhar (João, 2026-12-15: ~R$ 10–20/mês só o
// comercial); a grátis fica de reserva.
const MODELO = () => process.env.OPENROUTER_MODEL_RESUMO_WHATSAPP || 'anthropic/claude-haiku-5.5'
const MODELO_RESERVA = () => process.env.OPENROUTER_MODEL_RESUMO_WHATSAPP_RESERVA || 'nvidia/nemotron-3-ultra-550b-a55b:free'
const MAX_CONVERSAS = 250
const MAX_RESUMO = 700

const Item = z.object({ conversa: z.number().int(), oque: z.string() })
export const ResumoDiaSchema = z.object({
  visaoGeral: z.string(),
  esperandoResposta: z.array(Item),
  orcamentos: z.array(Item),
  fechamentos: z.array(Item),
  retornarHoje: z.array(Item),
  dica: z.string(),
})
export type ResumoDia = z.infer<typeof ResumoDiaSchema>

// Linha de conversa já com o nome do cadastro, que vai pra IA e pra tela.
export interface ConversaDoDia {
  n: number
  sessaoId: string
  hora: string
  contato: string
  cadastro: string | null
  tipo: 'cliente' | 'lead' | 'fornecedor' | 'transportadora' | 'interno' | 'sem_cadastro'
  empresa: string | null
  clienteMandouPrimeiro: boolean
  mensagens: number | null
  resumo: string | null
}

const dono = sql<number>`coalesce(${beemotikConversas.transferidoParaId}, ${beemotikConversas.userId})`
const diaBr = sql<string>`date(${beemotikConversas.iniciadaEm}, '-3 hours')`

export function ontemBrString(): string {
  const d = new Date(Date.now() - 3 * 3600e3 - 24 * 3600e3)
  return d.toISOString().slice(0, 10)
}

export async function conversasDoDia(userId: number, data: string): Promise<ConversaDoDia[]> {
  const rows = await db
    .select({
      sessaoId: beemotikConversas.sessaoId,
      iniciadaEm: beemotikConversas.iniciadaEm,
      contatoNome: beemotikConversas.contatoNome,
      contatoTelefone: beemotikConversas.contatoTelefone,
      primeiraDirecao: beemotikConversas.primeiraDirecao,
      mensagens: beemotikConversas.mensagens,
      resumo: beemotikConversas.resumo,
      motivo: beemotikConversas.motivo,
      cliente: clientes.razaoSocial,
      lead: leads.name,
      leadEmpresa: leads.company,
      agendaNome: agendaContatos.nome,
      agendaTipo: agendaContatos.tipo,
      empresa: empresas.nome,
    })
    .from(beemotikConversas)
    .leftJoin(clientes, eq(clientes.id, beemotikConversas.clienteId))
    .leftJoin(leads, eq(leads.id, beemotikConversas.leadId))
    .leftJoin(agendaContatos, eq(agendaContatos.id, beemotikConversas.agendaContatoId))
    .leftJoin(empresas, eq(empresas.id, beemotikConversas.empresaId))
    .where(and(eq(dono, userId), eq(diaBr, data)))
    .orderBy(beemotikConversas.iniciadaEm)
  return rows.slice(0, MAX_CONVERSAS).map((r, i) => {
    const tipo: ConversaDoDia['tipo'] = r.cliente
      ? 'cliente'
      : r.lead
        ? 'lead'
        : r.agendaTipo
          ? r.agendaTipo
          : (['fornecedor', 'transportadora', 'interno'] as const).find((t) => t === r.motivo) ?? 'sem_cadastro'
    const hora = r.iniciadaEm ? new Date(r.iniciadaEm.replace(' ', 'T') + 'Z').toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—'
    return {
      n: i + 1,
      sessaoId: r.sessaoId,
      hora,
      contato: r.contatoNome || r.contatoTelefone || 'sem nome',
      cadastro: r.cliente ?? (r.lead ? `${r.lead}${r.leadEmpresa ? ` (${r.leadEmpresa})` : ''}` : r.agendaNome ?? null),
      tipo,
      empresa: r.empresa ?? null,
      clienteMandouPrimeiro: r.primeiraDirecao === 'inbound',
      mensagens: r.mensagens,
      resumo: r.resumo ? r.resumo.slice(0, MAX_RESUMO) : null,
    }
  })
}

const ROTULO_TIPO: Record<ConversaDoDia['tipo'], string> = {
  cliente: 'cliente',
  lead: 'lead',
  fornecedor: 'FORNECEDOR (não é cliente)',
  transportadora: 'TRANSPORTADORA (não é cliente)',
  interno: 'CONTATO INTERNO do Grupo Odin (não é cliente)',
  sem_cadastro: 'sem cadastro no CRM',
}

function montarPrompt(vendedor: string, data: string, conversas: ConversaDoDia[]): string {
  const [a, m, d] = data.split('-')
  const linhas = conversas.map((c) => {
    const quem = c.cadastro ? `${c.contato} — ${ROTULO_TIPO[c.tipo]}: ${c.cadastro}` : `${c.contato} — ${ROTULO_TIPO[c.tipo]}`
    return `[${c.n}] ${c.hora} · ${quem} · ${c.clienteMandouPrimeiro ? 'o contato mandou primeiro' : 'o vendedor mandou primeiro'}${c.mensagens != null ? ` · ${c.mensagens} msgs` : ''}\n${c.resumo ?? '(conversa ainda sem resumo)'}`
  })
  return (
    `Você ajuda vendedores do Grupo Odin (distribuidora de compressores, tubos e conexões, peças e automação; vende para oficinas, revendas, indústrias e consumidor final). ` +
    `Abaixo estão os resumos de todas as conversas de WhatsApp de ${vendedor} no dia ${d}/${m}/${a}, numeradas. ` +
    'Monte o resumo do dia para o vendedor ler na manhã seguinte, em português do Brasil, direto e curto.\n\n' +
    'Responda:\n' +
    '- visaoGeral: 2 a 3 frases sobre o dia (quantas conversas com clientes, assuntos principais, como foi o atendimento).\n' +
    '- esperandoResposta: SÓ quando o CONTATO está esperando o VENDEDOR — mandou mensagem/pergunta/pedido e o vendedor não respondeu ou não entregou o que prometeu. ' +
    'Se quem está devendo resposta é o cliente (ex.: cotação enviada e o cliente não retornou), NÃO entra aqui (vai em retornarHoje como "cobrar retorno"). Mais importantes primeiro.\n' +
    '- orcamentos: pedidos de preço/cotação/orçamento (feitos ou pedidos), com o produto quando aparecer.\n' +
    '- fechamentos: vendas fechadas, pedidos confirmados, pagamentos/comprovantes, ou cliente que disse que vai fechar.\n' +
    '- retornarHoje: o que o vendedor precisa fazer hoje (retorno combinado, cobrar resposta de cotação enviada, reativar contato que parou de responder). NÃO repita conversa que já está em esperandoResposta.\n' +
    '- dica: 1 frase prática para melhorar o atendimento, baseada no que aconteceu (ou "" se não houver).\n' +
    'Em cada item: "conversa" é o número entre colchetes e "oque" é 1 frase curta dizendo o que é (cite o produto/valor/prazo quando houver; não repita o nome do contato). ' +
    'Ignore conversas com fornecedor, transportadora e contato interno nas listas (só na visão geral, se relevante). ' +
    'Não invente nada que não esteja nos resumos. Lista vazia se não houver nada.\n\n' +
    `<conversas>\n${linhas.join('\n\n')}\n</conversas>`
  )
}

async function chamarIa(modelo: string, prompt: string): Promise<ResumoDia> {
  const { $schema: _s, ...schema } = z.toJSONSchema(ResumoDiaSchema) as Record<string, unknown>
  const extra: Record<string, unknown> = { response_format: { type: 'json_schema', json_schema: { name: 'resumo_dia', strict: true, schema } } }
  if (modelo.endsWith(':free')) extra.reasoning = { enabled: false }
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json', 'X-Title': 'CRM - Resumo do WhatsApp' },
    body: JSON.stringify({ model: modelo, max_tokens: 16000, messages: [{ role: 'user', content: prompt }], ...extra }),
    signal: AbortSignal.timeout(240_000),
  })
  if (!res.ok) {
    const corpo = await res.text().catch(() => '')
    throw new Error(`${modelo} respondeu ${res.status}: ${corpo.slice(0, 200)}`)
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
  const texto = String(json.choices?.[0]?.message?.content ?? '')
  const parsed = ResumoDiaSchema.parse(JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)))
  return parsed
}

const emAndamento = new Set<string>()
const TRAVADO_MS = 15 * 60_000

// Gera (ou refaz) o resumo de uma pessoa num dia. Sem conversa no dia: não grava nada.
export async function gerarResumoDia(userId: number, data: string): Promise<'ok' | 'sem_conversas' | 'erro' | 'em_andamento'> {
  const chave = `${userId}:${data}`
  if (emAndamento.has(chave)) return 'em_andamento'
  emAndamento.add(chave)
  try {
    const conversas = await conversasDoDia(userId, data)
    if (!conversas.length) return 'sem_conversas'
    const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { name: true } })
    const base = { userId, data, conversas: conversas.length, situacao: 'gerando' as const, erro: null, geradoEm: agoraSqlite() }
    await db.insert(beemotikResumosDia).values(base).onConflictDoUpdate({ target: [beemotikResumosDia.userId, beemotikResumosDia.data], set: { situacao: 'gerando', erro: null } })
    if (!process.env.OPENROUTER_API_KEY) {
      await db.update(beemotikResumosDia).set({ situacao: 'erro', erro: 'A IA não está configurada no servidor.' }).where(and(eq(beemotikResumosDia.userId, userId), eq(beemotikResumosDia.data, data)))
      return 'erro'
    }
    const prompt = montarPrompt(u?.name ?? 'o vendedor', data, conversas)
    let ultimo = ''
    for (const modelo of [MODELO(), MODELO_RESERVA()]) {
      try {
        const r = await chamarIa(modelo, prompt)
        // Número de conversa que não existe (a IA errou): tira da lista.
        const ok = (l: ResumoDia['orcamentos']) => l.filter((x) => x.conversa >= 1 && x.conversa <= conversas.length)
        // A IA às vezes repete em "retornar hoje" quem já está em "esperando
        // resposta" — fica só no primeiro. Tira os "[12]" do texto corrido.
        const esperando = ok(r.esperandoResposta)
        const jaEsperando = new Set(esperando.map((x) => x.conversa))
        const semNumero = (t: string) => t.replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, '')
        const dados = {
          visaoGeral: semNumero(r.visaoGeral),
          dica: semNumero(r.dica),
          esperandoResposta: esperando,
          orcamentos: ok(r.orcamentos),
          fechamentos: ok(r.fechamentos),
          retornarHoje: ok(r.retornarHoje).filter((x) => !jaEsperando.has(x.conversa)),
        }
        await db
          .update(beemotikResumosDia)
          .set({ dados: JSON.stringify(dados), modelo, situacao: 'ok', erro: null, conversas: conversas.length, geradoEm: agoraSqlite() })
          .where(and(eq(beemotikResumosDia.userId, userId), eq(beemotikResumosDia.data, data)))
        return 'ok'
      } catch (e) {
        ultimo = (e as Error).message
        console.error('[resumo-whatsapp]', userId, data, modelo, ultimo)
      }
    }
    await db
      .update(beemotikResumosDia)
      .set({ situacao: 'erro', erro: 'A IA não conseguiu montar o resumo agora — tente "Gerar de novo" daqui a pouco.' })
      .where(and(eq(beemotikResumosDia.userId, userId), eq(beemotikResumosDia.data, data)))
    return 'erro'
  } finally {
    emAndamento.delete(chave)
  }
}

// Só o comercial (vendedores, role 'vendor') que teve conversa no dia —
// agendado: dia anterior. Administrativo/financeiro só pelo botão. Um de cada
// vez. Já pronto não refaz.
export async function gerarResumosDoDia(data: string = ontemBrString()): Promise<string> {
  const donos = await db
    .selectDistinct({ id: dono })
    .from(beemotikConversas)
    .innerJoin(users, eq(users.id, dono))
    .where(and(eq(diaBr, data), eq(users.role, 'vendor')))
  const prontos = new Set(
    (await db.select({ userId: beemotikResumosDia.userId, situacao: beemotikResumosDia.situacao, geradoEm: beemotikResumosDia.geradoEm }).from(beemotikResumosDia).where(eq(beemotikResumosDia.data, data)))
      .filter((r) => r.situacao === 'ok' || (r.situacao === 'gerando' && Date.now() - new Date(r.geradoEm.replace(' ', 'T') + 'Z').getTime() < TRAVADO_MS))
      .map((r) => r.userId)
  )
  const cont = { ok: 0, erro: 0 }
  for (const { id } of donos) {
    if (!id || prontos.has(id)) continue
    const r = await gerarResumoDia(id, data)
    if (r === 'ok') cont.ok++
    if (r === 'erro') cont.erro++
  }
  return `${data}: ${cont.ok} resumos gerados, ${cont.erro} com erro, ${prontos.size} já estavam prontos`
}

// Quem teve conversa no dia, com contagens — base da tela do gestor.
export async function pessoasDoDia(data: string, userIds: number[] | null) {
  const cond = userIds ? and(eq(diaBr, data), inArray(dono, userIds)) : eq(diaBr, data)
  return db
    .select({
      userId: dono,
      total: sql<number>`count(*)`,
      contatoMandou: sql<number>`sum(case when ${beemotikConversas.primeiraDirecao} = 'inbound' then 1 else 0 end)`,
      semCadastro: sql<number>`sum(case when ${beemotikConversas.motivo} = 'cliente_nao_encontrado' then 1 else 0 end)`,
    })
    .from(beemotikConversas)
    .where(and(cond, sql`${dono} IS NOT NULL`))
    .groupBy(dono)
}
