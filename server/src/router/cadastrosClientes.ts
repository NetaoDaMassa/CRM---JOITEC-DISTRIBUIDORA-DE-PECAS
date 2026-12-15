// Cadastro de cliente no CRM → SAP → aprovação do financeiro (João,
// 2026-11-11: "vamos parar de puxar novos cadastros de clientes do SAP; vamos
// cadastrar no CRM com as informações que o SAP precisa, vai pro SAP e as
// pessoas responsáveis aprovam" — quem aprova é a Izabelly do financeiro).
// Fluxo: vendedor preenche (igual ao "Inserir Lead" do Portal One) → Enviar
// cria o cliente INATIVO no SAP + o cliente no CRM (carteira do vendedor) →
// Izabelly confere, ajusta o fiscal se precisar e Aprova (CRM ativa no SAP e
// marca todas as formas de pagamento) ou Devolve com motivo → vendedor é
// avisado. Se ela ativar direto no SAP, a rodada de 10 min percebe.
import { z } from 'zod'
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { noPiloto } from '../lib/pilotoFinanceiro.js'
import { cadastrosClientesSap, carteiraHistorico, clientes, vendas, empresas, funilMensal, notifications, permissoesAdmin, preCadastrosOdin, propostas, sapListasPreco, sapPrazosPagamento, users } from '../db/schema.js'
import { garantirCodigoL } from '../lib/preCadastroOdin.js'
import { agoraSqlite, mesReferenciaAtual } from '../lib/dataBr.js'
import { buscarCep, buscarCnpj } from '../lib/brasilApi.js'
import { buscarInscricaoEstadual } from '../lib/inscricaoEstadual.js'
import { cnpjValido, limparCnpj } from '../lib/cnpj.js'
import { cpfValido, limparCpf } from '../lib/cpf.js'
import { regiaoPorUf } from '../lib/regiao.js'
import { registrarAuditoria } from '../lib/auditoria.js'
import { filialDaEmpresa } from '../lib/sapEstoque.js'
import { getConfigTexto, setConfig } from '../lib/configuracoes.js'
import { formasPagamentoDaFilial } from '../lib/sapCotacoesEscrita.js'
import { cadastrarClienteSap, ligarCodigoSap, vendedoresLigados, vendedoresSap } from '../lib/sapClientes.js'
import { comSessaoSap, sapConfigurado } from '../lib/sapServiceLayer.js'
import { atualizarIsentoDoCliente } from '../lib/sapIsentos.js'
import {
  FILIAIS_SAP,
  GRUPOS_CLIENTE,
  GRUPOS_TRIBUTARIOS,
  USOS_PRINCIPAIS,
  contatosDe,
  listasCadastroSap,
  INDICADORES,
  INDICADORES_CONSUMIDOR,
  INDICADORES_IE,
  REGIOES_SUFRAMA,
  aprovarClienteSap,
  aplicarRegrasIsento,
  listaIsentoDe,
  corrigirClienteSap,
  criarClienteSap,
  faltando,
  procurarNoSap as procurarNoSapPeloCampo,
  procurarNosEnderecosSap,
  buscarNoSapPorCodigo,
  situacaoNoSap,
  type DadosCadastro,
} from '../lib/sapCadastroCliente.js'
import { duplicadosQueBloqueiam } from '../lib/clienteDuplicado.js'
import { codigoSap } from '../lib/codigoSap.js'
import { limparCodigo } from '../lib/importSapHistorico.js'
import { businessHoursElapsedMs, toLocalDateKey, toUtcISO } from '../lib/businessHours.js'
import { FEATURE_TEMPO_CREDITO } from './solicitacaoCredito.js'

// Tempo de aprovação (João, 2026-12-03: "mesma coisa das consultas de tempo e
// relatório para jessica e admin principal, pontuando quanto tempo demora para
// aprovar o cliente"). Mesma chave do tempo do crédito (João + Jessica).
// Prazo em horário de trabalho (seg-sex, sem almoço/feriado).
export const PRAZO_APROVACAO_CADASTRO_MIN = 120

export const FEATURE_APROVAR = 'aprovacao_cadastro_cliente'
// Quem cadastra. Chave própria (não 'cotacoes') pra liberar aos poucos —
// João, 2026-11-12: "deixa só pra mim" (superAdmin vê sempre).
export const FEATURE_CADASTRO = 'cadastro_cliente_sap'
// Odin Compressores entrou em 2026-12-03 (João: "eles também vão fazer os cadastros") — filial 1.
const SLUGS = ['joitec', 'odin-tubos', 'joitec-automacao', 'odin-compressores']

const cadastroProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!ctx.user.superAdmin && !(await temFeature(ctx.user.id, FEATURE_CADASTRO))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Cadastro de clientes não liberado pra você' })
  const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
  const filial = empresa ? filialDaEmpresa(empresa.slug) : null
  if (!empresa || !filial || !SLUGS.includes(empresa.slug)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Cadastro no SAP só para Joitec, Odin Automação, Odin Tubos e Odin Compressores' })
  const veTudo = ctx.user.superAdmin || ctx.user.role === 'admin'
  return next({ ctx: { ...ctx, filial, veTudo } })
})

const aprovadorProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!ctx.user.superAdmin && !(await temFeature(ctx.user.id, FEATURE_APROVAR))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Aprovação de cadastros não liberada pra você' })
  return next({ ctx })
})

const endereco = z.object({
  cep: z.string().default(''),
  tipoLogradouro: z.string().default('Rua'),
  rua: z.string().default(''),
  numero: z.string().default(''),
  complemento: z.string().default(''),
  bairro: z.string().default(''),
  cidade: z.string().default(''),
  uf: z.string().default(''),
})
const dadosSchema = z.object({
  pessoa: z.enum(['juridica', 'fisica']),
  nome: z.string().default(''),
  fantasia: z.string().default(''),
  cnpj: z.string().default(''),
  cpf: z.string().default(''),
  ie: z.string().default(''),
  ieIsento: z.boolean().default(false),
  suframa: z.string().default(''),
  regiaoSuframa: z.string().default('0'),
  grupoTributario: z.string().default(''),
  indicadorIE: z.string().default(''),
  indicadorConsumidor: z.string().default(''),
  grupoCliente: z.number().int().default(100),
  ultimaConsultaSerasa: z.string().default(''),
  ddd: z.string().default(''),
  telefone: z.string().default(''),
  dddCelular: z.string().default(''),
  celular: z.string().default(''),
  email: z.string().default(''),
  site: z.string().default(''),
  indicador: z.string().default(''),
  observacoes: z.string().default(''),
  contatoNome: z.string().default(''),
  contatoTelefone: z.string().default(''),
  contatoEmail: z.string().default(''),
  contatos: z
    .array(z.object({ nome: z.string().default(''), cargo: z.string().default(''), telefone: z.string().default(''), celular: z.string().default(''), email: z.string().default('') }))
    .max(20)
    .default([]),
  respComercial: z.number().int().nullable().default(null),
  usoPrincipal: z.number().int().default(10),
  limiteCredito: z.number().min(0).max(100_000_000).default(0),
  segmento: z.number().int().nullable().default(null),
  territorio: z.number().int().nullable().default(null),
  formasPagamento: z.array(z.string()).nullable().default(null),
  filiais: z.array(z.number().int()).default([]),
  emailFinanceiro: z.string().default(''),
  contatoFinanceiro: z.string().default(''),
  dddFinanceiro: z.string().default(''),
  telefoneFinanceiro: z.string().default(''),
  anexos: z.array(z.object({ nome: z.string().max(200), arquivo: z.string().max(300), tipo: z.string().max(120).nullable() })).max(15).default([]),
  cobranca: endereco,
  entregaIgual: z.boolean().default(true),
  entrega: endereco,
  prazoCodigo: z.number().int().default(-1),
  listaPreco: z.number().int().default(1),
})

type Historico = { em: string; por: string; acao: string; detalhe?: string }
type Linha = typeof cadastrosClientesSap.$inferSelect

const lerDados = (l: Linha) => JSON.parse(l.dados) as DadosCadastro
const lerHistorico = (l: Linha): Historico[] => {
  try {
    return JSON.parse(l.historico) as Historico[]
  } catch {
    return []
  }
}
function comHistorico(l: Linha, por: string, acao: string, detalhe?: string) {
  return JSON.stringify([...lerHistorico(l), { em: agoraSqlite(), por, acao, ...(detalhe ? { detalhe } : {}) }])
}

const so = (s: string) => (s ?? '').replace(/\D/g, '')
// Já existe no SAP com esse CNPJ/CPF? A busca do SAP olha só o campo
// FederalTaxID, que fica vazio em cadastro antigo com o CNPJ só nas
// identificações fiscais do endereço. Aí o CRM não achava, tentava criar e o
// SAP recusava com "This CNPJ already exists, 'C0128xx'" — e esse código é o
// que o SAP IA dar, não o cliente que existe (EGS COMERCIAL = C009788 ELEOIZA
// HELENA GUMA SOARES ME, Yasmim, 2026-12-08). Segunda tentativa: algum cliente
// do CRM (qualquer empresa) com esse documento e código do SAP, conferido lá.
async function procurarNoSap(d: DadosCadastro): Promise<{ codigo: string; nome: string; tipo: string; ativo: boolean } | null> {
  const achado = await procurarNoSapPeloCampo(d)
  if (achado) return achado
  const doc = so(d.pessoa === 'juridica' ? d.cnpj : d.cpf)
  if (!doc) return null
  const candidatos = await db
    .selectDistinct({ codigo: clientes.codigo })
    .from(clientes)
    .where(and(d.pessoa === 'juridica' ? eq(clientes.cnpj, doc) : eq(clientes.cpf, doc), sql`${clientes.codigo} GLOB 'C[0-9][0-9][0-9][0-9]*'`))
    .limit(5)
  for (const c of candidatos) {
    const b = await buscarNoSapPorCodigo(c.codigo.trim().toUpperCase())
    if (b) return b
  }
  // Terceira: já achado antes varrendo os endereços do SAP (ver
  // procurarNosEnderecosSap) — confere de novo pelo código.
  // Guardado também no banco (configuracoes), senão um reinício do servidor
  // (todo deploy) apagava o achado e o vendedor caía de novo na busca de ~30 s
  // (Agatta, REPUXACAO TAVARES, 2026-12-15).
  const visto = achadosNosEnderecos.get(doc) ?? (await getConfigTexto(chaveAchado(doc)).catch(() => null))
  if (visto) return (await buscarNoSapPorCodigo(visto).catch(() => null)) ?? null
  return null
}
const chaveAchado = (doc: string) => `sap_doc_achado_enderecos_${doc}`

