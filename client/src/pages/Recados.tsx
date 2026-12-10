import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, ChevronDown, Clock, ImagePlus, Megaphone, Plus, X } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { formatDateTime, textoContem } from '../lib/utils'
import Button from '../components/ui/Button'
import RecadoImagens from '../components/RecadoImagens'

// Recados (João, 2026-12-10): todo mundo vê os que recebeu; quem tem a
// permissão "Dar recados" também envia e acompanha quem já viu.

const CAMPO = 'w-full rounded-lg bg-dark-900 border border-dark-600 px-3 py-2.5 text-base text-dark-100 placeholder:text-dark-400 focus:outline-none focus:border-gold-500'
const TIPOS = [
  { id: 'todas', nome: 'Todas as empresas' },
  { id: 'empresas', nome: 'Escolher empresas' },
  { id: 'pessoas', nome: 'Escolher pessoas' },
] as const

function alternar(s: Set<number>, ids: number[], ligar: boolean) {
  const n = new Set(s)
  for (const id of ids) ligar ? n.add(id) : n.delete(id)
  return n
}

function NovoRecado({ onFechar, onEnviado }: { onFechar: () => void; onEnviado: () => void }) {
  const { data: opcoes } = trpc.recados.opcoes.useQuery()
  const [titulo, setTitulo] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [imagens, setImagens] = useState<{ path: string; nome: string }[]>([])
  const [enviandoImg, setEnviandoImg] = useState(false)
  const [tipo, setTipo] = useState<(typeof TIPOS)[number]['id']>('todas')
  const [emps, setEmps] = useState<Set<number>>(new Set())
  const [pessoas, setPessoas] = useState<Set<number>>(new Set())
  const [busca, setBusca] = useState('')
  const utils = trpc.useUtils()
  const criar = trpc.recados.criar.useMutation({
    onSuccess: (r) => {
      toast.success(`Recado enviado para ${r.total} pessoa${r.total > 1 ? 's' : ''}`)
      void utils.recados.invalidate()
      onEnviado()
    },
    onError: (e) => toast.error(e.message),
  })

  const total = !opcoes ? 0 : tipo === 'todas' ? opcoes.pessoas.length : tipo === 'empresas' ? opcoes.pessoas.filter((p) => emps.has(p.empresaId)).length : pessoas.size

  async function anexar(files: File[]) {
    if (!files.length) return
    setEnviandoImg(true)
    try {
      for (const file of files.slice(0, 10 - imagens.length)) {
        const form = new FormData()
        form.append('file', file)
        const r = await fetch('/upload/recado-imagem', { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('odin_token')}` }, body: form })
        const json = await r.json().catch(() => null)
        if (!r.ok || !json?.path) throw new Error(json?.error ?? 'Não deu para enviar a imagem (máximo 15 MB).')
        setImagens((l) => [...l, { path: json.path, nome: String(json.nome).slice(0, 200) }])
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEnviandoImg(false)
    }
  }

  function enviar() {
    criar.mutate({
      titulo,
      mensagem,
      imagens,
      alvo: tipo === 'todas' ? { tipo } : tipo === 'empresas' ? { tipo, ids: [...emps] } : { tipo, ids: [...pessoas] },
    })
  }

  const pode = !!titulo.trim() && (!!mensagem.trim() || imagens.length > 0) && total > 0 && !enviandoImg
  return (
    <div className="rounded-2xl border border-gold-500/50 bg-dark-800 p-4 md:p-6 space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-dark-50">Novo recado</h2>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="p-2 rounded-lg text-dark-400 hover:bg-dark-700">
          <X size={18} />
        </button>
      </div>
      <input className={CAMPO} placeholder="Título do recado" maxLength={120} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
      <textarea
        className={`${CAMPO} min-h-36`}
        placeholder="Escreva o recado… (dá para colar imagem aqui também)"
        maxLength={5000}
        value={mensagem}
        onChange={(e) => setMensagem(e.target.value)}
        onPaste={(e) => {
          const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
          if (imgs.length) {
            e.preventDefault()
            void anexar(imgs)
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        {imagens.map((img) => (
          <div key={img.path} className="relative">
            <img src={img.path} alt={img.nome} className="h-24 w-24 object-cover rounded-xl border border-dark-600" />
            <button type="button" aria-label="Tirar imagem" onClick={() => setImagens((l) => l.filter((x) => x.path !== img.path))} className="absolute -top-2 -right-2 rounded-full bg-red-600 text-white p-1">
              <X size={14} />
            </button>
          </div>
        ))}
        {imagens.length < 10 && (
          <label className="h-24 w-24 flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-dark-600 text-dark-300 text-xs cursor-pointer hover:border-gold-500">
            <ImagePlus size={22} />
            {enviandoImg ? 'Enviando…' : 'Imagem'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              className="hidden"
              disabled={enviandoImg}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                void anexar(files)
              }}
            />
          </label>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-sm font-semibold text-dark-200">Quem vai receber?</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {TIPOS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTipo(t.id)}
              className={`rounded-xl border px-3 py-3 text-sm font-semibold ${tipo === t.id ? 'border-gold-500 bg-gold-500/15 text-gold-400' : 'border-dark-600 text-dark-300 hover:bg-dark-700'}`}
            >
              {t.nome}
            </button>
          ))}
        </div>
        {tipo === 'empresas' && (
          <div className="grid gap-2 sm:grid-cols-2">
            {opcoes?.empresas.map((e) => (
              <label key={e.id} className="flex items-center gap-3 rounded-lg border border-dark-600 px-3 py-2.5 text-sm text-dark-100 cursor-pointer">
                <input type="checkbox" className="w-5 h-5" checked={emps.has(e.id)} onChange={(ev) => setEmps(alternar(emps, [e.id], ev.target.checked))} />
                <span className="flex-1">{e.nome}</span>
                <span className="text-xs text-dark-400">{opcoes.pessoas.filter((p) => p.empresaId === e.id).length} pessoas</span>
              </label>
            ))}
          </div>
        )}
        {tipo === 'pessoas' && (
          <div className="space-y-2">
            <input className={CAMPO} placeholder="Buscar pessoa…" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <div className="max-h-80 overflow-y-auto rounded-lg border border-dark-600 divide-y divide-dark-700">
              {opcoes?.empresas.map((e) => {
                const lista = opcoes.pessoas.filter((p) => p.empresaId === e.id && textoContem(p.nome, busca))
                if (!lista.length) return null
                const todos = lista.every((p) => pessoas.has(p.id))
                return (
                  <div key={e.id} className="p-2">
                    <label className="flex items-center gap-3 px-1 py-1.5 text-sm font-bold text-gold-400 cursor-pointer">
                      <input type="checkbox" className="w-5 h-5" checked={todos} onChange={(ev) => setPessoas(alternar(pessoas, lista.map((p) => p.id), ev.target.checked))} />
                      {e.nome}
                    </label>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 pl-4">
                      {lista.map((p) => (
                        <label key={p.id} className="flex items-center gap-3 px-1 py-1.5 text-sm text-dark-100 cursor-pointer">
                          <input type="checkbox" className="w-5 h-5" checked={pessoas.has(p.id)} onChange={(ev) => setPessoas(alternar(pessoas, [p.id], ev.target.checked))} />
                          {p.nome}
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
      <Button size="lg" className="w-full" disabled={!pode} loading={criar.isPending} onClick={enviar}>
        {total ? `Enviar para ${total} pessoa${total > 1 ? 's' : ''}` : 'Escolha quem vai receber'}
      </Button>
    </div>
  )
}

function QuemViu({ id }: { id: number }) {
  const { data } = trpc.recados.quemViu.useQuery({ id }, { refetchInterval: 15_000 })
  if (!data) return <p className="text-sm text-dark-400">Carregando…</p>
  const faltam = data.filter((d) => !d.vistoEm)
  const viram = data.filter((d) => d.vistoEm).sort((a, b) => a.vistoEm!.localeCompare(b.vistoEm!))
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <p className="mb-2 text-sm font-bold text-amber-300">Ainda não viram ({faltam.length})</p>
        <ul className="max-h-72 overflow-y-auto space-y-1 text-sm">
          {faltam.map((d) => (
            <li key={d.id} className="flex justify-between gap-2 rounded-lg bg-dark-900 px-3 py-2 text-dark-100">
              <span>{d.nome}</span>
              <span className="text-xs text-dark-400 text-right">{d.empresa}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="mb-2 text-sm font-bold text-green-400">Já viram ({viram.length})</p>
        <ul className="max-h-72 overflow-y-auto space-y-1 text-sm">
          {viram.map((d) => (
            <li key={d.id} className="flex justify-between gap-2 rounded-lg bg-dark-900 px-3 py-2 text-dark-100">
              <span>
                {d.nome}
                <span className="block text-xs text-dark-400">{d.empresa}</span>
              </span>
              <span className="text-xs text-green-400 text-right">{formatDateTime(d.vistoEm)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Enviados() {
  const utils = trpc.useUtils()
  const { data } = trpc.recados.enviados.useQuery(undefined, { refetchInterval: 30_000 })
  const [aberto, setAberto] = useState<number | null>(null)
  const [confirmar, setConfirmar] = useState<number | null>(null)
  const retirar = trpc.recados.retirar.useMutation({
    onSuccess: () => {
      setConfirmar(null)
      toast.success('Recado retirado da tela')
      void utils.recados.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (data && !data.length) return <p className="py-10 text-center text-dark-400">Nenhum recado enviado ainda.</p>
  return (
    <div className="space-y-3">
      {data?.map((r) => (
        <div key={r.id} className={`rounded-2xl border border-dark-600 bg-dark-800 p-4 space-y-3 ${r.retiradoEm ? 'opacity-70' : ''}`}>
          <div>
            <p className="text-base font-bold text-dark-50 break-words">{r.titulo}</p>
            <p className="text-xs text-dark-400">
              {r.autorNome} · {formatDateTime(r.createdAt)} · para {r.alvoDescricao}
            </p>
            {r.retiradoEm && (
              <p className="text-xs text-red-300">
                Retirado da tela em {formatDateTime(r.retiradoEm)}
                {r.retiradoPorNome && ` por ${r.retiradoPorNome}`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex-1 h-2.5 rounded-full bg-dark-700 overflow-hidden">
              <div className="h-full bg-green-500" style={{ width: `${r.total ? (r.vistos / r.total) * 100 : 0}%` }} />
            </div>
            <span className="shrink-0 text-sm font-semibold text-dark-100">
              {r.vistos} de {r.total} viram
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <button type="button" onClick={() => setAberto(aberto === r.id ? null : r.id)} className="flex items-center gap-1 py-1 text-gold-400 font-semibold">
              Ver recado e quem viu <ChevronDown size={16} className={aberto === r.id ? 'rotate-180' : ''} />
            </button>
            {!r.retiradoEm && r.vistos < r.total && (
              <button
                type="button"
                disabled={retirar.isPending}
                onClick={() => (confirmar === r.id ? retirar.mutate({ id: r.id }) : setConfirmar(r.id))}
                className={`py-1 ${confirmar === r.id ? 'text-red-300 font-bold' : 'text-dark-400 hover:text-dark-200'}`}
              >
                {confirmar === r.id ? 'Clique de novo para confirmar' : 'Retirar da tela'}
              </button>
            )}
          </div>
          {aberto === r.id && (
            <div className="space-y-4 border-t border-dark-600 pt-4">
              {r.mensagem && <p className="text-dark-100 whitespace-pre-wrap break-words">{r.mensagem}</p>}
              <RecadoImagens imagens={r.imagens} />
              <QuemViu id={r.id} />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function Recebidos() {
  const { data } = trpc.recados.recebidos.useQuery()
  if (data && !data.length) return <p className="py-10 text-center text-dark-400">Você ainda não recebeu nenhum recado.</p>
  return (
    <div className="space-y-3">
      {data?.map((r) => (
        <div key={r.id} className="rounded-2xl border border-dark-600 bg-dark-800 p-4 space-y-3">
          <div>
            <p className="text-base font-bold text-dark-50 break-words">{r.titulo}</p>
            <p className="text-xs text-dark-400">
              {r.autorNome} · {formatDateTime(r.createdAt)}
            </p>
          </div>
          {r.mensagem && <p className="text-dark-100 whitespace-pre-wrap break-words">{r.mensagem}</p>}
          <RecadoImagens imagens={r.imagens} />
          {r.vistoEm ? (
            <p className="flex items-center gap-1 text-xs text-green-400">
              <CheckCircle2 size={14} /> Visto em {formatDateTime(r.vistoEm)}
            </p>
          ) : (
            <p className="flex items-center gap-1 text-xs text-amber-300">
              <Clock size={14} /> Ainda não marcado como visto
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

export default function Recados() {
  const { data: podeDar } = trpc.recados.podeDar.useQuery()
  const [aba, setAba] = useState<'recebidos' | 'enviados'>('recebidos')
  const [novo, setNovo] = useState(false)
  const abas = useMemo(() => (podeDar ? (['recebidos', 'enviados'] as const) : (['recebidos'] as const)), [podeDar])
  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-heading font-bold text-dark-50">
          <Megaphone className="text-gold-400" /> Recados
        </h1>
        {podeDar && !novo && (
          <Button onClick={() => setNovo(true)}>
            <span className="flex items-center gap-1">
              <Plus size={16} /> Novo recado
            </span>
          </Button>
        )}
      </div>
      {podeDar && novo && (
        <NovoRecado
          onFechar={() => setNovo(false)}
          onEnviado={() => {
            setNovo(false)
            setAba('enviados')
          }}
        />
      )}
      {abas.length > 1 && (
        <div className="flex gap-2">
          {abas.map((a) => (
            <button key={a} type="button" onClick={() => setAba(a)} className={`rounded-full px-4 py-2 text-sm font-semibold ${aba === a ? 'bg-gold-500/20 text-gold-400' : 'text-dark-300 hover:bg-dark-800'}`}>
              {a === 'recebidos' ? 'Recebidos' : 'Enviados — quem viu'}
            </button>
          ))}
        </div>
      )}
      {aba === 'enviados' && podeDar ? <Enviados /> : <Recebidos />}
    </div>
  )
}
