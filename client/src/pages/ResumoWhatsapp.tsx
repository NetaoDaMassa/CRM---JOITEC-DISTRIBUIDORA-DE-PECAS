// Resumo do dia do WhatsApp (João, 2026-12-15): a IA junta as conversas da
// Beemotik de cada vendedor num resumo só. Vendedor vê o dele; gestor vê de
// todos e abre o de cada um. Gerado sozinho todo dia 7h10 pro dia anterior.
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, MessageSquareQuote, RefreshCw } from 'lucide-react'
import { trpc } from '../lib/trpc'
import Button from '../components/ui/Button'
import Select from '../components/ui/Select'

export function diaBr(d: string) {
  const [a, m, dd] = d.split('-')
  const sem = new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' })
  return `${dd}/${m}/${a} (${sem})`
}

function horaBr(utc: string | null | undefined) {
  if (!utc) return ''
  const d = new Date(utc.replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

const TIPO: Record<string, { label: string; classe: string }> = {
  cliente: { label: 'cliente', classe: 'bg-emerald-500/15 text-emerald-300' },
  lead: { label: 'lead', classe: 'bg-sky-500/15 text-sky-300' },
  fornecedor: { label: 'fornecedor', classe: 'bg-dark-600 text-dark-300' },
  transportadora: { label: 'transportadora', classe: 'bg-dark-600 text-dark-300' },
  interno: { label: 'interno', classe: 'bg-dark-600 text-dark-300' },
  sem_cadastro: { label: 'sem cadastro', classe: 'bg-amber-500/15 text-amber-300' },
}

const SECOES = [
  { chave: 'esperandoResposta', titulo: 'Ficaram esperando resposta', cor: 'border-red-500/40', ponto: 'bg-red-400' },
  { chave: 'retornarHoje', titulo: 'Retornar hoje', cor: 'border-amber-500/40', ponto: 'bg-amber-400' },
  { chave: 'orcamentos', titulo: 'Pediram orçamento', cor: 'border-sky-500/40', ponto: 'bg-sky-400' },
  { chave: 'fechamentos', titulo: 'Fechou ou vai fechar', cor: 'border-emerald-500/40', ponto: 'bg-emerald-400' },
] as const

export function Detalhe({ data, userId, podeGerar = true }: { data: string; userId: number; podeGerar?: boolean }) {
  const utils = trpc.useUtils()
  const [pedindo, setPedindo] = useState(false)
  const [aberta, setAberta] = useState<number | null>(null)
  const { data: d, isLoading } = trpc.resumoWhatsapp.detalhe.useQuery(
    { data, userId },
    { refetchInterval: (q) => (pedindo || q.state.data?.situacao === 'gerando' ? 4000 : false) }
  )
  useEffect(() => {
    if (pedindo && d && d.situacao !== 'gerando' && d.situacao !== null) {
      setPedindo(false)
      utils.resumoWhatsapp.doDia.invalidate()
    }
  }, [d, pedindo, utils])
  const gerar = trpc.resumoWhatsapp.gerar.useMutation({
    onSuccess: () => {
      setPedindo(true)
      setTimeout(() => utils.resumoWhatsapp.detalhe.invalidate({ data, userId }), 1500)
    },
    onError: (e) => toast.error(e.message),
  })
  if (isLoading || !d) return <p className="text-sm text-dark-400">Carregando…</p>
  const gerando = pedindo || d.situacao === 'gerando'
  const porN = new Map(d.conversas.map((c) => [c.n, c]))
  const semResumo = d.conversas.filter((c) => !c.resumo).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-dark-400">
          {d.conversas.length} contato{d.conversas.length === 1 ? '' : 's'} no dia (conversas do mesmo cliente, em qualquer número seu, ficam juntas)
          {semResumo > 0 && ` · ${semResumo} ainda sem resumo da Beemotik`}
          {d.geradoEm && d.situacao === 'ok' && ` · resumo feito em ${horaBr(d.geradoEm)}`}
          {d.situacao === 'ok' && d.conversasNoResumo != null && d.conversasNoResumo < d.conversas.length && ` (com ${d.conversasNoResumo} contatos — chegaram mais depois)`}
        </p>
        {podeGerar && (
          <Button size="sm" variant="secondary" loading={gerando || gerar.isPending} onClick={() => gerar.mutate({ data, userId })}>
            <RefreshCw size={14} className="mr-1" /> {d.dados ? 'Gerar de novo' : 'Gerar agora'}
          </Button>
        )}
      </div>

      {gerando && <p className="text-sm text-sky-300">A IA está lendo as conversas… leva de 30 segundos a 2 minutos.</p>}
      {!gerando && d.situacao === 'erro' && <p className="text-sm text-red-300">{d.erro}</p>}
      {!gerando && !d.dados && d.situacao !== 'erro' && (
        <p className="text-sm text-dark-400">O resumo desse dia ainda não foi feito. Ele sai sozinho às 7h10 do dia seguinte — ou clique em <b>Gerar agora</b>.</p>
      )}

      {d.dados && (
        <>
          <div className="bg-dark-900/60 border border-dark-600 rounded-xl p-4">
            <p className="text-sm text-dark-100 leading-relaxed">{d.dados.visaoGeral}</p>
            {d.dados.dica && <p className="text-xs text-amber-200/90 mt-2">💡 {d.dados.dica}</p>}
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            {SECOES.map((s) => {
              const itens = d.dados![s.chave]
              return (
                <div key={s.chave} className={`bg-dark-900/40 border ${s.cor} rounded-xl p-4`}>
                  <h3 className="text-sm font-semibold text-dark-100 flex items-center gap-2 mb-2">
                    <span className={`w-2 h-2 rounded-full ${s.ponto}`} /> {s.titulo}
                    <span className="text-dark-400 font-normal">({itens.length})</span>
                  </h3>
                  {itens.length === 0 ? (
                    <p className="text-xs text-dark-500">Nada.</p>
                  ) : (
                    <ul className="space-y-2">
                      {itens.map((it, i) => {
                        const c = porN.get(it.conversa)
                        return (
                          <li key={i} className="text-sm">
                            <button type="button" className="text-left w-full hover:bg-dark-700/40 rounded-lg px-1 -mx-1" onClick={() => setAberta(aberta === it.conversa ? null : it.conversa)}>
                              <span className="font-medium text-dark-100">{c?.cadastro ?? c?.contato ?? `Conversa ${it.conversa}`}</span>
                              {c && c.cadastro && c.contato !== c.cadastro && <span className="text-dark-400"> · {c.contato}</span>}
                              {c && <span className="text-dark-500 text-xs"> · {c.hora}</span>}
                              <span className="block text-dark-300">{it.oque}</span>
                            </button>
                            {aberta === it.conversa && c?.resumo && <p className="mt-1 text-xs text-dark-400 bg-dark-800 rounded-lg p-2 whitespace-pre-line">Beemotik: {c.resumo}</p>}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}

      <details className="bg-dark-900/30 border border-dark-700 rounded-xl">
        <summary className="cursor-pointer px-4 py-2 text-sm text-dark-300">Todos os contatos do dia ({d.conversas.length})</summary>
        <ul className="divide-y divide-dark-700">
          {d.conversas.map((c) => (
            <li key={c.sessaoId} className="px-4 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-dark-500 text-xs w-10">{c.hora}</span>
                <span className="font-medium text-dark-100">{c.cadastro ?? c.contato}</span>
                {c.cadastro && c.contato !== c.cadastro && <span className="text-dark-400 text-xs">{c.contato}</span>}
                <span className={`text-[11px] px-1.5 py-0.5 rounded ${TIPO[c.tipo]?.classe ?? ''}`}>{TIPO[c.tipo]?.label ?? c.tipo}</span>
                {c.clienteMandouPrimeiro && <span className="text-[11px] text-dark-400">contato mandou primeiro</span>}
              </div>
              <p className="text-xs text-dark-400 mt-0.5 ml-12 whitespace-pre-line">{c.resumo ?? 'Ainda sem resumo (a conversa acaba depois de 8h sem mensagem).'}</p>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

export default function ResumoWhatsapp() {
  const { data: dias } = trpc.resumoWhatsapp.dias.useQuery()
  const [data, setData] = useState('')
  const [aberto, setAberto] = useState<number | null>(null)
  useEffect(() => {
    if (!data && dias) setData(dias.dias.includes(dias.ontem) ? dias.ontem : (dias.dias.find((x) => x < dias.ontem) ?? dias.dias[0] ?? dias.ontem))
  }, [dias, data])
  const { data: dia, isLoading } = trpc.resumoWhatsapp.doDia.useQuery({ data }, { enabled: !!data })
  const gestor = !!dias?.gestor
  const pessoas = dia?.pessoas ?? []
  const opcoes = [...new Set([...(dias?.dias ?? []), ...(data ? [data] : [])])].sort().reverse()

  const soma = (k: 'total' | 'esperando' | 'orcamentos' | 'fechamentos') => pessoas.reduce((s, p) => s + (p[k] ?? 0), 0)

  return (
    <div className="space-y-5 max-w-6xl">
      <div>
        <h1 className="text-xl font-bold text-dark-50 flex items-center gap-2">
          <MessageSquareQuote size={20} /> Resumo do WhatsApp
        </h1>
        <p className="text-sm text-dark-400">
          Todo dia às 7h10 a IA lê os resumos das conversas de WhatsApp do dia anterior (Beemotik) e monta um resumo só: quem ficou esperando resposta, o que retornar hoje, quem pediu orçamento e o que fechou.
          {gestor ? ' Você vê o resumo de cada vendedor — clique no nome para abrir.' : ''} Clique num item para ver o resumo da conversa. Conversas de cada pessoa ficam em <Link to="/meu-whatsapp" className="underline">Meu WhatsApp</Link>.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-72">
          <Select label="Dia" value={data} onChange={(e) => { setData(e.target.value); setAberto(null) }} options={opcoes.map((d) => ({ value: d, label: diaBr(d) }))} />
        </div>
        {gestor && pessoas.length > 0 && (
          <p className="text-sm text-dark-300 pb-2">
            {pessoas.length} pessoas · {soma('total')} conversas · <span className="text-red-300">{soma('esperando')} esperando resposta</span> · {soma('orcamentos')} orçamentos · <span className="text-emerald-300">{soma('fechamentos')} fechamentos</span>
            <span className="text-dark-500"> (contagens só de quem já tem resumo)</span>
          </p>
        )}
      </div>

      {isLoading || !data ? (
        <p className="text-sm text-dark-400">Carregando…</p>
      ) : pessoas.length === 0 ? (
        <p className="text-sm text-dark-400">Nenhuma conversa de WhatsApp nesse dia.</p>
      ) : !gestor ? (
        pessoas.map((p) => (
          <div key={p.userId} className="bg-dark-800 border border-dark-600 rounded-2xl p-5">
            {pessoas.length > 1 && <h2 className="text-sm font-semibold text-dark-100 mb-3">{p.nome}{p.empresa ? ` — ${p.empresa}` : ''}</h2>}
            <Detalhe data={data} userId={p.userId} />
          </div>
        ))
      ) : (
        <div className="bg-dark-800 border border-dark-600 rounded-2xl divide-y divide-dark-700">
          <div className="hidden md:grid grid-cols-[1fr_90px_110px_100px_100px_120px] gap-2 px-4 py-2 text-xs text-dark-400">
            <span>Vendedor</span><span className="text-right">Conversas</span><span className="text-right">Esperando resp.</span><span className="text-right">Orçamentos</span><span className="text-right">Fechamentos</span><span className="text-right">Resumo / leu?</span>
          </div>
          {pessoas.map((p) => (
            <div key={p.userId}>
              <button type="button" onClick={() => setAberto(aberto === p.userId ? null : p.userId)} className="w-full grid grid-cols-2 md:grid-cols-[1fr_90px_110px_100px_100px_120px] gap-2 px-4 py-3 text-sm text-left hover:bg-dark-700/40">
                <span className="flex items-center gap-1 font-medium text-dark-100">
                  {aberto === p.userId ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {p.nome}
                  {p.empresa && <span className="text-xs text-dark-500 font-normal">· {p.empresa}</span>}
                </span>
                <span className="md:text-right text-dark-200">{p.total}</span>
                <span className={`md:text-right ${p.esperando ? 'text-red-300 font-semibold' : 'text-dark-400'}`}>{p.esperando ?? '—'}</span>
                <span className="md:text-right text-dark-300">{p.orcamentos ?? '—'}</span>
                <span className="md:text-right text-emerald-300">{p.fechamentos ?? '—'}</span>
                <span className="md:text-right text-xs">
                  {p.situacao === 'ok' ? (p.lidoEm ? <span className="text-emerald-400" title={`Leu em ${horaBr(p.lidoEm)}`}>✓ leu {horaBr(p.lidoEm)}</span> : <span className="text-amber-300">não leu</span>) : p.situacao === 'gerando' ? <span className="text-sky-300">gerando…</span> : p.situacao === 'erro' ? <span className="text-red-300">erro</span> : <span className="text-dark-500">não feito</span>}
                </span>
              </button>
              {aberto === p.userId && (
                <div className="px-4 pb-5">
                  <Detalhe data={data} userId={p.userId} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
