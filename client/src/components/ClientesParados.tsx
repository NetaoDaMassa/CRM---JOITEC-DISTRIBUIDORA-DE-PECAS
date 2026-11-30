import { useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import Modal from './ui/Modal'
import Button from './ui/Button'

// Cliente cujo último card ficou em "Consumidor Final / Repassado" não ganha
// card no mês seguinte e some do Kanban (lib/clientesParados.ts no servidor).
// Aqui a vendedora vê esses clientes e traz de volta pra carteira com 1 clique.

const REPASSE_LABEL: Record<string, string> = {
  tubos_conexoes: 'Odin Tubos e Conexões',
  compressores: 'Odin Compressores',
  outra: 'outra empresa',
}

function mesBr(mes: string): string {
  const [a, m] = mes.split('-')
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  return `${nomes[Number(m) - 1] ?? m}/${a?.slice(2)}`
}

function useVoltar(onOk?: () => void) {
  const utils = trpc.useUtils()
  return trpc.funil.voltarParaCarteira.useMutation({
    onSuccess() {
      toast.success('Cliente de volta no Kanban, em "Novo"')
      utils.funil.invalidate()
      onOk?.()
    },
    onError(err) {
      toast.error(err.message)
    },
  })
}

// Botão no topo do Kanban: "Parados em Consumidor Final (N)" → lista com
// "Voltar pra carteira" em cada um. Só aparece se tiver algum.
export function BotaoClientesParados({ vendedorId, todos }: { vendedorId?: number; todos?: boolean }) {
  const { user } = useAuth()
  const ehAdmin = user?.role === 'admin'
  const [aberto, setAberto] = useState(false)
  // Admin sem vendedor escolhido e sem "todos" = ainda carregando a visão; não busca.
  const habilitado = !ehAdmin || !!vendedorId || !!todos
  const { data: parados } = trpc.funil.clientesParados.useQuery({ vendedorId: ehAdmin ? vendedorId : undefined }, { enabled: habilitado })
  const voltar = useVoltar()
  const basePath = ehAdmin ? '/admin' : '/vendedor'

  if (!parados?.length) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        title="Clientes repassados (Consumidor Final) que não aparecem mais no Kanban"
        className="mb-1 rounded-lg border border-cyan-500/60 bg-cyan-900/25 px-3 py-2 text-xs font-bold text-cyan-200 transition-colors hover:bg-cyan-900/40"
      >
        ⏸ Parados em Consumidor Final ({parados.length})
      </button>
      <Modal open={aberto} onClose={() => setAberto(false)} title="Clientes parados em Consumidor Final" size="lg">
        <p className="mb-3 text-sm text-dark-300">
          Estes clientes foram para <b>Consumidor Final / Repassado</b> e por isso não ganharam card nos meses seguintes. Continuam na carteira, mas
          não aparecem no Kanban. Se ele voltou a comprar, clique em <b>Voltar pra carteira</b>: ele entra em <b>Novo</b> neste mês.
        </p>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto">
          {parados.map((p) => (
            <div key={p.clienteId} className="flex flex-wrap items-center gap-3 rounded-xl border border-dark-600 bg-dark-900/40 p-3">
              <div className="min-w-0 flex-1">
                <Link to={`${basePath}/clientes/${p.clienteId}`} className="block truncate font-semibold text-dark-50 hover:text-gold-400">
                  {p.razaoSocial}
                </Link>
                <p className="text-xs text-dark-400">
                  {p.codigo ? `${p.codigo} · ` : ''}parado desde {mesBr(p.mesParado)}
                  {p.empresaRepasse ? ` · repassado p/ ${REPASSE_LABEL[p.empresaRepasse] ?? p.empresaRepasse}` : ''}
                  {ehAdmin && !vendedorId && p.vendedorNome ? ` · ${p.vendedorNome}` : ''}
                </p>
              </div>
              <Button size="sm" variant="outline" loading={voltar.isPending && voltar.variables?.clienteId === p.clienteId} onClick={() => voltar.mutate({ clienteId: p.clienteId })}>
                Voltar pra carteira
              </Button>
            </div>
          ))}
        </div>
      </Modal>
    </>
  )
}

// Aviso na ficha do cliente quando ele está parado.
export function AvisoClienteParado({ clienteId }: { clienteId: number }) {
  const { user } = useAuth()
  const { data } = trpc.funil.clientesParados.useQuery({ clienteId })
  const voltar = useVoltar()
  const parado = data?.[0]
  if (!parado) return null
  const podeVoltar = user?.role === 'admin' || user?.id === parado.vendedorId
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-cyan-600/50 bg-cyan-900/20 p-4">
      <div className="min-w-0 flex-1 text-sm text-cyan-100">
        <b>⏸ Parado em Consumidor Final desde {mesBr(parado.mesParado)}</b>
        {parado.empresaRepasse ? ` (repassado p/ ${REPASSE_LABEL[parado.empresaRepasse] ?? parado.empresaRepasse})` : ''}. Ele continua na carteira
        {parado.vendedorNome ? ` de ${parado.vendedorNome}` : ''}, mas não aparece no Kanban.
      </div>
      {podeVoltar && (
        <Button size="sm" loading={voltar.isPending} onClick={() => voltar.mutate({ clienteId })}>
          Voltar pra carteira
        </Button>
      )}
    </div>
  )
}
