// Beemotik → CRM (João, 2026-12-14). A Beemotik lê as conversas de WhatsApp
// dos vendedores e avisa o CRM por webhook (docs.beemotik.com/webhooks/conversas).
// Cada conversa ("sessão" pra eles — acaba depois de 8h sem mensagem) vira
// contato CONFIRMADO, igual o vendedor clicando no WhatsApp e em Confirmar:
//
//   - quem conversou = dono do número de WhatsApp da empresa (beemotik_numeros,
//     1 número por vendedor, ligado na tela /admin/beemotik);
//   - com quem = telefone do contato, casado com cliente/lead do mesmo jeito
//     que as ligações do PABX (lib/pabxone360.ts);
//   - card do mês: se o vendedor clicou no WhatsApp e não confirmou, confirma
//     aquele registro (não conta 2x); senão cria um registro novo;
//   - prospect sem card: vai pro histórico da prospecção;
//   - lead: conta como contato confirmado do lead.
// O resumo da conversa (chega horas depois, no session.ended) é acrescentado
// no registro. Conversa que não deu pra registrar fica com `motivo`.
//
// Avisos: session.started / session.ended / session.updated, assinados no
// padrão Standard Webhooks (routes/beemotik.ts confere a assinatura).
import crypto from 'node:crypto'
import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm'
import { db } from '../db/client.js'
import { beemotikConversas, beemotikCorrecoes, beemotikEventos, beemotikNumeros, funilMensal, prospeccaoRegistros, registroContato } from '../db/schema.js'
import { mesReferenciaAtual } from './dataBr.js'
import { getConfigBool, getConfigTexto } from './configuracoes.js'
import { TERMINAL_STATUSES } from './leadsStatus.js'
import { chaveTelefone, contasDaPessoa, montarIndiceTelefones, registrarLigacaoEfetivaNoLead, type ClienteIdx, type LeadIdx } from './pabxone360.js'
import { contarTentativaSePendente, moverNovoParaAbordagem } from '../router/contatos.js'
import { avancarEtapaPorContato, ehProspectNovo } from './prospeccaoNova.js'

export const CONFIG_SEGREDO = 'beemotik_segredo'
export const CONFIG_LIGADA = 'beemotik_ligada'
export const CONFIG_ULTIMO_AVISO = 'beemotik_ultimo_aviso'
export const CONFIG_ULTIMO_TESTE = 'beemotik_ultimo_teste'

const JANELA_ASSINATURA_SEG = 5 * 60

// ── Assinatura (Standard Webhooks) ─────────────────────────────────────────
// conteúdo assinado = `${webhook-id}.${webhook-timestamp}.${corpo cru}`,
// HMAC-SHA256 com a chave = base64 do segredo sem o prefixo "whsec_";
// cabeçalho webhook-signature = "v1,<base64>" (2 separados por espaço
// quando a Beemotik está trocando o segredo).
export function assinaturaBeemotikOk(
  corpo: Buffer,
  cab: { id?: string; timestamp?: string; assinatura?: string },
  segredo: string,
  agoraSeg = Date.now() / 1000
): boolean {
  if (!cab.id || !cab.timestamp || !cab.assinatura) return false
  const ts = Number(cab.timestamp)
  if (!Number.isFinite(ts) || Math.abs(agoraSeg - ts) > JANELA_ASSINATURA_SEG) return false
  const chave = Buffer.from(segredo.trim().replace(/^whsec_/, ''), 'base64')
  if (!chave.length) return false
  const esperada = crypto.createHmac('sha256', chave).update(`${cab.id}.${cab.timestamp}.`).update(corpo).digest()
  for (const parte of cab.assinatura.trim().split(/\s+/)) {
    const [versao, valor] = parte.split(',', 2)
    if (versao !== 'v1' || !valor) continue
    const recebida = Buffer.from(valor, 'base64')
    if (recebida.length === esperada.length && crypto.timingSafeEqual(recebida, esperada)) return true
  }
  return false
}

