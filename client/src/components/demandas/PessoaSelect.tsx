import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { trpc } from '../../lib/trpc'

// Escolher uma pessoa do grupo todo digitando o nome.
export default function PessoaSelect({
  label,
  value,
  onChange,
  placeholder = 'Digite o nome...',
  vazio = 'Ninguém',
}: {
  label?: string
  value: number | null
  onChange: (id: number | null) => void
  placeholder?: string
  vazio?: string
}) {
  const { data: pessoas } = trpc.demandas.pessoas.useQuery()
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState(false)
  const atual = pessoas?.find((p) => p.id === value)
  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return (pessoas ?? []).filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 8)
  }, [busca, pessoas])

  return (
    <div className="flex flex-col gap-1 relative">
      {label && <label className="text-sm text-dark-200 font-medium">{label}</label>}
      {value && !aberto ? (
        <div className="flex items-center justify-between bg-dark-800 border border-dark-600 rounded-lg px-3 py-2 text-sm text-dark-100">
          <span>
            {atual?.name ?? `#${value}`} {atual && <span className="text-xs text-dark-500">· {atual.empresaNome}</span>}
          </span>
          <button type="button" onClick={() => onChange(null)} className="text-dark-500 hover:text-red-400">
            <X size={14} />
          </button>
        </div>
      ) : (
        <input
          value={busca}
          onFocus={() => setAberto(true)}
          onBlur={() => setTimeout(() => setAberto(false), 150)}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={value ? atual?.name : placeholder}
          className="bg-dark-800 border border-dark-600 rounded-lg px-3 py-2 text-sm text-dark-100 placeholder-dark-500 focus:outline-none focus:border-gold-600"
        />
      )}
      {aberto && (
        <div className="absolute top-full mt-1 left-0 right-0 z-20 max-h-52 overflow-y-auto bg-dark-800 border border-dark-600 rounded-lg shadow-xl">
          <button
            type="button"
            onMouseDown={() => {
              onChange(null)
              setBusca('')
            }}
            className="w-full text-left px-3 py-1.5 text-sm text-dark-400 hover:bg-dark-700"
          >
            {vazio}
          </button>
          {filtradas.map((p) => (
            <button
              type="button"
              key={p.id}
              onMouseDown={() => {
                onChange(p.id)
                setBusca('')
              }}
              className="w-full text-left px-3 py-1.5 text-sm text-dark-200 hover:bg-dark-700"
            >
              {p.name} <span className="text-xs text-dark-500">· {p.empresaNome}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
