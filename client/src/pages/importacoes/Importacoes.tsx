import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Ship,
  LayoutDashboard,
  KanbanSquare,
  List,
  BookOpen,
  Settings,
  Plus,
  FileSpreadsheet,
  AlertTriangle,
  ShieldCheck,
  Anchor,
  Wallet,
  Timer,
  Copy,
  CalendarClock,
  Building2,
  Search,
  Plane,
} from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { useAuth } from '../../contexts/AuthContext'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import Select from '../../components/ui/Select'
import { Input } from '../../components/ui/Input'
import { Dica } from '../../components/relatorios/ExplicacaoMetricas'
import { COLUNAS_QUADRO, STATUS, ATIVO, type ImpStatus } from '@server/lib/importacoesRegras'
import { TERMOS, brl, dataBr, dataHoraBr, lerProcessos, useAcessoImp, useBaseImp, usd } from '../../lib/importacoesShared'
import GuiaImportacoes from './GuiaImportacoes'
import ImportarInvoices from './ImportarInvoices'
import ImportarFiscal from './ImportarFiscal'

// Importações 2.0 (João, 2026-12-07): procedimento de 13 etapas + planilha
// de Controle de Importações dentro do CRM. Abas: Painel (o Resumo da
// planilha, pro dono), Quadro (por etapa), Lista (filtros), Guia, Configuração.

type Aba = 'painel' | 'quadro' | 'lista' | 'guia' | 'config'

export function SeloStatus({ status }: { status: string }) {
  const s = STATUS[status as ImpStatus]
  if (!s) return null
  return <span className={`inline-flex items-center text-[11px] px-2 py-0.5 rounded-full border whitespace-nowrap ${s.cor}`}>{s.rotulo}</span>
}

function Kpi({ rotulo, valor, sub, icone: I, cor, dica, onClick }: { rotulo: string; valor: string; sub?: string; icone: typeof Ship; cor: string; dica?: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="relative overflow-hidden text-left bg-dark-800 border border-dark-600 rounded-2xl p-4 enabled:hover:border-dark-500 transition-colors"
    >
      <div className={`absolute -right-4 -top-4 w-20 h-20 rounded-full blur-2xl opacity-25 ${cor}`} />
      <div className="flex items-center gap-1.5 text-xs text-dark-400">
        <I size={14} /> {rotulo} <Dica texto={dica} />
      </div>
      <p className="mt-1.5 text-2xl font-bold font-mono text-dark-50">{valor}</p>
      {sub && <p className="text-xs text-dark-400 mt-0.5">{sub}</p>}
    </button>
  )
}

function copiar(texto: string) {
  navigator.clipboard?.writeText(texto).then(() => toast.success('Copiado — cole no grupo "Importações – Dono"'))
}

