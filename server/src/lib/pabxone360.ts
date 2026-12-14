// Integração com a API da PABXONE360 — telefonia das 3 empresas Odin
// (Odin Compressores, Odin Tubos e Conexões, Odin Automação), UMA conta só
// na PABXONE360 pras três. Sistema totalmente separado da integração GoTo
// Connect em goto.ts, não misturar. Só REST + polling (a API não tem
// webhook), autenticação por header "usuario"/"token" fixos da conta.
//
// Histórico: nasceu 2026-08 como teste só da Odin Tubos, com ramais
// compartilhados (casava a ligação só pelo telefone do cliente). Desligada
// 2026-10-21. Refeita 2026-10-30 (pedido do João): 1 ramal por vendedor
// (pabx_ramais), então dá pra saber QUEM ligou; registra em cliente da
// carteira E em lead; guarda toda chamada (casando ou não) pro relatório
// de ligações, separando tentativa de ligação efetiva; resumo/transcrição e
// link da gravação quando a PABXONE360 devolve; botão Ligar pelo CRM
// (Click2Call, discar_numero).
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import {
  clientes,
  contasVinculadas,
  empresas,
  funilMensal,
  leadContactAttempts,
  leadHistory,
  leads, leadTelefones,
  pabxLigacoesProcessadas,
  pabxRamais,
  registroContato,
  users,
} from '../db/schema.js'
import { agoraSqlite, mesReferenciaAtual } from './dataBr.js'
import { getConfigBool, getConfigNumero, getConfigTexto } from './configuracoes.js'
import { TERMINAL_STATUSES, type LeadStatus } from './leadsStatus.js'
import { contarTentativaSePendente } from '../router/contatos.js'
import { registrarLigacaoPabxNoProspect } from './prospeccaoNova.js'
import { avisarLigacaoClienteDeOutro } from './clienteDuplicado.js'

const BASE_URL = 'https://pabxone360.com.br/suite/api'
// Compretec Loja Física entrou em 2026-11-27 (MicroSIP do Marcos e do Thiago, mesma conta da 360).
export const SLUGS_EMPRESAS_PABX = ['odin-compressores', 'odin-tubos', 'joitec-automacao', 'compretec-loja-fisica']

export interface CredenciaisPabx {
  usuario: string
  token: string
}

export async function lerCredenciaisPabx(): Promise<CredenciaisPabx | null> {
  const [usuario, token] = await Promise.all([getConfigTexto('pabxone360_usuario'), getConfigTexto('pabxone360_token')])
  if (!usuario || !token) return null
  return { usuario, token }
}

export type StatusChamada = 'atendida' | 'curta' | 'nao_atendida' | 'ocupado' | 'falha'

export interface ChamadaPabx {
  chamadaId: string
  dataHora: string
  ramal: string | null
  origem: string
  destino: string
  sipCode: string
  duracaoSegundos: number
  efetiva: boolean
  status: StatusChamada
  linkGravacao: string | null
  resumo: string | null
  transcricao: string | null
  // Outras centrais (GoTo da Joitec, 2026-11-05) já mandam isso pronto:
  // nome da central no texto do contato, número externo, direção e hora UTC.
  fonte?: string
  numeroExterno?: string | null
  direcao?: 'INBOUND' | 'OUTBOUND'
  dataHoraUtc?: string
}

// A PABXONE360 espera data/hora em horário de Brasília (BRT, UTC-3) nos
// parâmetros da busca — mas o servidor roda em UTC (bug real, encontrado
// 2026-08-24: usar data.getDate()/getHours() direto pegava o horário LOCAL
// do processo, que é UTC no container, não BRT). Isso fazia a janela de
// busca ficar sempre 3h adiantada em relação ao "agora" de verdade, então a
// sincronização nunca encontrava as ligações mais recentes — e não dava
// erro, só lista vazia. Sempre calcula BRT por aritmética de offset.
const TZ_OFFSET_MS = 3 * 60 * 60 * 1000

function paraDataBr(data: Date): string {
  const brt = new Date(data.getTime() - TZ_OFFSET_MS)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(brt.getUTCDate())}/${pad(brt.getUTCMonth() + 1)}/${brt.getUTCFullYear()}`
}

function paraHoraBr(data: Date): string {
  const brt = new Date(data.getTime() - TZ_OFFSET_MS)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(brt.getUTCHours())}:${pad(brt.getUTCMinutes())}`
}

// "00:01:06" -> 66. Formato sempre HH:MM:SS (sem casas decimais) no campo
// "duracao" — "duracao_real" tem vírgula com milissegundos, não usamos.
// "00:00:11,724" -> 12. A "duracao" vem ARREDONDADA como a operadora
// cobra (mínimo 30s, depois de 6 em 6s): caixa postal de 2s aparecia como
// 30s e passava como efetiva — 884 ligações "de 30s" em 2 semanas. Achado
// do João, 2026-11-17: o tempo de verdade está na "duracao_real".
function duracaoRealParaSegundos(duracaoReal: unknown): number | null {
  const partes = String(duracaoReal ?? '').replace(',', '.').split(':').map(Number)
  if (partes.length !== 3 || partes.some(Number.isNaN)) return null
  const [h, m, s] = partes
  return Math.round(h * 3600 + m * 60 + s)
}

