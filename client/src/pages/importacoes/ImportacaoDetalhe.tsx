import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Info,
  ArrowLeft,
  ShieldCheck,
  Pencil,
  ChevronRight,
  Lightbulb,
  AlertTriangle,
  Package,
  Wallet,
  Calculator,
  FileText,
  MessageSquare,
  History,
  ClipboardList,
  Plus,
  Trash2,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  Circle,
  Copy,
  Eye,
  Download,
  XCircle,
  RefreshCw,
} from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { useAuth } from '../../contexts/AuthContext'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import Select from '../../components/ui/Select'
import { Input, Textarea } from '../../components/ui/Input'
import { Dica } from '../../components/relatorios/ExplicacaoMetricas'
import { INCOTERMS, PROXIMO, STATUS, TIPOS_PAGAMENTO, type ImpStatus } from '@server/lib/importacoesRegras'
import { TERMOS, abrirDocumento, brl, dataBr, dataHoraBr, enviarDocumentos, numOuNull, numParaCampo, useAcessoImp, useBaseImp, usd, usdPreco } from '../../lib/importacoesShared'
import { SeloStatus } from './Importacoes'
import ImportarInvoices from './ImportarInvoices'
import ImportarFiscal from './ImportarFiscal'
import CondicaoPagamento from './CondicaoPagamento'

type Aba = 'dados' | 'itens' | 'pagamentos' | 'custos' | 'documentos' | 'mensagens' | 'historico'
const ETAPAS_LINHA: ImpStatus[] = ['em_preparacao', 'aguardando_aprovacao', 'aprovado', 'enviado_fornecedor', 'proforma_pi', 'sinal_pago', 'producao', 'inspecao', 'embarcado', 'em_transito', 'no_porto', 'desembaraco', 'recebido']

function useDetalhe(id: number) {
  return trpc.importacoes.detalhe.useQuery({ id }, { enabled: !!id })
}
type Detalhe = NonNullable<ReturnType<typeof useDetalhe>['data']>

function useInvalidar() {
  const utils = trpc.useUtils()
  return () => utils.importacoes.invalidate()
}

function Rotulo({ texto, dica }: { texto: string; dica?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {texto} <Dica texto={dica} />
    </span>
  )
}

function Bloco({ titulo, icone: I, extra, children }: { titulo: string; icone?: typeof Package; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
          {I && <I size={15} className="text-cyan-300" />}
          {titulo}
        </h2>
        {extra}
      </div>
      {children}
    </section>
  )
}

// ── Linha do tempo das etapas ──
function Etapas({ status }: { status: ImpStatus }) {
  const idx = ETAPAS_LINHA.indexOf(status === 'cotacao' ? 'em_preparacao' : status === 'pedido_po' ? 'enviado_fornecedor' : status)
  return (
    <div className="flex items-center gap-1 overflow-x-auto pb-1">
      {ETAPAS_LINHA.map((s, i) => (
        <div key={s} className="flex items-center gap-1 shrink-0" title={STATUS[s].significa}>
          <span
            className={`text-[10px] px-2 py-1 rounded-full border whitespace-nowrap ${
              status === 'cancelado' ? 'border-dark-700 text-dark-600' : i < idx ? 'border-cyan-600/40 bg-cyan-500/10 text-cyan-300' : i === idx ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100 font-semibold' : 'border-dark-700 text-dark-500'
            }`}
          >
            {STATUS[s].rotulo.replace(' — enviar ao agente', '')}
          </span>
          {i < ETAPAS_LINHA.length - 1 && <ChevronRight size={11} className="text-dark-600" />}
        </div>
      ))}
    </div>
  )
}

// ── Ações de etapa ──
function Acoes({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const navigate = useNavigate()
  const base = useBaseImp()
  const invalidar = useInvalidar()
  const p = d.processo
  const status = p.status as ImpStatus
  const [modal, setModal] = useState<null | 'ajuste' | 'cancelar' | 'status' | 'aprovar' | 'producao'>(null)
  const [texto, setTexto] = useState('')
  const [para, setPara] = useState<string>(status)
  const ok = (msg: string) => () => (toast.success(msg), invalidar(), setModal(null), setTexto(''))
  const err = (e: { message: string }) => toast.error(e.message)
  const mudar = trpc.importacoes.mudarStatus.useMutation({ onSuccess: ok('Status atualizado'), onError: err })
  const aprovar = trpc.importacoes.aprovar.useMutation({ onSuccess: ok('Aprovado — Compras foi avisada'), onError: err })
  const ajuste = trpc.importacoes.pedirAjuste.useMutation({ onSuccess: ok('Ajuste pedido — Compras foi avisada'), onError: err })
  const producao = trpc.importacoes.atualizeiProducao.useMutation({ onSuccess: ok('Atualização da produção registrada'), onError: err })
  const excluir = trpc.importacoes.excluir.useMutation({ onSuccess: () => (toast.success('Processo excluído'), invalidar(), navigate(`${base}/importacoes?aba=lista`)), onError: err })
  const proximo = PROXIMO[status]
  const rotuloAvancar: Partial<Record<ImpStatus, string>> = {
    em_preparacao: 'Enviar para aprovação do dono',
    cotacao: 'Enviar para aprovação do dono',
    aprovado: 'Enviei ao agente na China',
    enviado_fornecedor: 'PI recebida e conferida',
    pedido_po: 'PI recebida e conferida',
    proforma_pi: 'Sinal pago',
    sinal_pago: 'Produção iniciada',
    producao: 'Mercadoria pronta — inspeção',
    inspecao: 'Embarcou',
    embarcado: 'Navio a caminho',
    em_transito: 'Chegou ao porto',
    no_porto: 'Em desembaraço',
    desembaraco: 'Recebido no estoque',
  }
  return (
    <div className="flex flex-wrap gap-2">
      {acesso?.aprovar && status === 'aguardando_aprovacao' && (
        <>
          <Button onClick={() => setModal('aprovar')}>
            <ShieldCheck size={15} className="mr-1 inline" /> Aprovar
          </Button>
          <Button variant="secondary" onClick={() => setModal('ajuste')}>
            <Pencil size={14} className="mr-1 inline" /> Pedir ajuste
          </Button>
        </>
      )}
      {acesso?.operar && proximo && (
        <Button variant={status === 'aguardando_aprovacao' ? 'secondary' : 'primary'} loading={mudar.isPending} onClick={() => mudar.mutate({ id: p.id, para: proximo })}>
          {rotuloAvancar[status] ?? `Avançar: ${STATUS[proximo].rotulo}`} <ChevronRight size={14} className="ml-1 inline" />
        </Button>
      )}
      {acesso?.operar && status === 'producao' && (
        <Button variant="secondary" onClick={() => setModal('producao')}>
          <RefreshCw size={14} className="mr-1 inline" /> Atualizei a produção
        </Button>
      )}
      {acesso?.operar && (
        <Button variant="ghost" onClick={() => (setPara(status), setModal('status'))}>
          Mudar status…
        </Button>
      )}
      {acesso?.operar && status !== 'cancelado' && status !== 'recebido' && (
        <Button variant="ghost" onClick={() => setModal('cancelar')}>
          <XCircle size={14} className="mr-1 inline" /> Cancelar
        </Button>
      )}
      {acesso?.operar && (status === 'em_preparacao' || status === 'cancelado') && (
        <Button variant="ghost" onClick={() => window.confirm(`Excluir o processo ${p.codigo}? Ele some das listas.`) && excluir.mutate({ id: p.id })}>
          <Trash2 size={14} className="mr-1 inline" /> Excluir
        </Button>
      )}

      <Modal open={modal === 'aprovar'} onClose={() => setModal(null)} title={`Aprovar ${p.codigo}`}>
        <div className="space-y-3">
          <pre className="text-xs whitespace-pre-wrap bg-dark-900/60 border border-dark-700 rounded-xl p-3 text-dark-200">{d.mensagens.aprovacao}</pre>
          <Textarea label="Observação (opcional)" value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModal(null)}>
              Voltar
            </Button>
            <Button loading={aprovar.isPending} onClick={() => aprovar.mutate({ id: p.id, observacao: texto || null })}>
              Aprovar pedido
            </Button>
          </div>
        </div>
      </Modal>
      <Modal open={modal === 'ajuste'} onClose={() => setModal(null)} title={`Pedir ajuste em ${p.codigo}`}>
        <div className="space-y-3">
          <Textarea label="O que mudar (preço, quantidade, fornecedor…)" value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} />
          <p className="text-xs text-dark-500">O processo volta para "Em preparação" e Compras é avisada.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModal(null)}>
              Voltar
            </Button>
            <Button disabled={texto.trim().length < 2} loading={ajuste.isPending} onClick={() => ajuste.mutate({ id: p.id, texto })}>
              Pedir ajuste
            </Button>
          </div>
        </div>
      </Modal>
      <Modal open={modal === 'cancelar'} onClose={() => setModal(null)} title={`Cancelar ${p.codigo}`}>
        <div className="space-y-3">
          <Textarea label="Motivo do cancelamento" value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModal(null)}>
              Voltar
            </Button>
            <Button variant="danger" disabled={!texto.trim()} loading={mudar.isPending} onClick={() => mudar.mutate({ id: p.id, para: 'cancelado', texto })}>
              Cancelar processo
            </Button>
          </div>
        </div>
      </Modal>
      <Modal open={modal === 'producao'} onClose={() => setModal(null)} title="Atualização da produção">
        <div className="space-y-3">
          <p className="text-xs text-dark-400">A cada 15 dias, peça ao agente a situação da produção e a data de embarque. Se o embarque mudou, atualize o ETD previsto em Dados.</p>
          <Textarea label="O que o agente disse (opcional)" value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} />
          <div className="flex justify-end">
            <Button loading={producao.isPending} onClick={() => producao.mutate({ id: p.id, texto: texto || null })}>
              Registrar
            </Button>
          </div>
        </div>
      </Modal>
      <Modal open={modal === 'status'} onClose={() => setModal(null)} title="Mudar status">
        <div className="space-y-3">
          <Select
            label="Novo status"
            value={para}
            onChange={(e) => setPara(e.target.value)}
            options={Object.entries(STATUS)
              .filter(([k]) => k !== 'aprovado' || acesso?.aprovar)
              .map(([k, s]) => ({ value: k, label: s.rotulo }))}
          />
          {STATUS[para as ImpStatus] && <p className="text-xs text-dark-400">{STATUS[para as ImpStatus].significa}</p>}
          <Textarea label={para === 'cancelado' ? 'Motivo (obrigatório)' : 'Comentário (opcional)'} value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} />
          <div className="flex justify-end">
            <Button loading={mudar.isPending} onClick={() => mudar.mutate({ id: p.id, para: para as ImpStatus, texto: texto || null })}>
              Salvar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

