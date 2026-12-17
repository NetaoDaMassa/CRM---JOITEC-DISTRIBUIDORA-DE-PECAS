import { primeiroDiaMesString } from '../lib/utils'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Paperclip } from 'lucide-react'
import toast from 'react-hot-toast'
import type { inferRouterOutputs } from '@trpc/server'
import type { AppRouter } from '@server/router/index'
import { trpc } from '../lib/trpc'
import { timeAgo, hojeBrString } from '../lib/utils'
import { formatarMoeda as formatarMoedaBr } from '../lib/moeda'
import PainelDoDia from './PainelDoDia'
import PedidoCarteiraAcoes, { TIPO_PEDIDO_CARTEIRA_LABEL } from './PedidoCarteiraAcoes'
import type { FiltroPainel } from './PainelDoDia'
import { parseValorBr, formatarValorInput } from '../lib/valorBr'
import { useAuth } from '../contexts/AuthContext'
import Modal from './ui/Modal'
import Button from './ui/Button'
import Select from './ui/Select'
import { Input, Textarea } from './ui/Input'
import ContatoButtons, { WhatsappButton } from './ui/ContatoButtons'
import { Badge } from './ui/Badge'
import EmailButton from './ui/EmailButton'
import TelefonesExtras from './ui/TelefonesExtras'
import EmailsExtras from './ui/EmailsExtras'
import { NovoCompromissoModal } from './CalendarBoard'
import CampoOrigemMarketing, { type OrigemMarketingTipo } from './CampoOrigemMarketing'
import HistoricoCliente from './HistoricoCliente'
import BotaoServico from './servicos/BotaoServico'
import HistoricoComprasCard from './HistoricoComprasCard'
import SeloWhatsappNovo, { useMensagensNovasWhatsapp } from './SeloWhatsappNovo'
import Observacoes, { SeloSemObservacao, useObservacoesNoMes } from './Observacoes'
import ConversaWhatsappLead from './ConversaWhatsappLead'
import InadimplenciaCliente from './InadimplenciaCliente'
import JornadaPedidosCliente from './JornadaPedidosCliente'
import HistoricoCotacoesSapCliente from './HistoricoCotacoesSapCliente'
import GarantiasCliente from './GarantiasCliente'
import ConversarSobreIssoButton from './chat/ConversarSobreIssoButton'
import LegendaIcones from './LegendaIcones'
import { BotaoClientesParados } from './ClientesParados'
import { AvatarIniciais, dispararConfete } from './ui/Visual'
import ColunaAgendamentosPecas from './agendamentos/ColunaAgendamentosPecas'
import GravacaoLigacao from './ui/GravacaoLigacao'
import NotaSapBotoes from './NotaSapBotoes'
import MotivoPerdaCampos, { MOTIVO_PERDA_VAZIO, MotivoPerdaTravado, erroDoMotivo, type MotivoPerdaValor } from './MotivoPerdaCampos'
import { LigacaoWhatsappButton, NaoFoiConversaButton } from './LigacaoWhatsapp'
import ColunaPosVendaLoja, { ModalCadastrarMaquina } from './posVendaLoja/ColunaPosVendaLoja'

// Design novo (teste): cor de cada etapa no topo da coluna e faixa de
// urgência na lateral do card (verde/amarelo/vermelho pelos dias sem contato).
const COR_ETAPA: Record<string, string> = {
  novo: '#8fa8bf',
  abordagem: '#2f9fd8',
  interessado: '#8b5cf6',
  negociacao: '#e8a33a',
  fechado: '#22a861',
  faturamento: '#0ea5a4',
  perdido: '#e5534b',
  sem_contato: '#6580a0',
}
function corFaixaUrgencia(dias: number | null): string {
  if (dias === null) return '#6580a0'
  if (dias >= 7) return '#e5534b'
  if (dias >= 3) return '#e8a33a'
  return '#22a861'
}

// Explicação da faixa ao passar o mouse no card (mesmas faixas acima e da
// Legenda).
function textoFaixaUrgencia(dias: number | null): string {
  if (dias === null) return 'Faixa cinza: nunca teve contato registrado'
  if (dias >= 7) return `Faixa vermelha: ${dias} dias sem contato (7 ou mais) — retomar`
  if (dias >= 3) return `Faixa amarela: ${dias} dias sem contato (3 a 6)`
  return 'Faixa verde: contato há menos de 3 dias'
}

const ETAPAS = [
  { value: 'novo', label: 'Novo' },
  { value: 'abordagem', label: 'Abordagem' },
  { value: 'interessado', label: 'Interessado' },
  { value: 'negociacao', label: 'Negociação' },
  { value: 'fechado', label: 'Fechado' },
  // Só existe pra Compretec Loja Física — filtrada via `mostrarFaturamento`
  // (FunilBoard/CardModal), nunca aparece nos boards de outra empresa.
  { value: 'faturamento', label: 'Faturamento' },
  { value: 'perdido', label: 'Perdido' },
  { value: 'sem_contato', label: 'Sem contato' },
  { value: 'consumidor_final', label: 'Consumidor Final / Repassado' },
  // Etapa simples, só pra Compretec Loja Física — filtrada via
  // `mostrarConsumidorFinalLoja`, nunca aparece nos boards de outra
  // empresa. Diferente de 'consumidor_final' acima (que exige empresa de
  // repasse): aqui é só "visualizei/processei esse consumidor final",
  // sem pedir nada.
  { value: 'consumidor_final_loja', label: 'Consumidor Final' },
  // Estacionamento exclusivo da Odin Tubos e Conexões — filtrada via
  // `mostrarOutrasLinhas`, nunca aparece nos boards de outra empresa. Cliente
  // específico de PPR Verde/outra linha que a empresa ainda não trabalha,
  // mas vale manter na carteira (não volta pra "novo" no reset mensal).
  { value: 'outras_linhas_ppr_verde', label: 'Outras Linhas / PPR Verde' },
] as const

// Compretec Loja Física não usa "Sem contato" nem "Consumidor Final /
// Repassado" (João, 2026-12-02). Card que já estiver numa delas continua
// aparecendo (coluna só some vazia) pra dar pra tirar de lá.
const ETAPAS_FORA_LOJA_FISICA: string[] = ['sem_contato', 'consumidor_final']

const ETAPA_LABEL: Record<string, string> = Object.fromEntries(ETAPAS.map((e) => [e.value, e.label]))

const FORMAS_PAGAMENTO = [
  { value: 'Dinheiro', label: 'Dinheiro' },
  // João, 2026-12-02: Pix direto no CNPJ precisa de comprovante; Pix na
  // maquininha sai no cupom fiscal e NÃO exige comprovante.
  { value: 'Pix', label: 'Pix direto no CNPJ (anexar comprovante)' },
  { value: 'Pix Maquininha', label: 'Pix na maquininha (cupom fiscal)' },
  { value: 'Cartão Crédito', label: 'Cartão Crédito' },
  { value: 'Cartão Débito', label: 'Cartão Débito' },
  { value: 'Boleto', label: 'Boleto' },
  { value: 'Outro', label: 'Outro' },
]

// Compretec Loja Física (João, 2026-12-01): venda no Pix só salva com o
// comprovante — vai direto pra Rubia conferir em Adiantamento PIX.
type ArquivoPixNovo = { path: string; nome: string | null }
// Cliente esperando no balcão (João, 2026-12-03): sobe pro topo da conferência do financeiro.
// Só na Compretec Loja Física (João, 2026-12-17).
function CheckBalcao({ marcado, onChange, texto }: { marcado: boolean; onChange: (v: boolean) => void; texto: string }) {
  const { empresaAtivaId } = useAuth()
  const { data: empresas } = trpc.empresas.list.useQuery()
  if (empresas?.find((e) => e.id === empresaAtivaId)?.slug !== 'compretec-loja-fisica') return null
  return (
    <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 text-[11px] ${marcado ? 'border-orange-400 bg-orange-500/20 text-orange-100' : 'border-dark-600 text-dark-200 hover:border-orange-400/60'}`}>
      <input type="checkbox" className="mt-0.5 accent-orange-500" checked={marcado} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <b>🏪 Cliente esperando no balcão</b> — {texto}
      </span>
    </label>
  )
}

function ComprovantePixFechamento({ valor, onChange, balcao, onBalcao }: { valor: ArquivoPixNovo[]; onChange: (v: ArquivoPixNovo[]) => void; balcao: boolean; onBalcao: (v: boolean) => void }) {
  const [enviando, setEnviando] = useState(false)
  const enviar = async (lista: FileList | null) => {
    const files = lista ? Array.from(lista) : []
    if (!files.length) return
    setEnviando(true)
    try {
      const novos: ArquivoPixNovo[] = []
      for (const f of files) {
        const form = new FormData()
        form.append('file', f)
        const r = await fetch('/upload/lead-attachment', { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('odin_token')}` }, body: form })
        if (!r.ok) throw new Error(`Falha ao enviar ${f.name}`)
        const j = (await r.json()) as { path: string; originalName?: string }
        novos.push({ path: j.path, nome: j.originalName || f.name })
      }
      onChange([...valor, ...novos].slice(0, 15))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }
  return (
    <div className={`rounded-lg border px-2.5 py-2 space-y-1.5 ${valor.length ? 'border-amber-500/60 bg-amber-900/20' : 'border-red-500/70 bg-red-900/25'}`}>
      <p className={`text-xs font-bold ${valor.length ? 'text-amber-100' : 'text-red-200'}`}>🧾 Comprovante do PIX (direto no CNPJ) — obrigatório</p>
      {valor.map((a) => (
        <p key={a.path} className="flex items-center gap-1.5 text-[11px] text-dark-100">
          📎 <span className="truncate">{a.nome ?? 'comprovante'}</span>
          <button type="button" className="text-dark-400 hover:text-red-400" onClick={() => onChange(valor.filter((x) => x.path !== a.path))}>✕</button>
        </p>
      ))}
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-dark-900 hover:bg-amber-400">
        {enviando ? 'Enviando…' : valor.length ? '+ outro arquivo' : '📎 Anexar comprovante do PIX'}
        <input type="file" multiple accept="image/*,application/pdf" className="hidden" disabled={enviando} onChange={(e) => (enviar(e.target.files), (e.target.value = ''))} />
      </label>
      <CheckBalcao marcado={balcao} onChange={onBalcao} texto="apita um alarme pro financeiro conferir este PIX na hora." />
      <p className="text-[10px] text-dark-400">Vai para a Rubia conferir em Adiantamento PIX. Sem conferir, a venda não é faturada. Foi Pix na maquininha? Troque a forma de pagamento para "Pix na maquininha" — aí não precisa de comprovante.</p>
    </div>
  )
}

// Coluna "Consumidor Final" (venda de balcão da Compretec Loja Física): cada
// venda rápida vira um card ali, sem contato nenhum — o que importa é o DIA
// da venda. A coluna fica em ordem de data (mais recente em cima) e separada
// por dia com a soma, pra dar pra ver o que foi vendido em cada dia (pedido
// do João, 2026-10-26).
const ETAPA_VENDA_BALCAO = 'consumidor_final_loja'

function dataVendaCard(card: Card): string {
  return card.vendas[0]?.dataFechamento ?? card.dataEntradaEtapa
}

const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

function rotuloDiaVenda(dia: string): string {
  const hoje = hojeBrString()
  const ontem = new Date(`${hoje}T12:00:00Z`)
  ontem.setUTCDate(ontem.getUTCDate() - 1)
  const ddmm = `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
  if (dia === hoje) return `Hoje · ${ddmm}`
  if (dia === ontem.toISOString().slice(0, 10)) return `Ontem · ${ddmm}`
  return `${DIAS_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]} · ${ddmm}`
}

// Quantos contatos foram registrados desde que o card entrou na etapa atual
// (não é o total do mês) — é o número que importa pra decidir se já é hora
// de insistir mais ou mover o cliente pra negociação/perdido.
export function tentativasNaEtapaAtual(card: Card): number {
  return card.contatos.filter((c) => c.dataHora >= card.dataEntradaEtapa).length
}

const TIPO_LABEL: Record<string, string> = { ligacao: 'Ligação', whatsapp: 'WhatsApp', email: 'E-mail', visita: 'Visita' }
const TIPO_ICONE: Record<string, string> = { ligacao: '📞', whatsapp: '💬', email: '📧', visita: '🚗' }
const RESULTADO_LABEL: Record<string, string> = {
  respondeu: 'Respondeu',
  nao_respondeu: 'Não respondeu',
  numero_errado: 'Número errado',
  caixa_postal: 'Caixa postal',
  confirmado: 'Confirmado',
}
const ORIGEM_LABEL: Record<string, string> = {
  manual: 'Manual',
  whatsapp_automatico: 'Automático',
  ligacao_automatica: 'Automático',
  beemotik: 'Beemotik',
}

// Consumidor Final / Revenda — só Odin Compressores usa. Pedido do João, 2026-10-13.
const CLASSIFICACAO_LABEL: Record<string, string> = { revenda: 'Revenda', consumidor_final: 'Consumidor Final' }
const CLASSIFICACAO_COR: Record<string, string> = {
  revenda: 'text-purple-300 bg-purple-900/20 border-purple-700/40',
  consumidor_final: 'text-cyan-300 bg-cyan-900/20 border-cyan-700/40',
}

const STATUS_COTACAO_SAP: Record<string, string> = { aberto: 'aberta', fechado: 'fechada', cancelado: 'cancelada' }
const STATUS_COTACAO_CRM: Record<string, string> = {
  rascunho: 'rascunho',
  aguardando_aprovacao: 'aguardando aprovação',
  aprovada: 'pronta p/ enviar',
  enviada: 'enviada',
  ganha: 'cliente aprovou',
  perdida: 'perdida',
  cancelada: 'cancelada',
}

function formatarMoeda(v: number | null): string {
  return formatarMoedaBr(v, { vazio: '' })
}

// "Consumidor Final - 10210" — só vendas de balcão (venda rápida) têm
// número de pedido; usa a venda mais recente do card, igual BadgeFaturamento.
function nomeComPedido(card: Card): string {
  const numeroPedido = card.vendas[card.vendas.length - 1]?.numeroPedido
  return numeroPedido ? `${card.razaoSocial} - ${numeroPedido}` : card.razaoSocial
}

// Adiantamento PIX (financeiro, 2026-11-13): 2 = venda à vista/entrada sem
// comprovante, 1 = à vista/entrada com comprovante, 0 = não é PIX. No
// Fechado os PIX vão pra cima, os sem comprovante primeiro.
function pesoChegada(card: Card): number {
  return card.chegouNaCarteira && !card.chegouNaCarteira.contatado ? 1 : 0
}

const CHEGADA_ROTULO: Record<string, { texto: string; titulo: string }> = {
  transferido: { texto: '↪ TRANSFERIDO DE OUTRO VENDEDOR', titulo: 'Este cliente era de outro vendedor e foi transferido para esta carteira' },
  novo: { texto: '✨ CLIENTE NOVO NA CARTEIRA', titulo: 'Cliente novo, cadastrado agora' },
  banco: { texto: '📥 VEIO DO BANCO DE CLIENTES', titulo: 'O gestor passou este cliente do banco de clientes para esta carteira' },
  aprovado: { texto: '✅ CADASTRO APROVADO PELO FINANCEIRO', titulo: 'O financeiro aprovou o cadastro deste cliente no SAP' },
}

export function EtiquetaChegada({ chegada }: { chegada: NonNullable<Card['chegouNaCarteira']> }) {
  const r = CHEGADA_ROTULO[chegada.motivo] ?? CHEGADA_ROTULO.transferido
  const dia = `${chegada.em.slice(8, 10)}/${chegada.em.slice(5, 7)}`
  return (
    <p
      className={`text-[11px] font-bold rounded-lg px-2 py-1 mb-2 border text-fuchsia-100 bg-fuchsia-900/40 border-fuchsia-500/80 ${chegada.contatado ? '' : 'animate-pulse'}`}
      title={`${r.titulo} em ${dia}. Ainda sem contato — fica no topo e a etiqueta sai sozinha no primeiro contato.`}
    >
      {r.texto} · {dia}
    </p>
  )
}

// Coleta que a vendedora precisa agendar (2) atrasada / (1) NF saiu sem agendamento.
// Só vem `podeAgendar` onde quem agenda é o vendedor (hoje Odin Tubos).
function pesoColeta(j: { podeAgendar?: boolean; etapa: string; coletaAgendada?: string | null } | undefined): number {
  if (!j?.podeAgendar) return 0
  if (j.etapa !== 'coleta') return 1
  return j.coletaAgendada && Date.parse(`${j.coletaAgendada}:00-03:00`) < Date.now() ? 2 : 0
}

function pesoPix(card: Card): number {
  if (card.vendas.some((v) => v.pix?.status === 'aguardando')) return 2
  if (card.vendas.some((v) => v.pix)) return 1
  return 0
}

// parseValorBr/formatarValorInput moraram aqui até 2026-09-11 — extraídos
// pra lib/valorBr.ts pra serem reaproveitados em Boletos/Caixa/Cobrança/
// Negociações/Cliente, que reinventavam sua própria conversão (quebrada).

const COMPROMISSO_ICONE: Record<string, string> = { ligacao: '📞', visita: '🚗', reuniao: '🤝', outro: '📌' }

// Badge do próximo compromisso agendado, direto no card do Kanban — texto
// curto de propósito (card já é bem carregado de informação) e a cor muda
// sozinha conforme a urgência real: atrasado (passou da hora e ninguém
// marcou como feito) chama mais atenção que "ainda vai acontecer".
function formatarProximoCompromisso(dataHora: string): { texto: string; atrasado: boolean; hoje: boolean } {
  const data = new Date(dataHora.replace(' ', 'T') + 'Z')
  const agora = new Date()
  const atrasado = data.getTime() < agora.getTime()
  const hora = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const dataCurta = data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  const mesmoDia = data.toDateString() === agora.toDateString()
  const amanha = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1)
  const ehAmanha = data.toDateString() === amanha.toDateString()

  let texto: string
  if (atrasado) texto = `Atrasado · ${dataCurta} ${hora}`
  else if (mesmoDia) texto = `Hoje ${hora}`
  else if (ehAmanha) texto = `Amanhã ${hora}`
  else texto = `${dataCurta} · ${hora}`

  return { texto, atrasado, hoje: mesmoDia && !atrasado }
}

function pluralizar(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`
}

// Cor do "dias sem contato" segue o mesmo critério de urgência do alerta
// automático (bloco 8) — vermelho quando já passou do limite configurável,
// mas usa faixas fixas aqui pro card não precisar buscar a configuração.
export function corUrgencia(dias: number | null): string {
  if (dias === null) return 'text-dark-500'
  if (dias >= 7) return 'text-red-400'
  if (dias >= 3) return 'text-amber-400'
  return 'text-green-400'
}

const ETAPAS_ABERTAS_SUGESTAO = ['novo', 'abordagem', 'interessado', 'negociacao', 'sem_contato']

// Etapas pra onde dá pra reabrir um pedido cancelado a partir de "Fechado" —
// mesma lista do servidor (funil.ts, ETAPAS_CANCELAMENTO).
const ETAPAS_CANCELAMENTO = ['novo', 'abordagem', 'interessado', 'negociacao', 'sem_contato', 'perdido'] as const

// Roteiro simples pro vendedor não ter que decidir sozinho "o que eu faço com
// esse cliente agora": olha o resultado do último contato, quantas
// tentativas já rolaram nesta etapa e há quantos dias está parado, e devolve
// uma frase com a próxima ação. Não se aplica a etapas terminais (fechado,
// perdido, consumidor_final) — lá não tem "próximo passo".
export function sugestaoProximoPasso(card: Card): string | null {
  if (!ETAPAS_ABERTAS_SUGESTAO.includes(card.etapa)) return null

  const ultimo = card.contatos[0]
  if (!ultimo) return '📞 Fazer o primeiro contato'
  if (!ultimo.resultado) return `⏳ Confirmar se o ${TIPO_LABEL[ultimo.tipo].toLowerCase()} foi respondido`

  if (card.diasSemContato !== null && card.diasSemContato >= 7) {
    return `🔴 ${card.diasSemContato} dias sem contato — retomar com urgência`
  }

  if (ultimo.resultado === 'numero_errado') return '⚠️ Telefone errado — atualizar cadastro do cliente'

  if (ultimo.resultado === 'nao_respondeu' || ultimo.resultado === 'caixa_postal') {
    if (tentativasNaEtapaAtual(card) >= 3) {
      return '🤔 Várias tentativas sem resposta — considerar mover pra Perdido ou Sem contato'
    }
    return ultimo.tipo === 'ligacao' ? '💬 Tentar pelo WhatsApp' : '📞 Tentar ligar'
  }

  if (ultimo.resultado === 'respondeu') {
    return card.etapa === 'negociacao' ? '🤝 Dar seguimento à negociação' : '✅ Respondeu — avaliar avançar pra Negociação'
  }

  return null
}

