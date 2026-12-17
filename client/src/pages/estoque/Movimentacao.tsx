// Almoxarifado — ficha do item, pedido de mudança e relatórios (João,
// 2026-12-14). Servidor: router/estoqueMov.ts.
import { useMemo, useState } from 'react'
import type { inferRouterOutputs } from '@trpc/server'
import type { AppRouter } from '@server/router/index'
import { ArrowRight, Check, Download, MapPin, X, ClipboardList, AlertTriangle } from 'lucide-react'
import toast from 'react-hot-toast'
import { trpc } from '../../lib/trpc'
import { usePersistedState } from '../../lib/usePersistedState'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import Select from '../../components/ui/Select'
import { Input } from '../../components/ui/Input'
import { formatDateTime } from '../../lib/utils'
import { codigoLocal, useComPecas, useModoEstoque } from '../Estoque'

const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }))
const MOV: Record<string, { label: string; cor: string }> = {
  entrada: { label: 'Entrou em', cor: 'text-green-400' },
  saida: { label: 'Saiu de', cor: 'text-red-400' },
  reservada: { label: 'Reservada em', cor: 'text-amber-400' },
  desvinculada: { label: 'Liberada em', cor: 'text-sky-400' },
}
const STATUS: Record<string, { label: string; cor: string }> = {
  pendente: { label: 'Pendente', cor: 'text-amber-400 border-amber-700/50 bg-amber-900/20' },
  feito: { label: 'Feito', cor: 'text-green-400 border-green-700/50 bg-green-900/20' },
  cancelado: { label: 'Cancelado', cor: 'text-dark-400 border-dark-600 bg-dark-800' },
}

type Historico = { id: number; tipo: string; local: string; motivo: string | null; quantidade: number | null; pedidoId: number | null; createdAt: string; quem: string | null }
type Pedido = { id: number; tipo: string; itemCodigo: string; itemNome: string | null; maquinaId: number | null; origem: string | null; destino: string | null; quantidade: number | null; motivo: string | null; status: string; createdAt: string; feitoEm: string | null; obsExecucao: string | null; criadoPorNome: string | null; feitoPorNome: string | null; horasAberto?: number | null }

function LinhaTempo({ itens, comQtd }: { itens: Historico[]; comQtd: boolean }) {
  if (itens.length === 0) return <p className="text-sm text-dark-500">Nenhuma movimentação ainda.</p>
  return (
    <div className="space-y-1.5">
      {itens.map((h) => (
        <div key={h.id} className="rounded-lg border border-dark-700 px-3 py-2 text-sm">
          <p className="text-dark-100"><span className={MOV[h.tipo]?.cor}>{MOV[h.tipo]?.label ?? h.tipo}</span> <b>{h.local}</b>{comQtd && h.quantidade != null ? <span className="text-dark-300"> · {num(h.quantidade)} un.</span> : null}</p>
          {h.motivo && <p className="text-xs text-dark-400">{h.motivo}</p>}
          <p className="text-xs text-dark-500">{formatDateTime(h.createdAt)}{h.quem ? ` · ${h.quem}` : ''}{h.pedidoId ? ` · pedido de mudança #${h.pedidoId}` : ''}</p>
        </div>
      ))}
    </div>
  )
}

