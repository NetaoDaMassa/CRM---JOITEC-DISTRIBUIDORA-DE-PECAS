import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { trpc } from '../lib/trpc'
import { Textarea } from './ui/Input'
import Button from './ui/Button'

// Observações do cliente / prospect / lead (João, 2026-12-14). Os contatos
// entram sozinhos (WhatsApp/central); aqui o vendedor escreve COMO está a
// tratativa. Pelo menos 1 por mês. Ninguém apaga: editar guarda o texto antigo.

// "2026-12-14 13:05:00" (UTC) → "14/12/2026 10:05" (Brasília)
export function dataHoraBr(utc: string): string {
  const d = new Date(utc.replace(' ', 'T') + 'Z')
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// Selos dos cards: quem já tem observação neste mês (empresa atual).
export function useObservacoesNoMes() {
  const { data } = trpc.observacoes.noMes.useQuery(undefined, { staleTime: 60_000, retry: false })
  return useMemo(
    () => ({ carregou: !!data, clientes: new Set(data?.clienteIds ?? []), leads: new Set(data?.leadIds ?? []) }),
    [data]
  )
}

export function SeloSemObservacao({ falta, className = '' }: { falta: boolean; className?: string }) {
  if (!falta) return null
  return (
    <p className={`text-[11px] font-semibold text-red-300 bg-red-900/20 border border-red-700/40 rounded-lg px-2 py-1 ${className}`} title="Abra o card e escreva como está a tratativa com esse cliente — pelo menos 1 por mês">
      📝 Sem observação este mês
    </p>
  )
}

export default function Observacoes({ clienteId, leadId }: { clienteId?: number; leadId?: number }) {
  const utils = trpc.useUtils()
  const alvo = clienteId ? { clienteId } : { leadId }
  const { data, isLoading } = trpc.observacoes.listar.useQuery(alvo, { retry: false })
  const [texto, setTexto] = useState('')
  const [editando, setEditando] = useState<number | null>(null)
  const [textoEdicao, setTextoEdicao] = useState('')
  const [historicoAberto, setHistoricoAberto] = useState<number | null>(null)
  const [todas, setTodas] = useState(false)
  const recarregar = () => {
    utils.observacoes.listar.invalidate(alvo)
    utils.observacoes.noMes.invalidate()
    utils.observacoes.meuContador.invalidate()
    utils.observacoes.relatorio.invalidate()
  }
  const criar = trpc.observacoes.criar.useMutation({
    onSuccess: () => {
      toast.success('Observação salva')
      setTexto('')
      recarregar()
    },
    onError: (e) => toast.error(e.message),
  })
  const editar = trpc.observacoes.editar.useMutation({
    onSuccess: () => {
      toast.success('Observação corrigida — o texto antigo fica no histórico')
      setEditando(null)
      recarregar()
    },
    onError: (e) => toast.error(e.message),
  })

  const lista = data?.lista ?? []
  const visiveis = todas ? lista : lista.slice(0, 3)

  return (
    <div className="rounded-xl border border-gold-600/40 bg-dark-900/40 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-gold-300">📝 Observações — como está a tratativa</p>
        {data &&
          (data.temNoMes ? (
            <span className="text-[11px] text-green-300 bg-green-900/20 border border-green-700/40 rounded-full px-2 py-0.5">✓ atualizada este mês</span>
          ) : (
            <span className="text-[11px] font-semibold text-red-300 bg-red-900/20 border border-red-700/40 rounded-full px-2 py-0.5">falta a observação deste mês</span>
          ))}
      </div>

      <div className="space-y-2">
        <Textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={3}
          placeholder="Ex.: falei com o Carlos, vão comprar em janeiro; pediu preço do compressor 20 pés; está insatisfeito com o prazo de entrega…"
        />
        <div className="flex justify-end">
          <Button size="sm" disabled={texto.trim().length < 3 || criar.isPending} onClick={() => criar.mutate({ ...alvo, texto: texto.trim() })}>
            {criar.isPending ? 'Salvando…' : 'Salvar observação'}
          </Button>
        </div>
      </div>

      {isLoading && <p className="text-xs text-dark-400">Carregando…</p>}
      {data && lista.length === 0 && <p className="text-xs text-dark-400">Nenhuma observação ainda.</p>}
      <ul className="space-y-2">
        {visiveis.map((o) => (
          <li key={o.id} className="rounded-lg bg-dark-800/60 border border-dark-700 px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-dark-400 flex-wrap">
              <span>
                <b className="text-dark-200">{o.autor}</b> · {dataHoraBr(o.criadoEm)}
                {o.editadoEm && (
                  <button type="button" onClick={() => setHistoricoAberto(historicoAberto === o.id ? null : o.id)} className="ml-2 text-amber-300 hover:underline" title="Ver o que estava escrito antes">
                    ✏️ editado{o.editadoPor ? ` por ${o.editadoPor}` : ''} em {dataHoraBr(o.editadoEm)}
                  </button>
                )}
              </span>
              {o.podeEditar && editando !== o.id && (
                <button
                  type="button"
                  className="text-gold-400 hover:underline"
                  onClick={() => {
                    setEditando(o.id)
                    setTextoEdicao(o.texto)
                  }}
                >
                  Editar
                </button>
              )}
            </div>
            {editando === o.id ? (
              <div className="mt-2 space-y-2">
                <Textarea value={textoEdicao} onChange={(e) => setTextoEdicao(e.target.value)} rows={3} />
                <p className="text-[11px] text-dark-400">O texto antigo não some: fica guardado e aparece como "editado".</p>
                <div className="flex gap-2 justify-end">
                  <Button size="sm" variant="secondary" onClick={() => setEditando(null)}>
                    Cancelar
                  </Button>
                  <Button size="sm" disabled={textoEdicao.trim().length < 3 || editar.isPending} onClick={() => editar.mutate({ id: o.id, texto: textoEdicao.trim() })}>
                    Salvar correção
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-dark-100 whitespace-pre-wrap mt-1">{o.texto}</p>
            )}
            {historicoAberto === o.id && o.edicoes.length > 0 && (
              <div className="mt-2 border-t border-dark-700 pt-2 space-y-1">
                <p className="text-[11px] font-semibold text-amber-300">Histórico de edições</p>
                {o.edicoes.map((e, i) => (
                  <div key={i} className="text-[11px] text-dark-300">
                    <span className="text-dark-400">
                      {dataHoraBr(e.em)} · {e.por} — antes estava:
                    </span>
                    <p className="whitespace-pre-wrap line-through decoration-red-400/60 text-dark-400">{e.textoAnterior}</p>
                  </div>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {lista.length > 3 && (
        <button type="button" onClick={() => setTodas((v) => !v)} className="text-xs text-gold-400 hover:underline">
          {todas ? '▾ Mostrar só as últimas' : `▸ Ver todas as ${lista.length} observações`}
        </button>
      )}
    </div>
  )
}
