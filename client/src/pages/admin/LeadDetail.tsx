import GravacoesDoContato from '../../components/ui/GravacoesDoContato'
import BotaoServico from '../../components/servicos/BotaoServico'
import LojaVirtualLead from '../../components/LojaVirtualLead'
import ConversaWhatsappLead from '../../components/ConversaWhatsappLead'
import Observacoes from '../../components/Observacoes'
import { useState, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Paperclip, Trash2, ArrowLeft, ShieldAlert, Phone, Mail, Building2, MapPin, Calendar, Clock,
  MessageSquare, Repeat2, Bell, Eye, MousePointerClick, FileText, Download, ChevronDown, Hash, AlertCircle, Pencil, Smartphone,
} from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { useAuth } from '../../contexts/AuthContext'
import { formatarMoeda } from '../../lib/moeda'
import { parseValorBr } from '../../lib/valorBr'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import { Input, Textarea } from '../../components/ui/Input'
import Select from '../../components/ui/Select'
import LeadContatoButtons, { LeadWhatsappButton } from '../../components/ui/LeadContatoButtons'
import EmailButton from '../../components/ui/EmailButton'
import { Badge } from '../../components/ui/Badge'
import { timeAgo, dataProximoContato } from '../../lib/utils'
import { formatarTempoUtil } from '../../lib/horasUteis'
import LeadChangeStatusModal from '../../components/LeadChangeStatusModal'
import LeadReopenDisqualifiedModal from '../../components/LeadReopenDisqualifiedModal'
import LeadContactAttemptForm from '../../components/LeadContactAttemptForm'
import LeadNegotiationTagPicker from '../../components/LeadNegotiationTagPicker'
import LeadProductLineTagPicker from '../../components/LeadProductLineTagPicker'
import TransferirParaCarteiraModal from '../../components/TransferirParaCarteiraModal'
import ConversarSobreIssoButton from '../../components/chat/ConversarSobreIssoButton'
import TransferirParaPropostasModal from '../../components/TransferirParaPropostasModal'
import {
  LEAD_STATUS_VALUES,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_COLORS,
  LEAD_SEGMENT_LABELS,
  LEAD_SEGMENT_VALUES,
  LEAD_CHANNEL_LABELS,
  LEAD_RESULT_LABELS,
  LEAD_PAYMENT_METHOD_LABELS,
  LEAD_PAYMENT_METHOD_VALUES,
  isLeadTerminalStatus,
  isLeadStatusAllowedForEmpresa,
  getLeadContactUrgency,
  leadTelefoneCompleto,
  leadTelefoneFormatado,
  labelOrigemLead,
  telefoneEstrangeiro,
  empresaSemSap,
} from '../../lib/leadsShared'

const HISTORY_ACTION_LABELS: Record<string, string> = {
  criado: 'Lead criado',
  status_alterado: 'Mudança de etapa',
  reaberto_desqualificado: 'Reaberto (era desqualificado)',
  desqualificacao_aprovada: 'Desqualificação confirmada',
  tentativa_contato: 'Tentativa de contato',
  transferido: 'Transferido de vendedor',
  transferido_empresa: 'Transferido de empresa',
  duplicado_empresa: 'Duplicado pra outra empresa',
  excluido: 'Excluído',
  reatribuicao_automatica: 'Reatribuído por rodízio',
  email_marketing: 'E-mail marketing',
  loja_virtual: '🛒 Loja virtual',
}

const TRACKING_EVENT_LABELS: Record<string, string> = {
  page_view: 'Visitou uma página',
  click: 'Clicou em um botão',
  form_submit: 'Preencheu um formulário',
  ebook_download: 'Baixou um material',
  blog_signup: 'Assinou o blog',
  meta_ads_lead: 'Preencheu formulário no Meta Ads (Instagram/Facebook)',
}
const TRACKING_EVENT_ICONS: Record<string, typeof Eye> = {
  page_view: Eye,
  click: MousePointerClick,
  form_submit: FileText,
  ebook_download: Download,
  blog_signup: Bell,
  meta_ads_lead: Smartphone,
}

const NOTE_TYPE_ICONS: Record<string, { icon: typeof MessageSquare; classes: string }> = {
  nota: { icon: MessageSquare, classes: 'text-blue-400' },
  followup: { icon: Repeat2, classes: 'text-gold-400' },
  lembrete: { icon: Bell, classes: 'text-purple-400' },
}

function InfoRow({ icon: Icon, label, children }: { icon: typeof Phone; label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-[10px] text-dark-500 uppercase tracking-wide">
        <Icon size={11} /> {label}
      </p>
      <div className="text-dark-200 mt-0.5">{children}</div>
    </div>
  )
}

function MessageTemplateMenu({ phone, email, leadId }: { phone: string; email: string | null; leadId: number }) {
  const [open, setOpen] = useState(false)
  const { data: templates } = trpc.messageTemplates.list.useQuery()

  if (!templates || templates.length === 0) return null

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 text-xs text-gold-400 hover:text-gold-300 border border-gold-600/30 hover:border-gold-500/60 rounded-lg px-2.5 py-1.5 transition-colors"
      >
        Mensagens prontas <ChevronDown size={12} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-50 mt-2 w-72 bg-dark-800 border border-dark-600 rounded-xl shadow-2xl p-2 max-h-80 overflow-y-auto">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-dark-700">
                <span className="text-xs text-dark-200 truncate min-w-0 flex-1">{t.label}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {email && <EmailButton email={email} subject={t.emailSubject} body={t.emailBody} size="sm" />}
                  <LeadWhatsappButton telefone={phone} leadId={leadId} mensagem={t.whatsappText} size="sm" />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function LeadDetailSkeleton() {
  return (
    <div className="p-6 space-y-5">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="h-12 bg-dark-800 rounded-xl animate-pulse" />
      ))}
    </div>
  )
}