function duracaoParaSegundos(duracao: string): number {
  const partes = String(duracao ?? '').split(':').map(Number)
  if (partes.length !== 3 || partes.some(Number.isNaN)) return 0
  const [h, m, s] = partes
  return h * 3600 + m * 60 + s
}

// "odin-202" (ramal de origem OU destino, dependendo se é ligação feita ou
// recebida) -> "202". Ligação em fila sem operador (ex: "DID -> FILA") não
// tem ramal nenhum nos dois campos — não dá pra saber quem atenderia.
function extrairRamal(...campos: string[]): string | null {
  for (const campo of campos) {
    const m = String(campo ?? '').match(/-(\d+)$/)
    if (m) return m[1]
  }
  return null
}

// SIP 200 = conectou de verdade; o resto nunca virou conversa. 486/600 =
// ocupado/recusou; 4xx de número (404/484) e 5xx = falha da chamada;
// qualquer outro (487 cancelado, 480 indisponível, 408 timeout...) = não
// atendeu.
function classificar(sipCode: string, duracaoSegundos: number, duracaoMinima: number): StatusChamada {
  if (sipCode === '200') return duracaoSegundos >= duracaoMinima ? 'atendida' : 'curta'
  if (sipCode === '486' || sipCode === '600') return 'ocupado'
  if (sipCode === '404' || sipCode === '484' || sipCode === '403' || /^5\d\d$/.test(sipCode)) return 'falha'
  return 'nao_atendida'
}

interface CdrBruto {
  chamada_id: string
  data: string
  origem: string
  destino: string
  duracao: string
  sip_code: string
  // Vem como LISTA de links ("[\"https://…/download_audio.php?t=…\"]"), não
  // texto — antes só aceitava texto e descartava todas (João, 2026-11-04).
  link_gravacao?: string | string[]
  [campo: string]: unknown
}

// O nome exato dos campos de resumo/transcrição não está no modelo "CDR" da
// documentação (só aparecem com retorna_resumo/retorna_transcricao=sim) —
// procura qualquer campo de texto cujo nome contenha "resumo"/"transcri".
function campoTexto(c: CdrBruto, trecho: string): string | null {
  for (const [k, v] of Object.entries(c)) {
    if (!k.toLowerCase().includes(trecho)) continue
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (v && typeof v === 'object') {
      const texto = JSON.stringify(v)
      if (texto.length > 2) return texto
    }
  }
  return null
}

// Guarda os links um por linha (normalmente 1; ligação transferida pode ter mais).
function linksGravacao(v: unknown): string | null {
  const lista = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x))
  return lista.length ? lista.join('\n') : null
}

