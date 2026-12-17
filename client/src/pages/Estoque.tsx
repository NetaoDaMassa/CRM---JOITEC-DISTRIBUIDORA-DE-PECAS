import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Plus, Search, Pencil, Trash2, Link2, Package, Layers, MapPin, History, BookOpen } from 'lucide-react'
import toast from 'react-hot-toast'
import { trpc } from '../lib/trpc'
import { usePersistedState } from '../lib/usePersistedState'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import { Input } from '../components/ui/Input'
import { Badge } from '../components/ui/Badge'
import { formatDateTime } from '../lib/utils'
import { AbaCatalogoItens, AbaPecas, ModalVagaPecas } from './estoque/Pecas'
import { AbaPedidos, AbaRelatorios, FichaMaquina } from './estoque/Movimentacao'
import { CartaoEstante, DetalheEstante, GuiaAlmoxarifado, proximoCodigoEstante } from './estoque/Estantes'
import { FotoProduto } from '../components/FotoProduto'

// three.js é pesado (~600 KB): só baixa quando alguém abre a aba Visão 3D.
const Estoque3D = lazy(() => import('./estoque/Estoque3D'))

type TabKey = 'maquinas' | 'catalogo' | 'pecas' | 'catalogoItens' | 'racks' | 'visao3d' | 'pedidos' | 'relatorios'
// Odin Compressores guarda máquinas; Joitec e Odin Tubos, peças do SAP
// (João, 2026-12-14) — mesmos porta-pallets, vagas, pallets e 3D.
const TABS_MAQUINAS: Partial<Record<TabKey, string>> = { maquinas: 'Máquinas em Estoque', catalogo: 'Catálogo de Modelos', racks: 'Porta-Pallets', visao3d: 'Visão 3D', pedidos: 'Pedidos de mudança', relatorios: 'Relatórios' }
const TABS_PECAS: Partial<Record<TabKey, string>> = { pecas: 'Peças em Estoque', catalogoItens: 'Catálogo de Itens', racks: 'Porta-Pallets e Estantes', visao3d: 'Visão 3D', pedidos: 'Pedidos de mudança', relatorios: 'Relatórios' }
// Odin Compressores com peças também (João, 2026-12-17).
const TABS_MISTO: Partial<Record<TabKey, string>> = { maquinas: 'Máquinas em Estoque', pecas: 'Peças em Estoque', catalogo: 'Catálogo de Modelos', catalogoItens: 'Catálogo de Itens', racks: 'Porta-Pallets e Estantes', visao3d: 'Visão 3D', pedidos: 'Pedidos de mudança', relatorios: 'Relatórios' }

export function useModoEstoque() {
  const { data } = trpc.estoque.modo.useQuery(undefined, { staleTime: 5 * 60_000 })
  return data?.modo ?? null
}
// Guarda peças do SAP (Joitec, Odin Tubos e, junto com as máquinas, Odin Compressores).
export function useComPecas() {
  const { data } = trpc.estoque.modo.useQuery(undefined, { staleTime: 5 * 60_000 })
  return !!data?.comPecas
}

const STATUS_LABELS: Record<string, string> = { estoque: 'Em estoque', reservada: 'Reservada', alocada: 'Alocada', vendida: 'Vendida' }
const STATUS_COLORS: Record<string, string> = {
  estoque: 'text-green-400 bg-green-900/20 border-green-700/40',
  reservada: 'text-amber-400 bg-amber-900/20 border-amber-700/40',
  alocada: 'text-blue-400 bg-blue-900/20 border-blue-700/40',
  vendida: 'text-dark-400 bg-dark-700/50 border-dark-600',
}