function CartaoPedido({ p, onAbrirItem }: { p: Pedido; onAbrirItem?: (p: Pedido) => void }) {
  const utils = trpc.useUtils()
  const [obs, setObs] = useState('')
  const [aberto, setAberto] = useState<'feito' | 'cancelar' | null>(null)
  const ok = (msg: string) => () => { toast.success(msg); setAberto(null); setObs(''); utils.estoque.invalidate(); utils.estoqueMov.invalidate() }
  const concluir = trpc.estoqueMov.concluirPedido.useMutation({ onSuccess: ok('Pedido feito — posição atualizada'), onError: (e) => toast.error(e.message) })
  const cancelar = trpc.estoqueMov.cancelarPedido.useMutation({ onSuccess: ok('Pedido cancelado'), onError: (e) => toast.error(e.message) })
  return (
    <div className="rounded-lg border border-dark-600 bg-dark-800 p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-dark-500">Pedido de mudança #{p.id} · {p.tipo === 'mover' ? 'Mover' : 'Retirar'}</p>
          <button className="font-medium text-dark-100 hover:text-gold-400 text-left" onClick={() => onAbrirItem?.(p)}>{p.itemCodigo}{p.itemNome ? <span className="text-dark-400 font-normal"> · {p.itemNome}</span> : null}</button>
          <p className="text-xs text-dark-300 mt-0.5 flex flex-wrap items-center gap-1">
            {p.origem ?? '—'} {p.tipo === 'mover' ? <><ArrowRight size={12} className="text-gold-400" /> {p.destino}</> : <span className="text-red-400">→ sai do porta-pallet</span>}
            {p.quantidade != null && <b className="text-dark-100 ml-1">· {num(p.quantidade)} un.</b>}
          </p>
          {p.motivo && <p className="text-xs text-dark-400">Motivo: {p.motivo}</p>}
          <p className="text-xs text-dark-500">Pedido por {p.criadoPorNome ?? '—'} em {formatDateTime(p.createdAt)}{p.horasAberto != null && p.horasAberto >= 24 ? <span className="text-red-400"> · aberto há {Math.floor(p.horasAberto / 24)} dia(s)</span> : null}</p>
          {p.status !== 'pendente' && <p className="text-xs text-dark-500">{p.status === 'feito' ? 'Feito' : 'Cancelado'} por {p.feitoPorNome ?? '—'} em {formatDateTime(p.feitoEm)}{p.obsExecucao ? ` · ${p.obsExecucao}` : ''}</p>}
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${STATUS[p.status]?.cor}`}>{STATUS[p.status]?.label}</span>
      </div>
      {p.status === 'pendente' && (aberto ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Observação (opcional)" className="flex-1 min-w-40 rounded-lg border border-dark-600 bg-dark-900 px-2 py-1 text-xs text-dark-200" />
          {aberto === 'feito'
            ? <Button size="sm" loading={concluir.isPending} onClick={() => concluir.mutate({ id: p.id, obs: obs || undefined })}><Check size={13} className="mr-1" />Confirmar: feito</Button>
            : <Button size="sm" variant="secondary" loading={cancelar.isPending} onClick={() => cancelar.mutate({ id: p.id, obs: obs || undefined })}>Confirmar cancelamento</Button>}
          <button className="text-xs text-dark-400" onClick={() => setAberto(null)}>voltar</button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={() => setAberto('feito')}><Check size={13} className="mr-1" />Marcar como feito</Button>
          <Button size="sm" variant="secondary" onClick={() => setAberto('cancelar')}><X size={13} className="mr-1" />Cancelar</Button>
        </div>
      ))}
    </div>
  )
}

// Formulário do pedido: mover (escolhe porta-pallet → vaga → palete) ou
// retirar; quantidade (peças); "Criar pedido" ou "Já fiz".
function NovoPedido(props: { origem: { pecaId?: number; maquinaId?: number; texto: string; quantidade?: number | null; porte?: string }; tipoInicial: 'mover' | 'retirar'; onPronto: () => void }) {
  const { origem } = props
  const utils = trpc.useUtils()
  const [tipo, setTipo] = useState(props.tipoInicial)
  const [rackId, setRackId] = useState<number | null>(null)
  const [vagaId, setVagaId] = useState<number | null>(null)
  const [pallet, setPallet] = useState<number | null>(1)
  const [qtd, setQtd] = useState(origem.quantidade != null ? String(origem.quantidade) : '')
  const [motivo, setMotivo] = useState('')
  const { data: racks } = trpc.estoque.listarRacks.useQuery(undefined, { enabled: tipo === 'mover' })
  const rack = (racks ?? []).find((r) => r.id === rackId) ?? null
  const vaga = rack?.vagas.find((v) => v.id === vagaId) ?? null
  const grande = origem.porte === 'grande'
  const estante = rack?.tipo === 'estante'
  const criar = trpc.estoqueMov.criarPedido.useMutation({
    onSuccess: (_r, v) => { toast.success(v.jaFeito ? 'Registrado e posição atualizada' : 'Pedido de mudança criado — aparece em Pedidos de mudança'); utils.estoque.invalidate(); utils.estoqueMov.invalidate(); props.onPronto() },
    onError: (e) => toast.error(e.message),
  })
  const q = qtd === '' ? null : Number(qtd)
  const qtdInvalida = origem.pecaId != null && q != null && (q <= 0 || (origem.quantidade != null && q > origem.quantidade))
  const pronto = (tipo === 'retirar' || vaga != null) && !qtdInvalida
  const enviar = (jaFeito: boolean) => criar.mutate({ tipo, pecaId: origem.pecaId, maquinaId: origem.maquinaId, destinoVagaId: tipo === 'mover' ? vagaId : null, destinoPallet: tipo === 'mover' && !grande ? (estante ? 1 : pallet) : null, quantidade: origem.pecaId ? q : null, motivo: motivo || undefined, jaFeito })
  return (
    <div className="rounded-xl border border-gold-700/50 p-3 space-y-3">
      <div className="flex gap-2">
        {(['mover', 'retirar'] as const).map((t) => (
          <button key={t} onClick={() => setTipo(t)} className={`flex-1 rounded-lg border px-3 py-1.5 text-sm ${tipo === t ? 'border-gold-500 bg-gold-900/20 text-gold-300' : 'border-dark-600 text-dark-300'}`}>{t === 'mover' ? 'Mover para outra posição' : 'Retirar do porta-pallet'}</button>
        ))}
      </div>
      <p className="text-xs text-dark-400">De: <b className="text-dark-200">{origem.texto}</b>{origem.quantidade != null ? ` · ${num(origem.quantidade)} un. nesta posição` : ''}</p>
      {origem.pecaId != null && (
        <Input label={tipo === 'mover' ? 'Quantidade a mover' : 'Quantidade a retirar'} type="number" min={0} value={qtd} onChange={(e) => setQtd(e.target.value)} />
      )}
      {qtdInvalida && <p className="text-xs text-red-400 -mt-2">Quantidade inválida{origem.quantidade != null ? ` (máximo ${num(origem.quantidade)})` : ''}.</p>}
      {tipo === 'mover' && (
        <div className="space-y-2">
          <Select label="Para qual porta-pallet ou estante" value={rackId ? String(rackId) : ''} onChange={(e) => { setRackId(Number(e.target.value) || null); setVagaId(null) }} placeholder="Escolha..." options={(racks ?? []).filter((r) => !origem.maquinaId || r.tipo !== 'estante').map((r) => ({ value: String(r.id), label: r.tipo === 'estante' ? `Estante ${r.codigo}` : r.codigo }))} />
          {rack && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 max-h-48 overflow-y-auto">
              {[...rack.vagas].sort((a, b) => a.andar - b.andar || a.posicao - b.posicao).map((v) => (
                <button key={v.id} type="button" onClick={() => setVagaId(v.id)}
                  className={`rounded-lg border px-2 py-1 text-xs text-left ${vagaId === v.id ? 'border-gold-500 bg-gold-900/20 text-gold-300' : 'border-dark-600 text-dark-200 hover:border-dark-400'}`}>
                  <b>{codigoLocal(rack.codigo, v.andar, v.posicao, null, rack.tipo)}</b>
                  <span className="block text-[10px] text-dark-400">{v.maquinas.length === 0 ? 'livre' : `${v.maquinas.length} item(ns)`}</span>
                </button>
              ))}
            </div>
          )}
          {vaga && !grande && !estante && (
            <div className="flex gap-2">
              {Array.from({ length: vaga.capacidade }, (_, i) => i + 1).map((p) => (
                <button key={p} onClick={() => setPallet(p)} className={`flex-1 rounded-lg border px-2 py-1.5 text-xs ${pallet === p ? 'border-gold-500 bg-gold-900/20 text-gold-300' : 'border-dark-600 text-dark-300'}`}>
                  Palete {String(p).padStart(2, '0')} · {vaga.maquinas.filter((m) => (m.pallet ?? 1) === p).length} item(ns)
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <Input label="Motivo (opcional)" placeholder="Ex.: juntar o item, liberar a vaga, avaria, separação..." value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <div className="grid sm:grid-cols-2 gap-2">
        <Button variant="secondary" disabled={!pronto} loading={criar.isPending && !criar.variables?.jaFeito} onClick={() => enviar(false)}><ClipboardList size={14} className="mr-1" />Criar pedido (alguém vai fazer)</Button>
        <Button disabled={!pronto} loading={criar.isPending && !!criar.variables?.jaFeito} onClick={() => enviar(true)}><Check size={14} className="mr-1" />Já fiz — registrar agora</Button>
      </div>
    </div>
  )
}

// Ficha da peça: SAP × guardado, como está dividido, pedidos e histórico.
export function FichaPeca({ itemCodigo, onClose }: { itemCodigo: string; onClose: () => void }) {
  const { data, isLoading } = trpc.estoqueMov.fichaPeca.useQuery({ itemCodigo })
  const [pedido, setPedido] = useState<{ pecaId: number; tipo: 'mover' | 'retirar' } | null>(null)
  const pendentes = (data?.pedidos ?? []).filter((p) => p.status === 'pendente')
  return (
    <Modal open onClose={onClose} title={`Ficha do item — ${itemCodigo}`} size="lg">
      <div className="p-5 space-y-5 overflow-y-auto">
        {isLoading || !data ? <p className="text-sm text-dark-400">Carregando...</p> : (
          <>
            <p className="text-sm text-dark-300">{data.itemNome}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([['No SAP', data.sap, 'text-dark-100'], ['Guardado nas posições', data.guardado, 'text-green-400'], ['Falta guardar', data.falta, data.falta > 0 ? 'text-amber-400' : 'text-dark-400'], ['A mais na prateleira', data.aMais, data.aMais > 0 ? 'text-red-400' : 'text-dark-400']] as const).map(([r, v, c]) => (
                <div key={r} className="rounded-xl border border-dark-600 bg-dark-800 px-3 py-2"><p className="text-[11px] text-dark-400">{r}</p><p className={`text-xl font-bold ${c}`}>{num(v)}</p></div>
              ))}
            </div>
            {data.semQtd && <p className="text-xs text-amber-400">Tem posição sem quantidade anotada — anote pra conta ficar certa.</p>}

            <section>
              <h3 className="text-sm font-semibold text-dark-200 mb-2">Como está dividido ({data.posicoes.length} {data.posicoes.length === 1 ? 'posição' : 'posições'})</h3>
              {data.posicoes.length === 0 ? <p className="text-sm text-dark-500">Ainda não está em nenhum porta-pallet.</p> : (
                <div className="rounded-lg border border-dark-600 divide-y divide-dark-700">
                  {data.posicoes.map((p) => (
                    <div key={p.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                        <div>
                          <p className="text-dark-100"><MapPin size={12} className="inline -mt-0.5 mr-1 text-gold-400" /><b>{p.codigo}</b> <span className="text-dark-400 text-xs">{p.local}</span></p>
                          <p className="text-xs text-dark-500">{p.quantidade != null ? <b className="text-dark-200">{num(p.quantidade)} un.</b> : 'sem quantidade'}{data.guardado > 0 && p.quantidade != null ? ` (${Math.round((p.quantidade / data.guardado) * 100)}% do guardado)` : ''} · desde {formatDateTime(p.desde)} · última mudança há {p.dias} dia(s)</p>
                        </div>
                        <div className="flex gap-1.5">
                          <Button size="sm" variant="secondary" onClick={() => setPedido({ pecaId: p.id, tipo: 'mover' })}>Mover</Button>
                          <Button size="sm" variant="secondary" onClick={() => setPedido({ pecaId: p.id, tipo: 'retirar' })}>Retirar</Button>
                        </div>
                      </div>
                      {pedido?.pecaId === p.id && (
                        <div className="px-3 pb-3"><NovoPedido key={pedido.tipo} origem={{ pecaId: p.id, texto: `${p.codigo} (${p.local})`, quantidade: p.quantidade }} tipoInicial={pedido.tipo} onPronto={() => setPedido(null)} /></div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {pendentes.length > 0 && (
              <section>
                <h3 className="text-sm font-semibold text-amber-400 mb-2">Pedidos de mudança pendentes</h3>
                <div className="space-y-2">{pendentes.map((p) => <CartaoPedido key={p.id} p={p} />)}</div>
              </section>
            )}

            <section>
              <h3 className="text-sm font-semibold text-dark-200 mb-2">Histórico (por onde passou)</h3>
              <LinhaTempo itens={data.historico} comQtd />
            </section>
          </>
        )}
      </div>
    </Modal>
  )
}

export function FichaMaquina({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, isLoading } = trpc.estoqueMov.fichaMaquina.useQuery({ id })
  const [pedido, setPedido] = useState<'mover' | 'retirar' | null>(null)
  const pendentes = (data?.pedidos ?? []).filter((p) => p.status === 'pendente')
  return (
    <Modal open onClose={onClose} title={`Ficha da máquina — ${data?.numeroSerie ?? ''}`} size="lg">
      <div className="p-5 space-y-5 overflow-y-auto">
        {isLoading || !data ? <p className="text-sm text-dark-400">Carregando...</p> : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1.5 text-sm">
              {([['Modelo', data.modelo], ['Série', data.numeroSerie], ['Porte', ({ pequeno: 'Pequena', medio: 'Média', grande: 'Grande' } as Record<string, string>)[data.porte] ?? data.porte], ['Container', data.container], ['Voltagem', data.voltagem], ['Pressão (bar)', data.pressaoBar], ['Pedido de venda', data.ordem && data.ordem.status !== 'cancelado' ? `#${data.ordem.id}` : '—'], ['Status', data.status]] as const).map(([r, v]) => (
                <div key={r}><p className="text-[11px] text-dark-500">{r}</p><p className="text-dark-200">{v || '—'}</p></div>
              ))}
            </div>
            <section className="rounded-lg border border-dark-600 p-3">
              <p className="text-sm text-dark-100"><MapPin size={12} className="inline -mt-0.5 mr-1 text-gold-400" />{data.codigo ? <><b>{data.codigo}</b> <span className="text-xs text-dark-400">{data.local}</span></> : <span className="text-red-400">Sem lugar no porta-pallet</span>}</p>
              {data.naPosicaoDesde && <p className="text-xs text-dark-500">Nesta posição desde {formatDateTime(data.naPosicaoDesde)} ({data.dias} dia(s))</p>}
              <div className="flex gap-1.5 mt-2">
                <Button size="sm" variant="secondary" onClick={() => setPedido('mover')}>{data.codigo ? 'Mover' : 'Guardar em uma vaga'}</Button>
                {data.codigo && <Button size="sm" variant="secondary" onClick={() => setPedido('retirar')}>Retirar</Button>}
              </div>
              {pedido && <div className="mt-3"><NovoPedido key={pedido} origem={{ maquinaId: data.id, texto: data.codigo ? `${data.codigo} (${data.local})` : 'Sem lugar', porte: data.porte }} tipoInicial={pedido} onPronto={() => setPedido(null)} /></div>}
            </section>
            {pendentes.length > 0 && (
              <section>
                <h3 className="text-sm font-semibold text-amber-400 mb-2">Pedidos de mudança pendentes</h3>
                <div className="space-y-2">{pendentes.map((p) => <CartaoPedido key={p.id} p={p} />)}</div>
              </section>
            )}
            <section>
              <h3 className="text-sm font-semibold text-dark-200 mb-2">Histórico (por onde passou)</h3>
              <LinhaTempo itens={data.historico} comQtd={false} />
            </section>
          </>
        )}
      </div>
    </Modal>
  )
}