async function chamarApi(cred: CredenciaisPabx, caminho: string, init?: { metodo?: 'GET' | 'POST'; query?: Record<string, string>; corpo?: unknown }) {
  const url = `${BASE_URL}/${caminho}${init?.query ? `?${new URLSearchParams(init.query)}` : ''}`
  const resposta = await fetch(url, {
    method: init?.metodo ?? 'GET',
    headers: {
      usuario: cred.usuario,
      token: cred.token,
      Accept: 'application/json',
      ...(init?.corpo ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.corpo ? JSON.stringify(init.corpo) : undefined,
  })
  if (resposta.status === 401) throw new Error('PABXONE360: usuário/token recusados (401) — confira em Telefonia → Configuração')
  const texto = await resposta.text()
  let corpo: { http_response_code?: number; mensagem?: string; [k: string]: unknown }
  try {
    corpo = JSON.parse(texto)
  } catch {
    throw new Error(`PABXONE360: resposta inesperada (${resposta.status})`)
  }
  // Alguns erros vêm como lista de ApiResponse
  if (Array.isArray(corpo)) corpo = corpo[0] ?? {}
  return { status: resposta.status, corpo }
}

async function buscarPagina(
  cred: CredenciaisPabx,
  dataInicio: Date,
  dataFim: Date,
  posInicial: number,
  comResumo: boolean
): Promise<{ dados: CdrBruto[]; total: number }> {
  const query: Record<string, string> = {
    data_inicial: paraDataBr(dataInicio),
    hora_inicial: paraHoraBr(dataInicio),
    data_final: paraDataBr(dataFim),
    hora_final: paraHoraBr(dataFim),
    quantidade: '1000',
    pos_registro_inicial: String(posInicial),
  }
  if (comResumo) {
    query.retorna_resumo = 'sim'
    query.retorna_transcricao = 'sim'
  }
  const { status, corpo } = await chamarApi(cred, 'listar_historico_chamada', { query })
  const codigo = Number(corpo.http_response_code ?? status)
  if (codigo === 404) return { dados: [], total: 0 }
  if (codigo !== 200) throw new Error(`PABXONE360: ${corpo.mensagem || `erro ${codigo}`}`)
  return { dados: (corpo.dados as CdrBruto[]) ?? [], total: Number(corpo.qtd_total_resultados ?? 0) }
}

// Período máximo de 2 meses por chamada (limite da própria API) e no
// máximo 1000 resultados por página — pagina com pos_registro_inicial até
// esgotar.
export async function buscarChamadasPabxone360(
  cred: CredenciaisPabx,
  dataInicio: Date,
  dataFim: Date,
  duracaoMinimaSegundos: number,
  comResumo = false
): Promise<ChamadaPabx[]> {
  const todas: CdrBruto[] = []
  let pos = 0
  while (true) {
    const { dados, total } = await buscarPagina(cred, dataInicio, dataFim, pos, comResumo)
    todas.push(...dados)
    pos += dados.length
    if (dados.length === 0 || pos >= total) break
  }

  return todas.map((c) => {
    const duracaoSegundos = duracaoRealParaSegundos(c.duracao_real) ?? duracaoParaSegundos(c.duracao)
    const sipCode = String(c.sip_code ?? '')
    const status = classificar(sipCode, duracaoSegundos, duracaoMinimaSegundos)
    return {
      chamadaId: String(c.chamada_id),
      dataHora: c.data,
      ramal: extrairRamal(c.origem, c.destino),
      origem: c.origem,
      destino: c.destino,
      sipCode,
      duracaoSegundos,
      efetiva: status === 'atendida',
      status,
      linkGravacao: linksGravacao(c.link_gravacao),
      resumo: campoTexto(c, 'resumo'),
      transcricao: campoTexto(c, 'transcri'),
    }
  })
}

// Ramais cadastrados na conta (só número e nome — a API também devolve
// senha SIP/web do ramal, que nunca sai daqui).
export async function listarRamaisPabx(cred: CredenciaisPabx): Promise<{ numero: string; nome: string }[]> {
  const ramais: { numero: string; nome: string }[] = []
  let pos = 0
  while (true) {
    const { status, corpo } = await chamarApi(cred, 'listar_ramais', { query: { pos_registro_inicial: String(pos) } })
    const codigo = Number(corpo.http_response_code ?? status)
    if (codigo === 404) break
    if (codigo !== 200) throw new Error(`PABXONE360: ${corpo.mensagem || `erro ${codigo}`}`)
    const dados = (corpo.dados as { numero?: string; nome?: string }[]) ?? []
    for (const r of dados) if (r.numero) ramais.push({ numero: String(r.numero), nome: String(r.nome ?? '') })
    pos += dados.length
    if (!dados.length || pos >= Number(corpo.qtd_total_resultados ?? 0)) break
  }
  return ramais.sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }))
}

// Click2Call: o PABX chama primeiro o ramal do vendedor e, quando ele
// atende, liga pro número do cliente. Só funciona se o módulo Click2Call
// estiver contratado na PABXONE360.
export async function discarPabx(cred: CredenciaisPabx, ramal: string, numeroDestino: string): Promise<{ chamadaId: string | null }> {
  const { status, corpo } = await chamarApi(cred, 'discar_numero', {
    metodo: 'POST',
    corpo: { dados: { numero_ramal_origem: Number(ramal), numero_destino: numeroDestino } },
  })
  const codigo = Number(corpo.http_response_code ?? status)
  if (codigo !== 200) {
    if (codigo === 486) throw new Error('O PABX não conseguiu completar a ligação (ramal ocupado ou fora do ar?)')
    throw new Error(`PABXONE360: ${corpo.mensagem || `erro ${codigo}`}`)
  }
  return { chamadaId: corpo.chamada_id ? String(corpo.chamada_id) : null }
}

function soDigitos(v: string): string {
  return v.replace(/\D/g, '')
}

// Número BR "limpo" pra comparar: tira DDI 55 e zero de operadora/longa
// distância da frente, fica com DDD+número (10 ou 11 dígitos).
function normalizarBr(v: string): string {
  let d = soDigitos(v)
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2)
  while (d.length > 11 && d.startsWith('0')) d = d.slice(1)
  if ((d.length === 11 || d.length === 12) && d.startsWith('0')) d = d.slice(1)
  return d
}

// Chave de comparação: últimos 10 dígitos sem o 9 extra de celular — assim
// "47 99700-8385" e "47 9700-8385" (cadastro antigo sem o 9) batem.
export function chaveTelefone(v: string): string | null {
  const d = normalizarBr(v)
  if (d.length < 10) return null
  if (d.length === 11 && d[2] === '9') return d.slice(0, 2) + d.slice(3)
  return d.slice(-10)
}

