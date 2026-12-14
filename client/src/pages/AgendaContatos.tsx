import { useState } from 'react'
import toast from 'react-hot-toast'
import { BookUser, MessageCircle, Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { Input } from '../components/ui/Input'
import Select from '../components/ui/Select'
import Button from '../components/ui/Button'
import { TIPO_AGENDA } from './admin/Beemotik'

// Agenda de contatos que não são clientes (João, 2026-12-14): fornecedores,
// transportadoras e contatos internos do Grupo Odin. Nasce das conversas da
// Beemotik ("Não é cliente") ou cadastrada aqui. Servidor: router/agendaContatos.ts.

type Tipo = 'fornecedor' | 'transportadora' | 'interno'
type Form = { id?: number; tipo: Tipo; nome: string; empresa: string; telefone: string; observacao: string }
const VAZIO: Form = { tipo: 'transportadora', nome: '', empresa: '', telefone: '', observacao: '' }

function telefoneBr(n: string) {
  const d = n.replace(/\D/g, '')
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/)
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n
}

export default function AgendaContatos() {
  const utils = trpc.useUtils()
  const [tipo, setTipo] = useState<Tipo | ''>('')
  const [busca, setBusca] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [excluindo, setExcluindo] = useState<number | null>(null)
  const { data, isLoading } = trpc.agendaContatos.listar.useQuery({ tipo: tipo || null, busca: busca || undefined }, { placeholderData: (a) => a })
  const salvar = trpc.agendaContatos.salvar.useMutation({
    onSuccess: () => {
      toast.success('Contato salvo')
      setForm(null)
      utils.agendaContatos.listar.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const excluir = trpc.agendaContatos.excluir.useMutation({
    onSuccess: () => {
      toast.success('Contato excluído')
      setExcluindo(null)
      utils.agendaContatos.listar.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const total = data ? data.contagem.fornecedor + data.contagem.transportadora + data.contagem.interno : 0

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-dark-50 flex items-center gap-2">
            <BookUser size={20} /> Agenda de contatos
          </h1>
          <p className="text-sm text-dark-400">
            Fornecedores, transportadoras e contatos internos do Grupo Odin. Os que aparecem nas conversas de WhatsApp (Beemotik) entram aqui quando alguém marca "Não é cliente".
          </p>
        </div>
        <Button size="sm" onClick={() => setForm({ ...VAZIO })}>
          <Plus size={14} className="mr-1" /> Novo contato
        </Button>
      </div>

      {form && (
        <form
          className="bg-dark-800 border border-dark-600 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault()
            salvar.mutate({ id: form.id, tipo: form.tipo, nome: form.nome, empresa: form.empresa || undefined, telefone: form.telefone, observacao: form.observacao || undefined })
          }}
        >
          <Select
            label="Tipo"
            options={(['transportadora', 'fornecedor', 'interno'] as const).map((t) => ({ value: t, label: TIPO_AGENDA[t].label }))}
            value={form.tipo}
            onChange={(e) => setForm({ ...form, tipo: e.target.value as Tipo })}
          />
          <Input label="Nome da pessoa" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          <Input
            label={form.tipo === 'interno' ? 'Empresa / setor' : form.tipo === 'transportadora' ? 'Transportadora' : 'Fornecedor'}
            value={form.empresa}
            onChange={(e) => setForm({ ...form, empresa: e.target.value })}
          />
          <Input label="Telefone / WhatsApp" placeholder="(47) 99999-8888" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} />
          <div className="md:col-span-2">
            <Input label="Observação" placeholder="ex.: coleta em SC, falar com ela sobre frete fracionado" value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
          </div>
          <div className="md:col-span-3 flex gap-2">
            <Button size="sm" type="submit" loading={salvar.isPending}>
              Salvar
            </Button>
            <Button size="sm" type="button" variant="secondary" onClick={() => setForm(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setTipo('')}
            className={`text-xs px-3 py-1 rounded-full border ${!tipo ? 'border-gold-500 text-gold-300' : 'border-dark-600 text-dark-400'}`}
          >
            Todos <span className="font-semibold">{total}</span>
          </button>
          {(['transportadora', 'fornecedor', 'interno'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTipo(t)}
              className={`text-xs px-3 py-1 rounded-full border ${tipo === t ? 'border-gold-500 text-gold-300' : 'border-dark-600 text-dark-400'}`}
            >
              {TIPO_AGENDA[t].label} <span className="font-semibold">{data?.contagem[t] ?? 0}</span>
            </button>
          ))}
          <div className="w-72 ml-auto">
            <Input placeholder="Buscar nome, empresa ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
        </div>

        {isLoading && <div className="h-24 rounded-xl bg-dark-900 animate-pulse" />}
        {data && !data.contatos.length && <p className="text-sm text-dark-400">Nenhum contato{busca || tipo ? ' com esse filtro' : ' ainda'}.</p>}
        {data && data.contatos.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-dark-400 text-left">
                  <th className="py-1.5 pr-3 font-medium">Nome</th>
                  <th className="py-1.5 pr-3 font-medium">Empresa</th>
                  <th className="py-1.5 pr-3 font-medium">Tipo</th>
                  <th className="py-1.5 pr-3 font-medium">Telefone</th>
                  <th className="py-1.5 font-medium" />
                </tr>
              </thead>
              <tbody>
                {data.contatos.map((c) => (
                  <tr key={c.id} className="border-t border-dark-700/70 align-top">
                    <td className="py-2 pr-3">
                      <span className="text-dark-100">{c.nome}</span>
                      {c.observacao && <span className="block text-xs text-dark-400">{c.observacao}</span>}
                      {c.criadoPor && <span className="block text-[11px] text-dark-500">cadastrado por {c.criadoPor}</span>}
                    </td>
                    <td className="py-2 pr-3 text-dark-200">{c.empresa || '—'}</td>
                    <td className={`py-2 pr-3 text-xs ${TIPO_AGENDA[c.tipo].classe}`}>{TIPO_AGENDA[c.tipo].label}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <span className="font-mono">{telefoneBr(c.telefone)}</span>
                      <span className="flex gap-3 mt-1 text-xs">
                        <a className="text-green-400 hover:underline flex items-center gap-1" href={`https://wa.me/${c.telefone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">
                          <MessageCircle size={12} /> WhatsApp
                        </a>
                        <a className="text-dark-300 hover:underline flex items-center gap-1" href={`tel:${c.telefone}`}>
                          <Phone size={12} /> Ligar
                        </a>
                      </span>
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {c.podeEditar && (
                        <span className="inline-flex items-center gap-3">
                          <button
                            title="Editar"
                            className="text-dark-400 hover:text-gold-300"
                            onClick={() => setForm({ id: c.id, tipo: c.tipo, nome: c.nome, empresa: c.empresa ?? '', telefone: telefoneBr(c.telefone), observacao: c.observacao ?? '' })}
                          >
                            <Pencil size={14} />
                          </button>
                          {excluindo === c.id ? (
                            <span className="text-xs">
                              Excluir?{' '}
                              <button className="text-red-300 underline" onClick={() => excluir.mutate({ id: c.id })}>
                                sim
                              </button>{' '}
                              <button className="text-dark-400 underline" onClick={() => setExcluindo(null)}>
                                não
                              </button>
                            </span>
                          ) : (
                            <button title="Excluir" className="text-dark-400 hover:text-red-300" onClick={() => setExcluindo(c.id)}>
                              <Trash2 size={14} />
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