// Rascunhos ainda abertos (não enviados ou devolvidos) do mesmo CNPJ/CPF nesta
// empresa — a Agatta abriu 4 da REPUXACAO TAVARES em 2026-12-15.
async function rascunhosDoDocumento(empresaId: number, doc: string, excetoId?: number) {
  if (doc.length < 11) return []
  const ls = await db.query.cadastrosClientesSap.findMany({
    where: and(eq(cadastrosClientesSap.empresaId, empresaId), inArray(cadastrosClientesSap.status, ['rascunho', 'devolvido'])),
    columns: { id: true, dados: true, vendedorId: true, updatedAt: true },
  })
  const iguais = ls.filter((l) => {
    if (l.id === excetoId) return false
    try {
      const d = JSON.parse(l.dados) as DadosCadastro
      return so(d.pessoa === 'fisica' ? d.cpf : d.cnpj) === doc
    } catch {
      return false
    }
  })
  const nomes = await nomesUsuarios(iguais.map((l) => l.vendedorId))
  return iguais.map((l) => ({ id: l.id, vendedor: l.vendedorId != null ? nomes.get(l.vendedorId) ?? null : null }))
}
// Documento → código do SAP achado na varredura dos endereços (cara: ~30 s).
const achadosNosEnderecos = new Map<string, string>()
const varrendo = new Set<string>()
class BuscaDemorada extends Error {}
async function varrerEnderecosSap(d: DadosCadastro, ms: number) {
  const doc = so(d.pessoa === 'juridica' ? d.cnpj : d.cpf)
  // Continua por trás se passar do tempo da tela: guarda o achado pro próximo clique.
  const busca = procurarNosEnderecosSap(d)
    .then(async (r) => {
      if (r) {
        achadosNosEnderecos.set(doc, r.codigo)
        await setConfig(chaveAchado(doc), r.codigo).catch(() => {})
      }
      return r
    })
    .catch(() => null)
    .finally(() => varrendo.delete(doc))
  varrendo.add(doc)
  const r = await noMaximo(busca, ms)
  if (r === TEMPO_ESGOTADO) throw new BuscaDemorada('O SAP já tem esse CNPJ num cadastro antigo e estou procurando qual é (demora uns 30 segundos). Clique de novo daqui a 1 minuto.')
  return r
}

const erroSap = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 600)

// Tipos (sino "Cadastros" + aviso grande na tela): cadastro_para_aprovar
// (Isa), cadastro_aprovado e cadastro_devolvido (vendedor).
async function avisar(userId: number, clienteId: number | null, titulo: string, mensagem: string, tipo: 'cadastro_para_aprovar' | 'cadastro_aprovado' | 'cadastro_devolvido') {
  await db.insert(notifications).values({ vendedorId: userId, clienteId, type: tipo, title: titulo, message: mensagem })
}

async function aprovadores(): Promise<number[]> {
  const l = await db
    .selectDistinct({ id: users.id })
    .from(users)
    .innerJoin(permissoesAdmin, eq(permissoesAdmin.userId, users.id))
    .where(and(eq(permissoesAdmin.feature, FEATURE_APROVAR), eq(users.isActive, true)))
  return l.map((u) => u.id)
}

// Código do vendedor no SAP (ligação vendedor SAP → usuário do CRM).
async function vendedorSapDe(userId: number | null): Promise<number | null> {
  if (!userId) return null
  const mapa = await vendedoresLigados()
  const achado = Object.entries(mapa).find(([, uid]) => uid === userId)
  return achado ? Number(achado[0]) : null
}

// Gestor/admin (ex.: Agatta na Odin Compressores) escolhe pra qual vendedor
// vai a carteira — João, 2026-12-07. Precisa ser usuário ativo da empresa.
async function vendedorEscolhido(ctx: { veTudo: boolean; empresaId: number }, vendedorId: number | undefined): Promise<number | null> {
  if (vendedorId == null || !ctx.veTudo) return null
  const u = await db.query.users.findFirst({ where: and(eq(users.id, vendedorId), eq(users.empresaId, ctx.empresaId), eq(users.isActive, true)), columns: { id: true } })
  if (!u) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Vendedor escolhido não é desta empresa' })
  return u.id
}

async function acharLinha(id: number, empresaId?: number) {
  const l = await db.query.cadastrosClientesSap.findFirst({ where: eq(cadastrosClientesSap.id, id) })
  if (!l || (empresaId != null && l.empresaId !== empresaId)) throw new TRPCError({ code: 'NOT_FOUND', message: 'Cadastro não encontrado' })
  return l
}

async function podeMexer(l: Linha, ctx: { user: { id: number }; veTudo: boolean }) {
  if (ctx.veTudo || l.vendedorId === ctx.user.id) return
  // Odin Compressores: cadastro que veio do Fechado da proposta — quem cuida
  // das propostas (Agatha) completa no lugar do vendedor.
  const pre = await db.query.preCadastrosOdin.findFirst({ where: eq(preCadastrosOdin.cadastroSapId, l.id), columns: { propostaId: true } })
  if (pre?.propostaId && (await temFeature(ctx.user.id, 'propostas_odin'))) return
  throw new TRPCError({ code: 'FORBIDDEN', message: 'Cadastro de outro vendedor' })
}

