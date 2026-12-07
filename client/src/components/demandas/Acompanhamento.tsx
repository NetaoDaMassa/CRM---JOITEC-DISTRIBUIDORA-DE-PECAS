import { Fragment, useState } from 'react'
import { trpc } from '../../lib/trpc'
import { Input } from '../ui/Input'
import { hojeIso } from './prioridade'

// Visão do gestor: quem fechou o dia, quem fez a revisão de sexta, quantas
// abertas/atrasadas/urgentes cada um tem (quadros da empresa ativa).
export default function Acompanhamento() {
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
              <th className="p-3 text-center">Fechou o dia</th>
              <th className="p-3 text-center">Revisão da semana</th>
            </tr>
          </thead>
          <tbody>
            {(r?.pessoas ?? []).length === 0 && (
              <tr>
                <td colSpan={7} className="p-3 text-xs text-dark-500">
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
                  <td className="p-3 text-center">{p.fechamentoDia ? '✅' : <span className="text-dark-500">—</span>}</td>
                  <td className="p-3 text-center">{p.fechamentoSemana ? '✅' : <span className="text-dark-500">—</span>}</td>
                </tr>
                {aberto === p.id && (p.fechamentoDia || p.fechamentoSemana) && (
                  <tr key={`${p.id}-det`} className="border-b border-dark-700/60 bg-dark-900/40">
                    <td colSpan={7} className="p-3">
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
      <p className="text-[11px] text-dark-500">Clique na pessoa para ver o que ela escreveu no fechamento.</p>
    </div>
  )
}