// ── Leitura do aviso ───────────────────────────────────────────────────────
type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function paraUtcSqlite(v: unknown): string | null {
  const t = texto(v)
  if (!t) return null
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace('T', ' ').slice(0, 19)
}

function telefoneDe(participante: Obj): string | null {
  for (const i of lista(participante.identifiers)) {
    const o = obj(i)
    if (o.type === 'phone_e164' && texto(o.value)) return texto(o.value)
  }
  return null
}

// "+55 47 99999-8888" → "+5547999998888" (é a chave de beemotik_numeros).
export function normalizarNumeroCanal(v: string): string {
  return '+' + v.replace(/\D/g, '')
}

export interface ConversaLida {
  sessaoId: string
  revisao: number
  canalNumero: string | null
  contatoTelefone: string | null
  contatoNome: string | null
  primeiraDirecao: string | null
  mensagens: number | null
  ligacoes: number | null
  iniciadaEm: string | null
  encerradaEm: string | null
  resumo: string | null
}

export function lerConversa(data: Obj): ConversaLida | null {
  const sessao = obj(data.session)
  const sessaoId = texto(sessao.id)
  if (!sessaoId) return null
  const participantes = lista(data.participants).map(obj)
  const contato = participantes.find((p) => p.role === 'contact') ?? {}
  const canalPart = participantes.find((p) => p.role === 'channel') ?? {}
  const canais = lista(sessao.channels).map(obj)
  const canal = telefoneDe(canalPart) ?? texto(canais.find((c) => c.kind === 'whatsapp')?.address) ?? texto(canais[0]?.address)
  const primeira = obj(sessao.first_activity)
  const atividade = obj(sessao.activity)
  const resumo = obj(data.summary)
  return {
    sessaoId,
    revisao: numero(sessao.revision) ?? 1,
    canalNumero: canal ? normalizarNumeroCanal(canal) : null,
    contatoTelefone: telefoneDe(contato),
    contatoNome: texto(contato.name),
    primeiraDirecao: texto(primeira.direction),
    mensagens: numero(atividade.messages),
    ligacoes: numero(atividade.calls),
    iniciadaEm: paraUtcSqlite(sessao.started_at) ?? paraUtcSqlite(primeira.at),
    encerradaEm: paraUtcSqlite(sessao.closed_at),
    resumo: texto(resumo.text),
  }
}

// ── Processamento ──────────────────────────────────────────────────────────
// Mesma sessão chegando 2x ao mesmo tempo (reenvio) não pode registrar 2
// contatos: processa uma de cada vez por sessão.
const filas = new Map<string, Promise<unknown>>()
function emFila<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const anterior = filas.get(chave) ?? Promise.resolve()
  const atual = anterior.catch(() => undefined).then(fn)
  filas.set(chave, atual)
  void atual.finally(() => {
    if (filas.get(chave) === atual) filas.delete(chave)
  }).catch(() => undefined)
  return atual
}

export type ResultadoAviso = 'teste' | 'repetido' | 'ignorado' | 'ok'

// Chamado pela rota já com a assinatura conferida. Erro aqui → a rota
// responde 500 e a Beemotik reenvia (o webhook-id só é gravado no sucesso).
export async function processarAvisoBeemotik(webhookId: string, evento: Obj): Promise<ResultadoAviso> {
  const tipo = texto(evento.type) ?? ''
  const data = obj(evento.data)
  const agora = new Date().toISOString().replace('T', ' ').slice(0, 19)
  if (data.test === true) {
    await db.insert(beemotikEventos).values({ id: webhookId, tipo, sessaoId: texto(obj(data.session).id) }).onConflictDoNothing()
    const { setConfig } = await import('./configuracoes.js')
    await setConfig(CONFIG_ULTIMO_TESTE, agora)
    return 'teste'
  }
  const ja = await db.query.beemotikEventos.findFirst({ where: eq(beemotikEventos.id, webhookId) })
  if (ja) return 'repetido'
  if (!['session.started', 'session.ended', 'session.updated'].includes(tipo)) {
    await db.insert(beemotikEventos).values({ id: webhookId, tipo }).onConflictDoNothing()
    return 'ignorado'
  }
  const conversa = lerConversa(data)
  if (!conversa) throw new Error('Aviso sem session.id')

  await emFila(conversa.sessaoId, () => aplicarConversa(conversa))
  await db.insert(beemotikEventos).values({ id: webhookId, tipo, sessaoId: conversa.sessaoId }).onConflictDoNothing()
  const { setConfig } = await import('./configuracoes.js')
  await setConfig(CONFIG_ULTIMO_AVISO, agora)
  return 'ok'
}

