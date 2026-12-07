import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Paperclip, Trash2, X, CheckSquare, Plus, Hourglass, ShieldCheck } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Input, Textarea } from './ui/Input'
import PessoaSelect from './demandas/PessoaSelect'
import { PRIORIDADES, infoPrioridade, type Prioridade } from './demandas/prioridade'
import ComoUsarPrioridades from './demandas/ComoUsarPrioridades'

// Cartão de demanda estilo Trello (2026-12-07): criar (demandaId null) ou
// abrir um existente. O cartão é pessoal: só vê quem criou, o responsável,
// quem está sendo esperado e as pessoas adicionadas em "Pessoas no cartão".
export default function DemandaModal({
  open,
  onClose,
  demandaId,
  quadroId,
  estagioIdInicial,
}: {
  open: boolean
  onClose: () => void
  demandaId: number | null
  quadroId: number
  estagioIdInicial?: number | null
}) {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const utils = trpc.useUtils()

  const [titulo, setTitulo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [responsavel, setResponsavel] = useState<number | null>(null)
  const [prioridade, setPrioridade] = useState<Prioridade>('normal')
  const [dataLimite, setDataLimite] = useState('')
  const [lembreteEm, setLembreteEm] = useState('')
  const [aguardandoTipo, setAguardandoTipo] = useState<'nenhum' | 'pessoa' | 'aprovacao'>('nenhum')
  const [aguardandoUser, setAguardandoUser] = useState<number | null>(null)
  const [mostrarPainelFinanceiro, setMostrarPainelFinanceiro] = useState(false)
  const [checklistNovo, setChecklistNovo] = useState<string[]>([])
  const [itemTexto, setItemTexto] = useState('')
  const [comentario, setComentario] = useState('')
  const [enviandoArquivo, setEnviandoArquivo] = useState(false)
  const [confirmarExclusao, setConfirmarExclusao] = useState(false)
  const [participantes, setParticipantes] = useState<number[]>([])
  const [novoParticipante, setNovoParticipante] = useState<number | null>(null)
  const [verExplicacao, setVerExplicacao] = useState(false)
  const { data: pessoas } = trpc.demandas.pessoas.useQuery(undefined, { enabled: open })

  const { data: detalhe } = trpc.demandas.detalhe.useQuery({ id: demandaId! }, { enabled: !!demandaId && open })

  useEffect(() => {
    if (!open) return
    setConfirmarExclusao(false)
    setItemTexto('')
    if (demandaId && detalhe) {
      setTitulo(detalhe.titulo)
      setDescricao(detalhe.descricao ?? '')
      setResponsavel(detalhe.atribuidoParaId ?? null)
      setPrioridade((detalhe.prioridade as Prioridade) ?? 'normal')
      setDataLimite(detalhe.dataLimite ?? '')
      setLembreteEm(detalhe.lembreteEm ?? '')
      setAguardandoTipo(detalhe.aguardandoUserId ? ((detalhe.aguardandoTipo as 'pessoa' | 'aprovacao') ?? 'pessoa') : 'nenhum')
      setAguardandoUser(detalhe.aguardandoUserId ?? null)
      setMostrarPainelFinanceiro(detalhe.mostrarPainelFinanceiro)
      setParticipantes(detalhe.participantes.map((p) => p.userId))
    } else if (!demandaId) {
      setTitulo('')
      setDescricao('')
      setResponsavel(user?.id ?? null)
      setPrioridade('normal')
      setDataLimite('')
      setLembreteEm('')
      setAguardandoTipo('nenhum')
      setAguardandoUser(null)
      setMostrarPainelFinanceiro(false)
      setChecklistNovo([])
      setParticipantes([])
    }
  }, [open, detalhe, demandaId])

  function invalidarTudo() {
    utils.demandas.listar.invalidate()
    utils.demandas.meuDia.invalidate()
    utils.demandas.painelFinanceiro.invalidate()
    if (demandaId) utils.demandas.detalhe.invalidate({ id: demandaId })
  }
  const erro = (e: { message: string }) => toast.error(e.message)

  const criarMut = trpc.demandas.criar.useMutation({
    onSuccess() {
      toast.success('Cartão criado')
      invalidarTudo()
      onClose()
    },
    onError: erro,
  })
  const editarMut = trpc.demandas.editar.useMutation({
    onSuccess() {
      toast.success('Cartão atualizado')
      invalidarTudo()
    },
    onError: erro,
  })
  const excluirMut = trpc.demandas.excluir.useMutation({
    onSuccess() {
      toast.success('Cartão excluído')
      invalidarTudo()
      onClose()
    },
    onError: erro,
  })
  const liberarMut = trpc.demandas.liberarEspera.useMutation({
    onSuccess() {
      toast.success('Pronto! Avisamos o responsável.')
      invalidarTudo()
    },
    onError: erro,
  })
  const concluirMut = trpc.demandas.concluir.useMutation({
    onSuccess() {
      toast.success('Concluído')
      invalidarTudo()
    },
    onError: erro,
  })
  const ckAdd = trpc.demandas.checklistAdicionar.useMutation({ onSuccess: invalidarTudo, onError: erro })
  const ckMarcar = trpc.demandas.checklistMarcar.useMutation({ onSuccess: invalidarTudo, onError: erro })
  const ckExcluir = trpc.demandas.checklistExcluir.useMutation({ onSuccess: invalidarTudo, onError: erro })
  const comentarMut = trpc.demandas.comentar.useMutation({
    onSuccess() {
      setComentario('')
      invalidarTudo()
    },
    onError: erro,
  })
  const anexarMut = trpc.demandas.anexar.useMutation({ onSuccess: invalidarTudo, onError: erro })
  const excluirAnexoMut = trpc.demandas.excluirAnexo.useMutation({ onSuccess: invalidarTudo })

  const podeEditar = !demandaId || !!detalhe?.podeEditar

  function handleSalvar() {
    if (!titulo.trim()) return toast.error('Dê um título pro cartão')
    if (aguardandoTipo !== 'nenhum' && !aguardandoUser) return toast.error('Escolha de quem você está esperando.')
    const esperando =
      aguardandoTipo === 'nenhum' ? { aguardandoTipo: null, aguardandoUserId: null } : { aguardandoTipo, aguardandoUserId: aguardandoUser }
    if (demandaId) {
      editarMut.mutate({
        id: demandaId,
        titulo,
        descricao,
        atribuidoParaId: responsavel,
        prioridade,
        dataLimite: dataLimite || null,
        lembreteEm: lembreteEm || null,
        ...esperando,
        mostrarPainelFinanceiro,
        participantesIds: participantes,
      })
    } else {
      criarMut.mutate({
        quadroId,
        estagioId: estagioIdInicial ?? undefined,
        titulo,
        descricao: descricao || undefined,
        atribuidoParaId: responsavel ?? undefined,
        prioridade,
        dataLimite: dataLimite || undefined,
        lembreteEm: lembreteEm || undefined,
        ...esperando,
        mostrarPainelFinanceiro,
        checklist: checklistNovo,
        participantesIds: participantes,
      })
    }
  }

  function adicionarItem() {
    const t = itemTexto.trim()
    if (!t) return
    if (demandaId) ckAdd.mutate({ demandaId, texto: t })
    else setChecklistNovo((l) => [...l, t])
    setItemTexto('')
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !demandaId) return
    setEnviandoArquivo(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const token = localStorage.getItem('odin_token')
      const resp = await fetch('/upload/demanda-anexo', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error ?? 'Falha no upload')
      anexarMut.mutate({ demandaId, nomeArquivo: json.nome, path: json.path, tamanho: json.tamanho })
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setEnviandoArquivo(false)
      e.target.value = ''
    }
  }

  const checklist = demandaId ? (detalhe?.checklist ?? []) : checklistNovo.map((texto, i) => ({ id: -i - 1, texto, feito: false }))
  const feitos = checklist.filter((c) => c.feito).length
  const souEsperado = !!detalhe && detalhe.aguardandoUserId === user?.id

  return (
    <>
    <Modal open={open} onClose={onClose} title={demandaId ? (detalhe?.quadro?.nome ? `Cartão · ${detalhe.quadro.nome}` : 'Cartão') : 'Novo cartão'} size="lg">
      <div className="space-y-4">
        {/* Quem está sendo esperado responde direto aqui */}
        {souEsperado && (
          <div className="rounded-xl border border-purple-600/40 bg-purple-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-purple-100">
              {detalhe!.aguardandoTipo === 'aprovacao' ? '🛡️ Este cartão precisa da sua aprovação.' : '⏳ Estão esperando você neste cartão.'}
            </p>
            <Button size="sm" onClick={() => liberarMut.mutate({ id: demandaId! })} loading={liberarMut.isPending}>
              {detalhe!.aguardandoTipo === 'aprovacao' ? '✅ Aprovar' : '✅ Já fiz a minha parte'}
            </Button>
          </div>
        )}

        {podeEditar ? (
          <>
            <Input label="Título" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="O que precisa ser feito" />

            {/* Prioridade */}
            <div>
              <div className="flex items-center justify-between">
                <label className="text-sm text-dark-200 font-medium">Prioridade</label>
                <button type="button" onClick={() => setVerExplicacao(true)} className="text-[11px] text-gold-400 hover:text-gold-300">
                  ❓ O que é cada uma?
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-1">
                {PRIORIDADES.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    title={p.significado}
                    onClick={() => setPrioridade(p.value)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-all ${
                      prioridade === p.value ? `${p.chip} ring-2 ring-gold-500/60` : 'border-dark-600 text-dark-400 hover:text-dark-200'
                    }`}
                  >
                    <span className={`inline-block h-2 w-2 rounded-full mr-1.5 ${p.cor}`} />
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-dark-500 mt-1">{infoPrioridade(prioridade).significado}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <PessoaSelect label="Responsável (quem faz)" value={responsavel} onChange={setResponsavel} vazio="Eu mesmo" />
              <Input label="Prazo" type="date" value={dataLimite} onChange={(e) => setDataLimite(e.target.value)} />
            </div>

            {/* Pessoas no cartão: sem ninguém, o cartão é só seu */}
            <div className="rounded-xl border border-dark-700 p-3 space-y-2">
              <label className="text-sm text-dark-200 font-medium">Mais alguém precisa ver este cartão?</label>
              <div className="flex flex-wrap gap-1">
                {participantes.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-gold-700/20 text-gold-100 text-xs px-2 py-0.5">
                    {pessoas?.find((p) => p.id === id)?.name ?? `#${id}`}
                    <button type="button" onClick={() => setParticipantes((l) => l.filter((x) => x !== id))} className="hover:text-white">
                      ×
                    </button>
                  </span>
                ))}
                {participantes.length === 0 && (
                  <span className="text-xs text-dark-500">🔒 Ninguém. Só você{responsavel && responsavel !== user?.id ? ' e o responsável' : ''} vê este cartão.</span>
                )}
              </div>
              <PessoaSelect
                label="Adicionar pessoa"
                value={novoParticipante}
                onChange={(id) => {
                  if (id && !participantes.includes(id)) setParticipantes((l) => [...l, id])
                  setNovoParticipante(null)
                }}
              />
            </div>

            <Textarea label="Descrição" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} placeholder="Detalhes (opcional)" />

            {/* Depende de alguém / precisa de aprovação */}
            <div className="rounded-xl border border-dark-700 p-3 space-y-2">
              <label className="text-sm text-dark-200 font-medium">Depende de outra pessoa?</label>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['nenhum', 'Não'],
                    ['pessoa', '⏳ Esperando alguém'],
                    ['aprovacao', '🛡️ Precisa de aprovação'],
                  ] as const
                ).map(([v, l]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAguardandoTipo(v)}
                    className={`rounded-lg border px-2.5 py-1 text-xs ${
                      aguardandoTipo === v ? 'border-gold-500 bg-gold-700/20 text-gold-200' : 'border-dark-600 text-dark-400 hover:text-dark-200'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {aguardandoTipo !== 'nenhum' && (
                <PessoaSelect
                  label={aguardandoTipo === 'aprovacao' ? 'Quem precisa aprovar' : 'De quem você está esperando'}
                  value={aguardandoUser}
                  onChange={setAguardandoUser}
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Lembrete (opcional)" type="datetime-local" value={lembreteEm} onChange={(e) => setLembreteEm(e.target.value)} />
              {isAdmin && (
                <label className="flex items-center gap-2 text-sm text-dark-200 cursor-pointer sm:mt-7">
                  <input
                    type="checkbox"
                    checked={mostrarPainelFinanceiro}
                    onChange={(e) => setMostrarPainelFinanceiro(e.target.checked)}
                    className="rounded border-dark-600"
                  />
                  Mostrar no Painel Financeiro
                </label>
              )}
            </div>
          </>
        ) : (
          detalhe && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${infoPrioridade(detalhe.prioridade).chip}`}>
                  {infoPrioridade(detalhe.prioridade).label}
                </span>
                <span className="text-xs text-dark-400">{detalhe.estagio?.nome}</span>
              </div>
              <h3 className="text-lg font-semibold text-dark-50">{detalhe.titulo}</h3>
              {detalhe.descricao && <p className="text-sm text-dark-300 whitespace-pre-wrap">{detalhe.descricao}</p>}
              <div className="flex flex-wrap gap-4 text-xs text-dark-400 pt-1">
                <span>Responsável: {detalhe.atribuidoPara?.name ?? detalhe.criadoPor.name}</span>
                {detalhe.participantes.length > 0 && <span>Pessoas no cartão: {detalhe.participantes.map((p) => p.user.name).join(', ')}</span>}
                {detalhe.dataLimite && <span>Prazo: {detalhe.dataLimite.slice(0, 10).split('-').reverse().join('/')}</span>}
                {detalhe.aguardandoUser && (
                  <span className="inline-flex items-center gap-1">
                    {detalhe.aguardandoTipo === 'aprovacao' ? <ShieldCheck size={12} /> : <Hourglass size={12} />}
                    {detalhe.aguardandoTipo === 'aprovacao' ? 'Aprovação de' : 'Esperando'} {detalhe.aguardandoUser.name}
                  </span>
                )}
                <span>Criado por: {detalhe.criadoPor.name}</span>
              </div>
            </div>
          )
        )}

        {/* Checklist */}
        <div className="border-t border-dark-700 pt-3">
          <p className="text-xs text-dark-400 uppercase tracking-wide font-semibold flex items-center gap-1.5 mb-2">
            <CheckSquare size={13} /> Checklist {checklist.length > 0 && `(${feitos}/${checklist.length})`}
          </p>
          {checklist.length > 0 && (
            <div className="h-1.5 rounded-full bg-dark-700 mb-2 overflow-hidden">
              <div className="h-full bg-green-500 transition-all" style={{ width: `${(feitos / checklist.length) * 100}%` }} />
            </div>
          )}
          <div className="space-y-1">
            {checklist.map((c, i) => (
              <div key={c.id} className="flex items-center gap-2 group/ck">
                <input
                  type="checkbox"
                  checked={c.feito}
                  disabled={!demandaId}
                  onChange={(e) => ckMarcar.mutate({ id: c.id, feito: e.target.checked })}
                  className="rounded border-dark-600"
                />
                <span className={`text-sm flex-1 ${c.feito ? 'line-through text-dark-500' : 'text-dark-200'}`}>{c.texto}</span>
                <button
                  type="button"
                  onClick={() => (demandaId ? ckExcluir.mutate({ id: c.id }) : setChecklistNovo((l) => l.filter((_, j) => j !== i)))}
                  className="opacity-0 group-hover/ck:opacity-100 text-dark-500 hover:text-red-400"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <input
              value={itemTexto}
              onChange={(e) => setItemTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  adicionarItem()
                }
              }}
              placeholder="Adicionar item (Enter)"
              className="flex-1 bg-dark-800 border border-dark-600 rounded-lg px-3 py-1.5 text-sm text-dark-100 placeholder-dark-500 focus:outline-none focus:border-gold-600"
            />
            <Button size="sm" variant="secondary" onClick={adicionarItem}>
              <Plus size={14} />
            </Button>
          </div>
        </div>

        {podeEditar && (
          <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
            <div className="flex gap-2">
              {demandaId && detalhe?.podeExcluir && !confirmarExclusao && (
                <Button variant="danger" size="sm" onClick={() => setConfirmarExclusao(true)}>
                  <Trash2 size={14} /> Excluir
                </Button>
              )}
              {confirmarExclusao && (
                <Button variant="danger" size="sm" onClick={() => excluirMut.mutate({ id: demandaId! })} loading={excluirMut.isPending}>
                  Confirmar exclusão
                </Button>
              )}
              {demandaId && detalhe && !detalhe.estagio?.concluido && (
                <Button variant="secondary" size="sm" onClick={() => concluirMut.mutate({ id: demandaId })} loading={concluirMut.isPending}>
                  ✅ Concluir
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>
                Fechar
              </Button>
              <Button onClick={handleSalvar} loading={criarMut.isPending || editarMut.isPending}>
                {demandaId ? 'Salvar' : 'Criar cartão'}
              </Button>
            </div>
          </div>
        )}

        {demandaId && detalhe && (
          <div className="border-t border-dark-700 pt-4 space-y-4">
            <div>
              <p className="text-xs text-dark-400 uppercase tracking-wide font-semibold mb-2">Anexos</p>
              <div className="space-y-1.5">
                {detalhe.anexos.map((a) => (
                  <div key={a.id} className="flex items-center justify-between text-sm bg-dark-800 border border-dark-600 rounded-lg px-3 py-2">
                    <a href={a.path} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-dark-200 hover:text-gold-400 truncate">
                      <Paperclip size={13} /> {a.nomeArquivo}
                    </a>
                    <button onClick={() => excluirAnexoMut.mutate({ id: a.id })} className="text-dark-500 hover:text-red-400 shrink-0">
                      <X size={13} />
                    </button>
                  </div>
                ))}
                {detalhe.anexos.length === 0 && <p className="text-xs text-dark-500">Nenhum anexo ainda.</p>}
              </div>
              <label className="inline-block mt-2 px-3 py-1.5 text-xs rounded-lg bg-dark-700 hover:bg-dark-600 text-dark-100 border border-dark-600 cursor-pointer">
                {enviandoArquivo ? 'Enviando...' : 'Anexar arquivo'}
                <input type="file" className="hidden" onChange={handleUpload} disabled={enviandoArquivo} />
              </label>
            </div>

            <div>
              <p className="text-xs text-dark-400 uppercase tracking-wide font-semibold mb-2">Comentários</p>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {detalhe.comentarios.map((c) => (
                  <div key={c.id} className="text-sm bg-dark-800 border border-dark-600 rounded-lg px-3 py-2">
                    <p className="text-dark-200 whitespace-pre-wrap">{c.texto}</p>
                    <p className="text-[10px] text-dark-500 mt-1">
                      {c.user.name} ·{' '}
                      {new Date(c.createdAt.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                ))}
                {detalhe.comentarios.length === 0 && <p className="text-xs text-dark-500">Nenhum comentário ainda.</p>}
              </div>
              <div className="flex gap-2 mt-2">
                <input
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && comentario.trim()) comentarMut.mutate({ demandaId, texto: comentario.trim() })
                  }}
                  placeholder="Escrever um comentário..."
                  className="flex-1 bg-dark-800 border border-dark-600 rounded-lg px-3 py-1.5 text-sm text-dark-100 placeholder-dark-400 focus:outline-none focus:border-gold-600"
                />
                <Button
                  size="sm"
                  disabled={!comentario.trim()}
                  loading={comentarMut.isPending}
                  onClick={() => comentario.trim() && comentarMut.mutate({ demandaId, texto: comentario.trim() })}
                >
                  Enviar
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
    <ComoUsarPrioridades open={verExplicacao} onClose={() => setVerExplicacao(false)} />
    </>
  )
}