type RouterOutputs = inferRouterOutputs<AppRouter>
export type Card = RouterOutputs['funil']['meuFunil'][number]

// Venda de balcão (consumidor final) — só aparece pra Compretec Loja
// Física (gate em vendor/Kanban.tsx e admin/Kanban.tsx, que decidem se
// passam `permitirVendaRapida`). Cria o cliente + fecha a venda numa
// tacada só, sem passar pelas etapas normais do funil — mas exige PDF do
// pedido e data do pedido, igual ao fechamento normal de venda (pedido
// direto do João depois de casos sem comprovante nenhum registrado).
function VendaRapidaModal({ open, onClose, vendedorId }: { open: boolean; onClose: () => void; vendedorId?: number }) {
  const utils = trpc.useUtils()
  const { user } = useAuth()
  const [nomeCliente, setNomeCliente] = useState('Consumidor Final')
  const [numeroPedido, setNumeroPedido] = useState('')
  const [valor, setValor] = useState('')
  const [telefone, setTelefone] = useState('')
  const [formaPagamento, setFormaPagamento] = useState('')
  const [cupomFiscal, setCupomFiscal] = useState('')
  const [notaFiscal, setNotaFiscal] = useState('')
  const [tipoComprovante, setTipoComprovante] = useState('')
  const [dataPedido, setDataPedido] = useState(() => new Date().toISOString().slice(0, 10))
  const [pdfArquivo, setPdfArquivo] = useState<File | null>(null)
  const [enviandoPdf, setEnviandoPdf] = useState(false)
  const [origemMarketing, setOrigemMarketing] = useState(false)
  const [origemMarketingTipo, setOrigemMarketingTipo] = useState<OrigemMarketingTipo>('padrao')
  // Só admin escolhe — vendedor sempre registra em nome de si mesmo (backend
  // resolve por ctx.user.id quando isso fica undefined). Começa com o que
  // veio do seletor da página (admin/Kanban.tsx), mas dá pra trocar aqui
  // dentro sem precisar sair do modal.
  const [vendedorIdSelecionado, setVendedorIdSelecionado] = useState<number | undefined>(vendedorId)
  const [comprovantesPix, setComprovantesPix] = useState<ArquivoPixNovo[]>([])
  const [balcaoPix, setBalcaoPix] = useState(false)
  const { data: vendedores } = trpc.users.vendors.useQuery(undefined, { enabled: user?.role === 'admin' })

  const mut = trpc.vendas.registrarVendaRapida.useMutation({
    onSuccess() {
      toast.success('Venda registrada')
      utils.funil.meuFunil.invalidate()
      utils.funil.funilPorVendedor.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
      setNomeCliente('Consumidor Final')
      setNumeroPedido('')
      setValor('')
      setTelefone('')
      setFormaPagamento('')
      setCupomFiscal('')
      setNotaFiscal('')
      setTipoComprovante('')
      setDataPedido(new Date().toISOString().slice(0, 10))
      setPdfArquivo(null)
      setOrigemMarketing(false)
      setOrigemMarketingTipo('padrao')
      setComprovantesPix([])
      setBalcaoPix(false)
      onClose()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  async function enviarPdf(arquivo: File): Promise<string> {
    const token = localStorage.getItem('odin_token')
    const form = new FormData()
    form.append('file', arquivo)
    const res = await fetch('/upload/pedido', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
    if (!res.ok) throw new Error('Falha ao enviar o PDF.')
    const data = await res.json()
    return data.path
  }

  async function registrar() {
    const valorNum = Number(valor.replace(',', '.'))
    if (!nomeCliente.trim()) return toast.error('Informe o nome do cliente')
    if (!numeroPedido.trim()) return toast.error('Informe o número do pedido')
    if (!valorNum || valorNum <= 0) return toast.error('Informe o valor do pedido')
    if (!dataPedido) return toast.error('Informe a data do pedido')
    if (!pdfArquivo) return toast.error('Anexe o PDF do pedido')
    if (user?.role === 'admin' && !vendedorIdSelecionado) return toast.error('Selecione o vendedor')
    if (formaPagamento === 'Pix' && !comprovantesPix.length) return toast.error('Venda no Pix: anexe o comprovante do PIX.')

    try {
      setEnviandoPdf(true)
      const pdfPedidoPath = await enviarPdf(pdfArquivo)
      mut.mutate({
        nomeCliente: nomeCliente.trim(),
        numeroPedido: numeroPedido.trim(),
        valorFechado: valorNum,
        telefone: telefone.trim() || undefined,
        condicaoPagamento: formaPagamento || undefined,
        numeroCupomFiscal: cupomFiscal.trim() || undefined,
        numeroNotaFiscal: notaFiscal.trim() || undefined,
        tipoComprovante: (tipoComprovante || undefined) as 'cupom_fiscal' | 'nota_fiscal' | undefined,
        dataPedido,
        pdfPedidoPath,
        vendedorId: user?.role === 'admin' ? vendedorIdSelecionado : undefined,
        origemMarketing,
        origemMarketingTipo: origemMarketing ? origemMarketingTipo : undefined,
        comprovantesPix: formaPagamento === 'Pix' ? comprovantesPix : undefined,
        clienteBalcaoPix: formaPagamento === 'Pix' ? balcaoPix : undefined,
      })
    } catch (err: any) {
      toast.error(err.message ?? 'Falha ao enviar o PDF.')
    } finally {
      setEnviandoPdf(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Registrar venda" size="sm">
      <div className="space-y-3">
        {user?.role === 'admin' && (
          <Select
            label="Vendedor"
            value={vendedorIdSelecionado ? String(vendedorIdSelecionado) : ''}
            onChange={(e) => setVendedorIdSelecionado(e.target.value ? Number(e.target.value) : undefined)}
            placeholder="Selecione..."
            options={(vendedores ?? []).map((v) => ({ value: String(v.id), label: v.name }))}
          />
        )}
        <Input label="Nome de quem comprou" value={nomeCliente} onChange={(e) => setNomeCliente(e.target.value)} />
        <Input label="Número do pedido" value={numeroPedido} onChange={(e) => setNumeroPedido(e.target.value)} placeholder="Ex: 10210" />
        <Input label="Valor do pedido (R$)" type="number" min="0" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} />
        <Input label="Data do pedido" type="date" value={dataPedido} onChange={(e) => setDataPedido(e.target.value)} />
        <Input label="Telefone (opcional)" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
        <Select
          label="Forma de pagamento (opcional)"
          value={formaPagamento}
          onChange={(e) => setFormaPagamento(e.target.value)}
          placeholder="Não informado"
          options={FORMAS_PAGAMENTO}
        />
        {formaPagamento === 'Pix' && <ComprovantePixFechamento valor={comprovantesPix} onChange={setComprovantesPix} balcao={balcaoPix} onBalcao={setBalcaoPix} />}
        <Select
          label="Modelo do documento fiscal (opcional)"
          value={tipoComprovante}
          onChange={(e) => setTipoComprovante(e.target.value)}
          placeholder="Não informado"
          options={TIPO_COMPROVANTE_OPTIONS}
        />
        <Input label="Nº do cupom fiscal (opcional)" value={cupomFiscal} onChange={(e) => setCupomFiscal(e.target.value)} />
        <Input label="Nº da nota fiscal (opcional)" value={notaFiscal} onChange={(e) => setNotaFiscal(e.target.value)} />
        <AnexoPdfInput label="PDF do pedido" nomeArquivo={pdfArquivo?.name} onSelecionar={setPdfArquivo} />
        <CampoOrigemMarketing
          checked={origemMarketing}
          onCheckedChange={setOrigemMarketing}
          tipo={origemMarketingTipo}
          onTipoChange={setOrigemMarketingTipo}
          name="origemMarketingTipo-vendaRapida"
        />
        <Button className="w-full" loading={mut.isPending || enviandoPdf} onClick={registrar}>
          Registrar venda
        </Button>
      </div>
    </Modal>
  )
}

// Board de Kanban compartilhado entre o vendedor vendo o próprio funil
// (`/vendedor/kanban`) e o admin vendo o funil de um vendedor específico
// (`/admin/kanban`) — mesmo card, mesmo modal, só muda de onde os dados vêm.
export default function FunilBoard({
  cards,
  permitirVendaRapida,
  vendedorIdVendaRapida,
  mostrarFaturamento,
  mostrarConsumidorFinalLoja,
  mostrarOutrasLinhas,
  apenasEtapas,
  mostrarPedidosCarteira,
  onIrParaPedido,
  buscaInicial,
  coberturaMes,
  coberturaVendedorId,
  coberturaTodos,
  limitePorColuna,
  nomeVendedor,
}: {
  cards: Card[]
  // Mês (YYYY-MM-01) pra mostrar o widget "Cobertura de contatos". Sem isso,
  // o widget não aparece (ex: visão Faturamento Geral).
  coberturaMes?: string
  // Só o admin passa (qual vendedor). Vendedor não passa — o backend usa ele mesmo.
  coberturaVendedorId?: number
  // Admin em "Todos os vendedores" — cobertura da empresa inteira.
  coberturaTodos?: boolean
  // Board com todos os vendedores pode passar de 3 mil cards (Joitec/Tubos)
  // — mostra só os N primeiros de cada coluna + botão "Mostrar mais".
  limitePorColuna?: number
  // Nome do dono do card, mostrado no card quando o board mistura vendedores.
  nomeVendedor?: (vendedorId: number) => string | undefined
  permitirVendaRapida?: boolean
  // Só o admin usa isso: qual vendedor recebe o crédito da venda rápida
  // registrada por ele (o vendor/Kanban.tsx não passa — lá é sempre o
  // próprio usuário logado, resolvido no backend por ctx.user.id).
  vendedorIdVendaRapida?: number
  // Etapa "Faturamento" — só Compretec Loja Física passa isso como true.
  mostrarFaturamento?: boolean
  // Etapa "Consumidor Final" (simples) — idem, só Compretec Loja Física.
  mostrarConsumidorFinalLoja?: boolean
  // Etapa "Outras Linhas / PPR Verde" — idem, só Odin Tubos e Conexões.
  mostrarOutrasLinhas?: boolean
  // Coluna "Descarte / Transferência" (só Odin Tubos, pedido do João,
  // 2026-11-05): cliente com pedido de descarte/transferência esperando o
  // gestor sai da coluna dele e vem pra cá — com motivo, quem pediu e os
  // botões de aprovar/recusar pro gestor. Também sai da cobrança de
  // contato (server/src/lib/coberturaContatos.ts).
  mostrarPedidosCarteira?: boolean
  // Restringe o board a só essas etapas (ex: ['fechado', 'faturamento'] na
  // visão "Faturamento Geral" da Daniela) — sem isso, mostra tudo (ou tudo
  // exceto Faturamento/Consumidor Final, conforme as flags acima).
  apenasEtapas?: string[]
  // Busca pelo nº do pedido em todos os meses: a página troca o mês (e, no
  // admin, o vendedor) pra onde o card está. Sem isso, a busca fica só no mês aberto.
  onIrParaPedido?: (destino: { mesReferencia: string; vendedorId: number }, termo: string) => void
  buscaInicial?: string
}) {
  const { user, empresaAtivaId } = useAuth()
  const { data: empresas } = trpc.empresas.list.useQuery()
  // Clientes devendo no SAP (InadimplenciaCliente) → etiqueta vermelha no card.
  const { data: inadimplentes } = trpc.sapFinanceiro.inadimplentes.useQuery(undefined, { staleTime: 5 * 60_000 })
  const devendo = useMemo(() => new Map((inadimplentes ?? []).map((d) => [d.clienteId, d])), [inadimplentes])
  const whatsNovas = useMensagensNovasWhatsapp()
  // Pelo menos 1 observação por mês de cada cliente (João, 2026-12-14).
  const obsMes = useObservacoesNoMes()
  const mesAtualObs = primeiroDiaMesString()
  // Pedido do cliente andando no SAP/estoque (JornadaPedidosCliente) → etiqueta no card.
  const { data: jornadas } = trpc.expedicao.jornadaMapa.useQuery(undefined, { staleTime: 2 * 60_000 })
  const jornadaPor = useMemo(() => new Map((jornadas ?? []).map((j) => [j.clienteId, j])), [jornadas])
  // Cotações do SAP ao vivo (Fase 1, 2026-10-31: só mostrar) → etiqueta azul
  // no card com a cotação mais recente do cliente naquele mês.
  const mesesDosCards = useMemo(() => [...new Set(cards.map((c) => c.mesReferencia.slice(0, 7)))].slice(0, 12), [cards])
  const { data: cotacoesSap } = trpc.historicoSap.cotacoesDosCards.useQuery({ meses: mesesDosCards }, { staleTime: 2 * 60_000, enabled: mesesDosCards.length > 0 })
  const cotacaoDoCard = useMemo(() => new Map((cotacoesSap ?? []).map((c) => [`${c.clienteId}:${c.mes}`, c])), [cotacoesSap])
  // Cotações feitas no CRM (tela Cotações) → etiqueta verde no card.
  const { data: cotacoesCrm } = trpc.cotacoesCrm.doCards.useQuery({ meses: mesesDosCards }, { staleTime: 60_000, enabled: mesesDosCards.length > 0 })
  const cotacaoCrmDoCard = useMemo(() => new Map((cotacoesCrm ?? []).map((c) => [`${c.clienteId}:${c.mes}`, c])), [cotacoesCrm])
  // Garantia do SAP no mês (não é venda) → selo 🛡 no card (2026-11-03).
  const { data: garantiasSap } = trpc.historicoSap.garantiasDosCards.useQuery({ meses: mesesDosCards }, { staleTime: 5 * 60_000, enabled: mesesDosCards.length > 0 })
  const garantiaDoCard = useMemo(() => new Map((garantiasSap ?? []).map((g) => [`${g.clienteId}:${g.mes}`, g])), [garantiasSap])
  const ehOdinCompressores = empresas?.find((e) => e.id === empresaAtivaId)?.slug === 'odin-compressores'
  // Pós-venda de máquinas (coluna antes de Perdido + botão nos cards vendidos) — só Compretec Loja Física.
  const ehLojaFisicaPosVenda = empresas?.find((e) => e.id === empresaAtivaId)?.slug === 'compretec-loja-fisica'
  const posVendaLoja = trpc.posVendaLoja.listar.useQuery({ vendedorId: coberturaVendedorId, todos: coberturaTodos }, { enabled: ehLojaFisicaPosVenda })
  const clientesComMaquina = new Set(posVendaLoja.data?.clientesComMaquina ?? [])
  const [cadastrarMaquina, setCadastrarMaquina] = useState<Card | null>(null)
  const [classificacaoFiltro, setClassificacaoFiltro] = useState<'' | 'revenda' | 'consumidor_final'>('')
  const etapasVisiveis = apenasEtapas
    ? ETAPAS.filter((e) => apenasEtapas.includes(e.value))
    : ETAPAS.filter((e) => (e.value === 'faturamento' ? mostrarFaturamento : true))
        .filter((e) => (e.value === 'consumidor_final_loja' ? mostrarConsumidorFinalLoja : true))
        .filter((e) => (e.value === 'outras_linhas_ppr_verde' ? mostrarOutrasLinhas : true))
  const utils = trpc.useUtils()
  const [vendaRapidaAberta, setVendaRapidaAberta] = useState(false)
  // Guarda só o id, não o objeto — assim, quando uma mutação invalida a
  // query e `cards` chega atualizado (ex: edição de um contato, ou o clique
  // no WhatsApp registrando um contato pendente), o modal aberto reflete o
  // dado novo em vez de continuar mostrando o snapshot de quando abriu.
  const [cardAbertoId, setCardAbertoId] = useState<number | null>(null)
  const [extrasPorColuna, setExtrasPorColuna] = useState<Record<string, number>>({})
  const cardAberto = cards.find((c) => c.funilMensalId === cardAbertoId) ?? null
  // ?abrirCliente=ID (aviso do comprovante do PIX, 2026-12-01): abre o card
  // desse cliente direto, pra anexar sem procurar.
  const abriuDoLink = useRef(false)
  useEffect(() => {
    if (abriuDoLink.current || !cards.length) return
    const id = Number(new URLSearchParams(window.location.search).get('abrirCliente'))
    if (!id) return
    const c = cards.find((x) => x.clienteId === id)
    if (c) {
      abriuDoLink.current = true
      setCardAbertoId(c.funilMensalId)
    }
  }, [cards])
  const [busca, setBusca] = useState(buscaInicial ?? '')
  const [ordenacao, setOrdenacao] = useState('padrao')
  const [dataInicioFiltro, setDataInicioFiltro] = useState('')
  // Filtro "só quem chegou na carteira" (transferido / novo / aprovado) — João, 2026-11-17.
  const [soChegaram, setSoChegaram] = useState(false)
  const [dataFimFiltro, setDataFimFiltro] = useState('')
  // Clique numa urgência do Painel do dia — mostra só aqueles cards.
  const [filtroPainel, setFiltroPainel] = useState<FiltroPainel>(null)
  useEffect(() => setFiltroPainel(null), [coberturaVendedorId, coberturaMes, coberturaTodos])

  function invalidarTudo() {
    utils.funil.meuFunil.invalidate()
    utils.funil.funilPorVendedor.invalidate()
    utils.funil.coberturaContatos.invalidate()
    utils.funil.painelDoDia.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
  }

  const termo = busca.trim().toLowerCase()
  const termoDigitos = termo.replace(/\D/g, '')
  // Pedido em outro mês (ou de outro vendedor, no admin) — atalho pra ir até lá.
  const [termoPedidoDebounce, setTermoPedidoDebounce] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setTermoPedidoDebounce(termoDigitos.length >= 3 ? termoDigitos : ''), 400)
    return () => clearTimeout(t)
  }, [termoDigitos])
  const { data: pedidosAchados } = trpc.funil.buscarPedidoTodosMeses.useQuery(
    { termo: termoPedidoDebounce },
    { enabled: !!onIrParaPedido && termoPedidoDebounce.length >= 3, staleTime: 60_000 }
  )
  const idsNaTela = new Set(cards.map((c) => c.funilMensalId))
  const pedidosEmOutroLugar = (pedidosAchados ?? []).filter((p) => !idsNaTela.has(p.funilMensalId))
  const cardsBase = filtroPainel ? cards.filter((c) => filtroPainel.cardIds.has(c.funilMensalId)) : cards
  const cardsFiltrados = termo
    ? cardsBase.filter(
        (c) =>
          c.razaoSocial.toLowerCase().includes(termo) ||
          c.codigo?.toLowerCase().includes(termo) ||
          // Cadastro vinculado que está dentro deste card: acha pelo nome/código dele também.
          c.cnpjsDisponiveis.some((v) => v.razaoSocial.toLowerCase().includes(termo) || v.codigo?.toLowerCase().includes(termo)) ||
          (c.email && c.email.toLowerCase().includes(termo)) ||
          c.emailsExtras.some((e) => e.email.toLowerCase().includes(termo)) ||
          (c.inscricaoEstadual && c.inscricaoEstadual.toLowerCase().includes(termo)) ||
          (c.nomeContato && c.nomeContato.toLowerCase().includes(termo)) ||
          (termoDigitos &&
            ((c.telefoneWhatsapp && c.telefoneWhatsapp.replace(/\D/g, '').includes(termoDigitos)) ||
              c.telefonesExtras.some((t) => t.numero.replace(/\D/g, '').includes(termoDigitos)) ||
              (c.cnpj && c.cnpj.includes(termoDigitos)) ||
              c.vendas.some((v) => v.numeroNotaFiscal && v.numeroNotaFiscal.replace(/\D/g, '').includes(termoDigitos)) ||
              c.vendas.some((v) => v.numeroPedido && v.numeroPedido.replace(/\D/g, '').includes(termoDigitos))))
      )
    : cardsBase

  // Filtro por período em cima de quando o card entrou na etapa atual —
  // além do mês inteiro que a página já seleciona, dá pra estreitar pra uma
  // janela de dias específica (ex: "quem mudou de etapa essa semana").
  const cardsNoPeriodo = dataInicioFiltro || dataFimFiltro
    ? cardsFiltrados.filter((c) => {
        // Venda de balcão: filtra pelo dia da venda (data do pedido).
        const dataCard = (c.etapa === ETAPA_VENDA_BALCAO ? dataVendaCard(c) : c.dataEntradaEtapa).slice(0, 10)
        if (dataInicioFiltro && dataCard < dataInicioFiltro) return false
        if (dataFimFiltro && dataCard > dataFimFiltro) return false
        return true
      })
    : cardsFiltrados

  const cardsClassificadosTodos = classificacaoFiltro
    ? cardsNoPeriodo.filter((c) => c.classificacaoComercial === classificacaoFiltro)
    : cardsNoPeriodo
  const qtdChegaram = cardsClassificadosTodos.filter((c) => c.chegouNaCarteira).length
  const cardsClassificados = soChegaram ? cardsClassificadosTodos.filter((c) => c.chegouNaCarteira) : cardsClassificadosTodos

  // Ordenação dentro de cada coluna — "padrão" mantém a ordem que já vem do
  // backend (mais antigo sem contato primeiro, ver buscarFunilDoVendedor),
  // menos Abordagem (entrada mais recente em cima) e Venda balcão (dia da venda).
  // As demais opções reordenam só a visualização, não mudam nada no banco.
  const cardsOrdenados = [...cardsClassificados].sort((a, b) => {
    switch (ordenacao) {
      case 'nome':
        return a.razaoSocial.localeCompare(b.razaoSocial, 'pt-BR')
      case 'mais_dias_sem_contato':
        // Nunca contatado (null) é o caso mais urgente — mesma convenção já
        // usada na "Fila de hoje" (server/src/router/funil.ts).
        return (b.diasSemContato ?? Infinity) - (a.diasSemContato ?? Infinity)
      case 'mais_contatos':
        return b.contatos.length - a.contatos.length
      case 'mais_venda':
        return b.valorFechadoTotal - a.valorFechadoTotal
      case 'mais_orcado':
        return (b.valorOrcado ?? 0) - (a.valorOrcado ?? 0)
      default:
        return 0
    }
  })

  // Com muitas colunas/cards o board fica bem alto, e a barra de rolagem
  // horizontal nativa (embaixo do board) só aparece depois de rolar a
  // página inteira — essa barra duplicada fica sempre visível em cima,
  // sincronizada com o scroll de verdade do board logo abaixo.
  const boardRef = useRef<HTMLDivElement>(null)
  const topScrollRef = useRef<HTMLDivElement>(null)
  const [boardWidth, setBoardWidth] = useState(0)
  const sincronizando = useRef(false)

  useEffect(() => {
    const el = boardRef.current
    if (!el) return
    const atualizar = () => setBoardWidth(el.scrollWidth)
    atualizar()
    const observer = new ResizeObserver(atualizar)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function sincronizarDoTopo() {
    if (sincronizando.current || !boardRef.current || !topScrollRef.current) return
    sincronizando.current = true
    boardRef.current.scrollLeft = topScrollRef.current.scrollLeft
    sincronizando.current = false
  }

  function sincronizarDoBoard() {
    if (sincronizando.current || !boardRef.current || !topScrollRef.current) return
    sincronizando.current = true
    topScrollRef.current.scrollLeft = boardRef.current.scrollLeft
    sincronizando.current = false
  }

  return (
    <div>
      {/* Painel do dia (substituiu o quadro "Cobertura de contatos" — pedido do João, 2026-10-22). */}
      {!!coberturaMes && (
        <PainelDoDia cards={mostrarPedidosCarteira ? cards.filter((c) => !c.pedidoCarteira) : cards} mes={coberturaMes} vendedorId={coberturaVendedorId} todos={coberturaTodos} filtro={filtroPainel} onFiltrar={setFiltroPainel} />
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="max-w-sm flex-1 min-w-[220px]">
          <Input placeholder="Buscar cliente por nome, código, telefone, nº do pedido ou NF..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          {!!onIrParaPedido && pedidosEmOutroLugar.length > 0 && (
            <div className="mt-2 rounded-lg border border-sky-500/40 bg-sky-500/10 p-2 text-xs text-dark-100 space-y-1">
              <p className="text-dark-300">Pedido encontrado em outro mês:</p>
              {pedidosEmOutroLugar.slice(0, 6).map((p) => {
                const [ano, mes] = p.mesReferencia.slice(0, 7).split('-')
                return (
                  <button
                    key={p.funilMensalId + ':' + p.numeroPedido}
                    type="button"
                    onClick={() => onIrParaPedido({ mesReferencia: p.mesReferencia.slice(0, 7) + '-01', vendedorId: p.vendedorId }, busca)}
                    className="block w-full text-left rounded px-2 py-1 hover:bg-sky-500/20"
                  >
                    <span className="font-semibold">Pedido {p.numeroPedido}</span> · {p.razaoSocial} · {mes}/{ano}
                    {p.vendedorNome ? ` · ${p.vendedorNome}` : ''} <span className="text-sky-300 underline">ir pra lá →</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="w-56">
          <Select
            label="Ordenar por"
            value={ordenacao}
            onChange={(e) => setOrdenacao(e.target.value)}
            options={[
              { value: 'padrao', label: 'Padrão' },
              { value: 'nome', label: 'Nome (A-Z)' },
              { value: 'mais_dias_sem_contato', label: 'Mais dias sem contato' },
              { value: 'mais_contatos', label: 'Mais contatos' },
              { value: 'mais_venda', label: 'Maior valor fechado' },
              { value: 'mais_orcado', label: 'Maior valor orçado' },
            ]}
          />
        </div>
        <Input label="Entrou na etapa de" type="date" value={dataInicioFiltro} onChange={(e) => setDataInicioFiltro(e.target.value)} />
        <Input label="até" type="date" value={dataFimFiltro} onChange={(e) => setDataFimFiltro(e.target.value)} />
        {ehOdinCompressores && (
          <div className="w-48">
            <Select
              label="Consumidor Final / Revenda"
              value={classificacaoFiltro}
              onChange={(e) => setClassificacaoFiltro(e.target.value as '' | 'revenda' | 'consumidor_final')}
              placeholder="Todas"
              options={[
                { value: 'revenda', label: 'Revenda' },
                { value: 'consumidor_final', label: 'Consumidor Final' },
              ]}
            />
          </div>
        )}
        {(qtdChegaram > 0 || soChegaram) && (
          <button
            type="button"
            onClick={() => setSoChegaram(!soChegaram)}
            title="Clientes que chegaram na carteira nos últimos 30 dias: transferidos, novos ou com cadastro aprovado pelo financeiro"
            className={`mb-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${soChegaram ? 'border-fuchsia-400 bg-fuchsia-600 text-white' : 'border-fuchsia-500/60 bg-fuchsia-900/25 text-fuchsia-200 hover:bg-fuchsia-900/40'}`}
          >
            ✨ Chegaram na carteira ({qtdChegaram}){soChegaram ? ' · mostrando só eles' : ''}
          </button>
        )}
        {coberturaMes && <BotaoClientesParados vendedorId={coberturaVendedorId} todos={coberturaTodos} />}
        {(dataInicioFiltro || dataFimFiltro) && (
          <button
            onClick={() => {
              setDataInicioFiltro('')
              setDataFimFiltro('')
            }}
            className="text-xs text-dark-400 hover:text-gold-400 pb-2.5"
          >
            Limpar período
          </button>
        )}
        <div className="ml-auto">
          <LegendaIcones faixaCard />
        </div>
      </div>

      {permitirVendaRapida && (
        <VendaRapidaModal open={vendaRapidaAberta} onClose={() => setVendaRapidaAberta(false)} vendedorId={vendedorIdVendaRapida} />
      )}

      {(() => {
        // Quadro no topo do Kanban (Odin Tubos): pedidos esperando a vendedora agendar/reagendar a coleta.
        const pend = cards
          .filter((c) => pesoColeta(jornadaPor.get(c.clienteId)))
          .filter((c, i, l) => l.findIndex((x) => x.clienteId === c.clienteId) === i)
          .sort((a, b) => pesoColeta(jornadaPor.get(b.clienteId)) - pesoColeta(jornadaPor.get(a.clienteId)))
        if (!pend.length) return null
        return (
          <div className="mb-3 rounded-2xl border-2 border-red-500 bg-red-900/25 p-3 space-y-2">
            <p className="text-sm font-extrabold text-red-100 animate-pulse">
              🚚 {pend.length === 1 ? '1 pedido esperando você agendar a coleta' : `${pend.length} pedidos esperando você agendar a coleta`}
            </p>
            <div className="flex flex-wrap gap-2">
              {pend.map((c) => {
                const j = jornadaPor.get(c.clienteId)!
                return (
                  <button
                    key={c.funilMensalId}
                    type="button"
                    onClick={() => setCardAbertoId(c.funilMensalId)}
                    className="text-left text-xs rounded-lg border border-red-500/70 bg-dark-900/70 px-3 py-1.5 hover:border-red-300"
                  >
                    <b className="text-dark-100">Pedido {j.pedido}</b> <span className="text-dark-300">{c.razaoSocial.slice(0, 30)}</span>
                    <span className="block font-bold text-red-300">{pesoColeta(j) === 2 ? '⏰ coleta atrasada — reagendar' : '📅 agendar coleta'}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })()}
      <div ref={topScrollRef} onScroll={sincronizarDoTopo} className="overflow-x-auto overflow-y-hidden h-4 mb-1">
        <div style={{ width: boardWidth, height: 1 }} />
      </div>

      <div ref={boardRef} onScroll={sincronizarDoBoard} className="flex gap-4 overflow-x-auto pb-4">
        {mostrarPedidosCarteira && (() => {
          const pedidos = cardsClassificados
            .filter((c) => c.pedidoCarteira)
            .sort((a, b) => a.pedidoCarteira!.createdAt.localeCompare(b.pedidoCarteira!.createdAt))
          if (!pedidos.length) return null
          const ehAdmin = user?.role === 'admin'
          return (
            <div className="shrink-0 w-80">
              <div className="flex items-center gap-2 mb-3 rounded-xl bg-red-950/30 border border-red-800/50 px-3 py-2 border-t-[3px]" style={{ borderTopColor: '#ef4444' }}>
                <span className="text-sm font-semibold text-red-200">Descarte / Transferência</span>
                <span className="text-[11px] font-semibold text-red-200 bg-red-900/50 rounded-full px-2 py-0.5">{pedidos.length}</span>
                <span className="ml-auto text-[10px] text-red-300/70 cursor-help" title="Clientes que o vendedor pediu pra descartar ou transferir. Enquanto esperam o gestor, não contam na cobrança de contatos.">
                  fora da cobrança
                </span>
              </div>
              <div className="space-y-2">
                {pedidos.map((card) => {
                  const p = card.pedidoCarteira!
                  return (
                    <div key={card.funilMensalId} className="bg-dark-800 border border-dark-600 border-l-4 rounded-xl p-3 space-y-2" style={{ borderLeftColor: p.tipo === 'descartar' ? '#ef4444' : '#f59e0b' }}>
                      <div className="flex items-start gap-2">
                        <AvatarIniciais nome={card.razaoSocial} tamanho={28} />
                        <div className="min-w-0 flex-1">
                          <button onClick={() => setCardAbertoId(card.funilMensalId)} className="text-left text-sm font-medium text-dark-100 leading-tight hover:text-gold-400">
                            {card.razaoSocial}
                          </button>
                          <p className="text-[11px] text-dark-500 leading-tight">
                            {card.codigo ? `Cód. ${card.codigo} · ` : ''}
                            {nomeVendedor?.(card.vendedorId) ? `👤 ${nomeVendedor(card.vendedorId)}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className={`inline-block text-[11px] font-semibold rounded px-1.5 py-0.5 border ${p.tipo === 'descartar' ? 'text-red-300 bg-red-900/20 border-red-700/40' : 'text-amber-300 bg-amber-900/20 border-amber-700/40'}`}>
                        {p.tipo === 'descartar' ? '🗑 ' : '↔ '}
                        {TIPO_PEDIDO_CARTEIRA_LABEL[p.tipo]}
                      </span>
                      <p className="text-xs text-dark-200 whitespace-pre-wrap rounded-lg bg-dark-900/50 border border-dark-700 px-2 py-1.5">
                        <span className="text-dark-500">Motivo: </span>
                        {p.motivo}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-dark-500">
                        <span>
                          {p.solicitante ? `Pedido por ${p.solicitante}` : 'Pedido'} · {timeAgo(p.createdAt)}
                        </span>
                        {p.comprovantePath && (
                          <a href={p.comprovantePath} target="_blank" rel="noopener noreferrer" className="text-gold-400 hover:underline shrink-0">
                            Ver comprovante
                          </a>
                        )}
                      </div>
                      {ehAdmin ? (
                        <PedidoCarteiraAcoes pedidoId={p.id} tipo={p.tipo} compacto />
                      ) : (
                        <p className="text-[11px] text-amber-300/80">⏳ Esperando o gestor decidir</p>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })()}
        {etapasVisiveis.map((etapa) => {
          const ehBalcao = etapa.value === ETAPA_VENDA_BALCAO
          const colCards = cardsOrdenados.filter((c) => c.etapa === etapa.value && !(mostrarPedidosCarteira && c.pedidoCarteira))
          if (mostrarConsumidorFinalLoja && ETAPAS_FORA_LOJA_FISICA.includes(etapa.value) && !colCards.length) return null
          if (ehBalcao && ordenacao === 'padrao') colCards.sort((a, b) => dataVendaCard(b).localeCompare(dataVendaCard(a)))
          // Abordagem: quem acabou de sair de Novo fica em cima (João, 2026-11-09).
          if (etapa.value === 'abordagem' && ordenacao === 'padrao') colCards.sort((a, b) => b.dataEntradaEtapa.localeCompare(a.dataEntradaEtapa))
          // Cliente que acabou de chegar na carteira e ainda não teve contato sobe pro topo.
          if (ordenacao === 'padrao') colCards.sort((a, b) => pesoChegada(b) - pesoChegada(a))
          if (etapa.value === 'fechado') colCards.sort((a, b) => pesoPix(b) - pesoPix(a))
          // Coleta pra agendar/reagendar vai pro topo sempre, em qualquer ordenação (João, 2026-11-18).
          colCards.sort((a, b) => pesoColeta(jornadaPor.get(b.clienteId)) - pesoColeta(jornadaPor.get(a.clienteId)))
          const resumoDia = new Map<string, { qtd: number; total: number }>()
          if (ehBalcao) {
            for (const c of colCards) {
              const dia = dataVendaCard(c).slice(0, 10)
              const r = resumoDia.get(dia) ?? { qtd: 0, total: 0 }
              r.qtd += 1
              r.total += c.valorFechadoTotal
              resumoDia.set(dia, r)
            }
          }
          const limiteColuna = limitePorColuna ? (extrasPorColuna[etapa.value] ?? 0) + limitePorColuna : Infinity
          const cardsVisiveis = colCards.length > limiteColuna ? colCards.slice(0, limiteColuna) : colCards
          return (
            <Fragment key={etapa.value}>
            {/* Pós-venda (Compretec Loja Física) — antes de Perdido, pedido do João 2026-11-27. */}
            {etapa.value === 'perdido' && ehLojaFisicaPosVenda && !apenasEtapas && (
              <ColunaPosVendaLoja vendedorId={coberturaVendedorId} todos={coberturaTodos} busca={termo} />
            )}
            <div className="shrink-0 w-72">
              <div
                className="flex items-center gap-2 mb-3 rounded-xl bg-dark-800/70 border border-dark-700 px-3 py-2 border-t-[3px]"
                style={{ borderTopColor: COR_ETAPA[etapa.value] ?? '#6580a0' }}
              >
                <span className="text-sm font-semibold text-dark-100">{etapa.label}</span>
                <span className="text-[11px] font-semibold text-dark-300 bg-dark-700 rounded-full px-2 py-0.5">{colCards.length}</span>
                {(() => {
                  // Fechado/Faturamento: soma das vendas registradas nos cards
                  // da coluna. Outras colunas: soma do valor orçado. Nunca
                  // mistura os dois (antes um card fechado sem venda somava o
                  // orçado, e um card com venda fora do Fechado somava a venda).
                  const ehVenda = etapa.value === 'fechado' || etapa.value === 'faturamento' || ehBalcao
                  const comValor = colCards.filter((c) => (ehVenda ? c.valorFechadoTotal > 0 : c.valorOrcado != null && c.valorOrcado > 0))
                  const total = comValor.reduce((soma, c) => soma + (ehVenda ? c.valorFechadoTotal : (c.valorOrcado ?? 0)), 0)
                  if (total <= 0) return null
                  const dica = ehVenda
                    ? `Soma das vendas registradas nos ${comValor.length} card(s) desta coluna (só os cards deste mês e deste filtro — pode ser diferente do faturamento dos Relatórios, que conta pela data da venda)`
                    : `Soma do valor orçado de ${comValor.length} card(s) desta coluna — procure os cards com a etiqueta "Orçado"`
                  return (
                    <span className="ml-auto text-[11px] font-medium text-dark-400 cursor-help" title={dica}>
                      {ehVenda ? '' : 'orçado '}
                      {formatarMoeda(total)}
                    </span>
                  )
                })()}
              </div>
              {etapa.value === 'fechado' && permitirVendaRapida && (
                <Button size="sm" className="w-full mb-2" onClick={() => setVendaRapidaAberta(true)}>
                  + Registrar venda
                </Button>
              )}
              <div className="space-y-2">
                {cardsVisiveis.map((card, i) => {
                  const ultimoContato = card.contatos[0]
                  const pendente = !!ultimoContato && !ultimoContato.resultado
                  const sugestao = sugestaoProximoPasso(card)
                  const diaVenda = ehBalcao ? dataVendaCard(card).slice(0, 10) : ''
                  const novoDia = ehBalcao && ordenacao === 'padrao' && (i === 0 || dataVendaCard(cardsVisiveis[i - 1]).slice(0, 10) !== diaVenda)
                  const vendaBalcao = ehBalcao ? card.vendas[0] : undefined
                  return (
                    <Fragment key={card.funilMensalId}>
                    {novoDia && (
                      <div className="flex items-baseline justify-between gap-2 px-1 pt-2 pb-0.5 border-b border-dark-700">
                        <span className="text-xs font-semibold text-cyan-300 capitalize">{rotuloDiaVenda(diaVenda)}</span>
                        <span className="text-[11px] text-dark-400">
                          {pluralizar(resumoDia.get(diaVenda)?.qtd ?? 0, 'venda', 'vendas')} · {formatarMoeda(resumoDia.get(diaVenda)?.total ?? 0)}
                        </span>
                      </div>
                    )}
                    <div
                      onClick={() => setCardAbertoId(card.funilMensalId)}
                      className={`bg-dark-800 border border-l-4 rounded-xl p-3 cursor-pointer hover:border-gold-600/50 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/25 transition-all ${
                        pesoColeta(jornadaPor.get(card.clienteId)) ? 'border-red-500 ring-2 ring-red-500/60' : 'border-dark-600'
                      }`}
                      style={{ borderLeftColor: pesoColeta(jornadaPor.get(card.clienteId)) ? '#ef4444' : ehBalcao ? (COR_ETAPA[ETAPA_VENDA_BALCAO] ?? '#22d3ee') : corFaixaUrgencia(card.diasSemContato) }}
                      title={ehBalcao ? undefined : textoFaixaUrgencia(card.diasSemContato)}
                    >
                      <div className="flex items-start gap-2 mb-1">
                        <AvatarIniciais nome={card.razaoSocial} tamanho={30} />
                        <div className="pt-1">
                          <p className="text-sm font-medium text-dark-100 leading-tight">{nomeComPedido(card)}</p>
                          {nomeVendedor && nomeVendedor(card.vendedorId) && (
                            <p className="text-[11px] text-dark-500 leading-tight">👤 {nomeVendedor(card.vendedorId)}</p>
                          )}
                          {card.orcamentoLabel && (
                            <p className="text-xs text-gold-400 font-medium">{card.orcamentoLabel}</p>
                          )}
                        </div>
                        {card.classificacaoComercial && (
                          <Badge className={`text-[10px] shrink-0 ${CLASSIFICACAO_COR[card.classificacaoComercial]}`}>
                            {CLASSIFICACAO_LABEL[card.classificacaoComercial]}
                          </Badge>
                        )}
                      </div>
                      {card.chegouNaCarteira && <EtiquetaChegada chegada={card.chegouNaCarteira} />}
                      {(() => {
                        const semComprovante = [...card.vendas, ...(card.pixPendentesAnteriores ?? [])].filter((v) => v.pix?.status === 'aguardando')
                        if (semComprovante.length)
                          return (
                            <p
                              className="text-xs font-bold rounded-lg px-2 py-1 mb-2 border text-red-100 bg-red-900/40 border-red-500/80 animate-pulse"
                              title="Venda no PIX: anexe o comprovante no card. Sem ele a venda NÃO É FATURADA."
                            >
                              🔴 FALTA COMPROVANTE DO PIX
                              {semComprovante[0].numeroPedido ? ` · pedido ${semComprovante[0].numeroPedido}` : ''}
                            </p>
                          )
                        const comPix = card.vendas.filter((v) => v.pix)
                        if (!comPix.length) return null
                        const todosConferidos = comPix.every((v) => v.pix?.status === 'conferido')
                        const soGarantia = comPix.every((v) => v.pix?.garantia)
                        return (
                          <p className={`text-[11px] font-medium rounded-lg px-2 py-1 mb-2 border ${todosConferidos ? 'text-green-300 bg-green-900/20 border-green-700/40' : 'text-amber-200 bg-amber-900/30 border-amber-500/60'}`}>
                            {soGarantia
                              ? todosConferidos
                                ? comPix.every((v) => v.pix?.motivo === 'brinde')
                                  ? '🎁 Brinde — sem PIX, liberado'
                                  : '🛡 Garantia — sem PIX, liberado'
                                : '🛡 Garantia, sem comprovante · financeiro conferindo'
                              : todosConferidos
                                ? '🟢 Comprovante do PIX anexado e conferido'
                                : '🟡 Comprovante anexado · aguardando conferir'}
                          </p>
                        )
                      })()}
                      <SeloWhatsappNovo m={whatsNovas.get(card.clienteId)} className="mb-2" />
                      <SeloSemObservacao falta={obsMes.carregou && !card.clienteBalcao && card.mesReferencia === mesAtualObs && !obsMes.clientes.has(card.clienteId)} className="mb-2" />
                      {devendo.has(card.clienteId) && (
                        <p
                          className="text-xs font-semibold text-red-300 bg-red-900/20 border border-red-700/40 rounded-lg px-2 py-1 mb-2"
                          title="Títulos vencidos no SAP — abra o card para ver as parcelas"
                        >
                          ⚠ {formatarMoeda(devendo.get(card.clienteId)!.vencido)} vencido · {devendo.get(card.clienteId)!.maiorAtraso}d
                        </p>
                      )}
                      {jornadaPor.has(card.clienteId) && (() => {
                        const j = jornadaPor.get(card.clienteId)!
                        // Odin Tubos: NF saiu e falta o vendedor agendar a coleta (João 2026-11-12),
                        // ou a coleta agendada passou da hora — faixa vermelha (2026-11-18).
                        if (pesoColeta(j))
                          return (
                            <p
                              className="mb-2 rounded-lg bg-red-600 text-white text-xs font-extrabold tracking-wide text-center px-2 py-1.5 animate-pulse shadow-lg shadow-red-900/40"
                              title={pesoColeta(j) === 2 ? 'A coleta agendada passou da hora — abra o card e reagende' : 'A NF saiu — abra o card e agende a coleta'}
                            >
                              {pesoColeta(j) === 2 ? `⏰ COLETA ATRASADA — REAGENDAR · pedido ${j.pedido}` : `📅 AGENDAR COLETA AGORA · pedido ${j.pedido}`}
                              {j.total > 1 ? ` (+${j.total - 1})` : ''}
                            </p>
                          )
                        return (
                          <p
                            className={`text-[11px] font-medium rounded-lg px-2 py-1 mb-2 border ${j.atrasado ? 'text-red-300 bg-red-900/20 border-red-700/40' : 'text-cyan-300 bg-cyan-900/15 border-cyan-700/30'}`}
                            title="Onde está o pedido no SAP/estoque — abra o card para ver a jornada"
                          >
                            📦 Pedido {j.pedido} · {j.texto}
                            {j.total > 1 ? ` (+${j.total - 1})` : ''}
                          </p>
                        )
                      })()}
                      {(() => {
                        const g = garantiaDoCard.get(`${card.clienteId}:${card.mesReferencia}`)
                        if (!g) return null
                        return (
                          <p className="text-xs text-indigo-200 bg-indigo-900/25 border border-indigo-700/40 rounded-lg px-2 py-1 mb-2" title="Pedido de garantia no SAP — não conta como venda nem na meta">
                            🛡 Garantia · pedido {g.ultimo}
                            {g.qtd > 1 ? ` (+${g.qtd - 1})` : ''}
                          </p>
                        )
                      })()}
                      {(() => {
                        const cq = cotacaoDoCard.get(`${card.clienteId}:${card.mesReferencia}`)
                        // Em Fechado aparece só o nº do pedido (financeiro, 2026-11-13).
                        if (!cq || card.etapa === 'fechado') return null
                        return (
                          <p
                            className="text-xs text-sky-200 bg-sky-900/20 border border-sky-700/40 rounded-lg px-2 py-1 mb-2"
                            title={`${cq.qtd} cotação(ões) no SAP neste mês (${cq.abertas} aberta(s)), total ${formatarMoeda(cq.valor)} — abra o card para ver os itens`}
                          >
                            📝 Cotação SAP nº {cq.ultima.numero} · {formatarMoeda(cq.ultima.valor)} · {STATUS_COTACAO_SAP[cq.ultima.status] ?? cq.ultima.status}
                            {cq.qtd > 1 ? ` (+${cq.qtd - 1})` : ''}
                          </p>
                        )
                      })()}
                      {(() => {
                        const cc = cotacaoCrmDoCard.get(`${card.clienteId}:${card.mesReferencia.slice(0, 7)}`)
                        if (!cc || card.etapa === 'fechado') return null
                        return (
                          <p className="text-xs text-emerald-200 bg-emerald-900/20 border border-emerald-700/40 rounded-lg px-2 py-1 mb-2" title="Cotação feita no CRM — abra o card para ver">
                            🧾 Cotação nº {cc.ultima.id} · {formatarMoeda(cc.ultima.total)} · {STATUS_COTACAO_CRM[cc.ultima.status] ?? cc.ultima.status}
                            {cc.qtd > 1 ? ` (+${cc.qtd - 1})` : ''}
                          </p>
                        )
                      })()}
                      {card.proximoCompromisso && (() => {
                        const cp = formatarProximoCompromisso(card.proximoCompromisso.dataHora)
                        return (
                          <div
                            className={`flex items-center gap-1 text-xs font-medium rounded-lg px-2 py-1 mb-2 border ${
                              cp.atrasado
                                ? 'bg-red-900/20 border-red-700/40 text-red-300'
                                : cp.hoje
                                  ? 'bg-gold-900/20 border-gold-600/40 text-gold-300'
                                  : 'bg-blue-900/20 border-blue-700/40 text-blue-300'
                            }`}
                          >
                            <span>{COMPROMISSO_ICONE[card.proximoCompromisso.tipo]}</span>
                            <span className="truncate min-w-0">
                              {cp.texto} · {card.proximoCompromisso.titulo}
                            </span>
                          </div>
                        )
                      })()}
                      {card.cadastroRapido && (
                        <p className="text-xs text-gold-400 mb-1" title="Cadastrado rápido via Negociações/Liberação de Crédito — falta completar o cadastro">
                          🆕 Cadastro rápido — completar dados
                        </p>
                      )}
                      {card.importadoRecentemente && (
                        <p className="text-xs text-cyan-400 mb-1" title="Cliente adicionado por importação de planilha">
                          🆕 Adicionado recentemente
                        </p>
                      )}
                      {card.cadastroCrm && (() => {
                        // Datas gravadas em UTC → dia/mês de Brasília.
                        const dm = new Date(`${card.cadastroCrm.em.replace(' ', 'T')}Z`).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })
                        return card.cadastroCrm.status === 'aguardando' ? (
                          <p className="text-[11px] font-semibold text-sky-200 bg-sky-900/30 border border-sky-600/50 rounded px-1.5 py-0.5 mb-1" title="Cadastro enviado pelo CRM — esperando a aprovação do financeiro (Isa). Até aprovar, não dá pra enviar cotação nem gerar pedido.">
                            ⏳ Cadastro aguardando aprovação · {dm}
                          </p>
                        ) : card.cadastroCrm.status === 'devolvido' ? (
                          <p className="text-[11px] font-semibold text-red-200 bg-red-900/30 border border-red-600/50 rounded px-1.5 py-0.5 mb-1" title="O financeiro devolveu o cadastro — corrija em Cadastro de clientes e reenvie.">
                            ❗ Cadastro devolvido — corrigir
                          </p>
                        ) : (
                          <p className="text-[11px] font-semibold text-green-200 bg-green-900/30 border border-green-600/50 rounded px-1.5 py-0.5 mb-1" title="Cliente cadastrado pelo CRM e aprovado pelo financeiro (o selo fica 30 dias).">
                            ✅ Cadastrado pelo CRM · {dm}
                          </p>
                        )
                      })()}
                      {card.novoDoSapEm && (
                        <p className="text-xs text-teal-400 mb-1" title="Cliente cadastrado no SAP e puxado sozinho para o CRM — some quando alguém editar o cadastro">
                          🆕 Novo do SAP · {card.novoDoSapEm.slice(8, 10)}/{card.novoDoSapEm.slice(5, 7)}
                          {card.novoDoSapEm.length > 10 && ` às ${card.novoDoSapEm.slice(11, 16)}`}
                        </p>
                      )}
                      {card.carregadoMesAnterior && (
                        <p className="text-xs text-amber-500 mb-1">Carregado do mês anterior</p>
                      )}
                      {card.soAVista && (
                        <p className="text-[11px] text-amber-200/90 bg-amber-900/20 border border-amber-700/40 rounded px-1.5 py-0.5 mb-1" title="Limite de crédito R$ 0 no SAP: venda a prazo é recusada. À vista passa; a prazo precisa de liberação do financeiro (pela Cotação).">
                          💳 Só à vista (sem limite de crédito no SAP)
                        </p>
                      )}
                      {card.limiteCreditoEstourado && (
                        <p
                          className="text-[11px] font-semibold text-red-200 bg-red-900/30 border border-red-700/60 rounded px-1.5 py-0.5 mb-1"
                          title={`Limite ${formatarMoeda(card.limiteCreditoEstourado.limite)} · usado ${formatarMoeda(card.limiteCreditoEstourado.usado)} — o SAP pode recusar pedido a prazo. Fale com o financeiro.`}
                        >
                          ⚠ Sem limite de crédito no SAP (limite {formatarMoeda(card.limiteCreditoEstourado.limite)} · usado {formatarMoeda(card.limiteCreditoEstourado.usado)})
                        </p>
                      )}

                      {ultimoContato && (
                        <div className="bg-dark-900/60 rounded-lg px-2 py-1.5 mt-2 mb-2">
                          <div className="flex items-center gap-1 text-xs text-dark-400">
                            <span>{TIPO_ICONE[ultimoContato.tipo]}</span>
                            <span>{timeAgo(ultimoContato.dataHora)}</span>
                            {pendente && (
                              <span className="text-amber-400 font-medium">· ⏳ aguardando confirmação</span>
                            )}
                          </div>
                          <p className="text-xs text-dark-300 line-clamp-2 mt-0.5">{ultimoContato.observacao}</p>
                        </div>
                      )}

                      {ehBalcao ? (
                        <p className="text-xs text-cyan-300">
                          🧾 Venda em {diaVenda.slice(8, 10)}/{diaVenda.slice(5, 7)}
                          {vendaBalcao && ` às ${vendaBalcao.dataFechamento.slice(11, 16)}`}
                          {vendaBalcao?.condicaoPagamento && ` · ${vendaBalcao.condicaoPagamento}`}
                        </p>
                      ) : (
                        <>
                          <p className={`text-xs ${corUrgencia(card.diasSemContato)}`}>
                            {card.diasSemContato === null ? 'Nunca contatado' : `${card.diasSemContato} dia(s) sem contato`}
                          </p>
                          <p className="text-xs text-dark-100 font-medium">{pluralizar(card.qtdTentativasContato, 'contato', 'contatos')} no mês</p>
                          <p className="text-xs text-dark-500">{pluralizar(tentativasNaEtapaAtual(card), 'tentativa', 'tentativas')} nesta etapa</p>
                        </>
                      )}
                      {sugestao && (
                        <p className="text-xs text-gold-300 bg-gold-900/10 border border-gold-700/30 rounded-lg px-2 py-1 mt-2">{sugestao}</p>
                      )}
                      {mostrarFaturamento && (card.etapa === 'fechado' || card.etapa === 'faturamento') && card.vendas.length > 0 && (
                        <BadgeFaturamento venda={card.vendas[card.vendas.length - 1]} />
                      )}
                      {ehLojaFisicaPosVenda && (card.etapa === 'fechado' || card.etapa === 'faturamento') && card.vendas.length > 0 && !card.clienteBalcao && (
                        clientesComMaquina.has(card.clienteId) ? (
                          <button onClick={(e) => { e.stopPropagation(); setCadastrarMaquina(card) }} className="mt-2 text-[11px] px-2 py-0.5 rounded-md border border-teal-600/40 bg-teal-500/10 text-teal-300" title="Já está no Pós-venda. Clique para cadastrar outra máquina.">
                            🔧 Máquina no pós-venda
                          </button>
                        ) : (
                          <button onClick={(e) => { e.stopPropagation(); setCadastrarMaquina(card) }} className="mt-2 text-xs px-2 py-1 rounded-md border border-teal-500/60 bg-teal-500/15 text-teal-200 hover:bg-teal-500/25 font-medium">
                            🔧 Vendeu compressor? Cadastrar máquina
                          </button>
                        )
                      )}
                      <div className="flex items-center justify-between mt-2">
                        <div>
                          {card.valorOrcado != null && (
                            <p className="inline-block text-xs font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-md px-1.5 py-0.5">
                              Orçado {formatarMoeda(card.valorOrcado)}
                            </p>
                          )}
                          {card.valorFechadoTotal > 0 && (
                            <p className="text-xs text-green-400">
                              Fechado: {formatarMoeda(card.valorFechadoTotal)}
                              {card.vendas.length > 1 && ` (${card.vendas.length} vendas)`}
                            </p>
                          )}
                          {/* NF na frente do card (pedido do João, 2026-11-16) — vem do SAP
                              sozinha quando o pedido é faturado, ou do que o vendedor digitou. */}
                          {card.vendas.some((v) => v.numeroNotaFiscal) && (
                            <p className="text-xs text-sky-300">
                              🧾 NF {card.vendas.filter((v) => v.numeroNotaFiscal).map((v) => v.numeroNotaFiscal).join(', ')}
                            </p>
                          )}
                          {/* Odin Compressores (Carteira da Bruna) — cada venda vira um Pedido
                              de verdade sozinha; link direto pra acompanhar lá. */}
                          {card.vendas.some((v) => v.convertidoParaOrdemId) && (
                            <p className="text-xs flex flex-wrap gap-x-2">
                              {card.vendas
                                .filter((v) => v.convertidoParaOrdemId)
                                .map((v) => (
                                  <Link
                                    key={v.id}
                                    to={`/${user?.role === 'admin' ? 'admin' : 'vendedor'}/ordens/${v.convertidoParaOrdemId}`}
                                    className="text-blue-400 hover:underline"
                                  >
                                    Ver Pedido #{v.convertidoParaOrdemId}
                                  </Link>
                                ))}
                            </p>
                          )}
                        </div>
                        <ContatoButtons
                          telefone={card.telefoneWhatsapp}
                          telefonesExtras={card.telefonesExtras}
                          email={card.email}
                          emailsExtras={card.emailsExtras}
                          clienteId={card.clienteId}
                          funilMensalId={card.funilMensalId}
                        />
                      </div>
                    </div>
                    </Fragment>
                  )
                })}
                {colCards.length > cardsVisiveis.length && (
                  <button
                    type="button"
                    onClick={() => setExtrasPorColuna((prev) => ({ ...prev, [etapa.value]: (prev[etapa.value] ?? 0) + (limitePorColuna ?? 0) }))}
                    className="w-full rounded-xl border border-dashed border-dark-600 py-2 text-xs text-dark-400 hover:text-gold-400 hover:border-gold-600/50 transition-colors"
                  >
                    Mostrar mais ({colCards.length - cardsVisiveis.length} restantes)
                  </button>
                )}
                {colCards.length === 0 && (
                  <div className="h-20 border-2 border-dashed border-dark-700 rounded-xl flex items-center justify-center text-dark-600 text-xs">
                    Vazio
                  </div>
                )}
              </div>
            </div>
            {/* Agendamentos de peças (Odin Compressores) — entre Novo e Abordagem, pedido do João 2026-10-29. */}
            {etapa.value === 'novo' && ehOdinCompressores && !apenasEtapas && (
              <ColunaAgendamentosPecas vendedorId={coberturaVendedorId} todos={coberturaTodos} busca={termo} />
            )}
            </Fragment>
          )
        })}
      </div>

      {cadastrarMaquina && (
        <ModalCadastrarMaquina
          clienteId={cadastrarMaquina.clienteId}
          clienteNome={cadastrarMaquina.razaoSocial}
          funilMensalId={cadastrarMaquina.funilMensalId}
          venda={cadastrarMaquina.vendas[cadastrarMaquina.vendas.length - 1]}
          onClose={() => setCadastrarMaquina(null)}
        />
      )}

      {cardAberto && (
        <CardModal
          key={cardAberto.funilMensalId}
          card={cardAberto}
          mostrarFaturamento={mostrarFaturamento}
          mostrarConsumidorFinalLoja={mostrarConsumidorFinalLoja}
          mostrarOutrasLinhas={mostrarOutrasLinhas}
          apenasEtapas={apenasEtapas}
          onClose={() => setCardAbertoId(null)}
          onChanged={() => {
            invalidarTudo()
            setCardAbertoId(null)
          }}
        />
      )}
    </div>
  )
}

// Botão de anexar PDF bem visível (antes era só o `<input type="file">` cru
// do navegador, discreto e fácil de passar batido) — pedido direto do João.
function AnexoPdfInput({
  label,
  nomeArquivo,
  onSelecionar,
}: {
  label: string
  nomeArquivo?: string
  onSelecionar: (arquivo: File | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm text-dark-200 font-medium">{label}</label>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        onChange={(e) => onSelecionar(e.target.files?.[0] ?? null)}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex items-center gap-2 border-2 border-dashed border-gold-600/50 hover:border-gold-500 hover:bg-gold-900/10 rounded-xl px-4 py-3 text-sm text-gold-300 font-medium transition-all"
      >
        <Paperclip size={18} />
        {nomeArquivo ? `📎 ${nomeArquivo}` : 'Clique para anexar o PDF'}
      </button>
    </div>
  )
}

const TIPO_COMPROVANTE_LABEL: Record<string, string> = { cupom_fiscal: 'Cupom Fiscal (modelo 65)', nota_fiscal: 'Nota Fiscal (modelo 55)' }
const TIPO_COMPROVANTE_OPTIONS = [
  { value: 'nota_fiscal', label: '55 - Nota Fiscal (NF-e)' },
  { value: 'cupom_fiscal', label: '65 - Cupom Fiscal (NFC-e)' },
]

// Aparece "fora do card" (na frente do Kanban, sem abrir o modal) — pedido
// direto do João. Mostra o status de faturamento da venda mais recente do
// card, só na etapa Faturamento.
// Adiantamento PIX: o vendedor anexa o comprovante do PIX da venda à vista /
// entrada + boleto. Sem ele a NF e a expedição ficam travadas; o financeiro
// confere na tela Adiantamento PIX.
function ComprovantePix({ venda, onMudou }: { venda: Card['vendas'][number]; onMudou: () => void }) {
  const pix = venda.pix!
  const [enviando, setEnviando] = useState(false)
  const anexar = trpc.adiantamentoPix.anexar.useMutation({
    onSuccess: (_r, vars) => (toast.success(vars.arquivos.length > 1 ? `${vars.arquivos.length} arquivos anexados — o financeiro vai conferir` : 'Comprovante anexado — o financeiro vai conferir'), onMudou()),
    onError: (e) => toast.error(e.message),
  })
  const remover = trpc.adiantamentoPix.removerComprovante.useMutation({ onSuccess: () => onMudou(), onError: (e) => toast.error(e.message) })
  const garantia = trpc.adiantamentoPix.marcarGarantia.useMutation({
    onSuccess: () => (toast.success('Marcado como garantia — liberado, não precisa de comprovante'), setConfirmaGarantia(false), onMudou()),
    onError: (e) => toast.error(e.message),
  })
  const [confirmaGarantia, setConfirmaGarantia] = useState(false)
  const balcao = trpc.adiantamentoPix.marcarBalcao.useMutation({
    onSuccess: (_r, vars) => (toast.success(vars.clienteBalcao ? 'Marcado: cliente no balcão — o financeiro confere primeiro' : 'Desmarcado'), onMudou()),
    onError: (e) => toast.error(e.message),
  })
  const checkBalcao = (
    <CheckBalcao marcado={!!pix.clienteBalcao} onChange={(v) => !balcao.isPending && balcao.mutate({ vendaId: venda.id, clienteBalcao: v })} texto="apita um alarme pro financeiro conferir este PIX na hora." />
  )
  // Pode escolher várias imagens de uma vez (e anexar mais depois, até o financeiro conferir).
  const enviar = async (lista: FileList | null) => {
    const files = lista ? Array.from(lista) : []
    if (!files.length) return
    setEnviando(true)
    try {
      const arquivos: { path: string; nome: string }[] = []
      for (const f of files) {
        const form = new FormData()
        form.append('file', f)
        const r = await fetch('/upload/lead-attachment', { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('odin_token')}` }, body: form })
        if (!r.ok) throw new Error(`Falha ao enviar ${f.name}`)
        const j = (await r.json()) as { path: string; originalName?: string }
        arquivos.push({ path: j.path, nome: j.originalName || f.name })
      }
      await anexar.mutateAsync({ vendaId: venda.id, arquivos })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }
  const tipo = pix.tipo === 'entrada_boleto' ? 'entrada + boleto' : 'à vista'
  const urlDe = (p: string) => (p.startsWith('/') || p.startsWith('http') ? p : `/uploads/${p}`)
  const arquivos = pix.comprovantes ?? []
  if (pix.status === 'aguardando')
    return (
      <div className="rounded-lg border border-red-500/70 bg-red-900/25 px-2.5 py-2 space-y-1.5">
        <p className="text-xs font-bold text-red-200">🔴 FALTA COMPROVANTE DO PIX</p>
        <p className="text-[11px] text-amber-200/90">
          Venda {tipo}{pix.tipo === 'entrada_boleto' ? ' (comprovante da entrada)' : ''}. Sem o comprovante (e a conferência do financeiro) <b>NÃO SAI NOTA</b> e a expedição <b>NÃO TERMINA</b>.
        </p>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-dark-900 hover:bg-amber-400">
          {enviando ? 'Enviando…' : '📎 Anexar comprovante(s) do PIX'}
          <input type="file" multiple accept="image/*,application/pdf" className="hidden" disabled={enviando} onChange={(e) => (enviar(e.target.files), (e.target.value = ''))} />
        </label>
        <p className="text-[10px] text-amber-200/70">Dá pra escolher várias imagens de uma vez.</p>
        {checkBalcao}
        {/* João, 2026-12-01: sem conseguir anexar aqui, manda pra Rubia pelo chat — mas fica registrado como erro do processo. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <ConversarSobreIssoButton tipoOrigem="pix_comprovante" idOrigem={venda.id} rotulo="Mandar o comprovante pra Rubia (chat)" titulo="Comprovante do PIX — conversa com o Financeiro" className="inline-flex items-center gap-1 rounded-lg border border-amber-500/60 px-2 py-1 text-[11px] text-amber-100 hover:bg-amber-900/40" />
          <span className="text-[10px] text-amber-200/70">— conta como erro do processo; o certo é anexar aqui.</span>
        </div>
        {/* Garantia não tem PIX (João, 2026-11-24): o vendedor avisa e já sai conferida (2026-11-25). */}
        {confirmaGarantia ? (
          <div className="rounded-lg border border-amber-500/60 bg-dark-900/60 p-2 space-y-1.5">
            <p className="text-[11px] text-amber-100">Confirma que esta venda é <b>garantia</b> e não vai ter comprovante de PIX? Ela é liberada na hora (fica registrado que foi você).</p>
            <div className="flex gap-1.5">
              <button type="button" className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-dark-900 hover:bg-amber-400 disabled:opacity-60" disabled={garantia.isPending} onClick={() => garantia.mutate({ vendaId: venda.id })}>
                Sim, é garantia
              </button>
              <button type="button" className="rounded-lg px-2.5 py-1 text-[11px] text-amber-200 hover:text-white" onClick={() => setConfirmaGarantia(false)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="block text-[11px] font-medium text-amber-200 underline hover:text-white" onClick={() => setConfirmaGarantia(true)}>
            🛡 Não vai ter comprovante — é garantia
          </button>
        )}
      </div>
    )
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${pix.status === 'conferido' ? 'border-green-700/40 bg-green-900/15 text-green-300' : 'border-amber-500/60 bg-amber-900/25 text-amber-200'}`}>
      <span>
        {pix.garantia
          ? pix.status === 'conferido'
            ? pix.motivo === 'brinde'
              ? '🎁 Brinde — sem PIX, liberado'
              : '🛡 Garantia — sem PIX, liberado'
            : '🛡 Garantia, sem comprovante · financeiro conferindo'
          : pix.status === 'conferido'
            ? '🟢 Comprovante do PIX anexado e conferido'
            : '🟡 Comprovante anexado · aguardando conferir'}
      </span>
      {pix.garantia && (
        <button type="button" className="text-dark-300 hover:text-white underline" title="Não era garantia/brinde: volta a pedir o comprovante" onClick={() => remover.mutate({ vendaId: venda.id })}>
          desfazer
        </button>
      )}
      {arquivos.map((a, i) => (
        <span key={a.path} className="inline-flex items-center gap-1">
          <a href={urlDe(a.path)} target="_blank" rel="noreferrer" className="underline" title={a.nome ?? undefined}>
            {arquivos.length > 1 ? `ver ${i + 1}` : 'ver'}
          </a>
          {pix.status === 'anexado' && (
            <button type="button" className="text-dark-400 hover:text-red-400" title="Tirar este arquivo" onClick={() => remover.mutate({ vendaId: venda.id, path: a.path })}>
              ×
            </button>
          )}
        </span>
      ))}
      {pix.status === 'anexado' && (
        <label className="cursor-pointer text-dark-300 hover:text-white underline">
          {enviando ? 'enviando…' : '+ anexar mais'}
          <input type="file" multiple accept="image/*,application/pdf" className="hidden" disabled={enviando} onChange={(e) => (enviar(e.target.files), (e.target.value = ''))} />
        </label>
      )}
      {pix.status === 'anexado' && !pix.garantia && <div className="basis-full">{checkBalcao}</div>}
    </div>
  )
}

function BadgeFaturamento({ venda }: { venda: { tipoComprovante: string | null; faturado: boolean } }) {
  if (venda.faturado) {
    return (
      <p className="text-xs font-medium text-green-400 bg-green-900/20 border border-green-700/30 rounded-lg px-2 py-1 mt-2">
        ✅ Faturado{venda.tipoComprovante ? ` (${TIPO_COMPROVANTE_LABEL[venda.tipoComprovante]})` : ''}
      </p>
    )
  }
  if (venda.tipoComprovante) {
    return (
      <p className="text-xs font-medium text-amber-400 bg-amber-900/20 border border-amber-700/30 rounded-lg px-2 py-1 mt-2">
        ⏳ Aguardando faturar ({TIPO_COMPROVANTE_LABEL[venda.tipoComprovante]})
      </p>
    )
  }
  return (
    <p className="text-xs font-medium text-dark-400 bg-dark-900/40 border border-dark-700 rounded-lg px-2 py-1 mt-2">
      ⏳ Selecionar cupom/nota fiscal
    </p>
  )
}

// Controles de dentro do card (modal) pra etapa Faturamento — mesma venda do
// BadgeFaturamento (que mostra o resumo fora do card), aqui dá pra editar.
function ControleFaturamento({ venda }: { venda: { id: number; tipoComprovante: string | null; faturado: boolean } }) {
  const utils = trpc.useUtils()
  const mut = trpc.vendas.atualizarFaturamento.useMutation({
    onSuccess() {
      utils.funil.meuFunil.invalidate()
      utils.funil.funilPorVendedor.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  return (
    <div className="flex items-center gap-3 pt-1.5 border-t border-dark-700/60">
      <div className="flex-1">
        <Select
          value={venda.tipoComprovante ?? ''}
          onChange={(e) => mut.mutate({ vendaId: venda.id, tipoComprovante: e.target.value as any })}
          placeholder="Cupom ou nota fiscal?"
          options={TIPO_COMPROVANTE_OPTIONS}
        />
      </div>
      <label className="flex items-center gap-1.5 text-xs text-dark-200 whitespace-nowrap">
        <input
          type="checkbox"
          className="accent-gold-500"
          checked={venda.faturado}
          onChange={(e) => mut.mutate({ vendaId: venda.id, faturado: e.target.checked })}
        />
        Faturado
      </label>
    </div>
  )
}

function ItensPedidoEditor({
  itens,
  onChange,
  valorFechado,
}: {
  itens: { descricao: string; quantidade: string; valorUnitario: string }[]
  onChange: (itens: { descricao: string; quantidade: string; valorUnitario: string }[]) => void
  // Valor fechado da venda (mesmo campo do formulário, string ainda não
  // convertida) — opcional só porque nem todo lugar que usa esse editor
  // ainda tem o campo preenchido no momento da renderização.
  valorFechado?: string
}) {
  const { data: catalogo } = trpc.maquinas.listaCatalogoItens.useQuery()

  function atualizarItem(indice: number, campo: 'descricao' | 'quantidade' | 'valorUnitario', valor: string) {
    onChange(itens.map((item, i) => (i === indice ? { ...item, [campo]: valor } : item)))
  }

  // Alerta cedo quando um item extraído do PDF (ou digitado errado) sai da
  // escala — achado do João, 2026-09-11: um valor unitário mal lido pela IA
  // inflou o total de um item pra R$ 781 mil no relatório "Itens mais
  // comprados", sem ninguém perceber antes de salvar. Não bloqueia (frete,
  // desconto e item sem PDF fazem a soma legitimamente não bater 100%), só
  // avisa quando a diferença é grande demais pra ser só isso.
  const somaItens = itens.reduce((acc, item) => {
    const qtd = parseValorBr(item.quantidade)
    const unit = parseValorBr(item.valorUnitario)
    return acc + (Number.isNaN(qtd) ? 0 : qtd) * (Number.isNaN(unit) ? 0 : unit)
  }, 0)
  const valorFechadoNum = valorFechado ? parseValorBr(valorFechado) : NaN
  const divergeMuito =
    somaItens > 0 && !Number.isNaN(valorFechadoNum) && valorFechadoNum > 0 && Math.abs(somaItens - valorFechadoNum) / valorFechadoNum > 0.3

  return (
    <div className="space-y-2">
      <label className="text-sm text-dark-200 font-medium">Itens do pedido (opcional)</label>
      {!!catalogo?.length && (
        <datalist id="catalogo-itens-pedido">
          {catalogo.map((c) => (
            <option key={c.id} value={c.modelo}>
              {c.categoria ?? c.linha ?? ''}
            </option>
          ))}
        </datalist>
      )}
      {itens.map((item, i) => (
        <div key={i} className="grid grid-cols-[1fr_70px_90px_auto] gap-1.5 items-center">
          <Input
            placeholder="Descrição"
            value={item.descricao}
            onChange={(e) => atualizarItem(i, 'descricao', e.target.value)}
            list={catalogo?.length ? 'catalogo-itens-pedido' : undefined}
          />
          <Input placeholder="Qtd" type="text" inputMode="decimal" value={item.quantidade} onChange={(e) => atualizarItem(i, 'quantidade', e.target.value)} />
          <Input
            placeholder="1.250,50"
            type="text"
            inputMode="decimal"
            value={item.valorUnitario}
            onChange={(e) => atualizarItem(i, 'valorUnitario', e.target.value)}
          />
          <button type="button" onClick={() => onChange(itens.filter((_, idx) => idx !== i))} className="text-red-400 hover:text-red-300 text-xs">
            Remover
          </button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => onChange([...itens, { descricao: '', quantidade: '', valorUnitario: '' }])}
      >
        + Adicionar item
      </Button>
      {somaItens > 0 && (
        <p className={`text-xs ${divergeMuito ? 'text-red-400 font-semibold' : 'text-dark-500'}`}>
          Soma dos itens: {formatarMoeda(somaItens)}
          {divergeMuito && ' ⚠️ muito diferente do valor fechado — confira se algum valor unitário foi lido/digitado errado antes de salvar.'}
        </p>
      )}
      <p className="text-xs text-dark-500">
        Não precisa listar tudo — os itens informados aqui alimentam o relatório de produtos mais vendidos.
        {!!catalogo?.length && ' Comece a digitar pra puxar do catálogo cadastrado.'}
      </p>
    </div>
  )
}

const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

// Trava de venda em card de mês passado (pedido do João, 2026-10-22) — ver
// dataFechamentoDoCard no servidor. Pergunta se a venda é mesmo daquele mês;
// se for, pede a data do pedido dentro dele; se não, manda registrar no card
// do mês atual.
function AvisoCardMesPassado({
  mesReferencia,
  escolha,
  setEscolha,
  data,
  setData,
}: {
  mesReferencia: string
  escolha: 'sim' | 'nao' | null
  setEscolha: (v: 'sim' | 'nao' | null) => void
  data: string
  setData: (v: string) => void
}) {
  const [ano, mes] = mesReferencia.split('-').map(Number)
  const nomeMes = NOMES_MES[mes - 1]
  const nomeMesAtual = NOMES_MES[Number(hojeBrString().slice(5, 7)) - 1]
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  const mm = String(mes).padStart(2, '0')
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
      <p className="text-sm font-semibold text-amber-200">
        ⚠️ Este card é de {nomeMes}/{ano}. Essa venda é de {nomeMes}?
      </p>
      {escolha === null && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => setEscolha('sim')}>
            Sim, é de {nomeMes}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => setEscolha('nao')}>
            Não, é de {nomeMesAtual}
          </Button>
        </div>
      )}
      {escolha === 'sim' && (
        <div className="space-y-1">
          <Input
            label={`Data do pedido (dentro de ${nomeMes}) — obrigatória`}
            type="date"
            min={`${ano}-${mm}-01`}
            max={`${ano}-${mm}-${ultimoDia}`}
            value={data}
            onChange={(e) => setData(e.target.value)}
          />
          <button type="button" className="text-xs text-dark-400 underline" onClick={() => setEscolha(null)}>
            Voltar
          </button>
        </div>
      )}
      {escolha === 'nao' && (
        <div className="space-y-1">
          <p className="text-xs text-amber-100">
            Então registre no card de <b>{nomeMesAtual}</b>: feche esta janela, troque o mês do Kanban para {nomeMesAtual} (no canto de cima) e abra
            este cliente lá. Assim a venda conta no mês certo e aparece no Kanban.
          </p>
          <button type="button" className="text-xs text-dark-400 underline" onClick={() => setEscolha(null)}>
            Voltar
          </button>
        </div>
      )}
    </div>
  )
}

// Igual a EMPRESAS_EXIGEM_NUMERO_PEDIDO em server/src/router/vendas.ts.
const EMPRESAS_EXIGEM_NUMERO_PEDIDO = ['compretec-loja-fisica', 'joitec', 'odin-tubos', 'joitec-automacao', 'odin-compressores']

function CardModal({
  card,
  onClose,
  onChanged,
  mostrarFaturamento,
  mostrarConsumidorFinalLoja,
  mostrarOutrasLinhas,
  apenasEtapas,
}: {
  card: Card
  onClose: () => void
  onChanged: () => void
  mostrarFaturamento?: boolean
  mostrarConsumidorFinalLoja?: boolean
  mostrarOutrasLinhas?: boolean
  apenasEtapas?: string[]
}) {
  const etapasVisiveis = apenasEtapas
    ? ETAPAS.filter((e) => apenasEtapas.includes(e.value))
    : ETAPAS.filter((e) => (e.value === 'faturamento' ? mostrarFaturamento : true))
        .filter((e) => (e.value === 'consumidor_final_loja' ? mostrarConsumidorFinalLoja : true))
        .filter((e) => (e.value === 'outras_linhas_ppr_verde' ? mostrarOutrasLinhas : true))
        .filter((e) => !(mostrarConsumidorFinalLoja && ETAPAS_FORA_LOJA_FISICA.includes(e.value) && card.etapa !== e.value))
  const { user, empresaAtivaId } = useAuth()
  const { data: empresasLista } = trpc.empresas.list.useQuery()
  const exigePedido = !!mostrarFaturamento || EMPRESAS_EXIGEM_NUMERO_PEDIDO.includes(empresasLista?.find((e) => e.id === empresaAtivaId)?.slug ?? '')
  // Excluir card era só pra superAdmin; virou delegável em 2026-09-29 —
  // qualquer admin com a feature 'funil_excluir_card' concedida em
  // Permissões também vê o botão (o backend confere de novo, isso aqui é
  // só pra não mostrar a ação pra quem não pode).
  const { data: minhasFeatures } = trpc.permissoes.minhasPermissoes.useQuery(undefined, {
    enabled: user?.role === 'admin' && !user.superAdmin,
  })
  const podeExcluirCard = !!user?.superAdmin || !!minhasFeatures?.includes('funil_excluir_card')
  const [confirmarExclusaoCard, setConfirmarExclusaoCard] = useState(false)
  const excluirCardMut = trpc.funil.excluirCard.useMutation({
    onSuccess() {
      toast.success('Card excluído')
      onChanged()
    },
    onError(err) {
      toast.error(err.message)
    },
  })
  const utils = trpc.useUtils()
  const [tipo, setTipo] = useState('ligacao')
  const [resultado, setResultado] = useState('')
  const [observacao, setObservacao] = useState('')
  const [etapaSelecionada, setEtapaSelecionada] = useState(card.etapa)
  const [valorOrcado, setValorOrcado] = useState(formatarValorInput(card.valorOrcado))
  const [valorFechado, setValorFechado] = useState('')
  const [condicaoPagamento, setCondicaoPagamento] = useState('')
  const [comprovantesPix, setComprovantesPix] = useState<ArquivoPixNovo[]>([])
  const [balcaoPix, setBalcaoPix] = useState(false)
  const [numeroPedido, setNumeroPedido] = useState('')
  const [tipoComprovante, setTipoComprovante] = useState('')
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfPathEnviado, setPdfPathEnviado] = useState<string | null>(null)
  const [novaVendaAberta, setNovaVendaAberta] = useState(false)
  const cardMesPassado = card.mesReferencia < `${hojeBrString().slice(0, 7)}-01`
  const [escolhaMesPassado, setEscolhaMesPassado] = useState<'sim' | 'nao' | null>(null)
  const [dataPedidoMesPassado, setDataPedidoMesPassado] = useState('')
  function validarMesPassado(): string | null {
    if (!cardMesPassado) return null
    if (escolhaMesPassado === 'nao') return 'Essa venda é do mês atual — registre no card do mês atual (troque o mês do Kanban).'
    if (escolhaMesPassado !== 'sim') return 'Responda o aviso: essa venda é do mês deste card?'
    if (!dataPedidoMesPassado) return 'Informe a data do pedido.'
    return null
  }
  // Hidrata do card quando ele já está Perdido/Consumidor Final (reabrir um
  // card já classificado mostrava os campos em branco, mesmo o motivo já
  // estando salvo — parecia que "não gravou", mas só faltava ler de volta.
  // Categorias antigas (estoque/financeiro/compras) não voltam pro select —
  // reabrir um perdido antigo pede a categoria nova.
  const [motivoPerda, setMotivoPerda] = useState<MotivoPerdaValor>(() => ({
    categoria: ['estoque', 'financeiro', 'compras'].includes(card.motivoPerdaCategoria ?? '') ? '' : card.motivoPerdaCategoria ?? '',
    observacao: card.motivoPerdaObservacao ?? '',
    concorrente: card.motivoPerdaConcorrente ?? '',
    item: card.motivoPerdaItem ?? '',
  }))
  // Perdido com motivo já escrito: não reescreve, só acrescenta (2026-11-27).
  const motivoTravado = card.etapa === 'perdido' && !!card.motivoPerdaObservacao?.trim() && !card.motivoPerdaReclassificar
  const [empresaRepasse, setEmpresaRepasse] = useState(card.empresaRepasse ?? '')
  const [motivoRepasseObs, setMotivoRepasseObs] = useState(card.motivoRepasseObservacao ?? '')
  const [agendarAberto, setAgendarAberto] = useState(false)
  const [itensPedido, setItensPedido] = useState<{ descricao: string; quantidade: string; valorUnitario: string }[]>([])
  const [clienteIdFaturamento, setClienteIdFaturamento] = useState(card.clienteId)
  const [historicoAberto, setHistoricoAberto] = useState(false)
  // Cotações do SAP deste cliente no mês do card (Fase 1, só mostrar).
  const { data: cotacoesDoMes } = trpc.historicoSap.cotacoesDosCards.useQuery({ meses: [card.mesReferencia.slice(0, 7)] }, { staleTime: 2 * 60_000 })
  const cotacaoSapDoCard = cotacoesDoMes?.find((c) => c.clienteId === card.clienteId)
  const { data: cotacoesCrmDoMes } = trpc.cotacoesCrm.doCards.useQuery({ meses: [card.mesReferencia.slice(0, 7)] }, { staleTime: 60_000 })
  const cotacaoCrmDoCard = cotacoesCrmDoMes?.find((c) => c.clienteId === card.clienteId)
  const [cotacoesSapAbertas, setCotacoesSapAbertas] = useState(false)
  const [mostrarRegistroManual, setMostrarRegistroManual] = useState(false)
  const [cancelarAberto, setCancelarAberto] = useState(false)
  const [cancelarNovaEtapa, setCancelarNovaEtapa] = useState<string>('perdido')
  const [cancelarMotivo, setCancelarMotivo] = useState('')
  const [cancelarMotivoPerda, setCancelarMotivoPerda] = useState<MotivoPerdaValor>(MOTIVO_PERDA_VAZIO)

  function invalidarTudo() {
    utils.funil.meuFunil.invalidate()
    utils.funil.funilPorVendedor.invalidate()
    utils.funil.coberturaContatos.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
    utils.compromissos.listar.invalidate()
  }

  const registrarMut = trpc.contatos.registrar.useMutation({
    onSuccess() {
      invalidarTudo()
      onChanged()
      setMostrarRegistroManual(false)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const moverMut = trpc.funil.moverEtapa.useMutation({
    onSuccess(_r, vars) {
      if (vars.etapa === 'fechado') dispararConfete()
      invalidarTudo()
      onChanged()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const cancelarPedidoMut = trpc.funil.cancelarPedidoFechado.useMutation({
    onSuccess(r) {
      toast.success(`Pedido cancelado (${r.vendasCanceladas} venda(s) removida(s) do faturamento).`)
      setCancelarAberto(false)
      invalidarTudo()
      onChanged()
      onClose()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  function handleCancelarPedido() {
    if (!cancelarMotivo.trim()) return toast.error('Explique por que esse pedido está sendo cancelado.')
    if (cancelarNovaEtapa === 'perdido') {
      const erro = erroDoMotivo(cancelarMotivoPerda)
      if (erro) return toast.error(erro)
    }
    cancelarPedidoMut.mutate({
      funilMensalId: card.funilMensalId,
      versao: card.versao,
      novaEtapa: cancelarNovaEtapa as any,
      motivoCancelamento: cancelarMotivo.trim(),
      motivoPerdaCategoria: cancelarNovaEtapa === 'perdido' ? (cancelarMotivoPerda.categoria as any) : undefined,
      motivoPerdaObservacao: cancelarNovaEtapa === 'perdido' ? cancelarMotivoPerda.observacao.trim() : undefined,
      motivoPerdaConcorrente: cancelarNovaEtapa === 'perdido' ? cancelarMotivoPerda.concorrente.trim() || undefined : undefined,
      motivoPerdaItem: cancelarNovaEtapa === 'perdido' ? cancelarMotivoPerda.item.trim() || undefined : undefined,
    })
  }

  const criarOrcamentoMut = trpc.funil.criarOrcamento.useMutation({
    onSuccess() {
      toast.success('Novo orçamento aberto — já aparece como um card separado no Kanban.')
      invalidarTudo()
      onClose()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  // Sobe o PDF pro disco (sempre um upload novo — usado quando o vendedor
  // acabou de escolher o arquivo).
  async function enviarPdf(arquivo: File): Promise<string> {
    const token = localStorage.getItem('odin_token')
    const form = new FormData()
    form.append('file', arquivo)
    const res = await fetch('/upload/pedido', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
    if (!res.ok) throw new Error('Falha ao enviar o PDF.')
    const data = await res.json()
    setPdfPathEnviado(data.path)
    return data.path
  }

  // Reaproveita o path já enviado (evita subir o mesmo arquivo duas vezes ao
  // extrair itens e depois submeter o formulário).
  async function obterPdfPath(): Promise<string> {
    if (pdfPathEnviado) return pdfPathEnviado
    return enviarPdf(pdfFile!)
  }

  const extrairItensMut = trpc.pedidos.extrairItens.useMutation({
    onSuccess(data) {
      if (data.itens.length === 0) {
        toast.error('Não encontrei itens nesse PDF — preencha manualmente.')
        return
      }
      setItensPedido(
        data.itens.map((item) => ({
          descricao: item.descricao,
          quantidade: item.quantidade != null ? String(item.quantidade) : '',
          valorUnitario: item.valorUnitario != null ? String(item.valorUnitario) : '',
        }))
      )
      // Na Negociação ainda não existe uma venda pra gravar os itens de
      // verdade (a tabela de itens exige uma venda fechada) — o PDF serve só
      // pra sugerir o valor orçado automaticamente. Só preenche se o
      // vendedor ainda não tinha digitado nada, pra não sobrescrever à toa.
      if (etapaSelecionada === 'negociacao' && !valorOrcado) {
        const soma = data.itens.reduce((acc, item) => acc + (item.quantidade ?? 1) * (item.valorUnitario ?? 0), 0)
        if (soma > 0) setValorOrcado(String(soma))
      }
      // Fora de Negociação é fechamento de verdade — sugere condição de
      // pagamento e valor total lidos do PDF, sempre revisável antes de
      // salvar. Só preenche o que o vendedor ainda não tinha digitado.
      if (etapaSelecionada !== 'negociacao') {
        if (data.condicaoPagamento && !condicaoPagamento) setCondicaoPagamento(data.condicaoPagamento)
        if (data.valorTotal != null && !valorFechado) setValorFechado(formatarValorInput(data.valorTotal))
      }
      toast.success(`${data.itens.length} item(ns) extraído(s) do PDF — confira antes de salvar.`)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const anexarPropostaMut = trpc.funil.anexarProposta.useMutation({
    onSuccess() {
      toast.success('PDF anexado e salvo.')
      invalidarTudo()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  // Dispara sozinho assim que o vendedor anexa o PDF — não precisa clicar em
  // nada, só conferir o resultado antes de salvar. `persistirComoProposta`
  // só é true no anexo da etapa Negociação: salva o caminho na hora (em vez
  // de esperar o "Salvar etapa"), porque um card que já está em Negociação
  // não necessariamente dispara nenhum submit depois do anexo.
  async function handleArquivoSelecionado(arquivo: File | null, persistirComoProposta = false) {
    setPdfFile(arquivo)
    setPdfPathEnviado(null)
    if (!arquivo) return
    try {
      const caminho = await enviarPdf(arquivo)
      extrairItensMut.mutate({ path: caminho })
      if (persistirComoProposta) {
        anexarPropostaMut.mutate({ funilMensalId: card.funilMensalId, pdfPropostaPath: caminho })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao enviar o PDF.')
    }
  }

  async function handleExtrairItens() {
    if (!pdfFile) return toast.error('Selecione o PDF do pedido primeiro.')
    try {
      const caminho = await obterPdfPath()
      extrairItensMut.mutate({ path: caminho })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao enviar o PDF.')
    }
  }

  const editarContatoMut = trpc.contatos.editar.useMutation({
    onSuccess() {
      invalidarTudo()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  // Confirmar um contato pendente tira o cliente de "Novo" automaticamente
  // (regra pedida: confirmar já conta como ter feito a primeira abordagem).
  const confirmarContatoMut = trpc.contatos.confirmar.useMutation({
    onSuccess() {
      invalidarTudo()
      if (card.etapa === 'novo') {
        moverMut.mutate({ funilMensalId: card.funilMensalId, versao: card.versao, etapa: 'abordagem' })
      }
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const excluirContatoMut = trpc.contatos.excluir.useMutation({
    onSuccess() {
      invalidarTudo()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  function handleRegistrar(e: React.FormEvent) {
    e.preventDefault()
    if (!observacao.trim()) return toast.error('A observação é obrigatória.')
    registrarMut.mutate({
      funilMensalId: card.funilMensalId,
      tipo: tipo as any,
      resultado: (resultado || undefined) as any,
      observacao,
    })
  }

  // Em Novo/Abordagem o vendedor tinha que abrir o card 2x: uma pra
  // registrar o contato, outra pra mover a etapa. Esse botão junta os dois
  // num clique só — só existe pra essas duas etapas porque as seguintes
  // (fechado, perdido, consumidor final) exigem campo extra obrigatório que
  // não cabe nesse formulário simples.
  const PROXIMA_ETAPA_RAPIDA: Record<string, string> = { novo: 'abordagem', abordagem: 'interessado' }
  async function handleRegistrarEAvancar() {
    if (!observacao.trim()) return toast.error('A observação é obrigatória.')
    const proxima = PROXIMA_ETAPA_RAPIDA[card.etapa]
    if (!proxima) return
    try {
      await registrarMut.mutateAsync({
        funilMensalId: card.funilMensalId,
        tipo: tipo as any,
        resultado: (resultado || undefined) as any,
        observacao,
      })
      moverMut.mutate({ funilMensalId: card.funilMensalId, versao: card.versao, etapa: proxima as any })
    } catch {
      // erro já mostrado pelo onError do registrarMut
    }
  }

  async function handleMover(e: React.FormEvent) {
    e.preventDefault()
    let pdfPedidoPath: string | undefined
    let pdfPropostaPath: string | undefined

    if (valorOrcado && Number.isNaN(parseValorBr(valorOrcado))) {
      return toast.error('Valor orçado inválido — use só números, ex: 1.250,50.')
    }

    // Card que já tem venda (ex.: pedido do SAP) e saiu de Fechado: volta só
    // mudando a etapa — sem valor, PDF nem venda nova (pedido 9299, 2026-11-11).
    if (etapaSelecionada === 'fechado' && card.etapa !== 'fechado' && card.vendas.length > 0) {
      moverMut.mutate({ funilMensalId: card.funilMensalId, versao: card.versao, etapa: 'fechado' })
      return
    }

    if (etapaSelecionada === 'fechado') {
      const erroMes = validarMesPassado()
      if (erroMes) return toast.error(erroMes)
      if (!valorFechado) return toast.error('Informe o valor fechado.')
      if (Number.isNaN(parseValorBr(valorFechado))) return toast.error('Valor fechado inválido — use só números, ex: 1.250,50.')
      if (!pdfFile) return toast.error('Anexe o PDF do pedido/nota.')
      if (exigePedido && !numeroPedido.trim()) return toast.error('Informe o número do pedido.')
      if (mostrarFaturamento && condicaoPagamento === 'Pix' && !comprovantesPix.length) return toast.error('Venda no Pix: anexe o comprovante do PIX.')
      try {
        pdfPedidoPath = await obterPdfPath()
      } catch {
        return toast.error('Falha ao enviar o PDF.')
      }
    }

    // Anexo de proposta é opcional, e opcional só faz sentido salvar quando
    // o vendedor de fato escolheu um arquivo — sem isso, moverMut mandaria
    // pdfPropostaPath undefined e o backend simplesmente não sobrescreve.
    if (etapaSelecionada === 'negociacao' && pdfFile) {
      try {
        pdfPropostaPath = await obterPdfPath()
      } catch {
        return toast.error('Falha ao enviar o PDF.')
      }
    }

    const enviaMotivo = etapaSelecionada === 'perdido' && !motivoTravado
    if (enviaMotivo) {
      const erro = erroDoMotivo(motivoPerda)
      if (erro) return toast.error(erro)
    }

    if (etapaSelecionada === 'consumidor_final' && !empresaRepasse) {
      return toast.error('Informe para qual empresa este cliente foi repassado.')
    }

    moverMut.mutate({
      funilMensalId: card.funilMensalId,
      versao: card.versao,
      etapa: etapaSelecionada as any,
      valorOrcado: valorOrcado ? parseValorBr(valorOrcado) : undefined,
      valorFechado: valorFechado ? parseValorBr(valorFechado) : undefined,
      condicaoPagamento: condicaoPagamento || undefined,
      numeroPedido: numeroPedido.trim() || undefined,
      tipoComprovante: (tipoComprovante || undefined) as 'cupom_fiscal' | 'nota_fiscal' | undefined,
      pdfPedidoPath,
      pdfPropostaPath,
      comprovantesPix: etapaSelecionada === 'fechado' && mostrarFaturamento && condicaoPagamento === 'Pix' ? comprovantesPix : undefined,
      clienteBalcaoPix: etapaSelecionada === 'fechado' && mostrarFaturamento && condicaoPagamento === 'Pix' ? balcaoPix : undefined,
      motivoPerdaCategoria: enviaMotivo ? ((motivoPerda.categoria || undefined) as any) : undefined,
      motivoPerdaItem: enviaMotivo ? motivoPerda.item.trim() || undefined : undefined,
      motivoPerdaObservacao: enviaMotivo ? motivoPerda.observacao.trim() || undefined : undefined,
      motivoPerdaConcorrente: enviaMotivo ? motivoPerda.concorrente.trim() || undefined : undefined,
      empresaRepasse: (empresaRepasse || undefined) as any,
      motivoRepasseObservacao: motivoRepasseObs || undefined,
      clienteIdFaturamento: card.cnpjsDisponiveis.length > 1 ? clienteIdFaturamento : undefined,
      dataPedido: cardMesPassado && etapaSelecionada === 'fechado' ? dataPedidoMesPassado : undefined,
      itens: itensPedido
        .filter((i) => i.descricao.trim())
        .map((i) => ({
          descricao: i.descricao.trim(),
          quantidade: i.quantidade ? parseValorBr(i.quantidade) : undefined,
          valorUnitario: i.valorUnitario ? parseValorBr(i.valorUnitario) : undefined,
        })),
    })
  }

  const registrarVendaMut = trpc.vendas.registrar.useMutation({
    onSuccess() {
      toast.success('Venda registrada!')
      invalidarTudo()
      setNovaVendaAberta(false)
      setValorFechado('')
      setCondicaoPagamento('')
      setNumeroPedido('')
      setTipoComprovante('')
      setPdfFile(null)
      setPdfPathEnviado(null)
      setItensPedido([])
      setComprovantesPix([])
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  // Cliente que já fechou esse mês e comprou de novo — não passa por "Mover
  // etapa" (o card já está "Fechado" e continua), só soma mais uma venda.
  async function handleRegistrarVenda(e: React.FormEvent) {
    e.preventDefault()
    const erroMes = validarMesPassado()
    if (erroMes) return toast.error(erroMes)
    if (!valorFechado) return toast.error('Informe o valor da venda.')
    if (Number.isNaN(parseValorBr(valorFechado))) return toast.error('Valor inválido — use só números, ex: 1.250,50.')
    if (!pdfFile) return toast.error('Anexe o PDF do pedido/nota.')
    if (exigePedido && !numeroPedido.trim()) return toast.error('Informe o número do pedido.')
    if (mostrarFaturamento && condicaoPagamento === 'Pix' && !comprovantesPix.length) return toast.error('Venda no Pix: anexe o comprovante do PIX.')

    let pdfPedidoPath: string
    try {
      pdfPedidoPath = await obterPdfPath()
    } catch {
      return toast.error('Falha ao enviar o PDF.')
    }

    registrarVendaMut.mutate({
      funilMensalId: card.funilMensalId,
      dataPedido: cardMesPassado ? dataPedidoMesPassado : undefined,
      valorFechado: parseValorBr(valorFechado),
      condicaoPagamento: condicaoPagamento || undefined,
      numeroPedido: numeroPedido.trim() || undefined,
      tipoComprovante: (tipoComprovante || undefined) as 'cupom_fiscal' | 'nota_fiscal' | undefined,
      pdfPedidoPath,
      clienteIdFaturamento: card.cnpjsDisponiveis.length > 1 ? clienteIdFaturamento : undefined,
      comprovantesPix: mostrarFaturamento && condicaoPagamento === 'Pix' ? comprovantesPix : undefined,
      clienteBalcaoPix: mostrarFaturamento && condicaoPagamento === 'Pix' ? balcaoPix : undefined,
      itens: itensPedido
        .filter((i) => i.descricao.trim())
        .map((i) => ({
          descricao: i.descricao.trim(),
          quantidade: i.quantidade ? parseValorBr(i.quantidade) : undefined,
          valorUnitario: i.valorUnitario ? parseValorBr(i.valorUnitario) : undefined,
        })),
    })
  }

  const [vendaEditandoId, setVendaEditandoId] = useState<number | null>(null)
  const [vendaEditValor, setVendaEditValor] = useState('')
  const [vendaEditCondicao, setVendaEditCondicao] = useState('')
  const [vendaEditNumeroPedido, setVendaEditNumeroPedido] = useState('')

  const editarVendaMut = trpc.vendas.editar.useMutation({
    onSuccess() {
      toast.success('Venda atualizada')
      invalidarTudo()
      setVendaEditandoId(null)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  function abrirEdicaoVenda(v: Card['vendas'][number]) {
    setVendaEditandoId(v.id)
    setVendaEditValor(formatarValorInput(v.valorFechado))
    setVendaEditCondicao(v.condicaoPagamento ?? '')
    setVendaEditNumeroPedido(v.numeroPedido ?? '')
  }

  function handleSalvarEdicaoVenda(e: React.FormEvent) {
    e.preventDefault()
    if (!vendaEditandoId) return
    if (!vendaEditValor) return toast.error('Informe o valor.')
    if (Number.isNaN(parseValorBr(vendaEditValor))) return toast.error('Valor inválido — use só números, ex: 1.250,50.')
    editarVendaMut.mutate({
      vendaId: vendaEditandoId,
      valorFechado: parseValorBr(vendaEditValor),
      condicaoPagamento: vendaEditCondicao || undefined,
      numeroPedido: vendaEditNumeroPedido.trim() || undefined,
    })
  }

  return (
    <Modal open onClose={onClose} title={card.orcamentoLabel ? `${nomeComPedido(card)} — ${card.orcamentoLabel}` : nomeComPedido(card)} size="lg">
      <div className="space-y-5">
        {podeExcluirCard && (
          <div className="flex justify-end">
            {!confirmarExclusaoCard ? (
              <button
                type="button"
                onClick={() => setConfirmarExclusaoCard(true)}
                className="text-xs text-red-400 hover:text-red-300 hover:underline"
              >
                🗑️ Excluir este card
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-red-900/20 border border-red-700/40 rounded-lg px-3 py-2">
                <span className="text-xs text-red-300">Excluir este card? O cliente continua existindo, só some do funil.</span>
                <Button
                  size="sm"
                  variant="danger"
                  loading={excluirCardMut.isPending}
                  onClick={() => excluirCardMut.mutate({ funilMensalId: card.funilMensalId })}
                >
                  Excluir
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirmarExclusaoCard(false)}>
                  Cancelar
                </Button>
              </div>
            )}
          </div>
        )}
        {sugestaoProximoPasso(card) && (
          <div className="text-sm text-gold-300 bg-gold-900/10 border border-gold-700/30 rounded-xl px-3 py-2">
            <span className="font-semibold">Sugestão: </span>
            {sugestaoProximoPasso(card)}
          </div>
        )}
        <InadimplenciaCliente clienteId={card.clienteId} compacto />
        <JornadaPedidosCliente clienteId={card.clienteId} />
        <GarantiasCliente clienteId={card.clienteId} />
        {cotacaoCrmDoCard && (
          <div className="space-y-1.5 bg-emerald-900/15 border border-emerald-700/40 rounded-xl px-4 py-2.5">
            <p className="text-sm text-emerald-100">🧾 {cotacaoCrmDoCard.qtd} cotação(ões) do CRM neste mês · {formatarMoeda(cotacaoCrmDoCard.valor)}</p>
            <div className="flex flex-wrap gap-2">
              {cotacaoCrmDoCard.cotacoes.map((c) => (
                <a
                  key={c.id}
                  href={`/${user?.role === 'admin' ? 'admin' : 'vendedor'}/cotacoes?abrir=${c.id}`}
                  className="text-xs rounded-lg border border-emerald-700/50 px-2 py-1 text-emerald-200 hover:bg-emerald-900/30"
                >
                  nº {c.id} · {formatarMoeda(c.total)} · {STATUS_COTACAO_CRM[c.status] ?? c.status}
                </a>
              ))}
            </div>
          </div>
        )}
        {cotacaoSapDoCard && (
          <div className="space-y-2">
            <div className="flex gap-3 items-start bg-sky-900/15 border border-sky-700/40 rounded-xl px-4 py-2.5">
              <span className="text-lg leading-none">📝</span>
              <p className="text-sm text-sky-100 min-w-0">
                {cotacaoSapDoCard.qtd} cotação(ões) no SAP neste mês · {formatarMoeda(cotacaoSapDoCard.valor)}
                {cotacaoSapDoCard.abertas > 0 && <span className="text-sky-300"> · {cotacaoSapDoCard.abertas} aberta(s)</span>}
                <span className="text-sky-300">
                  {' '}
                  · última nº {cotacaoSapDoCard.ultima.numero} ({STATUS_COTACAO_SAP[cotacaoSapDoCard.ultima.status] ?? cotacaoSapDoCard.ultima.status})
                </span>
              </p>
            </div>
            <button type="button" onClick={() => setCotacoesSapAbertas((v) => !v)} className="text-xs text-gold-400 hover:underline">
              {cotacoesSapAbertas ? '▾ Esconder cotações e itens' : '▸ Ver cotações e itens'}
            </button>
            {cotacoesSapAbertas && <HistoricoCotacoesSapCliente clienteId={card.clienteId} />}
          </div>
        )}
        {mostrarConsumidorFinalLoja && !card.clienteBalcao && <HistoricoComprasCard clienteId={card.clienteId} />}
        {card.clienteBalcao ? (
          <p className="text-xs text-dark-400 bg-dark-900/50 border border-dark-700 rounded-xl px-3 py-2">
            Venda de balcão (consumidor final) — não gera cadastro de cliente. Quem comprou fica registrado na própria venda.
          </p>
        ) : (
        <>
        <Observacoes clienteId={card.clienteId} />
        <ConversaWhatsappLead clienteId={card.clienteId} />
        <ClienteInfoEditavel card={card} />

        <div>
          <button
            type="button"
            onClick={() => setHistoricoAberto((v) => !v)}
            className="text-xs text-gold-400 hover:underline"
          >
            {historicoAberto ? '▾' : '▸'} Ver histórico completo do cliente (vendas, itens, contatos de todos os meses)
          </button>
          {historicoAberto && (
            <div className="mt-2">
              <HistoricoCliente clienteId={card.clienteId} />
            </div>
          )}
        </div>

        <SolicitarAcaoCarteira card={card} />
        </>
        )}

        {(card.etapa === 'negociacao' ||
          card.etapa === 'fechado' ||
          card.etapa === 'faturamento' ||
          card.etapa === 'perdido') && (
          <button
            type="button"
            onClick={() => criarOrcamentoMut.mutate({ funilMensalId: card.funilMensalId })}
            disabled={criarOrcamentoMut.isPending}
            className="text-xs text-gold-400 hover:underline disabled:opacity-50"
          >
            + Abrir {card.etapa === 'negociacao' ? 'outro orçamento' : 'uma nova negociação'} pra este cliente
          </button>
        )}

        {card.pdfPropostaPath && (
          <a
            href={card.pdfPropostaPath.startsWith('/uploads/') ? card.pdfPropostaPath : `/uploads/${card.pdfPropostaPath}`}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-xs text-gold-400 hover:underline"
          >
            📄 Ver proposta/orçamento anexado
          </a>
        )}

        {(card.pixPendentesAnteriores ?? []).length > 0 && (
          <div className="border-t border-dark-700 pt-4 space-y-2">
            <h3 className="text-sm font-semibold text-amber-200">🧾 PIX de venda do mês passado esperando comprovante</h3>
            {card.pixPendentesAnteriores.map((v) => (
              <div key={v.id} className="bg-dark-900/40 rounded-lg px-3 py-1.5 space-y-1.5">
                <div className="flex items-center justify-between text-sm gap-2">
                  <span className="text-dark-100">{formatarMoeda(v.valorFechado)}</span>
                  <span className="text-xs text-dark-400">{v.numeroPedido ? `pedido ${v.numeroPedido}` : v.condicaoPagamento || '—'}</span>
                  <span className="text-xs text-dark-500">{new Date(v.dataFechamento.replace(' ', 'T') + 'Z').toLocaleDateString('pt-BR')}</span>
                </div>
                <ComprovantePix venda={v} onMudou={invalidarTudo} />
              </div>
            ))}
          </div>
        )}

        {(card.etapa === 'fechado' || card.etapa === 'faturamento') && (
          <div className="border-t border-dark-700 pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-dark-100">
              💰 Vendas do mês ({formatarMoeda(card.valorFechadoTotal)} no total)
            </h3>
            <div className="space-y-1.5">
              {card.vendas.map((v) =>
                vendaEditandoId === v.id ? (
                  <form
                    key={v.id}
                    onSubmit={handleSalvarEdicaoVenda}
                    className="space-y-2 bg-dark-900/60 border border-gold-700/30 rounded-lg p-2"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        label="Valor (R$)"
                        type="text"
                        inputMode="decimal"
                        value={vendaEditValor}
                        onChange={(e) => setVendaEditValor(e.target.value)}
                      />
                      {mostrarFaturamento ? (
                        <Select
                          label="Forma de pagamento"
                          value={vendaEditCondicao}
                          onChange={(e) => setVendaEditCondicao(e.target.value)}
                          placeholder="Não informado"
                          options={FORMAS_PAGAMENTO}
                        />
                      ) : (
                        <Input
                          label="Condição de pagamento"
                          value={vendaEditCondicao}
                          onChange={(e) => setVendaEditCondicao(e.target.value)}
                        />
                      )}
                      {mostrarFaturamento && (
                        <Input
                          label="Número do pedido"
                          value={vendaEditNumeroPedido}
                          onChange={(e) => setVendaEditNumeroPedido(e.target.value)}
                          placeholder="Ex: 10210"
                        />
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" loading={editarVendaMut.isPending}>
                        Salvar
                      </Button>
                      <Button type="button" size="sm" variant="secondary" onClick={() => setVendaEditandoId(null)}>
                        Cancelar
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div key={v.id} className="bg-dark-900/40 rounded-lg px-3 py-1.5 space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-dark-100">{formatarMoeda(v.valorFechado)}</span>
                      <span className="text-xs text-dark-400">{v.condicaoPagamento || '—'}</span>
                      <span className="text-xs text-dark-500">{timeAgo(v.dataFechamento)}</span>
                      {v.pdfPedidoPath && (
                        <a
                          href={v.pdfPedidoPath.startsWith('/uploads/') ? v.pdfPedidoPath : `/uploads/${v.pdfPedidoPath}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-gold-400 hover:underline"
                        >
                          📄 Ver PDF
                        </a>
                      )}
                      <button type="button" onClick={() => abrirEdicaoVenda(v)} className="text-xs text-gold-400 hover:underline">
                        Editar
                      </button>
                    </div>
                    {v.numeroNotaFiscal && v.pedidoSapEntry && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-dark-400">NF {v.numeroNotaFiscal}</span>
                        <NotaSapBotoes endereco={`/venda-nota/${v.id}`} compacto />
                      </div>
                    )}
                    {v.pix && <ComprovantePix venda={v} onMudou={invalidarTudo} />}
                    {card.etapa === 'faturamento' && <ControleFaturamento venda={v} />}
                  </div>
                )
              )}
            </div>

            {card.etapa === 'fechado' && (!novaVendaAberta ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setNovaVendaAberta(true)}>
                + Registrar nova venda
              </Button>
            ) : (
              <form onSubmit={handleRegistrarVenda} className="space-y-2 bg-dark-900/40 border border-dark-700 rounded-2xl p-3">
                {cardMesPassado && (
                  <AvisoCardMesPassado
                    mesReferencia={card.mesReferencia}
                    escolha={escolhaMesPassado}
                    setEscolha={setEscolhaMesPassado}
                    data={dataPedidoMesPassado}
                    setData={setDataPedidoMesPassado}
                  />
                )}
                {card.cnpjsDisponiveis.length > 1 && (
                  <Select
                    label="Faturar em qual CNPJ?"
                    value={String(clienteIdFaturamento)}
                    onChange={(e) => setClienteIdFaturamento(Number(e.target.value))}
                    options={card.cnpjsDisponiveis.map((c) => ({
                      value: String(c.clienteId),
                      label: `${c.razaoSocial} — ${c.cnpj ?? 'sem CNPJ'}`,
                    }))}
                  />
                )}
                <Input
                  label="Valor da venda (R$) — obrigatório"
                  type="text"
                  inputMode="decimal"
                  placeholder="1.250,50"
                  value={valorFechado}
                  onChange={(e) => setValorFechado(e.target.value)}
                />
                {mostrarFaturamento ? (
                  <Select
                    label="Forma de pagamento"
                    value={condicaoPagamento}
                    onChange={(e) => setCondicaoPagamento(e.target.value)}
                    placeholder="Não informado"
                    options={FORMAS_PAGAMENTO}
                  />
                ) : null}
                {mostrarFaturamento ? (
                  condicaoPagamento === 'Pix' ? <ComprovantePixFechamento valor={comprovantesPix} onChange={setComprovantesPix} balcao={balcaoPix} onBalcao={setBalcaoPix} /> : null
                ) : (
                  <Input
                    label="Condição de pagamento"
                    value={condicaoPagamento}
                    onChange={(e) => setCondicaoPagamento(e.target.value)}
                    placeholder="À vista, boleto 30/60..."
                  />
                )}
                {exigePedido && (
                  <Input
                    label="Número do pedido — obrigatório"
                    value={numeroPedido}
                    onChange={(e) => setNumeroPedido(e.target.value)}
                    placeholder="Ex: 10210"
                  />
                )}
                {mostrarFaturamento && (
                  <Select
                    label="Modelo do documento fiscal (opcional)"
                    value={tipoComprovante}
                    onChange={(e) => setTipoComprovante(e.target.value)}
                    placeholder="Não informado"
                    options={TIPO_COMPROVANTE_OPTIONS}
                  />
                )}
                <div className="flex flex-col gap-1">
                  <AnexoPdfInput
                    label="PDF do pedido/nota — obrigatório"
                    nomeArquivo={pdfFile?.name}
                    onSelecionar={handleArquivoSelecionado}
                  />
                  {extrairItensMut.isPending && <p className="text-xs text-gold-400">🤖 Analisando o PDF com IA, aguarde...</p>}
                  {pdfFile && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={extrairItensMut.isPending}
                      onClick={handleExtrairItens}
                    >
                      🔄 Extrair itens de novo
                    </Button>
                  )}
                </div>
                <ItensPedidoEditor itens={itensPedido} onChange={setItensPedido} valorFechado={valorFechado} />
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setNovaVendaAberta(false)}>
                    Cancelar
                  </Button>
                  <Button type="submit" size="sm" loading={registrarVendaMut.isPending}>
                    Salvar venda
                  </Button>
                </div>
              </form>
            ))}

            {/* Cancelar pedido — só a partir de Fechado. Cancela a(s) venda(s)
                em aberto de verdade (some do faturamento), não é só trocar a
                etapa do card. Pedido do João, 2026-09-02. */}
            {card.etapa === 'fechado' && (!cancelarAberto ? (
              <button
                type="button"
                onClick={() => setCancelarAberto(true)}
                className="text-xs font-semibold text-red-400 hover:text-red-300 transition-colors"
              >
                ✕ Cancelar pedido
              </button>
            ) : (
              <div className="space-y-2 bg-red-950/20 border border-red-800/40 rounded-2xl p-3">
                <p className="text-xs text-red-300 font-medium">
                  Cancela a(s) venda(s) em aberto desse card (some do faturamento/relatórios) e move o cliente pra outra etapa.
                </p>
                <Select
                  label="Mover cliente para"
                  value={cancelarNovaEtapa}
                  onChange={(e) => setCancelarNovaEtapa(e.target.value)}
                  options={ETAPAS_CANCELAMENTO.map((v) => ({ value: v, label: ETAPA_LABEL[v] }))}
                />
                <Textarea
                  label="Motivo do cancelamento — obrigatório"
                  rows={2}
                  value={cancelarMotivo}
                  onChange={(e) => setCancelarMotivo(e.target.value)}
                  placeholder="Ex: cliente desistiu, pedido duplicado, erro de lançamento..."
                />
                {cancelarNovaEtapa === 'perdido' && (
                  <>
                    <MotivoPerdaCampos valor={cancelarMotivoPerda} onChange={(p) => setCancelarMotivoPerda((v) => ({ ...v, ...p }))} />
                  </>
                )}
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setCancelarAberto(false)}>
                    Voltar
                  </Button>
                  <Button type="button" size="sm" variant="danger" loading={cancelarPedidoMut.isPending} onClick={handleCancelarPedido}>
                    Confirmar cancelamento
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-dark-700 pt-4 flex-wrap gap-2">
          <ContatoButtons
            telefone={card.telefoneWhatsapp}
            telefonesExtras={card.telefonesExtras}
            email={card.email}
            emailsExtras={card.emailsExtras}
            clienteId={card.clienteId}
            funilMensalId={card.funilMensalId}
            size="md"
          />
          <div className="flex items-center gap-2">
            {!card.clienteBalcao && <BotaoServico clienteId={card.clienteId} />}
            <ConversarSobreIssoButton tipoOrigem="cliente" idOrigem={card.clienteId} titulo={`Cliente — ${card.razaoSocial}`} />
            <Button size="sm" variant="secondary" onClick={() => setAgendarAberto(true)}>
              📅 Agendar
            </Button>
          </div>
        </div>

        <SugestaoMensagem
          nome={card.razaoSocial}
          telefone={card.telefoneWhatsapp}
          email={card.email}
          clienteId={card.clienteId}
          funilMensalId={card.funilMensalId}
          cidade={card.cidade}
          diasSemContato={card.diasSemContato}
          ultimoContato={card.contatos[0] ? `${TIPO_LABEL[card.contatos[0].tipo]} ${timeAgo(card.contatos[0].dataHora)}` : null}
        />

        {card.contatos.length > 0 && (
          <div className="space-y-2 border-t border-dark-700 pt-4">
            <h3 className="text-sm font-semibold text-dark-100">Histórico de contatos</h3>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {card.contatos.map((c) => (
                <ContatoItem
                  key={c.id}
                  contato={c}
                  onEditar={(observacao, resultado) => editarContatoMut.mutate({ id: c.id, observacao, resultado: resultado as any })}
                  onExcluir={() => excluirContatoMut.mutate({ id: c.id })}
                  onConfirmar={() => confirmarContatoMut.mutate({ id: c.id })}
                  confirmando={confirmarContatoMut.isPending && confirmarContatoMut.variables?.id === c.id}
                />
              ))}
            </div>
          </div>
        )}

        {!mostrarRegistroManual ? (
          <div className="border-t border-dark-700 pt-4">
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={() => setMostrarRegistroManual(true)}>
                📝 Registrar manual
              </Button>
              <LigacaoWhatsappButton clienteId={card.clienteId} />
            </div>
          </div>
        ) : (
        <form onSubmit={handleRegistrar} className="space-y-2 border-t border-dark-700 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-dark-100">Registrar contato manual</h3>
            <button type="button" onClick={() => setMostrarRegistroManual(false)} className="text-xs text-dark-400 hover:text-dark-100">
              Cancelar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
              options={[
                { value: 'ligacao', label: 'Ligação' },
                { value: 'whatsapp', label: 'WhatsApp' },
                { value: 'email', label: 'E-mail' },
                { value: 'visita', label: 'Visita' },
              ]}
            />
            <Select
              value={resultado}
              onChange={(e) => setResultado(e.target.value)}
              placeholder="Resultado (opcional)"
              options={[
                { value: 'respondeu', label: 'Respondeu' },
                { value: 'nao_respondeu', label: 'Não respondeu' },
                { value: 'numero_errado', label: 'Número errado' },
                { value: 'caixa_postal', label: 'Caixa postal' },
              ]}
            />
          </div>
          <Textarea
            placeholder="O que foi conversado (obrigatório)"
            rows={2}
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={registrarMut.isPending && !moverMut.isPending}>
              Salvar contato
            </Button>
            {PROXIMA_ETAPA_RAPIDA[card.etapa] && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={registrarMut.isPending || moverMut.isPending}
                onClick={handleRegistrarEAvancar}
              >
                Salvar e mover para {ETAPA_LABEL[PROXIMA_ETAPA_RAPIDA[card.etapa]]}
              </Button>
            )}
          </div>
        </form>
        )}

        <form onSubmit={handleMover} className="space-y-3 border-t border-dark-700 pt-4">
          <h3 className="text-sm font-semibold text-dark-100">Mover etapa</h3>

          <div className="space-y-2">
            <p className="text-xs font-bold text-gold-400 uppercase tracking-wide">Status</p>
            <div className="bg-dark-900/40 border border-dark-700 rounded-2xl p-2 space-y-1">
              {etapasVisiveis.map((etapa) => {
                const selecionada = etapaSelecionada === etapa.value
                const atual = card.etapa === etapa.value
                return (
                  <button
                    key={etapa.value}
                    type="button"
                    onClick={() => setEtapaSelecionada(etapa.value)}
                    className={`w-full text-left px-4 py-3 rounded-2xl text-sm transition-colors border ${
                      selecionada
                        ? 'border-gold-400 bg-gold-900/20 text-gold-300 font-medium'
                        : atual
                          ? 'border-transparent bg-dark-800 text-dark-200'
                          : 'border-transparent text-dark-400 hover:bg-dark-800/60'
                    }`}
                  >
                    {etapa.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="bg-dark-900/40 border border-dark-700 rounded-2xl p-4">
            <p className="text-xs text-dark-500">Tentativas na etapa atual ({ETAPA_LABEL[card.etapa]})</p>
            <p className="text-2xl font-bold text-dark-50 mt-1">{tentativasNaEtapaAtual(card)}</p>
            <p className="text-xs text-dark-500 mt-1">{pluralizar(card.qtdTentativasContato, 'contato', 'contatos')} no total do mês</p>
          </div>

          <Input
            label="Valor orçado (R$)"
            type="text"
            inputMode="decimal"
            placeholder="1.250,50"
            value={valorOrcado}
            onChange={(e) => setValorOrcado(e.target.value)}
          />

          {etapaSelecionada === 'negociacao' && (
            <div className="flex flex-col gap-1">
              <AnexoPdfInput
                label="Anexar proposta/orçamento (opcional)"
                nomeArquivo={pdfFile?.name}
                onSelecionar={(arquivo) => handleArquivoSelecionado(arquivo, true)}
              />
              {anexarPropostaMut.isPending && <p className="text-xs text-gold-400">Salvando anexo...</p>}
              {extrairItensMut.isPending && <p className="text-xs text-gold-400">🤖 Analisando o PDF com IA, aguarde...</p>}
              {pdfFile && (
                <Button type="button" size="sm" variant="secondary" loading={extrairItensMut.isPending} onClick={handleExtrairItens}>
                  🔄 Extrair itens de novo
                </Button>
              )}
              {(pdfFile || itensPedido.length > 0) && <ItensPedidoEditor itens={itensPedido} onChange={setItensPedido} valorFechado={valorFechado} />}
              <p className="text-xs text-dark-500">
                A IA lê o PDF e sugere o valor orçado e os itens automaticamente — confira antes de salvar. Os itens só
                ficam registrados de vez quando o pedido for fechado de verdade.
              </p>
            </div>
          )}

          {etapaSelecionada === 'fechado' && card.etapa === 'fechado' && (
            <p className="text-xs text-dark-500 bg-dark-900/40 rounded-lg px-3 py-2">
              Esse cliente já está fechado esse mês — pra lançar outro pedido, use "Registrar nova venda" lá em cima,
              não precisa mover a etapa de novo.
            </p>
          )}

          {etapaSelecionada === 'fechado' && card.etapa !== 'fechado' && (
            <>
              {cardMesPassado && (
                <AvisoCardMesPassado
                    mesReferencia={card.mesReferencia}
                    escolha={escolhaMesPassado}
                    setEscolha={setEscolhaMesPassado}
                    data={dataPedidoMesPassado}
                    setData={setDataPedidoMesPassado}
                  />
              )}
              {card.cnpjsDisponiveis.length > 1 && (
                <Select
                  label="Faturar em qual CNPJ?"
                  value={String(clienteIdFaturamento)}
                  onChange={(e) => setClienteIdFaturamento(Number(e.target.value))}
                  options={card.cnpjsDisponiveis.map((c) => ({
                    value: String(c.clienteId),
                    label: `${c.razaoSocial} — ${c.cnpj ?? 'sem CNPJ'}`,
                  }))}
                />
              )}
              <Input
                label="Valor fechado (R$) — obrigatório"
                type="text"
                inputMode="decimal"
                placeholder="1.250,50"
                value={valorFechado}
                onChange={(e) => setValorFechado(e.target.value)}
              />
              {mostrarFaturamento ? (
                <Select
                  label="Forma de pagamento"
                  value={condicaoPagamento}
                  onChange={(e) => setCondicaoPagamento(e.target.value)}
                  placeholder="Não informado"
                  options={FORMAS_PAGAMENTO}
                />
              ) : null}
              {mostrarFaturamento ? (
                condicaoPagamento === 'Pix' ? <ComprovantePixFechamento valor={comprovantesPix} onChange={setComprovantesPix} balcao={balcaoPix} onBalcao={setBalcaoPix} /> : null
              ) : (
                <Input
                  label="Condição de pagamento"
                  value={condicaoPagamento}
                  onChange={(e) => setCondicaoPagamento(e.target.value)}
                  placeholder="À vista, boleto 30/60..."
                />
              )}
              {exigePedido && (
                <Input
                  label="Número do pedido — obrigatório"
                  value={numeroPedido}
                  onChange={(e) => setNumeroPedido(e.target.value)}
                  placeholder="Ex: 10210"
                />
              )}
              {mostrarFaturamento && (
                <Select
                  label="Modelo do documento fiscal (opcional)"
                  value={tipoComprovante}
                  onChange={(e) => setTipoComprovante(e.target.value)}
                  placeholder="Não informado"
                  options={TIPO_COMPROVANTE_OPTIONS}
                />
              )}
              <div className="flex flex-col gap-1">
                <AnexoPdfInput
                  label="PDF do pedido/nota — obrigatório"
                  nomeArquivo={pdfFile?.name}
                  onSelecionar={handleArquivoSelecionado}
                />
                {extrairItensMut.isPending && <p className="text-xs text-gold-400">🤖 Analisando o PDF com IA, aguarde...</p>}
                {pdfFile && (
                  <Button type="button" size="sm" variant="secondary" loading={extrairItensMut.isPending} onClick={handleExtrairItens}>
                    🔄 Extrair itens de novo
                  </Button>
                )}
              </div>
              <ItensPedidoEditor itens={itensPedido} onChange={setItensPedido} valorFechado={valorFechado} />
            </>
          )}

          {etapaSelecionada === 'perdido' &&
            (motivoTravado ? (
              <MotivoPerdaTravado
                funilMensalId={card.funilMensalId}
                categoria={card.motivoPerdaCategoria}
                observacao={card.motivoPerdaObservacao}
                item={card.motivoPerdaItem}
                concorrente={card.motivoPerdaConcorrente}
              />
            ) : (
              <MotivoPerdaCampos valor={motivoPerda} onChange={(p) => setMotivoPerda((v) => ({ ...v, ...p }))} />
            ))}

          {etapaSelecionada === 'consumidor_final' && (
            <>
              <Select
                label="Repassado para — obrigatório"
                value={empresaRepasse}
                onChange={(e) => setEmpresaRepasse(e.target.value)}
                placeholder="Selecione a empresa..."
                options={[
                  { value: 'tubos_conexoes', label: 'Tubos e Conexões' },
                  { value: 'compressores', label: 'Compressores' },
                  { value: 'outra', label: 'Outra' },
                ]}
              />
              <Textarea
                label="Observação (opcional)"
                rows={2}
                value={motivoRepasseObs}
                onChange={(e) => setMotivoRepasseObs(e.target.value)}
                placeholder="Ex: cliente pessoa física, procurava produto no varejo..."
              />
            </>
          )}

          <Button type="submit" loading={moverMut.isPending}>
            Salvar etapa
          </Button>
        </form>
      </div>

      {agendarAberto && (
        <NovoCompromissoModal
          diaSelecionado={new Date().toISOString().slice(0, 10)}
          vendedorId={card.vendedorId}
          clienteIdFixo={card.clienteId}
          clienteNomeFixo={card.razaoSocial}
          onClose={() => setAgendarAberto(false)}
          onCriado={() => {
            invalidarTudo()
            setAgendarAberto(false)
          }}
        />
      )}
    </Modal>
  )
}

// Mostrado no topo do modal do card — pensado pra clientes importados sem
// CNPJ/e-mail/cidade preenchidos (boa parte da carteira real), pro vendedor
// completar o cadastro sem sair do Kanban.
function ClienteInfoEditavel({ card }: { card: Card }) {
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const [editando, setEditando] = useState(false)
  const [codigo, setCodigo] = useState(card.codigo ?? '')
  const [cnpj, setCnpj] = useState(card.cnpj ?? '')
  const [cpf, setCpf] = useState(card.cpf ?? '')
  const [inscricaoEstadual, setInscricaoEstadual] = useState(card.inscricaoEstadual ?? '')
  const [cidade, setCidade] = useState(card.cidade ?? '')
  const [estado, setEstado] = useState(card.estado ?? '')
  const [telefoneWhatsapp, setTelefoneWhatsapp] = useState(card.telefoneWhatsapp ?? '')
  const [email, setEmail] = useState(card.email ?? '')
  const [nomeContato, setNomeContato] = useState(card.nomeContato ?? '')
  const [statusFiscal, setStatusFiscal] = useState(card.statusFiscal ?? '')
  const [observacoes, setObservacoes] = useState(card.observacoes ?? '')
  const [origemMarketing, setOrigemMarketing] = useState(card.origemMarketing)
  const [origemMarketingTipo, setOrigemMarketingTipo] = useState<OrigemMarketingTipo>((card.origemMarketingTipo as OrigemMarketingTipo | null) ?? 'padrao')

  const atualizarMut = trpc.clientes.update.useMutation({
    onSuccess() {
      toast.success('Dados do cliente atualizados')
      utils.funil.meuFunil.invalidate()
      utils.funil.funilPorVendedor.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
      setEditando(false)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const faltandoAlgo = (!card.cnpj && !card.cpf) || !card.email || !card.cidade || !card.estado || !card.inscricaoEstadual || !card.nomeContato

  if (!editando) {
    return (
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-dark-100">Dados do cliente</h3>
            {card.origemMarketing && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-pink-900/30 text-pink-300 border border-pink-700/40">
                Marketing
              </span>
            )}
          </div>
          <button onClick={() => setEditando(true)} className="text-xs text-gold-400 hover:underline">
            {faltandoAlgo ? 'Completar cadastro →' : 'Editar'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2 text-xs">
          <p className="text-dark-500">
            Código: <span className="text-dark-300">{card.codigo}</span>
          </p>
          <p className="text-dark-500">
            CNPJ: <span className={card.cnpj ? 'text-dark-300' : 'text-amber-400'}>{card.cnpj ?? 'não informado'}</span>
          </p>
          <p className="text-dark-500">
            CPF: <span className={card.cpf ? 'text-dark-300' : 'text-amber-400'}>{card.cpf ?? 'não informado'}</span>
          </p>
          <p className="text-dark-500">
            Cidade/UF:{' '}
            <span className={card.cidade ? 'text-dark-300' : 'text-amber-400'}>
              {card.cidade ? `${card.cidade}/${card.estado ?? '?'}` : 'não informado'}
            </span>
          </p>
          <p className="text-dark-500">
            Insc. Estadual: <span className={card.inscricaoEstadual ? 'text-dark-300' : 'text-amber-400'}>{card.inscricaoEstadual ?? 'não informado'}</span>
          </p>
          <p className="text-dark-500">
            Telefone: <span className={card.telefoneWhatsapp ? 'text-dark-300' : 'text-amber-400'}>{card.telefoneWhatsapp ?? 'não informado'}</span>
          </p>
          <p className="text-dark-500">
            E-mail: <span className={card.email ? 'text-dark-300' : 'text-amber-400'}>{card.email ?? 'não informado'}</span>
          </p>
          <p className="text-dark-500">
            Nome do contato: <span className={card.nomeContato ? 'text-dark-300' : 'text-amber-400'}>{card.nomeContato ?? 'não informado'}</span>
          </p>
          <p className="text-dark-500">
            Status fiscal:{' '}
            <span className={card.statusFiscal ? 'text-dark-300' : 'text-amber-400'}>
              {card.statusFiscal === 'isento'
                ? 'Isento'
                : card.statusFiscal === 'normal'
                ? 'Normal'
                : card.statusFiscal === 'consumidor_final'
                ? 'Consumidor Final'
                : 'não informado'}
            </span>
          </p>
        </div>
        {card.observacoes && (
          <p className="text-xs text-dark-500 mt-2 whitespace-pre-wrap">
            <span className="font-medium text-dark-400">Anotações: </span>
            {card.observacoes}
          </p>
        )}
        {!!card.telefonesExtras.length && (
          <p className="text-xs text-dark-500 mt-1">
            Outros telefones:{' '}
            <span className="text-dark-300">
              {card.telefonesExtras.map((t) => t.rotulo ? `${t.numero} (${t.rotulo})` : t.numero).join(', ')}
            </span>
          </p>
        )}
        {!!card.emailsExtras.length && (
          <p className="text-xs text-dark-500 mt-1">
            Outros e-mails:{' '}
            <span className="text-dark-300">
              {card.emailsExtras.map((e) => e.rotulo ? `${e.email} (${e.rotulo})` : e.email).join(', ')}
            </span>
          </p>
        )}
        {!!card.clientesVinculados.length && (
          <div className="mt-2 text-xs bg-amber-900/10 border border-amber-700/30 rounded-lg px-3 py-2 space-y-1">
            <p className="text-amber-400 font-medium">🔗 Este cliente tem outro(s) CNPJ vinculado(s):</p>
            {card.clientesVinculados.map((v) => (
              <p key={v.id} className="text-dark-300">
                {v.razaoSocial} — Cód. {v.codigo}
                {v.cnpj ? ` · CNPJ ${v.cnpj}` : ' · sem CNPJ cadastrado'}
              </p>
            ))}
            <p className="text-dark-500">Confira qual CNPJ usar antes de fechar o pedido.</p>
          </div>
        )}
      </div>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        atualizarMut.mutate({
          id: card.clienteId,
          versao: card.clienteVersao,
          codigo: codigo || undefined,
          cnpj: cnpj || undefined,
          cpf: cpf || undefined,
          inscricaoEstadual: inscricaoEstadual || undefined,
          cidade: cidade || undefined,
          estado: estado || undefined,
          telefoneWhatsapp: telefoneWhatsapp || undefined,
          email: email || undefined,
          nomeContato: nomeContato || undefined,
          statusFiscal: (statusFiscal || undefined) as 'isento' | 'normal' | 'consumidor_final' | undefined,
          observacoes: observacoes || undefined,
          origemMarketing,
          origemMarketingTipo: origemMarketing ? origemMarketingTipo : undefined,
        })
      }}
      className="space-y-2"
    >
      <h3 className="text-sm font-semibold text-dark-100">Completar dados do cliente</h3>
      <div className="grid grid-cols-2 gap-2">
        <Input label="Código (SAP)" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
        <Input label="CNPJ" value={cnpj} onChange={(e) => setCnpj(e.target.value)} />
        <Input label="CPF" value={cpf} onChange={(e) => setCpf(e.target.value)} placeholder="000.000.000-00" />
        <Input label="Inscrição Estadual" value={inscricaoEstadual} onChange={(e) => setInscricaoEstadual(e.target.value)} />
        <Input label="Cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} />
        <Input label="Estado (UF)" value={estado} onChange={(e) => setEstado(e.target.value.toUpperCase())} maxLength={2} />
        <Input label="Telefone/WhatsApp" value={telefoneWhatsapp} onChange={(e) => setTelefoneWhatsapp(e.target.value)} />
        <Input label="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Nome do contato" value={nomeContato} onChange={(e) => setNomeContato(e.target.value)} />
        <Select
          label="Status fiscal"
          value={statusFiscal}
          onChange={(e) => setStatusFiscal(e.target.value)}
          placeholder="Selecione..."
          options={[
            { value: 'isento', label: 'Isento' },
            { value: 'normal', label: 'Normal' },
            { value: 'consumidor_final', label: 'Consumidor Final' },
          ]}
        />
      </div>
      <CampoOrigemMarketing
        checked={origemMarketing}
        onCheckedChange={setOrigemMarketing}
        tipo={origemMarketingTipo}
        onTipoChange={setOrigemMarketingTipo}
        name="origemMarketingTipo-completarCadastro"
      />
      <Textarea
        label="Anotações sobre o cliente"
        rows={2}
        value={observacoes}
        onChange={(e) => setObservacoes(e.target.value)}
        placeholder="Contexto livre — indicação, preferências, histórico relevante..."
      />
      <TelefonesExtras
        clienteId={card.clienteId}
        telefones={card.telefonesExtras}
        onChanged={() => {
          utils.funil.meuFunil.invalidate()
          utils.funil.funilPorVendedor.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
        }}
      />
      <EmailsExtras
        clienteId={card.clienteId}
        emails={card.emailsExtras}
        onChanged={() => {
          utils.funil.meuFunil.invalidate()
          utils.funil.funilPorVendedor.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
        }}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={atualizarMut.isPending}>
          Salvar
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setEditando(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

// Vendedor pede pro admin descartar (excluir) ou transferir esse cliente da
// própria carteira — fica pendente até alguém aprovar/recusar na aba de
// Aprovações (o card continua normal aqui, só ganha essa etiqueta).
function SolicitarAcaoCarteira({ card }: { card: Card }) {
  const utils = trpc.useUtils()
  const [aberto, setAberto] = useState<'descartar' | 'transferir' | null>(null)
  const [motivo, setMotivo] = useState('')
  const [comprovante, setComprovante] = useState<File | null>(null)
  const [enviando, setEnviando] = useState(false)

  function invalidar() {
    utils.funil.meuFunil.invalidate()
    utils.funil.funilPorVendedor.invalidate()
      utils.funil.funilFaturamentoGeral.invalidate()
  }

  const solicitarMut = trpc.aprovacoes.solicitar.useMutation({
    onSuccess() {
      toast.success('Pedido enviado pro admin aprovar.')
      setAberto(null)
      setMotivo('')
      setComprovante(null)
      invalidar()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!aberto) return
    if (!motivo.trim()) return toast.error('Explique o motivo do pedido.')
    if (aberto === 'descartar' && !comprovante) return toast.error('Anexe o print/imagem comprovando o motivo.')

    setEnviando(true)
    try {
      let comprovantePath: string | undefined
      if (aberto === 'descartar' && comprovante) {
        const token = localStorage.getItem('odin_token')
        const form = new FormData()
        form.append('file', comprovante)
        const res = await fetch('/upload/comprovante-exclusao', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        })
        if (!res.ok) {
          const erro = await res.json().catch(() => null)
          toast.error(erro?.error ?? 'Falha ao enviar o comprovante.')
          return
        }
        const data = await res.json()
        comprovantePath = data.path
      }
      solicitarMut.mutate({ clienteId: card.clienteId, tipo: aberto, motivo: motivo.trim(), comprovantePath })
    } finally {
      setEnviando(false)
    }
  }

  if (card.pedidoPendente) {
    return (
      <div className="text-xs text-amber-400 bg-amber-900/10 border border-amber-700/30 rounded-xl px-3 py-2">
        ⏳ Pedido de {card.pedidoPendente === 'descartar' ? 'descarte' : 'transferência de carteira'} pendente de aprovação.
      </div>
    )
  }

  if (!aberto) {
    return (
      <div className="flex gap-3">
        <button type="button" onClick={() => setAberto('transferir')} className="text-xs text-dark-400 hover:text-gold-400 hover:underline">
          Pedir transferência de carteira
        </button>
        <button type="button" onClick={() => setAberto('descartar')} className="text-xs text-dark-400 hover:text-red-400 hover:underline">
          Pedir descarte deste cliente
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2 bg-dark-900/40 border border-dark-700 rounded-xl p-3">
      <h4 className="text-sm font-semibold text-dark-100">
        {aberto === 'descartar' ? 'Pedir descarte deste cliente' : 'Pedir transferência de carteira'}
      </h4>
      <Textarea label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} required />
      {aberto === 'descartar' && (
        <div>
          <label className="text-xs text-dark-400 mb-1 block">Comprovante (print/imagem) *</label>
          <input type="file" accept="image/*" onChange={(e) => setComprovante(e.target.files?.[0] ?? null)} className="text-xs text-dark-300" />
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={solicitarMut.isPending || enviando}>
          Enviar pedido
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setAberto(null)}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

interface VariaveisMensagem {
  nome: string
  cidade?: string | null
  diasSemContato?: number | null
  ultimoContato?: string | null
}

function interpolarMensagem(texto: string, vars: VariaveisMensagem): string {
  return texto
    .replaceAll('{{nome}}', vars.nome)
    .replaceAll('{{cidade}}', vars.cidade || 'sua região')
    .replaceAll('{{dias_sem_contato}}', vars.diasSemContato != null ? String(vars.diasSemContato) : '—')
    .replaceAll('{{ultimo_contato}}', vars.ultimoContato ?? 'ainda não tivemos contato')
}

// Deixa o vendedor escolher um dos modelos cadastrados em
// /admin/mensagens antes de abrir o WhatsApp/e-mail — o texto já sai com o
// nome do cliente (e cidade/dias sem contato/último contato) interpolados,
// junto dos próprios botões de envio.
function SugestaoMensagem({
  nome,
  telefone,
  email,
  clienteId,
  funilMensalId,
  cidade,
  diasSemContato,
  ultimoContato,
}: {
  nome: string
  telefone?: string | null
  email?: string | null
  clienteId: number
  funilMensalId?: number
  cidade?: string | null
  diasSemContato?: number | null
  ultimoContato?: string | null
}) {
  const { data: templates = [] } = trpc.messageTemplates.list.useQuery()
  const [selecionadoId, setSelecionadoId] = useState('')
  const selecionado = templates.find((t) => String(t.id) === selecionadoId)
  const vars: VariaveisMensagem = { nome, cidade, diasSemContato, ultimoContato }

  if (!templates.length) return null

  return (
    <div className="border-t border-dark-700 pt-4 space-y-2">
      <h3 className="text-sm font-semibold text-dark-100">💬 Sugestão de mensagem</h3>
      <Select
        value={selecionadoId}
        onChange={(e) => setSelecionadoId(e.target.value)}
        placeholder="Escolher modelo..."
        options={templates.map((t) => ({ value: String(t.id), label: t.label }))}
      />
      {selecionado && (
        <div className="bg-dark-900/50 rounded-lg p-3 space-y-2">
          <p className="text-xs text-dark-300 whitespace-pre-wrap">{interpolarMensagem(selecionado.whatsappText, vars)}</p>
          <div className="flex items-center gap-2">
            {telefone && (
              <WhatsappButton telefone={telefone} clienteId={clienteId} funilMensalId={funilMensalId} mensagem={interpolarMensagem(selecionado.whatsappText, vars)} size="md" />
            )}
            {email && (
              <EmailButton
                email={email}
                size="md"
                subject={interpolarMensagem(selecionado.emailSubject, vars)}
                body={interpolarMensagem(selecionado.emailBody, vars)}
              />
            )}
            {!telefone && !email && <p className="text-xs text-dark-500">Cliente sem telefone/e-mail cadastrado.</p>}
          </div>
        </div>
      )}
    </div>
  )
}

function ContatoItem({
  contato,
  onEditar,
  onExcluir,
  onConfirmar,
  confirmando,
}: {
  contato: Card['contatos'][number]
  onEditar: (observacao: string, resultado?: string) => void
  onExcluir: () => void
  onConfirmar: () => void
  confirmando: boolean
}) {
  const [editando, setEditando] = useState(false)
  const [observacao, setObservacao] = useState(contato.observacao)
  const [resultado, setResultado] = useState(contato.resultado ?? '')

  const dataFormatada = new Date(contato.dataHora.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })

  if (editando) {
    return (
      <div className="rounded-lg border border-dark-600 p-2 text-sm space-y-2">
        <Select
          value={resultado}
          onChange={(e) => setResultado(e.target.value)}
          placeholder="Resultado (opcional)"
          options={[
            { value: 'respondeu', label: 'Respondeu' },
            { value: 'nao_respondeu', label: 'Não respondeu' },
            { value: 'numero_errado', label: 'Número errado' },
            { value: 'caixa_postal', label: 'Caixa postal' },
          ]}
        />
        <Textarea rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              onEditar(observacao, resultado || undefined)
              setEditando(false)
            }}
          >
            Salvar
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setEditando(false)}>
            Cancelar
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-dark-700 p-2 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-dark-400">
          {TIPO_ICONE[contato.tipo]} {TIPO_LABEL[contato.tipo]} · {ORIGEM_LABEL[contato.origem]}
          {contato.resultado ? ` · ${RESULTADO_LABEL[contato.resultado]}` : ' · ⏳ aguardando confirmação'} · {dataFormatada}
        </p>
        {contato.editavel && (
          <div className="flex shrink-0 gap-2 text-xs">
            {!contato.resultado && (
              <button onClick={onConfirmar} disabled={confirmando} className="text-green-400 hover:text-green-300 disabled:opacity-50">
                Confirmar
              </button>
            )}
            <button onClick={() => setEditando(true)} className="text-dark-400 hover:text-dark-100">
              Editar
            </button>
            <button onClick={onExcluir} className="text-red-400 hover:text-red-300">
              Excluir
            </button>
          </div>
        )}
      </div>
      <p className="text-dark-100">{contato.observacao}</p>
      {/* Gravação da ligação do PABX: o link chega uns minutos depois da ligação. */}
      {contato.gravacao ? (
        <div className="mt-1 text-xs">
          <GravacaoLigacao ligacaoId={contato.gravacao.ligacaoId} partes={contato.gravacao.partes} />
        </div>
      ) : (
        contato.origem === 'ligacao_automatica' &&
        contato.resultado === 'respondeu' && <p className="mt-1 text-[11px] text-dark-500">🎧 A gravação aparece aqui alguns minutos depois da ligação.</p>
      )}
      {contato.ligacao?.print && (
        <a href={contato.ligacao.print} target="_blank" rel="noreferrer" className="mt-1 inline-block">
          <img src={contato.ligacao.print} alt="print da ligação" className="h-16 rounded border border-dark-600" />
        </a>
      )}
      {contato.ligacao && contato.editavel && (
        <div className="mt-1">
          <NaoFoiConversaButton ligacaoId={contato.ligacao.id} efetiva={contato.ligacao.efetiva} tiradaPeloBotao={contato.ligacao.tiradaPeloBotao} />
        </div>
      )}
    </div>
  )
}
