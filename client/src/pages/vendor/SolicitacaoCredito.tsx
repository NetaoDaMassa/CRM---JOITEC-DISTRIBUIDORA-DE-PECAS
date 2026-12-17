import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { ShieldCheck, Paperclip, X, MessageCircle, ChevronDown, ChevronUp, Search } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { useAuth } from '../../contexts/AuthContext'
import { formatarMoeda as formatarMoedaBr } from '../../lib/moeda'
import { parseValorBr } from '../../lib/valorBr'
import { formatDateTime } from '../../lib/utils'
import { buildContestarCreditoWaLink } from '../../lib/creditoWhatsapp'
import { Input, Textarea } from '../../components/ui/Input'
import Button from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import ClientePicker from '../../components/ClientePicker'
import ConversarSobreIssoButton from '../../components/chat/ConversarSobreIssoButton'
import ComoUsar from '../../components/ui/ComoUsar'

// "Contestar no WhatsApp" sai no fim de novembro (João, 2026-11-27): a
// conversa com o financeiro passa a ser pelo "Conversar sobre isso" (chat
// interno do CRM). Até lá o botão fica com o aviso.
const WHATSAPP_ATE = '2026-11-30'
function whatsappAindaVale() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) <= WHATSAPP_ATE
}

function formatarMoeda(v: number | null | undefined): string {
  return v == null ? '—' : formatarMoedaBr(v)
}

const STATUS_LABEL: Record<string, string> = { pendente: 'Pendente', liberado: 'Liberado', negado: 'Negado' }
// Confirmar pagamento usa as mesmas situações com outro nome.
const STATUS_PAGAMENTO: Record<string, string> = { pendente: 'Conferindo', liberado: 'Confirmado', negado: 'Golpe' }
const STATUS_COR: Record<string, string> = {
  pendente: 'text-amber-400 bg-amber-900/20 border-amber-700/40',
  liberado: 'text-green-400 bg-green-900/20 border-green-700/40',
  negado: 'text-red-400 bg-red-900/20 border-red-700/40',
}

type Anexo = { urlArquivo: string; nomeArquivo: string; tipoArquivo?: string }

async function fazerUpload(file: File): Promise<Anexo> {
  const formData = new FormData()
  formData.append('file', file)
  const token = localStorage.getItem('odin_token')
  const resp = await fetch('/upload/solicitacao-credito-anexo', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData })
  const json = await resp.json()
  if (!resp.ok) throw new Error(json.error ?? 'Falha no upload')
  return { urlArquivo: json.path, nomeArquivo: json.nome, tipoArquivo: json.tipo }
}