function Painel({ irPara }: { irPara: (aba: Aba, filtro?: string) => void }) {
  const base = useBaseImp()
  const { data, isLoading } = trpc.importacoes.painel.useQuery(undefined, { refetchInterval: 120_000 })
  if (isLoading || !data) return <div className="h-64 rounded-2xl bg-dark-800 animate-pulse" />
  const t = data.totais
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icone={ShieldCheck} cor="bg-amber-500" rotulo="Aguardando o dono" valor={String(t.aguardandoAprovacao)} sub="pedidos para aprovar" onClick={() => irPara('lista', 'aguardando_aprovacao')} />
        <Kpi icone={Ship} cor="bg-blue-500" rotulo="Processos ativos" valor={String(t.ativos)} sub={`${t.recebidos} já recebido(s)`} onClick={() => irPara('quadro')} />
        <Kpi icone={Anchor} cor="bg-cyan-500" rotulo="Em trânsito" valor={usd(t.valorTransitoUsd, 0)} sub={`${t.emTransito} processo(s) no mar/ar`} dica="Soma da mercadoria (US$) dos processos embarcados ou em trânsito." />
        <Kpi icone={AlertTriangle} cor="bg-red-500" rotulo="Com alerta" valor={String(t.comAlerta)} sub="ver lista abaixo" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Kpi
          icone={Wallet}
          cor="bg-red-500"
          rotulo="Pagamentos vencidos"
          valor={usd(t.vencidosUsd, 0)}
          sub={t.vencidosBrl ? `+ ${brl(t.vencidosBrl, 0)}` : 'nada vencido'}
          dica="Pagamentos (sinal, saldo, frete, impostos) com vencimento passado e não marcados como pagos."
        />
        <Kpi icone={CalendarClock} cor="bg-amber-500" rotulo="A pagar em 7 dias" valor={usd(t.semanaUsd, 0)} sub={t.semanaBrl ? `+ ${brl(t.semanaBrl, 0)}` : undefined} />
        <Kpi icone={Timer} cor="bg-violet-500" rotulo="Lead time médio" valor={t.leadTimeMedio != null ? `${t.leadTimeMedio} dias` : '—'} sub="do pedido até a chegada" dica={TERMOS.leadTime} />
      </div>

      <div className="grid xl:grid-cols-2 gap-4">
        <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
            <ShieldCheck size={15} className="text-amber-300" /> Aguardando aprovação do dono
          </h2>
          {!data.aguardando.length ? (
            <p className="text-sm text-dark-500 py-4 text-center">Nenhum pedido esperando aprovação.</p>
          ) : (
            data.aguardando.map((p) => (
              <Link key={p.id} to={`${base}/importacoes/${p.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2.5 hover:bg-amber-500/10">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-dark-100">
                    {p.codigo} <span className="font-normal text-dark-400">· {p.empresa}</span>
                  </p>
                  <p className="text-xs text-dark-400 truncate">{p.fornecedor ?? 'Fornecedor a confirmar'} · desde {dataHoraBr(p.desde)}</p>
                </div>
                <span className="font-mono text-sm text-dark-100 whitespace-nowrap">{usd(p.valorUsd, 0)}</span>
              </Link>
            ))
          )}
        </section>
        <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
            <AlertTriangle size={15} className="text-red-300" /> Alertas
          </h2>
          {!data.alertas.length ? (
            <p className="text-sm text-dark-500 py-4 text-center">Nenhum alerta. Tudo em dia.</p>
          ) : (
            <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {data.alertas.map((a, i) => (
                <li key={i}>
                  <Link
                    to={`${base}/importacoes/${a.processoId}`}
                    className={`block rounded-xl border px-3 py-2 hover:bg-dark-700/40 ${a.nivel === 'perigo' ? 'border-red-500/30 bg-red-500/5' : 'border-amber-500/25 bg-amber-500/5'}`}
                  >
                    <p className="text-sm text-dark-100">
                      <b>{a.codigo}</b> · {a.texto}
                    </p>
                    <p className="text-xs text-dark-400">{a.oQueFazer}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
            <Anchor size={15} className="text-cyan-300" /> Chegam nas próximas 2 semanas
          </h2>
          {!data.chegando.length ? (
            <p className="text-sm text-dark-500 py-4 text-center">Nenhuma chegada prevista.</p>
          ) : (
            data.chegando.map((p) => (
              <Link key={p.id} to={`${base}/importacoes/${p.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-dark-600 px-3 py-2 hover:bg-dark-700/40">
                <div className="min-w-0">
                  <p className="text-sm text-dark-100">
                    <b>{p.codigo}</b> · {p.empresa}
                  </p>
                  <p className="text-xs text-dark-400">{p.container ?? 'container —'}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-mono text-dark-100">{dataBr(p.etaPrevisto)}</p>
                  <SeloStatus status={p.status} />
                </div>
              </Link>
            ))
          )}
        </section>
        <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
            <Wallet size={15} className="text-emerald-300" /> Pagamentos vencidos e da semana
          </h2>
          {!data.pagamentos.length ? (
            <p className="text-sm text-dark-500 py-4 text-center">Nada a pagar nos próximos 7 dias.</p>
          ) : (
            data.pagamentos.map((x) => (
              <Link key={x.id} to={`${base}/importacoes/${x.processoId}?aba=pagamentos`} className="flex items-center justify-between gap-3 rounded-xl border border-dark-600 px-3 py-2 hover:bg-dark-700/40">
                <span className="text-sm text-dark-200">
                  <b>{x.codigo}</b> · {x.tipo.replace('_', ' ')}
                </span>
                <span className="text-right">
                  <span className="block font-mono text-sm text-dark-100">{x.moeda === 'USD' ? usd(x.valor) : brl(x.valor)}</span>
                  <span className={`text-xs ${x.vencimento! < new Date().toISOString().slice(0, 10) ? 'text-red-300' : 'text-amber-300'}`}>vence {dataBr(x.vencimento)}</span>
                </span>
              </Link>
            ))
          )}
        </section>
      </div>

      <div className="grid xl:grid-cols-2 gap-4">
        <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
            <Building2 size={15} className="text-blue-300" /> Por empresa
          </h2>
          {!data.porEmpresa.length ? (
            <p className="text-sm text-dark-500 py-4 text-center">Nenhum processo ativo.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] uppercase text-dark-500 text-left">
                  <th className="py-1">Empresa</th>
                  <th className="py-1 text-right">Ativos</th>
                  <th className="py-1 text-right">Em trânsito</th>
                  <th className="py-1 text-right">Atrasados</th>
                </tr>
              </thead>
              <tbody>
                {data.porEmpresa.map((e) => (
                  <tr key={e.empresa} className="border-t border-dark-700">
                    <td className="py-1.5 text-dark-200">{e.empresa}</td>
                    <td className="py-1.5 text-right font-mono">{e.ativos}</td>
                    <td className="py-1.5 text-right font-mono">{usd(e.transitoUsd, 0)}</td>
                    <td className={`py-1.5 text-right font-mono ${e.atrasados ? 'text-red-300' : ''}`}>{e.atrasados}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-dark-100">Resumo semanal (segunda, antes da reunião)</h2>
            <Button size="sm" variant="secondary" onClick={() => copiar(data.resumoSemanal)}>
              <Copy size={13} className="mr-1 inline" /> Copiar
            </Button>
          </div>
          <pre className="text-xs text-dark-200 whitespace-pre-wrap bg-dark-900/60 border border-dark-700 rounded-xl p-3 font-mono">{data.resumoSemanal}</pre>
        </section>
      </div>
    </div>
  )
}

type Linha = ReturnType<typeof useLista>['lista'][number]
function useLista() {
  const { data, isLoading } = trpc.importacoes.listar.useQuery(undefined, { refetchInterval: 120_000 })
  return { lista: data ?? [], isLoading }
}

function CartaoProcesso({ p }: { p: Linha }) {
  const base = useBaseImp()
  const perigo = p.alertas.some((a) => a.nivel === 'perigo')
  const atencao = p.alertas.some((a) => a.nivel === 'atencao')
  return (
    <Link
      to={`${base}/importacoes/${p.id}`}
      className={`block rounded-xl border p-3 space-y-1.5 bg-dark-800 hover:bg-dark-700/60 transition-colors ${perigo ? 'border-red-500/40' : atencao ? 'border-amber-500/30' : 'border-dark-600'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-dark-50 flex items-center gap-1">
          {p.modal === 'aereo' && <Plane size={12} className="text-sky-300" />}
          {p.codigo}
        </span>
        <span className="font-mono text-xs text-dark-300">{usd(p.mercadoriaUsd || p.valorFobUsd, 0)}</span>
      </div>
      <p className="text-xs text-dark-400 truncate">
        {p.empresa} · {p.fornecedor ?? 'fornecedor a confirmar'}
      </p>
      <SeloStatus status={p.status} />
      {(p.etaPrevisto || p.etaReal) && (
        <p className="text-[11px] text-dark-400">
          {p.etaReal ? `Chegou ${dataBr(p.etaReal)}` : `ETA ${dataBr(p.etaPrevisto)}`}
          {p.fimFreeTime && ` · free time até ${dataBr(p.fimFreeTime)}`}
        </p>
      )}
      {p.alertas
        .filter((a) => a.nivel !== 'info')
        .slice(0, 2)
        .map((a) => (
          <p key={a.chave} className={`text-[11px] ${a.nivel === 'perigo' ? 'text-red-300' : 'text-amber-300'}`}>
            {a.texto}
          </p>
        ))}
    </Link>
  )
}

function Quadro() {
  const { lista, isLoading } = useLista()
  const [verRecebidos, setVerRecebidos] = useState(false)
  if (isLoading) return <div className="h-64 rounded-2xl bg-dark-800 animate-pulse" />
  const colunas = COLUNAS_QUADRO.filter((c) => verRecebidos || c.id !== 'recebido')
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-xs text-dark-400">
        <input type="checkbox" checked={verRecebidos} onChange={(e) => setVerRecebidos(e.target.checked)} /> Mostrar recebidos
      </label>
      <div className="flex gap-3 overflow-x-auto pb-3">
        {colunas.map((c) => {
          const itens = lista.filter((p) => STATUS[p.status as ImpStatus]?.coluna === c.id)
          return (
            <div key={c.id} className="w-64 shrink-0 bg-dark-900/40 border border-dark-700 rounded-2xl p-2.5 space-y-2">
              <div className="px-1">
                <p className="text-sm font-semibold text-dark-100 flex items-center justify-between">
                  {c.rotulo} <span className="text-xs font-mono text-dark-400">{itens.length}</span>
                </p>
                <p className="text-[11px] text-dark-500">{c.dica}</p>
              </div>
              {itens.map((p) => (
                <CartaoProcesso key={p.id} p={p} />
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Lista({ filtroInicial }: { filtroInicial?: string }) {
  const base = useBaseImp()
  const { lista, isLoading } = useLista()
  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState(filtroInicial ?? 'ativos')
  const [empresa, setEmpresa] = useState('')
  const empresas = useMemo(() => [...new Set(lista.map((p) => p.empresa))].sort(), [lista])
  const filtrada = lista.filter((p) => {
    if (status === 'ativos' && !ATIVO(p.status as ImpStatus)) return false
    if (status === 'alerta' && !p.alertas.some((a) => a.nivel !== 'info')) return false
    if (status && !['ativos', 'alerta', 'todos'].includes(status) && p.status !== status) return false
    if (empresa && p.empresa !== empresa) return false
    const b = busca.trim().toLowerCase()
    if (b && ![p.codigo, p.fornecedor, p.container, p.bl, p.numeroInvoice, p.poPi].some((x) => x?.toLowerCase().includes(b))) return false
    return true
  })
  if (isLoading) return <div className="h-64 rounded-2xl bg-dark-800 animate-pulse" />
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-dark-500" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Código, fornecedor, container, BL, invoice…"
            className="pl-8 pr-3 py-2 w-72 bg-dark-800 border border-dark-600 rounded-lg text-sm text-dark-100"
          />
        </div>
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[
            { value: 'ativos', label: 'Ativos' },
            { value: 'alerta', label: 'Com alerta' },
            { value: 'todos', label: 'Todos' },
            ...Object.entries(STATUS).map(([v, s]) => ({ value: v, label: s.rotulo })),
          ]}
        />
        <Select value={empresa} onChange={(e) => setEmpresa(e.target.value)} placeholder="Todas as empresas" options={empresas.map((e) => ({ value: e, label: e }))} />
        <span className="text-xs text-dark-500 ml-auto">{filtrada.length} processo(s)</span>
      </div>
      <div className="overflow-x-auto bg-dark-800 border border-dark-600 rounded-2xl">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-dark-500 text-left">
              {['Processo', 'Empresa', 'Fornecedor', 'Status', 'Valor', 'ETD', 'ETA', 'Free time até', 'Container', 'Alerta'].map((c) => (
                <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtrada.map((p) => {
              const a = p.alertas.find((x) => x.nivel !== 'info')
              return (
                <tr key={p.id} className="border-t border-dark-700/70 hover:bg-dark-700/30">
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Link to={`${base}/importacoes/${p.id}`} className="font-semibold text-gold-400 hover:underline">
                      {p.codigo}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-dark-300 whitespace-nowrap">{p.empresa}</td>
                  <td className="px-3 py-2 text-dark-300 max-w-[14rem] truncate">{p.fornecedor ?? '—'}</td>
                  <td className="px-3 py-2">
                    <SeloStatus status={p.status} />
                  </td>
                  <td className="px-3 py-2 font-mono text-dark-200 whitespace-nowrap">{usd(p.mercadoriaUsd || p.valorFobUsd, 0)}</td>
                  <td className="px-3 py-2 font-mono text-dark-300 whitespace-nowrap">{p.etdReal ? dataBr(p.etdReal) : p.etdPrevisto ? `${dataBr(p.etdPrevisto)}*` : '—'}</td>
                  <td className="px-3 py-2 font-mono text-dark-300 whitespace-nowrap">{p.etaReal ? dataBr(p.etaReal) : p.etaPrevisto ? `${dataBr(p.etaPrevisto)}*` : '—'}</td>
                  <td className="px-3 py-2 font-mono text-dark-300 whitespace-nowrap">{dataBr(p.fimFreeTime)}</td>
                  <td className="px-3 py-2 text-dark-300 whitespace-nowrap">{p.container ?? '—'}</td>
                  <td className={`px-3 py-2 text-xs ${a?.nivel === 'perigo' ? 'text-red-300' : 'text-amber-300'}`}>{a?.texto ?? ''}</td>
                </tr>
              )
            })}
            {!filtrada.length && (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-dark-500">
                  Nenhum processo com esse filtro.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-dark-500">* data prevista (ainda não aconteceu)</p>
    </div>
  )
}

function Configuracao() {
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const { data } = trpc.importacoes.config.useQuery()
  const salvar = trpc.importacoes.salvarConfig.useMutation({ onSuccess: () => (toast.success('Salvo'), utils.importacoes.config.invalidate()), onError: (e) => toast.error(e.message) })
  const [edit, setEdit] = useState<Record<string, { prefixo: string; creditos: { ipi: boolean; pis: boolean; cofins: boolean; icms: boolean } }>>({})
  if (!data) return null
  return (
    <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
      <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
        Código e impostos que viram crédito, por empresa <Dica texto={TERMOS.creditos} />
      </h2>
      <p className="text-xs text-dark-400">Imposto marcado como crédito não entra no custo de entrada da peça. Confirmado em 07/12/2026: todas as empresas creditam IPI, PIS, COFINS e ICMS.</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] uppercase text-dark-500 text-left">
            <th className="py-1">Empresa</th>
            <th className="py-1">Prefixo do código</th>
            {['IPI', 'PIS', 'COFINS', 'ICMS'].map((c) => (
              <th key={c} className="py-1 text-center">
                {c}
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {data.map((e) => {
            const v = edit[e.slug] ?? { prefixo: e.prefixo, creditos: e.creditos }
            const set = (nv: typeof v) => setEdit((x) => ({ ...x, [e.slug]: nv }))
            return (
              <tr key={e.slug} className="border-t border-dark-700">
                <td className="py-2 text-dark-200">{e.nome}</td>
                <td className="py-2">
                  <input
                    disabled={!user?.superAdmin}
                    value={v.prefixo}
                    onChange={(ev) => set({ ...v, prefixo: ev.target.value.toUpperCase() })}
                    className="w-20 bg-dark-900 border border-dark-600 rounded px-2 py-1 text-sm font-mono text-dark-100"
                  />
                </td>
                {(['ipi', 'pis', 'cofins', 'icms'] as const).map((k) => (
                  <td key={k} className="py-2 text-center">
                    <input type="checkbox" disabled={!user?.superAdmin} checked={v.creditos[k]} onChange={(ev) => set({ ...v, creditos: { ...v.creditos, [k]: ev.target.checked } })} />
                  </td>
                ))}
                <td className="py-2 text-right">
                  {user?.superAdmin && edit[e.slug] && (
                    <Button size="sm" variant="secondary" loading={salvar.isPending} onClick={() => salvar.mutate({ slug: e.slug, prefixo: v.prefixo, creditos: v.creditos })}>
                      Salvar
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!user?.superAdmin && <p className="text-xs text-dark-500">Só o administrador geral muda essa configuração.</p>}
    </section>
  )
}

function NovoProcesso({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const base = useBaseImp()
  const { data: apoio } = trpc.importacoes.apoio.useQuery(undefined, { enabled: open })
  const [empresaId, setEmpresaId] = useState<string>('')
  const [fornecedor, setFornecedor] = useState('')
  const [importador, setImportador] = useState('IZE')
  const [responsavelId, setResponsavelId] = useState('')
  const [fechadoPeloDono, setFechadoPeloDono] = useState(false)
  const emp = empresaId === '' ? undefined : empresaId === 'varias' ? null : Number(empresaId)
  const { data: proximo } = trpc.importacoes.proximoCodigo.useQuery({ empresaId: emp ?? null }, { enabled: open && emp !== undefined })
  const criar = trpc.importacoes.criar.useMutation({
    onSuccess: (r) => {
      toast.success(`Registrado como ${r.codigo}`)
      onClose()
      navigate(`${base}/importacoes/${r.id}`)
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Modal open={open} onClose={onClose} title="Registrar processo de importação">
      <div className="space-y-3">
        <p className="text-xs text-dark-400">Etapa 2 do procedimento: registre no mesmo dia em que o pedido começa a ser montado — a partir daqui ele não pode mais ser esquecido.</p>
        <Select
          label="Empresa"
          value={empresaId}
          onChange={(e) => setEmpresaId(e.target.value)}
          placeholder="Escolha a empresa…"
          options={[...(apoio?.empresas ?? []).map((e) => ({ value: e.id, label: e.nome })), { value: 'varias', label: 'Várias empresas (um pedido por fornecedor)' }]}
        />
        {proximo && (
          <p className="text-sm text-dark-300">
            Código: <b className="font-mono text-gold-300">{proximo}</b> <Dica texto={TERMOS.codigo} />
          </p>
        )}
        <Input label="Fornecedor (exportador)" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} placeholder='Se não souber ainda: "A confirmar"' />
        <Input label="Trading / importador" value={importador} onChange={(e) => setImportador(e.target.value)} />
        <Select label="Responsável em Compras" value={responsavelId} onChange={(e) => setResponsavelId(e.target.value)} placeholder="Eu mesmo" options={(apoio?.pessoas ?? []).map((p) => ({ value: p.id, label: p.nome }))} />
        <label className="flex items-start gap-2 text-sm text-dark-300">
          <input type="checkbox" className="mt-1" checked={fechadoPeloDono} onChange={(e) => setFechadoPeloDono(e.target.checked)} />
          <span>
            Pedido fechado direto pelo dono com a China
            <span className="block text-xs text-dark-500">Entra como "Enviado ao fornecedor" e segue a partir da conferência da PI.</span>
          </span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={emp === undefined}
            loading={criar.isPending}
            onClick={() =>
              criar.mutate({
                empresaId: emp ?? null,
                fornecedor: fornecedor.trim() || null,
                importador: importador.trim() || null,
                responsavelId: responsavelId ? Number(responsavelId) : null,
                status: fechadoPeloDono ? 'enviado_fornecedor' : 'em_preparacao',
                dataPedido: fechadoPeloDono ? new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) : null,
              })
            }
          >
            Registrar
          </Button>
        </div>
      </div>
    </Modal>
  )
}

type ProcessoLido = Parameters<ReturnType<typeof trpc.importacoes.importarProcessos.useMutation>['mutate']>[0]['processos'][number] & { empresaTexto: string }

function ImportarPlanilha({ open, onClose }: { open: boolean; onClose: () => void }) {
  const utils = trpc.useUtils()
  const [lido, setLido] = useState<{ processos: ProcessoLido[]; avisos: string[]; nomeArquivo: string } | null>(null)
  const [lendo, setLendo] = useState(false)
  const importar = trpc.importacoes.importarProcessos.useMutation({
    onSuccess: (r) => {
      toast.success(`${r.criados.length} processo(s) criado(s)${r.jaExistiam.length ? ` · ${r.jaExistiam.length} já existiam` : ''}`)
      utils.importacoes.invalidate()
      setLido(null)
      onClose()
    },
    onError: (e) => toast.error(e.message),
  })
  const ler = async (f: File) => {
    setLendo(true)
    try {
      setLido(await lerProcessos(f))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLendo(false)
    }
  }
  return (
    <Modal open={open} onClose={() => (setLido(null), onClose())} title="Importar a planilha de processos" size="xl">
      <div className="space-y-3">
        <p className="text-sm text-dark-300">
          Use a planilha que Compras e a trading já mantêm (blocos <b>EMPRESA …</b> com Referência, Exportador, Invoice, Posição, BL, Container, Free time, ETD e ETA). Processo que já existe no CRM é ignorado.
        </p>
        <label className="inline-flex items-center gap-2 cursor-pointer text-sm text-gold-300 hover:text-gold-200">
          <FileSpreadsheet size={16} /> {lendo ? 'Lendo…' : 'Escolher o Excel'}
          <input type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && ler(e.target.files[0])} />
        </label>
        {lido && (
          <>
            {lido.avisos.map((a) => (
              <p key={a} className="text-xs text-amber-300">
                {a}
              </p>
            ))}
            <div className="overflow-x-auto max-h-96 border border-dark-700 rounded-xl">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-dark-800">
                  <tr className="text-left text-dark-500">
                    {['Código', 'Empresa', 'Posição na planilha → status', 'Container', 'ETD', 'ETA', 'Free time / Incoterm'].map((c) => (
                      <th key={c} className="px-2 py-1.5">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lido.processos.map((p) => (
                    <tr key={p.codigo} className="border-t border-dark-700">
                      <td className="px-2 py-1.5 font-mono font-semibold text-dark-100">{p.codigo}</td>
                      <td className="px-2 py-1.5">{p.empresaSlug ? p.empresaTexto : <span className="text-amber-300">{p.empresaTexto} (não reconhecida)</span>}</td>
                      <td className="px-2 py-1.5">
                        <span className="text-dark-400">{p.posicaoOriginal ?? '—'}</span> → <SeloStatus status={p.status} />
                      </td>
                      <td className="px-2 py-1.5">{p.modal === 'aereo' ? 'aéreo' : (p.container ?? '—')}</td>
                      <td className="px-2 py-1.5 font-mono">{dataBr(p.etdReal ?? p.etdPrevisto)}</td>
                      <td className="px-2 py-1.5 font-mono">{dataBr(p.etaPrevisto)}</td>
                      <td className="px-2 py-1.5">{[p.freeTimeDias != null ? `${p.freeTimeDias} dias` : null, p.incoterm].filter(Boolean).join(' · ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setLido(null)}>
                Escolher outro
              </Button>
              <Button disabled={!lido.processos.length} loading={importar.isPending} onClick={() => importar.mutate({ processos: lido.processos.map(({ empresaTexto: _e, ...p }) => p) })}>
                Importar {lido.processos.length} processo(s)
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export default function Importacoes({ abaInicial }: { abaInicial?: Aba }) {
  const { user } = useAuth()
  const { data: acesso } = useAcessoImp()
  const [params, setParams] = useSearchParams()
  const aba = (params.get('aba') as Aba) || abaInicial || 'painel'
  const filtro = params.get('filtro') ?? undefined
  const [novo, setNovo] = useState(false)
  const [importar, setImportar] = useState(false)
  const [invoices, setInvoices] = useState(false)
  const [fiscal, setFiscal] = useState(false)
  const irPara = (a: Aba, f?: string) => setParams(f ? { aba: a, filtro: f } : { aba: a })
  const abas: { id: Aba; rotulo: string; icone: typeof Ship }[] = [
    { id: 'painel', rotulo: 'Painel', icone: LayoutDashboard },
    { id: 'quadro', rotulo: 'Quadro', icone: KanbanSquare },
    { id: 'lista', rotulo: 'Lista', icone: List },
    { id: 'guia', rotulo: 'Guia', icone: BookOpen },
    ...(user?.superAdmin || acesso?.operar ? [{ id: 'config' as Aba, rotulo: 'Configuração', icone: Settings }] : []),
  ]
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/30 to-blue-500/10 border border-cyan-500/30 flex items-center justify-center">
            <Ship size={21} className="text-cyan-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-dark-100">Importações 2.0</h1>
            <p className="text-sm text-dark-400">Cada importação do pedido ao estoque: aprovação do dono, PI, pagamentos, embarque, desembaraço e custo de entrada</p>
          </div>
        </div>
        {acesso?.operar && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setImportar(true)}>
              <FileSpreadsheet size={15} className="mr-1 inline" /> Importar planilha de processos
            </Button>
            <Button variant="secondary" onClick={() => setInvoices(true)}>
              <FileSpreadsheet size={15} className="mr-1 inline" /> Importar invoices
            </Button>
            <Button variant="secondary" onClick={() => setFiscal(true)}>
              <FileSpreadsheet size={15} className="mr-1 inline" /> Importar DI / nota fiscal
            </Button>
            <Button onClick={() => setNovo(true)}>
              <Plus size={15} className="mr-1 inline" /> Novo processo
            </Button>
          </div>
        )}
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-dark-700">
        {abas.map(({ id, rotulo, icone: I }) => (
          <button
            key={id}
            type="button"
            onClick={() => irPara(id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px ${aba === id ? 'border-cyan-400 text-cyan-200 font-semibold' : 'border-transparent text-dark-400 hover:text-dark-100'}`}
          >
            <I size={14} /> {rotulo}
          </button>
        ))}
      </div>
      {aba === 'painel' && <Painel irPara={irPara} />}
      {aba === 'quadro' && <Quadro />}
      {aba === 'lista' && <Lista key={filtro} filtroInicial={filtro} />}
      {aba === 'guia' && <GuiaImportacoes />}
      {aba === 'config' && <Configuracao />}
      <NovoProcesso open={novo} onClose={() => setNovo(false)} />
      <ImportarPlanilha open={importar} onClose={() => setImportar(false)} />
      <ImportarInvoices open={invoices} onClose={() => setInvoices(false)} />
      <ImportarFiscal open={fiscal} onClose={() => setFiscal(false)} />
    </div>
  )
}