async function aplicarConversa(c: ConversaLida): Promise<void> {
  const atual = await db.query.beemotikConversas.findFirst({ where: eq(beemotikConversas.sessaoId, c.sessaoId) })
  const agora = new Date().toISOString().replace('T', ' ').slice(0, 19)
  // Aviso antigo chegando depois de um mais novo: não volta os dados.
  if (!atual || c.revisao > atual.revisao) {
    const campos = {
      revisao: c.revisao,
      canalNumero: c.canalNumero ?? atual?.canalNumero ?? null,
      contatoTelefone: c.contatoTelefone ?? atual?.contatoTelefone ?? null,
      contatoNome: c.contatoNome ?? atual?.contatoNome ?? null,
      primeiraDirecao: c.primeiraDirecao ?? atual?.primeiraDirecao ?? null,
      mensagens: c.mensagens ?? atual?.mensagens ?? null,
      ligacoes: c.ligacoes ?? atual?.ligacoes ?? null,
      iniciadaEm: c.iniciadaEm ?? atual?.iniciadaEm ?? null,
      encerradaEm: c.encerradaEm ?? atual?.encerradaEm ?? null,
      resumo: c.resumo ?? atual?.resumo ?? null,
      atualizadoEm: agora,
    }
    await db
      .insert(beemotikConversas)
      .values({ sessaoId: c.sessaoId, ...campos })
      .onConflictDoUpdate({ target: beemotikConversas.sessaoId, set: campos })
    if (campos.canalNumero) await db.insert(beemotikNumeros).values({ numero: campos.canalNumero }).onConflictDoNothing()
  }
  await registrarConversa(c.sessaoId)
}

const ROTULO_DIRECAO: Record<string, string> = { inbound: 'o cliente mandou primeiro', outbound: 'o vendedor mandou primeiro' }

function textoObservacao(c: typeof beemotikConversas.$inferSelect): string {
  const partes = [`Conversa no WhatsApp confirmada pela Beemotik`]
  const det: string[] = []
  if (c.primeiraDirecao) det.push(ROTULO_DIRECAO[c.primeiraDirecao] ?? `início: ${c.primeiraDirecao}`)
  if (c.mensagens != null) det.push(`${c.mensagens} mensage${c.mensagens === 1 ? 'm' : 'ns'}`)
  if (c.ligacoes) det.push(`${c.ligacoes} ligaç${c.ligacoes === 1 ? 'ão' : 'ões'}`)
  let t = partes[0] + (det.length ? ` (${det.join(', ')})` : '') + '.'
  t += c.resumo ? `\nResumo: ${c.resumo}` : c.encerradaEm ? '' : '\nO resumo chega quando a conversa terminar (8h sem mensagem).'
  return t
}

