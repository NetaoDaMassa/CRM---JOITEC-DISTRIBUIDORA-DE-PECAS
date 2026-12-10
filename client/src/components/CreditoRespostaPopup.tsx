import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { BadgeDollarSign, ReceiptText } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'

// Resposta do Financeiro numa consulta/limite de crédito (João, 2026-11-27):
// além do sininho, aparece este aviso grande e animado na tela do vendedor,
// uma vez por resposta, pra ele "ficar esperto". Lembra quais já mostrou
// (por navegador); se o navegador não guardar, lembra só nesta aba.
// Comprovante do PIX (João, 2026-12-01): mesmo aviso grande, em amarelo —
// "a notificação para anexar o comprovante precisa ser clara igual ao de consulta".
type Aviso = { id: number; type: string; title: string; message: string; read: boolean; clienteId?: number | null }
const CHAVE = 'credito_popup_vistos'

function lerVistos(): Set<number> {
  try {
    return new Set(JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as number[])
  } catch {
    return new Set()
  }
}
function gravarVistos(v: Set<number>) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify([...v].slice(-200)))
  } catch {
    // sem storage: lembra só na memória
  }
}

export default function CreditoRespostaPopup({ items }: { items: Aviso[] | undefined }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const vistos = useRef<Set<number>>(lerVistos())
  const [atual, setAtual] = useState<Aviso | null>(null)
  const markReadMut = trpc.notifications.markRead.useMutation({ onSuccess: () => utils.notifications.list.invalidate() })

  useEffect(() => {
    if (atual || !items) return
    const proximo = items.find((n) => !n.read && (n.type.startsWith('credito_resposta_') || n.type === 'pix_comprovante') && !vistos.current.has(n.id))
    if (proximo) setAtual(proximo)
  }, [items, atual])

  if (!atual) return null
  const pix = atual.type === 'pix_comprovante'
  const pagamento = atual.type.startsWith('credito_resposta_pagamento_')
  const liberado = atual.type === 'credito_resposta_liberado' || atual.type === 'credito_resposta_pagamento_ok'
  const cor = pix ? 'amber' : liberado ? 'green' : 'red'

  function fechar(abrir: boolean) {
    if (!atual) return
    vistos.current.add(atual.id)
    gravarVistos(vistos.current)
    if (abrir) {
      markReadMut.mutate({ id: atual.id })
      if (pix) navigate(`${user?.role === 'admin' ? '/admin' : '/vendedor'}/kanban${atual.clienteId ? `?abrirCliente=${atual.clienteId}` : ''}`)
      else navigate('/vendedor/solicitacao-credito')
    }
    setAtual(null)
  }

  // Portal no <body>: o sino fica dentro da barra do topo, que tem
  // backdrop-blur — isso prende o `fixed` dentro da barra e o aviso aparecia
  // cortado só na faixa de cima (print da Katiely, 2026-11-30).
  return createPortal(
    // Tela baixa (notebook, zoom): o aviso inteiro cabe — rola se precisar,
    // e fica mais compacto em altura pequena (print da Katiely, 2026-11-27).
    <div className="popup-overlay fixed inset-0 z-[60] overflow-y-auto bg-black/75 backdrop-blur-sm" onClick={() => fechar(false)}>
      <div className="min-h-full flex items-center justify-center p-4">
      <div
        className={`popup-card bg-dark-800 border-4 ${cor === 'amber' ? 'border-amber-400' : cor === 'green' ? 'border-green-500' : 'border-red-500'} rounded-3xl px-6 py-6 md:px-10 [@media(min-height:760px)]:py-10 text-center shadow-2xl w-full max-w-md`}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-dark-400">{pix ? 'Aviso do Financeiro' : 'Resposta do Financeiro'}</p>
        <div
          className={`credito-moeda mx-auto mt-4 w-20 h-20 [@media(min-height:760px)]:w-28 [@media(min-height:760px)]:h-28 rounded-full flex items-center justify-center ${cor === 'amber' ? 'bg-amber-500/15 text-amber-300 ring-4 ring-amber-400/60' : cor === 'green' ? 'bg-green-500/15 text-green-400 ring-4 ring-green-500/60' : 'bg-red-500/15 text-red-400 ring-4 ring-red-500/60'}`}
          style={{ ['--credito-cor' as string]: cor === 'amber' ? 'rgba(245, 158, 11, 0.6)' : liberado ? 'rgba(34, 197, 94, 0.55)' : 'rgba(239, 68, 68, 0.55)' }}
        >
          {pix ? (
            <ReceiptText className="w-12 h-12 [@media(min-height:760px)]:w-16 [@media(min-height:760px)]:h-16" strokeWidth={1.6} />
          ) : (
            <BadgeDollarSign className="w-12 h-12 [@media(min-height:760px)]:w-16 [@media(min-height:760px)]:h-16" strokeWidth={1.6} />
          )}
        </div>
        <p className={`mt-4 [@media(min-height:760px)]:mt-6 text-3xl md:text-4xl font-extrabold ${cor === 'amber' ? 'text-amber-300' : liberado ? 'text-green-400' : 'text-red-400'}`}>{pix ? 'ANEXE O COMPROVANTE DO PIX' : pagamento ? (liberado ? 'PAGAMENTO CONFIRMADO' : 'GOLPE') : liberado ? 'LIBERADO' : 'NEGADO'}</p>
        <p className="mt-3 text-base font-semibold text-dark-50">{atual.title}</p>
        <p className="mt-2 text-sm text-dark-300">{atual.message}</p>
        {pix && (
          <p className="mt-3 rounded-xl border border-amber-500/60 bg-amber-900/30 px-3 py-2 text-sm font-bold text-amber-100">
            🔒 Sem o comprovante este pedido NÃO SERÁ FATURADO.
          </p>
        )}
        <div className="mt-5 [@media(min-height:760px)]:mt-7 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => fechar(true)}
            className={`w-full rounded-xl py-3 font-semibold ${cor === 'amber' ? 'bg-amber-500 hover:bg-amber-400 text-dark-900' : liberado ? 'bg-green-600 hover:bg-green-500 text-white' : 'bg-red-600 hover:bg-red-500 text-white'}`}
          >
            {pix ? '📎 Anexar o comprovante agora' : 'Ver a resposta'}
          </button>
          <button type="button" onClick={() => fechar(false)} className="text-sm text-dark-400 hover:text-dark-200 underline">
            Fechar
          </button>
        </div>
      </div>
      </div>
    </div>
  ,
    document.body
  )
}