// "21/08/2026 13:28:27" (formato BR que a PABXONE360 devolve, hora de
// Brasília) -> "2026-08-21 16:28:27" (UTC, formato do resto do banco; a tela
// converte de volta pra local). Sem somar as 3h, o horário aparecia 3h
// atrasado no histórico de contatos (bug real, 2026-08-21).
function paraDataHoraSqlite(dataBr: string): string | null {
  const m = String(dataBr ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/)
  if (!m) return null
  const [, dia, mes, ano, hh, mm, ss] = m
  const utcMs = Date.UTC(Number(ano), Number(mes) - 1, Number(dia), Number(hh), Number(mm), Number(ss)) + TZ_OFFSET_MS
  return new Date(utcMs).toISOString().replace('T', ' ').slice(0, 19)
}

// Ligação feita (ramal na origem) x recebida (ramal no destino) — só
// interessa quando exatamente um lado tem ramal e o outro é telefone
// externo; ramal-para-ramal (interna) não tem cliente envolvido.
function extrairNumeroExterno(chamada: { origem: string; destino: string }): string | null {
  const origemTemRamal = /-\d+$/.test(chamada.origem)
  const destinoTemRamal = /-\d+$/.test(chamada.destino)
  if (origemTemRamal === destinoTemRamal) return null
  const bruto = origemTemRamal ? chamada.destino : chamada.origem
  // Ligação recebida vem como "47997008385 (DID: 4835124536)" — só os
  // dígitos antes do parênteses interessam.
  return String(bruto ?? '').split('(')[0].trim()
}

function formatarDuracao(seg: number): string {
  const m = Math.floor(seg / 60)
  const s = seg % 60
  return m ? `${m}min ${String(s).padStart(2, '0')}s` : `${s}s`
}

const ROTULO_STATUS: Record<StatusChamada, string> = {
  atendida: 'atendida',
  curta: 'atendida mas muito curta',
  nao_atendida: 'não atendida',
  ocupado: 'ocupado/recusada',
  falha: 'não completou (número com problema?)',
}

// Contas da mesma pessoa (ela + contas_vinculadas), com a empresa de cada.
export async function contasDaPessoa(userId: number): Promise<{ id: number; empresaId: number }[]> {
  const vinculos = await db.query.contasVinculadas.findMany({ where: eq(contasVinculadas.userId, userId) })
  const ids = [userId, ...vinculos.map((v) => v.contaVinculadaId)]
  return db.query.users.findMany({ where: inArray(users.id, ids), columns: { id: true, empresaId: true } })
}

export type ClienteIdx = { id: number; empresaId: number; vendedorAtualId: number | null }
export type LeadIdx = { id: number; empresaId: number; vendorId: number | null; status: LeadStatus; createdAt: string }

// Índice telefone → clientes/leads das 3 empresas Odin, montado 1x por
// rodada (antes carregava a carteira inteira de novo a cada ligação).
export function telefoneLeadCompleto(ddd: number | null, phone: string | null): string | null {
  if (!phone) return null
  const d = phone.replace(/\D/g, '')
  return d.length <= 9 && ddd ? `${ddd}${d}` : d
}

export async function montarIndiceTelefones(empresaIds: number[]) {
  const porTelCliente = new Map<string, ClienteIdx[]>()
  const porTelLead = new Map<string, LeadIdx[]>()
  const add = <T extends { id: number }>(mapa: Map<string, T[]>, tel: string | null | undefined, item: T) => {
    if (!tel) return
    const chave = chaveTelefone(tel)
    if (!chave) return
    const lista = mapa.get(chave) ?? []
    if (!lista.some((x) => x.id === item.id)) lista.push(item)
    mapa.set(chave, lista)
  }
  const cs = await db.query.clientes.findMany({
    where: and(isNull(clientes.deletedAt), inArray(clientes.empresaId, empresaIds)),
    columns: { id: true, empresaId: true, telefoneWhatsapp: true, vendedorAtualId: true },
    with: { telefonesExtras: { columns: { numero: true } } },
  })
  for (const c of cs) {
    const item = { id: c.id, empresaId: c.empresaId, vendedorAtualId: c.vendedorAtualId }
    add(porTelCliente, c.telefoneWhatsapp, item)
    for (const t of c.telefonesExtras) add(porTelCliente, t.numero, item)
  }
  const ls = await db.query.leads.findMany({
    where: and(isNull(leads.deletedAt), inArray(leads.empresaId, empresaIds)),
    columns: { id: true, empresaId: true, ddd: true, phone: true, vendorId: true, status: true, createdAt: true },
  })
  // Lead guarda o telefone SEM o DDD (fica em leads.ddd) em ~90% dos
  // casos — sem juntar os dois, nenhuma ligação achava o lead (758 em 2
  // semanas caíam em "cliente_nao_encontrado"; João, 2026-11-17).
  for (const l of ls) add(porTelLead, telefoneLeadCompleto(l.ddd, l.phone), { id: l.id, empresaId: l.empresaId, vendorId: l.vendorId, status: l.status, createdAt: l.createdAt })
  // Telefones a mais do lead (vinculados no Meu WhatsApp, 2026-12-14).
  const porId = new Map(ls.map((l) => [l.id, l]))
  const extras = ls.length ? await db.select({ leadId: leadTelefones.leadId, numero: leadTelefones.numero }).from(leadTelefones).where(inArray(leadTelefones.leadId, ls.map((l) => l.id))) : []
  for (const e of extras) {
    const l = porId.get(e.leadId)
    if (l) add(porTelLead, e.numero, { id: l.id, empresaId: l.empresaId, vendorId: l.vendorId, status: l.status, createdAt: l.createdAt })
  }
  return { porTelCliente, porTelLead }
}