export default function LeadDetail() {
  const { id } = useParams()
  const leadId = Number(id)
  const navigate = useNavigate()
  const { user, empresaAtivaId } = useAuth()
  const isAdmin = user?.role === 'admin'
  const isGestor = user?.role === 'gestor'
  const basePath = isAdmin ? '/admin/leads' : '/vendedor/leads'
  const utils = trpc.useUtils()
  const { data: minhasFeatures } = trpc.permissoes.minhasPermissoes.useQuery(undefined, {
    enabled: isGestor || user?.role === 'vendor',
  })
  const podeExcluir = isAdmin || !!minhasFeatures?.includes('leads_excluir')

  const { data: empresas } = trpc.empresas.list.useQuery(undefined, { enabled: !!user })
  const empresaSlug = empresas?.find((e) => e.id === empresaAtivaId)?.slug

  const { data: lead, isLoading } = trpc.leads.get.useQuery({ id: leadId }, { enabled: !!leadId })
  const { data: tracking } = trpc.leads.trackingHistory.useQuery({ id: leadId }, { enabled: !!leadId })

  const [statusModalOpen, setStatusModalOpen] = useState(false)
  const [pendingStatus, setPendingStatus] = useState<string | undefined>(undefined)
  const [reopenModalOpen, setReopenModalOpen] = useState(false)
  const [saleValuesOpen, setSaleValuesOpen] = useState(false)
  const [editarInfoOpen, setEditarInfoOpen] = useState(false)
  const [transferirCarteiraOpen, setTransferirCarteiraOpen] = useState(false)
  const [transferirPropostasOpen, setTransferirPropostasOpen] = useState(false)
  const [perdidoOpen, setPerdidoOpen] = useState(false)
  const [ganhoOpen, setGanhoOpen] = useState(false)
  const [valorGanho, setValorGanho] = useState('')
  const [motivoPerda, setMotivoPerda] = useState('')
  const [noteContent, setNoteContent] = useState('')
  const [noteType, setNoteType] = useState<'nota' | 'lembrete'>('nota')
  const [noteNextContact, setNoteNextContact] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editNextContact, setEditNextContact] = useState('')
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const addNoteMut = trpc.leads.addNote.useMutation({
    onSuccess() {
      toast.success('Anotação adicionada')
      utils.leads.get.invalidate({ id: leadId })
      setNoteContent('')
      setNoteNextContact('')
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const updateNoteMut = trpc.leads.updateNote.useMutation({
    onSuccess() {
      toast.success('Anotação atualizada')
      utils.leads.get.invalidate({ id: leadId })
      setEditingNoteId(null)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const addAttachmentMut = trpc.leads.addAttachment.useMutation({
    onSuccess() {
      toast.success('Anexo adicionado')
      utils.leads.get.invalidate({ id: leadId })
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const deleteAttachmentMut = trpc.leads.deleteAttachment.useMutation({
    onSuccess() {
      toast.success('Anexo removido')
      utils.leads.get.invalidate({ id: leadId })
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const deleteMut = trpc.leads.delete.useMutation({
    onSuccess() {
      toast.success('Lead excluído')
      navigate(basePath)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const confirmarContatoMut = trpc.leads.confirmarContato.useMutation({
    onSuccess(r) {
      toast.success(r.movedToAbordagem ? 'Contato confirmado — lead movido pra Abordagem!' : 'Contato confirmado')
      utils.leads.get.invalidate({ id: leadId })
      utils.leads.list.invalidate()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  const marcarPerdidoMut = trpc.leads.marcarPerdidoPosProposta.useMutation({
    onSuccess() {
      toast.success('Lead marcado como Perdido')
      setPerdidoOpen(false)
      setMotivoPerda('')
      utils.leads.get.invalidate({ id: leadId })
      utils.leads.list.invalidate()
    },
    onError(err) {
      toast.error(err.message)
    },
  })
  const valorGanhoMut = trpc.leads.valorGanhoPosProposta.useMutation({
    onSuccess() {
      toast.success('Valor do pedido salvo')
      setGanhoOpen(false)
      setValorGanho('')
      utils.leads.get.invalidate({ id: leadId })
    },
    onError(err) {
      toast.error(err.message)
    },
  })
  const marcarGanhoMut = trpc.leads.marcarGanhoPosProposta.useMutation({
    onSuccess() {
      toast.success('Lead marcado como Ganho')
      setGanhoOpen(false)
      setValorGanho('')
      utils.leads.get.invalidate({ id: leadId })
      utils.leads.list.invalidate()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const token = localStorage.getItem('odin_token')
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/upload/lead-attachment', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
      if (!res.ok) {
        toast.error('Falha ao enviar o arquivo')
        return
      }
      const data = await res.json()
      addAttachmentMut.mutate({ leadId, filename: data.path, originalName: data.originalName, mimeType: data.mimeType, size: data.size })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  if (isLoading) return <LeadDetailSkeleton />
  if (!lead) return <div className="p-6 text-dark-400 text-sm">Lead não encontrado.</div>

  // Corrigido 2026-09-30: antes `isOwner` dava true pra QUALQUER não-admin,
  // mesmo olhando lead de outra pessoa — só não dava problema porque um
  // vendedor comum nunca conseguia abrir lead alheio (o backend barrava
  // antes de chegar aqui). Com o poder de "vê tudo" (vendedorVeTudo em
  // leads.ts), isso passou a esconder mal as ações — agora é dono de
  // verdade, e quem tem 'leads_gerenciar_todos' concedido usa
  // podeGerenciarTudo pra liberar as mesmas ações em qualquer lead.
  const isOwner = lead.vendorId === user?.id
  const podeGerenciarTudo = isAdmin || !!minhasFeatures?.includes('leads_gerenciar_todos')
  const urgency = lead.nextContactAt ? getLeadContactUrgency(lead.nextContactAt, lead.status) : null
  const terminal = isLeadTerminalStatus(lead.status)
  const tempoAtendimento = lead.assignedAt
    ? terminal && lead.statusChangedAt
      ? `Tempo de atendimento: ${formatarTempoUtil(lead.assignedAt, lead.statusChangedAt)} em horário de trabalho`
      : `Em atendimento há ${formatarTempoUtil(lead.assignedAt)} em horário de trabalho`
    : null

  return (
    <div className="p-6 space-y-5">
      <button onClick={() => navigate(basePath)} className="flex items-center gap-1.5 text-sm text-dark-400 hover:text-dark-100 transition-colors">
        <ArrowLeft size={15} /> Voltar
      </button>

      {lead.requiresAttachment && (
        <div className="flex items-center gap-2 bg-yellow-900/20 border border-yellow-700/50 rounded-xl p-4 text-yellow-300 text-sm">
          <AlertCircle size={16} className="shrink-0" />
          Este lead precisa de um anexo (ex: comprovante/proposta) antes de avançar de etapa.
        </div>
      )}

      <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className="font-heading text-xl text-gold-400 font-bold">{lead.name}</h1>
            <div className="flex items-center gap-2 flex-wrap mt-2">
              <Badge className="text-dark-400 bg-dark-700/50 border-dark-600">
                <Hash size={10} className="mr-0.5" />
                {lead.id}
              </Badge>
              <Badge className="text-dark-400 bg-dark-700/50 border-dark-600">Criado {timeAgo(lead.createdAt)}</Badge>
              {urgency?.atrasado && (
                <Badge className="text-red-400 bg-red-900/20 border-red-700/40">Atrasado desde {dataProximoContato(lead.nextContactAt!, false)}</Badge>
              )}
              {lead.source === 'meta_ads_lead' ? (
                <Badge className="text-purple-400 bg-purple-900/20 border-purple-700/40">📱 Meta Ads</Badge>
              ) : (
                tracking && tracking.length > 0 && <Badge className="text-cyan-400 bg-cyan-900/20 border-cyan-700/40">🌐 Veio do site</Badge>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {lead.status === 'abordagem' && (
              <MessageTemplateMenu phone={leadTelefoneCompleto(lead.ddd, lead.phone)} email={lead.email} leadId={lead.id} />
            )}
            <LeadContatoButtons telefone={leadTelefoneCompleto(lead.ddd, lead.phone)} email={lead.email} leadId={lead.id} size="md" />
            <ConversarSobreIssoButton tipoOrigem="lead" idOrigem={lead.id} titulo={`Lead — ${lead.name}`} />
            <BotaoServico leadId={lead.id} />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap mt-4">
          {(podeGerenciarTudo || isOwner) && !lead.convertidoParaCliente && !lead.convertidoParaProposta && (
            <>
              {empresaSlug === 'odin-compressores'
                ? // Odin Compressores libera já em "Em Negociação", não só em
                  // "Ganho" — pedido do João, 2026-08-31.
                  ['em_negociacao', 'ganho'].includes(lead.status) && (
                    <Button size="sm" onClick={() => setTransferirPropostasOpen(true)}>
                      Transferir pra Propostas
                    </Button>
                  )
                : lead.status === 'ganho' && (
                    <Button size="sm" onClick={() => setTransferirCarteiraOpen(true)}>
                      Transferir pra Carteira
                    </Button>
                  )}
            </>
          )}
          {lead.convertidoParaCliente && (
            <Button size="sm" variant="secondary" onClick={() => navigate(`${isAdmin ? '/admin' : '/vendedor'}/clientes/${lead.convertidoParaCliente!.id}`)}>
              Ver na Carteira
            </Button>
          )}
          {lead.convertidoParaProposta && (
            <Button size="sm" variant="secondary" onClick={() => navigate(`${isAdmin ? '/admin' : '/vendedor'}/propostas/${lead.convertidoParaProposta!.id}`)}>
              Ver Proposta
            </Button>
          )}
          {(podeGerenciarTudo || isOwner) && lead.convertidoParaProposta && lead.status !== 'ganho' && (
            <Button size="sm" onClick={() => setGanhoOpen(true)} disabled={marcarGanhoMut.isPending}>
              Marcar como Ganho
            </Button>
          )}
          {(podeGerenciarTudo || isOwner) && lead.convertidoParaProposta && lead.status === 'ganho' && (
            <Button size="sm" onClick={() => { setValorGanho(lead.finalOrderValue ? String(lead.finalOrderValue).replace('.', ',') : ''); setGanhoOpen(true) }}>
              {lead.finalOrderValue ? `Valor do pedido: ${formatarMoeda(lead.finalOrderValue)}` : 'Informar valor do pedido'}
            </Button>
          )}
          {ganhoOpen && lead.convertidoParaProposta && (
            <Modal open onClose={() => setGanhoOpen(false)} title={lead.status === 'ganho' ? 'Valor do pedido' : 'Marcar lead como Ganho'} size="sm">
              <div className="space-y-3">
                <Input label="Valor do pedido (R$) *" inputMode="decimal" placeholder="Ex.: 15.900,00" value={valorGanho} onChange={(e) => setValorGanho(e.target.value)} autoFocus />
                <p className="text-xs text-dark-400">O valor fica no lead e vai pro pedido desta proposta (se o pedido ainda estiver sem valor).</p>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setGanhoOpen(false)}>Cancelar</Button>
                  <Button
                    size="sm"
                    loading={marcarGanhoMut.isPending || valorGanhoMut.isPending}
                    onClick={() => {
                      const valor = parseValorBr(valorGanho)
                      if (!(valor > 0)) return toast.error('Informe o valor do pedido')
                      if (lead.status === 'ganho') valorGanhoMut.mutate({ id: lead.id, valor })
                      else marcarGanhoMut.mutate({ id: lead.id, valor })
                    }}
                  >
                    {lead.status === 'ganho' ? 'Salvar valor' : 'Marcar como Ganho'}
                  </Button>
                </div>
              </div>
            </Modal>
          )}
          {(podeGerenciarTudo || isOwner) && lead.convertidoParaProposta && lead.status !== 'perdido' && (
            <Button size="sm" variant="secondary" onClick={() => setPerdidoOpen(true)}>
              Marcar como Perdido
            </Button>
          )}
          {perdidoOpen && (
            <Modal open onClose={() => setPerdidoOpen(false)} title="Marcar lead como Perdido" size="sm">
              <div className="space-y-3">
                <p className="text-sm text-dark-300">O lead já foi transferido pra Propostas. Aqui só muda a etapa do lead — a proposta continua como está.</p>
                <Textarea label="Motivo da perda *" value={motivoPerda} onChange={(e) => setMotivoPerda(e.target.value)} rows={3} />
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setPerdidoOpen(false)}>Cancelar</Button>
                  <Button size="sm" variant="danger" loading={marcarPerdidoMut.isPending} onClick={() => marcarPerdidoMut.mutate({ id: lead.id, lossReason: motivoPerda })}>
                    Marcar como Perdido
                  </Button>
                </div>
              </div>
            </Modal>
          )}
          {isAdmin && lead.status === 'desqualificado' && (
            <Button size="sm" variant="secondary" onClick={() => setReopenModalOpen(true)}>
              <ShieldAlert size={14} /> Reabrir
            </Button>
          )}
          {/* Editar o cadastro do lead: admin e o vendedor dono do lead, em
              todas as empresas (antes o dono só na Odin Compressores) —
              João, 2026-11-17: nome/telefone certos pra ligação achar o lead. */}
          {(podeGerenciarTudo || isOwner) && (
            <Button size="sm" variant="secondary" onClick={() => setEditarInfoOpen(true)}>
              <Pencil size={14} /> Editar informações
            </Button>
          )}
          {isAdmin && (
            <Button size="sm" variant="secondary" onClick={() => setSaleValuesOpen(true)}>
              Corrigir valores
            </Button>
          )}
          {podeExcluir && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                if (confirm(`Excluir o lead "${lead.name}"?`)) deleteMut.mutate({ id: lead.id })
              }}
            >
              <Trash2 size={14} /> Excluir
            </Button>
          )}
        </div>

        {/* Posição na etapa — clicar em outra etapa já abre o modal com ela pré-selecionada.
            Admin vê e pode mudar em qualquer lead da empresa (não só nos próprios), mesma
            regra do botão de transferir logo acima — precisa enxergar a etapa de qualquer
            lead pra saber quando dá pra transferir. */}
        {/* Lead que virou Proposta (Odin Compressores) não trava mais — pode voltar de
            Negociação pra Abordagem/Qualificado etc. e a proposta acompanha (pedido do
            João, 2026-11-11). Só o transferido pra Carteira continua travado. */}
        {(podeGerenciarTudo || isOwner) && lead.convertidoParaCliente && (
          <div className="mt-4 pt-4 border-t border-dark-700">
            <Badge className="text-dark-400 bg-dark-700/50 border-dark-600">
              Etapa travada em "{LEAD_STATUS_LABELS[lead.status as keyof typeof LEAD_STATUS_LABELS]}" — lead já transferido
            </Badge>
          </div>
        )}
        {(podeGerenciarTudo || isOwner) && !lead.convertidoParaCliente && (
          <div className="flex items-center gap-1.5 flex-wrap mt-4 pt-4 border-t border-dark-700">
            {/* 'novo_consumidor_final' fica de fora do seletor manual — só entra na
                criação do lead (fila sem dono) e sai só pegando na fila, nunca
                escolhendo aqui (ver leads.changeStatus, que recusa esse valor). */}
            {LEAD_STATUS_VALUES.filter(
              (s) => s !== 'novo_consumidor_final' && isLeadStatusAllowedForEmpresa(s, empresaSlug) && !(lead.convertidoParaProposta && s === 'ganho'),
            ).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setPendingStatus(s)
                  setStatusModalOpen(true)
                }}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                  s === lead.status
                    ? 'bg-gold-600/20 border-gold-600/40 text-gold-300 font-semibold'
                    : 'bg-dark-900/40 border-dark-700 text-dark-400 hover:border-gold-600/40 hover:text-gold-300'
                }`}
              >
                {LEAD_STATUS_LABELS[s]}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-5 pt-4 border-t border-dark-700 text-sm">
          <InfoRow icon={Phone} label="Telefone">
            {leadTelefoneFormatado(lead.ddd, lead.phone)}
          </InfoRow>
          {lead.email && <InfoRow icon={Mail} label="E-mail">{lead.email}</InfoRow>}
          {lead.company && <InfoRow icon={Building2} label="Empresa">{lead.company}</InfoRow>}
          {lead.city && <InfoRow icon={MapPin} label="Cidade">{lead.city}</InfoRow>}
          <InfoRow icon={MapPin} label="Vendedor">{lead.vendor?.name ?? 'Sem vendedor'}</InfoRow>
          {lead.repasseVendedor && (
            <InfoRow icon={MapPin} label="Repasse comercial">
              <span className="text-pink-400">{lead.repasseVendedor.name}</span>
              {lead.repasseEm && <span className="text-dark-500 text-xs"> · {timeAgo(lead.repasseEm)}</span>}
            </InfoRow>
          )}
          <InfoRow icon={MapPin} label="Região">{lead.region?.name ?? '—'}</InfoRow>
          <InfoRow icon={Building2} label="Segmento">{lead.segment ? LEAD_SEGMENT_LABELS[lead.segment] : '—'}</InfoRow>
          <InfoRow icon={Building2} label="Origem">{labelOrigemLead(lead.source)}</InfoRow>
          {lead.campaign && <InfoRow icon={Building2} label="Campanha">{lead.campaign.name}</InfoRow>}
          {tempoAtendimento && (
            <InfoRow icon={Clock} label="Atendimento">
              {tempoAtendimento}
            </InfoRow>
          )}
          <InfoRow icon={Calendar} label="Próximo contato">
            {lead.nextContactAt ? dataProximoContato(lead.nextContactAt) : '—'}
          </InfoRow>
          {lead.orderValue != null && (
            <InfoRow icon={Building2} label="Valor do pedido">
              {formatarMoeda(lead.orderValue)}
            </InfoRow>
          )}
          {lead.finalOrderValue != null && (
            <InfoRow icon={Building2} label="Valor final">
              <span className="text-green-400">{formatarMoeda(lead.finalOrderValue)}</span>
            </InfoRow>
          )}
          {lead.paymentMethod && <InfoRow icon={Building2} label="Pagamento">{LEAD_PAYMENT_METHOD_LABELS[lead.paymentMethod]}</InfoRow>}
          {lead.lossReason && (
            <div className="col-span-2">
              <p className="text-[10px] text-dark-500 uppercase tracking-wide">Motivo da perda</p>
              <p className="text-red-300 mt-0.5">{lead.lossReason}</p>
            </div>
          )}
          {lead.disqualifyReason && (
            <div className="col-span-2">
              <p className="text-[10px] text-dark-500 uppercase tracking-wide">Motivo da desqualificação</p>
              <p className="text-dark-300 mt-0.5">{lead.disqualifyReason}</p>
            </div>
          )}
          {lead.status === 'consumidor_final' && lead.finalConsumerReason && (
            <div className="col-span-2 flex items-start gap-1.5 px-2 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
              <MessageSquare size={12} className="shrink-0 mt-0.5" />
              <span className="text-xs font-medium">{lead.finalConsumerReason}</span>
            </div>
          )}
        </div>
        {lead.observations && (
          <div className="mt-4 pt-4 border-t border-dark-700">
            <p className="text-[10px] text-dark-500 uppercase tracking-wide mb-1">Observações</p>
            <p className="text-sm text-dark-300 whitespace-pre-wrap">{lead.observations}</p>
          </div>
        )}
      </div>

      <Observacoes leadId={lead.id} />

      <DadosMetaEReceita metaDados={lead.metaDados} dadosReceita={lead.dadosReceita} cnpj={lead.cnpj} compressorAtual={lead.compressorAtual} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 flex flex-col justify-center">
          <p className="text-[10px] text-dark-500 uppercase tracking-wide">Tentativas na etapa atual</p>
          <p className="text-2xl font-bold text-dark-100 mt-1">{lead.attemptCount ?? 0}</p>
        </div>
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4">
          <p className="text-sm font-semibold text-dark-100 mb-2">Destaque da negociação</p>
          <LeadNegotiationTagPicker leadId={lead.id} tag={lead.negotiationTag} />
        </div>
        {empresaSlug === 'odin-tubos' && (
          <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4">
            <p className="text-sm font-semibold text-dark-100 mb-2">Linha de produto</p>
            <LeadProductLineTagPicker leadId={lead.id} pprVerde={lead.tagPprVerde} outrasLinhas={lead.tagOutrasLinhas} />
          </div>
        )}
        {isAdmin && lead.status === 'desqualificado' && (
          <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4">
            <p className="text-sm font-semibold text-dark-100 mb-1">Devolver pro Kanban</p>
            <p className="text-xs text-dark-500 mb-3">Reabre o lead numa etapa ativa e reatribui por rodízio.</p>
            <Button size="sm" variant="secondary" className="w-full" onClick={() => setReopenModalOpen(true)}>
              <ShieldAlert size={14} /> Reabrir lead
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
          <p className="text-sm font-semibold text-dark-100 mb-3">Tentativas de contato</p>
          {(podeGerenciarTudo || isOwner) && <LeadContactAttemptForm leadId={lead.id} proximoContato={lead.nextContactAt ?? null} encerrado={isLeadTerminalStatus(lead.status)} />}
          <div className="space-y-2 mt-3 max-h-80 overflow-y-auto">
            {lead.contactAttempts.length === 0 ? (
              <p className="text-xs text-dark-500">Nenhuma tentativa registrada.</p>
            ) : (
              lead.contactAttempts.map((a) => (
                <div
                  key={a.id}
                  className={`text-xs rounded-lg px-3 py-2 ${a.result === null ? 'bg-amber-900/20 border border-amber-700/40' : 'bg-dark-900/60'}`}
                >
                  <p className="text-dark-200">
                    {LEAD_CHANNEL_LABELS[a.channel]} · {a.result ? LEAD_RESULT_LABELS[a.result] : 'Aguardando confirmação'}
                  </p>
                  <p className="text-dark-500 mt-0.5">
                    {a.user?.name ?? '—'} · {timeAgo(a.createdAt)}
                  </p>
                  {a.result === null && (podeGerenciarTudo || isOwner) && (
                    <button
                      type="button"
                      onClick={() => confirmarContatoMut.mutate({ id: a.id })}
                      disabled={confirmarContatoMut.isPending}
                      className="mt-1.5 text-[11px] font-semibold text-amber-400 hover:text-amber-300 disabled:opacity-60"
                    >
                      ✓ Confirmar que {a.channel === 'whatsapp' ? 'enviou a mensagem' : 'fez a ligação'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
          <p className="text-sm font-semibold text-dark-100 mb-3">Notas e lembretes</p>
          {(podeGerenciarTudo || isOwner) && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!noteContent.trim()) return
                addNoteMut.mutate({ leadId: lead.id, type: noteType, content: noteContent, nextContactAt: noteType === 'lembrete' ? noteNextContact || undefined : undefined })
              }}
              className="space-y-2 mb-3"
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNoteType('nota')}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${noteType === 'nota' ? 'bg-blue-600/20 border-blue-600/40 text-blue-300' : 'bg-dark-900/40 border-dark-700 text-dark-400'}`}
                >
                  Nota
                </button>
                <button
                  type="button"
                  onClick={() => setNoteType('lembrete')}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${noteType === 'lembrete' ? 'bg-purple-600/20 border-purple-600/40 text-purple-300' : 'bg-dark-900/40 border-dark-700 text-dark-400'}`}
                >
                  Lembrete
                </button>
                {noteType === 'lembrete' && (
                  <Input type="datetime-local" value={noteNextContact} onChange={(e) => setNoteNextContact(e.target.value)} className="flex-1" />
                )}
              </div>
              <Textarea placeholder="Escreva aqui..." value={noteContent} onChange={(e) => setNoteContent(e.target.value)} rows={2} />
              <Button type="submit" size="sm" loading={addNoteMut.isPending}>
                Adicionar
              </Button>
            </form>
          )}
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {lead.notes.length === 0 ? (
              <p className="text-xs text-dark-500">Nenhuma nota ainda.</p>
            ) : (
              lead.notes.map((n) => {
                const { icon: NoteIcon, classes } = NOTE_TYPE_ICONS[n.type] ?? NOTE_TYPE_ICONS.nota
                const isEditing = editingNoteId === n.id
                return (
                  <div key={n.id} className="text-xs bg-dark-900/60 rounded-lg px-3 py-2">
                    <div className="flex items-start gap-2">
                      <NoteIcon size={13} className={`shrink-0 mt-0.5 ${classes}`} />
                      <div className="flex-1 min-w-0">
                        {isEditing ? (
                          <div className="space-y-2">
                            <Textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} rows={2} />
                            {n.type === 'lembrete' && (
                              <Input type="datetime-local" value={editNextContact} onChange={(e) => setEditNextContact(e.target.value)} />
                            )}
                            <div className="flex gap-2">
                              <Button size="sm" variant="secondary" onClick={() => setEditingNoteId(null)}>
                                Cancelar
                              </Button>
                              <Button
                                size="sm"
                                loading={updateNoteMut.isPending}
                                onClick={() => updateNoteMut.mutate({ id: n.id, content: editContent, nextContactAt: n.type === 'lembrete' ? editNextContact || undefined : undefined })}
                              >
                                Salvar
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="text-dark-200 whitespace-pre-wrap">{n.content}</p>
                            <div className="flex items-center justify-between mt-1">
                              <p className="text-dark-500">
                                {n.user?.name ?? '—'} · {timeAgo(n.createdAt)}
                              </p>
                              {(podeGerenciarTudo || isOwner) && (
                                <button
                                  onClick={() => {
                                    setEditingNoteId(n.id)
                                    setEditContent(n.content)
                                    setEditNextContact(n.nextContactAt ?? '')
                                  }}
                                  className="text-dark-500 hover:text-gold-400"
                                >
                                  <Pencil size={11} />
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold text-dark-100">Anexos</p>
            {(podeGerenciarTudo || isOwner) && (
              <label className="text-xs text-gold-400 hover:underline cursor-pointer">
                <Paperclip size={12} className="inline mr-1" />
                {uploading ? 'Enviando...' : 'Anexar arquivo'}
                <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelected} disabled={uploading} />
              </label>
            )}
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {lead.attachments.length === 0 ? (
              <p className="text-xs text-dark-500">Nenhum anexo.</p>
            ) : (
              lead.attachments.map((a) => (
                <a
                  key={a.id}
                  href={`/uploads/${a.filename}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between text-xs bg-dark-900/60 hover:bg-dark-700 rounded-lg px-3 py-2 transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0 text-dark-200 hover:text-gold-400">
                    <Paperclip size={12} className="shrink-0" />
                    <span className="truncate min-w-0">{a.originalName}</span>
                  </span>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    <span className="text-dark-500">{timeAgo(a.createdAt)}</span>
                    {(podeGerenciarTudo || isOwner) && (
                      <button
                        onClick={(e) => {
                          e.preventDefault()
                          deleteAttachmentMut.mutate({ id: a.id })
                        }}
                        className="text-dark-500 hover:text-red-400"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </a>
              ))
            )}
          </div>
        </div>

        <GravacoesDoContato leadId={lead.id} className="bg-dark-800 border border-dark-600 rounded-2xl p-5" />

        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
          <p className="text-sm font-semibold text-dark-100 mb-3">Histórico</p>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {lead.history.map((h) => (
              <div key={h.id} className="flex items-start gap-2 text-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-dark-500 shrink-0 mt-1.5" />
                <div>
                  <p className="text-dark-200">{HISTORY_ACTION_LABELS[h.action] ?? h.action}</p>
                  <p className="text-dark-500">
                    {h.user?.name ?? 'Sistema'} · {timeAgo(h.createdAt)}
                    {h.details ? ` — ${h.details}` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ConversaWhatsappLead leadId={lead.id} />

      <LojaVirtualLead leadId={lead.id} />

      <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
        <p className="text-sm font-semibold text-dark-100 mb-3">🌐 Atividade no site</p>
        <div className="space-y-2 max-h-60 overflow-y-auto">
          {!tracking || tracking.length === 0 ? (
            <p className="text-xs text-dark-500">Nenhuma atividade registrada ainda.</p>
          ) : (
            tracking.map((t) => {
              const Icon = TRACKING_EVENT_ICONS[t.eventType] ?? Eye
              return (
                <div key={t.id} className="flex items-start gap-2 text-xs bg-dark-700/50 rounded-xl px-3 py-2">
                  <Icon size={13} className="text-blue-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-dark-200">
                      {TRACKING_EVENT_LABELS[t.eventType] ?? t.eventType} {t.pageTitle ? `— ${t.pageTitle}` : ''}
                    </p>
                    {t.metadata && typeof t.metadata === 'object' && 'ebook' in t.metadata && (
                      <p className="text-dark-500">Material: {String((t.metadata as Record<string, unknown>).ebook)}</p>
                    )}
                    {(t.utmSource || t.utmCampaign) && (
                      <p className="text-dark-500">
                        {t.utmSource ? `origem: ${t.utmSource}` : ''} {t.utmCampaign ? `· campanha: ${t.utmCampaign}` : ''}
                      </p>
                    )}
                    <p className="text-dark-500">{timeAgo(t.createdAt)}</p>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      <LeadChangeStatusModal
        leadId={lead.id}
        currentStatus={lead.status}
        initialStatus={pendingStatus}
        empresaSlug={empresaSlug}
        codSapAtual={lead.codSap}
        propostaId={lead.convertidoParaPropostaId}
        repasseVendedorIdAtual={lead.repasseVendedorId}
        open={statusModalOpen}
        onClose={() => {
          setStatusModalOpen(false)
          setPendingStatus(undefined)
        }}
      />
      <LeadReopenDisqualifiedModal leadId={lead.id} empresaSlug={empresaSlug} open={reopenModalOpen} onClose={() => setReopenModalOpen(false)} />
      <TransferirParaCarteiraModal
        open={transferirCarteiraOpen}
        onClose={() => setTransferirCarteiraOpen(false)}
        leadId={lead.id}
        leadNome={lead.name}
        leadCidade={lead.city}
      />
      <TransferirParaPropostasModal
        open={transferirPropostasOpen}
        onClose={() => setTransferirPropostasOpen(false)}
        leadId={lead.id}
        telefoneSugerido={leadTelefoneCompleto(lead.ddd, lead.phone)}
        codSapSugerido={lead.codSap}
        cnpjSugerido={lead.cnpj}
      />
      <SaleValuesModal lead={lead} open={saleValuesOpen} onClose={() => setSaleValuesOpen(false)} semSap={empresaSemSap(empresaSlug)} />
      <EditarInfoModal lead={lead} open={editarInfoOpen} onClose={() => setEditarInfoOpen(false)} />
    </div>
  )
}

function EditarInfoModal({ lead, open, onClose }: { lead: any; open: boolean; onClose: () => void }) {
  const utils = trpc.useUtils()
  const [name, setName] = useState(lead.name ?? '')
  const [ddd, setDdd] = useState(lead.ddd?.toString() ?? '')
  const [phone, setPhone] = useState(lead.phone ?? '')
  const [email, setEmail] = useState(lead.email ?? '')
  const [company, setCompany] = useState(lead.company ?? '')
  const [city, setCity] = useState(lead.city ?? '')
  const [segment, setSegment] = useState(lead.segment ?? '')
  const [source, setSource] = useState(lead.source ?? '')
  const [observations, setObservations] = useState(lead.observations ?? '')

  const mut = trpc.leads.update.useMutation({
    onSuccess() {
      toast.success('Informações atualizadas')
      utils.leads.get.invalidate({ id: lead.id })
      utils.leads.list.invalidate()
      onClose()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  return (
    <Modal open={open} onClose={onClose} title="Editar informações do lead" size="md">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          mut.mutate({
            id: lead.id,
            name,
            ddd: ddd ? Number(ddd) : undefined,
            phone,
            email,
            company,
            city,
            segment: (segment || undefined) as any,
            source,
            observations,
          })
        }}
        className="space-y-4"
      >
        <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} required />
        <div className={`grid gap-3 ${telefoneEstrangeiro(phone) ? 'grid-cols-1' : 'grid-cols-[80px_1fr]'}`}>
          {!telefoneEstrangeiro(phone) && <Input label="DDD" value={ddd} onChange={(e) => setDdd(e.target.value.replace(/\D/g, ''))} maxLength={2} />}
          <Input label={telefoneEstrangeiro(phone) ? 'Telefone (outro país)' : 'Telefone'} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98888-7777" />
        </div>
        <p className="-mt-2 text-[11px] text-dark-500">Pode colar o número inteiro com DDD (ex: (11) 98888-7777) — o CRM separa sozinho. É por ele que a central telefônica acha este lead. Número de outro país: comece com + e o código do país (ex: +595 981 898124).</p>
        <Input label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Empresa" value={company} onChange={(e) => setCompany(e.target.value)} />
          <Input label="Cidade" value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Segmento"
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            placeholder="—"
            options={LEAD_SEGMENT_VALUES.map((s) => ({ value: s, label: LEAD_SEGMENT_LABELS[s] }))}
          />
          <Input label="Origem" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Ex: Instagram, indicação..." />
        </div>
        <Textarea label="Observações" value={observations} onChange={(e) => setObservations(e.target.value)} rows={3} />
        <div className="flex gap-3 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" loading={mut.isPending}>
            Salvar
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function SaleValuesModal({ lead, open, onClose, semSap }: { lead: any; open: boolean; onClose: () => void; semSap?: boolean }) {
  const utils = trpc.useUtils()
  const [codSap, setCodSap] = useState(lead.codSap ?? '')
  const [orderValue, setOrderValue] = useState(lead.orderValue?.toString() ?? '')
  const [finalOrderValue, setFinalOrderValue] = useState(lead.finalOrderValue?.toString() ?? '')
  const [paymentMethod, setPaymentMethod] = useState(lead.paymentMethod ?? '')

  const mut = trpc.leads.updateSaleValues.useMutation({
    onSuccess() {
      toast.success('Valores atualizados')
      utils.leads.get.invalidate({ id: lead.id })
      onClose()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  return (
    <Modal open={open} onClose={onClose} title="Corrigir valores da venda" size="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          mut.mutate({
            id: lead.id,
            codSap: codSap || undefined,
            orderValue: orderValue ? Number(orderValue) : null,
            finalOrderValue: finalOrderValue ? Number(finalOrderValue) : null,
            paymentMethod: (paymentMethod || null) as any,
          })
        }}
        className="space-y-4"
      >
        {!semSap && <Input label="Código SAP" value={codSap} onChange={(e) => setCodSap(e.target.value)} />}
        <Input label="Valor do pedido" type="number" step="0.01" value={orderValue} onChange={(e) => setOrderValue(e.target.value)} />
        <Input label="Valor final do pedido" type="number" step="0.01" value={finalOrderValue} onChange={(e) => setFinalOrderValue(e.target.value)} />
        <Select
          label="Forma de pagamento"
          value={paymentMethod}
          onChange={(e) => setPaymentMethod(e.target.value)}
          placeholder="—"
          options={LEAD_PAYMENT_METHOD_VALUES.map((p) => ({ value: p, label: LEAD_PAYMENT_METHOD_LABELS[p] }))}
        />
        <div className="flex gap-3 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" loading={mut.isPending}>
            Salvar
          </Button>
        </div>
      </form>
    </Modal>
  )
}

// Lead do formulário da Meta: tudo que a pessoa respondeu + de qual
// campanha/anúncio veio, e a consulta do CNPJ na Receita (feita sozinha
// quando informa CNPJ). Pedido do João, 2026-10-27.
type MetaDadosLead = {
  campanha?: string
  conjunto?: string
  anuncio?: string
  formulario?: string
  plataforma?: string
  preenchidoEm?: string
  respostas?: Record<string, string>
}
type DadosReceita = {
  razaoSocial: string
  nomeFantasia?: string | null
  atividade?: string | null
  situacao: string
  dataAbertura?: string | null
  porte?: string | null
  municipio: string
  uf: string
  logradouro: string | null
  numero: string | null
  complemento: string | null
  bairro: string | null
  cep: string | null
  telefone: string | null
  email: string | null
}

function lerJson<T>(texto: string | null): T | null {
  if (!texto) return null
  try {
    return JSON.parse(texto) as T
  } catch {
    return null
  }
}

const PLATAFORMA_LABEL: Record<string, string> = { fb: 'Facebook', ig: 'Instagram', facebook: 'Facebook', instagram: 'Instagram' }

// "qual_compressor_possui_atualmente?" -> "Qual compressor possui atualmente?"
const NOMES_CAMPOS_META: Record<string, string> = { city: 'Cidade', state: 'Estado', company_name: 'Empresa', job_title: 'Cargo', zip_code: 'CEP' }

function nomePergunta(chave: string): string {
  if (NOMES_CAMPOS_META[chave.toLowerCase()]) return NOMES_CAMPOS_META[chave.toLowerCase()]
  const t = chave.replace(/_/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

function DadosMetaEReceita({
  metaDados,
  dadosReceita,
  cnpj,
  compressorAtual,
}: {
  metaDados: string | null
  dadosReceita: string | null
  cnpj: string | null
  compressorAtual: string | null
}) {
  const meta = lerJson<MetaDadosLead>(metaDados)
  const receita = lerJson<DadosReceita>(dadosReceita)
  if (!meta && !receita && !cnpj && !compressorAtual) return null
  // A do compressor já aparece em destaque em cima.
  const respostas = Object.entries(meta?.respostas ?? {}).filter(([p]) => !(compressorAtual && p.toLowerCase().includes('compressor')))
  const origem = [
    meta?.plataforma && (PLATAFORMA_LABEL[meta.plataforma.toLowerCase()] ?? meta.plataforma),
    meta?.campanha && `Campanha: ${meta.campanha}`,
    meta?.conjunto && `Conjunto: ${meta.conjunto}`,
    meta?.anuncio && `Anúncio: ${meta.anuncio}`,
    meta?.formulario && `Formulário: ${meta.formulario}`,
  ].filter(Boolean) as string[]
  const endereco = receita
    ? [
        [receita.logradouro, receita.numero].filter(Boolean).join(', '),
        receita.complemento,
        receita.bairro,
        receita.municipio && `${receita.municipio}/${receita.uf}`,
        receita.cep && `CEP ${receita.cep}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const cnpjFormatado = cnpj && cnpj.length === 14 ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : cnpj

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
      {(meta || compressorAtual) && (
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4">
          <p className="text-sm font-semibold text-dark-100 mb-3">Do formulário da Meta</p>
          {compressorAtual && (
            <div className="mb-3 rounded-lg bg-gold-900/20 border border-gold-600/40 px-3 py-2">
              <p className="text-[10px] text-gold-400 uppercase tracking-wide">Compressor que possui hoje</p>
              <p className="text-sm font-semibold text-gold-200 mt-0.5">{compressorAtual}</p>
            </div>
          )}
          {respostas.length > 0 && (
            <div className="space-y-2">
              {respostas.map(([pergunta, resposta]) => (
                <div key={pergunta}>
                  <p className="text-[10px] text-dark-500 uppercase tracking-wide">{nomePergunta(pergunta)}</p>
                  <p className="text-sm text-dark-200">{resposta}</p>
                </div>
              ))}
            </div>
          )}
          {(origem.length > 0 || meta?.preenchidoEm) && (
            <div className="mt-3 pt-3 border-t border-dark-700 text-xs text-dark-400 space-y-0.5">
              {origem.map((o) => (
                <p key={o}>{o}</p>
              ))}
              {meta?.preenchidoEm && <p>Preenchido em: {meta.preenchidoEm}</p>}
            </div>
          )}
        </div>
      )}
      {(receita || cnpj) && (
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4">
          <p className="text-sm font-semibold text-dark-100 mb-3">Dados da Receita (CNPJ)</p>
          {cnpjFormatado && <p className="text-xs text-dark-400 mb-2">CNPJ {cnpjFormatado}</p>}
          {!receita ? (
            <p className="text-sm text-dark-400">Consultando a Receita… (ou CNPJ não encontrado)</p>
          ) : (
            <div className="space-y-2 text-sm">
              <div>
                <p className="text-[10px] text-dark-500 uppercase tracking-wide">Razão social</p>
                <p className="text-dark-200">{receita.razaoSocial}</p>
                {receita.nomeFantasia && <p className="text-xs text-dark-400">Fantasia: {receita.nomeFantasia}</p>}
              </div>
              {receita.atividade && (
                <div>
                  <p className="text-[10px] text-dark-500 uppercase tracking-wide">Atividade principal</p>
                  <p className="text-dark-200">{receita.atividade}</p>
                </div>
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span className={receita.situacao.toUpperCase() === 'ATIVA' ? 'text-green-400' : 'text-red-400'}>Situação: {receita.situacao || '—'}</span>
                {receita.dataAbertura && (
                  <span className="text-dark-400">
                    Aberta em {receita.dataAbertura.slice(8, 10)}/{receita.dataAbertura.slice(5, 7)}/{receita.dataAbertura.slice(0, 4)}
                  </span>
                )}
                {receita.porte && <span className="text-dark-400">Porte: {receita.porte}</span>}
              </div>
              {endereco && (
                <div>
                  <p className="text-[10px] text-dark-500 uppercase tracking-wide">Endereço</p>
                  <p className="text-dark-200">{endereco}</p>
                </div>
              )}
              {(receita.telefone || receita.email) && (
                <p className="text-xs text-dark-400">
                  Na Receita: {[receita.telefone, receita.email?.toLowerCase()].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