// Odin Compressores (João, 2026-12-03): lá o vendedor cadastra lead e
// proposta — cliente só nasce quando vende. A mesma busca mostra os clientes
// da carteira e também os leads/propostas da pessoa. Escolher lead/proposta
// passa pro modo "Só o CNPJ" já preenchido.
type LeadOuProposta = { tipo: 'lead' | 'proposta'; id: number; nome: string; contato: string | null; cnpj: string | null; telefone: string | null; status: string; em: string }
function ClienteOuLeadPicker({
  cliente,
  onCliente,
  onLeadOuProposta,
}: {
  cliente: { id: number; razaoSocial: string } | null
  onCliente: (c: { id: number; razaoSocial: string } | null) => void
  onLeadOuProposta: (x: LeadOuProposta) => void
}) {
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const termo = busca.trim()
  const { data: cls, isFetching: f1 } = trpc.clientes.list.useQuery({ q: termo, pagina: 1 }, { enabled: aberto && termo.length >= 2 })
  const { data: lp, isFetching: f2 } = trpc.solicitacaoCredito.buscarLeadsPropostas.useQuery({ q: termo }, { enabled: aberto && termo.length >= 2 })
  useEffect(() => {
    const fora = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setAberto(false)
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [])
  if (cliente)
    return (
      <div>
        <p className="text-sm text-dark-200 font-medium mb-1.5">Cliente</p>
        <div className="flex items-center gap-2 rounded-xl border border-dark-600 bg-dark-900 px-3 py-2">
          <span className="text-sm text-dark-100 flex-1 truncate">{cliente.razaoSocial}</span>
          <button type="button" onClick={() => onCliente(null)} className="text-dark-500 hover:text-red-400" title="Trocar">
            <X size={14} />
          </button>
        </div>
      </div>
    )
  const clientesAchados = cls?.items ?? []
  const itens = lp?.itens ?? []
  const nada = termo.length >= 2 && !f1 && !f2 && !clientesAchados.length && !itens.length
  return (
    <div ref={box} className="relative">
      <p className="text-sm text-dark-200 font-medium mb-1.5">Cliente, proposta ou lead</p>
      <div className="flex items-center gap-2 rounded-xl border border-dark-600 bg-dark-900 px-3 py-2 focus-within:border-gold-500">
        <Search size={15} className="text-dark-500" />
        <input
          value={busca}
          onChange={(e) => { setBusca(e.target.value); setAberto(true) }}
          onFocus={() => setAberto(true)}
          placeholder="Nome, empresa, telefone ou CNPJ"
          className="bg-transparent outline-none text-sm text-dark-100 flex-1"
        />
      </div>
      {aberto && termo.length >= 2 && (
        <div className="absolute z-30 mt-1 w-full max-h-80 overflow-y-auto rounded-xl border border-dark-600 bg-dark-800 shadow-xl">
          {(f1 || f2) && <p className="px-3 py-2 text-xs text-dark-500">Buscando…</p>}
          {clientesAchados.length > 0 && <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-dark-500">Clientes da sua carteira</p>}
          {clientesAchados.map((c) => (
            <button key={'c' + c.id} type="button" onClick={() => { onCliente({ id: c.id, razaoSocial: c.razaoSocial }); setAberto(false); setBusca('') }} className="w-full text-left px-3 py-2 hover:bg-dark-700 text-sm text-dark-100">
              {c.razaoSocial}
              {c.codigo ? <span className="text-[11px] text-dark-500"> · {c.codigo}</span> : null}
            </button>
          ))}
          {itens.length > 0 && <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-dark-500">Suas propostas e leads (vai como "Só o CNPJ")</p>}
          {itens.map((x) => (
            <button key={x.tipo + x.id} type="button" onClick={() => { onLeadOuProposta(x); setAberto(false); setBusca('') }} className="w-full text-left px-3 py-2 hover:bg-dark-700">
              <span className="flex items-center gap-2">
                <span className={`text-[10px] font-bold rounded px-1.5 py-0.5 ${x.tipo === 'proposta' ? 'bg-sky-500/15 text-sky-400' : 'bg-pink-500/15 text-pink-400'}`}>{x.tipo === 'proposta' ? 'Proposta' : 'Lead'}</span>
                <span className="text-sm text-dark-100 truncate">{x.nome}</span>
              </span>
              <span className="block text-[11px] text-dark-500 truncate">
                {[x.contato, x.telefone, x.cnpj ? `CNPJ ${x.cnpj}` : 'sem CNPJ', new Date(String(x.em).replace(' ', 'T') + (String(x.em).includes('T') ? '' : 'Z')).toLocaleDateString('pt-BR')].filter(Boolean).join(' · ')}
              </span>
            </button>
          ))}
          {nada && <p className="px-3 py-2 text-sm text-dark-400">Nada encontrado. Use "Só o CNPJ (sem cadastro)".</p>}
        </div>
      )}
    </div>
  )
}

// Form de abertura — o vendedor só pode escolher cliente da própria
// carteira (ClientePicker já restringe isso em clientes.list pra não-admin).
// Anexos aceitam qualquer tipo (print, PDF, áudio, vídeo), um a um, igual
// CartaoCredito.tsx. Pedido do João, 2026-10-01.
function FormularioNovaSolicitacao() {
  const utils = trpc.useUtils()
  // Só Odin Compressores: dá pra mandar só o CNPJ, sem o cliente estar
  // cadastrado (João, 2026-11-27).
  const { empresaAtivaId } = useAuth()
  const { data: empresas } = trpc.empresas.list.useQuery()
  // Compretec Loja Física (João, 2026-12-11): igual, e aceita CPF também.
  const slugAtivo = empresas?.find((e) => e.id === empresaAtivaId)?.slug
  const ehOdin = slugAtivo === 'odin-compressores'
  const aceitaCpf = slugAtivo === 'compretec-loja-fisica'
  const podeSoCnpj = ehOdin || aceitaCpf
  const [semCadastro, setSemCadastro] = useState(false)
  const [cnpj, setCnpj] = useState('')
  const [nomeEmpresa, setNomeEmpresa] = useState('')
  const soCnpj = podeSoCnpj && semCadastro
  const [tipoEscolhido, setTipo] = useState<'consulta' | 'limite' | 'pagamento'>('consulta')
  // "Confirmar pagamento" só na Compretec Loja Física (João, 2026-12-11).
  const podePagamento = slugAtivo === 'compretec-loja-fisica'
  const tipo = tipoEscolhido === 'pagamento' && !podePagamento ? 'consulta' : tipoEscolhido
  const [tipoConsulta, setTipoConsulta] = useState<'geral' | 'limpo'>('geral')
  const [cliente, setCliente] = useState<{ id: number; razaoSocial: string } | null>(null)
  const [valorPedido, setValorPedido] = useState('')
  const [valorPagamento, setValorPagamento] = useState('')
  const [informacoesFiscais, setInformacoesFiscais] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [clienteBalcao, setClienteBalcao] = useState(false)
  const [anexos, setAnexos] = useState<Anexo[]>([])
  const [enviandoArquivo, setEnviandoArquivo] = useState(false)
  // Odin Compressores (2026-12-04): pedidos de crédito feitos pelas propostas
  // — a Agatha (chave credito_propostas_odin) faz a solicitação daqui.
  const [pedidoPropostaId, setPedidoPropostaId] = useState<number | null>(null)
  const { data: filaPropostas } = trpc.pedidosCreditoProposta.fila.useQuery(undefined, { enabled: ehOdin, refetchInterval: 60_000 })
  function usarPedido(p: NonNullable<typeof filaPropostas>[number]) {
    const doc = (p.cnpj ?? '').replace(/\D/g, '')
    setPedidoPropostaId(p.id)
    setTipo(p.tipo)
    setSemCadastro(true)
    setCnpj(doc)
    setNomeEmpresa(p.clienteNome)
    setValorPedido(p.valorPedido ? String(p.valorPedido).replace('.', ',') : '')
    setObservacoes([`Pedido pela proposta #${p.propostaId} (${p.solicitante}, vendedor ${p.vendedor})`, p.observacao].filter(Boolean).join(' — '))
    if (doc.length !== 14) toast('A proposta não tem CNPJ completo — digite o CNPJ do cliente.', { icon: 'ℹ️' })
  }

  const criarMut = trpc.solicitacaoCredito.solicitar.useMutation({
    onSuccess() {
      toast.success('Solicitação enviada pro Financeiro')
      setCliente(null)
      setCnpj('')
      setNomeEmpresa('')
      setValorPedido('')
      setValorPagamento('')
      setInformacoesFiscais('')
      setObservacoes('')
      setClienteBalcao(false)
      setAnexos([])
      setPedidoPropostaId(null)
      utils.solicitacaoCredito.meusPedidos.invalidate()
      utils.solicitacaoCredito.pedidosDaEmpresa.invalidate()
      utils.pedidosCreditoProposta.fila.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })

  async function onSelecionarArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setEnviandoArquivo(true)
    try {
      const anexo = await fazerUpload(file)
      setAnexos((prev) => [...prev, anexo])
    } catch (err: any) {
      toast.error(err.message ?? 'Erro no upload')
    } finally {
      setEnviandoArquivo(false)
    }
  }

  function enviar() {
    if (soCnpj) {
      const tam = cnpj.replace(/\D/g, '').length
      if (tam !== 14 && !(aceitaCpf && tam === 11)) return toast.error(aceitaCpf ? 'Digite o CNPJ (14 números) ou o CPF (11 números) completo' : 'Digite o CNPJ completo (14 números)')
      if (nomeEmpresa.trim().length < 2) return toast.error(aceitaCpf ? 'Digite o nome do cliente' : 'Digite o nome da empresa')
    } else if (!cliente) return toast.error('Escolha o cliente')
    const pedidoNumero = tipo === 'limite' && valorPedido ? parseValorBr(valorPedido) : undefined
    if (tipo === 'limite' && valorPedido && !pedidoNumero) return toast.error('Valor do pedido inválido')
    const pagamentoNumero = tipo === 'pagamento' ? parseValorBr(valorPagamento) : undefined
    if (tipo === 'pagamento' && !(pagamentoNumero && pagamentoNumero > 0)) return toast.error('Informe o valor do pagamento')
    criarMut.mutate({
      clienteId: soCnpj ? undefined : cliente!.id,
      cnpjAvulso: soCnpj ? cnpj : undefined,
      nomeAvulso: soCnpj ? nomeEmpresa.trim() : undefined,
      tipo,
      tipoConsulta: tipo === 'consulta' ? tipoConsulta : undefined,
      valorPedido: pedidoNumero,
      valorSolicitado: pagamentoNumero ?? undefined,
      informacoesFiscais: tipo === 'pagamento' ? undefined : informacoesFiscais.trim() || undefined,
      observacoes: observacoes.trim() || undefined,
      anexos: anexos.length ? anexos : undefined,
      clienteBalcao,
      pedidoPropostaId: pedidoPropostaId ?? undefined,
    })
  }

  return (
    <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 space-y-3">
      <p className="text-sm font-medium text-dark-100">Nova solicitação de crédito</p>

      {!!filaPropostas?.length && (
        <div className="rounded-xl border border-gold-600/50 bg-gold-900/10 p-3 space-y-2">
          <p className="text-sm font-semibold text-gold-300">Pedidos das propostas esperando você ({filaPropostas.length})</p>
          {filaPropostas.map((p) => (
            <div key={p.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs ${pedidoPropostaId === p.id ? 'border-gold-500 bg-dark-700' : 'border-dark-600 bg-dark-900/60'}`}>
              <div className="flex-1 min-w-[200px]">
                <p className="text-dark-100 font-medium">
                  {p.tipo === 'limite' ? 'Limite' : 'Consulta'} · {p.clienteNome} <span className="text-dark-400">· proposta #{p.propostaId}</span>
                </p>
                <p className="text-dark-400">
                  {p.solicitante} pediu{p.valorPedido ? ` · pedido de ${formatarMoeda(p.valorPedido)}` : ''}{p.cnpj ? ` · ${p.cnpj}` : ' · sem CNPJ'}{p.observacao ? ` — ${p.observacao}` : ''}
                </p>
              </div>
              <Button size="sm" variant={pedidoPropostaId === p.id ? 'primary' : 'secondary'} onClick={() => usarPedido(p)}>
                {pedidoPropostaId === p.id ? 'Preenchido abaixo' : 'Fazer a solicitação'}
              </Button>
            </div>
          ))}
        </div>
      )}

      <div>
        <p className="text-sm text-dark-200 font-medium mb-1.5">O que você precisa?</p>
        <div className="flex flex-wrap gap-2">
          <Button variant={tipo === 'consulta' ? 'primary' : 'secondary'} size="sm" onClick={() => setTipo('consulta')}>
            Consulta
          </Button>
          <Button variant={tipo === 'limite' ? 'primary' : 'secondary'} size="sm" onClick={() => setTipo('limite')}>
            Limite de crédito
          </Button>
          {podePagamento && (
            <Button variant={tipo === 'pagamento' ? 'primary' : 'secondary'} size="sm" onClick={() => { setTipo('pagamento'); setPedidoPropostaId(null) }}>
              Confirmar pagamento
            </Button>
          )}
        </div>
      </div>

      {tipo === 'consulta' && (
        <p className="text-xs text-dark-400">O financeiro responde primeiro se o cliente está limpo no Serasa (com a data da consulta) e o limite.</p>
      )}
      {tipo === 'pagamento' && (
        <p className="text-xs text-dark-400">O financeiro confere se o dinheiro caiu na conta. Não precisa gerar pedido: fica ligado ao cliente. Espere a confirmação antes de entregar.</p>
      )}
      {false && (
        <div>
          <p className="text-xs text-dark-400 mb-1.5">Tipo de consulta</p>
          <div className="flex gap-2">
            <Button variant={tipoConsulta === 'geral' ? 'primary' : 'secondary'} size="sm" onClick={() => setTipoConsulta('geral')}>
              Consulta geral
            </Button>
            <Button variant={tipoConsulta === 'limpo' ? 'primary' : 'secondary'} size="sm" onClick={() => setTipoConsulta('limpo')}>
              Só verificar se está limpo
            </Button>
          </div>
        </div>
      )}

      {podeSoCnpj && (
        <div className="flex gap-2">
          <Button variant={!semCadastro ? 'primary' : 'secondary'} size="sm" onClick={() => setSemCadastro(false)}>
            Cliente cadastrado
          </Button>
          <Button variant={semCadastro ? 'primary' : 'secondary'} size="sm" onClick={() => setSemCadastro(true)}>
            {aceitaCpf ? 'Só o CNPJ ou CPF (sem cadastro)' : 'Só o CNPJ (sem cadastro)'}
          </Button>
        </div>
      )}
      {soCnpj ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input label={aceitaCpf ? 'CNPJ ou CPF *' : 'CNPJ *'} value={cnpj} onChange={(e) => setCnpj(e.target.value)} placeholder={aceitaCpf ? 'Só os números do CNPJ ou CPF' : '00.000.000/0000-00'} inputMode="numeric" />
          <Input label={aceitaCpf ? 'Nome do cliente *' : 'Nome da empresa *'} value={nomeEmpresa} onChange={(e) => setNomeEmpresa(e.target.value)} placeholder={aceitaCpf ? 'Nome completo ou razão social' : 'Razão social ou nome fantasia'} />
        </div>
      ) : (
        ehOdin ? (
          <ClienteOuLeadPicker
            cliente={cliente}
            onCliente={setCliente}
            onLeadOuProposta={(x) => {
              setSemCadastro(true)
              setNomeEmpresa(x.nome)
              setCnpj(x.cnpj && x.cnpj.length === 14 ? x.cnpj : '')
              const ref = `${x.tipo === 'proposta' ? 'Proposta' : 'Lead'} #${x.id} — ${x.nome}${x.contato ? ` (${x.contato})` : ''}${x.telefone ? ` · ${x.telefone}` : ''}`
              setObservacoes((o) => (o.includes(ref) ? o : [ref, o].filter(Boolean).join('\n')))
              if (!(x.cnpj && x.cnpj.length === 14)) toast('Esse cadastro não tem CNPJ — digite o CNPJ para enviar.', { icon: 'ℹ️' })
            }}
          />
        ) : (
          <ClientePicker label="Cliente (da sua carteira)" clienteId={cliente?.id ?? null} clienteNome={cliente?.razaoSocial ?? null} onSelect={setCliente} />
        )
      )}

      {tipo === 'limite' && (
        // "Limite desejado" saiu (João, 2026-11-25): vendedor confundia o valor
        // que pediu com o que o financeiro liberou. Só o valor do pedido.
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input label="Valor do pedido de venda" value={valorPedido} onChange={(e) => setValorPedido(e.target.value)} placeholder="R$ 0,00" />
        </div>
      )}

      {tipo === 'pagamento' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input label="Valor do pagamento *" value={valorPagamento} onChange={(e) => setValorPagamento(e.target.value)} placeholder="R$ 0,00" inputMode="decimal" />
        </div>
      )}

      {tipo !== 'pagamento' && <Textarea
        label="Informações fiscais (opcional)"
        placeholder="CNPJ, IE, situação fiscal, limite já usado, etc."
        rows={2}
        value={informacoesFiscais}
        onChange={(e) => setInformacoesFiscais(e.target.value)}
      />}
      <Textarea
        label="Observações (opcional)"
        placeholder="Contexto da negociação, urgência, o que o cliente pediu..."
        rows={3}
        value={observacoes}
        onChange={(e) => setObservacoes(e.target.value)}
      />
      {/* Cliente esperando no balcão (João, 2026-12-03): prioridade na fila do financeiro. */}
      {slugAtivo === 'compretec-loja-fisica' && <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${clienteBalcao ? 'border-orange-400 bg-orange-500/20 text-orange-100' : 'border-dark-600 text-dark-200 hover:border-orange-400/60'}`}>
        <input type="checkbox" className="mt-1 accent-orange-500" checked={clienteBalcao} onChange={(e) => setClienteBalcao(e.target.checked)} />
        <span>
          <b>🏪 Cliente esperando no balcão</b> — apita um alarme pro financeiro responder na hora. Marque só quando o cliente está na loja aguardando.
        </span>
      </label>}

      <div className="space-y-2">
        <p className="text-sm text-dark-200 font-medium">{tipo === 'pagamento' ? 'Comprovante do pagamento (foto, print ou PDF)' : 'Anexos (print, comprovante, áudio, vídeo...)'}</p>
        <div className="flex items-center gap-2 flex-wrap">
          {anexos.map((a, i) => (
            <span key={i} className="flex items-center gap-1 text-xs bg-dark-700 border border-dark-600 rounded-full px-2 py-1 text-dark-200">
              <Paperclip size={11} /> {a.nomeArquivo}
              <button type="button" onClick={() => setAnexos((prev) => prev.filter((_, idx) => idx !== i))} className="text-dark-500 hover:text-red-400">
                <X size={11} />
              </button>
            </span>
          ))}
          <label className="text-xs text-gold-400 hover:underline cursor-pointer">
            {enviandoArquivo ? 'Enviando...' : '+ anexar arquivo'}
            <input type="file" className="hidden" onChange={onSelecionarArquivo} disabled={enviandoArquivo} />
          </label>
        </div>
      </div>

      <Button loading={criarMut.isPending} onClick={enviar}>
        Enviar solicitação
      </Button>
    </div>
  )
}

const TIPO_LABEL: Record<string, string> = { consulta: 'Consulta', limite: 'Limite de crédito', pagamento: 'Confirmar pagamento' }
const TIPO_CONSULTA_LABEL: Record<string, string> = { geral: 'Consulta geral', limpo: 'Só verificar se está limpo' }

type Solicitacao = {
  id: number
  clienteId: number | null
  vendedorNome: string
  clienteNome: string
  clienteCodigo: string
  tipo: string
  tipoConsulta: string | null
  status: string
  valorSolicitado: number | null
  informacoesFiscais: string | null
  observacoes: string | null
  valorLiberado: number | null
  quemLiberou: string | null
  motivoResposta: string | null
  serasaObservacao: string | null
  decisorNome: string | null
  decisorWhatsapp: string | null
  decididoEm: string | null
  createdAt: string
  clienteBalcao?: boolean
  anexos: { id: number; origem: string; urlArquivo: string; nomeArquivo: string }[]
}

function LinhaSolicitacao({ s, mostrarVendedor }: { s: Solicitacao; mostrarVendedor?: boolean }) {
  const ehPagamento = s.tipo === 'pagamento'
  const { user } = useAuth()
  const [aberto, setAberto] = useState(false)
  const anexosVendedor = s.anexos.filter((a) => a.origem === 'vendedor')
  const anexosFinanceiro = s.anexos.filter((a) => a.origem === 'financeiro')

  return (
    <div className="p-4">
      <button type="button" onClick={() => setAberto((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
        <div>
          <p className="text-sm text-dark-100 font-medium">
            {s.clienteNome}
            {s.clienteBalcao && <span className="ml-2 rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-dark-900">🏪 BALCÃO · PRIORIDADE</span>}
          </p>
          <p className="text-xs text-dark-500">
            {s.tipo === 'consulta' && s.tipoConsulta ? TIPO_CONSULTA_LABEL[s.tipoConsulta] : TIPO_LABEL[s.tipo]} · Cód. {s.clienteCodigo} ·{' '}
            {formatDateTime(s.createdAt)}
            {mostrarVendedor && <> · pedido de {s.vendedorNome}</>}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {/* Valor que o financeiro LIBEROU, bem à vista (João, 2026-11-25). */}
          {s.status === 'liberado' && s.valorLiberado != null && (
            <span className="text-right leading-tight">
              <span className="block text-[10px] uppercase tracking-wide text-dark-500">limite liberado</span>
              <span className="block text-base font-bold text-green-400">{formatarMoeda(s.valorLiberado)}</span>
            </span>
          )}
          {ehPagamento && s.valorSolicitado != null && (
            <span className="text-right leading-tight">
              <span className="block text-[10px] uppercase tracking-wide text-dark-500">{s.status === 'negado' ? 'valor perdido' : s.status === 'liberado' ? 'valor recebido' : 'valor a confirmar'}</span>
              <span className={`block text-base font-bold ${s.status === 'negado' ? 'text-red-400' : s.status === 'liberado' ? 'text-green-400' : 'text-amber-400'}`}>{formatarMoeda(s.valorSolicitado)}</span>
            </span>
          )}
          <Badge className={STATUS_COR[s.status]}>{(ehPagamento ? STATUS_PAGAMENTO : STATUS_LABEL)[s.status]}</Badge>
          {aberto ? <ChevronUp size={16} className="text-dark-500" /> : <ChevronDown size={16} className="text-dark-500" />}
        </div>
      </button>

      {aberto && (
        <div className="mt-3 space-y-3 text-sm">
          <div className="space-y-1">
            <ConversarSobreIssoButton tipoOrigem="consulta_credito" idOrigem={s.id} titulo={`Consulta de crédito — ${s.clienteNome}`} />
            <p className="text-[11px] text-dark-500">Dúvida ou quer contestar a resposta? Use o <b>Conversar sobre isso</b>: a conversa fica no chat do CRM junto com esta consulta.</p>
          </div>
          {s.informacoesFiscais && (
            <div>
              <p className="text-xs text-dark-500 uppercase tracking-wide">Informações fiscais</p>
              <p className="text-dark-200">{s.informacoesFiscais}</p>
            </div>
          )}
          {s.observacoes && (
            <div>
              <p className="text-xs text-dark-500 uppercase tracking-wide">Observações</p>
              <p className="text-dark-200">{s.observacoes}</p>
            </div>
          )}
          {!!anexosVendedor.length && (
            <div className="flex flex-wrap gap-2">
              {anexosVendedor.map((a) => (
                <a key={a.id} href={a.urlArquivo} target="_blank" rel="noreferrer" className="text-xs text-gold-400 hover:underline flex items-center gap-1">
                  <Paperclip size={10} /> {a.nomeArquivo}
                </a>
              ))}
            </div>
          )}

          {s.status !== 'pendente' && (
            <div className="bg-dark-900/60 rounded-lg p-3 space-y-2 border border-dark-700">
              <p className="text-xs text-dark-500 uppercase tracking-wide">Resposta do Financeiro</p>
              {ehPagamento && s.status === 'liberado' && <p className="text-green-400 font-medium">Pagamento confirmado — {formatarMoeda(s.valorSolicitado)}</p>}
              {ehPagamento && s.status === 'negado' && <p className="text-red-400 font-medium">Golpe — {formatarMoeda(s.valorSolicitado)} perdido</p>}
              {!ehPagamento && s.status === 'liberado' &&
                (s.tipo === 'consulta' && s.tipoConsulta === 'limpo' ? (
                  <p className="text-green-400 font-medium">Cliente está limpo</p>
                ) : (
                  <div>
                    <p className="text-green-400 font-medium">Liberado — {formatarMoeda(s.valorLiberado)}</p>
                    <p className="text-[11px] text-dark-500">Valor de limite de crédito do cliente</p>
                  </div>
                ))}
              {!ehPagamento && s.status === 'negado' && (
                <p className="text-red-400 font-medium">
                  {s.tipo === 'consulta' && s.tipoConsulta === 'limpo' ? 'Cliente não está limpo' : 'Negado'}
                </p>
              )}
              {s.quemLiberou && <p className="text-dark-300 text-xs">Decidido por: {s.quemLiberou}</p>}
              {s.motivoResposta && <p className="text-dark-200">{s.motivoResposta}</p>}
              {s.serasaObservacao && (
                <p className="text-dark-300 text-xs">
                  <span className="text-dark-500">Serasa:</span> {s.serasaObservacao}
                </p>
              )}
              {!!anexosFinanceiro.length && (
                <div className="flex flex-wrap gap-2">
                  {anexosFinanceiro.map((a) => (
                    <a key={a.id} href={a.urlArquivo} target="_blank" rel="noreferrer" className="text-xs text-gold-400 hover:underline flex items-center gap-1">
                      <Paperclip size={10} /> {a.nomeArquivo}
                    </a>
                  ))}
                </div>
              )}
              {s.decididoEm && <p className="text-xs text-dark-500">{formatDateTime(s.decididoEm)}</p>}

              {s.decisorWhatsapp && whatsappAindaVale() && (
                <div className="space-y-1">
                <a
                  href={buildContestarCreditoWaLink({
                    decisorWhatsapp: s.decisorWhatsapp,
                    vendedorNome: user?.name ?? '',
                    clienteNome: s.clienteNome,
                    decisao: s.status as 'liberado' | 'negado',
                    motivoResposta: s.motivoResposta ?? '',
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-green-500 hover:text-green-400 font-medium"
                >
                  <MessageCircle size={13} /> Contestar no WhatsApp
                </a>
                <p className="text-[11px] text-amber-400">Atenção: o botão do WhatsApp só fica até 30/11. Depois disso, use o <b>Conversar sobre isso</b> (chat do CRM), lá em cima.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function diasDesde(iso: string) {
  const hoje = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) + 'T00:00:00')
  const n = Math.round((hoje.getTime() - new Date(iso.slice(0, 10) + 'T00:00:00').getTime()) / 86400000)
  return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`
}
const dataBr = (d: string) => d.slice(0, 10).split('-').reverse().join('/')

// Pesquisar antes de pedir (João, 2026-11-24): o vendedor digita código,
// CNPJ ou nome e vê se o cliente já foi consultado (em qualquer empresa do
// grupo) e se já tem pedido esperando resposta — pra não mandar de novo.
function PesquisarCliente() {
  const [texto, setTexto] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 350)
    return () => clearTimeout(t)
  }, [texto])
  const { data, isFetching } = trpc.solicitacaoCredito.pesquisarClienteVendedor.useQuery({ q }, { enabled: q.length >= 2 })

  return (
    <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 space-y-3">
      <div>
        <p className="text-sm font-medium text-dark-100">Antes de pedir: esse cliente já foi consultado?</p>
        <p className="text-xs text-dark-500">Digite o código, o CNPJ/CPF ou o nome. Vale para todas as empresas do grupo e também mostra a data de consulta gravada no SAP.</p>
      </div>
      <Input icon={<Search size={14} />} placeholder="Ex: C001234 ou 12.345.678/0001-90" value={texto} onChange={(e) => setTexto(e.target.value)} />
      {q.length >= 2 && isFetching && !data && <p className="text-sm text-dark-400">Procurando...</p>}
      {q.length >= 2 && data && !data.grupos.length && <p className="text-sm text-dark-400">Nenhum cliente encontrado com "{q}".</p>}
      {data?.muitos && <p className="text-xs text-amber-400">Muitos resultados — digite o código ou o CNPJ completo.</p>}
      {q.length >= 2 &&
        data?.grupos.map((g) => {
          const u = g.ultimaConsulta
          return (
            <div key={g.chave} className="border border-dark-600 rounded-xl p-3 space-y-2">
              <div>
                <p className="text-sm font-medium text-dark-50">{g.nome}</p>
                <p className="text-xs text-dark-400">
                  {g.documento ? <>CNPJ/CPF {g.documento} · </> : null}
                  {g.cadastros.map((c) => `${c.codigo} (${c.empresaNome})`).join(' · ')}
                </p>
              </div>
              {u?.serasaConsultaEm ? (
                <div className={`rounded-lg border px-3 py-2 text-sm ${u.serasaLimpo ? 'bg-green-500/10 border-green-500/30 text-green-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
                  <span className="font-semibold">
                    Consultado em {dataBr(u.serasaConsultaEm)} ({diasDesde(u.serasaConsultaEm)})
                  </span>{' '}
                  · {u.serasaLimpo ? 'Limpo' : 'Não está limpo'} · {STATUS_LABEL[u.status]} · {u.empresaNome}
                </div>
              ) : g.sapSerasaEm ? (
                <div className="rounded-lg border px-3 py-2 text-sm bg-sky-500/10 border-sky-500/30 text-sky-200">
                  <span className="font-semibold">
                    Consultado em {dataBr(g.sapSerasaEm)} ({diasDesde(g.sapSerasaEm)})
                  </span>{' '}
                  · data gravada no cadastro do SAP
                  <p className="text-xs text-sky-300/80 mt-0.5">O SAP só guarda a data da consulta. Para saber se está limpo e o limite, peça a consulta aqui embaixo.</p>
                </div>
              ) : (
                <div className="rounded-lg border px-3 py-2 text-sm bg-dark-700/50 border-dark-600 text-dark-300">Ainda não foi consultado.</div>
              )}
              {u?.serasaConsultaEm && g.sapSerasaEm && g.sapSerasaEm > u.serasaConsultaEm.slice(0, 10) && (
                <p className="text-xs text-sky-300">No cadastro do SAP tem uma consulta mais recente: {dataBr(g.sapSerasaEm)} ({diasDesde(g.sapSerasaEm)}).</p>
              )}
              {g.pendenteDesde && (
                <div className="rounded-lg border px-3 py-2 text-sm bg-amber-500/10 border-amber-500/30 text-amber-300">
                  Já tem pedido esperando resposta do financeiro desde {formatDateTime(g.pendenteDesde)} — não precisa mandar de novo.
                </div>
              )}
            </div>
          )
        })}
    </div>
  )
}

export default function SolicitacaoCredito() {
  const { data: meus, isLoading: carregandoMeus } = trpc.solicitacaoCredito.meusPedidos.useQuery()
  // Gestor com a permissão vê também as consultas de toda a empresa (só leitura).
  const { data: daEmpresa } = trpc.solicitacaoCredito.pedidosDaEmpresa.useQuery()
  const [verEmpresa, setVerEmpresa] = useState(true)
  const mostraEmpresa = !!daEmpresa && verEmpresa
  const pedidos = mostraEmpresa ? daEmpresa : meus
  const isLoading = carregandoMeus

  return (
    <div className="p-6 max-w-3xl space-y-4">
      <div className="flex items-center gap-2">
        <ShieldCheck size={20} className="text-gold-400" />
        <div>
          <h1 className="font-heading text-xl text-dark-50">Consulta/Solicitação de Crédito</h1>
          <p className="text-sm text-dark-400">Peça a liberação de crédito de um cliente da sua carteira pro Financeiro.</p>
        </div>
      </div>

      <ComoUsar
        chave="consulta_credito_vendedor"
        titulo="Como pedir consulta ou limite de crédito (passo a passo)"
        passos={[
          <>
            <b>Pesquise antes:</b> na caixa "Antes de pedir", digite o código, o CNPJ/CPF ou o nome do cliente. Se ele foi consultado há pouco tempo ou já tem pedido esperando, não precisa mandar de novo.
          </>,
          <>
            Em <b>Nova solicitação</b>, escolha <b>Consulta</b> (o financeiro diz se o cliente está limpo no Serasa e qual o limite) ou <b>Limite de crédito</b> (quando precisa de limite para um pedido; informe o valor do pedido). Na Compretec Loja Física, para o financeiro conferir um pagamento antes do pedido, use <b>Confirmar pagamento</b>.
          </>,
          <>
            Escolha o <b>cliente da sua carteira</b>. Se quiser, preencha informações fiscais e observações e anexe prints ou documentos.
          </>,
          <>
            Clique em <b>Enviar solicitação</b>. Ela aparece na lista lá embaixo como <b>Pendente</b>.
          </>,
          <>
            Quando o financeiro responder, o status muda para <b>Liberado</b> (com o limite em verde) ou <b>Negado</b>. Clique na solicitação para ver o motivo.
          </>,
          <>
            Dúvida ou discordou da resposta? Abra a solicitação e use <b>Conversar sobre isso</b>. A conversa vai para o chat do CRM, junto com a consulta.
          </>,
        ]}
        dicas={[
          <>Um pedido pendente por cliente de cada tipo. Espere a resposta antes de pedir de novo.</>,
          <>
            Guia completo:{' '}
            <a href="/guia/#credito" target="_blank" rel="noreferrer" className="text-gold-400 hover:underline">
              Guia do Vendedor → Crédito
            </a>
          </>,
        ]}
      />

      <PesquisarCliente />

      <FormularioNovaSolicitacao />

      {daEmpresa && (
        <div className="flex gap-2">
          <Button size="sm" variant={mostraEmpresa ? 'primary' : 'secondary'} onClick={() => setVerEmpresa(true)}>
            Consultas da empresa
          </Button>
          <Button size="sm" variant={!mostraEmpresa ? 'primary' : 'secondary'} onClick={() => setVerEmpresa(false)}>
            Só as minhas
          </Button>
        </div>
      )}

      <div className="bg-dark-800 border border-dark-600 rounded-2xl divide-y divide-dark-700">
        {isLoading && <p className="p-4 text-dark-400 text-sm">Carregando...</p>}
        {!isLoading && !pedidos?.length && <p className="p-4 text-dark-400 text-sm">Nenhuma solicitação ainda.</p>}
        {pedidos?.map((s) => (
          <LinhaSolicitacao key={s.id} s={s as Solicitacao} mostrarVendedor={mostraEmpresa} />
        ))}
      </div>
    </div>
  )
}
