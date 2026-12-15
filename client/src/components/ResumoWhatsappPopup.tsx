import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, MessageSquareQuote } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import { Detalhe, diaBr } from '../pages/ResumoWhatsapp'

// Resumo do WhatsApp obrigatório (João, 2026-12-15: "meio igual aos recados,
// obriga a ler"): resumo pronto e não lido da própria pessoa aparece em tela
// cheia e só some com "Li o resumo" (fica registrado — o gestor vê quem leu).
// Recado tem prioridade: este espera o recado sair da frente.
export default function ResumoWhatsappPopup() {
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const { data: recados } = trpc.recados.pendentes.useQuery(undefined, { enabled: !!user, retry: false })
  const { data: pend } = trpc.resumoWhatsapp.pendenteLeitura.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const [erro, setErro] = useState('')
  const marcar = trpc.resumoWhatsapp.marcarLido.useMutation({
    onSuccess: () => {
      setErro('')
      utils.resumoWhatsapp.pendenteLeitura.setData(undefined, null)
      void utils.resumoWhatsapp.invalidate()
    },
    onError: () => setErro('Não deu para marcar como lido. Confira a internet e tente de novo.'),
  })

  const aberto = !!pend && !(recados && recados.length)
  useEffect(() => {
    if (!aberto) return
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = antes
    }
  }, [aberto])

  if (!aberto || !pend) return null
  return createPortal(
    <div className="popup-overlay print:hidden fixed inset-0 z-[69] bg-black/80 backdrop-blur-sm flex md:items-center justify-center md:p-6" role="dialog" aria-modal="true" aria-label="Resumo do WhatsApp">
      <div className="popup-card flex flex-col w-full h-[100dvh] md:h-auto md:max-h-[92vh] md:max-w-5xl bg-dark-800 md:border-4 md:border-sky-500 md:rounded-3xl shadow-2xl overflow-hidden">
        <div className="shrink-0 flex items-center gap-3 md:gap-4 px-4 md:px-8 py-3 md:py-5 border-b border-dark-600 bg-sky-500/15">
          <span className="shrink-0 w-12 h-12 md:w-14 md:h-14 rounded-full bg-sky-500/20 ring-4 ring-sky-500/50 text-sky-300 flex items-center justify-center">
            <MessageSquareQuote className="w-6 h-6 md:w-7 md:h-7" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-lg md:text-2xl font-extrabold uppercase tracking-widest text-sky-300">Resumo do seu WhatsApp</p>
            <p className="text-xs md:text-sm text-dark-300">Conversas de {diaBr(pend.data)} — leia antes de começar o dia</p>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 md:px-8 py-5">
          <Detalhe data={pend.data} userId={pend.userId} podeGerar={false} />
        </div>
        <div className="shrink-0 px-4 md:px-8 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:py-5 border-t border-dark-600">
          {erro && <p className="mb-2 text-sm text-red-300 text-center">{erro}</p>}
          <button
            type="button"
            disabled={marcar.isPending}
            onClick={() => marcar.mutate({ data: pend.data, userId: pend.userId })}
            className="w-full flex items-center justify-center gap-2 rounded-xl py-4 text-lg md:text-xl font-bold bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white"
          >
            <CheckCircle2 /> {marcar.isPending ? 'Marcando…' : 'Li o resumo'}
          </button>
          <p className="mt-2 text-center text-xs text-dark-500">Depois dá para ver de novo em Resumo do WhatsApp, no menu.</p>
        </div>
      </div>
    </div>,
    document.body
  )
}