// Abre a ficha certa (máquina ou peça) a partir de um pedido/linha.
function useFicha() {
  const modo = useModoEstoque()
  const comPecas = useComPecas()
  const [aberta, setAberta] = useState<{ maquinaId?: number | null; itemCodigo: string } | null>(null)
  const el = aberta ? (modo === 'maquinas' && aberta.maquinaId ? <FichaMaquina id={aberta.maquinaId} onClose={() => setAberta(null)} /> : comPecas ? <FichaPeca itemCodigo={aberta.itemCodigo} onClose={() => setAberta(null)} /> : null) : null
  return { abrir: setAberta, el }
}

export function AbaPedidos() {
  const [status, setStatus] = usePersistedState<'pendente' | 'feito' | 'cancelado' | 'todos'>('estoque:pedidos:status', 'pendente')
  const [busca, setBusca] = useState('')
  const { data, isLoading } = trpc.estoqueMov.pedidos.useQuery({ status })
  const ficha = useFicha()
  const t = busca.trim().toLowerCase()
  const lista = (data ?? []).filter((p) => !t || [p.itemCodigo, p.itemNome, p.origem, p.destino, p.motivo, p.criadoPorNome].some((x) => x?.toLowerCase().includes(t)))
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-dark-600 bg-dark-800/60 p-3 text-xs text-dark-400">
        Todo mover/retirar fica registrado aqui. Pra criar: abra o item (Peças/Máquinas em Estoque ou clicando na vaga) e use <b>Mover</b> ou <b>Retirar</b>.
        "Criar pedido" deixa pendente pra alguém fazer; quem fez clica <b>Marcar como feito</b> e o sistema muda a posição. "Já fiz" registra na hora.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} options={[{ value: 'pendente', label: 'Pendentes' }, { value: 'feito', label: 'Feitos' }, { value: 'cancelado', label: 'Cancelados' }, { value: 'todos', label: 'Todos' }]} className="w-40" />
        <Input placeholder="Buscar item, posição, motivo, pessoa..." value={busca} onChange={(e) => setBusca(e.target.value)} className="w-72" />
        <span className="text-xs text-dark-500">{lista.length} pedido(s)</span>
      </div>
      {isLoading ? <p className="text-sm text-dark-400">Carregando...</p> : lista.length === 0 ? <p className="text-sm text-dark-500">Nenhum pedido {status === 'pendente' ? 'pendente' : ''}.</p> : (
        <div className="space-y-2">{lista.map((p) => <CartaoPedido key={p.id} p={p} onAbrirItem={(x) => ficha.abrir({ maquinaId: x.maquinaId, itemCodigo: x.itemCodigo })} />)}</div>
      )}
      {ficha.el}
    </div>
  )
}