// Registra (ou atualiza o resumo de) uma conversa já gravada. Pode ser
// chamada de novo à vontade — ex.: botão "Tentar de novo" depois de ligar
// um número a um vendedor. Não registra 2x.
export async function registrarConversa(sessaoId: string): Promise<void> {
  const c = await db.query.beemotikConversas.findFirst({ where: eq(beemotikConversas.sessaoId, sessaoId) })
  if (!c) return
  const marcar = (campos: Partial<typeof beemotikConversas.$inferInsert>) =>
    db
      .update(beemotikConversas)
      .set({ ...campos, atualizadoEm: new Date().toISOString().replace('T', ' ').slice(0, 19) })
      .where(eq(beemotikConversas.sessaoId, sessaoId))

  // Já registrada: só mantém o texto (resumo) em dia.
  if (c.registroContatoId) {
    const reg = await db.query.registroContato.findFirst({ where: eq(registroContato.id, c.registroContatoId) })
    if (reg && !reg.deletedAt) {
      const base = reg.observacao.split('\n— Beemotik —\n')[0]
      const nova = reg.origem === 'beemotik' ? textoObservacao(c) : `${base}\n— Beemotik —\n${textoObservacao(c)}`
      if (nova !== reg.observacao) await db.update(registroContato).set({ observacao: nova }).where(eq(registroContato.id, reg.id))
    }
    return
  }
  if (c.prospeccaoRegistroId) {
    await db.update(prospeccaoRegistros).set({ observacao: textoObservacao(c) }).where(eq(prospeccaoRegistros.id, c.prospeccaoRegistroId))
    return
  }
  if (c.leadId) return

  if (!(await getConfigBool(CONFIG_LIGADA, true))) return void (await marcar({ motivo: 'integracao_desligada' }))
  if (!c.canalNumero) return void (await marcar({ motivo: 'sem_numero_do_vendedor' }))
  const num = await db.query.beemotikNumeros.findFirst({ where: eq(beemotikNumeros.numero, c.canalNumero) })
  // Transferida (2026-12-14): é de quem recebeu, não do dono do número.
  const donoId = c.transferidoParaId ?? num?.userId ?? null
  if (!donoId) return void (await marcar({ motivo: 'numero_sem_vendedor' }))
  if (!c.contatoTelefone) return void (await marcar({ userId: donoId, motivo: 'sem_telefone_do_cliente' }))
  const chave = chaveTelefone(c.contatoTelefone)
  if (!chave) return void (await marcar({ userId: donoId, motivo: 'telefone_invalido' }))

  const contas = await contasDaPessoa(donoId)
  const empresaIds = [...new Set(contas.map((x) => x.empresaId))]
  const contaNaEmpresa = (empresaId: number) => contas.find((x) => x.empresaId === empresaId)?.id ?? null
  const { porTelCliente, porTelLead } = await montarIndiceTelefones(empresaIds)
  const dataHora = c.iniciadaEm ?? new Date().toISOString().replace('T', ' ').slice(0, 19)

  // Cadastros que alguém já desfez pra esse telefone ("vinculou errado").
  const tel = telefoneE164(c.contatoTelefone) ?? c.contatoTelefone
  const corrigidos = await db.query.beemotikCorrecoes.findMany({ where: eq(beemotikCorrecoes.telefone, tel) })
  const naoCliente = new Set(corrigidos.map((x) => x.clienteId).filter(Boolean))
  const naoLead = new Set(corrigidos.map((x) => x.leadId).filter(Boolean))
  const naoAgenda = new Set(corrigidos.map((x) => x.agendaContatoId).filter(Boolean))

  const cliente = await escolherCliente((porTelCliente.get(chave) ?? []).filter((x) => !naoCliente.has(x.id)), contas.map((x) => x.id))
  if (cliente) {
    const quem = contaNaEmpresa(cliente.empresaId) ?? donoId
    const funil = await db.query.funilMensal.findFirst({
      where: and(eq(funilMensal.clienteId, cliente.id), eq(funilMensal.mesReferencia, mesReferenciaAtual()), isNull(funilMensal.deletedAt)),
      orderBy: desc(funilMensal.dataUltimoContato),
    })
    if (!funil) {
      if (await ehProspectNovo(cliente.id)) {
        const respondeu = c.primeiraDirecao === 'inbound'
        const [r] = await db
          .insert(prospeccaoRegistros)
          .values({
            clienteId: cliente.id,
            tipo: 'whatsapp',
            observacao: textoObservacao(c),
            registradoPorId: quem,
            resultado: respondeu ? 'respondeu' : null,
            pendente: false,
            origem: 'beemotik',
            createdAt: dataHora,
          })
          .returning({ id: prospeccaoRegistros.id })
        await avancarEtapaPorContato(cliente.id, respondeu)
        return void (await marcar({ userId: donoId, empresaId: cliente.empresaId, clienteId: cliente.id, prospeccaoRegistroId: r.id, motivo: null }))
      }
      return void (await marcar({ userId: donoId, empresaId: cliente.empresaId, clienteId: cliente.id, motivo: 'cliente_sem_card_no_mes' }))
    }

    // Vendedor clicou no WhatsApp desse card e não confirmou (até 24h antes
    // da conversa começar): confirma aquele, não cria outro.
    const desde = new Date(new Date(dataHora.replace(' ', 'T') + 'Z').getTime() - 24 * 3600e3).toISOString().replace('T', ' ').slice(0, 19)
    const pendente = await db.query.registroContato.findFirst({
      where: and(
        eq(registroContato.funilMensalId, funil.id),
        eq(registroContato.tipo, 'whatsapp'),
        eq(registroContato.origem, 'whatsapp_automatico'),
        isNull(registroContato.resultado),
        isNull(registroContato.deletedAt),
        gte(registroContato.dataHora, desde)
      ),
      orderBy: desc(registroContato.id),
    })
    let registroId: number
    if (pendente) {
      await db
        .update(registroContato)
        .set({ resultado: 'confirmado', observacao: `${pendente.observacao}\n— Beemotik —\n${textoObservacao(c)}` })
        .where(eq(registroContato.id, pendente.id))
      registroId = pendente.id
    } else {
      const [r] = await db
        .insert(registroContato)
        .values({
          funilMensalId: funil.id,
          vendedorId: quem,
          tipo: 'whatsapp',
          origem: 'beemotik',
          resultado: 'confirmado',
          observacao: textoObservacao(c),
          dataHora,
        })
        .returning({ id: registroContato.id })
      registroId = r.id
    }
    // Mesma contagem do botão Confirmar (tentativas, "Atrasado").
    await contarTentativaSePendente(funil.id, 'whatsapp')
    // Conversa confirmada tira o card de Novo e põe em Abordagem, igual a
    // ligação (João, 2026-12-14). Card em outra etapa não mexe.
    await moverNovoParaAbordagem(funil.id)
    return void (await marcar({ userId: donoId, empresaId: cliente.empresaId, clienteId: cliente.id, registroContatoId: registroId, motivo: null }))
  }

  const lead = escolherLead((porTelLead.get(chave) ?? []).filter((x) => !naoLead.has(x.id)), contas.map((x) => x.id))
  if (lead) {
    // Lead de outro vendedor chegou no WhatsApp deste (equipe de leads,
    // João 2026-12-14 — antes repassavam num grupo): vai sozinha pro dono
    // do lead e conta pra ele. Transferência feita à mão não é desfeita.
    const deOutro = !!lead.vendorId && !contas.some((x) => x.id === lead.vendorId) && !c.transferidoParaId
    if (deOutro) await db.update(beemotikConversas).set({ transferidoParaId: lead.vendorId, transferidoEm: new Date().toISOString().replace('T', ' ').slice(0, 19) }).where(eq(beemotikConversas.sessaoId, c.sessaoId))
    const quem = deOutro ? lead.vendorId! : contaNaEmpresa(lead.empresaId) ?? donoId
    await registrarLigacaoEfetivaNoLead(lead.id, quem, dataHora, `Conversa no WhatsApp confirmada pela Beemotik${c.resumo ? ` — ${c.resumo}` : ''}`, 'whatsapp')
    return void (await marcar({ userId: deOutro ? lead.vendorId! : donoId, empresaId: lead.empresaId, leadId: lead.id, motivo: null }))
  }

  // Fornecedor / transportadora / contato interno (Agenda de contatos):
  // não é cliente — fica marcado com o tipo e não vira pendência.
  const agenda = await acharNaAgenda(c.contatoTelefone)
  if (agenda && !naoAgenda.has(agenda.id)) return void (await marcar({ userId: donoId, agendaContatoId: agenda.id, motivo: agenda.tipo }))

  await marcar({ userId: donoId, agendaContatoId: null, motivo: 'cliente_nao_encontrado' })
}