interface ResultadoRegistroPabx {
  chamadaId: string
  clienteId?: number
  leadId?: number
  registroContatoId?: number
  motivoNaoRegistrado?: string
}

// Roda a cada minuto (scheduler.ts): busca ligações recentes, descobre o
// vendedor pelo ramal (pabx_ramais) e o cliente/lead pelo telefone, e
// registra o contato sozinho — igual o vendedor clicando "Registrar
// contato". Idempotente via pabx_ligacoes_processadas (chamada_id único):
// rodar de novo sobre o mesmo período não duplica nada.
export async function registrarLigacoesAutomaticasPabxone360(
  cred: CredenciaisPabx,
  dataInicio: Date,
  dataFim: Date,
  duracaoMinimaSegundos: number,
  comResumo = false
): Promise<ResultadoRegistroPabx[]> {
  const empresasOdin = await db.query.empresas.findMany({ where: inArray(empresas.slug, SLUGS_EMPRESAS_PABX), columns: { id: true } })
  if (!empresasOdin.length) throw new Error('Empresas Odin não encontradas')
  const idsOdin = empresasOdin.map((e) => e.id)

  const chamadas = await buscarChamadasPabxone360(cred, dataInicio, dataFim, duracaoMinimaSegundos, comResumo)
  if (!chamadas.length) return []
  const ramais = new Map((await db.query.pabxRamais.findMany()).map((r) => [r.ramal, r.userId]))
  return registrarChamadasNoCrm(chamadas, idsOdin, ramais)
}

