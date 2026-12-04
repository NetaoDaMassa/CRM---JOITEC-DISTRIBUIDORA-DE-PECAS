import { useLocation, useNavigate } from 'react-router-dom'
import { UserRoundPlus, CheckCircle2, Clock, AlertTriangle } from 'lucide-react'
import { trpc } from '../../lib/trpc'

// Odin Compressores (João, 2026-12-03/04): no Fechado, o cadastro do cliente
// é completado na tela Cadastro de clientes (SAP) — a mesma das outras
// empresas, cópia do Portal One — já preenchida com a proposta, e vai pro SAP
// inativo → aprovação da Isa. Antes havia um formulário menor aqui dentro;
// saiu pra ter um lugar só de cadastro ("estávamos fazendo cadastro em muitos
// lugares diferentes"). O código L00001 é o pré-cadastro do CNPJ.

export function SeloPreCadastro({ codigoL, codigoSap, status }: { codigoL: string | null; codigoSap?: string | null; status?: string | null }) {
  if (!codigoL && !codigoSap) return null
  const cor = status === 'aprovado' ? 'text-green-300 bg-green-900/25 border-green-700/50' : status === 'aguardando' ? 'text-amber-300 bg-amber-900/25 border-amber-700/50' : status === 'devolvido' ? 'text-red-300 bg-red-900/25 border-red-700/50' : 'text-sky-300 bg-sky-900/25 border-sky-700/50'
  const txt = status === 'aprovado' ? 'cadastro aprovado' : status === 'aguardando' ? 'esperando a Isa' : status === 'devolvido' ? 'devolvido — corrigir' : null
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${cor}`} title="Pré-cadastro do CNPJ (Odin Compressores)">
      {codigoL ?? ''}
      {codigoSap ? ` · ${codigoSap}` : ''}
      {txt ? ` · ${txt}` : ''}
    </span>
  )
}

export default function CompletarCadastroOdin({ propostaId, stage, podeAgir }: { propostaId: number; stage: string; podeAgir: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { data, isLoading } = trpc.preCadastroOdin.doProposta.useQuery({ propostaId }, { retry: false })
  if (isLoading || !data) return null
  const cad = data.cadastro
  const fechado = stage === 'fechado' || stage === 'convertido'
  const podeAbrir = podeAgir && fechado && (!cad || cad.status === 'rascunho' || cad.status === 'devolvido') && !(data.codigoSap && !cad)
  const base = location.pathname.startsWith('/admin') ? '/admin' : '/vendedor'
  const abrir = () => navigate(cad ? `${base}/cadastro-clientes?abrirCadastro=${cad.id}` : `${base}/cadastro-clientes?proposta=${propostaId}`)

  return (
    <div className="px-6 mt-4">
      <div className="rounded-xl border border-dark-600 bg-dark-900/60 p-3 flex flex-wrap items-center gap-3">
        <div className="text-xs text-dark-300 flex-1 min-w-[200px]">
          <div className="flex items-center gap-2">
            <span className="text-dark-400">Pré-cadastro:</span>
            <SeloPreCadastro codigoL={data.codigoL} codigoSap={data.codigoSap} status={cad?.status} />
            {!data.codigoL && !data.codigoSap && <span className="text-dark-500">sem CNPJ na proposta</span>}
          </div>
          {cad?.status === 'rascunho' && <p className="mt-1 text-sky-300">Cadastro começado (rascunho) — falta enviar para a Isa.</p>}
          {cad?.status === 'aguardando' && <p className="mt-1 flex items-center gap-1 text-amber-300"><Clock size={12} /> Enviado ao SAP ({cad.cardCode}) — esperando a aprovação da Isa.</p>}
          {cad?.status === 'aprovado' && <p className="mt-1 flex items-center gap-1 text-green-300"><CheckCircle2 size={12} /> Cadastro aprovado ({cad.cardCode}).</p>}
          {cad?.status === 'devolvido' && <p className="mt-1 flex items-center gap-1 text-red-300"><AlertTriangle size={12} /> A Isa devolveu: {cad.motivoDevolucao}</p>}
          {data.codigoSap && !cad && <p className="mt-1 text-green-300">Cliente já tem cadastro no SAP — não precisa completar.</p>}
          {!fechado && !cad && !data.codigoSap && <p className="mt-1 text-dark-500">Quando a proposta for para Fechado, aparece o botão para completar o cadastro.</p>}
        </div>
        {podeAbrir && (
          <button type="button" onClick={abrir} className="rounded-xl bg-gold-500 hover:bg-gold-400 text-dark-900 font-bold px-4 py-3 text-sm flex items-center gap-2 shadow-lg">
            <UserRoundPlus size={18} />{' '}
            {cad?.status === 'devolvido' ? 'Corrigir cadastro → reenviar para a Isa' : cad?.status === 'rascunho' ? 'Continuar cadastro → enviar para a Isa' : 'Completar cadastro → enviar para aprovação (Isa)'}
          </button>
        )}
      </div>
    </div>
  )
}