// ── Relatórios ─────────────────────────────────────────────────────────
function hojeBr() { return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10) }
function csv(nome: string, linhas: (string | number | null | undefined)[][]) {
  const txt = '﻿' + linhas.map((l) => l.map((c) => { const s = c == null ? '' : String(c); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }).join(';')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }))
  a.download = nome
  a.click()
  URL.revokeObjectURL(a.href)
}

type RouterOutputs = inferRouterOutputs<AppRouter>
type PrevisaoAlmox = NonNullable<RouterOutputs['estoqueMov']['relatorio']['previsao']>
const NOME_PORTE: Record<string, string> = { grande: 'Grandes', medio: 'Médias', pequeno: 'Pequenas' }

// Espaço livre e previsão (João, 2026-12-16): quanto ainda cabe nos
// porta-pallets e se o que está sem lugar cabe no espaço vazio.
function EspacoLivre({ p, hoje }: { p: PrevisaoAlmox; hoje: string }) {
  const [verModelos, setVerModelos] = useState(false)
  const caixa = (rot: string, v: string | number, sub: string | null, cor = 'text-dark-100') => (
    <div key={rot} className="rounded-xl border border-dark-600 bg-dark-800 px-3 py-2">
      <p className="text-[11px] text-dark-400">{rot}</p>
      <p className={`text-xl font-bold ${cor}`}>{v}</p>
      {sub && <p className="text-[11px] text-dark-500">{sub}</p>}
    </div>
  )
  if (p.modo === 'pecas') {
    return (
      <section>
        <h3 className="text-sm font-semibold text-dark-200 mb-1">Espaço livre e previsão</h3>
        <p className="text-[11px] text-dark-400 mb-2">Previsão no ritmo de hoje: {num(p.mediaItensPorPallet)} item(ns) diferente(s) por palete usado. Nos porta-pallets que vêm do SAP (PP01…) cada posição conta como 1 lugar.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {caixa('Vagas vazias', num(p.vagasVazias), null, 'text-green-400')}
          {caixa('Lugares livres (paletes)', num(p.palletsLivres), null, 'text-green-400')}
          {caixa('Itens que ainda cabem', `≈ ${num(p.cabemItens)}`, 'itens diferentes, no ritmo de hoje', 'text-gold-400')}
          {caixa('Itens do SAP no porta-pallet', `${num(p.itensNoPortaPallet)} de ${num(p.itensSap)}`, p.guardadosEmParte ? `${p.guardadosEmParte} guardado(s) só em parte` : 'o resto fica nas prateleiras')}
        </div>
      </section>
    )
  }
  const totSem = p.porPorte.reduce((s, x) => s + x.semLugar, 0)
  const totCabe = p.porPorte.reduce((s, x) => s + x.cabem, 0)
  return (
    <section>
      <h3 className="text-sm font-semibold text-dark-200 mb-1">Espaço livre e previsão</h3>
      <p className="text-[11px] text-dark-400 mb-2">Grande ocupa a vaga inteira, média ocupa 1 palete, pequena divide o palete (conta o "cabem por palete" do Catálogo; sem número = 1). Uma grande a mais = 2 médias a menos.</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {caixa('Vagas vazias', num(p.vagasVazias), `cabem até ${num(p.cabemGrandes)} máquinas grandes`, 'text-green-400')}
        {caixa('Paletes livres', num(p.palletsLivres), `cabem até ${num(p.cabemMedias)} máquinas médias`, 'text-green-400')}
        {caixa('Máquinas sem lugar', num(totSem), totSem ? `${num(totCabe)} cabem no espaço vazio` : null, totSem ? 'text-amber-400' : 'text-dark-400')}
        {caixa('Não cabem', num(totSem - totCabe), totSem - totCabe ? 'mesmo usando todo o espaço vazio' : `sobram ${num(p.palletsSobrando)} palete(s) livre(s)`, totSem - totCabe ? 'text-red-400' : 'text-green-400')}
      </div>
      {totSem > 0 && (
        <div className="mt-2 rounded-xl border border-dark-600">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-dark-700">
            <p className="text-sm text-dark-200">
              {p.porPorte.filter((x) => x.semLugar).map((x) => `${NOME_PORTE[x.porte]}: ${num(x.cabem)} de ${num(x.semLugar)} cabem`).join(' · ')}
            </p>
            <div className="flex items-center gap-3">
              <button className="text-xs text-gold-400" onClick={() => setVerModelos(!verModelos)}>{verModelos ? 'Esconder modelos' : 'Ver por modelo'}</button>
              <button className="text-xs text-gold-400 flex items-center gap-1" onClick={() => csv(`almoxarifado-previsao-${hoje}.csv`, [['Modelo', 'Tamanho', 'Sem lugar', 'Cabem', 'Não cabem'], ...p.porModelo.map((m) => [m.modelo, NOME_PORTE[m.porte] ?? m.porte, m.qtd, m.cabem, m.sobram])])}><Download size={12} />Excel</button>
            </div>
          </div>
          {verModelos && (
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-dark-800"><tr className="text-[11px] text-dark-400 text-left"><th className="px-3 py-1.5">Modelo</th><th className="px-2">Tamanho</th><th className="px-2">Sem lugar</th><th className="px-2">Cabem</th><th className="px-2">Não cabem</th></tr></thead>
                <tbody className="divide-y divide-dark-700">
                  {p.porModelo.map((m) => (
                    <tr key={m.porte + m.modelo} className="text-dark-200">
                      <td className="px-3 py-1.5">{m.modelo}</td><td className="px-2 text-xs">{NOME_PORTE[m.porte] ?? m.porte}{m.porte === 'pequeno' && m.porPallet > 1 ? ` (${m.porPallet}/palete)` : ''}</td>
                      <td className="px-2">{num(m.qtd)}</td><td className="px-2 text-green-400">{num(m.cabem)}</td><td className={`px-2 ${m.sobram ? 'text-red-400' : 'text-dark-500'}`}>{num(m.sobram)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-3 py-1.5 text-[11px] text-dark-500">Ordem da conta: primeiro as grandes (só elas precisam da vaga inteira), depois pequenas e médias, do modelo com mais máquinas para o com menos.</p>
            </div>
          )}
        </div>
      )}
      {p.tamanhosDiferentes.length > 0 && (
        <div className="mt-2 rounded-xl border border-amber-700/50 bg-amber-900/10 px-3 py-2">
          <p className="text-sm font-medium text-amber-300 flex items-center gap-1.5"><AlertTriangle size={14} />{p.tamanhosDiferentes.length} modelo(s) cadastrado(s) com tamanhos diferentes</p>
          <p className="text-[11px] text-dark-400 mb-1">O mesmo modelo deveria ter um tamanho só — isso muda quanto cabe. Corrija o tamanho na máquina (Máquinas em Estoque).</p>
          <p className="text-xs text-dark-200">{p.tamanhosDiferentes.map((t) => `${t.modelo}: ${[t.pequeno && `${t.pequeno} pequena(s)`, t.medio && `${t.medio} média(s)`, t.grande && `${t.grande} grande(s)`].filter(Boolean).join(', ')}`).join(' · ')}</p>
        </div>
      )}
    </section>
  )
}

export function AbaRelatorios() {
  const hoje = hojeBr()
  const [de, setDe] = useState(hoje.slice(0, 8) + '01')
  const [ate, setAte] = useState(hoje)
  const [alertaAberto, setAlertaAberto] = useState<string | null>(null)
  const [tipoMov, setTipoMov] = useState('')
  const [pessoaMov, setPessoaMov] = useState('')
  const [buscaMov, setBuscaMov] = useState('')
  const { data, isLoading } = trpc.estoqueMov.relatorio.useQuery({ de, ate }, { enabled: !!de && !!ate && de <= ate })
  const ficha = useFicha()
  const movs = useMemo(() => {
    const t = buscaMov.trim().toLowerCase()
    return (data?.movimentos ?? []).filter((m) => (!tipoMov || m.tipo === tipoMov) && (!pessoaMov || (m.quem ?? '—') === pessoaMov) && (!t || [m.item, m.local, m.motivo].some((x) => x?.toLowerCase().includes(t))))
  }, [data, tipoMov, pessoaMov, buscaMov])
  const r = data?.resumo
  const totalPaletes = (data?.ocupacao ?? []).filter((o) => o.tipo !== 'estante').reduce((s, o) => s + o.paletes, 0)
  const usados = (data?.ocupacao ?? []).filter((o) => o.tipo !== 'estante').reduce((s, o) => s + o.paletesUsados, 0)
  const atalho = (dias: number) => { const d = new Date(Date.now() - 3 * 3600_000 - dias * 86400_000).toISOString().slice(0, 10); setDe(d); setAte(hoje) }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-2">
        <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} className="w-40" />
        <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="w-40" />
        <Button size="sm" variant="secondary" onClick={() => { setDe(hoje); setAte(hoje) }}>Hoje</Button>
        <Button size="sm" variant="secondary" onClick={() => atalho(6)}>7 dias</Button>
        <Button size="sm" variant="secondary" onClick={() => { setDe(hoje.slice(0, 8) + '01'); setAte(hoje) }}>Este mês</Button>
        <Button size="sm" variant="secondary" onClick={() => atalho(89)}>90 dias</Button>
      </div>
      {isLoading || !data || !r ? <p className="text-sm text-dark-400">Carregando...</p> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {([
              ['Entradas', r.entradas, data.comPecas ? `${num(r.qtdEntrou)} un.` : null, 'text-green-400'],
              ['Saídas', r.saidas, data.comPecas ? `${num(r.qtdSaiu)} un.` : null, 'text-red-400'],
              ['Pedidos criados', r.pedidosCriados, null, 'text-dark-100'],
              ['Pedidos feitos', r.pedidosFeitos, null, 'text-green-400'],
              ['Cancelados', r.pedidosCancelados, null, 'text-dark-400'],
              ['Pendentes agora', r.pendentesAgora, null, r.pendentesAgora ? 'text-amber-400' : 'text-dark-400'],
              ['Tempo médio p/ fazer', r.tempoMedioHoras == null ? '—' : r.tempoMedioHoras < 24 ? `${num(r.tempoMedioHoras)} h` : `${num(Math.round((r.tempoMedioHoras / 24) * 10) / 10)} dias`, null, 'text-dark-100'],
              ['Paletes ocupados', `${Math.round(totalPaletes ? (usados / totalPaletes) * 100 : 0)}%`, `${num(Math.round(usados))} de ${num(totalPaletes)}`, 'text-gold-400'],
            ] as const).map(([rot, v, sub, cor]) => (
              <div key={rot} className="rounded-xl border border-dark-600 bg-dark-800 px-3 py-2">
                <p className="text-[11px] text-dark-400">{rot}</p>
                <p className={`text-xl font-bold ${cor}`}>{v}</p>
                {sub && <p className="text-[11px] text-dark-500">{sub}</p>}
              </div>
            ))}
          </div>

          <section>
            <h3 className="text-sm font-semibold text-dark-200 mb-2 flex items-center gap-1.5"><AlertTriangle size={14} className="text-amber-400" />Alertas (como está agora)</h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {data.alertas.map((a) => (
                <button key={a.chave} onClick={() => setAlertaAberto(alertaAberto === a.chave ? null : a.chave)}
                  className={`text-left rounded-xl border px-3 py-2 transition-colors ${alertaAberto === a.chave ? 'border-gold-500' : a.linhas.length ? 'border-amber-700/50 bg-amber-900/10 hover:border-amber-500' : 'border-dark-600 bg-dark-800'}`}>
                  <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium text-dark-100">{a.titulo}</p><span className={`text-lg font-bold ${a.linhas.length ? 'text-amber-400' : 'text-dark-500'}`}>{a.linhas.length}</span></div>
                  <p className="text-[11px] text-dark-400">{a.explicacao}</p>
                </button>
              ))}
            </div>
            {(() => {
              const a = data.alertas.find((x) => x.chave === alertaAberto)
              if (!a) return null
              return (
                <div className="mt-2 rounded-xl border border-dark-600">
                  <div className="flex items-center justify-between px-3 py-2 border-b border-dark-700">
                    <p className="text-sm font-semibold text-dark-100">{a.titulo} ({a.linhas.length})</p>
                    {a.linhas.length > 0 && <button className="text-xs text-gold-400 flex items-center gap-1" onClick={() => csv(`almoxarifado-${a.chave}-${hoje}.csv`, [['Item', 'Descrição', 'Detalhe'], ...a.linhas.map((l) => [l.item, l.nome, l.detalhe])])}><Download size={12} />Excel</button>}
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-dark-700">
                    {a.linhas.length === 0 ? <p className="px-3 py-2 text-sm text-dark-500">Nada aqui. 👍</p> : a.linhas.map((l, i) => (
                      <button key={i} onClick={() => ficha.abrir({ maquinaId: l.maquinaId, itemCodigo: l.item })} className="w-full text-left px-3 py-2 text-sm hover:bg-dark-700">
                        <span className="font-medium text-dark-100">{l.item}</span>{l.nome && <span className="text-dark-400"> · {l.nome}</span>}
                        <span className="block text-xs text-dark-400">{l.detalhe}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            })()}
          </section>

          {data.previsao && <EspacoLivre p={data.previsao} hoje={hoje} />}

          <div className="grid lg:grid-cols-2 gap-4">
            <section>
              <h3 className="text-sm font-semibold text-dark-200 mb-2">Ocupação por porta-pallet e estante</h3>
              <div className="rounded-xl border border-dark-600 divide-y divide-dark-700">
                {data.ocupacao.map((o) => (
                  <div key={o.id} className="px-3 py-2 text-sm">
                    <div className="flex justify-between gap-2"><b className="text-dark-100">{o.tipo === 'estante' ? `Estante ${o.codigo}` : o.codigo}</b><span className="text-dark-300 text-right">{o.tipo === 'estante' ? `${o.pct}% · ${o.paletesUsados}/${o.paletes} caixas com item · ${o.vagasVazias} livre(s)` : `${o.pct}% · ${num(o.paletesUsados)}/${o.paletes} paletes · ${o.vagasVazias} vaga(s) vazia(s) · ${o.palletsLivres} palete(s) livre(s)`}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-dark-700"><div className={`h-1.5 rounded-full ${o.pct >= 90 ? 'bg-red-500' : o.pct >= 70 ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${Math.min(o.pct, 100)}%` }} /></div>
                  </div>
                ))}
                {data.ocupacao.length === 0 && <p className="px-3 py-2 text-sm text-dark-500">Nenhum porta-pallet.</p>}
              </div>
            </section>
            <section>
              <h3 className="text-sm font-semibold text-dark-200 mb-2">Quem movimentou no período</h3>
              <div className="rounded-xl border border-dark-600 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-[11px] text-dark-400 text-left"><th className="px-3 py-1.5">Pessoa</th><th className="px-2">Entradas</th><th className="px-2">Saídas</th><th className="px-2">Pedidos criados</th><th className="px-2">Pedidos feitos</th></tr></thead>
                  <tbody className="divide-y divide-dark-700">
                    {data.porPessoa.map((p) => (
                      <tr key={p.nome} className="text-dark-200 hover:bg-dark-700 cursor-pointer" onClick={() => setPessoaMov(pessoaMov === p.nome ? '' : p.nome)}>
                        <td className="px-3 py-1.5">{p.nome}</td><td className="px-2">{p.entradas}</td><td className="px-2">{p.saidas}</td><td className="px-2">{p.pedidosCriados}</td><td className="px-2">{p.pedidosFeitos}</td>
                      </tr>
                    ))}
                    {data.porPessoa.length === 0 && <tr><td colSpan={5} className="px-3 py-2 text-dark-500">Ninguém movimentou nada no período.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-dark-200">Movimentações do período ({movs.length}{data.totalMovimentos > data.movimentos.length ? ` de ${data.totalMovimentos}` : ''})</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={tipoMov} onChange={(e) => setTipoMov(e.target.value)} options={[{ value: '', label: 'Todos os tipos' }, { value: 'entrada', label: 'Entradas' }, { value: 'saida', label: 'Saídas' }, { value: 'reservada', label: 'Reservas' }, { value: 'desvinculada', label: 'Liberações' }]} className="w-36" />
                <Select value={pessoaMov} onChange={(e) => setPessoaMov(e.target.value)} options={[{ value: '', label: 'Todas as pessoas' }, ...data.porPessoa.map((p) => ({ value: p.nome, label: p.nome }))]} className="w-40" />
                <Input placeholder="Buscar item ou posição..." value={buscaMov} onChange={(e) => setBuscaMov(e.target.value)} className="w-52" />
                <Button size="sm" variant="secondary" disabled={!movs.length} onClick={() => csv(`almoxarifado-movimentacoes-${de}-a-${ate}.csv`, [['Data', 'Tipo', 'Item', 'Posição', 'Quantidade', 'Pessoa', 'Pedido de mudança', 'Motivo'], ...movs.map((m) => [formatDateTime(m.createdAt), MOV[m.tipo]?.label ?? m.tipo, m.item, m.local, m.quantidade, m.quem, m.pedidoId ? `#${m.pedidoId}` : '', m.motivo])])}><Download size={13} className="mr-1" />Excel</Button>
              </div>
            </div>
            <div className="rounded-xl border border-dark-600 overflow-x-auto max-h-[32rem] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-dark-800"><tr className="text-[11px] text-dark-400 text-left"><th className="px-3 py-1.5">Quando</th><th className="px-2">Tipo</th><th className="px-2">Item</th><th className="px-2">Posição</th>{data.comPecas && <th className="px-2">Qtd.</th>}<th className="px-2">Quem</th><th className="px-2">Motivo</th></tr></thead>
                <tbody className="divide-y divide-dark-700">
                  {movs.slice(0, 500).map((m) => (
                    <tr key={m.id} className="text-dark-200 align-top">
                      <td className="px-3 py-1.5 whitespace-nowrap text-xs">{formatDateTime(m.createdAt)}</td>
                      <td className={`px-2 text-xs ${MOV[m.tipo]?.cor}`}>{({ entrada: 'Entrada', saida: 'Saída', reservada: 'Reserva', desvinculada: 'Liberação' } as Record<string, string>)[m.tipo] ?? m.tipo}</td>
                      <td className="px-2"><button className="hover:text-gold-400" onClick={() => ficha.abrir({ maquinaId: m.maquinaId, itemCodigo: m.item })}>{m.item}</button></td>
                      <td className="px-2 text-xs">{m.local}</td>
                      {data.comPecas && <td className="px-2">{num(m.quantidade)}</td>}
                      <td className="px-2 text-xs">{m.quem ?? '—'}</td>
                      <td className="px-2 text-xs text-dark-400">{m.pedidoId ? `#${m.pedidoId} ` : ''}{m.motivo}</td>
                    </tr>
                  ))}
                  {movs.length === 0 && <tr><td colSpan={7} className="px-3 py-2 text-dark-500">Nenhuma movimentação no período.</td></tr>}
                </tbody>
              </table>
            </div>
            {movs.length > 500 && <p className="text-xs text-dark-500 mt-1">Mostrando 500 — o Excel leva todas.</p>}
          </section>

          <section>
            <h3 className="text-sm font-semibold text-dark-200 mb-2">Pedidos de mudança criados no período ({data.pedidos.length})</h3>
            <div className="space-y-2">{data.pedidos.slice(0, 100).map((p) => <CartaoPedido key={p.id} p={p} onAbrirItem={(x) => ficha.abrir({ maquinaId: x.maquinaId, itemCodigo: x.itemCodigo })} />)}</div>
            {data.pedidos.length === 0 && <p className="text-sm text-dark-500">Nenhum pedido no período.</p>}
          </section>
        </>
      )}
      {ficha.el}
    </div>
  )
}