// Motor comum (PABXONE360 das Odin e GoTo da Joitec): descobre quem ligou
// pelo ramal e o cliente/lead/prospect pelo telefone e registra o contato.
export async function registrarChamadasNoCrm(
  chamadas: ChamadaPabx[],
  empresaIds: number[],
  ramais: Map<string, number | null>
): Promise<ResultadoRegistroPabx[]> {
  if (!chamadas.length) return []
  const idsOdin = empresaIds

  // Só processa o que ainda não foi visto — evita montar o índice à toa.
  const jaVistas = new Set(
    (
      await db
        .select({ chamadaId: pabxLigacoesProcessadas.chamadaId })
        .from(pabxLigacoesProcessadas)
        .where(inArray(pabxLigacoesProcessadas.chamadaId, chamadas.map((c) => c.chamadaId)))
    ).map((r) => r.chamadaId)
  )
  const novas = chamadas.filter((c) => !jaVistas.has(c.chamadaId))
  if (!novas.length) return []

  const { porTelCliente, porTelLead } = await montarIndiceTelefones(idsOdin)
  const resultados: ResultadoRegistroPabx[] = []

  for (const chamada of novas) {
    // Reserva o chamadaId ANTES de processar — se outra rodada já pegou
    // (janelas se sobrepõem de propósito), rowsAffected vem 0 e pula.
    const claim = await db.insert(pabxLigacoesProcessadas).values({ chamadaId: chamada.chamadaId }).onConflictDoNothing()
    if (claim.rowsAffected === 0) continue

    const dataHora = chamada.dataHoraUtc ?? paraDataHoraSqlite(chamada.dataHora) ?? agoraSqlite()
    const fonte = chamada.fonte ?? 'PABXONE360'
    const userIdRamal = chamada.ramal ? (ramais.get(chamada.ramal) ?? null) : null
    const contas = userIdRamal ? await contasDaPessoa(userIdRamal) : []
    const empresasDaPessoa = new Set(contas.map((c) => c.empresaId))
    const contaNaEmpresa = (empresaId: number) => contas.find((c) => c.empresaId === empresaId)?.id ?? null

    const numeroExterno = chamada.numeroExterno !== undefined ? chamada.numeroExterno : extrairNumeroExterno(chamada)
    const direcao = chamada.direcao ?? (/-\d+$/.test(chamada.origem) ? ('OUTBOUND' as const) : ('INBOUND' as const))

    async function finalizar(campos: { empresaId?: number | null; clienteId?: number; leadId?: number; registroContatoId?: number; motivoNaoRegistrado?: string }) {
      await db
        .update(pabxLigacoesProcessadas)
        .set({
          direcao: numeroExterno ? direcao : undefined,
          numeroExterno,
          duracaoSegundos: chamada.duracaoSegundos,
          sipCode: chamada.sipCode,
          clienteId: campos.clienteId,
          leadId: campos.leadId,
          registroContatoId: campos.registroContatoId,
          motivoNaoRegistrado: campos.motivoNaoRegistrado,
          empresaId: campos.empresaId ?? contas.find((c) => c.id === userIdRamal)?.empresaId ?? null,
          userId: userIdRamal,
          ramal: chamada.ramal,
          dataHora,
          efetiva: chamada.efetiva,
          statusChamada: chamada.status,
          linkGravacao: chamada.linkGravacao,
          resumo: chamada.resumo,
          transcricao: chamada.transcricao,
        })
        .where(eq(pabxLigacoesProcessadas.chamadaId, chamada.chamadaId))
      resultados.push({ chamadaId: chamada.chamadaId, ...campos })
    }

    if (!numeroExterno) {
      await finalizar({ motivoNaoRegistrado: 'sem_numero_externo_identificavel' })
      continue
    }
    const chave = chaveTelefone(numeroExterno)
    if (!chave) {
      await finalizar({ motivoNaoRegistrado: 'numero_invalido' })
      continue
    }

    // Prioridade: cliente da(s) empresa(s) do vendedor > lead da(s)
    // empresa(s) dele > cliente de outra empresa Odin > lead de outra.
    // Sem ramal cadastrado, todas as empresas Odin valem igual.
    const daPessoa = (empresaId: number) => !contas.length || empresasDaPessoa.has(empresaId)
    const clientesTel = porTelCliente.get(chave) ?? []
    const leadsTel = porTelLead.get(chave) ?? []
    // Mesmo telefone em mais de um cadastro (cliente duplicado, filiais com
    // a mesma central): antes virava 'numero_ambiguo' e a ligação não era
    // registrada em lugar nenhum. João, 2026-11-05: "preciso ter toda
    // informação de ligação registrada". Agora escolhe o mais provável:
    // da carteira de quem ligou > com card no mês > contato mais recente >
    // cadastro mais antigo. Os outros cadastros vão citados na observação.
    let outrosCadastros: number[] = []
    const escolherCliente = async (lista: ClienteIdx[]): Promise<ClienteIdx | null> => {
      if (!lista.length) return null
      if (lista.length === 1) return lista[0]
      const doVendedor = lista.filter((c) => c.vendedorAtualId && contas.some((x) => x.id === c.vendedorAtualId))
      const candidatos = doVendedor.length ? doVendedor : lista
      const ids = candidatos.map((c) => c.id)
      const comCard = new Set(
        (
          await db
            .select({ clienteId: funilMensal.clienteId })
            .from(funilMensal)
            .where(and(inArray(funilMensal.clienteId, ids), eq(funilMensal.mesReferencia, mesReferenciaAtual()), isNull(funilMensal.deletedAt)))
        ).map((r) => r.clienteId)
      )
      const ultimoContato = new Map(
        (
          await db
            .select({ clienteId: funilMensal.clienteId, ultimo: sql<string | null>`max(${registroContato.dataHora})` })
            .from(registroContato)
            .innerJoin(funilMensal, eq(funilMensal.id, registroContato.funilMensalId))
            .where(inArray(funilMensal.clienteId, ids))
            .groupBy(funilMensal.clienteId)
        ).map((r) => [r.clienteId, r.ultimo ?? ''])
      )
      const escolhido = [...candidatos].sort(
        (a, b) =>
          Number(comCard.has(b.id)) - Number(comCard.has(a.id)) ||
          (ultimoContato.get(b.id) ?? '').localeCompare(ultimoContato.get(a.id) ?? '') ||
          a.id - b.id
      )[0]
      outrosCadastros = lista.filter((c) => c.id !== escolhido.id).map((c) => c.id)
      return escolhido
    }
    const escolherLead = (lista: LeadIdx[]): LeadIdx | null => {
      if (!lista.length) return null
      // Lead em aberto primeiro, e o mais recente.
      const ordenada = [...lista].sort(
        (a, b) => Number(TERMINAL_STATUSES.includes(a.status)) - Number(TERMINAL_STATUSES.includes(b.status)) || (a.createdAt < b.createdAt ? 1 : -1)
      )
      return ordenada[0]
    }

    let cliente = await escolherCliente(clientesTel.filter((c) => daPessoa(c.empresaId)))
    let lead: LeadIdx | null = null
    if (!cliente) lead = escolherLead(leadsTel.filter((l) => daPessoa(l.empresaId)))
    if (!cliente && !lead && contas.length) {
      cliente = await escolherCliente(clientesTel.filter((c) => !daPessoa(c.empresaId)))
      if (!cliente) lead = escolherLead(leadsTel.filter((l) => !daPessoa(l.empresaId)))
    }
    const avisoDuplicado = outrosCadastros.length
      ? `\nObs.: este telefone também está nos cadastros ${outrosCadastros.map((id) => `#${id}`).join(', ')} — confira se é cliente duplicado.`
      : ''

    const detalhe = `${direcao === 'OUTBOUND' ? 'feita' : 'recebida'}, ramal ${chamada.ramal ?? '?'}`

    if (cliente) {
      // Ligou pra cliente de outro vendedor → avisa os dois (lib/clienteDuplicado.ts).
      await avisarLigacaoClienteDeOutro({ clienteId: cliente.id, quemLigou: contaNaEmpresa(cliente.empresaId), direcao }).catch((e) =>
        console.error('[pabx] aviso cliente de outro vendedor:', e instanceof Error ? e.message : e)
      )
      const funil = await db.query.funilMensal.findFirst({
        where: and(eq(funilMensal.clienteId, cliente.id), eq(funilMensal.mesReferencia, mesReferenciaAtual()), isNull(funilMensal.deletedAt)),
      })
      if (!funil) {
        // Prospect (Prospecção nova, 2026-11-05) não tem card no Kanban — a
        // ligação vai pro histórico dele em vez de ser ignorada.
        // Prospect de OUTRA empresa (quem ligou não tem conta lá): não entra.
        // A mesma prospecção pode estar em 2 empresas com vendedores
        // diferentes — a ligação da Odin Tubos não pode mexer na prospecção
        // da Automação (João, 2026-11-18).
        if (!daPessoa(cliente.empresaId)) {
          await finalizar({ empresaId: cliente.empresaId, clienteId: cliente.id, motivoNaoRegistrado: 'prospect_de_outra_empresa' })
          continue
        }
        const quem = contaNaEmpresa(cliente.empresaId) ?? cliente.vendedorAtualId ?? 0
        const obsProspect = chamada.efetiva
          ? `Ligação ${detalhe} — atendida, ${formatarDuracao(chamada.duracaoSegundos)} (${fonte}).${chamada.resumo ? `\nResumo: ${chamada.resumo}` : ''}`
          : `Ligação ${detalhe} — ${ROTULO_STATUS[chamada.status]} (${fonte}, ${formatarDuracao(chamada.duracaoSegundos)}).`
        if (await registrarLigacaoPabxNoProspect({ clienteId: cliente.id, userId: quem, efetiva: chamada.efetiva, observacao: obsProspect, dataHora })) {
          await finalizar({ empresaId: cliente.empresaId, clienteId: cliente.id })
          continue
        }
        await finalizar({ empresaId: cliente.empresaId, clienteId: cliente.id, motivoNaoRegistrado: 'sem_funil_mes_atual' })
        continue
      }
      let observacao = chamada.efetiva
        ? `Ligação ${detalhe} — captada pela ${fonte}, duração ${formatarDuracao(chamada.duracaoSegundos)}.${chamada.resumo ? `\nResumo: ${chamada.resumo}` : ''}`
        : `Ligação ${detalhe} — ${ROTULO_STATUS[chamada.status]} (${fonte}, ${formatarDuracao(chamada.duracaoSegundos)}).`
      observacao += avisoDuplicado
      const [registro] = await db
        .insert(registroContato)
        .values({
          funilMensalId: funil.id,
          // Quem ligou (conta dele nesta empresa); se ligou pra cliente de
          // empresa onde não tem conta, fica com o dono do card.
          vendedorId: contaNaEmpresa(cliente.empresaId) ?? funil.vendedorId,
          tipo: 'ligacao',
          origem: 'ligacao_automatica',
          duracaoSegundos: chamada.duracaoSegundos,
          efetiva: chamada.efetiva,
          resultado: chamada.efetiva ? 'respondeu' : 'nao_respondeu',
          observacao,
          dataHora,
        })
        .returning({ id: registroContato.id })

      // Ligação não atendida/curta fica no histórico do card, mas não conta
      // como tentativa de contato de verdade — senão uma ligação perdida
      // sozinha já destrava sair de "Novo" e infla a Cobertura sem ninguém
      // ter conversado com o cliente (achado do João, 2026-08-28).
      // Mesma contagem do "Confirmar" do card (também fecha o "Atrasado").
      if (chamada.efetiva) await contarTentativaSePendente(funil.id, 'ligacao')
      await finalizar({ empresaId: cliente.empresaId, clienteId: cliente.id, registroContatoId: registro?.id })
      continue
    }

    if (lead) {
      const quem = contaNaEmpresa(lead.empresaId) ?? lead.vendorId
      if (chamada.efetiva) {
        await registrarLigacaoEfetivaNoLead(lead.id, quem, dataHora, `Ligação ${detalhe} atendida — ${fonte}, ${formatarDuracao(chamada.duracaoSegundos)}`)
      } else {
        await db.insert(leadHistory).values({
          empresaId: lead.empresaId,
          leadId: lead.id,
          userId: quem,
          action: 'ligacao_nao_atendida',
          details: `Ligação ${detalhe} — ${ROTULO_STATUS[chamada.status]} (${fonte}). Não conta como contato.`,
          createdAt: dataHora,
        })
      }
      await finalizar({ empresaId: lead.empresaId, leadId: lead.id })
      continue
    }

    await finalizar({ motivoNaoRegistrado: 'cliente_nao_encontrado' })
  }

  return resultados
}

