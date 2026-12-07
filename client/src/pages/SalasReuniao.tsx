import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import Button from '../components/ui/Button'
import { Input } from '../components/ui/Input'

function chave(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function hora(dataHora: string, somarMin = 0) {
  const d = new Date(dataHora.replace(' ', 'T') + 'Z')
  d.setMinutes(d.getMinutes() + somarMin)
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}
function diaLocal(dataHora: string) {
  return chave(new Date(dataHora.replace(' ', 'T') + 'Z'))
}

// Ocupação das salas na semana + cadastro (só admin cadastra). A reserva
// em si é feita pela agenda (campo "Sala de reunião" no compromisso).
export default function SalasReuniao() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const utils = trpc.useUtils()
  const [ref, setRef] = useState(() => new Date())
  const inicio = new Date(ref)
  inicio.setDate(inicio.getDate() - ((inicio.getDay() + 6) % 7)) // segunda
  const dias = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(inicio)
    d.setDate(d.getDate() + i)
    return d
  })

  const { data: salas } = trpc.compromissos.salas.listar.useQuery({ incluirInativas: isAdmin })
  // busca 1 dia antes/depois por causa do fuso (UTC × horário de Brasília)
  const iniBusca = new Date(dias[0]); iniBusca.setDate(iniBusca.getDate() - 1)
  const fimBusca = new Date(dias[5]); fimBusca.setDate(fimBusca.getDate() + 1)
  const { data: ocupacao } = trpc.compromissos.salas.ocupacao.useQuery({ dataInicio: chave(iniBusca), dataFim: chave(fimBusca) })

  const porSalaDia = useMemo(() => {
    const m = new Map<string, NonNullable<typeof ocupacao>>()
    for (const o of ocupacao ?? []) {
      const k = `${o.salaId}|${diaLocal(o.dataHora)}`
      m.set(k, [...(m.get(k) ?? []), o])
    }
    return m
  }, [ocupacao])

  const [nova, setNova] = useState({ nome: '', local: '', capacidade: '' })
  const salvarMut = trpc.compromissos.salas.salvar.useMutation({
    onSuccess: () => {
      toast.success('Sala salva')
      setNova({ nome: '', local: '', capacidade: '' })
      utils.compromissos.salas.listar.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })

  const ativas = (salas ?? []).filter((s) => s.ativo)
  const hoje = chave(new Date())

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="font-heading text-xl text-dark-50">Salas de reunião</h1>
        <p className="text-xs text-dark-400">Para reservar, marque o compromisso na <b>Minha agenda</b> e escolha a sala. O CRM não deixa reservar a mesma sala duas vezes no mesmo horário.</p>
      </div>

      <div className="flex items-center gap-2">
        <button onClick={() => setRef((r) => new Date(r.getFullYear(), r.getMonth(), r.getDate() - 7))} className="p-1.5 rounded-lg text-dark-400 hover:text-dark-100 hover:bg-dark-800">
          <ChevronLeft size={18} />
        </button>
        <h2 className="text-sm font-semibold text-dark-100 min-w-48 text-center">
          {dias[0].toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} – {dias[5].toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
        </h2>
        <button onClick={() => setRef((r) => new Date(r.getFullYear(), r.getMonth(), r.getDate() + 7))} className="p-1.5 rounded-lg text-dark-400 hover:text-dark-100 hover:bg-dark-800">
          <ChevronRight size={18} />
        </button>
        <button onClick={() => setRef(new Date())} className="text-xs text-dark-400 hover:text-gold-400 ml-1">Esta semana</button>
      </div>

      {ativas.length === 0 ? (
        <p className="text-sm text-dark-500">Nenhuma sala cadastrada ainda.{isAdmin ? ' Cadastre abaixo.' : ' Peça ao administrador para cadastrar.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-separate border-spacing-1">
            <thead>
              <tr>
                <th className="text-left text-xs text-dark-400 font-medium w-40">Sala</th>
                {dias.map((d) => (
                  <th key={chave(d)} className={`text-xs font-medium ${chave(d) === hoje ? 'text-gold-400' : 'text-dark-400'}`}>
                    {d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ativas.map((s) => (
                <tr key={s.id}>
                  <td className="align-top text-dark-100 font-medium">
                    🚪 {s.nome}
                    {s.local && <p className="text-[11px] text-dark-500">{s.local}</p>}
                  </td>
                  {dias.map((d) => {
                    const itens = (porSalaDia.get(`${s.id}|${chave(d)}`) ?? []).slice().sort((a, b) => a.dataHora.localeCompare(b.dataHora))
                    return (
                      <td key={chave(d)} className="align-top rounded-lg border border-dark-700 p-1.5 min-w-32">
                        {itens.length === 0 ? (
                          <span className="text-[11px] text-green-500/70">Livre</span>
                        ) : (
                          itens.map((o) => (
                            <div key={o.id} className="mb-1 rounded bg-amber-600/20 px-1.5 py-1 text-[11px] text-amber-100">
                              <b>{hora(o.dataHora)}–{hora(o.dataHora, o.duracaoMin)}</b> {o.titulo}
                              <p className="text-amber-300/70">{o.dono}</p>
                            </div>
                          ))
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 space-y-3 max-w-2xl">
          <h3 className="text-sm font-semibold text-dark-100">Cadastrar sala</h3>
          <div className="grid grid-cols-1 sm:grid-cols-[2fr_2fr_1fr_auto] gap-2 items-end">
            <Input label="Nome" value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} placeholder="Sala de reunião" />
            <Input label="Onde fica (opcional)" value={nova.local} onChange={(e) => setNova({ ...nova, local: e.target.value })} placeholder="Joitec, 1º andar" />
            <Input label="Lugares" type="number" value={nova.capacidade} onChange={(e) => setNova({ ...nova, capacidade: e.target.value })} />
            <Button
              onClick={() => {
                if (!nova.nome.trim()) return toast.error('Dê um nome para a sala.')
                salvarMut.mutate({ nome: nova.nome.trim(), local: nova.local || undefined, capacidade: nova.capacidade ? Number(nova.capacidade) : undefined })
              }}
              loading={salvarMut.isPending}
            >
              Adicionar
            </Button>
          </div>
          {!!salas?.length && (
            <ul className="divide-y divide-dark-700 text-sm">
              {salas.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-1.5">
                  <span className={s.ativo ? 'text-dark-100' : 'text-dark-500 line-through'}>
                    {s.nome} {s.local && <span className="text-xs text-dark-500">· {s.local}</span>} {s.capacidade ? <span className="text-xs text-dark-500">· {s.capacidade} lugares</span> : null}
                  </span>
                  <button
                    onClick={() => salvarMut.mutate({ id: s.id, nome: s.nome, ativo: !s.ativo })}
                    className="text-xs text-dark-400 hover:text-gold-400"
                  >
                    {s.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
