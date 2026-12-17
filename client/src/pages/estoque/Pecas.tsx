// Almoxarifado de peças — Joitec e Odin Tubos (João, 2026-12-14). Mesmo
// processo da Odin Compressores, mas o que vai no pallet é um item do SAP
// (código + quantidade) em vez de uma máquina com número de série:
//   - Peças em Estoque: tudo que o SAP tem no estoque de Revenda da filial,
//     com onde cada item está guardado (ou "sem lugar");
//   - Catálogo de Itens: os itens do SAP, com quantos cabem por pallet;
//   - Porta-Pallets e Visão 3D: os mesmos da Odin (Estoque.tsx / Estoque3D).
import { useState, type ReactNode } from 'react'
import { Search, MapPin, History, Pencil, PackagePlus, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { trpc } from '../../lib/trpc'
import { usePersistedState } from '../../lib/usePersistedState'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import Select from '../../components/ui/Select'
import { Input } from '../../components/ui/Input'
import { formatDateTime } from '../../lib/utils'
import { EPS, ehEstante, fichaMaquina, resumoPallets, usoPallets, vagaCheia, ocupacaoVaga, tituloVaga, type Vaga } from '../Estoque'
import { MinimoCaixa } from './Estantes'
import { FotoProduto } from '../../components/FotoProduto'
import { FichaPeca } from './Movimentacao'

const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }))


