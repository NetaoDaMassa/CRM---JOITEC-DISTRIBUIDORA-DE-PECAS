import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Check, Undo2, X } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { formatDateTime } from '../../lib/utils'
import { formatarMoeda } from '../../lib/moeda'

// Adiantamento PIX (financeiro, 2026-11-13): todas as vendas à vista e
// entrada + boleto da Joitec, Odin Tubos e Odin Automação. O vendedor anexa o
// comprovante no card do cliente; aqui o financeiro confere.

const TIPO_LABEL: Record<string, string> = { avista: 'À vista / PIX', entrada_boleto: 'Entrada + boleto' }

// Condição com parcelas ("à vista + 28", "entrada + boleto"): o PIX é só a
// entrada — busca o valor da nota de adiantamento do pedido no SAP.
const temParcelas = (l: { tipo: string | null; condicaoPagamento: string | null }) => l.tipo === 'entrada_boleto' || /\+/.test(l.condicaoPagamento ?? '')
function useEntradaSap(l: { vendaId: number; pedidoSapEntry: number | null; tipo: string | null; condicaoPagamento: string | null }, ativo: boolean) {
  return trpc.adiantamentoPix.entradaSap.useQuery({ vendaId: l.vendaId }, { enabled: ativo && !!l.pedidoSapEntry && temParcelas(l), staleTime: 5 * 60_000 })
}
function EntradaSap({ l, ativo }: { l: { vendaId: number; pedidoSapEntry: number | null; tipo: string | null; condicaoPagamento: string | null }; ativo: boolean }) {
  const { data, isLoading, isFetched } = useEntradaSap(l, ativo)
  if (!ativo || !l.pedidoSapEntry || !temParcelas(l)) return null
  if (isLoading) return <p className="text-xs text-dark-500 mt-0.5">Buscando a entrada no SAP…</p>
  if (!data) return isFetched ? <p className="text-xs text-amber-300 mt-0.5">Entrada não encontrada no SAP (sem nota de adiantamento do pedido) — confira pelo valor combinado.</p> : null
  return (
    <p className="mt-1 inline-block rounded-lg border border-emerald-600/60 bg-emerald-900/30 px-2 py-1 text-sm font-bold text-emerald-200">
      PIX da entrada (SAP): {formatarMoeda(data.valor)} <span className="text-[11px] font-normal text-emerald-300/80">· adiantamento {data.numeros.join(', ')}</span>
    </p>
  )
}
function TextoConfirmar({ l }: { l: { vendaId: number; pedidoSapEntry: number | null; tipo: string | null; condicaoPagamento: string | null; valor: number } }) {
  const { data } = useEntradaSap(l, true)
  return <>{`Confirma que abriu o comprovante e que o PIX ${data ? `da entrada de ${formatarMoeda(data.valor)}` : `de ${formatarMoeda(l.valor)}`} caiu na conta?`}</>
}

function urlArquivo(path: string) {
  return path.startsWith('/') || path.startsWith('http') ? path : `/uploads/${path}`
}

// 1 arquivo = "Ver comprovante"; vários = um link por arquivo.
// onAbrir: a conferência em 2 passos só libera depois de abrir o comprovante.
function LinksComprovantes({ arquivos, onAbrir }: { arquivos: { path: string; nome: string | null }[]; onAbrir?: () => void }) {
  if (!arquivos.length) return null
  return (
    <div className="flex flex-wrap justify-end gap-x-3 gap-y-0.5">
      {arquivos.map((a, i) => (
        <a key={a.path} href={urlArquivo(a.path)} target="_blank" rel="noreferrer" onClick={onAbrir} className="text-sm text-sky-300 hover:underline" title={a.nome ?? undefined}>
          📎 {arquivos.length > 1 ? `Comprovante ${i + 1}` : 'Ver comprovante'}
        </a>
      ))}
    </div>
  )
}

// O vendedor não anexou no card e mandou pela conversa com a Rubia: o
// financeiro anexa por ele e escolhe o erro (João, 2026-12-01: "pontuar os
// erros que acontecer para podermos melhorar o processo").
const ERROS = [
  { v: 'nao_anexou', l: 'Não anexou o comprovante no card (mandou pela conversa)' },
  { v: 'comprovante_errado', l: 'Comprovante errado ou ilegível' },
  { v: 'venda_errada', l: 'Anexou na venda errada' },
  { v: 'outro', l: 'Outro' },
] as const
type ErroPix = (typeof ERROS)[number]['v']

