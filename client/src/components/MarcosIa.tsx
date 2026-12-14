import { Fragment, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, ChevronLeft, History, ChevronRight, FileText, MessagesSquare, Paperclip, Plus, SendHorizontal, Settings2, Sparkles, X } from 'lucide-react'
import { trpc } from '../lib/trpc'
import fotoMarcos from '../assets/marcos.jpg'
import { useAuth } from '../contexts/AuthContext'

// Botão "Falar com MARCOS · IA ODIN" + conversa com a IA (João, 2026-12-11).
// Cores fixas da referência que ele mandou (pílula "Orçamento em 1 min").
const CIANO = '#59bfd0'
const MARINHO = '#13233f'
const MAX_LETRAS = 1500

const MAX_ARQUIVOS = 3
const MAX_BYTES = 10 * 1024 * 1024

// Reduz a foto no aparelho: sobe mais rápido e gasta menos. Print e foto viram JPEG.
async function prepararArquivo(f: File): Promise<File> {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    if (f.size > MAX_BYTES) throw new Error(`"${f.name}" passa de 10 MB.`)
    return f
  }
  let img: ImageBitmap
  try {
    img = await createImageBitmap(f, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(`"${f.name}" não é foto nem PDF.`)
  }
  const escala = Math.min(1, 1568 / Math.max(img.width, img.height))
  const tela = document.createElement('canvas')
  tela.width = Math.max(1, Math.round(img.width * escala))
  tela.height = Math.max(1, Math.round(img.height * escala))
  const g = tela.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, tela.width, tela.height)
  g.drawImage(img, 0, 0, tela.width, tela.height)
  const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, 'image/jpeg', 0.85))
  if (!blob) throw new Error(`Não consegui abrir "${f.name}".`)
  return new File([blob], f.name || 'foto.jpg', { type: 'image/jpeg' })
}

async function perguntarComArquivos(conversaId: string, pergunta: string, arquivos: File[], empresaId: number | null): Promise<{ resposta: string; consultas: string[] }> {
  const form = new FormData()
  form.append('conversaId', conversaId)
  form.append('pergunta', pergunta)
  for (const f of arquivos) form.append('files', f)
  const token = localStorage.getItem('odin_token')
  const r = await fetch('/upload/marcos', { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(empresaId ? { 'x-empresa-id': String(empresaId) } : {}) }, body: form })
  const j = await r.json().catch(() => null)
  if (!r.ok || !j) throw new Error(j?.error ?? 'Tive um problema agora. Tente de novo.')
  return j
}

const SUGESTOES = ['Como está meu mês?', 'Quais clientes pararam de comprar?', 'Quais orçamentos estão parados?', 'Escreva uma mensagem de retorno para um orçamento']

type Msg = { de: 'eu' | 'marcos'; texto: string; consultas?: string[]; anexos?: string[]; erro?: boolean }

// A conversa fica guardada no navegador (localStorage): fechar a aba, abrir
// outra ou voltar no dia seguinte reabre a mesma conversa (João, 2026-12-14).
// Antes era sessionStorage, que some ao fechar a aba.
function novaConversa(chave: string) {
  const id = crypto.randomUUID()
  localStorage.setItem(chave, id)
  return id
}
function conversaGuardada(chave: string) {
  const id = localStorage.getItem(chave) ?? sessionStorage.getItem(chave)
  if (id) localStorage.setItem(chave, id)
  return id ?? novaConversa(chave)
}

// Só negrito e listas: a resposta nunca vira HTML, link nem imagem.
export function TextoMarcos({ texto }: { texto: string }) {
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
    <img src={fotoMarcos} alt="" className="shrink-0 rounded-full object-cover" style={{ width: tamanho, height: tamanho, boxShadow: `0 0 0 2px ${MARINHO}` }} />
  )
}

