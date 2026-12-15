import { useEffect, useState } from 'react'
import { ArrowLeft, Paperclip, Search } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { formatDateTime } from '../../lib/utils'
import { TextoMarcos } from '../../components/MarcosIa'
import MarcosBase from './MarcosBase'

// Tudo que a equipe perguntou pro Marcos (João, 2026-12-11). Só superAdmin.
const CAMPO = 'rounded-lg bg-dark-800 border border-dark-600 px-3 py-2 text-sm text-dark-100'

export default function MarcosConversas() {
  const [aba, setAba] = useState<'conversas' | 'base'>('conversas')
  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-dark-100">Marcos (IA)</h1>
        <p className="text-sm text-dark-300">Só a direção vê esta tela.</p>
      </div>
      <div className="flex gap-1 border-b border-dark-700">
        {([['conversas', 'Conversas da equipe'], ['base', 'O que o Marcos sabe']] as const).map(([k, t]) => (
          <button key={k} onClick={() => setAba(k)} className={`px-4 py-2 text-sm -mb-px border-b-2 ${aba === k ? 'border-primary-500 text-dark-100' : 'border-transparent text-dark-400 hover:text-dark-200'}`}>
            {t}
          </button>
        ))}
      </div>
      {aba === 'conversas' ? <Conversas /> : <MarcosBase />}
    </div>
  )
}

function Conversas() {
  const [userId, setUserId] = useState<number | undefined>()
  const [digitado, setDigitado] = useState('')
  const [busca, setBusca] = useState('')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [soFora, setSoFora] = useState(false)
  const [pagina, setPagina] = useState(1)
  const [aberta, setAberta] = useState<{ id: string; userId: number | null; nome: string; empresa: string } | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setBusca(digitado.trim()), 350)
    return () => clearTimeout(t)
  }, [digitado])
  useEffect(() => setPagina(1), [userId, busca, de, ate, soFora])

  const { data, isLoading } = trpc.marcosIa.conversas.useQuery(
    { userId, busca: busca || undefined, de: de || undefined, ate: ate || undefined, soFora: soFora || undefined, pagina },
    { refetchInterval: 20_000, placeholderData: (x) => x }
  )
  const { data: falas } = trpc.marcosIa.verConversa.useQuery({ conversaId: aberta?.id ?? '', userId: aberta?.userId ?? null }, { enabled: !!aberta, refetchInterval: 10_000 })

  return (
    <div className="space-y-4">
      <p className="text-sm text-dark-300">Tudo o que a equipe perguntou para a IA.</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Pessoa" value={userId ?? ''} onChange={(e) => setUserId(e.target.value ? Number(e.target.value) : undefined)} className={CAMPO}>
          <option value="">Todo mundo</option>
          {data?.pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
        <label className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-400" />
          <input aria-label="Procurar nas conversas" value={digitado} maxLength={80} onChange={(e) => setDigitado(e.target.value)} placeholder="Procurar uma palavra nas conversas" className={`${CAMPO} w-full pl-9`} />
        </label>
        <input aria-label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} className={CAMPO} />
        <input aria-label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} className={CAMPO} />
        <button aria-pressed={soFora} onClick={() => setSoFora(!soFora)} className={`rounded-lg border px-3 py-2 text-sm ${soFora ? 'border-amber-500 bg-amber-900/30 text-amber-200' : 'border-dark-600 text-dark-300'}`}>
          Fora do trabalho
        </button>
      </div>

      <div className="grid md:grid-cols-[340px_1fr] gap-4 items-start">
        <div className={`${aberta ? 'hidden md:block' : ''} rounded-xl border border-dark-700 bg-dark-900 overflow-hidden`}>
          <div className="max-h-[68vh] overflow-y-auto divide-y divide-dark-800">
            {isLoading && <p className="p-4 text-sm text-dark-300">Carregando…</p>}
            {data && !data.conversas.length && <p className="p-4 text-sm text-dark-300">Nenhuma conversa encontrada.</p>}
            {data?.conversas.map((c) => (
              <button key={`${c.id}-${c.userId}`} onClick={() => setAberta(c)} className={`block w-full text-left px-4 py-3 hover:bg-dark-800 ${aberta?.id === c.id && aberta.userId === c.userId ? 'bg-dark-800' : ''}`}>
                <span className="flex justify-between gap-2">
                  <span className="font-semibold text-sm text-dark-100 truncate">{c.nome}</span>
                  <span className="text-xs text-dark-400 shrink-0">{formatDateTime(c.fim)}</span>
                </span>
                <span className="block text-sm text-dark-300 truncate">{c.assunto}</span>
                <span className="block text-xs text-dark-400">
                  {c.empresa} · {c.perguntas} pergunta{c.perguntas > 1 ? 's' : ''}
                  {c.fora > 0 && <span className="text-amber-300"> · {c.fora} fora do trabalho</span>}
                </span>
              </button>
            ))}
          </div>
          {(pagina > 1 || data?.temMais) && (
            <div className="flex justify-between p-2 border-t border-dark-700 text-sm">
              <button disabled={pagina === 1} onClick={() => setPagina(pagina - 1)} className="px-3 py-1 text-dark-200 disabled:opacity-40">
                Mais novas
              </button>
              <button disabled={!data?.temMais} onClick={() => setPagina(pagina + 1)} className="px-3 py-1 text-dark-200 disabled:opacity-40">
                Mais antigas
              </button>
            </div>
          )}
        </div>

        <div className={`${aberta ? '' : 'hidden md:block'} rounded-xl border border-dark-700 bg-dark-900`}>
          {!aberta ? (
            <p className="p-8 text-center text-sm text-dark-300">Escolha uma conversa ao lado para ler inteira.</p>
          ) : (
            <>
              <div className="flex items-center gap-2 px-4 py-3 border-b border-dark-700">
                <button onClick={() => setAberta(null)} aria-label="Voltar" className="md:hidden p-1 text-dark-200">
                  <ArrowLeft size={18} />
                </button>
                <p className="font-semibold text-dark-100">
                  {aberta.nome} <span className="font-normal text-sm text-dark-400">· {aberta.empresa}</span>
                </p>
              </div>
              <div className="max-h-[68vh] overflow-y-auto p-4 space-y-5">
                {falas?.map((f) => (
                  <div key={f.id} className="space-y-2">
                    <div className="ml-auto w-fit max-w-[85%]">
                      <p className="text-right text-[11px] text-dark-400 mb-0.5">{formatDateTime(f.quando)}</p>
                      <div className="rounded-2xl rounded-br-sm px-3.5 py-2 text-sm whitespace-pre-wrap break-words bg-[#59bfd0] text-[#13233f]">
                        {f.anexos.map((a, i) => (
                          <span key={i} className="flex items-center gap-1.5 font-semibold">
                            <Paperclip size={13} className="shrink-0" /> {a}
                          </span>
                        ))}
                        {f.pergunta}
                      </div>
                    </div>
                    <div className="w-fit max-w-[85%]">
                      <div className={`rounded-2xl rounded-bl-sm px-3.5 py-2 text-sm break-words border ${f.situacao === 'respondida' ? 'bg-dark-800 border-dark-700 text-dark-100' : 'bg-amber-900/30 border-amber-600/40 text-amber-100'}`}>
                        <TextoMarcos texto={f.resposta ?? 'Sem resposta.'} />
                      </div>
                      <p className="mt-1 text-[11px] text-dark-400">
                        {f.situacao === 'fora_do_assunto' ? 'Fora do trabalho' : f.situacao === 'erro' ? 'Não conseguiu responder' : f.consultas.length ? `Consultou: ${f.consultas.join(', ')}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
