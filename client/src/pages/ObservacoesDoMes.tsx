import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import Select from '../components/ui/Select'
import { Input } from '../components/ui/Input'

// Observações do mês (João, 2026-12-14): pelo menos 1 observação nova por
// mês de cada cliente da carteira, prospect aberto e lead aberto. Aqui fica
// quem está devendo — o vendedor vê os dele; gestor/admin, todos por vendedor.

const TIPO: Record<string, { rotulo: string; cor: string }> = {
  cliente: { rotulo: 'Cliente', cor: 'text-gold-300 bg-gold-900/20 border-gold-700/40' },
  prospect: { rotulo: 'Prospect', cor: 'text-sky-300 bg-sky-900/20 border-sky-700/40' },
  lead: { rotulo: 'Lead', cor: 'text-purple-300 bg-purple-900/20 border-purple-700/40' },
}

export default function ObservacoesDoMes() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const [vendedorId, setVendedorId] = useState<number | null>(null)
  const [tipo, setTipo] = useState<'todos' | 'cliente' | 'prospect' | 'lead'>('todos')
  const [busca, setBusca] = useState('')
  const { data, isLoading } = trpc.observacoes.relatorio.useQuery({ vendedorId })

  const base = admin ? '/admin' : '/vendedor'
  const link = (i: { tipo: string; id: number }) =>
    i.tipo === 'lead' ? `${base}/leads/${i.id}` : i.tipo === 'prospect' ? `${base}/prospeccao` : `${base}/clientes/${i.id}`

  const itens = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return (data?.itens ?? []).filter((i) => (tipo === 'todos' || i.tipo === tipo) && (!t || i.nome.toLowerCase().includes(t)))
  }, [data, tipo, busca])

  const total = data ? data.total.cliente + data.total.prospect + data.total.lead : 0
  const feitos = total - (data?.faltam ?? 0)
  const pct = total ? Math.round((feitos / total) * 100) : 100

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-dark-50">📝 Observações do mês</h1>
        <p className="text-sm text-dark-400 mt-1">
          Os contatos agora entram sozinhos (WhatsApp e central telefônica). A observação é onde o vendedor conta <b>como está a tratativa</b> com cada cliente. Cada
          cliente da carteira, prospect aberto e lead aberto precisa de <b>pelo menos 1 observação nova por mês</b>.
        </p>
      </div>

      {isLoading && <div className="h-32 rounded-2xl bg-dark-800 border border-dark-600 animate-pulse" />}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-dark-800 border border-dark-600 p-4">
              <p className="text-[11px] uppercase tracking-wide text-dark-400">Em dia</p>
              <p className={`text-3xl font-bold ${pct >= 80 ? 'text-green-400' : pct >= 50 ? 'text-amber-300' : 'text-red-400'}`}>{pct}%</p>
              <p className="text-xs text-dark-400">
                {feitos.toLocaleString('pt-BR')} de {total.toLocaleString('pt-BR')}
              </p>
            </div>
            {(['cliente', 'prospect', 'lead'] as const).map((k) => {
              const falta = data.itens.filter((i) => i.tipo === k).length
              return (
                <button key={k} type="button" onClick={() => setTipo(tipo === k ? 'todos' : k)} className={`text-left rounded-2xl bg-dark-800 border p-4 ${tipo === k ? 'border-gold-500' : 'border-dark-600 hover:border-dark-500'}`}>
                  <p className="text-[11px] uppercase tracking-wide text-dark-400">{TIPO[k].rotulo}s sem observação</p>
                  <p className={`text-3xl font-bold ${falta ? 'text-red-400' : 'text-green-400'}`}>{falta.toLocaleString('pt-BR')}</p>
                  <p className="text-xs text-dark-400">de {data.total[k].toLocaleString('pt-BR')}</p>
                </button>
              )
            })}
          </div>

          {data.gestor && data.porVendedor.length > 0 && !vendedorId && (
            <div className="rounded-2xl bg-dark-800 border border-dark-600 p-4">
              <p className="text-sm font-semibold text-dark-100 mb-2">Quem está devendo (clique para ver a lista)</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[11px] uppercase text-dark-400 text-left">
                      <th className="py-1 pr-3">Vendedor</th>
                      <th className="py-1 px-2 text-right">Clientes</th>
                      <th className="py-1 px-2 text-right">Prospects</th>
                      <th className="py-1 px-2 text-right">Leads</th>
                      <th className="py-1 pl-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.porVendedor.map((v) => (
                      <tr key={v.vendedorId} onClick={() => setVendedorId(v.vendedorId)} className="border-t border-dark-700 cursor-pointer hover:bg-dark-700/40">
                        <td className="py-1.5 pr-3 text-dark-100">{v.nome}</td>
                        <td className="py-1.5 px-2 text-right">{v.cliente}</td>
                        <td className="py-1.5 px-2 text-right">{v.prospect}</td>
                        <td className="py-1.5 px-2 text-right">{v.lead}</td>
                        <td className="py-1.5 pl-2 text-right font-semibold text-red-300">{v.cliente + v.prospect + v.lead}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 items-end">
            {data.gestor && (
              <div className="w-60">
                <Select
                  label="Vendedor"
                  value={vendedorId ? String(vendedorId) : ''}
                  onChange={(e) => setVendedorId(e.target.value ? Number(e.target.value) : null)}
                  options={[{ value: '', label: 'Todos' }, ...data.porVendedor.map((v) => ({ value: String(v.vendedorId), label: v.nome }))]}
                />
              </div>
            )}
            <div className="w-48">
              <Select
                label="Tipo"
                value={tipo}
                onChange={(e) => setTipo(e.target.value as typeof tipo)}
                options={[
                  { value: 'todos', label: 'Todos' },
                  { value: 'cliente', label: 'Clientes' },
                  { value: 'prospect', label: 'Prospects' },
                  { value: 'lead', label: 'Leads' },
                ]}
              />
            </div>
            <div className="w-64">
              <Input label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome do cliente…" />
            </div>
          </div>

          <div className="rounded-2xl bg-dark-800 border border-dark-600 divide-y divide-dark-700">
            {itens.length === 0 && <p className="p-4 text-sm text-green-300">✓ Ninguém devendo observação aqui este mês.</p>}
            {itens.slice(0, 500).map((i) => (
              <Link key={`${i.tipo}-${i.id}`} to={link(i)} className="flex items-center gap-3 px-4 py-2 hover:bg-dark-700/40">
                <span className={`text-[11px] border rounded-full px-2 py-0.5 ${TIPO[i.tipo].cor}`}>{TIPO[i.tipo].rotulo}</span>
                <span className="text-sm text-dark-100 flex-1 min-w-0 truncate">{i.nome}</span>
                {data.gestor && <span className="text-xs text-dark-400">{i.vendedor}</span>}
                <span className="text-xs text-gold-400">escrever →</span>
              </Link>
            ))}
            {itens.length > 500 && <p className="p-3 text-xs text-dark-400">Mostrando 500 de {itens.length}. Use os filtros.</p>}
          </div>
        </>
      )}
    </div>
  )
}
