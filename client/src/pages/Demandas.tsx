import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus, Lock, Users, Settings2, Archive } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import { Input } from '../components/ui/Input'
import DemandasBoard from '../components/DemandasBoard'
import DemandaModal from '../components/DemandaModal'
import MeuDia from '../components/demandas/MeuDia'
import Rotinas from '../components/demandas/Rotinas'
import Acompanhamento from '../components/demandas/Acompanhamento'
import PessoaSelect from '../components/demandas/PessoaSelect'
import { PRIORIDADES } from '../components/demandas/prioridade'
import ComoUsarPrioridades from '../components/demandas/ComoUsarPrioridades'

type Aba = 'meu_dia' | 'quadro' | 'rotinas' | 'acompanhamento'

// Demandas estilo Trello (João/Jéssica, 2026-12-07) — mesma tela em
// /admin/demandas e /vendedor/demandas. Quadros por equipe (podem ser
// privados), cartões com prioridade/checklist/espera, Meu dia, Rotinas e
// Acompanhamento (gestor).
export default function Demandas() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const utils = trpc.useUtils()

  const [aba, setAba] = useState<Aba>('meu_dia')
  const { data: quadros } = trpc.demandas.quadros.listar.useQuery()
  const [quadroId, setQuadroId] = useState<number | null>(() => Number(localStorage.getItem('demandas_quadro')) || null)
  const quadro = quadros?.find((q) => q.id === quadroId) ?? quadros?.[0]
  useEffect(() => {
    if (quadro && quadro.id !== quadroId) setQuadroId(quadro.id)
  }, [quadro?.id])
  useEffect(() => {
    if (quadroId) localStorage.setItem('demandas_quadro', String(quadroId))
  }, [quadroId])

  const { data: estagios } = trpc.demandas.estagiosListar.useQuery({ quadroId: quadro?.id ?? 0 }, { enabled: !!quadro })
  const { data: demandas } = trpc.demandas.listar.useQuery({ quadroId: quadro?.id ?? 0 }, { enabled: !!quadro })

  // filtros do quadro
  const [verExplicacao, setVerExplicacao] = useState(false)
  const [filtroPrioridade, setFiltroPrioridade] = useState<string>('')
  const [busca, setBusca] = useState('')
  const demandasFiltradas = useMemo(
    () =>
      (demandas ?? []).filter(
        (d) =>
          (!filtroPrioridade || d.prioridade === filtroPrioridade) &&
          (!busca.trim() || d.titulo.toLowerCase().includes(busca.trim().toLowerCase()))
      ),
    [demandas, filtroPrioridade, busca]
  )

  const [modal, setModal] = useState<{ id: number | null; quadroId: number; estagioId?: number | null } | null>(null)
  const [quadroModal, setQuadroModal] = useState<null | { id?: number; nome: string; privado: boolean; membros: number[] }>(null)
  const [novoMembro, setNovoMembro] = useState<number | null>(null)

  const moverMut = trpc.demandas.mover.useMutation({
    onMutate: async (input) => {
      const chave = { quadroId: quadro?.id ?? 0 }
      await utils.demandas.listar.cancel(chave)
      const anterior = utils.demandas.listar.getData(chave)
      utils.demandas.listar.setData(chave, (old) => old?.map((d) => (d.id === input.id ? { ...d, estagioId: input.estagioId, ordem: input.ordem } : d)))
      return { anterior, chave }
    },
    onError: (e, _i, ctx) => {
      if (ctx?.anterior) utils.demandas.listar.setData(ctx.chave, ctx.anterior)
      toast.error(e.message)
    },
    onSettled: () => {
      utils.demandas.listar.invalidate()
      utils.demandas.meuDia.invalidate()
    },
  })
  const fases = () => utils.demandas.estagiosListar.invalidate()
  const estagioCriarMut = trpc.demandas.estagioCriar.useMutation({ onSuccess: fases, onError: (e) => toast.error(e.message) })
  const estagioRenomearMut = trpc.demandas.estagioRenomear.useMutation({ onSuccess: fases, onError: (e) => toast.error(e.message) })
  const estagioExcluirMut = trpc.demandas.estagioExcluir.useMutation({ onSuccess: fases, onError: (e) => toast.error(e.message) })
  const salvarQuadroMut = trpc.demandas.quadros.salvar.useMutation({
    onSuccess: (r) => {
      toast.success('Quadro salvo')
      setQuadroModal(null)
      utils.demandas.quadros.listar.invalidate()
      setQuadroId(r.id)
      setAba('quadro')
    },
    onError: (e) => toast.error(e.message),
  })
  const arquivarMut = trpc.demandas.quadros.arquivar.useMutation({
    onSuccess: () => {
      toast.success('Quadro arquivado')
      setQuadroModal(null)
      setQuadroId(null)
      utils.demandas.quadros.listar.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const { data: pessoas } = trpc.demandas.pessoas.useQuery(undefined, { enabled: !!quadroModal })

  const abas: { id: Aba; label: string }[] = [
    { id: 'meu_dia', label: '☀️ Meu dia' },
    { id: 'quadro', label: '🗂️ Quadros' },
    { id: 'rotinas', label: '🔁 Rotinas' },
    ...(isAdmin ? [{ id: 'acompanhamento' as Aba, label: '👀 Acompanhamento' }] : []),
  ]

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h1 className="font-heading text-2xl text-dark-50 font-bold">Demandas</h1>
          <p className="text-sm text-dark-400 mt-0.5">Suas tarefas do dia a dia, como um Trello. Cada um vê só os próprios cartões — coloque outra pessoa no cartão quando ela precisar ver.</p>
        </div>
        <div className="flex items-center gap-2">
        <Button variant="secondary" onClick={() => setVerExplicacao(true)}>
          ❓ Como funcionam as prioridades
        </Button>
        {quadro && (
          <Button onClick={() => setModal({ id: null, quadroId: quadro.id })}>
            <Plus size={16} /> Novo cartão
          </Button>
        )}
        </div>
      </div>

      <div className="flex gap-1 border-b border-dark-700 mb-4 overflow-x-auto">
        {abas.map((a) => (
          <button
            key={a.id}
            onClick={() => setAba(a.id)}
            className={`px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors ${
              aba === a.id ? 'border-gold-500 text-gold-400' : 'border-transparent text-dark-400 hover:text-dark-200'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>

      {(aba === 'quadro' || aba === 'rotinas') && (
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          {(quadros ?? []).map((q) => (
            <button
              key={q.id}
              onClick={() => setQuadroId(q.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                quadro?.id === q.id ? 'border-gold-500 bg-gold-700/20 text-gold-200' : 'border-dark-600 text-dark-300 hover:text-dark-100'
              }`}
            >
              {q.membros.length > 0 ? <Lock size={12} /> : <Users size={12} />}
              {q.nome}
            </button>
          ))}
          <button
            onClick={() => setQuadroModal({ nome: '', privado: false, membros: [] })}
            className="inline-flex items-center gap-1 rounded-lg border border-dashed border-dark-600 px-3 py-1.5 text-sm text-dark-400 hover:text-gold-400"
          >
            <Plus size={13} /> Novo quadro
          </button>
          {quadro?.podeGerenciar && (
            <button
              onClick={() => setQuadroModal({ id: quadro.id, nome: quadro.nome, privado: quadro.membros.length > 0, membros: quadro.membros.map((m) => m.id) })}
              className="text-dark-500 hover:text-gold-400 ml-1"
              title="Configurar quadro"
            >
              <Settings2 size={16} />
            </button>
          )}
          {quadro && (
            <span className="text-[11px] text-dark-500 ml-1">
              {quadro.membros.length > 0 ? `Quadro de: ${quadro.membros.map((m) => m.name.split(' ')[0]).join(', ')}` : 'Quadro da empresa toda'} · você vê só os seus cartões
            </span>
          )}
        </div>
      )}

      {aba === 'meu_dia' && <MeuDia onAbrir={(d) => setModal({ id: d.id, quadroId: d.quadroId ?? quadro?.id ?? 0 })} />}

      {aba === 'quadro' &&
        (!quadro || !estagios || !demandas ? (
          <div className="text-dark-500 text-sm">Carregando...</div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4 flex-wrap">
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar cartão..."
                className="bg-dark-800 border border-dark-600 rounded-lg px-3 py-1.5 text-sm text-dark-100 placeholder-dark-500 focus:outline-none focus:border-gold-600 w-56"
              />
              <div className="flex gap-1">
                <button
                  onClick={() => setFiltroPrioridade('')}
                  className={`rounded-full border px-2 py-0.5 text-xs ${!filtroPrioridade ? 'border-gold-500 text-gold-300' : 'border-dark-600 text-dark-400'}`}
                >
                  Todas
                </button>
                {PRIORIDADES.map((p) => (
                  <button
                    key={p.value}
                    title={p.significado}
                    onClick={() => setFiltroPrioridade(filtroPrioridade === p.value ? '' : p.value)}
                    className={`rounded-full border px-2 py-0.5 text-xs ${filtroPrioridade === p.value ? p.chip : 'border-dark-600 text-dark-400'}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <DemandasBoard
              estagios={estagios}
              demandas={demandasFiltradas}
              podeGerenciarFases={!!quadro.podeGerenciar}
              onAbrirDemanda={(id) => setModal({ id, quadroId: quadro.id })}
              onNovoCartao={(estagioId) => setModal({ id: null, quadroId: quadro.id, estagioId })}
              onMover={(demandaId, estagioId, ordem) => moverMut.mutate({ id: demandaId, estagioId, ordem })}
              onNovaFaseEm={(nome) => estagioCriarMut.mutate({ quadroId: quadro.id, nome })}
              onRenomearFase={(id, nome) => estagioRenomearMut.mutate({ id, nome })}
              onExcluirFase={(id) => estagioExcluirMut.mutate({ id })}
            />
            <p className="text-[11px] text-dark-500 mt-2">
              Prioridades: {PRIORIDADES.map((p) => `${p.label} = ${p.significado.toLowerCase()}`).join(' · ')}.{' '}
              <button onClick={() => setVerExplicacao(true)} className="text-gold-400 hover:underline">
                Ver explicação com exemplos
              </button>
            </p>
          </>
        ))}

      {aba === 'rotinas' && quadro && <Rotinas quadroId={quadro.id} onAbrir={(id) => setModal({ id, quadroId: quadro.id })} />}
      {aba === 'acompanhamento' && isAdmin && <Acompanhamento onAbrir={(id) => setModal({ id, quadroId: quadro?.id ?? 0 })} />}
      <ComoUsarPrioridades open={verExplicacao} onClose={() => setVerExplicacao(false)} />

      {modal && (
        <DemandaModal open onClose={() => setModal(null)} demandaId={modal.id} quadroId={modal.quadroId} estagioIdInicial={modal.estagioId} />
      )}

      <Modal open={!!quadroModal} onClose={() => setQuadroModal(null)} title={quadroModal?.id ? 'Configurar quadro' : 'Novo quadro'}>
        {quadroModal && (
          <div className="space-y-4">
            <Input label="Nome do quadro" value={quadroModal.nome} onChange={(e) => setQuadroModal({ ...quadroModal, nome: e.target.value })} placeholder="Financeiro, Compras, Minhas tarefas..." />
            <div className="space-y-2">
              <label className="text-sm text-dark-200 font-medium">Quem pode usar este quadro?</label>
              <p className="text-[11px] text-dark-500">Mesmo num quadro da empresa toda, cada pessoa vê só os cartões dela (ou em que foi colocada).</p>
              <div className="flex gap-2">
                <button
                  onClick={() => setQuadroModal({ ...quadroModal, privado: false })}
                  className={`flex-1 rounded-lg border p-2 text-sm ${!quadroModal.privado ? 'border-gold-500 bg-gold-700/20 text-gold-200' : 'border-dark-600 text-dark-400'}`}
                >
                  <Users size={14} className="inline mr-1" /> Todos da empresa
                </button>
                <button
                  onClick={() => setQuadroModal({ ...quadroModal, privado: true })}
                  className={`flex-1 rounded-lg border p-2 text-sm ${quadroModal.privado ? 'border-gold-500 bg-gold-700/20 text-gold-200' : 'border-dark-600 text-dark-400'}`}
                >
                  <Lock size={14} className="inline mr-1" /> Só pessoas escolhidas
                </button>
              </div>
              {quadroModal.privado && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {quadroModal.membros.map((id) => (
                      <span key={id} className="inline-flex items-center gap-1 rounded-full bg-gold-700/20 text-gold-100 text-xs px-2 py-0.5">
                        {pessoas?.find((p) => p.id === id)?.name ?? `#${id}`}
                        <button onClick={() => setQuadroModal({ ...quadroModal, membros: quadroModal.membros.filter((m) => m !== id) })} className="hover:text-white">
                          ×
                        </button>
                      </span>
                    ))}
                    {quadroModal.membros.length === 0 && <span className="text-xs text-dark-500">Só você, por enquanto (quadro pessoal).</span>}
                  </div>
                  <PessoaSelect
                    label="Adicionar pessoa"
                    value={novoMembro}
                    onChange={(id) => {
                      if (id && !quadroModal.membros.includes(id)) setQuadroModal({ ...quadroModal, membros: [...quadroModal.membros, id] })
                      setNovoMembro(null)
                    }}
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between">
              {quadroModal.id ? (
                <Button variant="danger" size="sm" onClick={() => arquivarMut.mutate({ id: quadroModal.id! })} loading={arquivarMut.isPending}>
                  <Archive size={14} /> Arquivar
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setQuadroModal(null)}>
                  Cancelar
                </Button>
                <Button
                  loading={salvarQuadroMut.isPending}
                  onClick={() => {
                    if (!quadroModal.nome.trim()) return toast.error('Dê um nome ao quadro.')
                    salvarQuadroMut.mutate({
                      id: quadroModal.id,
                      nome: quadroModal.nome.trim(),
                      membrosIds: quadroModal.privado ? (quadroModal.membros.length ? quadroModal.membros : [user!.id]) : [],
                    })
                  }}
                >
                  Salvar
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