// Ligação atendida pra um lead = contato confirmado, mesmas regras do botão
// "Confirmar" (leads.confirmarContato): soma tentativa, limpa alertas de
// SLA e o "Atrasado", e lead em "Novo" vai pra "Abordagem". Se o vendedor
// tinha clicado Ligar (tentativa pendente) nas últimas 2h, confirma aquela
// em vez de criar outra.
// `canal` 'whatsapp' = conversa confirmada pela Beemotik (lib/beemotik.ts):
// confirma o clique no WhatsApp pendente das últimas 24h em vez do Ligar.
export async function registrarLigacaoEfetivaNoLead(
  leadId: number,
  userId: number | null,
  dataHora: string,
  detalhe: string,
  canal: 'ligacao' | 'whatsapp' = 'ligacao'
) {
  const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId) })
  if (!lead) return
  const horasJanela = canal === 'whatsapp' ? 24 : 2
  const duasHorasAntes = new Date(new Date(dataHora.replace(' ', 'T') + 'Z').getTime() - horasJanela * 3600e3).toISOString().replace('T', ' ').slice(0, 19)
  const pendente = await db.query.leadContactAttempts.findFirst({
    where: and(
      eq(leadContactAttempts.leadId, leadId),
      eq(leadContactAttempts.channel, canal),
      isNull(leadContactAttempts.result),
      gte(leadContactAttempts.createdAt, duasHorasAntes)
    ),
    orderBy: desc(leadContactAttempts.id),
  })
  if (pendente) {
    await db.update(leadContactAttempts).set({ result: 'confirmado' }).where(eq(leadContactAttempts.id, pendente.id))
  } else if (userId) {
    await db.insert(leadContactAttempts).values({ leadId, userId, channel: canal, result: 'confirmado', createdAt: dataHora })
  }

  const agoraIso = new Date(dataHora.replace(' ', 'T') + 'Z').toISOString()
  const proximoVencido = (() => {
    if (!lead.nextContactAt) return false
    const d = new Date(lead.nextContactAt.replace(' ', 'T'))
    d.setHours(0, 0, 0, 0)
    const hoje = new Date()
    hoje.setHours(0, 0, 0, 0)
    return d.getTime() < hoje.getTime()
  })()
  const vaiPraAbordagem = lead.status === 'novo'
  await db
    .update(leads)
    .set({
      lastContactAt: agoraIso,
      updatedAt: sql`(datetime('now'))`,
      attemptCount: (lead.attemptCount ?? 0) + 1,
      idleAlertSentAt: null,
      slaStatus: null,
      abordagem4hAlertSentAt: null,
      lastContactStaleAlertSentAt: null,
      nextContactAt: proximoVencido ? null : lead.nextContactAt,
      ...(vaiPraAbordagem ? { status: 'abordagem' as const, statusChangedAt: agoraIso } : {}),
    })
    .where(eq(leads.id, leadId))
  await db.insert(leadHistory).values({ empresaId: lead.empresaId, leadId, userId, action: 'tentativa_contato', details: detalhe })
  if (vaiPraAbordagem) {
    await db.insert(leadHistory).values({
      empresaId: lead.empresaId,
      leadId,
      userId,
      action: 'status_alterado',
      fromStatus: 'novo',
      toStatus: 'abordagem',
      details: canal === 'whatsapp' ? 'Movido automaticamente para Abordagem — conversa no WhatsApp (Beemotik)' : 'Movido automaticamente para Abordagem — ligação atendida (central telefônica)',
    })
  }
}