// ── Dados do processo ──
type CampoDef = { k: string; rotulo: string; tipo?: 'data' | 'num' | 'int' | 'texto' | 'area'; dica?: string; opcoes?: { value: string; label: string }[] }
const GRUPOS_DADOS: { titulo: string; campos: CampoDef[] }[] = [
  {
    titulo: 'Pedido e fornecedor',
    campos: [
      { k: 'fornecedor', rotulo: 'Fornecedor (exportador)' },
      { k: 'importador', rotulo: 'Trading / importador', dica: TERMOS.trading },
      { k: 'poPi', rotulo: 'PO / PI', dica: TERMOS.pi },
      { k: 'numeroInvoice', rotulo: 'Nº da invoice', dica: TERMOS.invoice },
      { k: 'incoterm', rotulo: 'Incoterm', dica: TERMOS.incoterm, opcoes: INCOTERMS.map((i) => ({ value: i.id, label: `${i.id} — ${i.entrega}` })) },
      {
        k: 'modal',
        rotulo: 'Transporte',
        opcoes: [
          { value: 'maritimo', label: 'Marítimo' },
          { value: 'aereo', label: 'Aéreo' },
          { value: 'rodoviario', label: 'Rodoviário' },
        ],
      },
      { k: 'valorFobUsd', rotulo: 'Valor FOB (US$)', tipo: 'num', dica: TERMOS.fob },
      { k: 'condicaoPagamento', rotulo: 'Condição de pagamento', dica: 'Ex.: 30% sinal / 70% antes do embarque (ou contra cópia do BL).' },
      { k: 'prazoProducaoDias', rotulo: 'Prazo de produção (dias)', tipo: 'int' },
      { k: 'dataPedido', rotulo: 'Data do pedido', tipo: 'data', dica: 'Quando o pedido foi enviado ao agente.' },
    ],
  },
  {
    titulo: 'Embarque e trânsito',
    campos: [
      { k: 'etdPrevisto', rotulo: 'ETD previsto', tipo: 'data', dica: TERMOS.etd },
      { k: 'etdReal', rotulo: 'ETD real', tipo: 'data', dica: TERMOS.etd },
      { k: 'etaPrevisto', rotulo: 'ETA previsto', tipo: 'data', dica: TERMOS.eta },
      { k: 'etaReal', rotulo: 'ETA real (chegou)', tipo: 'data', dica: TERMOS.eta },
      { k: 'container', rotulo: 'Container', dica: TERMOS.container },
      { k: 'bl', rotulo: 'BL / AWB', dica: TERMOS.bl },
      { k: 'navio', rotulo: 'Navio / voo' },
      { k: 'freeTimeDias', rotulo: 'Free time (dias)', tipo: 'int', dica: TERMOS.freeTime },
      { k: 'portoOrigem', rotulo: 'Porto de origem' },
      { k: 'portoDestino', rotulo: 'Porto de destino' },
    ],
  },
  {
    titulo: 'Desembaraço e recebimento',
    campos: [
      { k: 'despachante', rotulo: 'Despachante / agente', dica: TERMOS.despachante },
      { k: 'numeroDi', rotulo: 'Nº da DI / DUIMP', dica: TERMOS.di },
      { k: 'dataDi', rotulo: 'Data da DI', tipo: 'data' },
      {
        k: 'canal',
        rotulo: 'Canal da Receita',
        dica: TERMOS.canal,
        opcoes: [
          { value: 'verde', label: 'Verde' },
          { value: 'amarelo', label: 'Amarelo' },
          { value: 'vermelho', label: 'Vermelho' },
          { value: 'cinza', label: 'Cinza' },
        ],
      },
      { k: 'dataRecebimento', rotulo: 'Recebido no estoque em', tipo: 'data' },
    ],
  },
]

