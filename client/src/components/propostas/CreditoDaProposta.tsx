import { useState } from 'react'
import toast from 'react-hot-toast'
import { HandCoins, Clock, CheckCircle2, XCircle } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { parseValorBr } from '../../lib/valorBr'
import { formatarMoeda } from '../../lib/moeda'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { Input, Textarea } from '../ui/Input'

// Odin Compressores (João, 2026-12-04): a consulta / limite de crédito é
// pedida aqui na proposta; a Agatha faz a solicitação em Consulta/Solicitação
// de Crédito. Ainda não bloqueia o vendedor de pedir direto lá.
export default function CreditoDaProposta({ propostaId, podeAgir }: { propostaId: number; podeAgir: boolean }) {
  const utils = trpc.useUtils()
  const { data } = trpc.pedidosCreditoProposta.daProposta.useQuery({ propostaId }, { retry: false })
  const [aberto, setAberto] = useState(false)
  const [tipo, setTipo] = useState<'consulta' | 'limite'>('consulta')
  const [valor, setValor] = useState('')
  const [obs, setObs] = useState('')
  const pedir = trpc.pedidosCreditoProposta.pedir.useMutation({
    onSuccess: () => {
      toast.success('Pedido enviado — a Agatha faz a solicitação ao financeiro')
      setAberto(false)
      setValor('')
      setObs('')
      utils.pedidosCreditoProposta.daProposta.invalidate({ propostaId })
    },
    onError: (e) => toast.error(e.message),
  })
  const cancelar = trpc.pedidosCreditoProposta.cancelar.useMutation({
    onSuccess: () => utils.pedidosCreditoProposta.daProposta.invalidate({ propostaId }),
    onError: (e) => toast.error(e.message),
  })
  if (!data) return null
  const visiveis = data.pedidos.filter((p) => p.status !== 'cancelado').slice(0, 4)

  const situacao = (p: (typeof data.pedidos)[number]) => {
    if (p.status === 'aguardando') return <span className="flex items-center gap-1 text-amber-300"><Clock size={12} /> esperando a Agatha fazer a solicitação</span>
    const s = p.solicitacao
    if (!s || s.status === 'pendente') return <span className="flex items-center gap-1 text-sky-300"><Clock size={12} /> solicitado ao financeiro{s ? ` (#${s.id})` : ''} — aguardando resposta</span>
    if (s.status === 'liberado')
      return <span className="flex items-center gap-1 text-green-300"><CheckCircle2 size={12} /> liberado{s.valorLiberado ? ` ${formatarMoeda(s.valorLiberado)}` : ''}{s.serasaLimpo === false ? ' · Serasa com restrição' : ''}</span>
    return <span className="flex items-center gap-1 text-red-300"><XCircle size={12} /> negado{s.motivo ? ` — ${s.motivo}` : ''}</span>
  }

  return (
    <div className="px-6 mt-3">
      <div className="rounded-xl border border-dark-600 bg-dark-900/60 p-3 flex flex-wrap items-center gap-3">
        <div className="text-xs text-dark-300 flex-1 min-w-[200px] space-y-1">
          <p className="text-dark-400">Crédito do cliente</p>
          {!visiveis.length && <p className="text-dark-500">Nenhuma consulta pedida por esta proposta.</p>}
          {visiveis.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2">
              <span className="text-dark-200 font-medium">{p.tipo === 'limite' ? 'Limite' : 'Consulta'}{p.valorPedido ? ` (${formatarMoeda(p.valorPedido)})` : ''}:</span>
              {situacao(p)}
              {p.status === 'aguardando' && podeAgir && (
                <button type="button" className="text-dark-500 hover:text-red-400 underline" onClick={() => cancelar.mutate({ id: p.id })}>
                  cancelar
                </button>
              )}
            </div>
          ))}
        </div>
        {podeAgir && (
          <Button size="sm" variant="secondary" onClick={() => setAberto(true)}>
            <HandCoins size={14} className="mr-1" /> Solicitar consulta/limite de crédito
          </Button>
        )}
      </div>

      <Modal open={aberto} onClose={() => setAberto(false)} title="Solicitar consulta/limite de crédito" size="sm">
        <div className="p-5 space-y-3">
          <p className="text-xs text-dark-400">O pedido vai pra Agatha, que faz a solicitação ao financeiro. A resposta aparece aqui na proposta.</p>
          <div className="flex gap-2">
            <Button size="sm" variant={tipo === 'consulta' ? 'primary' : 'secondary'} onClick={() => setTipo('consulta')}>Consulta</Button>
            <Button size="sm" variant={tipo === 'limite' ? 'primary' : 'secondary'} onClick={() => setTipo('limite')}>Limite de crédito</Button>
          </div>
          <Input label="Valor do pedido (R$, opcional)" inputMode="decimal" placeholder="Ex.: 15.900,00" value={valor} onChange={(e) => setValor(e.target.value)} />
          <Textarea label="Observação (opcional)" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />
          <Button
            className="w-full"
            loading={pedir.isPending}
            onClick={() => {
              const v = valor.trim() ? parseValorBr(valor) : undefined
              if (valor.trim() && !(v! > 0)) return toast.error('Valor inválido')
              pedir.mutate({ propostaId, tipo, valorPedido: v, observacao: obs.trim() || undefined })
            }}
          >
            Enviar para a Agatha
          </Button>
        </div>
      </Modal>
    </div>
  )
}