export default function MarcosIa() {
  const { user, empresaAtivaId } = useAuth()
  const location = useLocation()
  const [aberto, setAberto] = useState(false)
  // Só a foto, pra quem acha que o botão atrapalha (Andreia, 2026-12-11).
  const [mini, setMini] = useState(() => localStorage.getItem('marcos:mini') === '1')
  const { data } = trpc.marcosIa.situacao.useQuery(undefined, { enabled: !!user, staleTime: 60_000 })
  // Na tela do chat o botão taparia o campo de escrever.
  if (!data?.pode || /\/chat$/.test(location.pathname)) return null
  return (
    <>
      {!aberto && (
        <div className="marcos-botao fixed z-40 bottom-[104px] md:bottom-7 right-[84px] h-9 rounded-full flex items-center shadow-lg shadow-black/30" style={{ background: CIANO, color: MARINHO }}>
          <button onClick={() => {
              localStorage.setItem('marcos:mini', mini ? '0' : '1')
              setMini(!mini)
            }} title={mini ? 'Aumentar o botão' : 'Diminuir o botão'} aria-label={mini ? 'Aumentar o botão do Marcos' : 'Diminuir o botão do Marcos'} className="h-9 w-6 flex items-center justify-center rounded-l-full opacity-60 hover:opacity-100">
            {mini ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
          </button>
          <button onClick={() => setAberto(true)} title="Falar com o Marcos" aria-label="Falar com o Marcos" className={`h-9 flex items-center gap-2 rounded-r-full ${mini ? 'pr-1' : 'pr-3.5'}`}>
            <Rosto tamanho={26} />
            {!mini && <span className="text-xs font-bold leading-none whitespace-nowrap">Marcos</span>}
          </button>
        </div>
      )}
      {aberto && <Painel key={empresaAtivaId ?? 0} fechar={() => setAberto(false)} chave={`marcos:${user!.id}:${empresaAtivaId ?? 0}`} />}
    </>
  )
}

function Historico({ atual, abrir }: { atual: string; abrir: (id: string) => void }) {
  const { data, isLoading } = trpc.marcosIa.minhasConversas.useQuery(undefined, { staleTime: 0 })
  const dia = (d: string) => d.split('-').reverse().join('/')
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-2">
      <p className="text-sm font-semibold text-dark-100">Suas conversas anteriores</p>
      {isLoading && <p className="text-xs text-dark-400">Carregando…</p>}
      {data && !data.length && <p className="text-xs text-dark-400">Você ainda não conversou com o Marcos nesta empresa.</p>}
      {data?.map((c) => (
        <button
          key={c.conversaId}
          onClick={() => abrir(c.conversaId)}
          className={`w-full text-left rounded-xl border px-3 py-2 hover:border-gold-500 ${c.conversaId === atual ? 'border-gold-500 bg-dark-800' : 'border-dark-600 bg-dark-800/60'}`}
        >
          <p className="text-sm text-dark-100 line-clamp-2">{c.primeira}</p>
          <p className="text-[11px] text-dark-400 mt-0.5">
            {dia(c.dia)} · {c.perguntas} pergunta{c.perguntas === 1 ? '' : 's'}
            {c.conversaId === atual ? ' · aberta agora' : ''}
          </p>
        </button>
      ))}
    </div>
  )
}