function AnexarPeloFinanceiro({ vendaId, onFeito }: { vendaId: number; onFeito: () => void }) {
  const [aberto, setAberto] = useState(false)
  const [arquivos, setArquivos] = useState<{ path: string; nome: string }[]>([])
  const [erro, setErro] = useState<ErroPix>('nao_anexou')
  const [obs, setObs] = useState('')
  const [enviando, setEnviando] = useState(false)
  const salvar = trpc.adiantamentoPix.anexarPeloFinanceiro.useMutation({
    onSuccess: () => (toast.success('Comprovante anexado e erro registrado — agora é só conferir'), setAberto(false), setArquivos([]), setObs(''), onFeito()),
    onError: (e) => toast.error(e.message),
  })
  const enviar = async (lista: FileList | null) => {
    const files = lista ? Array.from(lista) : []
    if (!files.length) return
    setEnviando(true)
    try {
      const novos: { path: string; nome: string }[] = []
      for (const f of files) {
        const form = new FormData()
        form.append('file', f)
        const r = await fetch('/upload/revenda-financeiro-anexo', { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('odin_token')}` }, body: form })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error ?? `Falha ao enviar ${f.name}`)
        novos.push({ path: j.path, nome: j.nome || f.name })
      }
      setArquivos((a) => [...a, ...novos])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }
  if (!aberto)
    return (
      <button className="text-[11px] text-dark-400 hover:text-dark-100 underline" onClick={() => setAberto(true)}>
        Vendedor mandou pela conversa? Anexar por ele
      </button>
    )
  return (
    <div className="rounded-lg border border-dark-600 bg-dark-900 p-2 space-y-1.5 w-[280px] text-left">
      <p className="text-xs text-dark-100 font-medium">Anexar pelo vendedor (fica registrado como erro)</p>
      {arquivos.map((a) => (
        <p key={a.path} className="text-[11px] text-sky-300 truncate">📎 {a.nome}</p>
      ))}
      <label className="inline-block cursor-pointer rounded border border-dashed border-dark-500 px-2 py-1 text-[11px] text-dark-200 hover:bg-dark-800">
        {enviando ? 'Enviando…' : arquivos.length ? '+ outro arquivo' : '📎 Escolher comprovante'}
        <input type="file" multiple accept="image/*,application/pdf" className="hidden" disabled={enviando} onChange={(e) => (enviar(e.target.files), (e.target.value = ''))} />
      </label>
      <select value={erro} onChange={(e) => setErro(e.target.value as ErroPix)} className="w-full rounded border border-dark-600 bg-dark-800 px-2 py-1 text-[11px] text-dark-100">
        {ERROS.map((x) => (
          <option key={x.v} value={x.v}>{x.l}</option>
        ))}
      </select>
      <input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Observação (opcional)" className="w-full rounded border border-dark-600 bg-dark-800 px-2 py-1 text-[11px] text-dark-100" />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="secondary" onClick={() => setAberto(false)}>Cancelar</Button>
        <Button size="sm" disabled={!arquivos.length || enviando || salvar.isPending} onClick={() => salvar.mutate({ vendaId, arquivos, erroTipo: erro, erroObs: obs || undefined })}>
          Anexar
        </Button>
      </div>
    </div>
  )
}

function Erros() {
  const [desde, setDesde] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
  })
  const { data, isLoading } = trpc.adiantamentoPix.erros.useQuery({ desde })
  return (
    <div className="space-y-4">
      <p className="text-sm text-dark-400">
        Toda vez que o financeiro anexa o comprovante pelo vendedor (porque ele mandou pela conversa em vez de anexar no card), fica registrado aqui, para melhorar o processo.
      </p>
      <div className="flex items-center gap-2">
        <span className="text-sm text-dark-300">Desde</span>
        <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="max-w-[12rem]" />
      </div>
      {isLoading && <p className="text-sm text-dark-400">Carregando…</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-dark-700 bg-dark-800 p-3">
              <p className="text-xs font-semibold text-dark-300 mb-1">Por vendedor</p>
              {data.porVendedor.length === 0 && <p className="text-xs text-dark-500">Nenhum erro 🎉</p>}
              {data.porVendedor.map((x) => (
                <div key={x.nome} className="flex justify-between text-sm"><span className="text-dark-100">{x.nome}</span><b className="text-amber-300">{x.n}</b></div>
              ))}
            </div>
            <div className="rounded-xl border border-dark-700 bg-dark-800 p-3">
              <p className="text-xs font-semibold text-dark-300 mb-1">Por tipo de erro</p>
              {data.porTipo.length === 0 && <p className="text-xs text-dark-500">—</p>}
              {data.porTipo.map((x) => (
                <div key={x.nome} className="flex justify-between text-sm gap-2"><span className="text-dark-100">{x.nome}</span><b className="text-amber-300">{x.n}</b></div>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            {data.itens.map((i) => (
              <div key={i.vendaId} className="rounded-lg border border-dark-700 bg-dark-800 px-3 py-2 text-sm">
                <p className="text-dark-100">
                  {i.clienteNome}{i.numeroPedido ? ` · pedido ${i.numeroPedido}` : ''} · <span className="text-dark-400">👤 {i.vendedorNome}</span>
                </p>
                <p className="text-xs text-amber-300">{i.erroLabel}{i.erroObs ? ` — ${i.erroObs}` : ''}</p>
                <p className="text-[11px] text-dark-500">{i.empresaNome} · {formatarMoeda(i.valor)} · registrado {i.erroEm ? formatDateTime(i.erroEm) : ''}{i.registradoPor ? ` por ${i.registradoPor}` : ''}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function Lista({ aba }: { aba: 'conferir' | 'conferido' }) {
  const utils = trpc.useUtils()
  const { data, isLoading } = trpc.adiantamentoPix.listar.useQuery({ aba })
  const [busca, setBusca] = useState('')
  // Conferir em 2 passos (João, 2026-11-17: pedido 9524 apareceu como
  // conferido sem o financeiro ter conferido — o botão "Conferido" parecia
  // só um aviso). Só libera depois de abrir o comprovante, e pede confirmação.
  const [abertos, setAbertos] = useState<Set<number>>(new Set())
  const [confirmando, setConfirmando] = useState<number | null>(null)
  const recarregar = () => {
    utils.adiantamentoPix.listar.invalidate()
    utils.adiantamentoPix.contagem.invalidate()
  }
  const conferir = trpc.adiantamentoPix.conferir.useMutation({ onSuccess: () => (toast.success('Conferido'), setConfirmando(null), recarregar()), onError: (e) => toast.error(e.message) })
  const desfazer = trpc.adiantamentoPix.desfazerConferencia.useMutation({ onSuccess: () => (toast.success('Voltou para À conferir'), recarregar()), onError: (e) => toast.error(e.message) })

  const q = busca.trim().toLowerCase()
  const lista = (data ?? []).filter(
    (l) => !q || [l.clienteNome, l.clienteCodigo, l.vendedorNome, l.numeroPedido, l.empresaNome].some((x) => (x ?? '').toLowerCase().includes(q))
  )

  return (
    <div className="space-y-3">
      <Input placeholder="Buscar cliente, pedido, vendedor…" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {isLoading && <p className="text-sm text-dark-400">Carregando…</p>}
      {!isLoading && lista.length === 0 && (
        <p className="text-sm text-dark-400">{aba === 'conferir' ? 'Nada para conferir.' : 'Nenhum comprovante conferido ainda.'}</p>
      )}
      <div className="space-y-2">
        {lista.map((l) => (
          <div
            key={l.vendaId}
            className={`rounded-xl border p-3 ${l.clienteBalcao && l.status !== 'conferido' ? 'border-2 border-orange-400 bg-orange-950/40' : `bg-dark-800 ${l.status === 'aguardando' ? 'border-amber-700/50' : l.status === 'anexado' ? 'border-sky-700/50' : 'border-dark-600'}`}`}
          >
            {/* Cliente esperando no balcão (João, 2026-12-03): prioridade, fica no topo. */}
            {l.clienteBalcao && l.status !== 'conferido' && (
              <p className="mb-2 inline-block rounded-lg bg-orange-500 px-2.5 py-1 text-xs font-extrabold text-dark-900">🏪 CLIENTE ESPERANDO NO BALCÃO — CONFERIR PRIMEIRO</p>
            )}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-dark-100">
                  {l.clienteNome}
                  {l.numeroPedido && <span className="text-dark-400"> · pedido {l.numeroPedido}</span>}
                </p>
                <p className="text-xs text-dark-400">
                  {l.empresaNome} · 👤 {l.vendedorNome} · venda em {formatDateTime(l.dataFechamento)}
                </p>
                <p className="text-xs text-dark-300 mt-0.5">
                  <span className="font-semibold text-dark-100">{formatarMoeda(l.valor)}</span> · {l.condicaoPagamento} ·{' '}
                  <span className="text-gold-400">{TIPO_LABEL[l.tipo ?? ''] ?? l.tipo}</span>
                  {l.numeroNotaFiscal && <> · NF {l.numeroNotaFiscal}</>}
                </p>
                <EntradaSap l={l} ativo={l.status === 'anexado'} />
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                {l.status === 'aguardando' && (
                  <>
                    <span className="text-[11px] font-bold rounded-lg px-2 py-1 border text-amber-200 bg-amber-900/30 border-amber-600/60">⏳ AGUARDANDO COMPROVANTE DO VENDEDOR</span>
                    <AnexarPeloFinanceiro vendaId={l.vendaId} onFeito={recarregar} />
                  </>
                )}
                {l.erroLabel && <span className="text-[11px] text-amber-300 max-w-[260px] text-right">⚠ Erro registrado: {l.erroLabel}{l.erroObs ? ` — ${l.erroObs}` : ''}</span>}
                {l.status === 'anexado' && (l.comprovantes.length > 0 || l.garantia) && (
                  <>
                    {l.garantia ? (
                      <span className="text-[11px] font-bold rounded-lg px-2 py-1 border text-sky-200 bg-sky-900/30 border-sky-600/60">{l.motivo === 'brinde' ? '🎁 BRINDE' : '🛡 GARANTIA'} — sem comprovante</span>
                    ) : (
                      <LinksComprovantes arquivos={l.comprovantes} onAbrir={() => setAbertos((s) => new Set(s).add(l.vendaId))} />
                    )}
                    <span className="text-[11px] text-dark-500">{l.garantia ? 'marcado' : 'anexado'} {l.anexadoEm ? formatDateTime(l.anexadoEm) : ''}</span>
                    {confirmando === l.vendaId ? (
                      <div className="rounded-lg border border-gold-600/60 bg-dark-900 p-2 text-right space-y-1.5 max-w-[260px]">
                        <p className="text-xs text-dark-100">
                          {l.garantia
                            ? `Confirma que esta venda (${formatarMoeda(l.valor)}) é ${l.motivo === 'brinde' ? 'brinde' : 'garantia'} e não precisa de PIX?`
                            : <TextoConfirmar l={l} />}
                        </p>
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="secondary" onClick={() => setConfirmando(null)}>
                            Cancelar
                          </Button>
                          <Button size="sm" onClick={() => conferir.mutate({ vendaId: l.vendaId })} disabled={conferir.isPending}>
                            <Check size={14} className="mr-1" /> Sim, conferi
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setConfirmando(l.vendaId)} disabled={!l.garantia && !abertos.has(l.vendaId)}>
                          <Check size={14} className="mr-1" /> Marcar como conferido
                        </Button>
                        {!l.garantia && !abertos.has(l.vendaId) && <span className="text-[11px] text-dark-500">abra o comprovante antes</span>}
                      </>
                    )}
                  </>
                )}
                {l.status === 'conferido' && (
                  <>
                    {l.garantia && (
                      <span className="text-[11px] text-sky-300 max-w-[320px] text-right" title={l.observacao ?? undefined}>
                        {l.motivo === 'brinde' ? '🎁 Brinde' : '🛡 Garantia'} — sem comprovante (
                        {l.observacao?.startsWith('Automático') ? 'liberado pela observação do pedido no SAP' : 'liberado automático pelo vendedor'})
                      </span>
                    )}
                    <LinksComprovantes arquivos={l.comprovantes} />
                    <span className="text-[11px] text-green-400">
                      ✓ conferido {l.conferidoEm ? formatDateTime(l.conferidoEm) : ''} {l.conferidoPor ? `por ${l.conferidoPor}` : ''}
                    </span>
                    <button className="text-[11px] text-dark-500 hover:text-dark-200 inline-flex items-center gap-1" onClick={() => desfazer.mutate({ vendaId: l.vendaId })}>
                      <Undo2 size={12} /> desfazer
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Palavras({ titulo, valores, onMudar }: { titulo: string; valores: string[]; onMudar: (v: string[]) => void }) {
  const [nova, setNova] = useState('')
  const adicionar = () => {
    const v = nova.trim()
    if (v && !valores.includes(v)) onMudar([...valores, v])
    setNova('')
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-dark-100">{titulo}</p>
      <div className="flex flex-wrap gap-1.5">
        {valores.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-dark-700 px-2.5 py-1 text-xs text-dark-100">
            {v}
            <button aria-label={`Tirar ${v}`} onClick={() => onMudar(valores.filter((x) => x !== v))} className="text-dark-400 hover:text-red-400">
              <X size={12} />
            </button>
          </span>
        ))}
        {valores.length === 0 && <span className="text-xs text-dark-500">nenhuma</span>}
      </div>
      <div className="flex gap-2">
        <Input placeholder="Palavra (ex.: vista)" value={nova} onChange={(e) => setNova(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && adicionar()} />
        <Button size="sm" variant="secondary" onClick={adicionar}>
          Adicionar
        </Button>
      </div>
    </div>
  )
}

function Configuracao() {
  const utils = trpc.useUtils()
  const { data } = trpc.adiantamentoPix.configuracao.useQuery()
  const [avista, setAvista] = useState<string[]>([])
  const [entrada, setEntrada] = useState<string[]>([])
  const [desde, setDesde] = useState('')
  useEffect(() => {
    if (!data) return
    setAvista(data.regra.avista)
    setEntrada(data.regra.entrada)
    setDesde(data.desde)
  }, [data])
  const salvar = trpc.adiantamentoPix.salvarConfiguracao.useMutation({
    onSuccess: () => {
      toast.success('Configuração salva')
      utils.adiantamentoPix.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!data) return <p className="text-sm text-dark-400">Carregando…</p>
  return (
    <div className="space-y-5">
      <p className="text-sm text-dark-400">
        A venda entra no PIX quando a <b>condição de pagamento</b> dela tem uma destas palavras. Vale para Joitec, Odin Tubos, Odin Automação, Compretec Loja Física e Odin Compressores (desde 16/12).
      </p>
      <Palavras titulo="À vista / PIX" valores={avista} onMudar={setAvista} />
      <Palavras titulo="Entrada + boleto" valores={entrada} onMudar={setEntrada} />
      <div className="space-y-1">
        <p className="text-sm font-medium text-dark-100">Vale para vendas a partir de</p>
        <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="max-w-[12rem]" />
        <p className="text-xs text-dark-500">Vendas antes desse dia não pedem comprovante nem travam a expedição.</p>
      </div>
      <Button onClick={() => salvar.mutate({ avista, entrada, desde })} disabled={salvar.isPending || !desde}>
        Salvar
      </Button>
      {data.condicoesSap.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium text-dark-100">Condições do SAP — como ficam com a regra salva</p>
          <div className="rounded-xl border border-dark-700 divide-y divide-dark-700 max-h-80 overflow-y-auto">
            {data.condicoesSap.map((c) => (
              <div key={c.nome} className="flex justify-between px-3 py-1.5 text-sm">
                <span className="text-dark-200">{c.nome}</span>
                <span className={c.tipo ? 'text-gold-400' : 'text-dark-500'}>{c.tipo ? TIPO_LABEL[c.tipo] : 'não pede comprovante'}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function AdiantamentoPix() {
  const [tab, setTab] = useState<'conferir' | 'conferido' | 'erros' | 'config'>('conferir')
  const { data: cont } = trpc.adiantamentoPix.contagem.useQuery()
  return (
    <div className="p-6 space-y-4 max-w-4xl">
      <div>
        <h1 className="font-heading text-xl text-dark-50">Adiantamento PIX</h1>
        <p className="text-sm text-dark-400 mt-1">
          Vendas à vista e entrada + boleto da Joitec, Odin Tubos, Odin Automação, Compretec Loja Física e Odin Compressores. O vendedor anexa o comprovante do PIX no card do cliente. Sem ele, a NF e a expedição
          ficam travadas. Aqui o financeiro confere.
        </p>
      </div>
      <div className="flex gap-1 border-b border-dark-700">
        {(['conferir', 'conferido', 'erros', 'config'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-2 text-sm border-b-2 transition-colors ${tab === t ? 'border-gold-500 text-gold-400 font-medium' : 'border-transparent text-dark-400 hover:text-dark-200'}`}
          >
            {t === 'conferir' ? 'À conferir' : t === 'conferido' ? 'Conferido' : t === 'erros' ? '⚠ Erros' : 'Configuração'}
            {t === 'conferir' && cont && (cont.aConferir > 0 || cont.aguardandoVendedor > 0) && (
              <span className="ml-1.5 text-[11px] text-dark-400">
                ({cont.aConferir} com comprovante · {cont.aguardandoVendedor} esperando vendedor)
              </span>
            )}
          </button>
        ))}
      </div>
      {tab === 'conferir' && <Lista aba="conferir" />}
      {tab === 'conferido' && <Lista aba="conferido" />}
      {tab === 'erros' && <Erros />}
      {tab === 'config' && <Configuracao />}
    </div>
  )
}