// Jornada da Odin Compressores (João, 2026-12-04: "estávamos fazendo cadastro
// em muitos lugares diferentes"): proposta em Fechado → "Completar cadastro"
// abre ESTA tela já preenchida com a proposta; daqui vai pro SAP e pra Isa.
// O cadastro fica no nome do vendedor da proposta (carteira dele) e ligado ao
// pré-cadastro (código L) do CNPJ.
async function propostaParaCadastro(propostaId: number, ctx: { empresaId: number; user: { id: number }; veTudo: boolean }) {
  const p = await db.query.propostas.findFirst({ where: and(eq(propostas.id, propostaId), eq(propostas.empresaId, ctx.empresaId)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Proposta não encontrada' })
  if (!ctx.veTudo && p.vendedorId !== ctx.user.id && !(await temFeature(ctx.user.id, 'propostas_odin'))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Proposta de outro vendedor' })
  if (p.stage !== 'fechado' && p.stage !== 'convertido') throw new TRPCError({ code: 'BAD_REQUEST', message: 'O cadastro é completado quando a proposta está em Fechado' })
  const doc = so(p.cnpj ?? '')
  const codigoL = doc && !(p.cnpj ?? '').startsWith('RUC') ? await garantirCodigoL({ empresaId: ctx.empresaId, documento: doc, nome: p.clienteNome, vendedorId: p.vendedorId, criadoPorId: ctx.user.id, propostaId: p.id }) : null
  const pre = doc ? await db.query.preCadastrosOdin.findFirst({ where: and(eq(preCadastrosOdin.empresaId, ctx.empresaId), eq(preCadastrosOdin.documento, doc)) }) : undefined
  return { p, doc, codigoL, pre }
}

const statusFiscalDe = (d: DadosCadastro): 'isento' | 'normal' | 'consumidor_final' =>
  d.indicadorConsumidor === '1' ? 'consumidor_final' : d.ieIsento ? 'isento' : 'normal'

// Campos do cliente do CRM a partir do cadastro.
function camposCliente(d: DadosCadastro) {
  const e = d.cobranca
  const fone = so(d.celular) ? `${so(d.dddCelular)}${so(d.celular)}` : `${so(d.ddd)}${so(d.telefone)}`
  const uf = e.uf.trim().toUpperCase()
  return {
    razaoSocial: d.nome.trim().toUpperCase(),
    cnpj: d.pessoa === 'juridica' ? limparCnpj(d.cnpj) : null,
    cpf: d.pessoa === 'fisica' ? limparCpf(d.cpf) : null,
    inscricaoEstadual: d.pessoa === 'juridica' ? (d.ieIsento ? 'ISENTO' : d.ie.trim()) : null,
    estado: uf || null,
    regiao: uf ? regiaoPorUf(uf) : null,
    cidade: e.cidade.trim() || null,
    endereco: e.rua.trim() || null,
    numero: e.numero.trim() || null,
    complemento: e.complemento.trim() || null,
    bairro: e.bairro.trim() || null,
    cep: so(e.cep) || null,
    telefoneWhatsapp: fone || null,
    email: d.email.trim() || null,
    nomeContato: contatosDe(d)[0]?.nome.trim() || null,
    statusFiscal: statusFiscalDe(d),
  }
}

// Cadastro do CRM que pode ser "adotado" (João, 2026-12-15: HELDER JOSE DA
// COSTA, prospect "sem interesse" do Ruan, que saiu — ninguém via e o
// Puxar/Enviar travava): sem código do SAP E (prospect, sem dono ou dono com
// login desativado). Quem puxa/envia leva o cadastro pra carteira dele.
async function adotavel(c: { codigo: string; emProspeccao: boolean | null; vendedorAtualId: number | null }): Promise<boolean> {
  if (codigoSap(c.codigo)) return false
  if (c.emProspeccao || !c.vendedorAtualId) return true
  const dono = await db.query.users.findFirst({ where: eq(users.id, c.vendedorAtualId), columns: { isActive: true } })
  return !dono?.isActive
}

// Passa o cadastro adotado pra carteira (sai da prospecção, card do mês).
async function adotarParaCarteira(clienteId: number, vendedorId: number | null, autorId: number, deQuem: string | null) {
  await db.update(clientes).set({ emProspeccao: false, vendedorAtualId: vendedorId, updatedAt: agoraSqlite() }).where(eq(clientes.id, clienteId))
  if (vendedorId) {
    const card = await db.query.funilMensal.findFirst({ where: and(eq(funilMensal.clienteId, clienteId), eq(funilMensal.mesReferencia, mesReferenciaAtual())) })
    await db.insert(carteiraHistorico).values({ clienteId, vendedorId })
    if (!card) await db.insert(funilMensal).values({ clienteId, vendedorId, mesReferencia: mesReferenciaAtual() })
    else if (card.vendedorId !== vendedorId) await db.update(funilMensal).set({ vendedorId }).where(eq(funilMensal.id, card.id))
  }
  await registrarAuditoria({ tabela: 'clientes', registroId: clienteId, acao: 'transferir_carteira', alteradoPor: autorId, campo: 'vendedor_atual_id', valorAnterior: deQuem, valorNovo: `${vendedorId ?? 'sem dono'} (adotado no cadastro SAP — era prospect/sem dono/vendedor desativado)` })
}

// Cria (ou liga) o cliente no CRM com o código do SAP.
async function clienteNoCrm(l: Linha, d: DadosCadastro, cardCode: string, autorId: number): Promise<number> {
  const campos = camposCliente(d)
  const doc = campos.cnpj ? eq(clientes.cnpj, campos.cnpj) : campos.cpf ? eq(clientes.cpf, campos.cpf) : null
  let alvo = l.clienteId ? await db.query.clientes.findFirst({ where: and(eq(clientes.id, l.clienteId), eq(clientes.empresaId, l.empresaId)) }) : undefined
  if (!alvo && doc) alvo = await db.query.clientes.findFirst({ where: and(eq(clientes.empresaId, l.empresaId), doc, isNull(clientes.deletedAt)) })
  if (!alvo) {
    // Mesmo cliente já no CRM sem CNPJ / com código antigo (nome ou telefone igual):
    // liga o código do SAP nele em vez de criar outro (regra única lib/clienteDuplicado.ts).
    // Só se ele ainda não tem outro código do SAP — aí seria outro cadastro do SAP.
    const dup = (await duplicadosQueBloqueiam(l.empresaId, { doc: campos.cnpj ?? campos.cpf, nomes: [campos.razaoSocial], telefones: [campos.telefoneWhatsapp], codigo: cardCode })).find(
      (x) => !codigoSap(x.codigo) || codigoSap(x.codigo) === codigoSap(cardCode)
    )
    if (dup) alvo = await db.query.clientes.findFirst({ where: eq(clientes.id, dup.id) })
  }
  if (alvo) {
    const codigo = alvo.codigo.startsWith('M') || alvo.codigo.startsWith('P') ? { codigo: cardCode } : alvo.codigo === cardCode ? {} : { codigoAntigo: alvo.codigoAntigo ?? alvo.codigo, codigo: cardCode }
    // Cliente "sem cadastro" da cotação (PROV-…): agora entra na carteira.
    const eraProvisorio = alvo.codigo.startsWith('PROV-')
    if (!eraProvisorio && alvo.vendedorAtualId !== l.vendedorId && l.vendedorId && (await adotavel(alvo))) {
      const antes = alvo.vendedorAtualId
      await adotarParaCarteira(alvo.id, l.vendedorId, autorId, antes != null ? String(antes) : null)
      alvo = { ...alvo, vendedorAtualId: l.vendedorId, emProspeccao: false }
    }
    await db.update(clientes).set({ ...campos, ...codigo, ...(eraProvisorio ? { emProspeccao: false, vendedorAtualId: alvo.vendedorAtualId ?? l.vendedorId } : {}), updatedAt: agoraSqlite() }).where(eq(clientes.id, alvo.id))
    const dono = alvo.vendedorAtualId ?? l.vendedorId
    if (eraProvisorio && dono) {
      const card = await db.query.funilMensal.findFirst({ where: and(eq(funilMensal.clienteId, alvo.id), eq(funilMensal.mesReferencia, mesReferenciaAtual())) })
      if (!card) {
        await db.insert(carteiraHistorico).values({ clienteId: alvo.id, vendedorId: dono })
        await db.insert(funilMensal).values({ clienteId: alvo.id, vendedorId: dono, mesReferencia: mesReferenciaAtual() })
      }
    }
    await registrarAuditoria({ tabela: 'clientes', registroId: alvo.id, acao: 'editar', alteradoPor: autorId, campo: 'codigo', valorAnterior: alvo.codigo, valorNovo: `${cardCode} (cadastro enviado ao SAP)` })
    return alvo.id
  }
  const r = await db.insert(clientes).values({ empresaId: l.empresaId, ...campos, codigo: cardCode, cadastradoPor: autorId, vendedorAtualId: l.vendedorId })
  const clienteId = Number(r.lastInsertRowid)
  if (l.vendedorId) {
    await db.insert(carteiraHistorico).values({ clienteId, vendedorId: l.vendedorId })
    await db.insert(funilMensal).values({ clienteId, vendedorId: l.vendedorId, mesReferencia: mesReferenciaAtual() })
  }
  await registrarAuditoria({ tabela: 'clientes', registroId: clienteId, acao: 'criar', alteradoPor: autorId, campo: 'origem', valorNovo: `Cadastro do CRM enviado ao SAP (${cardCode})` })
  return clienteId
}

// Pré-preenche a partir de um cliente do CRM (prospect sem código do SAP).
function dadosDoCliente(c: typeof clientes.$inferSelect): Partial<DadosCadastro> {
  const fone = so(c.telefoneWhatsapp ?? '').replace(/^55(?=\d{10,11}$)/, '')
  const end = { cep: c.cep ?? '', tipoLogradouro: 'Rua', rua: c.endereco ?? '', numero: c.numero ?? '', complemento: c.complemento ?? '', bairro: c.bairro ?? '', cidade: c.cidade ?? '', uf: c.estado ?? '' }
  const isento = (c.inscricaoEstadual ?? '').toUpperCase().startsWith('ISENT')
  return {
    pessoa: c.cpf && !c.cnpj ? 'fisica' : 'juridica',
    nome: c.razaoSocial,
    cnpj: c.cnpj ?? '',
    cpf: c.cpf ?? '',
    ie: isento ? '' : c.inscricaoEstadual ?? '',
    ieIsento: isento,
    dddCelular: fone.length >= 10 ? fone.slice(0, 2) : '',
    celular: fone.length >= 10 ? fone.slice(2) : fone,
    email: c.email ?? '',
    contatoNome: c.nomeContato ?? '',
    cobranca: end,
    entrega: end,
    entregaIgual: true,
  }
}

function resumo(l: Linha, nomes: Map<number, string>, empresasNome?: Map<number, string>) {
  const d = lerDados(l)
  return {
    id: l.id,
    status: l.status,
    cardCode: l.cardCode,
    clienteId: l.clienteId,
    nome: d.nome,
    documento: d.pessoa === 'juridica' ? d.cnpj : d.cpf,
    cidade: [d.cobranca.cidade, d.cobranca.uf].filter(Boolean).join(' / '),
    vendedor: l.vendedorId ? nomes.get(l.vendedorId) ?? '—' : '—',
    vendedorId: l.vendedorId,
    empresa: empresasNome?.get(l.empresaId) ?? null,
    motivoDevolucao: l.motivoDevolucao,
    erroSap: l.erroSap,
    enviadoEm: l.enviadoEm,
    aprovadoEm: l.aprovadoEm,
    updatedAt: l.updatedAt,
  }
}

async function nomesUsuarios(ids: (number | null)[]) {
  const lista = [...new Set(ids.filter((x): x is number => x != null))]
  if (!lista.length) return new Map<number, string>()
  const us = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, lista))
  return new Map(us.map((u) => [u.id, u.name]))
}

async function listasSap() {
  const [prazos, listas] = await Promise.all([db.select().from(sapPrazosPagamento), db.select().from(sapListasPreco)])
  return {
    prazos: prazos.sort((a, b) => (a.codigo === -1 ? -1 : b.codigo === -1 ? 1 : a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))).map((p) => ({ v: p.codigo, l: p.nome })),
    listas: listas.sort((a, b) => a.numero - b.numero).map((x) => ({ v: x.numero, l: x.nome })),
  }
}

const OPCOES = {
  gruposTributarios: GRUPOS_TRIBUTARIOS,
  indicadoresIE: INDICADORES_IE,
  indicadoresConsumidor: INDICADORES_CONSUMIDOR,
  regioesSuframa: REGIOES_SUFRAMA,
  gruposCliente: GRUPOS_CLIENTE,
  indicadores: INDICADORES,
  filiais: FILIAIS_SAP,
  usosPrincipais: USOS_PRINCIPAIS,
}

// Listas que vêm do SAP: segmentos, territórios e vendedores (resp. comercial).
async function opcoesSap() {
  const [l, vend] = await Promise.all([sapConfigurado() ? listasCadastroSap() : { segmentos: [], territorios: [] }, sapConfigurado() ? vendedoresSap().catch(() => []) : []])
  return { ...l, vendedores: vend.filter((v) => v.ativo).map((v) => ({ v: v.codigo, l: v.nome })).sort((a, b) => a.l.localeCompare(b.l, 'pt-BR')) }
}

// Tela de cadastro demorando pra abrir (João, 2026-12-04): as listas do SAP
// (formas de pagamento, segmentos/territórios, vendedores) ficam num cache em
// memória que zera a cada deploy, e toda conversa com o SAP entra numa fila
// única (comSessaoSap) atrás das rotinas automáticas — com o cache frio a
// tela esperava a vez na fila + 3 logins. Agora: o servidor deixa as listas
// prontas ao subir e renova a cada 40 min; e a tela nunca espera mais que
// ESPERA_SAP_MS — se o SAP não respondeu ainda, abre com o que tem e
// `incompleto` faz a tela buscar de novo em seguida.
const ESPERA_SAP_MS = 2500
const TEMPO_ESGOTADO = Symbol('tempo')
function noMaximo<T>(p: Promise<T>, ms: number): Promise<T | typeof TEMPO_ESGOTADO> {
  return Promise.race([p, new Promise<typeof TEMPO_ESGOTADO>((ok) => setTimeout(() => ok(TEMPO_ESGOTADO), ms))])
}

export async function aquecerListasCadastroSap() {
  if (!sapConfigurado()) return
  try {
    await Promise.all([listasCadastroSap(), formasPagamentoDaFilial(3).catch(() => []), vendedoresSap().catch(() => [])])
  } catch (e) {
    console.error('[cadastro-sap] aquecer listas:', e instanceof Error ? e.message : e)
  }
}

export const cadastrosClientesRouter = router({
  contexto: cadastroProcedure.query(async ({ ctx }) => {
    const [l, formasR, vendSap, sapR] = await Promise.all([
      listasSap(),
      noMaximo(formasPagamentoDaFilial(ctx.filial).catch(() => []), ESPERA_SAP_MS),
      vendedorSapDe(ctx.user.id),
      noMaximo(opcoesSap(), ESPERA_SAP_MS),
    ])
    const incompleto = formasR === TEMPO_ESGOTADO || sapR === TEMPO_ESGOTADO
    const formas = formasR === TEMPO_ESGOTADO ? [] : formasR
    const sap = sapR === TEMPO_ESGOTADO ? { segmentos: [], territorios: [], vendedores: [] as { v: number; l: string }[] } : sapR
    // Lista de vendedores da empresa (só pra gestor/admin escolher a carteira),
    // com o código do vendedor no SAP de cada um (preenche o Resp. comercial).
    let vendedoresCrm: { id: number; nome: string; sap: number | null }[] = []
    if (ctx.veTudo) {
      const [us, ligados] = await Promise.all([
        db.select({ id: users.id, nome: users.name }).from(users).where(and(eq(users.empresaId, ctx.empresaId), eq(users.isActive, true))),
        vendedoresLigados(),
      ])
      const sapDe = new Map(Object.entries(ligados).map(([cod, uid]) => [uid, Number(cod)]))
      vendedoresCrm = us.map((u) => ({ id: u.id, nome: u.nome, sap: sapDe.get(u.id) ?? null })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    }
    return { ...OPCOES, ...l, ...sap, formas, incompleto, vendedorTemSap: vendSap != null, vendedorSap: vendSap, filialPadrao: ctx.filial, veTudo: ctx.veTudo, vendedoresCrm, meuId: ctx.user.id }
  }),

  // CEP → rua/bairro/cidade/UF.
  buscarCep: cadastroProcedure.input(z.object({ cep: z.string() })).query(({ input }) => buscarCep(input.cep)),

  // Relatório (Izabelly, 2026-11-13): cadastros por mês e quantos desses
  // clientes novos já compraram.
  relatorio: cadastroProcedure.query(async ({ ctx }) => {
    const desde = new Date()
    desde.setMonth(desde.getMonth() - 11, 1)
    const ini = desde.toISOString().slice(0, 7) + '-01'
    const ls = await db
      .select({ id: cadastrosClientesSap.id, status: cadastrosClientesSap.status, clienteId: cadastrosClientesSap.clienteId, criado: cadastrosClientesSap.createdAt, enviado: cadastrosClientesSap.enviadoEm, vendedorId: cadastrosClientesSap.vendedorId })
      .from(cadastrosClientesSap)
      .where(and(eq(cadastrosClientesSap.empresaId, ctx.empresaId), gte(cadastrosClientesSap.createdAt, ini), ctx.veTudo ? undefined : eq(cadastrosClientesSap.vendedorId, ctx.user.id)))
    const ids = [...new Set(ls.map((l) => l.clienteId).filter((x): x is number => x != null))]
    const comVenda = new Map<number, number>()
    if (ids.length)
      for (const v of await db
        .select({ clienteId: vendas.clienteId, total: sql<number>`sum(${vendas.valorFechado})` })
        .from(vendas)
        .where(inArray(vendas.clienteId, ids))
        .groupBy(vendas.clienteId))
        comVenda.set(v.clienteId, Number(v.total) || 0)
    const meses = new Map<string, { mes: string; cadastros: number; aprovados: number; comVenda: number; valorVendido: number }>()
    for (const l of ls) {
      if (l.status === 'rascunho') continue
      const mes = (l.enviado ?? l.criado).slice(0, 7)
      const m = meses.get(mes) ?? { mes, cadastros: 0, aprovados: 0, comVenda: 0, valorVendido: 0 }
      m.cadastros++
      if (l.status === 'aprovado') m.aprovados++
      if (l.clienteId && comVenda.has(l.clienteId)) {
        m.comVenda++
        m.valorVendido += comVenda.get(l.clienteId)!
      }
      meses.set(mes, m)
    }
    return [...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes))
  }),

  // Base dos filtros e relatórios da tela (João, 2026-11-16: "deixar prontos
  // relatórios e filtros, por vendedor e etc"). Uma linha por cadastro com o
  // que já existe gravado: isento, datas, devoluções (do histórico — o motivo
  // na linha é só o último) e venda do cliente DEPOIS do 1º envio. A tela
  // filtra/agrupa em cima disso. Mesma regra de visão da lista (vendedor só
  // vê os dele; admin vê a empresa toda).
  analise: cadastroProcedure.query(async ({ ctx }) => {
    const ls = await db
      .select()
      .from(cadastrosClientesSap)
      .where(and(eq(cadastrosClientesSap.empresaId, ctx.empresaId), ctx.veTudo ? undefined : eq(cadastrosClientesSap.vendedorId, ctx.user.id)))
      .orderBy(desc(cadastrosClientesSap.updatedAt))
    const nomes = await nomesUsuarios(ls.map((l) => l.vendedorId))
    const ids = [...new Set(ls.map((l) => l.clienteId).filter((x): x is number => x != null))]
    const vendasDe = new Map<number, { data: string; valor: number }[]>()
    if (ids.length)
      for (const v of await db.select({ clienteId: vendas.clienteId, data: vendas.dataFechamento, valor: vendas.valorFechado }).from(vendas).where(inArray(vendas.clienteId, ids))) {
        const a = vendasDe.get(v.clienteId) ?? []
        a.push({ data: v.data, valor: Number(v.valor) || 0 })
        vendasDe.set(v.clienteId, a)
      }
    return ls.map((l) => {
      const d = lerDados(l)
      const h = lerHistorico(l)
      const primeiroEnvio = h.find((x) => x.acao === 'Enviou ao SAP')?.em ?? l.enviadoEm
      const devolucoes = h.filter((x) => x.acao === 'Devolveu ao vendedor').map((x) => ({ em: x.em, por: x.por, motivo: x.detalhe ?? '' }))
      if (!devolucoes.length && l.motivoDevolucao) devolucoes.push({ em: l.updatedAt, por: '', motivo: l.motivoDevolucao })
      const base = primeiroEnvio ?? l.createdAt
      const depois = l.clienteId ? (vendasDe.get(l.clienteId) ?? []).filter((v) => v.data >= base) : []
      return {
        ...resumo(l, nomes),
        vendedorId: l.vendedorId,
        pessoa: d.pessoa,
        ieIsento: !!d.ieIsento,
        criadoEm: l.createdAt,
        primeiroEnvioEm: primeiroEnvio,
        devolucoes,
        vendasDepois: depois.length,
        valorDepois: depois.reduce((s, v) => s + v.valor, 0),
        primeiraVendaEm: depois.length ? depois.map((v) => v.data).sort()[0] : null,
      }
    })
  }),

  // CNPJ: dados da Receita + já existe no CRM/SAP?
  consultarDocumento: cadastroProcedure.input(z.object({ pessoa: z.enum(['juridica', 'fisica']), documento: z.string(), id: z.number().int().optional() })).mutation(async ({ ctx, input }) => {
    const doc = so(input.documento)
    if (input.pessoa === 'juridica' && !cnpjValido(doc)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'CNPJ inválido' })
    if (input.pessoa === 'fisica' && !cpfValido(doc)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'CPF inválido' })
    const noCrm = await db.query.clientes.findFirst({
      where: and(eq(clientes.empresaId, ctx.empresaId), input.pessoa === 'juridica' ? eq(clientes.cnpj, doc) : eq(clientes.cpf, doc), isNull(clientes.deletedAt)),
      columns: { id: true, razaoSocial: true, codigo: true, vendedorAtualId: true, emProspeccao: true },
    })
    const crmAdotavel = noCrm ? await adotavel(noCrm) : false
    const vendedorCrm = noCrm?.vendedorAtualId ? (await nomesUsuarios([noCrm.vendedorAtualId])).get(noCrm.vendedorAtualId) ?? null : null
    const dadosParaSap = { pessoa: input.pessoa, cnpj: input.pessoa === 'juridica' ? doc : '', cpf: input.pessoa === 'fisica' ? doc : '' } as DadosCadastro
    // Cada consulta tem tempo máximo (João, 2026-12-08): sem isso, SAP ou
    // CNPJ.ws lentos passavam dos 60 s do nginx e o vendedor via "Unexpected
    // token '<' … is not valid JSON" (página de erro 504) e nada preenchia.
    // A checagem no SAP se repete no Enviar, então pular aqui não libera duplicado.
    const [receitaR, noSapR, ieR] = await Promise.all([
      input.pessoa === 'juridica' ? noMaximo(buscarCnpj(doc).catch(() => null), 12_000) : null,
      sapConfigurado() ? noMaximo(procurarNoSap(dadosParaSap).catch(() => null), 15_000) : null,
      input.pessoa === 'juridica' ? noMaximo(buscarInscricaoEstadual(doc).catch(() => null), 12_000) : null,
    ])
    const receita = receitaR === TEMPO_ESGOTADO ? null : receitaR
    const noSap = noSapR === TEMPO_ESGOTADO ? null : noSapR
    const ieBase = ieR === TEMPO_ESGOTADO ? null : ieR
    const sapSemResposta = noSapR === TEMPO_ESGOTADO
    const rascunhos = await rascunhosDoDocumento(ctx.empresaId, doc, input.id)
    return { rascunhos, receita, inscricaoEstadual: ieBase?.sugerida ?? null, inscricoesEstaduais: ieBase?.todas ?? null, noSap, sapSemResposta, noCrm: noCrm ? { ...noCrm, vendedor: vendedorCrm, ehSap: /^C\d{4,}$/i.test(noCrm.codigo), adotavel: crmAdotavel } : null }
  }),

  // Banco SAP de Cadastros (João, 2026-12-03): o CNPJ já foi cadastrado no
  // SAP por outra empresa do grupo → o vendedor puxa para a carteira dele nesta
  // empresa (não cria outro no SAP). Só cliente ativo (já aprovado pela Isa).
  puxarDoBancoSap: cadastroProcedure.input(z.object({ pessoa: z.enum(['juridica', 'fisica']), documento: z.string(), vendedorId: z.number().int().optional() })).mutation(async ({ ctx, input }) => {
    const escolhido = await vendedorEscolhido(ctx, input.vendedorId)
    const doc = so(input.documento)
    if (input.pessoa === 'juridica' ? !cnpjValido(doc) : !cpfValido(doc)) throw new TRPCError({ code: 'BAD_REQUEST', message: input.pessoa === 'juridica' ? 'CNPJ inválido' : 'CPF inválido' })
    if (!sapConfigurado()) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'SAP não configurado' })
    const dPuxar = { pessoa: input.pessoa, cnpj: input.pessoa === 'juridica' ? doc : '', cpf: input.pessoa === 'fisica' ? doc : '' } as DadosCadastro
    let noSap = await procurarNoSap(dPuxar)
    if (!noSap) {
      try { noSap = await varrerEnderecosSap(dPuxar, 45_000) } catch (b) {
        if (b instanceof BuscaDemorada) throw new TRPCError({ code: 'TIMEOUT', message: b.message })
        throw b
      }
    }
    if (!noSap) throw new TRPCError({ code: 'NOT_FOUND', message: 'Não achei esse documento no SAP — pode cadastrar normalmente.' })
    if (noSap.tipo !== 'cliente') throw new TRPCError({ code: 'BAD_REQUEST', message: `${noSap.codigo} está como Lead no SAP. Fale com a Isa para transformar em cliente.` })
    if (!noSap.ativo) throw new TRPCError({ code: 'BAD_REQUEST', message: `${noSap.codigo} ainda está esperando aprovação do financeiro.` })
    const dono = escolhido ?? (ctx.user.role === 'admin' && !ctx.user.superAdmin ? null : ctx.user.id)
    // Já está no CRM como prospect / sem dono / de vendedor desativado: usa esse
    // mesmo cadastro (põe o código do SAP e traz pra carteira) em vez de travar.
    const existente = await db.query.clientes.findFirst({
      where: and(eq(clientes.empresaId, ctx.empresaId), input.pessoa === 'juridica' ? eq(clientes.cnpj, doc) : eq(clientes.cpf, doc), isNull(clientes.deletedAt)),
    })
    if (existente && (await adotavel(existente))) {
      try {
        await ligarCodigoSap(existente.id, noSap.codigo, ctx.empresaId, ctx.user.id)
        await adotarParaCarteira(existente.id, dono, ctx.user.id, existente.vendedorAtualId != null ? String(existente.vendedorAtualId) : null)
        return { id: existente.id, codigo: limparCodigo(noSap.codigo) }
      } catch (e) {
        throw new TRPCError({ code: 'CONFLICT', message: e instanceof Error ? e.message : String(e) })
      }
    }
    try {
      const r = await cadastrarClienteSap(noSap.codigo, ctx.empresaId, dono, ctx.user.id)
      await registrarAuditoria({ tabela: 'clientes', registroId: r.id, acao: 'criar', alteradoPor: ctx.user.id, campo: 'origem', valorNovo: `Puxado do Banco SAP de Cadastros (${r.codigo})` })
      return r
    } catch (e) {
      throw new TRPCError({ code: 'CONFLICT', message: e instanceof Error ? e.message : String(e) })
    }
  }),

  meus: cadastroProcedure.query(async ({ ctx }) => {
    const ls = await db
      .select()
      .from(cadastrosClientesSap)
      .where(and(eq(cadastrosClientesSap.empresaId, ctx.empresaId), ctx.veTudo ? undefined : eq(cadastrosClientesSap.vendedorId, ctx.user.id)))
      .orderBy(desc(cadastrosClientesSap.updatedAt))
      .limit(300)
    const nomes = await nomesUsuarios(ls.map((l) => l.vendedorId))
    return ls.map((l) => resumo(l, nomes))
  }),

  obter: cadastroProcedure.input(z.object({ id: z.number().int() })).query(async ({ ctx, input }) => {
    const l = await acharLinha(input.id, ctx.empresaId)
    await podeMexer(l, ctx)
    return { ...resumo(l, await nomesUsuarios([l.vendedorId])), dados: lerDados(l), historico: lerHistorico(l) }
  }),

  doCliente: cadastroProcedure.input(z.object({ clienteId: z.number().int() })).query(async ({ ctx, input }) => {
    const c = await db.query.clientes.findFirst({ where: and(eq(clientes.id, input.clienteId), eq(clientes.empresaId, ctx.empresaId), isNull(clientes.deletedAt)) })
    if (!c || (!ctx.veTudo && c.vendedorAtualId !== ctx.user.id)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Cliente fora da sua carteira' })
    const aberto = await db.query.cadastrosClientesSap.findFirst({ where: and(eq(cadastrosClientesSap.clienteId, c.id), inArray(cadastrosClientesSap.status, ['rascunho', 'aguardando', 'devolvido'])) })
    return { cliente: { id: c.id, codigo: c.codigo, razaoSocial: c.razaoSocial }, dados: dadosDoCliente(c), cadastroAberto: aberto?.id ?? null }
  }),

  doProposta: cadastroProcedure.input(z.object({ propostaId: z.number().int() })).query(async ({ ctx, input }) => {
    const { p, doc, codigoL, pre } = await propostaParaCadastro(input.propostaId, ctx)
    const aberto = pre?.cadastroSapId ? await db.query.cadastrosClientesSap.findFirst({ where: eq(cadastrosClientesSap.id, pre.cadastroSapId) }) : undefined
    // Receita/IE são só pra adiantar o preenchimento: no máximo 5 s cada,
    // senão abre sem eles (o vendedor ainda tem o botão de consultar CNPJ).
    const [receitaR, ieR] = await Promise.all([
      doc.length === 14 ? noMaximo(buscarCnpj(doc).catch(() => null), 5000) : null,
      doc.length === 14 ? noMaximo(buscarInscricaoEstadual(doc).catch(() => null), 5000) : null,
    ])
    const receita = receitaR === TEMPO_ESGOTADO ? null : receitaR
    const ie = ieR === TEMPO_ESGOTADO ? null : ieR
    const fone = so(p.clienteWhatsapp ?? '').replace(/^55(?=\d{10,11}$)/, '')
    const end = { cep: so(receita?.cep ?? ''), tipoLogradouro: 'Rua', rua: receita?.logradouro ?? '', numero: receita?.numero ?? '', complemento: receita?.complemento ?? '', bairro: receita?.bairro ?? '', cidade: receita?.municipio ?? '', uf: receita?.uf ?? '' }
    const dados: Partial<DadosCadastro> = {
      pessoa: doc.length === 11 ? 'fisica' : 'juridica',
      nome: receita?.razaoSocial || p.clienteNome,
      fantasia: receita?.nomeFantasia ?? '',
      cnpj: doc.length === 14 ? doc : '',
      cpf: doc.length === 11 ? doc : '',
      ie: ie?.sugerida ?? '',
      dddCelular: fone.length >= 10 ? fone.slice(0, 2) : '',
      celular: fone.length >= 10 ? fone.slice(2) : fone,
      email: receita?.email ?? '',
      observacoes: `Pré-cadastro ${codigoL ?? ''} · proposta #${p.id}`.replace('  ', ' '),
      cobranca: end,
      entrega: end,
      entregaIgual: true,
    }
    return {
      proposta: { id: p.id, clienteNome: p.clienteNome, vendedorId: p.vendedorId },
      codigoL,
      dados,
      respComercial: await vendedorSapDe(p.vendedorId),
      cadastroAberto: aberto?.id ?? null,
    }
  }),

  salvar: cadastroProcedure
    .input(z.object({ id: z.number().int().optional(), clienteId: z.number().int().optional(), propostaId: z.number().int().optional(), dados: dadosSchema, vendedorId: z.number().int().optional() }))
    .mutation(async ({ ctx, input }) => {
      const dados = JSON.stringify(input.dados)
      const escolhido = await vendedorEscolhido(ctx, input.vendedorId)
      if (input.id) {
        const l = await acharLinha(input.id, ctx.empresaId)
        await podeMexer(l, ctx)
        if (l.status === 'aguardando' || l.status === 'aprovado') throw new TRPCError({ code: 'BAD_REQUEST', message: l.status === 'aprovado' ? 'Cadastro já aprovado' : 'Cadastro esperando o financeiro — não dá pra mudar agora' })
        // Troca de vendedor só antes de ir ao SAP (depois o cliente já está na carteira).
        const trocar = escolhido != null && escolhido !== l.vendedorId && !l.cardCode
        await db
          .update(cadastrosClientesSap)
          .set({ dados, ...(trocar ? { vendedorId: escolhido, historico: comHistorico(l, ctx.user.name, 'Escolheu o vendedor', (await nomesUsuarios([escolhido])).get(escolhido) ?? '') } : {}), updatedAt: agoraSqlite() })
          .where(eq(cadastrosClientesSap.id, l.id))
        return { id: l.id }
      }
      if (input.clienteId) {
        const c = await db.query.clientes.findFirst({ where: and(eq(clientes.id, input.clienteId), eq(clientes.empresaId, ctx.empresaId)) })
        if (!c || (!ctx.veTudo && c.vendedorAtualId !== ctx.user.id)) throw new TRPCError({ code: 'FORBIDDEN', message: 'Cliente fora da sua carteira' })
      }
      if (input.propostaId) {
        const { p, codigoL, pre } = await propostaParaCadastro(input.propostaId, ctx)
        if (pre?.cadastroSapId) {
          const ja = await db.query.cadastrosClientesSap.findFirst({ where: eq(cadastrosClientesSap.id, pre.cadastroSapId) })
          if (ja) {
            if (ja.status === 'rascunho' || ja.status === 'devolvido') await db.update(cadastrosClientesSap).set({ dados, updatedAt: agoraSqlite() }).where(eq(cadastrosClientesSap.id, ja.id))
            return { id: ja.id }
          }
        }
        const [nova] = await db
          .insert(cadastrosClientesSap)
          .values({ empresaId: ctx.empresaId, vendedorId: p.vendedorId, clienteId: null, dados, historico: JSON.stringify([{ em: agoraSqlite(), por: ctx.user.name, acao: 'Começou o cadastro', detalhe: `Pré-cadastro ${codigoL ?? ''} da proposta #${p.id} (Fechado)` }]) })
          .returning({ id: cadastrosClientesSap.id })
        if (pre) await db.update(preCadastrosOdin).set({ cadastroSapId: nova.id }).where(eq(preCadastrosOdin.id, pre.id))
        return { id: nova.id }
      }
      const outros = await rascunhosDoDocumento(ctx.empresaId, so(input.dados.pessoa === 'fisica' ? input.dados.cpf : input.dados.cnpj))
      if (outros.length)
        throw new TRPCError({
          code: 'CONFLICT',
          message: `Já existe o rascunho #${outros[0].id} desse ${input.dados.pessoa === 'fisica' ? 'CPF' : 'CNPJ'}${outros[0].vendedor ? ` (de ${outros[0].vendedor})` : ''}. Abra ele na lista "Meus cadastros" em vez de começar outro.`,
        })
      const [nova] = await db
        .insert(cadastrosClientesSap)
        .values({ empresaId: ctx.empresaId, vendedorId: escolhido ?? ctx.user.id, clienteId: input.clienteId ?? null, dados, historico: JSON.stringify([{ em: agoraSqlite(), por: ctx.user.name, acao: 'Começou o cadastro' }]) })
        .returning({ id: cadastrosClientesSap.id })
      return { id: nova.id }
    }),

  excluir: cadastroProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const l = await acharLinha(input.id, ctx.empresaId)
    await podeMexer(l, ctx)
    if (l.status !== 'rascunho' || l.cardCode) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Só dá pra apagar rascunho que ainda não foi ao SAP' })
    await db.delete(cadastrosClientesSap).where(eq(cadastrosClientesSap.id, l.id))
    return { ok: true }
  }),

  // Envia ao SAP (cria inativo) ou reenvia corrigido (devolvido).
  // Toda tentativa de envio que não deu certo fica no histórico e no aviso
  // vermelho do rascunho, com a mensagem que o vendedor viu — antes só a
  // recusa do próprio SAP ficava; "já existe ativo, use Puxar" e "clique de
  // novo em 1 minuto" sumiam (Agatta, REPUXACAO TAVARES, 2026-12-15).
  enviar: cadastroProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    try {
    const l = await acharLinha(input.id, ctx.empresaId)
    await podeMexer(l, ctx)
    if (l.status === 'aguardando' || l.status === 'aprovado') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Já foi enviado' })
    // Piloto do financeiro: regras novas (isento automático, celular e e-mail
    // do financeiro) só pra cadastro de vendedor do piloto.
    const regrasNovas = await noPiloto(l.vendedorId)
    // Regra do isento (lista CLIENTE ISENTO, grupo ISENTO, "Isen.InsEst.") vale pra todos — Isa, 2026-12-07.
    const d = aplicarRegrasIsento(lerDados(l), listaIsentoDe((await listasSap()).listas))
    if (!d.filiais?.length) d.filiais = FILIAIS_SAP.map((f) => f.v) // padrão: as 3 filiais
    const falta = faltando(d, regrasNovas)
    if (falta.length) throw new TRPCError({ code: 'BAD_REQUEST', message: `Falta preencher: ${falta.join(', ')}` })
    if (d.pessoa === 'juridica' && !cnpjValido(d.cnpj)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'CNPJ inválido' })
    if (d.pessoa === 'fisica' && !cpfValido(d.cpf)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'CPF inválido' })
    if (!sapConfigurado()) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'SAP não configurado' })

    // Já está no CRM em outra carteira?
    const campos = camposCliente(d)
    const doc = campos.cnpj ? eq(clientes.cnpj, campos.cnpj) : eq(clientes.cpf, campos.cpf!)
    const noCrm = await db.query.clientes.findFirst({ where: and(eq(clientes.empresaId, l.empresaId), doc, isNull(clientes.deletedAt)) })
    if (noCrm && noCrm.id !== l.clienteId) {
      if (/^C\d{4,}$/i.test(noCrm.codigo) && noCrm.codigo !== l.cardCode) throw new TRPCError({ code: 'CONFLICT', message: `Esse cliente já existe no CRM com código do SAP: ${noCrm.razaoSocial} (${noCrm.codigo}).` })
      if (noCrm.vendedorAtualId && noCrm.vendedorAtualId !== l.vendedorId && !(await adotavel(noCrm))) {
        const dono = (await nomesUsuarios([noCrm.vendedorAtualId])).get(noCrm.vendedorAtualId)
        throw new TRPCError({ code: 'CONFLICT', message: `Esse cliente já está no CRM na carteira de ${dono ?? 'outro vendedor'} (${noCrm.razaoSocial}).` })
      }
    }

    const vendSap = await vendedorSapDe(l.vendedorId)
    const autor = ctx.user.name
    let cardCode = l.cardCode
    let adotado = false
    // Até 2 voltas: se o SAP recusar com "CNPJ already exists", varre os
    // endereços do SAP atrás do cadastro antigo e tenta de novo — aí o
    // procurarNoSap já acha e segue a regra (aproveita inativo / avisa ativo).
    for (let volta = 0; ; volta++) {
    try {
      if (!cardCode) {
        const existe = await procurarNoSap(d)
        // Cliente INATIVO no SAP feito por fora do CRM (ex.: C012797 RAFAEL
        // BONIFACIO, 2026-12-07): em vez de travar, o cadastro aproveita esse
        // código — corrige com os dados da tela e vai pra fila da Isa.
        const outroCadastro = existe ? await db.query.cadastrosClientesSap.findFirst({ where: and(eq(cadastrosClientesSap.cardCode, existe.codigo), sql`${cadastrosClientesSap.id} <> ${l.id}`) }) : undefined
        if (existe && existe.tipo === 'cliente' && !existe.ativo && !outroCadastro) {
          await corrigirClienteSap(existe.codigo, d, vendSap)
          cardCode = existe.codigo
          adotado = true
        } else if (existe) {
          const msg =
            existe.tipo === 'lead'
              ? `${existe.codigo} (${existe.nome}) está como Lead no SAP. Fale com a Isa para transformar em cliente.`
              : !existe.ativo
                ? `${existe.codigo} (${existe.nome}) já foi cadastrado pelo CRM e está esperando a aprovação do financeiro.`
                : `Já existe no SAP e está ativo: ${existe.nome} (${existe.codigo}). Use o botão "Puxar para a minha carteira" (Banco SAP de Cadastros).`
          throw new TRPCError({ code: 'CONFLICT', message: msg })
        } else {
          const formas = (await formasPagamentoDaFilial(ctx.filial).catch(() => [])).map((f) => f.codigo)
          cardCode = await criarClienteSap(d, vendSap, formas)
        }
      } else {
        await corrigirClienteSap(cardCode, d, vendSap)
      }
      break
    } catch (e) {
      if (e instanceof TRPCError) throw e
      if (volta === 0 && !cardCode && /(CNPJ|CPF)[^']*already exists/i.test(erroSap(e))) {
        try {
          if (await varrerEnderecosSap(d, 35_000)) continue
        } catch (b) {
          if (b instanceof BuscaDemorada) throw new TRPCError({ code: 'TIMEOUT', message: b.message })
        }
      }
      // "This CNPJ already exists , 'C012818'": o código citado é o que o SAP
      // ia dar ao cliente novo, não o que já existe (confundiu a Yasmim, que
      // procurou o C012818 no Portal One — era outro cliente criado depois).
      const msg = /(CNPJ|CPF)[^']*already exists/i.test(erroSap(e))
        ? `O SAP já tem esse ${/CPF/i.test(erroSap(e)) ? 'CPF' : 'CNPJ'} em outro cadastro (provavelmente antigo, com outro nome). Não crie outro: fale com a Isa para achar o código. (O código que o SAP mostra na mensagem é o que seria criado, não o que já existe.)`
        : erroSap(e)
      await db.update(cadastrosClientesSap).set({ erroSap: msg, historico: comHistorico(l, autor, 'SAP recusou o envio', msg), updatedAt: agoraSqlite() }).where(eq(cadastrosClientesSap.id, l.id))
      throw new TRPCError({ code: 'BAD_REQUEST', message: `O SAP recusou: ${msg}` })
    }
    }
    const clienteId = await clienteNoCrm(l, d, cardCode, ctx.user.id)
    const reenvio = l.status === 'devolvido'
    await db
      .update(cadastrosClientesSap)
      .set({
        status: 'aguardando',
        dados: JSON.stringify(d),
        cardCode,
        clienteId,
        erroSap: null,
        enviadoEm: agoraSqlite(),
        historico: comHistorico(l, autor, reenvio ? 'Corrigiu e reenviou ao SAP' : 'Enviou ao SAP', `${cardCode} ${adotado ? 'já existia inativo no SAP (feito fora do CRM) — atualizado com este cadastro' : 'criado inativo'} — esperando aprovação do financeiro${vendSap == null ? ' · vendedor sem ligação com o SAP (o financeiro escolhe o vendedor no SAP)' : ''}`),
        updatedAt: agoraSqlite(),
      })
      .where(eq(cadastrosClientesSap.id, l.id))
    // Veio da proposta (Odin Compressores): a proposta fica com o código do SAP.
    const pre = await db.query.preCadastrosOdin.findFirst({ where: eq(preCadastrosOdin.cadastroSapId, l.id) })
    if (pre?.propostaId) await db.update(propostas).set({ codSap: cardCode, updatedAt: agoraSqlite() }).where(and(eq(propostas.id, pre.propostaId), eq(propostas.empresaId, l.empresaId)))
    for (const uid of await aprovadores())
      if (uid !== ctx.user.id) await avisar(uid, null, reenvio ? 'Cadastro corrigido para aprovar' : 'Cadastro de cliente para aprovar', `${ctx.user.name} ${reenvio ? 'corrigiu' : 'cadastrou'} ${d.nome.toUpperCase()} (${cardCode}). Confira em Aprovação de cadastros.`, 'cadastro_para_aprovar')
    return { cardCode, clienteId }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!msg.startsWith('O SAP recusou:')) {
        const l = await db.query.cadastrosClientesSap.findFirst({ where: and(eq(cadastrosClientesSap.id, input.id), eq(cadastrosClientesSap.empresaId, ctx.empresaId)) }).catch(() => undefined)
        if (l && (l.status === 'rascunho' || l.status === 'devolvido'))
          await db
            .update(cadastrosClientesSap)
            .set({ erroSap: msg.slice(0, 600), historico: comHistorico(l, ctx.user.name, 'Tentou enviar — não foi', msg.slice(0, 600)), updatedAt: agoraSqlite() })
            .where(eq(cadastrosClientesSap.id, l.id))
            .catch(() => {})
      }
      throw e
    }
  }),

  // ── Financeiro (Izabelly) ──────────────────────────────────────────────
  fila: aprovadorProcedure.input(z.object({ ver: z.enum(['aguardando', 'todos']).default('aguardando') })).query(async ({ input }) => {
    const ls = await db
      .select()
      .from(cadastrosClientesSap)
      .where(input.ver === 'aguardando' ? eq(cadastrosClientesSap.status, 'aguardando') : inArray(cadastrosClientesSap.status, ['aguardando', 'devolvido', 'aprovado']))
      .orderBy(input.ver === 'aguardando' ? cadastrosClientesSap.enviadoEm : desc(cadastrosClientesSap.updatedAt))
      .limit(300)
    const nomes = await nomesUsuarios(ls.map((l) => l.vendedorId))
    const emps = await db.select({ id: empresas.id, nome: empresas.nome }).from(empresas)
    const empNome = new Map(emps.map((e) => [e.id, e.nome]))
    return ls.map((l) => resumo(l, nomes, empNome))
  }),

  detalheAprovacao: aprovadorProcedure.input(z.object({ id: z.number().int() })).query(async ({ input }) => {
    const l = await acharLinha(input.id)
    const emp = await db.query.empresas.findFirst({ where: eq(empresas.id, l.empresaId), columns: { nome: true } })
    const empSlug = await db.query.empresas.findFirst({ where: eq(empresas.id, l.empresaId), columns: { slug: true } })
    const filialPadrao = filialDaEmpresa(empSlug?.slug ?? '')
    const formas = await formasPagamentoDaFilial(filialPadrao ?? 3).catch(() => [])
    return {
      ...resumo(l, await nomesUsuarios([l.vendedorId])),
      empresa: emp?.nome ?? null,
      filialPadrao,
      dados: lerDados(l),
      historico: lerHistorico(l),
      opcoes: { ...OPCOES, ...(await listasSap()), ...(await opcoesSap()), formas },
    }
  }),

  aprovar: aprovadorProcedure
    .input(
      z.object({
        id: z.number().int(),
        ajustes: z.object({
          grupoTributario: z.string().optional(),
          indicadorIE: z.string().optional(),
          indicadorConsumidor: z.string().optional(),
          grupoCliente: z.number().int().optional(),
          prazoCodigo: z.number().int().optional(),
          listaPreco: z.number().int().optional(),
          limiteCredito: z.number().min(0).max(100_000_000).optional(),
          filiais: z.array(z.number().int()).optional(),
        }),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const l = await acharLinha(input.id)
      if (l.status !== 'aguardando' || !l.cardCode) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse cadastro não está esperando aprovação' })
      const d = lerDados(l)
      const a = input.ajustes
      const mudou: string[] = []
      if (a.grupoTributario && a.grupoTributario !== d.grupoTributario) mudou.push('grupo tributário')
      if (a.indicadorIE && a.indicadorIE !== d.indicadorIE) mudou.push('indicador da IE')
      if (a.indicadorConsumidor && a.indicadorConsumidor !== d.indicadorConsumidor) mudou.push('indicador de consumidor')
      if (a.grupoCliente && a.grupoCliente !== d.grupoCliente) mudou.push('grupo do cliente')
      if (a.prazoCodigo != null && a.prazoCodigo !== d.prazoCodigo) mudou.push('condição de pagamento')
      if (a.listaPreco && a.listaPreco !== d.listaPreco) mudou.push('lista de preço')
      if (a.limiteCredito != null && a.limiteCredito !== (d.limiteCredito ?? 0)) mudou.push('limite de crédito')
      if (a.filiais && [...a.filiais].sort().join() !== [...(d.filiais ?? [])].sort().join()) mudou.push('filiais')
      try {
        await aprovarClienteSap(l.cardCode, a)
      } catch (e) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: `O SAP recusou: ${erroSap(e)}` })
      }
      const novos: DadosCadastro = {
        ...d,
        ...(a.grupoTributario ? { grupoTributario: a.grupoTributario } : {}),
        ...(a.indicadorIE ? { indicadorIE: a.indicadorIE } : {}),
        ...(a.indicadorConsumidor ? { indicadorConsumidor: a.indicadorConsumidor } : {}),
        ...(a.grupoCliente ? { grupoCliente: a.grupoCliente } : {}),
        ...(a.prazoCodigo != null ? { prazoCodigo: a.prazoCodigo } : {}),
        ...(a.listaPreco ? { listaPreco: a.listaPreco } : {}),
        ...(a.limiteCredito != null ? { limiteCredito: a.limiteCredito } : {}),
        ...(a.filiais?.length ? { filiais: a.filiais } : {}),
      }
      await db
        .update(cadastrosClientesSap)
        .set({
          status: 'aprovado',
          dados: JSON.stringify(novos),
          aprovadoEm: agoraSqlite(),
          aprovadoPorId: ctx.user.id,
          motivoDevolucao: null,
          historico: comHistorico(l, ctx.user.name, 'Aprovou — cliente ativo no SAP', mudou.length ? `Ajustou: ${mudou.join(', ')}` : undefined),
          updatedAt: agoraSqlite(),
        })
        .where(eq(cadastrosClientesSap.id, l.id))
      if (l.clienteId) await db.update(clientes).set({ statusFiscal: statusFiscalDe(novos), updatedAt: agoraSqlite() }).where(eq(clientes.id, l.clienteId))
      // Isento quem decide é o SAP (regra Grupo ISENTO + não contribuinte + consumidor final, fora SC).
      await atualizarIsentoDoCliente(l.cardCode, ctx.user.id).catch((e) => console.error('[sap-isentos] cadastro aprovado:', e instanceof Error ? e.message : e))
      if (l.vendedorId) await avisar(l.vendedorId, l.clienteId, 'Cadastro aprovado ✅', `${d.nome.toUpperCase()} (${l.cardCode}) foi aprovado por ${ctx.user.name} — já pode vender.`, 'cadastro_aprovado')
      return { ok: true }
    }),

  devolver: aprovadorProcedure.input(z.object({ id: z.number().int(), motivo: z.string().trim().min(3, 'Escreva o que precisa corrigir') })).mutation(async ({ ctx, input }) => {
    const l = await acharLinha(input.id)
    if (l.status !== 'aguardando') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse cadastro não está esperando aprovação' })
    await db
      .update(cadastrosClientesSap)
      .set({ status: 'devolvido', motivoDevolucao: input.motivo, historico: comHistorico(l, ctx.user.name, 'Devolveu ao vendedor', input.motivo), updatedAt: agoraSqlite() })
      .where(eq(cadastrosClientesSap.id, l.id))
    const d = lerDados(l)
    // Odin Compressores corrige pela proposta (botão "Corrigir cadastro"), não pela tela de Cadastro de clientes.
    const slugEmp = (await db.query.empresas.findFirst({ where: eq(empresas.id, l.empresaId), columns: { slug: true } }))?.slug
    const onde = slugEmp === 'odin-compressores' ? 'Corrija na proposta (botão Corrigir cadastro) e reenvie.' : 'Corrija em Cadastro de clientes e reenvie.'
    if (l.vendedorId) await avisar(l.vendedorId, l.clienteId, 'Cadastro devolvido pelo financeiro', `${d.nome.toUpperCase()} (${l.cardCode}): ${input.motivo}. ${onde}`, 'cadastro_devolvido')
    return { ok: true }
  }),

  // "Já ativei no SAP": confere na hora, sem esperar a rodada de 10 min.
  conferirNoSap: aprovadorProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ input }) => {
    const l = await acharLinha(input.id)
    if (l.status !== 'aguardando' || !l.cardCode) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esse cadastro não está esperando aprovação' })
    if (!sapConfigurado()) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'SAP não configurado' })
    const n = await verificarCadastrosAprovadosNoSap([l.id])
    return { aprovado: n > 0, cardCode: l.cardCode }
  }),

  // Cada envio ao SAP (1º ou reenvio depois de devolvido) é uma análise do
  // financeiro: do envio até aprovar/devolver. Sem resposta = esperando até agora.
  tempoAprovacao: protectedProcedure
    .input(z.object({ dataDe: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), dataAte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(async ({ ctx, input }) => {
      if (!ctx.user.superAdmin && !(await temFeature(ctx.user.id, FEATURE_TEMPO_CREDITO))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Relatório restrito' })
      const ls = await db.select().from(cadastrosClientesSap).where(inArray(cadastrosClientesSap.status, ['aguardando', 'devolvido', 'aprovado']))
      const nomes = await nomesUsuarios(ls.map((l) => l.vendedorId))
      const emps = new Map((await db.select({ id: empresas.id, nome: empresas.nome }).from(empresas)).map((e) => [e.id, e.nome]))
      const agora = new Date().toISOString()
      const minutos = (de: string, ate: string) => Math.round(businessHoursElapsedMs(toUtcISO(de), ate) / 60000)
      type Item = {
        chave: string
        cadastroId: number
        cliente: string
        cardCode: string | null
        vendedor: string
        empresa: string
        enviadoEm: string
        respondidoEm: string | null
        resultado: 'aprovado' | 'devolvido' | 'esperando'
        quem: string | null
        motivo: string | null
        minutos: number
        noPrazo: boolean
        reenvio: boolean
      }
      const itens: Item[] = []
      const totais: { cadastroId: number; cliente: string; vendedor: string; minutos: number; devolucoes: number }[] = []
      for (const l of ls) {
        const d = lerDados(l)
        const h = lerHistorico(l)
        let envio: { em: string; reenvio: boolean } | null = null
        let primeiroEnvio: string | null = null
        let devolucoes = 0
        let n = 0
        const fecha = (em: string | null, resultado: Item['resultado'], quem: string | null, motivo: string | null) => {
          if (!envio) return
          const min = minutos(envio.em, em ? toUtcISO(em) : agora)
          itens.push({
            chave: `${l.id}-${n++}`,
            cadastroId: l.id,
            cliente: d.nome.toUpperCase(),
            cardCode: l.cardCode,
            vendedor: l.vendedorId ? nomes.get(l.vendedorId) ?? '—' : '—',
            empresa: emps.get(l.empresaId) ?? '—',
            enviadoEm: envio.em,
            respondidoEm: em,
            resultado,
            quem,
            motivo,
            minutos: min,
            noPrazo: min <= PRAZO_APROVACAO_CADASTRO_MIN,
            reenvio: envio.reenvio,
          })
          envio = null
        }
        for (const x of h) {
          if (x.acao === 'Enviou ao SAP' || x.acao === 'Corrigiu e reenviou ao SAP') {
            envio = { em: x.em, reenvio: x.acao !== 'Enviou ao SAP' }
            primeiroEnvio ??= x.em
          } else if (x.acao.startsWith('Aprov')) {
            fecha(x.em, 'aprovado', x.por === 'SAP' ? 'Aprovado no SAP' : x.por, null)
            if (primeiroEnvio) totais.push({ cadastroId: l.id, cliente: d.nome.toUpperCase(), vendedor: l.vendedorId ? nomes.get(l.vendedorId) ?? '—' : '—', minutos: minutos(primeiroEnvio, toUtcISO(x.em)), devolucoes })
          } else if (x.acao === 'Devolveu ao vendedor') {
            devolucoes++
            fecha(x.em, 'devolvido', x.por, x.detalhe ?? null)
          }
        }
        if (envio && l.status === 'aguardando') fecha(null, 'esperando', null, null)
      }
      const dentro = (em: string) => {
        const dia = toLocalDateKey(toUtcISO(em))
        return dia >= input.dataDe && dia <= input.dataAte
      }
      const doPeriodo = itens.filter((i) => i.resultado === 'esperando' || dentro(i.enviadoEm)).sort((a, b) => b.enviadoEm.localeCompare(a.enviadoEm))
      type G = { analises: number; soma: number; noPrazo: number; maior: number; aprovados: number; devolvidos: number }
      const novoG = (): G => ({ analises: 0, soma: 0, noPrazo: 0, maior: 0, aprovados: 0, devolvidos: 0 })
      const add = (g: G, i: Item) => {
        g.analises++
        g.soma += i.minutos
        if (i.noPrazo) g.noPrazo++
        if (i.minutos > g.maior) g.maior = i.minutos
        if (i.resultado === 'aprovado') g.aprovados++
        else g.devolvidos++
      }
      const fim = (g: G) => ({
        analises: g.analises,
        aprovados: g.aprovados,
        devolvidos: g.devolvidos,
        mediaMin: g.analises ? Math.round(g.soma / g.analises) : null,
        noPrazo: g.noPrazo,
        foraPrazo: g.analises - g.noPrazo,
        pctNoPrazo: g.analises ? Math.round((g.noPrazo / g.analises) * 1000) / 10 : null,
        maiorMin: g.maior,
      })
      const geral = novoG()
      const porQuem = new Map<string, G>()
      const porMes = new Map<string, G>()
      const porVendedor = new Map<string, G>()
      for (const i of doPeriodo) {
        if (i.resultado === 'esperando') continue
        add(geral, i)
        for (const [mapa, k] of [
          [porQuem, i.quem ?? '—'],
          [porMes, toLocalDateKey(toUtcISO(i.enviadoEm)).slice(0, 7)],
          [porVendedor, `${i.vendedor} · ${i.empresa}`],
        ] as const) {
          const g = mapa.get(k) ?? novoG()
          add(g, i)
          mapa.set(k, g)
        }
      }
      const esperando = doPeriodo.filter((i) => i.resultado === 'esperando')
      const totaisPeriodo = totais.filter((t) => itens.some((i) => i.cadastroId === t.cadastroId && i.resultado === 'aprovado' && i.respondidoEm && dentro(i.respondidoEm)))
      return {
        prazoMin: PRAZO_APROVACAO_CADASTRO_MIN,
        geral: {
          ...fim(geral),
          esperando: esperando.length,
          esperandoForaPrazo: esperando.filter((i) => !i.noPrazo).length,
          mediaAteAprovarMin: totaisPeriodo.length ? Math.round(totaisPeriodo.reduce((s, t) => s + t.minutos, 0) / totaisPeriodo.length) : null,
          aprovadosDePrimeira: totaisPeriodo.filter((t) => t.devolucoes === 0).length,
          aprovadosTotal: totaisPeriodo.length,
        },
        itens: doPeriodo,
        porQuem: [...porQuem.entries()].map(([quem, g]) => ({ quem, ...fim(g) })).sort((a, b) => b.analises - a.analises),
        porMes: [...porMes.entries()].map(([mes, g]) => ({ mes, ...fim(g) })).sort((a, b) => b.mes.localeCompare(a.mes)),
        porVendedor: [...porVendedor.entries()].map(([vendedor, g]) => ({ vendedor, ...fim(g) })).sort((a, b) => b.analises - a.analises),
      }
    }),

  // Quantos esperando (selo no menu do financeiro).
  pendentes: aprovadorProcedure.query(async () => {
    const ls = await db.select({ id: cadastrosClientesSap.id }).from(cadastrosClientesSap).where(eq(cadastrosClientesSap.status, 'aguardando'))
    return ls.length
  }),
})

// Cadastro do cliente ainda não aprovado? (trava enviar cotação/gerar pedido)
export async function cadastroPendente(clienteId: number): Promise<{ status: string; cardCode: string | null } | null> {
  const l = await db.query.cadastrosClientesSap.findFirst({
    where: and(eq(cadastrosClientesSap.clienteId, clienteId), or(eq(cadastrosClientesSap.status, 'aguardando'), eq(cadastrosClientesSap.status, 'devolvido'))),
    columns: { status: true, cardCode: true },
  })
  return l ?? null
}

// Rodada (10 min): a Izabelly ativou direto no SAP → marca aprovado e avisa.
// A aprovação de verdade é no SAP (João, 2026-11-12): a Izabelly ativa lá e
// o CRM só percebe. No CRM ela apenas devolve (ou confere na hora).
export async function verificarCadastrosAprovadosNoSap(ids?: number[]): Promise<number> {
  if (!sapConfigurado()) return 0
  const ls = await db
    .select()
    .from(cadastrosClientesSap)
    .where(and(eq(cadastrosClientesSap.status, 'aguardando'), ids?.length ? inArray(cadastrosClientesSap.id, ids) : undefined))
  const comCodigo = ls.filter((l) => l.cardCode)
  if (!comCodigo.length) return 0
  const ativos = await comSessaoSap((sap) => situacaoNoSap(sap, comCodigo.map((l) => l.cardCode!)))
  let n = 0
  for (const l of comCodigo) {
    if (!ativos.get(l.cardCode!)) continue
    await db
      .update(cadastrosClientesSap)
      .set({ status: 'aprovado', aprovadoEm: agoraSqlite(), historico: comHistorico(l, 'SAP', 'Aprovado direto no SAP (cliente ficou ativo)'), updatedAt: agoraSqlite() })
      .where(eq(cadastrosClientesSap.id, l.id))
    const d = lerDados(l)
    if (l.vendedorId) await avisar(l.vendedorId, l.clienteId, 'Cadastro aprovado ✅', `${d.nome.toUpperCase()} (${l.cardCode}) foi aprovado no SAP — já pode vender.`, 'cadastro_aprovado')
    n++
  }
  return n
}