function Painel({ fechar, chave }: { fechar: () => void; chave: string }) {
  const { user, empresaAtivaId } = useAuth()
  const utils = trpc.useUtils()
  const [conversaId, setConversaId] = useState(() => conversaGuardada(chave))
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [texto, setTexto] = useState('')
  const [arquivos, setArquivos] = useState<File[]>([])
  const [enviando, setEnviando] = useState(false)
  const arquivoRef = useRef<HTMLInputElement>(null)
  const [uso, setUso] = useState(false)
  const [historico, setHistorico] = useState(false)
  const fimRef = useRef<HTMLDivElement>(null)
  const campoRef = useRef<HTMLTextAreaElement>(null)
  const { data: sit } = trpc.marcosIa.situacao.useQuery()
  const { data: antigas } = trpc.marcosIa.conversa.useQuery({ conversaId }, { staleTime: Infinity, gcTime: 0 })

  useEffect(() => {
    if (antigas?.length) setMsgs((m) => (m.length ? m : antigas.flatMap((a): Msg[] => [{ de: 'eu', texto: a.pergunta, anexos: JSON.parse(a.anexos) as string[] }, { de: 'marcos', texto: a.resposta ?? '' }])))
  }, [antigas])

  const perguntar = trpc.marcosIa.perguntar.useMutation()

  // Com chaves: no Chrome novo scrollIntoView devolve uma Promise, e o React a trataria como limpeza.
  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: 'end' })
  }, [msgs, enviando, uso])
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
    if ((!pergunta && !arquivos.length) || enviando || sit?.bloqueio) return
    const mandar = arquivos
    const desta = conversaId
    setTexto('')
    setArquivos([])
    setEnviando(true)
    setMsgs((m) => [...m, { de: 'eu', texto: pergunta, anexos: mandar.map((f) => f.name) }])
    let r: Msg
    try {
      const x = mandar.length ? await perguntarComArquivos(desta, pergunta, mandar, empresaAtivaId) : await perguntar.mutateAsync({ conversaId: desta, pergunta })
      r = { de: 'marcos', texto: x.resposta, consultas: x.consultas }
    } catch (e) {
      r = { de: 'marcos', texto: (e as Error).message || 'Tive um problema agora. Tente de novo.', erro: true }
    }
    setEnviando(false)
    void utils.marcosIa.situacao.invalidate()
    if (conversaAtual.current === desta) setMsgs((m) => [...m, r])
  }

  async function anexar(lista: Iterable<File>) {
    const novos = [...lista]
    const cabem = Math.min(MAX_ARQUIVOS - arquivos.length, (sit?.arquivosRestantes ?? 0) - arquivos.length)
    if (novos.length > cabem) toast.error((sit?.arquivosRestantes ?? 0) <= arquivos.length ? 'Você já usou os arquivos de hoje.' : `Até ${MAX_ARQUIVOS} arquivos por pergunta.`)
    for (const f of novos.slice(0, Math.max(0, cabem))) {
      try {
        const pronto = await prepararArquivo(f)
        setArquivos((a) => (a.length < MAX_ARQUIVOS ? [...a, pronto] : a))
      } catch (e) {
        toast.error((e as Error).message)
      }
    }
  }

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!uso) void anexar(e.dataTransfer.files)
      }}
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
          <button onClick={() => setHistorico((v) => !v)} title="Conversas anteriores" aria-label="Conversas anteriores" className={`p-1.5 rounded-lg hover:bg-black/10 ${historico ? 'bg-black/10' : ''}`}>
            <History size={18} />
          </button>
        )}
        {!uso && (
          <button
            onClick={() => {
              setHistorico(false)
              setConversaId(novaConversa(chave))
              setMsgs([])
              setArquivos([])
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
        <Uso fechar={fechar} />
      ) : historico ? (
        <Historico
          atual={conversaId}
          abrir={(id) => {
            localStorage.setItem(chave, id)
            setMsgs([])
            setArquivos([])
            setConversaId(id)
            setHistorico(false)
          }}
        />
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
                  {m.anexos?.map((a, j) => (
                    <span key={j} className="flex items-center gap-1.5 font-semibold">
                      <Paperclip size={13} className="shrink-0" />
                      <span className="truncate">{a}</span>
                    </span>
                  ))}
                  {m.texto}
                </div>
              ) : (
                <div key={i} className="mr-6">
                  <div className={`w-fit max-w-full rounded-2xl rounded-bl-sm px-3.5 py-2 text-sm break-words border ${m.erro ? 'bg-amber-900/30 border-amber-600/40 text-amber-100' : 'bg-dark-800 border-dark-700 text-dark-100'}`}>
                    <TextoMarcos texto={m.texto} />
                  </div>
                  {!!m.consultas?.length && <p className="mt-1 text-[11px] text-dark-400">Consultei no CRM: {m.consultas.join(', ')}</p>}
                </div>
              )
            )}
            {enviando && (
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
              <>
              {arquivos.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {arquivos.map((f, i) => (
                    <span key={i} className="flex items-center gap-1.5 max-w-full rounded-lg border border-dark-600 bg-dark-800 pl-2 pr-1 py-1 text-xs text-dark-200">
                      <FileText size={13} className="shrink-0" />
                      <span className="truncate max-w-[180px]">{f.name}</span>
                      <button type="button" aria-label={`Tirar ${f.name}`} onClick={() => setArquivos((a) => a.filter((_, j) => j !== i))} className="p-0.5 hover:text-dark-50">
                        <X size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <form
                className="flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void enviar(texto)
                }}
              >
                <input
                  ref={arquivoRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const l = [...(e.target.files ?? [])]
                    e.target.value = ''
                    void anexar(l)
                  }}
                />
                <button type="button" onClick={() => arquivoRef.current?.click()} disabled={enviando || arquivos.length >= MAX_ARQUIVOS} title="Anexar foto ou PDF" aria-label="Anexar foto ou PDF" className="h-11 w-9 shrink-0 flex items-center justify-center text-dark-300 hover:text-dark-100 disabled:opacity-40">
                  <Paperclip size={20} />
                </button>
                <textarea
                  onPaste={(e) => {
                    if (e.clipboardData.files.length) {
                      e.preventDefault()
                      void anexar(e.clipboardData.files)
                    }
                  }}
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
                <button type="submit" disabled={(!texto.trim() && !arquivos.length) || enviando} aria-label="Enviar" className="h-11 w-11 shrink-0 rounded-full flex items-center justify-center disabled:opacity-40" style={{ background: CIANO, color: MARINHO }}>
                  <SendHorizontal size={18} />
                </button>
              </form>
              </>
            )}
            <p className="mt-1.5 text-[11px] text-dark-400 text-center">
              O Marcos pode errar: confira antes de passar ao cliente. A direção pode ver as conversas.{sit && !sit.bloqueio ? ` Restam ${sit.restantes} perguntas hoje.` : ''}
            </p>
          </div>
        </>
      )}
    </div>
  )
}

const usd = (v: number) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function Uso({ fechar }: { fechar: () => void }) {
  const navigate = useNavigate()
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
      <button
        onClick={() => {
          fechar()
          navigate('/admin/marcos')
        }}
        className="w-full rounded-lg py-2.5 font-semibold flex items-center justify-center gap-2"
        style={{ background: CIANO, color: MARINHO }}
      >
        <MessagesSquare size={17} /> Ver todas as conversas
      </button>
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