function Dados({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const { data: apoio } = trpc.importacoes.apoio.useQuery()
  const invalidar = useInvalidar()
  const p = d.processo as unknown as Record<string, unknown>
  const [form, setForm] = useState<Record<string, string>>({})
  useEffect(() => setForm({}), [d.processo.updatedAt])
  const valor = (k: string) => (k in form ? form[k] : p[k] == null ? '' : typeof p[k] === 'number' ? numParaCampo(p[k] as number) : String(p[k]))
  const editar = trpc.importacoes.editar.useMutation({ onSuccess: () => (toast.success('Salvo'), invalidar()), onError: (e) => toast.error(e.message) })
  const mudados = Object.keys(form)
  const salvar = () => {
    const campos: Record<string, unknown> = {}
    const todos = [...GRUPOS_DADOS.flatMap((g) => g.campos), { k: 'observacoes', tipo: 'area' }, { k: 'empresaId', tipo: 'int' }, { k: 'responsavelId', tipo: 'int' }] as CampoDef[]
    for (const k of mudados) {
      const def = todos.find((c) => c.k === k)
      const v = form[k]
      if (def?.tipo === 'num') campos[k] = numOuNull(v)
      else if (def?.tipo === 'int') campos[k] = v === '' || v === 'varias' ? null : Math.round(Number(v))
      else campos[k] = v.trim() === '' ? null : v.trim()
      if (k === 'modal' && campos[k] == null) delete campos[k]
    }
    editar.mutate({ id: d.processo.id, campos })
  }
  const pode = !!acesso?.operar
  return (
    <div className="space-y-4">
      <Bloco titulo="Empresa e responsável">
        <div className="grid sm:grid-cols-2 gap-3">
          <Select
            label="Empresa"
            disabled={!pode}
            value={valor('empresaId') || 'varias'}
            onChange={(e) => setForm({ ...form, empresaId: e.target.value })}
            options={[...(apoio?.empresas ?? []).map((e) => ({ value: String(e.id), label: e.nome })), { value: 'varias', label: 'Várias empresas' }]}
          />
          <Select
            label="Responsável em Compras"
            disabled={!pode}
            value={valor('responsavelId')}
            onChange={(e) => setForm({ ...form, responsavelId: e.target.value })}
            placeholder="—"
            options={(apoio?.pessoas ?? []).map((x) => ({ value: String(x.id), label: x.nome }))}
          />
        </div>
      </Bloco>
      {GRUPOS_DADOS.map((g) => (
        <Bloco key={g.titulo} titulo={g.titulo}>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {g.campos.map((c) =>
              c.opcoes ? (
                <div key={c.k}>
                  <label className="text-sm text-dark-200 font-medium">
                    <Rotulo texto={c.rotulo} dica={c.dica} />
                  </label>
                  <Select disabled={!pode} value={valor(c.k)} onChange={(e) => setForm({ ...form, [c.k]: e.target.value })} placeholder="—" options={c.opcoes} />
                </div>
              ) : (
                <div key={c.k} className="flex flex-col gap-1">
                  <label className="text-sm text-dark-200 font-medium">
                    <Rotulo texto={c.rotulo} dica={c.dica} />
                  </label>
                  <input
                    disabled={!pode}
                    type={c.tipo === 'data' ? 'date' : 'text'}
                    inputMode={c.tipo === 'num' || c.tipo === 'int' ? 'decimal' : undefined}
                    value={valor(c.k)}
                    onChange={(e) => setForm({ ...form, [c.k]: e.target.value })}
                    className={`w-full bg-dark-800 border rounded-lg px-3 py-2 text-sm text-dark-100 disabled:opacity-60 ${c.k in form ? 'border-gold-600' : 'border-dark-600'}`}
                  />
                </div>
              )
            )}
          </div>
          {g.titulo === 'Embarque e trânsito' && (
            <div className="flex flex-wrap gap-4 text-xs text-dark-400">
              <span>
                Fim do free time: <b className="text-dark-200">{dataBr(d.resumo.fimFreeTime)}</b> <Dica texto={TERMOS.freeTime} />
              </span>
              <span>
                Atraso: <b className="text-dark-200">{d.resumo.atrasoDias != null ? `${d.resumo.atrasoDias} dia(s)` : '—'}</b> <Dica texto={TERMOS.atraso} />
              </span>
              <span>
                Lead time: <b className="text-dark-200">{d.resumo.leadTimeDias != null ? `${d.resumo.leadTimeDias} dias` : '—'}</b> <Dica texto={TERMOS.leadTime} />
              </span>
            </div>
          )}
          {g.titulo === 'Pedido e fornecedor' && valor('incoterm') && (
            <p className="text-xs text-dark-400 bg-dark-900/50 border border-dark-700 rounded-lg p-2">
              <b className="text-dark-200">{valor('incoterm')}:</b> {INCOTERMS.find((i) => i.id === valor('incoterm'))?.naPlanilha}
            </p>
          )}
        </Bloco>
      ))}
      <Bloco titulo="Observações">
        <Textarea disabled={!pode} rows={4} value={valor('observacoes')} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
      </Bloco>
      {pode && mudados.length > 0 && (
        <div className="sticky bottom-3 flex justify-end gap-2 bg-dark-900/90 border border-gold-600/40 rounded-xl p-3">
          <span className="text-sm text-dark-300 mr-auto self-center">{mudados.length} campo(s) alterado(s)</span>
          <Button variant="ghost" onClick={() => setForm({})}>
            Desfazer
          </Button>
          <Button loading={editar.isPending} onClick={salvar}>
            Salvar alterações
          </Button>
        </div>
      )}
    </div>
  )
}

// ── Itens ──
type ItemForm = { id?: number; codigo: string; codigoSap: string; descricao: string; ncm: string; quantidade: string; precoUnitUsd: string; custoEstimadoUnit: string }
const itemVazio: ItemForm = { codigo: '', codigoSap: '', descricao: '', ncm: '', quantidade: '', precoUnitUsd: '', custoEstimadoUnit: '' }

function Itens({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const invalidar = useInvalidar()
  const [form, setForm] = useState<ItemForm | null>(null)
  const [importando, setImportando] = useState(false)
  const salvar = trpc.importacoes.salvarItem.useMutation({ onSuccess: () => (toast.success('Item salvo'), invalidar(), setForm(null)), onError: (e) => toast.error(e.message) })
  const excluir = trpc.importacoes.excluirItem.useMutation({ onSuccess: () => invalidar(), onError: (e) => toast.error(e.message) })
  const pode = !!acesso?.operar
  const produtos = d.itens.filter((i) => !i.eFrete)
  const total = produtos.reduce((s, i) => s + i.quantidade * i.precoUnitUsd, 0)
  const frete = d.itens.filter((i) => i.eFrete).reduce((s, i) => s + i.quantidade * i.precoUnitUsd, 0)
  const invoices = [...new Set(d.itens.map((i) => i.invoice).filter(Boolean))]
  return (
    <Bloco
      titulo={`Itens (${produtos.length})${invoices.length ? ` · invoice ${invoices.join(', ')}` : ''}`}
      icone={Package}
      extra={
        pode && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setImportando(true)}>
              <FileSpreadsheet size={14} className="mr-1 inline" /> Importar Excel da invoice
            </Button>
            <Button size="sm" onClick={() => setForm({ ...itemVazio })}>
              <Plus size={14} className="mr-1 inline" /> Item
            </Button>
          </div>
        )
      }
    >
      {!d.itens.length ? (
        <p className="text-sm text-dark-500 text-center py-6">Nenhum item ainda. Importe o Excel da invoice/PI ou inclua um por um.</p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-dark-500 text-left">
                <th className="px-1 py-2">Código</th>
                <th className="px-1 py-2">
                  <Rotulo texto="SAP" dica={TERMOS.codigoSap} />
                </th>
                <th className="px-1 py-2">Descrição</th>
                <th className="px-1 py-2">
                  <Rotulo texto="NCM" dica={TERMOS.ncm} />
                </th>
                <th className="px-1 py-2 text-right">Qtd</th>
                <th className="px-1 py-2 text-right">Preço US$</th>
                <th className="px-1 py-2 text-right">Total US$</th>
                <th className="px-1 py-2 text-right">
                  <Rotulo texto="Custo entrada" dica={TERMOS.custoEntrada} />
                </th>
                <th className="px-1 py-2 text-right">
                  <Rotulo texto="vs estimado" dica={TERMOS.custoEstimado} />
                </th>
                {pode && <th />}
              </tr>
            </thead>
            <tbody>
              {d.itens.map((i) => (
                <tr key={i.id} className={`border-t border-dark-700/70 ${i.eFrete ? 'text-cyan-300/90' : ''}`}>
                  <td className="px-1 py-1.5 text-dark-300 whitespace-nowrap">{i.eFrete ? '🚢' : (i.codigo ?? '—')}</td>
                  <td className="px-1 py-1.5 text-dark-300 whitespace-nowrap">{i.codigoSap ?? '—'}</td>
                  <td className="px-1 py-1.5 text-dark-100 max-w-xs">
                    {i.descricao}
                    {i.eFrete && <span className="block text-[11px] text-cyan-300/80">frete/seguro da invoice — entra no custo, não é peça</span>}
                  </td>
                  <td className="px-1 py-1.5 text-dark-400 font-mono text-xs">{i.ncm ?? '—'}</td>
                  <td className="px-1 py-1.5 text-right font-mono">{i.quantidade.toLocaleString('pt-BR')}</td>
                  <td className="px-1 py-1.5 text-right font-mono">{i.eFrete ? '' : usdPreco(i.precoUnitUsd)}</td>
                  <td className="px-1 py-1.5 text-right font-mono">{usd(i.quantidade * i.precoUnitUsd)}</td>
                  <td className="px-1 py-1.5 text-right font-mono text-dark-100">{i.calc?.custoUnit != null ? brl(i.calc.custoUnit) : '—'}</td>
                  <td className={`px-1 py-1.5 text-right font-mono ${i.calc?.diferencaEstimado == null ? 'text-dark-500' : i.calc.diferencaEstimado > 0 ? 'text-red-300' : 'text-green-300'}`}>
                    {i.calc?.diferencaEstimado != null ? `${i.calc.diferencaEstimado > 0 ? '+' : ''}${(i.calc.diferencaEstimado * 100).toFixed(1)}%` : '—'}
                  </td>
                  {pode && (
                    <td className="px-1 py-1.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        className="text-dark-400 hover:text-dark-100 mr-2"
                        onClick={() =>
                          setForm({
                            id: i.id,
                            codigo: i.codigo ?? '',
                            codigoSap: i.codigoSap ?? '',
                            descricao: i.descricao,
                            ncm: i.ncm ?? '',
                            quantidade: numParaCampo(i.quantidade),
                            precoUnitUsd: numParaCampo(i.precoUnitUsd),
                            custoEstimadoUnit: numParaCampo(i.custoEstimadoUnit),
                          })
                        }
                      >
                        <Pencil size={13} />
                      </button>
                      <button type="button" className="text-dark-400 hover:text-red-300" onClick={() => window.confirm(`Excluir "${i.descricao}"?`) && excluir.mutate({ processoId: d.processo.id, id: i.id })}>
                        <Trash2 size={13} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              <tr className="border-t border-dark-600 font-semibold">
                <td colSpan={6} className="px-1 py-2 text-right text-dark-300">
                  Total da mercadoria{frete ? <span className="block text-xs font-normal text-cyan-300/80">+ frete/seguro da invoice {usd(frete)}</span> : null}
                </td>
                <td className="px-1 py-2 text-right font-mono text-dark-100">{usd(total)}</td>
                <td colSpan={pode ? 3 : 2} className="px-1 py-2 text-xs font-normal text-dark-500">
                  {!d.calc.pronto && 'O custo de entrada aparece quando os Custos (câmbio da DI) forem lançados.'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar item' : 'Novo item'}>
        {form && (
          <div className="grid grid-cols-2 gap-3">
            <Input label="Código" value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} />
            <Input label="Código SAP" value={form.codigoSap} onChange={(e) => setForm({ ...form, codigoSap: e.target.value })} />
            <div className="col-span-2">
              <Input label="Descrição" value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
            </div>
            <Input label="NCM" value={form.ncm} onChange={(e) => setForm({ ...form, ncm: e.target.value })} placeholder="8414.80.19" />
            <Input label="Quantidade" inputMode="decimal" value={form.quantidade} onChange={(e) => setForm({ ...form, quantidade: e.target.value })} />
            <Input label="Preço unitário (US$)" inputMode="decimal" value={form.precoUnitUsd} onChange={(e) => setForm({ ...form, precoUnitUsd: e.target.value })} />
            <Input label="Custo estimado unit. (R$)" inputMode="decimal" value={form.custoEstimadoUnit} onChange={(e) => setForm({ ...form, custoEstimadoUnit: e.target.value })} />
            <div className="col-span-2 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setForm(null)}>
                Cancelar
              </Button>
              <Button
                disabled={!form.descricao.trim() || numOuNull(form.quantidade) == null}
                loading={salvar.isPending}
                onClick={() =>
                  salvar.mutate({
                    processoId: d.processo.id,
                    id: form.id,
                    codigo: form.codigo.trim() || null,
                    codigoSap: form.codigoSap.trim() || null,
                    descricao: form.descricao.trim(),
                    ncm: form.ncm.trim() || null,
                    quantidade: numOuNull(form.quantidade) ?? 0,
                    precoUnitUsd: numOuNull(form.precoUnitUsd) ?? 0,
                    custoEstimadoUnit: numOuNull(form.custoEstimadoUnit),
                  })
                }
              >
                Salvar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ImportarInvoices open={importando} onClose={() => setImportando(false)} processoId={d.processo.id} />
    </Bloco>
  )
}

// ── Pagamentos ──
type PgForm = { id?: number; tipo: string; rotulo: string; percentual: number | null; moeda: 'USD' | 'BRL'; valor: string; vencimento: string; pago: boolean; dataPagamento: string; cambio: string; observacao: string }

function Pagamentos({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const invalidar = useInvalidar()
  const [form, setForm] = useState<PgForm | null>(null)
  const [condicao, setCondicao] = useState(false)
  const salvar = trpc.importacoes.salvarPagamento.useMutation({ onSuccess: () => (toast.success('Pagamento salvo'), invalidar(), setForm(null)), onError: (e) => toast.error(e.message) })
  const excluir = trpc.importacoes.excluirPagamento.useMutation({ onSuccess: () => invalidar(), onError: (e) => toast.error(e.message) })
  const pode = !!acesso?.operar
  const fob = d.resumo.mercadoriaUsd || d.processo.valorFobUsd || 0
  const novo = (tipo: string, valor?: number): PgForm => ({ tipo, rotulo: '', percentual: null, moeda: tipo === 'impostos' || tipo === 'despesas_brasil' ? 'BRL' : 'USD', valor: valor ? numParaCampo(Math.round(valor * 100) / 100) : '', vencimento: '', pago: false, dataPagamento: '', cambio: '', observacao: '' })
  const totUsd = d.pagamentos.filter((x) => x.moeda === 'USD').reduce((s, x) => s + x.valor, 0)
  const pagoBrl = d.pagamentos.filter((x) => x.pago).reduce((s, x) => s + (x.valorBrl ?? 0), 0)
  const rotuloTipo = (t: string) => TIPOS_PAGAMENTO.find((x) => x.id === t)?.rotulo ?? t
  const doFornecedor = (t: string) => t === 'parcela' || t === 'sinal' || t === 'saldo'
  const emAberto = d.pagamentos.filter((x) => doFornecedor(x.tipo) && !x.pago).length
  const editar = (x: (typeof d.pagamentos)[number], pagar = false): PgForm => ({
    id: x.id,
    tipo: x.tipo,
    rotulo: x.rotulo ?? '',
    percentual: x.percentual,
    moeda: x.moeda,
    valor: numParaCampo(x.valor),
    vencimento: x.vencimento ?? '',
    pago: pagar || x.pago,
    dataPagamento: pagar ? new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) : (x.dataPagamento ?? ''),
    cambio: numParaCampo(x.cambio),
    observacao: x.observacao ?? '',
  })
  return (
    <Bloco
      titulo="Pagamentos e câmbio"
      icone={Wallet}
      extra={
        pode && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setCondicao(true)}>
              <Wallet size={14} className="mr-1 inline" /> {d.pagamentos.some((x) => doFornecedor(x.tipo)) ? 'Mudar condição de pagamento' : 'Definir condição de pagamento'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setForm(novo('outro'))}>
              <Plus size={14} className="mr-1 inline" /> Outro pagamento
            </Button>
          </div>
        )
      }
    >
      <p className="text-xs text-dark-400">
        {d.processo.condicaoPagamento && (
          <span className="block mb-1 text-dark-200">
            Condição: <b>{d.processo.condicaoPagamento}</b>
          </span>
        )}
        Assim que a PI chegar, defina a condição de pagamento (quantas parcelas quiser, com nome, % e vencimento). Quando pagar, marque como pago com a data e o câmbio do dia <Dica texto={TERMOS.cambio} />. Lance também frete, impostos e despesas no Brasil para ver tudo o que sai do caixa.
      </p>
      {!d.pagamentos.length ? (
        <p className="text-sm text-dark-500 text-center py-6">Nenhum pagamento lançado.</p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-dark-500 text-left">
                {['Tipo', 'Valor', 'Vencimento', 'Situação', 'Pago em', 'Câmbio', 'Em R$', ''].map((c, i) => (
                  <th key={i} className={`px-1 py-2 ${i === 1 || i >= 5 ? 'text-right' : ''}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.pagamentos.map((x) => (
                <tr key={x.id} className="border-t border-dark-700/70">
                  <td className="px-1 py-1.5 text-dark-100">
                    {x.rotulo || rotuloTipo(x.tipo)}
                    {x.percentual != null && <span className="ml-1.5 text-[11px] font-mono text-gold-300">{numParaCampo(Math.round(x.percentual * 100) / 100)}%</span>}
                    {x.observacao && <span className="block text-xs text-dark-500">{x.observacao}</span>}
                  </td>
                  <td className="px-1 py-1.5 text-right font-mono">{x.moeda === 'USD' ? usd(x.valor) : brl(x.valor)}</td>
                  <td className="px-1 py-1.5 font-mono text-dark-300">{dataBr(x.vencimento)}</td>
                  <td className="px-1 py-1.5">
                    {x.pago ? (
                      <span className="text-xs text-green-300">✓ pago</span>
                    ) : x.alerta ? (
                      <span className={`text-xs ${x.alerta.nivel === 'perigo' ? 'text-red-300' : 'text-amber-300'}`}>{x.alerta.texto}</span>
                    ) : (
                      <span className="text-xs text-dark-400">em aberto</span>
                    )}
                  </td>
                  <td className="px-1 py-1.5 font-mono text-dark-300">{dataBr(x.dataPagamento)}</td>
                  <td className="px-1 py-1.5 text-right font-mono text-dark-300">{x.cambio ? x.cambio.toFixed(4).replace('.', ',') : '—'}</td>
                  <td className="px-1 py-1.5 text-right font-mono text-dark-100">{brl(x.valorBrl)}</td>
                  <td className="px-1 py-1.5 text-right whitespace-nowrap">
                    {pode && (
                      <>
                        {!x.pago && (
                          <button
                            type="button"
                            className="text-xs text-green-300 hover:text-green-200 mr-2"
                            onClick={() => setForm(editar(x, true))}
                          >
                            Marcar pago
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-dark-400 hover:text-dark-100 mr-2"
                          onClick={() => setForm(editar(x))}
                        >
                          <Pencil size={13} />
                        </button>
                        <button type="button" className="text-dark-400 hover:text-red-300" onClick={() => window.confirm('Excluir esse pagamento?') && excluir.mutate({ processoId: d.processo.id, id: x.id })}>
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-dark-600 text-sm">
                <td className="px-1 py-2 text-dark-400">Total em dólar</td>
                <td className="px-1 py-2 text-right font-mono text-dark-100">{usd(totUsd)}</td>
                <td colSpan={4} className="px-1 py-2 text-right text-dark-400">
                  Já pago, em reais
                </td>
                <td className="px-1 py-2 text-right font-mono text-dark-100">{brl(pagoBrl)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <CondicaoPagamento open={condicao} onClose={() => setCondicao(false)} processoId={d.processo.id} fob={fob} emAberto={emAberto} />
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar pagamento' : 'Novo pagamento'}>
        {form && (
          <div className="grid grid-cols-2 gap-3">
            <Select label="Tipo" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })} options={TIPOS_PAGAMENTO.map((t) => ({ value: t.id, label: t.rotulo }))} />
            <Select
              label="Moeda"
              value={form.moeda}
              onChange={(e) => setForm({ ...form, moeda: e.target.value as 'USD' | 'BRL' })}
              options={[
                { value: 'USD', label: 'Dólar (US$)' },
                { value: 'BRL', label: 'Real (R$)' },
              ]}
            />
            <div className="col-span-2">
              <Input label="Nome (opcional)" value={form.rotulo} placeholder="Ex.: Depois da inspeção" onChange={(e) => setForm({ ...form, rotulo: e.target.value })} />
            </div>
            <Input label="Valor" inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} />
            <Input label="Vencimento" type="date" value={form.vencimento} onChange={(e) => setForm({ ...form, vencimento: e.target.value })} />
            <label className="col-span-2 flex items-center gap-2 text-sm text-dark-200">
              <input type="checkbox" checked={form.pago} onChange={(e) => setForm({ ...form, pago: e.target.checked })} /> Já foi pago
            </label>
            {form.pago && (
              <>
                <Input label="Data do pagamento" type="date" value={form.dataPagamento} onChange={(e) => setForm({ ...form, dataPagamento: e.target.value })} />
                {form.moeda === 'USD' && <Input label="Câmbio do dia (R$ por US$)" inputMode="decimal" value={form.cambio} onChange={(e) => setForm({ ...form, cambio: e.target.value })} placeholder="5,35" />}
              </>
            )}
            {form.pago && form.moeda === 'USD' && numOuNull(form.valor) && numOuNull(form.cambio) && (
              <p className="col-span-2 text-sm text-dark-300">
                Em reais: <b className="font-mono">{brl((numOuNull(form.valor) ?? 0) * (numOuNull(form.cambio) ?? 0))}</b>
              </p>
            )}
            <div className="col-span-2">
              <Input label="Observação" value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </div>
            <div className="col-span-2 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setForm(null)}>
                Cancelar
              </Button>
              <Button
                disabled={!numOuNull(form.valor)}
                loading={salvar.isPending}
                onClick={() =>
                  salvar.mutate({
                    processoId: d.processo.id,
                    id: form.id,
                    tipo: form.tipo as PgForm['tipo'] & 'sinal',
                    rotulo: form.rotulo.trim() || null,
                    percentual: form.percentual,
                    moeda: form.moeda,
                    valor: numOuNull(form.valor) ?? 0,
                    vencimento: form.vencimento || null,
                    pago: form.pago,
                    dataPagamento: form.pago ? form.dataPagamento || null : null,
                    cambio: form.pago && form.moeda === 'USD' ? numOuNull(form.cambio) : null,
                    observacao: form.observacao.trim() || null,
                  })
                }
              >
                Salvar
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </Bloco>
  )
}

// ── Custos ──
const CAMPOS_CUSTO: { k: string; rotulo: string; grupo: 'di' | 'impostos' | 'despesas'; usd?: boolean; dica?: string }[] = [
  { k: 'cambioDi', rotulo: 'Câmbio da DI', grupo: 'di', dica: TERMOS.cambioDi },
  { k: 'freteUsd', rotulo: 'Frete internacional (US$)', grupo: 'di', usd: true, dica: 'Frete marítimo/aéreo. Em CFR/CIF deixe em branco (já está na PI).' },
  { k: 'seguroUsd', rotulo: 'Seguro (US$)', grupo: 'di', usd: true, dica: 'Seguro internacional. Em CIF deixe em branco.' },
  { k: 'ii', rotulo: 'II (R$)', grupo: 'impostos', dica: 'Imposto de Importação: sobre o valor aduaneiro; alíquota pelo NCM. Sempre entra no custo.' },
  { k: 'ipi', rotulo: 'IPI (R$)', grupo: 'impostos', dica: 'Sobre valor aduaneiro + II. Configurado como crédito (não entra no custo).' },
  { k: 'pis', rotulo: 'PIS (R$)', grupo: 'impostos', dica: 'PIS-Importação, sobre o valor aduaneiro. Configurado como crédito.' },
  { k: 'cofins', rotulo: 'COFINS (R$)', grupo: 'impostos', dica: 'COFINS-Importação, sobre o valor aduaneiro. Configurado como crédito.' },
  { k: 'icms', rotulo: 'ICMS (R$)', grupo: 'impostos', dica: 'Estadual, calculado "por dentro" — normalmente o maior. Configurado como crédito.' },
  { k: 'taxasPortuarias', rotulo: 'Taxas portuárias / AFRMM / Siscomex (R$)', grupo: 'despesas', dica: 'Capatazia, THC, AFRMM (sobre o frete marítimo), taxa Siscomex.' },
  { k: 'armazenagem', rotulo: 'Armazenagem (R$)', grupo: 'despesas', dica: 'Cobrança do terminal até a liberação.' },
  { k: 'despachante', rotulo: 'Despachante (R$)', grupo: 'despesas', dica: 'Honorários do despachante.' },
  { k: 'freteInterno', rotulo: 'Frete interno (R$)', grupo: 'despesas', dica: 'Do porto até a empresa.' },
  { k: 'outras', rotulo: 'Outras despesas (R$)', grupo: 'despesas', dica: 'Taxa da trading, demurrage, custos na China (EXW), custos de câmbio (spread, IOF, tarifas).' },
]

function Custos({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const invalidar = useInvalidar()
  const c = (d.custos ?? {}) as Record<string, number | null>
  const [form, setForm] = useState<Record<string, string>>({})
  useEffect(() => setForm({}), [d.custos?.updatedAt])
  const valor = (k: string) => (k in form ? form[k] : numParaCampo(c[k]))
  const salvar = trpc.importacoes.salvarCustos.useMutation({ onSuccess: () => (toast.success('Custos salvos'), invalidar()), onError: (e) => toast.error(e.message) })
  const pode = !!acesso?.operar
  const [fiscal, setFiscal] = useState(false)
  const calc = d.calc
  const cred = d.creditos
  const creditaTxt = (['ipi', 'pis', 'cofins', 'icms'] as const).filter((k) => cred[k]).map((k) => k.toUpperCase())
  return (
    <div className="space-y-4">
      <Bloco
        titulo="Custos da DI/DUIMP e despesas"
        icone={Calculator}
        extra={
          pode && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setFiscal(true)}>
                <FileText size={14} className="mr-1 inline" /> Importar DI / nota fiscal (PDF)
              </Button>
              {Object.keys(form).length > 0 && (
                <Button
                  size="sm"
                  loading={salvar.isPending}
                  onClick={() => salvar.mutate({ processoId: d.processo.id, ...Object.fromEntries(CAMPOS_CUSTO.map((f) => [f.k, numOuNull(valor(f.k))])) })}
                >
                  Salvar custos
                </Button>
              )}
            </div>
          )
        }
      >
        <p className="text-xs text-dark-400">
          Preencha com o extrato da DI/DUIMP e as notas das despesas (até 5 dias úteis após a DI). Impostos que viram crédito nesta empresa ({creditaTxt.join(', ') || 'nenhum'}) são guardados mas{' '}
          <b>não entram no custo</b> <Dica texto={TERMOS.creditos} />.
        </p>
        {(['di', 'impostos', 'despesas'] as const).map((g) => (
          <div key={g}>
            <p className="text-xs uppercase tracking-wide text-dark-500 mb-2">{{ di: 'Câmbio, frete e seguro', impostos: 'Impostos (extrato da DI)', despesas: 'Despesas no Brasil' }[g]}</p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {CAMPOS_CUSTO.filter((f) => f.grupo === g).map((f) => {
                const credito = g === 'impostos' && f.k !== 'ii' && cred[f.k as 'ipi']
                return (
                  <div key={f.k} className="flex flex-col gap-1">
                    <label className="text-sm text-dark-200 font-medium">
                      <Rotulo texto={f.rotulo} dica={f.dica} />
                      {credito && <span className="ml-1 text-[10px] text-green-300">crédito</span>}
                    </label>
                    <input
                      disabled={!pode}
                      inputMode="decimal"
                      value={valor(f.k)}
                      onChange={(e) => setForm({ ...form, [f.k]: e.target.value })}
                      className={`w-full bg-dark-800 border rounded-lg px-3 py-2 text-sm font-mono text-dark-100 ${f.k in form ? 'border-gold-600' : 'border-dark-600'} ${credito ? 'opacity-70' : ''}`}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </Bloco>
      <ImportarFiscal open={fiscal} onClose={() => setFiscal(false)} processoId={d.processo.id} />
      <Bloco titulo="Custo de entrada" icone={Calculator}>
        {calc.avisos.map((a) => (
          <p key={a} className="text-xs text-amber-300 flex gap-1.5">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" /> {a}
          </p>
        ))}
        {calc.pronto &&
          calc.infoDuimp.map((a) => (
            <p key={a} className="text-xs text-cyan-200 flex gap-1.5">
              <Info size={13} className="shrink-0 mt-0.5" /> {a}
            </p>
          ))}
        {!calc.pronto ? (
          <p className="text-sm text-dark-500">Lance pelo menos o câmbio da DI para calcular. Mercadoria: {usd(calc.mercadoriaUsd)}.</p>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            <table className="w-full text-sm">
              <tbody>
                {(
                  [
                    ['Mercadoria', usd(calc.mercadoriaUsd)],
                    ['Mercadoria em reais (× câmbio da DI)', brl(calc.mercadoriaBrl)],
                    ...(calc.freteInvoiceUsd ? ([['Frete/seguro que veio na invoice', usd(calc.freteInvoiceUsd)]] as [string, string][]) : []),
                    [<Rotulo key="va" texto={calc.infoDuimp.length || calc.pelaDuimp ? 'Valor aduaneiro (da DUIMP)' : 'Valor aduaneiro'} dica={TERMOS.valorAduaneiro} />, brl(calc.valorAduaneiro)],
                    ['Impostos pagos (todos)', brl(calc.impostosTodos)],
                    ['− Impostos que viram crédito', brl(calc.creditados)],
                    ['Despesas no Brasil', brl(calc.despesas)],
                  ] as [React.ReactNode, string][]
                ).map(([r, v], i) => (
                  <tr key={i} className="border-t border-dark-700/70">
                    <td className="py-1.5 text-dark-300">{r}</td>
                    <td className="py-1.5 text-right font-mono text-dark-100">{v}</td>
                  </tr>
                ))}
                <tr className="border-t border-dark-600 font-semibold">
                  <td className="py-2 text-dark-100">Custo total</td>
                  <td className="py-2 text-right font-mono text-dark-50">{brl(calc.custoTotal)}</td>
                </tr>
              </tbody>
            </table>
            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4 flex flex-col justify-center">
              <p className="text-xs text-dark-400 flex items-center gap-1">
                Fator de custo <Dica texto={TERMOS.fator} />
              </p>
              <p className="text-4xl font-bold font-mono text-cyan-200">{calc.fator?.toFixed(4).replace('.', ',')}</p>
              <p className="text-sm text-dark-300 mt-1">Cada R$ 1,00 pago ao fornecedor custou {brl(calc.fator ?? 0)} no total.</p>
              {d.itens[0] && d.itens[0].calc?.custoUnit != null && (
                <p className="text-xs text-dark-400 mt-2">
                  Ex.: {d.itens[0].descricao} — {usd(d.itens[0].precoUnitUsd)} → {brl(d.itens[0].calc.precoBrl)} no câmbio → <b className="text-dark-100">{brl(d.itens[0].calc.custoUnit)}</b> de custo real.
                </p>
              )}
            </div>
          </div>
        )}
        <p className="text-[11px] text-dark-500">
          {calc.pronto && calc.pelaDuimp
            ? 'Custo de cada peça pela DUIMP (igual à nota da trading): valor aduaneiro do item + II do NCM dele + despesas rateadas pelo valor aduaneiro. O custo de cada item aparece na aba Itens.'
            : 'Rateio pelo valor de cada item (igual à planilha): custo da peça = preço US$ × câmbio da DI × fator. Lançando a DUIMP em PDF, o custo de cada peça passa a ser pela DUIMP (igual à nota). O custo de cada item aparece na aba Itens.'}
        </p>
      </Bloco>
    </div>
  )
}

// ── Documentos ──
function Documentos({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const invalidar = useInvalidar()
  const [enviando, setEnviando] = useState<string | null>(null)
  // DI e nota fiscal em PDF: além de anexar, lê e preenche os Custos
  const [fiscais, setFiscais] = useState<File[] | null>(null)
  const excluir = trpc.importacoes.excluirDocumento.useMutation({ onSuccess: () => invalidar(), onError: (e) => toast.error(e.message) })
  const pode = !!acesso?.operar
  const enviar = async (tipo: string, files: FileList | null) => {
    if (!files?.length) return
    if ((tipo === 'di' || tipo === 'notas_despesas') && [...files].every((f) => /\.pdf$/i.test(f.name))) return setFiscais([...files])
    setEnviando(tipo)
    try {
      await enviarDocumentos(d.processo.id, tipo, [...files])
      toast.success('Documento anexado')
      invalidar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEnviando(null)
    }
  }
  const abrir = (id: number, baixar?: boolean) => abrirDocumento(id, baixar).catch((e) => toast.error(e.message))
  return (
    <Bloco titulo="Documentos do processo" icone={FileText}>
      <p className="text-xs text-dark-400">Checklist do procedimento. Os números precisam bater entre os documentos: PI, invoice, packing list, BL e DI contam a mesma história. Arquivos ficam privados (só quem tem acesso às Importações abre).</p>
      <ul className="divide-y divide-dark-700/70">
        {d.checklist.map((c) => {
          const arquivos = d.documentos.filter((x) => x.tipo === c.id)
          return (
            <li key={c.id} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {arquivos.length ? <CheckCircle2 size={16} className="text-green-400" /> : <Circle size={16} className={c.opcional ? 'text-dark-600' : 'text-dark-500'} />}
                <span className="text-sm text-dark-100">{c.rotulo}</span>
                <span className="text-xs text-dark-500">
                  {c.quando}
                  {c.opcional && ' · se houver'}
                </span>
                {pode && (c.id === 'di' || c.id === 'notas_despesas') && (
                  <span className="ml-auto text-[11px] text-violet-300">PDF: anexa e já preenche os Custos</span>
                )}
                {pode && (
                  <label className={`${c.id === 'di' || c.id === 'notas_despesas' ? '' : 'ml-auto '}inline-flex items-center gap-1 text-xs text-gold-300 hover:text-gold-200 cursor-pointer`}>
                    <Upload size={13} /> {enviando === c.id ? 'Enviando…' : 'Anexar'}
                    <input type="file" multiple className="hidden" onChange={(e) => (enviar(c.id, e.target.files), (e.target.value = ''))} />
                  </label>
                )}
              </div>
              {arquivos.map((a) => (
                <div key={a.id} className="ml-6 mt-1 flex items-center gap-2 text-xs text-dark-300">
                  <span className="truncate max-w-xs">{a.nomeOriginal}</span>
                  <span className="text-dark-500">{dataHoraBr(a.createdAt)}</span>
                  <button type="button" className="text-dark-400 hover:text-dark-100" onClick={() => abrir(a.id)} title="Abrir">
                    <Eye size={13} />
                  </button>
                  <button type="button" className="text-dark-400 hover:text-dark-100" onClick={() => abrir(a.id, true)} title="Baixar">
                    <Download size={13} />
                  </button>
                  {pode && (
                    <button type="button" className="text-dark-400 hover:text-red-300" onClick={() => window.confirm(`Excluir "${a.nomeOriginal}"?`) && excluir.mutate({ processoId: d.processo.id, id: a.id })} title="Excluir">
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </li>
          )
        })}
      </ul>
      <ImportarFiscal open={!!fiscais} onClose={() => setFiscais(null)} processoId={d.processo.id} arquivosIniciais={fiscais ?? undefined} />
    </Bloco>
  )
}

// ── Mensagens prontas ──
function Mensagens({ d }: { d: Detalhe }) {
  const lista: [string, string, string][] = [
    ['Pedido para aprovação do dono', 'Compras → dono, para ele decidir em um minuto pelo celular.', d.mensagens.aprovacao],
    ['PI confirmada', 'Quando a PI chega e está conferida.', d.mensagens.pi],
    ['Sinal pago', 'Depois que o Financeiro paga o sinal.', d.mensagens.sinal],
    ['Embarque', 'Quando o navio sai (com o BL em mãos).', d.mensagens.embarque],
    ['Chegada ao porto', 'Quando a carga chega ao Brasil.', d.mensagens.porto],
    ['Recebido', 'Quando a carga entra no estoque.', d.mensagens.recebido],
  ]
  return (
    <Bloco titulo='Mensagens prontas para o grupo "Importações – Dono"' icone={MessageSquare}>
      <p className="text-xs text-dark-400">Copie e cole no grupo a cada marco. Qualquer problema (atraso de embarque, divergência na PI, avaria) vai para o grupo na hora.</p>
      <div className="grid md:grid-cols-2 gap-3">
        {lista.map(([t, quando, txt]) => (
          <div key={t} className="rounded-xl border border-dark-600 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-dark-100">{t}</p>
                <p className="text-[11px] text-dark-500">{quando}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(txt).then(() => toast.success('Copiado'))}>
                <Copy size={13} className="mr-1 inline" /> Copiar
              </Button>
            </div>
            <pre className="text-xs text-dark-200 whitespace-pre-wrap font-mono bg-dark-900/60 rounded-lg p-2">{txt}</pre>
          </div>
        ))}
      </div>
    </Bloco>
  )
}

// ── Histórico ──
function Historico({ d }: { d: Detalhe }) {
  const { data: acesso } = useAcessoImp()
  const invalidar = useInvalidar()
  const [texto, setTexto] = useState('')
  const comentar = trpc.importacoes.comentar.useMutation({ onSuccess: () => (setTexto(''), invalidar()), onError: (e) => toast.error(e.message) })
  return (
    <Bloco titulo="Histórico" icone={History}>
      {(acesso?.operar || acesso?.aprovar) && (
        <div className="flex gap-2">
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && texto.trim() && comentar.mutate({ id: d.processo.id, texto })}
            placeholder="Escrever um comentário…"
            className="flex-1 bg-dark-800 border border-dark-600 rounded-lg px-3 py-2 text-sm text-dark-100"
          />
          <Button disabled={!texto.trim()} loading={comentar.isPending} onClick={() => comentar.mutate({ id: d.processo.id, texto })}>
            Comentar
          </Button>
        </div>
      )}
      <ol className="space-y-2">
        {d.historico.map((h) => (
          <li key={h.id} className="flex gap-3 text-sm">
            <span className="text-xs font-mono text-dark-500 w-28 shrink-0 pt-0.5">{dataHoraBr(h.createdAt)}</span>
            <div className="min-w-0">
              <p className="text-dark-200">
                {h.tipo === 'status' && h.paraStatus ? (
                  <>
                    {h.deStatus ? (
                      <>
                        <SeloStatus status={h.deStatus} /> →{' '}
                      </>
                    ) : null}
                    <SeloStatus status={h.paraStatus} /> {h.texto && <span className="text-dark-300">· {h.texto}</span>}
                  </>
                ) : (
                  h.texto
                )}
              </p>
              <p className="text-xs text-dark-500">{h.userNome}</p>
            </div>
          </li>
        ))}
      </ol>
    </Bloco>
  )
}

export default function ImportacaoDetalhe() {
  const { id } = useParams()
  const base = useBaseImp()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const aba = (params.get('aba') as Aba) || 'dados'
  const { data: d, isLoading, error } = useDetalhe(Number(id))
  if (isLoading) return <div className="h-64 rounded-2xl bg-dark-800 animate-pulse" />
  if (error || !d) return <p className="text-dark-400">{error?.message ?? 'Processo não encontrado.'}</p>
  const p = d.processo
  const info = STATUS[p.status as ImpStatus]
  const docsOk = d.checklist.filter((c) => !c.opcional && c.arquivos > 0).length
  const docsTotal = d.checklist.filter((c) => !c.opcional).length
  const abas: { id: Aba; rotulo: string; icone: typeof Package; badge?: string }[] = [
    { id: 'dados', rotulo: 'Dados', icone: ClipboardList },
    { id: 'itens', rotulo: 'Itens', icone: Package, badge: String(d.itens.filter((i) => !i.eFrete).length) },
    { id: 'pagamentos', rotulo: 'Pagamentos', icone: Wallet, badge: d.pagamentos.some((x) => x.alerta) ? '!' : undefined },
    { id: 'custos', rotulo: 'Custos', icone: Calculator, badge: d.calc.pronto ? undefined : '—' },
    { id: 'documentos', rotulo: 'Documentos', icone: FileText, badge: `${docsOk}/${docsTotal}` },
    { id: 'mensagens', rotulo: 'Mensagens', icone: MessageSquare },
    { id: 'historico', rotulo: 'Histórico', icone: History },
  ]
  return (
    <div className="space-y-4">
      <Link to={`${base}/importacoes?aba=lista`} className="inline-flex items-center gap-1 text-sm text-dark-400 hover:text-dark-100">
        <ArrowLeft size={14} /> Importações
      </Link>
      <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-dark-50 flex items-center gap-2">
              {p.codigo} <Dica texto={TERMOS.codigo} />
            </h1>
            <p className="text-sm text-dark-400">
              {d.resumo.empresa} · {p.fornecedor ?? 'fornecedor a confirmar'}
              {p.importador && ` · via ${p.importador}`}
              {d.resumo.responsavel && ` · responsável ${d.resumo.responsavel}`}
            </p>
          </div>
          <div className="text-right">
            <SeloStatus status={p.status} />
            <p className="text-xs text-dark-500 mt-1">desde {dataHoraBr(p.statusDesde)}</p>
            <p className="text-lg font-mono font-semibold text-dark-100 mt-1">{usd(d.resumo.mercadoriaUsd || p.valorFobUsd)}</p>
          </div>
        </div>
        <Etapas status={p.status as ImpStatus} />
        {p.ajustePedido && p.status === 'em_preparacao' && (
          <p className="text-sm rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 px-3 py-2">
            <b>O dono pediu ajuste:</b> {p.ajustePedido}
          </p>
        )}
        {p.motivoCancelamento && p.status === 'cancelado' && <p className="text-sm rounded-xl border border-red-500/30 bg-red-500/10 text-red-200 px-3 py-2">Cancelado: {p.motivoCancelamento}</p>}
        {info && p.status !== 'recebido' && p.status !== 'cancelado' && (
          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3 text-sm space-y-1">
            <p className="text-cyan-200 font-semibold flex items-center gap-1.5">
              <Lightbulb size={14} /> O que fazer agora {info.etapa ? `(etapa ${info.etapa} de 13)` : ''} — {info.quem}
            </p>
            <p className="text-dark-200">{info.oQueFazer}</p>
            <p className="text-xs text-dark-400">
              Preencher: {info.preencher}
              {info.prazo && ` · Prazo: ${info.prazo}`}
            </p>
          </div>
        )}
        {d.resumo.alertas.length > 0 && (
          <div className="space-y-1.5">
            {d.resumo.alertas.map((a) => (
              <div
                key={a.chave}
                className={`rounded-xl border px-3 py-2 text-sm ${a.nivel === 'perigo' ? 'border-red-500/30 bg-red-500/10' : a.nivel === 'atencao' ? 'border-amber-500/30 bg-amber-500/10' : 'border-dark-600 bg-dark-700/40'}`}
              >
                <p className="text-dark-100 flex items-center gap-1.5">
                  <AlertTriangle size={13} /> {a.texto}
                </p>
                <p className="text-xs text-dark-400">{a.oQueFazer}</p>
              </div>
            ))}
          </div>
        )}
        <Acoes d={d} />
        {user?.superAdmin && null}
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-dark-700">
        {abas.map(({ id: a, rotulo, icone: I, badge }) => (
          <button
            key={a}
            type="button"
            onClick={() => setParams({ aba: a })}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px ${aba === a ? 'border-cyan-400 text-cyan-200 font-semibold' : 'border-transparent text-dark-400 hover:text-dark-100'}`}
          >
            <I size={14} /> {rotulo}
            {badge && <span className="text-[10px] px-1.5 rounded-full bg-dark-700 text-dark-300">{badge}</span>}
          </button>
        ))}
      </div>
      {aba === 'dados' && <Dados d={d} />}
      {aba === 'itens' && <Itens d={d} />}
      {aba === 'pagamentos' && <Pagamentos d={d} />}
      {aba === 'custos' && <Custos d={d} />}
      {aba === 'documentos' && <Documentos d={d} />}
      {aba === 'mensagens' && <Mensagens d={d} />}
      {aba === 'historico' && <Historico d={d} />}
    </div>
  )
}