export default function Estoque() {
  const [tabSalva, setTab] = usePersistedState<TabKey>('estoque:tab', 'maquinas')
  const [guia, setGuia] = useState(false)
  const modo = useModoEstoque()
  const comPecas = useComPecas()
  const { data: pendentes } = trpc.estoqueMov.contarPendentes.useQuery(undefined, { enabled: !!modo, refetchInterval: 60_000 })
  if (!modo) return <div className="p-6 text-sm text-dark-400">Carregando...</div>
  const TAB_LABELS = modo === 'pecas' ? TABS_PECAS : comPecas ? TABS_MISTO : TABS_MAQUINAS
  const tab: TabKey = TAB_LABELS[tabSalva] ? tabSalva : modo === 'pecas' ? 'pecas' : 'maquinas'

  return (
    <div className="p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="font-heading text-2xl text-dark-50 font-bold">Almoxarifado</h1>
        <button onClick={() => setGuia(true)} className="flex items-center gap-1.5 rounded-lg border border-gold-700/50 px-3 py-1.5 text-sm text-gold-400 hover:bg-gold-900/20"><BookOpen size={15} /> Guia de uso</button>
      </div>
      {guia && <GuiaAlmoxarifado modo={modo} onClose={() => setGuia(false)} />}
      <div className="flex gap-1 border-b border-dark-700 mb-5 overflow-x-auto">
        {(Object.keys(TAB_LABELS) as TabKey[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-2 text-sm whitespace-nowrap border-b-2 transition-colors ${tab === t ? 'border-gold-500 text-gold-400 font-medium' : 'border-transparent text-dark-400 hover:text-dark-200'}`}
          >
            {TAB_LABELS[t]}
            {t === 'pedidos' && !!pendentes && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-dark-900">{pendentes}</span>}
          </button>
        ))}
      </div>
      {tab === 'maquinas' && <AbaMaquinas />}
      {tab === 'catalogo' && <AbaCatalogo />}
      {tab === 'pecas' && <AbaPecas />}
      {tab === 'catalogoItens' && <AbaCatalogoItens />}
      {tab === 'racks' && <AbaRacks />}
      {tab === 'pedidos' && <AbaPedidos />}
      {tab === 'relatorios' && <AbaRelatorios />}
      {tab === 'visao3d' && (
        <Suspense fallback={<p className="text-sm text-dark-400">Carregando a visão 3D...</p>}>
          <Estoque3D />
        </Suspense>
      )}
    </div>
  )
}

// Cadastro antigo tem "380" e "380V" misturados — não repete a unidade.
const comVolt = (v: string) => (/v/i.test(v) ? v : `${v}V`)
const comBar = (p: string) => (/bar/i.test(p) ? p : `${p} bar`)
export const fichaMaquina = (m: { modelo?: string | null; voltagem?: string | null; pressaoBar?: string | null; container?: string | null; quantidade?: number | null }) =>
  [m.modelo, m.voltagem && comVolt(m.voltagem), m.pressaoBar && comBar(m.pressaoBar), m.container && `Container ${m.container}`, m.quantidade != null && `${m.quantidade.toLocaleString('pt-BR')} un.`].filter(Boolean).join(' · ')

const MOV_LABELS: Record<string, string> = { entrada: 'Entrou em', saida: 'Saiu de', reservada: 'Reservada em', desvinculada: 'Liberada em' }


type MaquinaForm = { numeroSerie: string; modelo: string; voltagem: string; pressaoBar: string; porte: Porte; dataEntrada: string; container: string; observacoes: string }
const MAQUINA_VAZIA: MaquinaForm = { numeroSerie: '', modelo: '', voltagem: '', pressaoBar: '', porte: 'medio', dataEntrada: '', container: '', observacoes: '' }

function AbaMaquinas() {
  const [busca, setBusca] = usePersistedState('estoque:maquinas:busca', '')
  const [statusFiltro, setStatusFiltro] = usePersistedState('estoque:maquinas:statusFiltro', '')
  const [modalAberto, setModalAberto] = useState(false)
  const [editando, setEditando] = useState<number | null>(null)
  const [form, setForm] = useState<MaquinaForm>(MAQUINA_VAZIA)
  const [excluindo, setExcluindo] = useState<{ id: number; numeroSerie: string } | null>(null)
  const [vendoHistorico, setVendoHistorico] = useState<{ id: number; numeroSerie: string } | null>(null)

  const utils = trpc.useUtils()
  const { data: maquinas, isLoading } = trpc.estoque.listarMaquinas.useQuery({ q: busca || undefined, status: statusFiltro || undefined })

  const criarMut = trpc.estoque.criarMaquina.useMutation({ onSuccess: () => { toast.success('Máquina cadastrada'); fechar(); utils.estoque.listarMaquinas.invalidate() }, onError: (e) => toast.error(e.message) })
  const atualizarMut = trpc.estoque.atualizarMaquina.useMutation({ onSuccess: () => { toast.success('Salvo'); fechar(); utils.estoque.listarMaquinas.invalidate() }, onError: (e) => toast.error(e.message) })
  const excluirMut = trpc.estoque.excluirMaquina.useMutation({ onSuccess: () => { toast.success('Removida'); setExcluindo(null); utils.estoque.listarMaquinas.invalidate() }, onError: (e) => toast.error(e.message) })

  function fechar() { setModalAberto(false); setEditando(null); setForm(MAQUINA_VAZIA) }
  function abrirEdicao(m: NonNullable<typeof maquinas>[number]) {
    setEditando(m.id)
    setForm({ numeroSerie: m.numeroSerie, modelo: m.modelo ?? '', voltagem: m.voltagem ?? '', pressaoBar: m.pressaoBar ?? '', porte: m.porte as Porte, dataEntrada: m.dataEntrada ?? '', container: m.container ?? '', observacoes: m.observacoes ?? '' })
    setModalAberto(true)
  }
  function salvar() {
    if (!form.numeroSerie.trim()) return
    if (editando) atualizarMut.mutate({ id: editando, ...form })
    else criarMut.mutate(form)
  }

  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <div className="flex gap-2">
          <Input icon={<Search size={14} />} placeholder="Buscar por série, modelo ou container..." value={busca} onChange={(e) => setBusca(e.target.value)} className="w-64" />
          <Select value={statusFiltro} onChange={(e) => setStatusFiltro(e.target.value)} placeholder="Todos os status" options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))} className="w-44" />
        </div>
        <Button size="sm" onClick={() => setModalAberto(true)}><Plus size={14} className="mr-1" /> Nova Máquina</Button>
      </div>

      {isLoading ? (
        <p className="text-dark-400 text-sm">Carregando...</p>
      ) : (
        <div className="space-y-2">
          {(maquinas ?? []).map((m) => (
            <div key={m.id} className="flex items-center justify-between p-3 rounded-lg border border-dark-600 bg-dark-800 text-sm">
              <div className="flex items-start gap-3 min-w-0">
              <FotoProduto codigo={codigoFotoModelo(m.modelo)} nome={m.modelo || m.numeroSerie} foto={m.foto ?? null} tamanho="h-10 w-10" />
              <div>
                <button onClick={() => setVendoHistorico({ id: m.id, numeroSerie: m.numeroSerie })} className="text-dark-100 font-medium hover:text-gold-400">{m.numeroSerie}</button>
                <span className="text-dark-500 ml-2">{m.modelo}</span>
                {m.voltagem && <span className="text-dark-500 ml-2">· {comVolt(m.voltagem)}</span>}
                {m.pressaoBar && <span className="text-dark-500 ml-2">· {comBar(m.pressaoBar)}</span>}
                {m.container && <span className="text-dark-500 ml-2">· Container {m.container}</span>}
                {m.ordem && <span className="text-dark-500 ml-2">· Pedido #{m.ordem.id}</span>}
                {m.vaga && (
                  <span className="flex items-center gap-1 text-dark-500 text-xs mt-0.5">
                    <MapPin size={11} /> <b className="text-dark-300">{m.local}</b> · Porta-palete {m.vaga.portaPallet.codigo} · Andar {m.vaga.andar} · Vaga {String(m.vaga.posicao).padStart(2, '0')}{m.pallet ? ` · Palete ${String(m.pallet).padStart(2, '0')}` : ' · vaga inteira'}
                  </span>
                )}
              </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={STATUS_COLORS[m.status]}>{STATUS_LABELS[m.status]}</Badge>
                <button onClick={() => setVendoHistorico({ id: m.id, numeroSerie: m.numeroSerie })} title="Ficha: onde está, histórico e pedido de mudança" className="text-dark-400 hover:text-gold-400"><History size={14} /></button>
                <button onClick={() => abrirEdicao(m)} className="text-dark-400 hover:text-gold-400"><Pencil size={14} /></button>
                <button onClick={() => setExcluindo({ id: m.id, numeroSerie: m.numeroSerie })} className="text-dark-400 hover:text-red-400"><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {(!maquinas || maquinas.length === 0) && <p className="text-dark-500 text-sm">Nenhuma máquina encontrada</p>}
        </div>
      )}

      <Modal open={modalAberto} onClose={fechar} title={editando ? 'Editar Máquina' : 'Nova Máquina'} size="md">
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Número de série" value={form.numeroSerie} onChange={(e) => setForm({ ...form, numeroSerie: e.target.value })} />
            <Input label="Modelo" value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value })} />
            <Input label="Voltagem" value={form.voltagem} onChange={(e) => setForm({ ...form, voltagem: e.target.value })} />
            <Input label="Pressão (bar)" value={form.pressaoBar} onChange={(e) => setForm({ ...form, pressaoBar: e.target.value })} />
            <Select label="Porte" value={form.porte} onChange={(e) => setForm({ ...form, porte: e.target.value as Porte })} options={PORTES} />
            <Input label="Container de origem" value={form.container} onChange={(e) => setForm({ ...form, container: e.target.value })} />
            <Input label="Data de entrada" type="date" value={form.dataEntrada} onChange={(e) => setForm({ ...form, dataEntrada: e.target.value })} />
          </div>
          <Input label="Observações" value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
          <Button className="w-full" disabled={!form.numeroSerie.trim()} loading={criarMut.isPending || atualizarMut.isPending} onClick={salvar}>{editando ? 'Salvar' : 'Cadastrar'}</Button>
        </div>
      </Modal>

      {vendoHistorico && <FichaMaquina id={vendoHistorico.id} onClose={() => setVendoHistorico(null)} />}

      <Modal open={!!excluindo} onClose={() => setExcluindo(null)} title="Remover máquina" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-dark-300">Remover a máquina "{excluindo?.numeroSerie}" do estoque?</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setExcluindo(null)}>Cancelar</Button>
            <Button variant="danger" className="flex-1" loading={excluirMut.isPending} onClick={() => excluindo && excluirMut.mutate({ id: excluindo.id })}>Remover</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

type CatalogoForm = { categoria: string; linha: string; modelo: string; especificacoes: string; porPallet: string }
const CATALOGO_VAZIO: CatalogoForm = { categoria: '', linha: '', modelo: '', especificacoes: '', porPallet: '1' }

function AbaCatalogo() {
  const [busca, setBusca] = usePersistedState('estoque:catalogo:busca', '')
  const [modalAberto, setModalAberto] = useState(false)
  const [editando, setEditando] = useState<number | null>(null)
  const [form, setForm] = useState<CatalogoForm>(CATALOGO_VAZIO)
  const [excluindo, setExcluindo] = useState<{ id: number; modelo: string } | null>(null)

  const utils = trpc.useUtils()
  const { data: catalogo, isLoading } = trpc.estoque.listarCatalogo.useQuery({ q: busca || undefined })

  const criarMut = trpc.estoque.criarCatalogo.useMutation({ onSuccess: () => { toast.success('Modelo cadastrado'); fechar(); utils.estoque.listarCatalogo.invalidate() }, onError: (e) => toast.error(e.message) })
  const atualizarMut = trpc.estoque.atualizarCatalogo.useMutation({ onSuccess: () => { toast.success('Salvo'); fechar(); utils.estoque.listarCatalogo.invalidate() }, onError: (e) => toast.error(e.message) })
  const excluirMut = trpc.estoque.excluirCatalogo.useMutation({ onSuccess: () => { toast.success('Removido'); setExcluindo(null); utils.estoque.listarCatalogo.invalidate() }, onError: (e) => toast.error(e.message) })

  function fechar() { setModalAberto(false); setEditando(null); setForm(CATALOGO_VAZIO) }
  function abrirEdicao(c: NonNullable<typeof catalogo>[number]) {
    setEditando(c.id)
    setForm({ categoria: c.categoria, linha: c.linha ?? '', modelo: c.modelo, especificacoes: c.especificacoes ?? '', porPallet: String(c.porPallet ?? 1) })
    setModalAberto(true)
  }
  function salvar() {
    if (!form.categoria.trim() || !form.modelo.trim()) return
    const dados = { ...form, porPallet: Math.max(1, Math.min(50, Math.round(Number(form.porPallet) || 1))) }
    if (editando) atualizarMut.mutate({ id: editando, ...dados })
    else criarMut.mutate(dados)
  }

  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <Input icon={<Search size={14} />} placeholder="Buscar modelo ou categoria..." value={busca} onChange={(e) => setBusca(e.target.value)} className="w-72" />
        <Button size="sm" onClick={() => setModalAberto(true)}><Plus size={14} className="mr-1" /> Novo Modelo</Button>
      </div>

      {isLoading ? (
        <p className="text-dark-400 text-sm">Carregando...</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(catalogo ?? []).map((c) => (
            <div key={c.id} className="bg-dark-800 border border-dark-600 rounded-xl p-4">
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <h3 className="text-sm font-semibold text-dark-100">{c.modelo}</h3>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => abrirEdicao(c)} className="text-dark-400 hover:text-gold-400"><Pencil size={14} /></button>
                  <button onClick={() => setExcluindo({ id: c.id, modelo: c.modelo })} className="text-dark-400 hover:text-red-400"><Trash2 size={14} /></button>
                </div>
              </div>
              <div className="text-xs text-dark-400">{c.categoria}{c.linha ? ` · ${c.linha}` : ''}</div>
              {c.especificacoes && <div className="text-xs text-dark-500 mt-1.5">{c.especificacoes}</div>}
              
            </div>
          ))}
          {(!catalogo || catalogo.length === 0) && <p className="text-dark-500 text-sm col-span-full">Nenhum modelo encontrado</p>}
        </div>
      )}

      <Modal open={modalAberto} onClose={fechar} title={editando ? 'Editar Modelo' : 'Novo Modelo'} size="md">
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Categoria" value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} placeholder="ex: Compressor" />
            <Input label="Linha" value={form.linha} onChange={(e) => setForm({ ...form, linha: e.target.value })} placeholder="ex: Premium (VSD)" />
          </div>
          <Input label="Modelo" value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value })} />
          <Input label="Especificações" value={form.especificacoes} onChange={(e) => setForm({ ...form, especificacoes: e.target.value })} />
          
          <p className="text-xs text-dark-500 -mt-2">Cada vaga tem 2 pallets. Ex.: SEC30 = 3 (cabem 6 na vaga). Máquina grande ocupa a vaga inteira.</p>
          <Button className="w-full" disabled={!form.categoria.trim() || !form.modelo.trim()} loading={criarMut.isPending || atualizarMut.isPending} onClick={salvar}>{editando ? 'Salvar' : 'Cadastrar'}</Button>
        </div>
      </Modal>

      <Modal open={!!excluindo} onClose={() => setExcluindo(null)} title="Remover modelo" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-dark-300">Remover o modelo "{excluindo?.modelo}" do catálogo?</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setExcluindo(null)}>Cancelar</Button>
            <Button variant="danger" className="flex-1" loading={excluirMut.isPending} onClick={() => excluindo && excluirMut.mutate({ id: excluindo.id })}>Remover</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

export type MaquinaNaVaga = {
  id: number; numeroSerie: string; modelo: string | null; voltagem: string | null; pressaoBar: string | null; container: string | null; porte: string
  // Peça (porte 'peca'): id de verdade da posição — no porta-pallet misto
  // (Odin Compressores) o `id` dela vem negativo.
  pecaId?: number | null
  dataEntrada?: string | null; createdAt?: string
  // Pallet da vaga (1 ou 2; grande = null) e quantas do modelo cabem num pallet.
  pallet?: number | null; porPallet?: number
  // Peças (Joitec/Odin Tubos): numeroSerie = código do item, modelo = descrição.
  quantidade?: number | null; observacoes?: string | null
  // Foto do item (Joitec/Tubos) ou do modelo da máquina (Odin, fichas da proposta).
  foto?: string | null
  ordem: { id: number; stage: string; status: string; cliente: { razaoSocial: string } | null } | null
}
export type Vaga = { id: number; andar: number; posicao: number; capacidade: number; maquinas: MaquinaNaVaga[]; minimo?: number | null; itemMinimo?: string | null }
export type Rack = { id: number; codigo: string; andaresCount: number; observacoes: string | null; tipo?: string | null; vagas: Vaga[] }

// Estante de prateleira (João, 2026-12-16): cada vaga é uma caixa
// (andar = nível, posição = caixa), código E01-3-C04, sem pallets.
export const ehEstante = (tipo: string | null | undefined) => tipo === 'estante'
// Quanto do item do mínimo tem na caixa (null = sem mínimo).
export function faltaNaCaixa(v: Vaga): { atual: number; minimo: number; item: string } | null {
  if (v.minimo == null || !v.itemMinimo) return null
  const doItem = v.maquinas.filter((m) => m.numeroSerie === v.itemMinimo)
  if (doItem.some((m) => m.quantidade == null)) return null
  const atual = Math.round(doItem.reduce((s, m) => s + (m.quantidade ?? 0), 0) * 1000) / 1000
  return atual < v.minimo ? { atual, minimo: v.minimo, item: v.itemMinimo } : null
}

// Portes (João, 2026-12-14): grande = vaga inteira (os 2 paletes);
// média = 1 palete; pequena (secadores...) = quantas couberem no palete,
// sem limite fixo. Peças (Joitec/Odin Tubos) seguem 1/porPallet do Catálogo.
export const PORTES = [
  { value: 'pequeno', label: 'Pequena — agrupa várias no mesmo palete (secadores...)' },
  { value: 'medio', label: 'Média — ocupa 1 palete' },
  { value: 'grande', label: 'Grande — ocupa a vaga inteira (os 2 paletes)' },
]
export type Porte = 'pequeno' | 'medio' | 'grande'
export const PORTE_CURTO: Record<string, string> = { pequeno: 'Pequena', medio: 'Média', grande: 'Grande' }

// Quanto de cada palete está ocupado fisicamente (0 a 1): grande enche
// todos; média e palete com pequenas contam como palete usado; peça usa
// 1/porPallet. Serve pra contagem/cores — se cabe mais é cabeNoPalete().
export function usoPallets(v: Vaga, ignorar?: number): number[] {
  const uso = Array.from({ length: v.capacidade }, () => 0)
  for (const m of v.maquinas) {
    if (m.id === ignorar) continue
    if (m.porte === 'grande') { uso.fill(1); continue }
    const i = indicePallet(m, v)
    uso[i] = m.porte === 'peca' ? uso[i] + 1 / Math.max(m.porPallet ?? 1, 1) : 1
  }
  return uso
}
export const indicePallet = (m: MaquinaNaVaga, v: Vaga) => Math.min(Math.max((m.pallet ?? 1) - 1, 0), v.capacidade - 1)
export const EPS = 1e-6
// Paletes usados (pode ser fração nas peças, ex.: 1,67 de 2).
export function ocupacaoVaga(v: Vaga) {
  return usoPallets(v).reduce((s, u) => s + Math.min(u, 1), 0)
}
export function vagaCheia(v: Vaga) {
  return usoPallets(v).every((u) => u >= 1 - EPS)
}
// Máquina de porte `porte` cabe no palete i (0-based)? Mesma regra do
// servidor (lib/estoqueVagas.ts definirVaga).
export function cabeNoPalete(v: Vaga, i: number, porte: Porte, ignorar?: number): boolean {
  const outras = v.maquinas.filter((m) => m.id !== ignorar)
  if (porte === 'grande') return outras.length === 0
  if (outras.some((m) => m.porte === 'grande')) return false
  const nele = outras.filter((m) => indicePallet(m, v) === i)
  return porte === 'medio' ? nele.length === 0 : nele.every((m) => m.porte === 'pequeno')
}
// Código curto: A-1-01-P1 (porta-palete, andar, vaga, palete).
// Chave da foto do MODELO de máquina (Odin) em item_fotos — igual ao servidor.
export const codigoFotoModelo = (modelo: string | null | undefined) => {
  const m = (modelo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return m ? `MODELO-${m}` : null
}

// Título da vaga: porta-pallet do SAP (PP01) no formato do SAP, o resto como sempre.
export function tituloVaga(rack: string, andar: number, vaga: number, tipo?: string | null) {
  if (ehEstante(tipo)) return `${codigoLocal(rack, andar, vaga, null, tipo)} · Estante ${rack} · Nível ${andar} · Caixa ${String(vaga).padStart(2, '0')}`
  return /^PP\d+$/.test(rack) ? codigoLocal(rack, andar, vaga) : `${rack} · Andar ${andar} · Vaga ${vaga}`
}

export function codigoLocal(rack: string, andar: number, vaga: number, pallet?: number | null, tipo?: string | null) {
  if (ehEstante(tipo)) return `${rack}-${andar}-C${String(vaga).padStart(2, '0')}`
  // Porta-pallet do SAP (Joitec): PP01-01-01 = porta-pallet, posição, altura.
  if (/^PP\d+$/.test(rack)) return `${rack}-${String(vaga).padStart(2, '0')}-${String(andar).padStart(2, '0')}${pallet ? `-P${pallet}` : ''}`
  return `${rack}-${andar}-${String(vaga).padStart(2, '0')}${pallet ? `-P${pallet}` : ''}`
}
// "P1: 3 itens · P2: livre" — o que tem em cada palete.
export function resumoPallets(v: Vaga): string {
  if (v.maquinas.some((m) => m.porte === 'grande')) return 'Máquina grande (vaga inteira)'
  const uso = usoPallets(v)
  return uso
    .map((u, i) => {
      const nele = v.maquinas.filter((m) => indicePallet(m, v) === i)
      if (nele.length === 0) return `P${i + 1}: livre`
      if (nele.some((m) => m.porte === 'peca')) {
        const k = nele[0].porPallet ?? 1
        return `P${i + 1}: ${nele.every((m) => (m.porPallet ?? 1) === k) ? `${nele.length}/${k}` : `${Math.round(u * 100)}%`}`
      }
      if (nele.some((m) => m.porte === 'medio')) return `P${i + 1}: máquina média`
      return `P${i + 1}: ${nele.length} ${nele.length === 1 ? 'item' : 'itens'}`
    })
    .join(' · ')
}

// Vinculada a pedido de venda (não cancelado), mas ainda na vaga.
export const reservada = (m: MaquinaNaVaga) => !!m.ordem && m.ordem.status !== 'cancelado'

type SituacaoVaga = 'disponivel' | 'ocupada' | 'reservada'
const SITUACAO_VAGA: Record<SituacaoVaga, { label: string; caixa: string; texto: string }> = {
  disponivel: { label: 'Disponível', caixa: 'border-green-700/60 bg-green-900/20', texto: 'text-green-400' },
  ocupada: { label: 'Ocupada', caixa: 'border-red-700/60 bg-red-900/20', texto: 'text-red-400' },
  reservada: { label: 'Reservada', caixa: 'border-amber-700/60 bg-amber-900/20', texto: 'text-amber-400' },
}
export function situacaoVaga(v: Vaga): SituacaoVaga {
  if (v.maquinas.length === 0) return 'disponivel'
  return v.maquinas.every(reservada) ? 'reservada' : 'ocupada'
}

// Vaga aberta: o que tem nela + busca nas Máquinas em Estoque pra pôr outra
// (nada de digitar série/modelo de novo — João, 2026-12-11).
export function ModalVaga(props: { vaga: Vaga; rackCodigo: string; rackTipo?: string | null; onClose: () => void }) {
  const modo = useModoEstoque()
  const comPecas = useComPecas()
  const [aba, setAba] = useState<'maquinas' | 'pecas'>(() => (props.vaga.maquinas.some((m) => m.porte === 'peca') && !props.vaga.maquinas.some((m) => m.porte !== 'peca') ? 'pecas' : 'maquinas'))
  if (modo === 'pecas' || ehEstante(props.rackTipo)) return <ModalVagaPecas {...props} />
  if (!comPecas) return <ModalVagaMaquinas {...props} />
  // Porta-pallet com máquinas e peças (Odin Compressores): escolhe o que guardar.
  const topo = (
    <div className="flex gap-1 rounded-lg bg-dark-800 p-1">
      {([['maquinas', 'Máquinas'], ['pecas', 'Peças do SAP']] as const).map(([v, l]) => (
        <button key={v} onClick={() => setAba(v)} className={`flex-1 rounded-md px-2 py-1.5 text-sm ${aba === v ? 'bg-dark-600 text-dark-50 font-medium' : 'text-dark-400 hover:text-dark-200'}`}>{l}</button>
      ))}
    </div>
  )
  return aba === 'pecas' ? <ModalVagaPecas {...props} topo={topo} /> : <ModalVagaMaquinas {...props} topo={topo} />
}

function ModalVagaMaquinas({ vaga, rackCodigo, onClose, topo }: { vaga: Vaga; rackCodigo: string; onClose: () => void; topo?: ReactNode }) {
  // Palete onde está adicionando (1, 2...) — null = só olhando a vaga.
  const [adicionandoEm, setAdicionandoEm] = useState<number | null>(null)
  const [busca, setBusca] = useState('')
  const [escolhida, setEscolhida] = useState<number | null>(null)
  const [porte, setPorte] = useState<Porte>('pequeno')
  const utils = trpc.useUtils()
  const temGrande = vaga.maquinas.some((m) => m.porte === 'grande')
  const { data: maquinas, isLoading } = trpc.estoque.listarMaquinas.useQuery({}, { enabled: adicionandoEm != null })

  const termo = busca.trim().toLowerCase()
  const opcoes = (maquinas ?? [])
    .filter((m) => m.status !== 'vendida' && m.vagaId !== vaga.id)
    // Já embarcada não volta pra prateleira.
    .filter((m) => !m.ordem || m.ordem.status === 'cancelado' || !['rastreio', 'qualidade', 'pos_venda', 'concluido'].includes(m.ordem.stage))
    .filter((m) => !termo || [m.numeroSerie, m.modelo, m.container].some((t) => t?.toLowerCase().includes(termo)))
    .sort((a, b) => Number(a.vagaId != null) - Number(b.vagaId != null))
  const maquina = (maquinas ?? []).find((m) => m.id === escolhida) ?? null
  const cabe = adicionandoEm != null && cabeNoPalete(vaga, adicionandoEm - 1, porte, maquina?.id)

  const alocarMut = trpc.estoque.alocarVaga.useMutation({
    onSuccess: (_r, v) => {
      toast.success(v.vagaId ? 'Produto adicionado ao palete' : 'Produto tirado da vaga')
      // Continua aberto no mesmo palete pra já adicionar o próximo.
      setEscolhida(null); setBusca('')
      if (v.vagaId && v.porte === 'grande') setAdicionandoEm(null)
      utils.estoque.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })

  const [fichaId, setFichaId] = useState<number | null>(null)
  const linhaProduto = (m: MaquinaNaVaga, n: number) => m.porte === 'peca' ? (
    <div key={m.id} className="flex items-center gap-2 rounded-lg border border-dashed border-dark-600 p-2 text-xs text-dark-400">
      <Package size={13} className="shrink-0 text-sky-400" />
      <span className="min-w-0 flex-1 truncate">Peça {m.numeroSerie}{m.modelo ? ` · ${m.modelo}` : ''}{m.quantidade != null ? ` · ${m.quantidade.toLocaleString('pt-BR')} un.` : ''}</span>
      <span className="shrink-0 text-dark-500">aba Peças do SAP</span>
    </div>
  ) : (
    <div key={m.id} className="flex items-start justify-between gap-2 rounded-lg border border-dark-600 bg-dark-800/60 p-2 text-sm">
      <FotoProduto codigo={codigoFotoModelo(m.modelo)} nome={m.modelo || m.numeroSerie} foto={m.foto ?? null} tamanho="h-12 w-12" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] text-dark-500">Item {n} · {PORTE_CURTO[m.porte] ?? m.porte}</p>
        <p className="font-medium text-dark-100 truncate">{m.modelo || '—'}</p>
        <p className="text-xs text-dark-400">Série: <button onClick={() => setFichaId(m.id)} className="hover:text-gold-400 underline decoration-dotted">{m.numeroSerie}</button></p>
        {reservada(m) && <p className="text-xs text-amber-400 mt-0.5">Reservada — Pedido #{m.ordem!.id}{m.ordem!.cliente ? ` · ${m.ordem!.cliente.razaoSocial}` : ''}</p>}
      </div>
      <Button size="sm" variant="secondary" loading={alocarMut.isPending && alocarMut.variables?.id === m.id} onClick={() => alocarMut.mutate({ id: m.id, vagaId: null })}>Tirar</Button>
    </div>
  )

  const paletes = Array.from({ length: vaga.capacidade }, (_, i) => i + 1)
  return (
    <Modal open onClose={onClose} title={`${codigoLocal(rackCodigo, vaga.andar, vaga.posicao)} · Porta-palete ${rackCodigo} · Andar ${vaga.andar} · Vaga ${String(vaga.posicao).padStart(2, '0')}`} size="lg">
      <div className="p-5 space-y-4 overflow-y-auto">
        {topo}
        {temGrande ? (
          <div className="rounded-xl border border-dark-600 p-3 space-y-2">
            <p className="text-sm font-semibold text-dark-100">{codigoLocal(rackCodigo, vaga.andar, vaga.posicao)} · Vaga inteira (os {vaga.capacidade} paletes)</p>
            {vaga.maquinas.map((m, i) => linhaProduto(m, i + 1))}
          </div>
        ) : (
          <div className={`grid gap-3 ${vaga.capacidade > 1 ? 'sm:grid-cols-2' : ''}`}>
            {paletes.map((p) => {
              const nele = vaga.maquinas.filter((m) => indicePallet(m, vaga) === p - 1)
              const temMedia = nele.some((m) => m.porte === 'medio')
              const comPeca = nele.some((m) => m.porte === 'peca')
              const ativo = adicionandoEm === p
              return (
                <div key={p} className={`rounded-xl border p-3 space-y-2 ${ativo ? 'border-gold-500' : 'border-dark-600'}`}>
                  <div className="flex items-baseline justify-between">
                    <p className="text-sm font-semibold text-dark-100">Palete {String(p).padStart(2, '0')} <span className="text-dark-500 font-normal">· {codigoLocal(rackCodigo, vaga.andar, vaga.posicao, p)}</span></p>
                    <span className="text-[11px] text-dark-400">{nele.length === 0 ? 'livre' : comPeca ? 'palete de peças' : temMedia ? 'máquina média' : `${nele.length} ${nele.length === 1 ? 'item' : 'itens'}`}</span>
                  </div>
                  {nele.map((m, i) => linhaProduto(m, i + 1))}
                  {!temMedia && !comPeca && !ativo && (
                    <button onClick={() => { setAdicionandoEm(p); setEscolhida(null); setBusca('') }} className="w-full rounded-lg border border-dashed border-dark-500 py-2 text-sm text-gold-400 hover:border-gold-500 hover:bg-gold-900/10">
                      <Plus size={13} className="inline -mt-0.5 mr-1" />Adicionar produto
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {vaga.maquinas.length === 0 && <p className="text-xs text-dark-500">Vaga livre. Máquina grande ocupa os {vaga.capacidade} paletes — adicione em qualquer palete e escolha "Grande".</p>}

        {adicionandoEm != null && (
          <div className="rounded-xl border border-gold-700/50 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-gold-300">Adicionar no Palete {String(adicionandoEm).padStart(2, '0')} ({codigoLocal(rackCodigo, vaga.andar, vaga.posicao, adicionandoEm)})</p>
              <button onClick={() => { setAdicionandoEm(null); setEscolhida(null) }} className="text-xs text-dark-400 hover:text-dark-200">Fechar</button>
            </div>
            {maquina ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-dark-600 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="font-semibold text-dark-100">{maquina.modelo || '—'} · Série {maquina.numeroSerie}</p>
                    <button onClick={() => setEscolhida(null)} className="text-xs text-gold-400 hover:text-gold-300">Trocar</button>
                  </div>
                  <div className="grid grid-cols-3 gap-x-3 gap-y-1.5 text-sm">
                    {([['Voltagem', maquina.voltagem], ['Pressão (bar)', maquina.pressaoBar], ['Container', maquina.container]] as const).map(([rotulo, valor]) => (
                      <div key={rotulo}>
                        <p className="text-[11px] text-dark-500">{rotulo}</p>
                        <p className="text-dark-200">{valor || '—'}</p>
                      </div>
                    ))}
                  </div>
                  {maquina.vaga && <p className="text-xs text-amber-400 mt-2">Hoje está em {maquina.local ?? maquina.vaga.portaPallet.codigo} — vai mudar para cá.</p>}
                </div>
                <Select label="Porte" value={porte} onChange={(e) => setPorte(e.target.value as Porte)} options={PORTES} />
                <Button
                  className="w-full"
                  disabled={!cabe}
                  loading={alocarMut.isPending}
                  onClick={() => alocarMut.mutate({ id: maquina.id, vagaId: vaga.id, porte, pallet: porte === 'grande' ? null : adicionandoEm })}
                >
                  {cabe
                    ? porte === 'grande' ? 'Guardar ocupando a vaga inteira' : `Adicionar ao Palete ${String(adicionandoEm).padStart(2, '0')}`
                    : porte === 'grande' ? 'Máquina grande precisa da vaga vazia' : porte === 'medio' ? 'Máquina média precisa do palete vazio' : 'Palete ocupado por máquina média'}
                </Button>
              </div>
            ) : (
              <div>
                <Input icon={<Search size={14} />} autoFocus placeholder="Buscar nas Máquinas em Estoque: série, modelo ou container..." value={busca} onChange={(e) => setBusca(e.target.value)} />
                <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-dark-600 divide-y divide-dark-700">
                  {isLoading && <p className="px-3 py-2 text-xs text-dark-500">Carregando...</p>}
                  {opcoes.slice(0, 50).map((m) => (
                    <button key={m.id} onClick={() => { setEscolhida(m.id); setPorte(m.porte as Porte) }} className="w-full text-left px-3 py-2 text-sm hover:bg-dark-700">
                      <span className="font-medium text-dark-100">{m.modelo || '—'}</span> <span className="text-dark-400">· Série {m.numeroSerie}</span>
                      <span className="block text-xs text-dark-500">{PORTE_CURTO[m.porte] ?? m.porte}{fichaMaquina(m) ? ` · ${fichaMaquina(m)}` : ''}</span>
                      {m.vaga && <span className="block text-xs text-amber-400">Já está em {m.local ?? m.vaga.portaPallet.codigo}</span>}
                    </button>
                  ))}
                  {!isLoading && opcoes.length === 0 && <p className="px-3 py-2 text-xs text-dark-500">Nenhuma máquina encontrada. Cadastre primeiro na aba Máquinas em Estoque.</p>}
                </div>
                {opcoes.length > 50 && <p className="text-xs text-dark-500 mt-1">Mostrando 50 de {opcoes.length} — digite a série pra achar mais rápido.</p>}
              </div>
            )}
          </div>
        )}
      </div>
      {fichaId != null && <FichaMaquina id={fichaId} onClose={() => setFichaId(null)} />}
    </Modal>
  )
}

function AbaRacks() {
  const [modalAberto, setModalAberto] = useState(false)
  const [editandoRack, setEditandoRack] = useState<Rack | null>(null)
  const [codigo, setCodigo] = useState('')
  const [andares, setAndares] = useState('1')
  const [observacoesRack, setObservacoesRack] = useState('')
  const [excluindoRack, setExcluindoRack] = useState<Rack | null>(null)
  const [selecionadoId, setSelecionadoId] = useState<number | null>(null)
  const [qtdVaga, setQtdVaga] = useState<Record<number, string>>({})
  const [excluindoVaga, setExcluindoVaga] = useState<Vaga | null>(null)
  const [vagaAbertaId, setVagaAbertaId] = useState<number | null>(null)
  // Estantes (João, 2026-12-16) — só pra quem guarda peças.
  const modoEmpresa = useModoEstoque()
  const modo = useComPecas() ? 'pecas' : modoEmpresa
  const [filtroTipo, setFiltroTipo] = usePersistedState<'todos' | 'porta_pallet' | 'estante'>('estoque:racks:tipo', 'todos')
  const [tipoNovo, setTipoNovo] = useState<'porta_pallet' | 'estante'>('porta_pallet')
  const [caixasPorNivel, setCaixasPorNivel] = useState('6')

  const utils = trpc.useUtils()
  const { data: racksTodos, isLoading } = trpc.estoque.listarRacks.useQuery()
  const racks = modo === 'pecas' ? (racksTodos ?? []).filter((r) => filtroTipo === 'todos' || (r.tipo ?? 'porta_pallet') === filtroTipo) : racksTodos
  const selecionado = (racksTodos ?? []).find((r) => r.id === selecionadoId) ?? null

  const vagaAberta = selecionado?.vagas.find((v) => v.id === vagaAbertaId) ?? null

  function invalidar() { utils.estoque.listarRacks.invalidate(); utils.estoque.listarMaquinas.invalidate() }

  const criarMut = trpc.estoque.criarRack.useMutation({
    onSuccess: () => { toast.success('Porta-pallet criado'); fecharModalRack(); invalidar() },
    onError: (e) => toast.error(e.message),
  })
  const atualizarMut = trpc.estoque.atualizarRack.useMutation({
    onSuccess: () => { toast.success('Salvo'); fecharModalRack(); invalidar() },
    onError: (e) => toast.error(e.message),
  })
  const excluirRackMut = trpc.estoque.excluirRack.useMutation({
    onSuccess: () => { toast.success('Porta-pallet excluído'); setExcluindoRack(null); if (selecionadoId === excluindoRack?.id) setSelecionadoId(null); invalidar() },
    onError: (e) => toast.error(e.message),
  })
  const criarVagasMut = trpc.estoque.criarVagas.useMutation({
    onSuccess: () => { toast.success('Vaga(s) adicionada(s)'); invalidar() },
    onError: (e) => toast.error(e.message),
  })
  const excluirVagaMut = trpc.estoque.excluirVaga.useMutation({
    onSuccess: () => { toast.success('Vaga excluída'); setExcluindoVaga(null); invalidar() },
    onError: (e) => toast.error(e.message),
  })
  function fecharModalRack() { setModalAberto(false); setEditandoRack(null); setCodigo(''); setAndares('1'); setObservacoesRack(''); setTipoNovo('porta_pallet'); setCaixasPorNivel('6') }
  function abrirEdicaoRack(r: Rack) { setEditandoRack(r); setCodigo(r.codigo); setAndares(String(r.andaresCount)); setObservacoesRack(r.observacoes ?? ''); setModalAberto(true) }
  function salvarRack() {
    if (!codigo.trim()) return
    if (editandoRack) atualizarMut.mutate({ id: editandoRack.id, codigo, andaresCount: Number(andares) || 1, observacoes: observacoesRack || undefined })
    else criarMut.mutate({ codigo: codigo.trim(), andaresCount: Number(andares) || 1, observacoes: observacoesRack || undefined, tipo: tipoNovo, caixasPorNivel: tipoNovo === 'estante' ? Math.max(1, Math.min(60, Number(caixasPorNivel) || 1)) : undefined })
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-1 space-y-3">
        {modo === 'pecas' ? (
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" onClick={() => { setTipoNovo('porta_pallet'); setModalAberto(true) }}><Plus size={14} className="mr-1" /> Porta-pallet</Button>
            <Button size="sm" onClick={() => { setTipoNovo('estante'); setCodigo(proximoCodigoEstante(racksTodos ?? [])); setAndares('5'); setModalAberto(true) }}><Plus size={14} className="mr-1" /> Estante</Button>
          </div>
        ) : (
          <Button size="sm" className="w-full" onClick={() => setModalAberto(true)}><Plus size={14} className="mr-1" /> Novo Porta-Pallet</Button>
        )}
        {modo === 'pecas' && (
          <div className="flex gap-1 rounded-lg bg-dark-800 p-1">
            {([['todos', 'Todos'], ['porta_pallet', 'Porta-pallets'], ['estante', 'Estantes']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setFiltroTipo(v)} className={`flex-1 rounded-md px-2 py-1.5 text-xs ${filtroTipo === v ? 'bg-dark-600 text-dark-50' : 'text-dark-400 hover:text-dark-200'}`}>{l}</button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {(racks ?? []).map((r) => {
            if (ehEstante(r.tipo)) return <CartaoEstante key={r.id} rack={r as Rack} selecionado={selecionadoId === r.id} onClick={() => setSelecionadoId(r.id)} />
            const isSelected = selecionadoId === r.id
            const totalCap = r.vagas.reduce((s, v) => s + v.capacidade, 0)
            const totalOcup = r.vagas.reduce((s, v) => s + ocupacaoVaga(v), 0)
            const cheio = r.vagas.length > 0 && r.vagas.every(vagaCheia)
            return (
              <button
                key={r.id}
                onClick={() => setSelecionadoId(r.id)}
                className={`text-left bg-dark-800 border rounded-xl p-3 transition-colors ${isSelected ? 'border-gold-500 ring-1 ring-gold-500/50' : 'border-dark-600 hover:border-dark-500'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-dark-100"><Link2 size={12} className="text-dark-500" />{r.codigo}</span>
                  {cheio && <span className="text-[10px] font-bold text-red-400">CHEIO</span>}
                </div>
                <p className="text-xs text-dark-400 mt-1">{r.andaresCount} andar(es)</p>
                <p className="text-xs text-dark-400">{Math.round(totalOcup * 10) / 10}/{totalCap} pallets · {r.vagas.length} vaga(s)</p>
              </button>
            )
          })}
          {!isLoading && (!racks || racks.length === 0) && <p className="col-span-full text-sm text-dark-500 text-center py-6">{filtroTipo === 'estante' ? 'Nenhuma estante cadastrada ainda' : 'Nenhum porta-pallet cadastrado ainda'}</p>}
        </div>
      </div>

      <div className="lg:col-span-2">
        {!selecionado ? (
          <div className="bg-dark-800 border border-dark-600 rounded-xl flex flex-col items-center justify-center gap-2 py-16 text-dark-500">
            <Layers size={28} />
            <p className="text-sm">{modo === 'pecas' ? 'Selecione um porta-pallet ou uma estante' : 'Selecione um porta-pallet para ver os andares e vagas'}</p>
          </div>
        ) : ehEstante(selecionado.tipo) ? (
          <DetalheEstante rack={selecionado as Rack} onEditar={() => abrirEdicaoRack(selecionado as Rack)} onExcluir={() => setExcluindoRack(selecionado as Rack)} onAbrirCaixa={(id) => setVagaAbertaId(id)} onExcluirCaixa={(v) => setExcluindoVaga(v)} />
        ) : (
          <div className="bg-dark-800 border border-dark-600 rounded-xl p-4 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-dark-100">Porta-Pallet {selecionado.codigo}</h3>
              <div className="flex items-center gap-3">
                <button onClick={() => abrirEdicaoRack(selecionado)} className="flex items-center gap-1 text-xs text-dark-400 hover:text-gold-400 transition-colors"><Pencil size={12} /> Editar</button>
                <button onClick={() => setExcluindoRack(selecionado)} className="flex items-center gap-1 text-xs text-dark-400 hover:text-red-400 transition-colors"><Trash2 size={12} /> Excluir</button>
              </div>
            </div>
            {selecionado.observacoes && <p className="text-sm text-dark-400">{selecionado.observacoes}</p>}

            {Array.from({ length: selecionado.andaresCount }, (_, i) => i + 1).map((andar) => {
              const vagasAndar = selecionado.vagas.filter((v) => v.andar === andar).sort((a, b) => a.posicao - b.posicao)
              return (
                <div key={andar} className="border-t border-dark-700 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-dark-500 mb-2">Andar {andar}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 mb-2">
                    {vagasAndar.map((v) => {
                      const cheia = vagaCheia(v)
                      const vazia = v.maquinas.length === 0
                      const situacao = SITUACAO_VAGA[situacaoVaga(v)]
                      return (
                        <div
                          key={v.id}
                          onClick={() => setVagaAbertaId(v.id)}
                          title={cheia ? 'Clique para ver o que tem nesta vaga' : 'Clique para ver ou guardar algo nesta vaga'}
                          className={`group relative cursor-pointer rounded-lg border-2 px-2.5 py-1.5 text-xs hover:border-gold-500/60 ${situacao.caixa}`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-dark-300">
                            <Package size={12} className={situacao.texto} />
                            Vaga {v.posicao}
                            {vazia && (
                              <button onClick={(e) => { e.stopPropagation(); setExcluindoVaga(v) }} className="ml-auto opacity-0 group-hover:opacity-100 text-dark-500 hover:text-red-400 transition-opacity" title="Excluir vaga vazia">
                                <Trash2 size={11} />
                              </button>
                            )}
                            {!vazia && !cheia && <Plus size={11} className="ml-auto opacity-0 group-hover:opacity-100 text-gold-400 transition-opacity shrink-0" />}
                          </div>
                          <p className={`text-[11px] font-semibold ${situacao.texto}`}>{situacao.label}{cheia ? ' · cheia' : ''}</p>
                          {!vazia && <p className="text-[10px] text-dark-500">{resumoPallets(v)}</p>}
                          {v.maquinas.length > 0 && (
                            <div className="mt-1 space-y-0.5">
                              {v.maquinas.map((m) => (
                                <p key={m.id} className={`truncate text-[11px] font-normal ${reservada(m) ? 'text-amber-400' : 'text-dark-400'}`} title={`${m.numeroSerie} — ${fichaMaquina(m)}${reservada(m) ? ` · Pedido #${m.ordem!.id}` : ''}`}>
                                  {m.numeroSerie}{m.modelo ? ` · ${m.modelo}` : ''}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                    {vagasAndar.length === 0 && <p className="col-span-full text-xs text-dark-500 italic">Nenhuma vaga neste andar ainda</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      className="w-20 rounded-lg border border-dark-600 bg-dark-900 px-2 py-1 text-xs text-dark-200"
                      placeholder="Qtd."
                      value={qtdVaga[andar] ?? ''}
                      onChange={(e) => setQtdVaga((prev) => ({ ...prev, [andar]: e.target.value }))}
                    />
                    <button
                      onClick={() => { criarVagasMut.mutate({ portaPalletId: selecionado.id, andar, quantidade: Number(qtdVaga[andar]) || 1, capacidade: 2 }); setQtdVaga((prev) => ({ ...prev, [andar]: '' })) }}
                      className="flex items-center gap-1 rounded-lg border border-gold-700/50 px-2.5 py-1 text-xs font-semibold text-gold-400 hover:bg-gold-900/20 transition-colors"
                    >
                      <Plus size={12} /> Adicionar vaga(s)
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Modal open={modalAberto} onClose={fecharModalRack} title={(editandoRack ? ehEstante(editandoRack.tipo) : tipoNovo === 'estante') ? (editandoRack ? 'Editar estante' : 'Nova estante') : editandoRack ? 'Editar Porta-Pallet' : 'Novo Porta-Pallet'} size="sm">
        <div className="p-5 space-y-4">
          {(editandoRack ? ehEstante(editandoRack.tipo) : tipoNovo === 'estante') ? (
            <>
              <Input label="Código da estante" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} placeholder="ex: E01" />
              <Input label="Quantos níveis (prateleiras)" type="number" min={1} max={30} value={andares} onChange={(e) => setAndares(e.target.value)} />
              {!editandoRack && <Input label="Quantas caixas em cada nível" type="number" min={1} max={60} value={caixasPorNivel} onChange={(e) => setCaixasPorNivel(e.target.value)} />}
              <p className="text-xs text-dark-400 -mt-2">
                {editandoRack ? 'Se aumentar os níveis, adicione as caixas do nível novo na tela da estante.' : `Cria ${Math.max(1, Number(andares) || 1) * Math.max(1, Number(caixasPorNivel) || 1)} caixas: ${codigo || 'E01'}-1-C01 até ${codigo || 'E01'}-${Math.max(1, Number(andares) || 1)}-C${String(Math.max(1, Number(caixasPorNivel) || 1)).padStart(2, '0')}. Nível 1 é o de baixo; caixa 01 é a da esquerda. Depois dá para pôr mais ou tirar caixas em cada nível.`}
              </p>
            </>
          ) : (
            <>
              <Input label="Código" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="ex: A" />
              <Input label="Número de andares" type="number" value={andares} onChange={(e) => setAndares(e.target.value)} />
            </>
          )}
          <Input label="Observações" value={observacoesRack} onChange={(e) => setObservacoesRack(e.target.value)} />
          <Button className="w-full" disabled={!codigo.trim()} loading={criarMut.isPending || atualizarMut.isPending} onClick={salvarRack}>
            {editandoRack ? 'Salvar' : 'Criar'}
          </Button>
        </div>
      </Modal>

      <Modal open={!!excluindoRack} onClose={() => setExcluindoRack(null)} title={ehEstante(excluindoRack?.tipo) ? 'Excluir estante' : 'Excluir porta-pallet'} size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-dark-300">{ehEstante(excluindoRack?.tipo) ? `Excluir a estante "${excluindoRack?.codigo}"? Isso remove todas as caixas dela; o que estiver guardado sai e fica no histórico.` : `Excluir o porta-pallet "${excluindoRack?.codigo}"? Isso também remove todas as vagas dele.`}</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setExcluindoRack(null)}>Cancelar</Button>
            <Button variant="danger" className="flex-1" loading={excluirRackMut.isPending} onClick={() => excluindoRack && excluirRackMut.mutate({ id: excluindoRack.id })}>Excluir</Button>
          </div>
        </div>
      </Modal>

      <Modal open={!!excluindoVaga} onClose={() => setExcluindoVaga(null)} title={ehEstante(selecionado?.tipo) ? 'Excluir caixa' : 'Excluir vaga'} size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-dark-300">{ehEstante(selecionado?.tipo) && excluindoVaga ? `Excluir a caixa ${codigoLocal(selecionado!.codigo, excluindoVaga.andar, excluindoVaga.posicao, null, 'estante')}?` : `Excluir a vaga ${excluindoVaga?.posicao} do andar ${excluindoVaga?.andar}?`}</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setExcluindoVaga(null)}>Cancelar</Button>
            <Button variant="danger" className="flex-1" loading={excluirVagaMut.isPending} onClick={() => excluindoVaga && excluirVagaMut.mutate({ id: excluindoVaga.id })}>Excluir</Button>
          </div>
        </div>
      </Modal>

      {vagaAberta && selecionado && <ModalVaga vaga={vagaAberta as Vaga} rackCodigo={selecionado.codigo} rackTipo={selecionado.tipo} onClose={() => setVagaAbertaId(null)} />}
    </div>
  )
}