// O resumo/transcrição costuma ficar pronto só alguns minutos depois de a
// ligação acabar. Esta passada (a cada 15min) busca de novo as últimas
// horas pedindo resumo e completa o que faltou — sem mexer em contato
// nenhum, só nos campos de texto.
export async function completarResumosPabxone360(cred: CredenciaisPabx, dataInicio: Date, dataFim: Date, duracaoMinima: number): Promise<number> {
  const chamadas = (await buscarChamadasPabxone360(cred, dataInicio, dataFim, duracaoMinima, true)).filter(
    (c) => c.resumo || c.transcricao || c.linkGravacao
  )
  let atualizadas = 0
  for (const c of chamadas) {
    const r = await db
      .update(pabxLigacoesProcessadas)
      .set({
        resumo: sql`coalesce(${pabxLigacoesProcessadas.resumo}, ${c.resumo})`,
        transcricao: sql`coalesce(${pabxLigacoesProcessadas.transcricao}, ${c.transcricao})`,
        linkGravacao: sql`coalesce(${pabxLigacoesProcessadas.linkGravacao}, ${c.linkGravacao})`,
      })
      .where(
        and(
          eq(pabxLigacoesProcessadas.chamadaId, c.chamadaId),
          or(isNull(pabxLigacoesProcessadas.resumo), isNull(pabxLigacoesProcessadas.transcricao), isNull(pabxLigacoesProcessadas.linkGravacao))
        )
      )
    atualizadas += r.rowsAffected
  }
  return atualizadas
}

export async function pabxLigada(): Promise<boolean> {
  return getConfigBool('pabxone360_ligada', false)
}

export async function duracaoMinimaPabx(): Promise<number> {
  return getConfigNumero('pabxone360_duracao_minima_segundos', 30)
}