// Mesmo telefone em mais de um cadastro: da carteira do vendedor > com card
// no mês > o mais antigo.
async function escolherCliente(lista: ClienteIdx[], idsDoVendedor: number[]): Promise<ClienteIdx | null> {
  if (lista.length <= 1) return lista[0] ?? null
  const doVendedor = lista.filter((x) => x.vendedorAtualId && idsDoVendedor.includes(x.vendedorAtualId))
  const candidatos = doVendedor.length ? doVendedor : lista
  const comCard = new Set(
    (
      await db
        .select({ clienteId: funilMensal.clienteId })
        .from(funilMensal)
        .where(and(inArray(funilMensal.clienteId, candidatos.map((x) => x.id)), eq(funilMensal.mesReferencia, mesReferenciaAtual()), isNull(funilMensal.deletedAt)))
    ).map((r) => r.clienteId)
  )
  return [...candidatos].sort((a, b) => Number(comCard.has(b.id)) - Number(comCard.has(a.id)) || a.id - b.id)[0]
}

// Mesmo telefone em mais de um lead: do vendedor da conversa > aberto > o mais novo.
function escolherLead(lista: LeadIdx[], idsDoVendedor: number[] = []): LeadIdx | null {
  if (!lista.length) return null
  const meu = (l: LeadIdx) => Number(!!l.vendorId && idsDoVendedor.includes(l.vendorId))
  return [...lista].sort(
    (a, b) =>
      meu(b) - meu(a) || Number(TERMINAL_STATUSES.includes(a.status)) - Number(TERMINAL_STATUSES.includes(b.status)) || (a.createdAt < b.createdAt ? 1 : -1)
  )[0]
}

