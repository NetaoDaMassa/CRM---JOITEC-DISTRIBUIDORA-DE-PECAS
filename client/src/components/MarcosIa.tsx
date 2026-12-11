import { Fragment, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Plus, SendHorizontal, Settings2, Sparkles, X } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'

// Botão "Falar com MARCOS · IA ODIN" + conversa com a IA (João, 2026-12-11).
// Cores fixas da referência que ele mandou (pílula "Orçamento em 1 min").
const CIANO = '#59bfd0'
const MARINHO = '#13233f'
const MAX_LETRAS = 1500

const SUGESTOES = ['Como está meu mês?', 'Quais clientes pararam de comprar?', 'Quais orçamentos estão parados?', 'Escreva uma mensagem de retorno para um orçamento']

type Msg = { de: 'eu' | 'marcos'; texto: string; consultas?: string[]; erro?: boolean }

function novaConversa(chave: string) {
  const id = crypto.randomUUID()
  sessionStorage.setItem(chave, id)
  return id
}

// Só negrito e listas: a resposta nunca vira HTML, link nem imagem.
function Texto({ texto }: { texto: string }) {
  const negrito = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))
  return (
    <>
      {texto.split('\n').map((l, i) => {
        const item = l.match(/^\s*[-*•]\s+(.*)$/)
        if (item)
          return (
            <span key={i} className="flex gap-2">
              <span className="text-gold-400">•</span>
              <span className="min-w-0">{negrito(item[1])}</span>
            </span>
          )
        return <span key={i} className={`block ${l.trim() ? '' : 'h-2'}`}>{negrito(l.replace(/^#+\s*/, ''))}</span>
      })}
    </>
  )
}

function Rosto({ tamanho }: { tamanho: number }) {
  return (
    <span className="shrink-0 rounded-full flex items-center justify-center" style={{ width: tamanho, height: tamanho, background: MARINHO, color: CIANO }}>
      <Sparkles size={tamanho * 0.52} />
    </span>
  )
}

export default function MarcosIa() {
  const { user, empresaAtivaId } = useAuth()
  const location = useLocation()
  const [aberto, setAberto] = useState(false)
  const { data } = trpc.marcosIa.situacao.useQuery(undefined, { enabled: !!user, staleTime: 60_000 })
  // Na tela do chat o botão taparia o campo de escrever.
  if (!data?.pode || /\/chat$/.test(location.pathname)) return null
  return (
    <>
      {!aberto && (
        <button
          onClick={() => setAberto(true)}
          className="marcos-botao fixed z-40 bottom-[104px] md:bottom-7 right-[92px] h-11 pl-1.5 pr-4 rounded-full flex items-center gap-2.5 shadow-xl shadow-black/30 transition-transform hover:scale-[1.03]"
          style={{ background: CIANO, color: MARINHO, boxShadow: `0 0 0 7px ${CIANO}2e, 0 10px 24px rgb(0 0 0 / .3)` }}
        >
          <Rosto tamanho={32} />
          <span className="text-sm font-bold leading-none text-left whitespace-nowrap">
            Falar com MARCOS<span className="hidden sm:inline"> · IA ODIN</span>
          </span>
        </button>
      )}
      {aberto && <Painel key={empresaAtivaId ?? 0} fechar={() => setAberto(false)} chave={`marcos:${user!.id}:${empresaAtivaId ?? 0}`} />}
    </>
  )
}

function Painel({ fechar, chave }: { fechar: () => void; chave: string }) {
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const [conversaId, setConversaId] = useState(() => sessionStorage.getItem(chave) ?? novaConversa(chave))
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [texto, setTexto] = useState('')
  const [uso, setUso] = useState(false)
  const fimRef = useRef<HTMLDivElement>(null)
  const campoRef = useRef<HTMLTextAreaElement>(null)
  const { data: sit } = trpc.marcosIa.situacao.useQuery()
  const { data: antigas } = trpc.marcosIa.conversa.useQuery({ conversaId }, { staleTime: Infinity, gcTime: 0 })

  useEffect(() => {
    if (antigas?.length) setMsgs((m) => (m.length ? m : antigas.flatMap((a): Msg[] => [{ de: 'eu', texto: a.pergunta }, { de: 'marcos', texto: a.resposta ?? '' }])))
  }, [antigas])

  const perguntar = trpc.marcosIa.perguntar.useMutation({
    onSettled: () => void utils.marcosIa.situacao.invalidate(),
  })

  // Com chaves: no Chrome novo scrollIntoView devolve uma Promise, e o React a trataria como limpeza.
  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: 'end' })
  }, [msgs, perguntar.isPending, uso])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && fechar()
    window.addEventListener('keydown', esc)
    campoRef.current?.focus()
    return () => window.removeEventListener('keydown', esc)
  }, [])

  // "Nova conversa" no meio de uma resposta: ela não pode cair na conversa nova.
  const conversaAtual = useRef(conversaId)
  conversaAtual.current = conversaId

  async function enviar(t: string) {
    const pergunta = t.trim()
    if (!pergunta || perguntar.isPending || sit?.bloqueio) return
    const desta = conversaId
    setTexto('')
    setMsgs((m) => [...m, { de: 'eu', texto: pergunta }])
    let r: Msg
    try {
      const x = await perguntar.mutateAsync({ conversaId, pergunta })
      r = { de: 'marcos', texto: x.resposta, consultas: x.consultas }
    } catch (e) {
      r = { de: 'marcos', texto: (e as Error).message || 'Tive um problema agora. Tente de novo.', erro: true }
    }
    if (conversaAtual.current === desta) setMsgs((m) => [...m, r])
  }

  return (
    <div
      role="dialog"
      aria-label="Conversa com o Marcos"
      className="fixed z-50 inset-0 md:inset-auto md:bottom-5 md:right-5 md:w-[420px] md:h-[min(640px,calc(100vh-6rem))] flex flex-col bg-dark-900 border border-dark-600 md:rounded-2xl shadow-2xl shadow-black/50 overflow-hidden"
    >
      <div className="flex items-center gap-3 px-4 py-3 shrink-0" style={{ background: CIANO, color: MARINHO }}>
        {uso ? (
          <button onClick={() => setUso(false)} aria-label="Voltar para a conversa" className="p-1">
            <ArrowLeft size={20} />
          </button>
        ) : (
          <Rosto tamanho={36} />
        )}
        <div className="flex-1 min-w-0 leading-tight">
          <p className="font-bold">{uso ? 'Uso do Marcos' : 'MARCOS · IA ODIN'}</p>
          <p className="text-xs opacity-80">{uso ? 'Só a direção vê' : 'Seu ajudante no CRM'}</p>
        </div>
        {!uso && user?.superAdmin && (
          <button onClick={() => setUso(true)} title="Gasto e limites" aria-label="Gasto e limites" className="p-1.5 rounded-lg hover:bg-black/10">
            <Settings2 size={18} />
          </button>
        )}
        {!uso && (
          <button
            onClick={() => {
              setConversaId(novaConversa(chave))
              setMsgs([])
            }}
            title="Nova conversa"
            aria-label="Nova conversa"
            className="p-1.5 rounded-lg hover:bg-black/10"
          >
            <Plus size={18} />
          </button>
        )}
        <button onClick={fechar} title="Fechar" aria-label="Fechar" className="p-1.5 rounded-lg hover:bg-black/10">
          <X size={18} />
        </button>
      </div>

      {uso ? (
        <Uso />
      ) : (
        <>
          <div className="flex-1 overflow-y-auto p-4 space-y-3" aria-live="polite">
            {!msgs.length && (
              <div className="space-y-3">
                <p className="text-sm text-dark-200">
                  Oi, {user?.name.split(' ')[0]}! Sou o Marcos, a inteligência artificial da Odin. O que você precisa?
                </p>
                <div className="flex flex-col gap-2">
                  {SUGESTOES.map((s) => (
                    <button key={s} disabled={!!sit?.bloqueio} onClick={() => void enviar(s)} className="text-left text-sm rounded-xl border border-dark-600 bg-dark-800 px-3 py-2 text-dark-200 hover:border-gold-500 disabled:opacity-50">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) =>
              m.de === 'eu' ? (
                <div key={i} className="ml-10 w-fit max-w-full self-end rounded-2xl rounded-br-sm px-3.5 py-2 text-sm whitespace-pre-wrap break-words" style={{ background: CIANO, color: MARINHO, marginLeft: 'auto' }}>
                  {m.texto}
                </div>
              ) : (
                <div key={i} className="mr-6">
                  <div className={`w-fit max-w-full rounded-2xl rounded-bl-sm px-3.5 py-2 text-sm break-words border ${m.erro ? 'bg-amber-900/30 border-amber-600/40 text-amber-100' : 'bg-dark-800 border-dark-700 text-dark-100'}`}>
                    <Texto texto={m.texto} />
                  </div>
                  {!!m.consultas?.length && <p className="mt-1 text-[11px] text-dark-400">Consultei no CRM: {m.consultas.join(', ')}</p>}
                </div>
              )
            )}
            {perguntar.isPending && (
              <p className="flex items-center gap-2 text-sm text-dark-300">
                <Sparkles size={16} className="text-gold-400 animate-pulse" /> Marcos está pensando…
              </p>
            )}
            <div ref={fimRef} />
          </div>
          <div className="border-t border-dark-700 p-3 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {sit?.bloqueio ? (
              <p className="text-sm text-dark-200 text-center py-2">{sit.bloqueio}</p>
            ) : (
              <form
                className="flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void enviar(texto)
                }}
              >
                <textarea
                  ref={campoRef}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      void enviar(texto)
                    }
                  }}
                  maxLength={MAX_LETRAS}
                  rows={2}
                  aria-label="Sua pergunta"
                  placeholder="Escreva sua pergunta…"
                  className="flex-1 resize-none rounded-xl bg-dark-800 border border-dark-600 px-3 py-2 text-sm text-dark-100 placeholder:text-dark-400 focus:outline-none focus:border-gold-500"
                />
                <button type="submit" disabled={!texto.trim() || perguntar.isPending} aria-label="Enviar" className="h-11 w-11 shrink-0 rounded-full flex items-center justify-center disabled:opacity-40" style={{ background: CIANO, color: MARINHO }}>
                  <SendHorizontal size={18} />
                </button>
              </form>
            )}
            <p className="mt-1.5 text-[11px] text-dark-400 text-center">
              O Marcos pode errar: confira antes de passar ao cliente.{sit && !sit.bloqueio ? ` Restam ${sit.restantes} perguntas hoje.` : ''}
            </p>
          </div>
        </>
      )}
    </div>
  )
}

