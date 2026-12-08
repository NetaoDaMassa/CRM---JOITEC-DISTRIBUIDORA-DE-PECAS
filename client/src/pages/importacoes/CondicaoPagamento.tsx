import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus, Trash2, AlertTriangle, X } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import { numOuNull, numParaCampo, usd } from '../../lib/importacoesShared'
import { MOMENTOS_PAGAMENTO, type ModeloPagamento } from '@server/lib/importacoesRegras'

// Condição de pagamento personalizável (João, 2026-12-08): quantas parcelas
// quiser, cada uma com nome, % do FOB (ou valor), quando paga e vencimento.
// Modelos prontos + os que a equipe salvar.

type Linha = { rotulo: string; pct: string; valor: string; momento: string; vencimento: string }

const r2 = (n: number) => Math.round(n * 100) / 100

export default function CondicaoPagamento({ open, onClose, processoId, fob, emAberto }: { open: boolean; onClose: () => void; processoId: number; fob: number; emAberto: number }) {
  const utils = trpc.useUtils()
  const { data: modelos } = trpc.importacoes.modelosPagamento.useQuery(undefined, { enabled: open })
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [substituir, setSubstituir] = useState(true)
  const [salvarModelo, setSalvarModelo] = useState(false)
  const [nomeModelo, setNomeModelo] = useState('')
  const deModelo = (m: ModeloPagamento) =>
    setLinhas(m.parcelas.map((p) => ({ rotulo: p.rotulo, pct: numParaCampo(p.percentual), valor: fob ? numParaCampo(r2((fob * p.percentual) / 100)) : '', momento: p.momento, vencimento: '' })))
  useEffect(() => {
    if (open) (setLinhas([{ rotulo: '', pct: '', valor: '', momento: '', vencimento: '' }]), setSalvarModelo(false), setNomeModelo(''), setSubstituir(true))
  }, [open])
  const definir = trpc.importacoes.definirCondicao.useMutation({ onError: (e) => toast.error(e.message) })
  const salvarMod = trpc.importacoes.salvarModeloPagamento.useMutation({ onError: (e) => toast.error(e.message) })
  const excluirMod = trpc.importacoes.excluirModeloPagamento.useMutation({ onSuccess: () => utils.importacoes.modelosPagamento.invalidate(), onError: (e) => toast.error(e.message) })

  const set = (i: number, campo: keyof Linha, v: string) =>
    setLinhas((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l
        const n = { ...l, [campo]: v }
        // % ↔ valor andam juntos (base = FOB)
        if (campo === 'pct' && fob) n.valor = numOuNull(v) != null ? numParaCampo(r2((fob * numOuNull(v)!) / 100)) : ''
        if (campo === 'valor' && fob) n.pct = numOuNull(v) != null ? numParaCampo(r2((numOuNull(v)! / fob) * 100)) : ''
        return n
      })
    )
  const totPct = linhas.reduce((s, l) => s + (numOuNull(l.pct) ?? 0), 0)
  const totVal = linhas.reduce((s, l) => s + (numOuNull(l.valor) ?? 0), 0)
  const validas = linhas.filter((l) => l.rotulo.trim() && (numOuNull(l.valor) ?? 0) > 0)
  const pctOk = Math.abs(totPct - 100) < 0.01
  const gravar = async () => {
    await definir.mutateAsync({
      processoId,
      substituir: emAberto > 0 && substituir,
      parcelas: validas.map((l) => ({ rotulo: l.rotulo.trim(), percentual: numOuNull(l.pct), valor: numOuNull(l.valor)!, moeda: 'USD' as const, vencimento: l.vencimento || null, momento: l.momento.trim() || null })),
    })
    if (salvarModelo && nomeModelo.trim())
      await salvarMod.mutateAsync({ nome: nomeModelo.trim(), parcelas: validas.map((l) => ({ rotulo: l.rotulo.trim(), percentual: numOuNull(l.pct) ?? 0, momento: l.momento.trim() })) })
    toast.success('Condição de pagamento gravada')
    utils.importacoes.invalidate()
    onClose()
  }
  const inp = 'w-full bg-dark-900 border border-dark-600 rounded-lg px-2 py-1.5 text-sm text-dark-100'
  return (
    <Modal open={open} onClose={onClose} title="Condição de pagamento do fornecedor" size="xl">
      <div className="space-y-3">
        <p className="text-sm text-dark-300">
          Monte as parcelas como foi combinado com o fornecedor — quantas quiser. O % é sobre o valor da mercadoria ({fob ? usd(fob) : 'sem valor FOB/itens ainda — digite o valor de cada parcela'}).
        </p>
        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-xs text-dark-500 mr-1">Começar de um modelo:</span>
          {(modelos?.padrao ?? []).map((m) => (
            <button key={m.nome} type="button" onClick={() => deModelo(m)} className="text-xs px-2.5 py-1 rounded-full border border-dark-600 text-dark-200 hover:border-gold-600/60">
              {m.nome}
            </button>
          ))}
          {(modelos?.proprios ?? []).map((m) => (
            <span key={m.nome} className="inline-flex items-center text-xs rounded-full border border-gold-600/40 text-gold-200">
              <button type="button" onClick={() => deModelo(m)} className="pl-2.5 pr-1 py-1">
                {m.nome}
              </button>
              <button type="button" title="Excluir modelo" onClick={() => window.confirm(`Excluir o modelo "${m.nome}"?`) && excluirMod.mutate({ nome: m.nome })} className="pr-2 text-dark-400 hover:text-red-300">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
        <datalist id="momentos-pagamento">
          {MOMENTOS_PAGAMENTO.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-dark-500 text-left">
                <th className="px-1 py-1">Parcela</th>
                <th className="px-1 py-1 w-20">%</th>
                <th className="px-1 py-1 w-32">Valor (US$)</th>
                <th className="px-1 py-1">Quando paga</th>
                <th className="px-1 py-1 w-36">Vencimento</th>
                <th className="w-6" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={i}>
                  <td className="px-1 py-1">
                    <input className={inp} value={l.rotulo} placeholder={`Ex.: ${['Antes da produção', 'Depois da inspeção', 'Final'][i] ?? 'Parcela'}`} onChange={(e) => set(i, 'rotulo', e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={`${inp} font-mono text-right`} inputMode="decimal" value={l.pct} onChange={(e) => set(i, 'pct', e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={`${inp} font-mono text-right`} inputMode="decimal" value={l.valor} onChange={(e) => set(i, 'valor', e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={inp} list="momentos-pagamento" value={l.momento} placeholder="Ex.: Antes do embarque" onChange={(e) => set(i, 'momento', e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={inp} type="date" value={l.vencimento} onChange={(e) => set(i, 'vencimento', e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <button type="button" className="text-dark-400 hover:text-red-300" onClick={() => setLinhas(linhas.filter((_, j) => j !== i))}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              <tr className="border-t border-dark-700">
                <td className="px-1 py-2">
                  <button type="button" className="text-xs text-gold-300 hover:text-gold-200 inline-flex items-center gap-1" onClick={() => setLinhas([...linhas, { rotulo: '', pct: '', valor: '', momento: '', vencimento: '' }])}>
                    <Plus size={13} /> parcela
                  </button>
                </td>
                <td className={`px-1 py-2 text-right font-mono ${pctOk ? 'text-green-300' : 'text-amber-300'}`}>{numParaCampo(r2(totPct))}%</td>
                <td className="px-1 py-2 text-right font-mono text-dark-100">{usd(totVal)}</td>
                <td colSpan={3} />
              </tr>
            </tbody>
          </table>
        </div>
        {fob > 0 && !pctOk && totPct > 0 && (
          <p className="text-xs text-amber-300 flex gap-1.5">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" /> As parcelas somam {numParaCampo(r2(totPct))}% ({usd(totVal)}), não 100% do valor da mercadoria ({usd(fob)}). Pode gravar assim se foi o combinado.
          </p>
        )}
        {emAberto > 0 && (
          <label className="flex items-center gap-2 text-sm text-dark-200">
            <input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} /> Trocar as {emAberto} parcela(s) do fornecedor ainda em aberto por estas (as já pagas ficam)
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm text-dark-200">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={salvarModelo} onChange={(e) => setSalvarModelo(e.target.checked)} /> Salvar como modelo para os próximos processos
          </label>
          {salvarModelo && <input className={`${inp} max-w-xs`} placeholder="Nome do modelo, ex.: Mercury 30/30/40" value={nomeModelo} onChange={(e) => setNomeModelo(e.target.value)} />}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!validas.length || validas.length !== linhas.filter((l) => l.rotulo || l.valor || l.pct).length || (salvarModelo && !nomeModelo.trim())} loading={definir.isPending} onClick={gravar}>
            Gravar {validas.length} parcela(s)
          </Button>
        </div>
      </div>
    </Modal>
  )
}
