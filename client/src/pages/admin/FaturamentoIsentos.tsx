import { useState } from 'react'
import toast from 'react-hot-toast'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { formatDateTime } from '../../lib/utils'
import { formatarMoeda } from '../../lib/moeda'

// Faturista (Dani, financeiro 2026-11-13): a parte da expedição só com os
// pedidos de clientes ISENTOS, com "Aguardando pagamento" e "Pago".
// João, 2026-12-01: "Pago" exige o comprovante — é ele que libera a NF pra
// baixar na Expedição e vai junto com ela. Nada disso aparece pro comercial.

type Comprovante = { path: string; nome: string; tipo?: string | null }

async function enviarComprovante(file: File): Promise<Comprovante> {
  const formData = new FormData()
  formData.append('file', file)
  const token = localStorage.getItem('odin_token')
  const resp = await fetch('/upload/revenda-financeiro-anexo', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData })
  const json = await resp.json()
  if (!resp.ok) throw new Error(json.error ?? 'Falha no envio do arquivo')
  return { path: json.path, nome: json.nome, tipo: json.tipo }
}

function LinksComprovantes({ lista }: { lista: Comprovante[] }) {
  if (!lista.length) return null
  return (
    <div className="flex flex-wrap gap-1 justify-end">
      {lista.map((c) => (
        <a key={c.path} href={c.path} target="_blank" rel="noreferrer" className="text-[11px] rounded border border-dark-600 bg-dark-900/60 px-1.5 py-0.5 text-sky-300 hover:text-sky-200 max-w-[220px] truncate">
          📎 {c.nome}
        </a>
      ))}
    </div>
  )
}