export const ROTULO_MOTIVO_BEEMOTIK: Record<string, string> = {
  integracao_desligada: 'Integração desligada (só guardou a conversa)',
  sem_numero_do_vendedor: 'A Beemotik não mandou o número do vendedor',
  numero_sem_vendedor: 'Número de WhatsApp ainda não ligado a um vendedor',
  sem_telefone_do_cliente: 'A Beemotik não mandou o telefone do cliente',
  telefone_invalido: 'Telefone do cliente inválido',
  cliente_nao_encontrado: 'Telefone não está em nenhum cliente/lead deste vendedor',
  cliente_sem_card_no_mes: 'Cliente sem card neste mês',
  fornecedor: 'Fornecedor',
  transportadora: 'Transportadora',
  interno: 'Contato interno (Grupo Odin)',
}

// Motivos que NÃO são pendência: a conversa é com quem não é cliente.
export const TIPOS_AGENDA = ['fornecedor', 'transportadora', 'interno'] as const
export type TipoAgenda = (typeof TIPOS_AGENDA)[number]

export async function acharNaAgenda(telefone: string) {
  const chave = chaveTelefone(telefone)
  if (!chave) return null
  const todos = await db.query.agendaContatos.findMany({ columns: { id: true, tipo: true, telefone: true } })
  return todos.find((a) => chaveTelefone(a.telefone) === chave) ?? null
}

// "+55 (47) 99999-8888", "47999998888" → "+5547999998888" (sem DDI assume Brasil).
export function telefoneE164(v: string): string | null {
  const d = v.replace(/\D/g, '')
  if (v.trim().startsWith('+')) return d.length >= 8 ? `+${d}` : null
  if (d.length === 10 || d.length === 11) return `+55${d}`
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return `+${d}`
  return null
}

export async function segredoBeemotik(): Promise<string | null> {
  return getConfigTexto(CONFIG_SEGREDO)
}