// Escolher porta-pallet → andar/vaga → pallet, pra guardar um item.
function ModalGuardarItem({ item, onClose }: { item: { itemCodigo: string; itemNome: string | null; quantidade: number; porPallet: number; falta?: number; guardado?: number }; onClose: () => void }) {
  const utils = trpc.useUtils()
  const { data: racks } = trpc.estoque.listarRacks.useQuery()
  const [rackId, setRackId] = useState<number | null>(null)
  const [vagaId, setVagaId] = useState<number | null>(null)
  // Começa com o que falta guardar; depois de guardar, se sobrou, fica
  // aberto com o resto pra pôr na posição do lado.
  const [falta, setFalta] = useState(item.falta ?? item.quantidade)
  const [qtd, setQtd] = useState(falta > 0 ? String(falta) : '')
  const rack = (racks ?? []).find((r) => r.id === rackId) ?? null
  const vaga = rack?.vagas.find((v) => v.id === vagaId) ?? null
  const estante = ehEstante(rack?.tipo)
  const guardarMut = trpc.estoque.guardarPeca.useMutation({
    onSuccess: (r, v) => {
      utils.estoque.invalidate()
      const onde = estante ? 'na caixa' : `no pallet ${r.pallet}`
      const resto = v.quantidade != null ? Math.max(0, Math.round((falta - v.quantidade) * 1000) / 1000) : 0
      if (resto > 0) {
        toast.success(`Guardado ${onde} — faltam ${num(resto)} pra guardar`)
        setFalta(resto); setQtd(String(resto)); setVagaId(null)
      } else { toast.success(`Guardado ${onde}`); onClose() }
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Modal open onClose={onClose} title={`Guardar ${item.itemCodigo}`} size="md">
      <div className="p-5 space-y-4 overflow-y-auto">
        <p className="text-sm text-dark-300">{item.itemNome}</p>
        <p className="text-xs text-dark-400">SAP: <b className="text-dark-200">{num(item.quantidade)}</b> · já guardado: {num(item.quantidade - falta)} · <span className={falta > 0 ? 'text-amber-400' : 'text-green-400'}>falta guardar: <b>{num(falta)}</b></span></p>
        <Select label="Porta-pallet ou estante" value={rackId ? String(rackId) : ''} onChange={(e) => { setRackId(Number(e.target.value) || null); setVagaId(null) }} placeholder="Escolha..." options={(racks ?? []).map((r) => ({ value: String(r.id), label: ehEstante(r.tipo) ? `Estante ${r.codigo}` : r.codigo }))} />
        {rack && (
          <div>
            <p className="text-xs text-dark-400 mb-1.5">{estante ? 'Caixa' : 'Vaga'}</p>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-60 overflow-y-auto">
              {[...rack.vagas].sort((a, b) => (estante ? b.andar - a.andar : a.andar - b.andar) || a.posicao - b.posicao).map((v) => {
                const cheia = !estante && vagaCheia(v as Vaga)
                const jaTem = v.maquinas.some((m) => m.numeroSerie === item.itemCodigo)
                return (
                  <button key={v.id} type="button" disabled={cheia} onClick={() => setVagaId(v.id)}
                    className={`rounded-lg border px-2 py-1.5 text-xs text-left ${vagaId === v.id ? 'border-gold-500 bg-gold-900/20 text-gold-300' : 'border-dark-600 text-dark-200 hover:border-dark-400'} disabled:opacity-40`}>
                    <b>{estante ? `N${v.andar} · C${String(v.posicao).padStart(2, '0')}` : `A${v.andar} · V${v.posicao}`}</b>
                    <span className={`block text-[10px] ${jaTem ? 'text-green-400' : 'text-dark-400'}`}>{jaTem ? 'já tem este item' : cheia ? 'cheia' : v.maquinas.length === 0 ? 'livre' : estante ? `${v.maquinas.length} item(ns)` : `${Math.round(ocupacaoVaga(v as Vaga) * 50)}% usada`}</span>
                  </button>
                )
              })}
              {rack.vagas.length === 0 && <p className="col-span-full text-xs text-dark-500">{estante ? 'Essa estante não tem caixas.' : 'Esse porta-pallet não tem vagas.'} Crie na aba Porta-Pallets e Estantes.</p>}
            </div>
          </div>
        )}
        <Input label="Quantidade exata que vai neste lugar" type="number" min={0} value={qtd} onChange={(e) => setQtd(e.target.value)} />
        {qtd !== '' && Number(qtd) < falta && <p className="text-xs text-amber-400 -mt-2">Sobram {num(Math.round((falta - Number(qtd)) * 1000) / 1000)} — depois de guardar, escolha a posição do lado pro resto.</p>}
        <Button className="w-full" disabled={!vaga} loading={guardarMut.isPending}
          onClick={() => vaga && guardarMut.mutate({ vagaId: vaga.id, itemCodigo: item.itemCodigo, quantidade: qtd === '' ? null : Number(qtd) })}>
          {estante ? 'Guardar nesta caixa' : 'Guardar (o sistema escolhe o pallet com espaço)'}
        </Button>
      </div>
    </Modal>
  )
}

export function AbaPecas() {
  const [busca, setBusca] = usePersistedState('estoque:pecas:busca', '')
  const [filtro, setFiltro] = usePersistedState<'todos' | 'sem_lugar' | 'guardados'>('estoque:pecas:filtro', 'todos')
  const [guardando, setGuardando] = useState<{ itemCodigo: string; itemNome: string | null; quantidade: number; porPallet: number; falta?: number; guardado?: number } | null>(null)
  const [historico, setHistorico] = useState<{ itemCodigo: string; itemNome: string | null } | null>(null)
  const { data: modo } = trpc.estoque.modo.useQuery()
  const { data, isLoading } = trpc.estoque.pecasSap.useQuery({ q: busca || undefined, filtro })

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 mb-4 max-w-xl">
        {([['Itens com estoque no SAP', data?.totalSap, 'text-dark-100'], ['Guardados nos porta-pallets', data?.guardados, 'text-green-400'], ['Falta guardar (todo ou parte)', data?.faltaGuardar, 'text-red-400']] as const).map(([r, v, c]) => (
          <div key={r} className="rounded-xl border border-dark-600 bg-dark-800 px-3 py-2">
            <p className="text-[11px] text-dark-400">{r}</p>
            <p className={`text-xl font-bold ${c}`}>{v ?? '—'}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Input icon={<Search size={14} />} placeholder="Buscar código, código antigo ou descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} className="w-72" />
        <Select value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} options={[{ value: 'todos', label: 'Todos' }, { value: 'sem_lugar', label: 'Falta guardar' }, { value: 'guardados', label: 'Já guardados' }]} className="w-40" />
        {modo?.fotoSapEm && <span className="text-xs text-dark-500">Estoque do SAP (Revenda) de {formatDateTime(modo.fotoSapEm)} — atualiza de hora em hora</span>}
      </div>

      {isLoading ? <p className="text-sm text-dark-400">Carregando...</p> : (
        <div className="space-y-2">
          {data?.itens.map((i) => (
            <div key={i.itemCodigo} className="flex items-start justify-between gap-3 p-3 rounded-lg border border-dark-600 bg-dark-800 text-sm">
              <FotoProduto codigo={i.itemCodigo} nome={i.itemNome ?? i.itemCodigo} foto={i.foto ?? null} tamanho="h-14 w-14" />
              <div className="min-w-0 flex-1">
                <p><button onClick={() => setHistorico(i)} className="font-medium text-dark-100 hover:text-gold-400">{i.itemCodigo}</button>{i.codigoAntigo && <span className="text-dark-500 ml-2 text-xs">antigo {i.codigoAntigo}</span>}</p>
                <p className="text-xs text-dark-400">{i.itemNome}</p>
                <p className="text-xs text-dark-500 mt-0.5">SAP: <b className="text-dark-200">{num(i.quantidade)}</b> em estoque · {num(i.disponivel)} disponível{i.porPallet > 1 ? ` · cabem ${i.porPallet} por pallet` : ''}</p>
                {i.locais.length > 0 && i.falta > 0 && <p className="text-xs text-amber-400 mt-0.5">Guardado {num(i.guardado)} · <b>falta guardar {num(i.falta)}</b></p>}
                {i.locais.length === 0 ? (
                  <p className="text-xs text-red-400 mt-0.5">Sem lugar nos porta-pallets</p>
                ) : i.locais.map((l) => (
                  <p key={l.id} className="flex items-center gap-1 text-xs text-green-400 mt-0.5"><MapPin size={11} /> {l.local}{l.quantidade != null ? ` · ${num(l.quantidade)} un.` : ''}</p>
                ))}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={() => setHistorico(i)} title="Ficha: como está dividido, histórico e pedido de mudança" className="text-dark-400 hover:text-gold-400"><History size={14} /></button>
                <Button size="sm" variant="secondary" onClick={() => setGuardando(i)}><PackagePlus size={14} className="mr-1" /> {i.locais.length > 0 && i.falta > 0 ? 'Guardar o resto' : 'Guardar'}</Button>
              </div>
            </div>
          ))}
          {data && data.total > data.itens.length && <p className="text-xs text-dark-500">Mostrando {data.itens.length} de {data.total} — use a busca pra achar mais rápido.</p>}
          {data?.itens.length === 0 && <p className="text-sm text-dark-500">Nenhum item encontrado.</p>}
        </div>
      )}
      {guardando && <ModalGuardarItem item={guardando} onClose={() => setGuardando(null)} />}
      {historico && <FichaPeca itemCodigo={historico.itemCodigo} onClose={() => setHistorico(null)} />}
    </div>
  )
}

export function AbaCatalogoItens() {
  const [busca, setBusca] = usePersistedState('estoque:catalogoItens:busca', '')
  const [editando, setEditando] = useState<{ itemCodigo: string; nome: string; porPallet: string; observacao: string } | null>(null)
  const utils = trpc.useUtils()
  const { data, isLoading } = trpc.estoque.catalogoItens.useQuery({ q: busca || undefined })
  const salvarMut = trpc.estoque.definirItemCatalogo.useMutation({
    onSuccess: () => { toast.success('Salvo'); setEditando(null); utils.estoque.invalidate() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input icon={<Search size={14} />} placeholder="Buscar código, código antigo ou descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} className="w-80" />
        <span className="text-xs text-dark-500">Itens ativos do SAP (mostra até 200 — busque pra filtrar). Cada vaga tem 2 pallets.</span>
      </div>
      {isLoading ? <p className="text-sm text-dark-400">Carregando...</p> : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {data?.map((c) => (
            <div key={c.itemCodigo} className="bg-dark-800 border border-dark-600 rounded-xl p-4">
              <div className="flex items-start justify-between gap-2 mb-1">
                <h3 className="text-sm font-semibold text-dark-100">{c.itemCodigo}{c.codigoAntigo && <span className="ml-2 text-xs font-normal text-dark-500">antigo {c.codigoAntigo}</span>}</h3>
                <button onClick={() => setEditando({ itemCodigo: c.itemCodigo, nome: c.nome, porPallet: String(c.porPallet), observacao: c.observacao ?? '' })} className="text-dark-400 hover:text-gold-400"><Pencil size={14} /></button>
              </div>
              <p className="text-xs text-dark-300">{c.nome}</p>
              <p className="text-xs text-dark-500 mt-1">{[c.grupo && `Grupo ${c.grupo}`, c.unidade, c.pesoKg ? `${num(c.pesoKg)} kg` : null].filter(Boolean).join(' · ')}</p>
              <p className="text-xs mt-1.5"><span className={c.estoque > 0 ? 'text-green-400' : 'text-dark-500'}>Estoque SAP: {num(c.estoque)}</span> · <span className="text-gold-400">Cabe{c.porPallet > 1 ? 'm' : ''} {c.porPallet} por pallet</span></p>
              {c.observacao && <p className="text-xs text-dark-400 mt-1">{c.observacao}</p>}
            </div>
          ))}
          {data?.length === 0 && <p className="text-sm text-dark-500 col-span-full">Nenhum item encontrado.</p>}
        </div>
      )}
      <Modal open={!!editando} onClose={() => setEditando(null)} title={`Item ${editando?.itemCodigo ?? ''}`} size="sm">
        {editando && (
          <div className="p-5 space-y-4">
            <p className="text-sm text-dark-300">{editando.nome}</p>
            <Input label="Quantos lotes/caixas desse item cabem num pallet" type="number" min={1} max={500} value={editando.porPallet} onChange={(e) => setEditando({ ...editando, porPallet: e.target.value })} />
            <p className="text-xs text-dark-500 -mt-2">1 = o item ocupa o pallet inteiro. 4 = cabem 4 lugares desse item num pallet (pode dividir o pallet com outros itens).</p>
            <Input label="Observação" value={editando.observacao} onChange={(e) => setEditando({ ...editando, observacao: e.target.value })} />
            <Button className="w-full" loading={salvarMut.isPending} onClick={() => salvarMut.mutate({ itemCodigo: editando.itemCodigo, nome: editando.nome, porPallet: Math.max(1, Math.min(500, Math.round(Number(editando.porPallet) || 1))), observacao: editando.observacao || undefined })}>Salvar</Button>
          </div>
        )}
      </Modal>
    </div>
  )
}

// Vaga aberta (Porta-Pallets ou 3D): o que tem nela + buscar item do SAP
// pra guardar, igual às máquinas da Odin.
export function ModalVagaPecas({ vaga, rackCodigo, rackTipo, onClose, topo }: { vaga: Vaga; rackCodigo: string; rackTipo?: string | null; onClose: () => void; topo?: ReactNode }) {
  const estante = ehEstante(rackTipo)
  const [busca, setBusca] = useState('')
  const [escolhido, setEscolhido] = useState<{ itemCodigo: string; itemNome: string | null; quantidade: number; porPallet: number; falta?: number; guardado?: number } | null>(null)
  const [qtd, setQtd] = useState('')
  const [pallet, setPallet] = useState<number | null>(null)
  const [editQtd, setEditQtd] = useState<Record<number, string>>({})
  const [historico, setHistorico] = useState<{ itemCodigo: string; itemNome: string | null } | null>(null)
  const utils = trpc.useUtils()
  const cheia = !estante && vagaCheia(vaga)
  const { data, isFetching } = trpc.estoque.pecasSap.useQuery({ q: busca || undefined, filtro: 'todos' }, { enabled: !cheia && busca.trim().length >= 2 })

  const usoSem = usoPallets(vaga)
  const fatia = 1 / Math.max(escolhido?.porPallet ?? 1, 1)
  const cabe = (i: number) => usoSem[i] + fatia <= 1 + EPS
  const palletEscolhido = pallet != null && cabe(pallet - 1) ? pallet : (usoSem.findIndex((_, i) => cabe(i)) + 1 || null)

  const ok = (msg: string) => () => { toast.success(msg); utils.estoque.invalidate() }
  const guardarMut = trpc.estoque.guardarPeca.useMutation({ onSuccess: () => { ok(estante ? 'Item guardado na caixa' : 'Item guardado na vaga')(); setEscolhido(null); setBusca(''); setQtd('') }, onError: (e) => toast.error(e.message) })
  const tirarMut = trpc.estoque.tirarPeca.useMutation({ onSuccess: ok(estante ? 'Item tirado da caixa' : 'Item tirado da vaga'), onError: (e) => toast.error(e.message) })
  const atualizarMut = trpc.estoque.atualizarPeca.useMutation({ onSuccess: ok('Quantidade salva'), onError: (e) => toast.error(e.message) })

  return (
    <Modal open onClose={onClose} title={tituloVaga(rackCodigo, vaga.andar, vaga.posicao, rackTipo)} size="md">
      <div className="p-5 space-y-4 overflow-y-auto">
        {topo}
        {/* Máquina no mesmo porta-pallet (Odin Compressores): só mostra — o palete dela não recebe peça. */}
        {vaga.maquinas.filter((m) => m.porte !== 'peca').map((m) => (
          <div key={m.id} className="flex items-center gap-2 rounded-lg border border-dashed border-dark-600 p-2 text-xs text-dark-400">
            <span className="min-w-0 flex-1 truncate">Máquina {m.modelo ?? ''} · Série {m.numeroSerie} · {m.porte === 'grande' ? 'vaga inteira' : `Palete ${m.pallet ?? 1}`}</span>
            <span className="shrink-0 text-dark-500">aba Máquinas</span>
          </div>
        ))}
        {vaga.maquinas.filter((m) => m.porte === 'peca').map((m) => (
          <div key={m.id} className="rounded-lg border border-dark-600 p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <FotoProduto codigo={m.numeroSerie} nome={m.modelo ?? m.numeroSerie} foto={m.foto ?? null} tamanho="h-14 w-14" />
              <div className="min-w-0 flex-1">
                <button onClick={() => setHistorico({ itemCodigo: m.numeroSerie, itemNome: m.modelo })} className="font-medium text-dark-100 hover:text-gold-400">{m.numeroSerie}</button>
                <p className="text-xs text-dark-400">{fichaMaquina(m)}</p>
                <p className="text-[11px] text-dark-500">{estante ? 'Na caixa' : `Pallet ${m.pallet ?? 1}${(m.porPallet ?? 1) > 1 ? ` · cabem ${m.porPallet} por pallet` : ''}`}{m.createdAt ? ` · desde ${formatDateTime(m.createdAt)}` : ''}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={() => setHistorico({ itemCodigo: m.numeroSerie, itemNome: m.modelo })} title="Ficha: como está dividido, histórico e pedido de mudança" className="text-dark-400 hover:text-gold-400"><History size={14} /></button>
                <Button size="sm" variant="secondary" loading={tirarMut.isPending} onClick={() => tirarMut.mutate({ id: m.pecaId ?? m.id })}>Tirar</Button>
              </div>
            </div>
            <div className="flex items-center gap-2 mt-2">
              <input type="number" min={0} placeholder="Qtd." value={editQtd[m.id] ?? (m.quantidade != null ? String(m.quantidade) : '')}
                onChange={(e) => setEditQtd((p) => ({ ...p, [m.id]: e.target.value }))}
                className="w-24 rounded-lg border border-dark-600 bg-dark-900 px-2 py-1 text-xs text-dark-200" />
              {editQtd[m.id] != null && (
                <button className="text-xs text-gold-400 hover:text-gold-300" onClick={() => { atualizarMut.mutate({ id: m.pecaId ?? m.id, quantidade: editQtd[m.id] === '' ? null : Number(editQtd[m.id]), observacoes: m.observacoes ?? undefined }); setEditQtd((p) => { const n = { ...p }; delete n[m.id]; return n }) }}>Salvar quantidade</button>
              )}
            </div>
          </div>
        ))}
        {vaga.maquinas.length > 0 && !estante && <p className="text-xs text-dark-400">{resumoPallets(vaga)}</p>}
        {estante && <MinimoCaixa key={`${vaga.id}-${vaga.minimo ?? ''}-${vaga.itemMinimo ?? ''}`} vaga={vaga} rackCodigo={rackCodigo} />}

        {cheia ? <p className="text-xs text-dark-500">Vaga cheia.</p> : escolhido ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-gold-700/50 p-3">
              <div className="flex items-center justify-between mb-1">
                <p className="font-semibold text-dark-100">{escolhido.itemCodigo}</p>
                <button onClick={() => setEscolhido(null)} className="text-xs text-gold-400 hover:text-gold-300 flex items-center gap-1"><X size={12} /> Trocar</button>
              </div>
              <p className="text-xs text-dark-300">{escolhido.itemNome}</p>
              <p className="text-xs text-dark-500 mt-1">SAP: {num(escolhido.quantidade)} em estoque{escolhido.falta != null ? ` · falta guardar ${num(escolhido.falta)}` : ''}{estante ? '' : ` · ${escolhido.porPallet > 1 ? `cabem ${escolhido.porPallet} por pallet` : 'ocupa o pallet inteiro (muda no Catálogo de Itens)'}`}</p>
            </div>
            <Input label="Quantidade exata que vai aqui" type="number" min={0} value={qtd} onChange={(e) => setQtd(e.target.value)} />
            {escolhido.falta != null && qtd !== '' && Number(qtd) < escolhido.falta && <p className="text-xs text-amber-400 -mt-2">Sobram {num(Math.round((escolhido.falta - Number(qtd)) * 1000) / 1000)} — continuam em "Falta guardar" pra pôr na posição do lado.</p>}
            {!estante && <div>
              <p className="text-xs text-dark-400 mb-1.5">Em qual pallet?</p>
              <div className="grid grid-cols-2 gap-2">
                {usoSem.map((u, i) => (
                  <button key={i} type="button" disabled={!cabe(i)} onClick={() => setPallet(i + 1)}
                    className={`rounded-lg border px-3 py-2 text-sm text-left ${palletEscolhido === i + 1 ? 'border-gold-500 bg-gold-900/20 text-gold-300' : 'border-dark-600 text-dark-200 hover:border-dark-400'} disabled:opacity-40 disabled:cursor-not-allowed`}>
                    <span className="font-semibold">Pallet {i + 1}</span>
                    <span className="block text-[11px] text-dark-400">{u <= EPS ? 'livre' : cabe(i) ? `${Math.round(u * 100)}% usado` : 'sem espaço'}</span>
                  </button>
                ))}
              </div>
            </div>}
            <Button className="w-full" disabled={!estante && palletEscolhido == null} loading={guardarMut.isPending}
              onClick={() => guardarMut.mutate({ vagaId: vaga.id, itemCodigo: escolhido.itemCodigo, quantidade: qtd === '' ? null : Number(qtd), pallet: estante ? 1 : palletEscolhido })}>
              {estante ? 'Guardar nesta caixa' : palletEscolhido == null ? 'Não cabe nesta vaga' : 'Guardar nesta vaga'}
            </Button>
          </div>
        ) : (
          <div>
            <Input icon={<Search size={14} />} autoFocus label="Guardar item do SAP" placeholder="Digite código, código antigo ou descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} />
            {busca.trim().length >= 2 && (
              <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-dark-600 divide-y divide-dark-700">
                {isFetching && !data && <p className="px-3 py-2 text-xs text-dark-500">Buscando...</p>}
                {data?.itens.slice(0, 50).map((i) => (
                  <button key={i.itemCodigo} onClick={() => { setEscolhido(i); setQtd(i.falta > 0 ? String(i.falta) : ''); setPallet(null) }} className="w-full text-left px-3 py-2 text-sm hover:bg-dark-700">
                    <span className="font-medium text-dark-100">{i.itemCodigo}</span>
                    <span className="block text-xs text-dark-400">{i.itemNome} · SAP {num(i.quantidade)}{i.locais.length > 0 ? ` · falta guardar ${num(i.falta)}` : ''}</span>
                    {i.locais.length > 0 && <span className="block text-xs text-amber-400">Já guardado em {i.locais.map((l) => l.local).join(' | ')}</span>}
                  </button>
                ))}
                {data && data.itens.length === 0 && <p className="px-3 py-2 text-xs text-dark-500">Nenhum item com estoque no SAP encontrado.</p>}
              </div>
            )}
          </div>
        )}
      </div>
      {historico && <FichaPeca itemCodigo={historico.itemCodigo} onClose={() => setHistorico(null)} />}
    </Modal>
  )
}