// Aguardando: anexa o(s) comprovante(s) e só então libera o "Conferido / Pago".
function MarcarPago({ id, iniciais, onPago, salvando }: { id: number; iniciais: Comprovante[]; onPago: (id: number, c: Comprovante[]) => void; salvando: boolean }) {
  const [lista, setLista] = useState<Comprovante[]>(iniciais)
  const [enviando, setEnviando] = useState(false)
  const anexar = async (files: FileList | null) => {
    if (!files?.length) return
    setEnviando(true)
    try {
      const novos: Comprovante[] = []
      for (const f of Array.from(files)) novos.push(await enviarComprovante(f))
      setLista((l) => [...l, ...novos].slice(0, 10))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }
  return (
    <div className="flex flex-col items-end gap-1">
      {lista.map((c) => (
        <span key={c.path} className="flex items-center gap-1 text-[11px]">
          <a href={c.path} target="_blank" rel="noreferrer" className="text-sky-300 hover:text-sky-200 max-w-[200px] truncate">📎 {c.nome}</a>
          <button className="text-dark-500 hover:text-red-400" title="Tirar" onClick={() => setLista((l) => l.filter((x) => x.path !== c.path))}>✕</button>
        </span>
      ))}
      <label className={`text-[11px] cursor-pointer rounded-lg border border-dashed px-2 py-1 ${lista.length ? 'border-dark-600 text-dark-400 hover:text-dark-200' : 'border-amber-600/70 text-amber-200 hover:bg-amber-900/20'}`}>
        {enviando ? 'Enviando…' : lista.length ? '+ outro comprovante' : '📎 Anexar comprovante'}
        <input type="file" accept="image/*,application/pdf" multiple className="hidden" disabled={enviando} onChange={(e) => { anexar(e.target.files); e.target.value = '' }} />
      </label>
      <Button size="sm" onClick={() => onPago(id, lista)} disabled={salvando || enviando || !lista.length} title={lista.length ? '' : 'Anexe o comprovante primeiro'}>
        ✓ Conferido / Pago
      </Button>
      {!lista.length && <span className="text-[10px] text-dark-500">Anexe o comprovante para liberar</span>}
    </div>
  )
}

export default function FaturamentoIsentos() {
  const [aba, setAba] = useState<'aguardando' | 'pago' | 'removido'>('aguardando')
  const [excluindo, setExcluindo] = useState<number | null>(null)
  const [busca, setBusca] = useState('')
  const utils = trpc.useUtils()
  const { data, isLoading } = trpc.faturamentoIsentos.listar.useQuery({ aba })
  const marcar = trpc.faturamentoIsentos.marcar.useMutation({
    onSuccess: (_r, v) => {
      toast.success(v.status === 'pago' ? 'Pago — NF liberada na Expedição com o comprovante' : v.status === 'removido' ? 'Excluído da lista (está na aba Excluídos se precisar voltar)' : 'Voltou para aguardando pagamento (NF travada de novo)')
      setExcluindo(null)
      utils.faturamentoIsentos.listar.invalidate()
      utils.expedicao.fila.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const q = busca.trim().toLowerCase()
  const lista = (data?.lista ?? []).filter((p) => !q || [p.clienteNome, p.clienteCodigo, p.pedidosSap, p.nfNumero, p.vendedor, p.empresaNome].some((x) => (x ?? '').toLowerCase().includes(q)))

  return (
    <div className="p-6 space-y-4 max-w-4xl">
      <div>
        <h1 className="font-heading text-xl text-dark-50">Faturamento — clientes isentos</h1>
        <p className="text-sm text-dark-400 mt-1">
          Pedidos da expedição (Joitec, Odin Tubos e Odin Automação) de clientes <b>isentos</b>. Confira o pagamento, anexe o comprovante e clique em <b>Conferido / Pago</b>. Só então a Expedição consegue baixar a NF, e o comprovante vai junto com ela. O comercial não vê nada disso.
        </p>
      </div>
      <div className="flex gap-1 border-b border-dark-700">
        {(['aguardando', 'pago', 'removido'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setAba(t)}
            className={`px-3 py-2 text-sm border-b-2 transition-colors ${aba === t ? 'border-gold-500 text-gold-400 font-medium' : 'border-transparent text-dark-400 hover:text-dark-200'}`}
          >
            {t === 'aguardando' ? 'Aguardando pagamento' : t === 'pago' ? 'Pago' : 'Excluídos'}
            {data?.total && <span className="ml-1 text-[11px] text-dark-500">({data.total[t]})</span>}
          </button>
        ))}
      </div>
      <Input placeholder="Buscar cliente, pedido, NF, vendedor…" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {isLoading && <p className="text-sm text-dark-400">Carregando…</p>}
      {!isLoading && lista.length === 0 && <p className="text-sm text-dark-400">Nenhum pedido aqui.</p>}
      <div className="space-y-2">
        {lista.map((p) => (
          <div key={p.id} className={`rounded-xl border bg-dark-800 p-3 ${p.pagamentoStatus === 'pago' ? 'border-green-800/50' : p.pagamentoStatus === 'removido' ? 'border-dark-600 opacity-75' : 'border-amber-700/50'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-dark-100">
                  Pedido {p.pedidosSap} · {p.clienteNome}
                  <span className="ml-2 inline-block text-[10px] font-bold rounded bg-violet-900/40 text-violet-200 border border-violet-600/60 px-1.5 py-0.5 align-middle">CLIENTE ISENTO</span>
                </p>
                <p className="text-xs text-dark-400">
                  {p.empresaNome} · {p.vendedor ? `👤 ${p.vendedor} · ` : ''}picking em {p.dataPicking.split('-').reverse().join('/')}
                </p>
                <p className="text-xs text-dark-300">
                  {p.valor != null && <b className="text-dark-100">{formatarMoeda(p.valor)}</b>}
                  {p.condicao && ` · ${p.condicao}`} · Expedição: {p.etapaLabel}
                  {p.nfNumero && ` · NF ${p.nfNumero}`}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {p.pagamentoStatus === 'aguardando' ? (
                  <>
                    <span className="text-[11px] font-bold rounded-lg px-2 py-1 border text-amber-200 bg-amber-900/30 border-amber-600/60">💰 AGUARDANDO PAGAMENTO</span>
                    <MarcarPago id={p.id} iniciais={p.comprovantes} salvando={marcar.isPending} onPago={(id, comprovantes) => marcar.mutate({ id, status: 'pago', comprovantes })} />
                    {excluindo === p.id ? (
                      <span className="flex items-center gap-1 text-[11px]">
                        <span className="text-red-300">Excluir da lista?</span>
                        <Button size="sm" variant="danger" disabled={marcar.isPending} onClick={() => marcar.mutate({ id: p.id, status: 'removido' })}>Sim, excluir</Button>
                        <button className="text-dark-400 hover:text-dark-200" onClick={() => setExcluindo(null)}>não</button>
                      </span>
                    ) : (
                      <button className="text-[11px] text-dark-500 hover:text-red-400" onClick={() => setExcluindo(p.id)}>🗑 Excluir da lista</button>
                    )}
                  </>
                ) : p.pagamentoStatus === 'removido' ? (
                  <>
                    <span className="text-[11px] font-bold rounded-lg px-2 py-1 border text-dark-300 bg-dark-900/40 border-dark-600">🗑 EXCLUÍDO</span>
                    <span className="text-[11px] text-dark-500">
                      {p.pagamentoAlteradoEm ? formatDateTime(p.pagamentoAlteradoEm) : ''} {p.pagamentoAlteradoPor ? `· ${p.pagamentoAlteradoPor}` : ''}
                    </span>
                    <button className="text-[11px] text-dark-400 hover:text-dark-200" onClick={() => marcar.mutate({ id: p.id, status: 'aguardando' })}>
                      voltar para aguardando
                    </button>
                  </>
                ) : (
                  <>
                    <span className="text-[11px] font-bold rounded-lg px-2 py-1 border text-green-300 bg-green-900/20 border-green-700/40">✓ PAGO</span>
                    <span className="text-[11px] text-dark-500">
                      {p.pagamentoAlteradoEm ? formatDateTime(p.pagamentoAlteradoEm) : ''} {p.pagamentoAlteradoPor ? `· ${p.pagamentoAlteradoPor}` : ''}
                    </span>
                    <LinksComprovantes lista={p.comprovantes} />
                    <button className="text-[11px] text-dark-500 hover:text-dark-200" onClick={() => marcar.mutate({ id: p.id, status: 'aguardando' })}>
                      voltar para aguardando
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
