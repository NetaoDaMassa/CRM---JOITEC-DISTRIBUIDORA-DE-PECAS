import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { BookOpen, FileText, Plus, RefreshCw, Search, StickyNote, Trash2 } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { formatDateTime } from '../../lib/utils'

// O que o Marcos sabe (João, 2026-12-15): catálogos de Arquivos/Mídia + anotações
// (playbook de vendas etc.). Soma ao conhecimento geral dele, não substitui.
const CAMPO = 'rounded-lg bg-dark-800 border border-dark-600 px-3 py-2 text-sm text-dark-100'

const SITUACAO: Record<string, { txt: string; cor: string }> = {
  pendente: { txt: 'Na fila para ler', cor: 'text-dark-300' },
  lendo: { txt: 'Lendo o arquivo…', cor: 'text-sky-300' },
  pronto: { txt: 'Pronto', cor: 'text-emerald-300' },
  sem_texto: { txt: 'Sem texto (só imagem)', cor: 'text-amber-300' },
  erro: { txt: 'Não conseguiu ler', cor: 'text-red-300' },
}

const mb = (b: number | null) => (b ? `${(b / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : '')

export default function MarcosBase() {
  const utils = trpc.useUtils()
  const { data } = trpc.marcosIa.base.useQuery(undefined, { refetchInterval: (q) => (q.state.data?.fontes.some((f) => f.situacao === 'pendente' || f.situacao === 'lendo') ? 4000 : false) })
  const [escolhendo, setEscolhendo] = useState(false)
  const [nota, setNota] = useState<{ id?: number; titulo: string; texto: string; empresaId: number | null } | null>(null)
  const recarregar = () => utils.marcosIa.base.invalidate()
  const remover = trpc.marcosIa.baseRemover.useMutation({ onSuccess: recarregar })
  const reler = trpc.marcosIa.baseReler.useMutation({ onSuccess: recarregar })

  const arquivos = data?.fontes.filter((f) => f.tipo === 'arquivo') ?? []
  const notas = data?.fontes.filter((f) => f.tipo === 'nota') ?? []

  return (
    <div className="space-y-5">
      <p className="text-sm text-dark-300">
        Tudo aqui <b>soma</b> ao que o Marcos já sabe sobre ar comprimido: se a resposta não estiver nos materiais, ele responde com o conhecimento geral dele. Os catálogos ele consulta quando alguém pergunta de produto; as anotações ele sabe sempre.
      </p>

      <section className="rounded-xl border border-dark-700 bg-dark-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-dark-100 flex items-center gap-2">
            <BookOpen size={18} /> Catálogos e arquivos ({arquivos.length})
          </h2>
          <button onClick={() => setEscolhendo(true)} className="rounded-lg bg-primary-600 hover:bg-primary-500 px-3 py-2 text-sm text-white flex items-center gap-1">
            <Plus size={15} /> Escolher de Arquivos/Mídia
          </button>
        </div>
        {!arquivos.length && <p className="text-sm text-dark-400">Nenhum arquivo ainda. Escolha os catálogos em PDF que já estão em Arquivos/Mídia.</p>}
        <div className="divide-y divide-dark-800">
          {arquivos.map((f) => (
            <div key={f.id} className="py-2 flex items-center gap-3">
              <FileText size={16} className="text-dark-400 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-dark-100 truncate">{f.titulo}</p>
                <p className="text-xs text-dark-400">
                  {f.empresa ?? 'Todas as empresas'} · <span className={SITUACAO[f.situacao]?.cor}>{SITUACAO[f.situacao]?.txt}</span>
                  {f.situacao === 'pronto' && ` · ${f.paginas} páginas com texto`}
                  {f.erro && <span className="text-amber-300"> · {f.erro}</span>}
                </p>
              </div>
              <button title="Ler de novo" aria-label="Ler de novo" onClick={() => reler.mutate({ id: f.id })} className="p-1.5 text-dark-400 hover:text-dark-100">
                <RefreshCw size={15} />
              </button>
              <button title="Tirar do Marcos" aria-label="Tirar do Marcos" onClick={() => remover.mutate({ id: f.id })} className="p-1.5 text-dark-400 hover:text-red-300">
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        <p className="text-xs text-dark-400">Tirar daqui não apaga nada de Arquivos/Mídia. Catálogo que é só foto (sem texto) o Marcos não consegue ler.</p>
      </section>

      <section className="rounded-xl border border-dark-700 bg-dark-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-dark-100 flex items-center gap-2">
            <StickyNote size={18} /> Anotações e playbook ({notas.length})
          </h2>
          <button onClick={() => setNota({ titulo: '', texto: '', empresaId: null })} className="rounded-lg border border-dark-600 hover:border-dark-400 px-3 py-2 text-sm text-dark-100 flex items-center gap-1">
            <Plus size={15} /> Nova anotação
          </button>
        </div>
        {!notas.length && <p className="text-sm text-dark-400">Escreva aqui o que o Marcos deve saber sempre: diferenciais, como abordar, respostas para objeções, regras de garantia.</p>}
        <div className="divide-y divide-dark-800">
          {notas.map((f) => (
            <div key={f.id} className="py-2 flex items-start gap-3">
              <button onClick={() => setNota({ id: f.id, titulo: f.titulo, texto: f.texto ?? '', empresaId: f.empresaId })} className="flex-1 min-w-0 text-left">
                <p className="text-sm text-dark-100">{f.titulo}</p>
                <p className="text-xs text-dark-400 line-clamp-2 whitespace-pre-line">{f.texto}</p>
                <p className="text-[11px] text-dark-500">
                  {f.empresa ?? 'Todas as empresas'} · editado em {formatDateTime(f.atualizadoEm)}
                </p>
              </button>
              <button title="Apagar anotação" aria-label="Apagar anotação" onClick={() => remover.mutate({ id: f.id })} className="p-1.5 text-dark-400 hover:text-red-300">
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        {data && (
          <p className="text-xs text-dark-400">
            {data.letrasNotas.toLocaleString('pt-BR')} de {data.limiteNotas.toLocaleString('pt-BR')} letras usadas. Texto grande (playbook inteiro) fica melhor em PDF em Arquivos/Mídia, escolhido acima.
          </p>
        )}
      </section>

      {escolhendo && <EscolherArquivos jaTem={new Set(arquivos.map((a) => a.arquivoId ?? 0))} fechar={() => setEscolhendo(false)} />}
      {nota && <EditarNota nota={nota} fechar={() => setNota(null)} />}
    </div>
  )
}

function EscolherArquivos({ jaTem, fechar }: { jaTem: Set<number>; fechar: () => void }) {
  const utils = trpc.useUtils()
  const [digitado, setDigitado] = useState('')
  const [busca, setBusca] = useState('')
  const [marcados, setMarcados] = useState<number[]>([])
  useEffect(() => {
    const t = setTimeout(() => setBusca(digitado.trim()), 300)
    return () => clearTimeout(t)
  }, [digitado])
  const { data, isLoading } = trpc.marcosIa.baseArquivos.useQuery({ busca: busca || undefined })
  const adicionar = trpc.marcosIa.baseAdicionar.useMutation({
    onSuccess: (r) => {
      toast.success(`${r.adicionados} arquivo(s) enviados para leitura. Catálogo grande leva alguns minutos.`)
      utils.marcosIa.base.invalidate()
      fechar()
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={fechar}>
      <div className="w-full max-w-2xl rounded-xl bg-dark-900 border border-dark-700 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-dark-100">Escolher de Arquivos/Mídia</h3>
        <label className="relative block">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-400" />
          <input autoFocus aria-label="Procurar arquivo" value={digitado} onChange={(e) => setDigitado(e.target.value)} placeholder="Procurar por nome, pasta ou empresa" className={`${CAMPO} w-full pl-9`} />
        </label>
        <p className="text-xs text-dark-400">Só aparecem PDFs e textos, de todas as empresas. Catálogos primeiro.</p>
        <div className="max-h-[50vh] overflow-y-auto divide-y divide-dark-800">
          {isLoading && <p className="p-3 text-sm text-dark-300">Carregando…</p>}
          {data?.length === 0 && <p className="p-3 text-sm text-dark-400">Nada encontrado.</p>}
          {data?.map((a) => {
            const tem = jaTem.has(a.id)
            return (
              <label key={a.id} className={`flex items-center gap-3 py-2 px-1 ${tem ? 'opacity-50' : 'cursor-pointer'}`}>
                <input type="checkbox" disabled={tem} checked={tem || marcados.includes(a.id)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, a.id] : marcados.filter((x) => x !== a.id))} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-dark-100 truncate">{a.nome}</span>
                  <span className="block text-xs text-dark-400">
                    {a.empresa} · {a.pasta ?? 'sem pasta'} {mb(a.tamanho) && `· ${mb(a.tamanho)}`} {tem && '· já está no Marcos'}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={fechar} className="rounded-lg border border-dark-600 px-3 py-2 text-sm text-dark-300">
            Cancelar
          </button>
          <button disabled={!marcados.length || adicionar.isPending} onClick={() => adicionar.mutate({ arquivoIds: marcados })} className="rounded-lg bg-primary-600 hover:bg-primary-500 disabled:opacity-50 px-3 py-2 text-sm text-white">
            Ensinar ao Marcos ({marcados.length})
          </button>
        </div>
      </div>
    </div>
  )
}

function EditarNota({ nota, fechar }: { nota: { id?: number; titulo: string; texto: string; empresaId: number | null }; fechar: () => void }) {
  const utils = trpc.useUtils()
  const [n, setN] = useState(nota)
  const { data: empresas } = trpc.empresas.list.useQuery()
  const salvar = trpc.marcosIa.baseNota.useMutation({
    onSuccess: () => {
      toast.success('Anotação salva. O Marcos já usa na próxima pergunta.')
      utils.marcosIa.base.invalidate()
      fechar()
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={fechar}>
      <div className="w-full max-w-2xl rounded-xl bg-dark-900 border border-dark-700 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-dark-100">{nota.id ? 'Editar anotação' : 'Nova anotação'}</h3>
        <input aria-label="Título" value={n.titulo} maxLength={120} onChange={(e) => setN({ ...n, titulo: e.target.value })} placeholder="Título (ex.: Diferenciais dos compressores Odin)" className={`${CAMPO} w-full`} />
        <select aria-label="Empresa" value={n.empresaId ?? ''} onChange={(e) => setN({ ...n, empresaId: e.target.value ? Number(e.target.value) : null })} className={`${CAMPO} w-full`}>
          <option value="">Vale para todas as empresas</option>
          {(empresas as { id: number; nome: string }[] | undefined)?.map((e) => (
            <option key={e.id} value={e.id}>
              Só {e.nome}
            </option>
          ))}
        </select>
        <textarea aria-label="Texto" value={n.texto} maxLength={20000} rows={12} onChange={(e) => setN({ ...n, texto: e.target.value })} placeholder="O que o Marcos deve saber. Escreva como explicaria para um vendedor novo." className={`${CAMPO} w-full`} />
        <div className="flex justify-end gap-2">
          <button onClick={fechar} className="rounded-lg border border-dark-600 px-3 py-2 text-sm text-dark-300">
            Cancelar
          </button>
          <button disabled={!n.titulo.trim() || !n.texto.trim() || salvar.isPending} onClick={() => salvar.mutate(n)} className="rounded-lg bg-primary-600 hover:bg-primary-500 disabled:opacity-50 px-3 py-2 text-sm text-white">
            Salvar
          </button>
        </div>
      </div>
    </div>
  )
}
