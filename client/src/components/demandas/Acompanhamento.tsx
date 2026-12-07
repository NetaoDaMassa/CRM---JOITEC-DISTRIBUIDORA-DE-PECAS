import { Fragment, useState } from 'react'
import { trpc } from '../../lib/trpc'
import { Input } from '../ui/Input'
import { hojeIso, infoPrioridade, dataBr } from './prioridade'

// Visão do gestor: quem fechou o dia, quem fez a revisão de sexta, quantas
// abertas/atrasadas/urgentes cada um tem (quadros da empresa ativa).
function CartoesDaPessoa({ userId, onAbrir }: { userId: number; onAbrir: (id: number) => void }) {
  const { data } = trpc.demandas.cartoesDaPessoa.useQuery({ userId })
  if (!data) return <p className="text-xs text-dark-500">Carregando...</p>
  if (!data.length) return <p className="text-xs text-dark-500">Nenhum cartão aberto.</p>
  const hoje = hojeIso()
  return (
    <div className="flex flex-wrap gap-1.5">
      {data.map((c) => (
        <button
          key={c.id}
          onClick={() => onAbrir(c.id)}
          className={`rounded-lg border border-l-4 ${infoPrioridade(c.prioridade).borda} border-dark-600 bg-dark-800 px-2 py-1 text-left text-xs hover:border-gold-600`}
        >
          <span className="text-dark-100">{c.rotinaId ? '🔁 ' : ''}{c.titulo}</span>
          {c.dataLimite && <span className={`ml-1.5 ${c.dataLimite.slice(0, 10) < hoje ? 'text-red-400' : 'text-dark-500'}`}>{dataBr(c.dataLimite)}</span>}
          <span className="ml-1.5 text-dark-600">{c.quadro?.nome}</span>
        </button>
      ))}
    </div>
  )
}

export default function Acompanhamento({ onAbrir }: { onAbrir: (id: number) => void }) {
  const [data, setData] = useState(hojeIso())
  const { data: r } = trpc.demandas.acompanhamento.useQuery({ data })
  const [aberto, setAberto] = useState<number | null>(null)

  return (
    <div className="space-y-3 max-w-5xl">
      <div className="flex items-end gap-3">
        <div className="w-44">
          <Input label="Dia" type="date" value={data} onChange={(e) => setData(e.target.value)} />
        </div>
        {r && <p className="text-xs text-dark-500 pb-2">Revisão da semana referente à sexta {r.sexta.split('-').reverse().join('/')}</p>}
      </div>
      <div className="overflow-x-auto bg-dark-800 border border-dark-600 rounded-2xl">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-dark-400 border-b border-dark-700">
              <th className="p-3">Pessoa</th>
              <th className="p-3 text-center">Abertas</th>
              <th className="p-3 text-center">Atrasadas</th>
              <th className="p-3 text-center">Crítica/Alta</th>
              <th className="p-3 text-center">Esperando alguém</th>
              <th className="p-3 text-center">Rotinas do dia</th>
              <th className="p-3 text-center">Fechou o dia</th>
              <th className="p-3 text-center">Revisão da semana</th>
            </tr>
          </thead>
          <tbody>
            {(r?.pessoas ?? []).length === 0 && (
              <tr>
                <td colSpan={8} className="p-3 text-xs text-dark-500">
                  Ninguém com cartão aberto nos quadros desta empresa.
                </td>
              </tr>
            )}
            {(r?.pessoas ?? []).map((p) => (
              <Fragment key={p.id}>
                <tr className="border-b border-dark-700/60 cursor-pointer hover:bg-dark-700/30" onClick={() => setAberto(aberto === p.id ? null : p.id)}>
                  <td className="p-3 text-dark-100">{p.nome}</td>
                  <td className="p-3 text-center text-dark-200">{p.abertas}</td>
                  <td className={`p-3 text-center ${p.atrasadas ? 'text-red-400 font-semibold' : 'text-dark-500'}`}>{p.atrasadas}</td>
                  <td className={`p-3 text-center ${p.urgentes ? 'text-orange-300' : 'text-dark-500'}`}>{p.urgentes}</td>
                  <td className={`p-3 text-center ${p.esperando ? 'text-amber-300' : 'text-dark-500'}`}>{p.esperando}</td>
                  <td className="p-3 text-center">
                    {p.rotinasDia === 0 ? (
                      <span className="text-dark-500">—</span>
                    ) : (
                      <span className={p.rotinasFeitas === p.rotinasDia ? 'text-green-400' : 'text-amber-300'}>
                        {p.rotinasFeitas}/{p.rotinasDia} feitas
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-center">{p.fechamentoDia ? '✅' : <span className="text-dark-500">—</span>}</td>
                  <td className="p-3 text-center">{p.fechamentoSemana ? '✅' : <span className="text-dark-500">—</span>}</td>
                </tr>
                {aberto === p.id && (
                  <tr key={`${p.id}-det`} className="border-b border-dark-700/60 bg-dark-900/40">
                    <td colSpan={8} className="p-3">
                      <p className="text-xs font-semibold text-gold-400 mb-1">Cartões abertos</p>
                      <div className="mb-3">
                        <CartoesDaPessoa userId={p.id} onAbrir={onAbrir} />
                      </div>
                      {!p.fechamentoDia && !p.fechamentoSemana && <p className="text-xs text-dark-500">Não fechou o dia nem fez a revisão da semana.</p>}
                      {[p.fechamentoDia && ['Fechamento do dia', p.fechamentoDia], p.fechamentoSemana && ['Revisão da semana', p.fechamentoSemana]]
                        .filter(Boolean)
                        .map((x) => {
                          const [titulo, f] = x as [string, NonNullable<typeof p.fechamentoDia>]
                          return (
                            <div key={titulo} className="mb-3 last:mb-0">
                              <p className="text-xs font-semibold text-gold-400 mb-1">{titulo}</p>
                              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                                {(
                                  [
                                    ['Concluído', f.concluidas],
                                    ['Pendente', f.pendentes],
                                    ['Repassar', f.repassar],
                                    ['Pode dar problema', f.riscos],
                                  ] as const
                                ).map(([l, v]) => (
                                  <div key={l}>
                                    <p className="text-dark-400">{l}</p>
                                    <p className={`whitespace-pre-wrap ${l === 'Pode dar problema' && v ? 'text-red-300' : 'text-dark-200'}`}>{v || '—'}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )
                        })}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-dark-500">Clique na pessoa para ver os cartões abertos dela e o que ela escreveu no fechamento. Só o líder vê esta aba — no quadro, cada pessoa vê só os próprios cartões.</p>
    </div>
  )
}