const usd = (v: number) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function Uso() {
  const utils = trpc.useUtils()
  const { data } = trpc.marcosIa.uso.useQuery(undefined, { gcTime: 0 })
  const [f, setF] = useState<{ ligado: boolean; orcamento: string; dias: string; porPessoa: string } | null>(null)
  useEffect(() => {
    if (data) setF((x) => x ?? { ligado: data.ligado, orcamento: String(data.orcamento), dias: String(data.dias), porPessoa: String(data.porPessoa) })
  }, [data])
  const salvar = trpc.marcosIa.salvarConfig.useMutation({
    onSuccess: () => {
      toast.success('Salvo')
      void utils.marcosIa.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!data || !f) return <p className="p-4 text-sm text-dark-300">Carregando…</p>
  const num = (v: string) => Number(v.replace(',', '.'))
  const gravar = (reiniciar: boolean) => salvar.mutate({ ligado: f.ligado, orcamento: num(f.orcamento), dias: num(f.dias), porPessoa: num(f.porPessoa), reiniciar })
  const campo = (k: 'orcamento' | 'dias' | 'porPessoa', rotulo: string) => (
    <label className="flex items-center justify-between gap-3 text-sm text-dark-200">
      {rotulo}
      <input inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="w-24 rounded-lg bg-dark-800 border border-dark-600 px-2 py-1 text-right text-dark-100" />
    </label>
  )
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-5 text-sm">
      {!data.temChave && <p className="rounded-lg border border-amber-600/40 bg-amber-900/30 text-amber-100 px-3 py-2">Falta colocar a chave da API do Claude no servidor.</p>}
      <div>
        <p className="text-2xl font-bold text-dark-100">
          {usd(data.gastoTotal)} <span className="text-sm font-normal text-dark-300">de {usd(data.orcamento)}</span>
        </p>
        <div className="mt-2 h-2 rounded-full bg-dark-700 overflow-hidden">
          <div className="h-full" style={{ width: `${Math.min(100, data.orcamento ? (data.gastoTotal / data.orcamento) * 100 : 100)}%`, background: CIANO }} />
        </div>
        <p className="mt-2 text-dark-300">
          Hoje: {usd(data.gastoHoje)} de até {usd(data.limiteHoje)}. Faltam {data.diasRestantes} dias (começou em {data.inicio.split('-').reverse().join('/')}).
        </p>
      </div>
      <div className="space-y-2 border-t border-dark-700 pt-4">
        <label className="flex items-center justify-between text-dark-200">
          Marcos ligado
          <input type="checkbox" checked={f.ligado} onChange={(e) => setF({ ...f, ligado: e.target.checked })} className="w-4 h-4 accent-gold-500" />
        </label>
        {campo('orcamento', 'Valor do período (US$)')}
        {campo('dias', 'Tem que durar (dias)')}
        {campo('porPessoa', 'Perguntas por pessoa por dia')}
        <div className="flex gap-2 pt-1">
          <button disabled={salvar.isPending} onClick={() => gravar(false)} className="flex-1 rounded-lg py-2 font-semibold" style={{ background: CIANO, color: MARINHO }}>
            Salvar
          </button>
          <button disabled={salvar.isPending} onClick={() => gravar(true)} title="Zera o gasto e recomeça a contar os dias a partir de hoje" className="flex-1 rounded-lg py-2 border border-dark-600 text-dark-200 hover:border-gold-500">
            Começar novo período
          </button>
        </div>
      </div>
      <div className="border-t border-dark-700 pt-4">
        <p className="font-semibold text-dark-100 mb-2">Quem está usando</p>
        {!data.pessoas.length && <p className="text-dark-300">Ninguém perguntou ainda.</p>}
        {data.pessoas.map((p, i) => (
          <div key={i} className="flex justify-between gap-3 py-1.5 border-b border-dark-800">
            <span className="min-w-0 text-dark-200">
              {p.nome} <span className="text-dark-400">· {p.empresa}</span>
              {p.fora > 0 && <span className="block text-xs text-amber-300">{p.fora} fora do trabalho</span>}
            </span>
            <span className="shrink-0 text-right text-dark-300">
              {p.perguntas} perguntas
              <span className="block text-xs">{usd(p.custo)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
