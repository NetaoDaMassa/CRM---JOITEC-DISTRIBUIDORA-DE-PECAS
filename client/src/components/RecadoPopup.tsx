import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Megaphone } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import { formatDateTime } from '../lib/utils'
import RecadoImagens from './RecadoImagens'

// Aviso grande de Recado (João, 2026-12-10): igual ao da consulta/limite, mas
// não fecha clicando fora — só some quando a pessoa marca como visto (fica
// registrado no servidor). Computador: card largo; celular: tela cheia.

function bipe() {
  try {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new C()
    ;[660, 880].forEach((f, i) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = f
      o.connect(g)
      g.connect(ctx.destination)
      const ini = ctx.currentTime + i * 0.2
      g.gain.setValueAtTime(0.15, ini)
      g.gain.exponentialRampToValueAtTime(0.001, ini + 0.35)
      o.start(ini)
      o.stop(ini + 0.35)
    })
    setTimeout(() => void ctx.close(), 1500)
  } catch {
    // navegador bloqueou o som antes do primeiro clique
  }
}

export default function RecadoPopup() {
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const { data } = trpc.recados.pendentes.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const [erro, setErro] = useState('')
  const marcar = trpc.recados.marcarVisto.useMutation({
    onSuccess: (_r, v) => {
      setErro('')
      utils.recados.pendentes.setData(undefined, (l) => l?.filter((x) => x.id !== v.id))
      void utils.recados.invalidate()
    },
    onError: () => setErro('Não deu para marcar como visto. Confira a internet e tente de novo.'),
  })

  // Som + aviso do computador quando chega recado novo.
  const avisados = useRef<Set<number>>(new Set())
  useEffect(() => {
    const novos = (data ?? []).filter((r) => !avisados.current.has(r.id))
    if (!novos.length) return
    novos.forEach((r) => avisados.current.add(r.id))
    bipe()
    try {
      if ('Notification' in window && Notification.permission === 'granted')
        for (const r of novos) {
          const n = new Notification(`📣 Recado: ${r.titulo}`, { body: r.mensagem || `De ${r.autorNome}`, icon: '/logos/grupo-odin.png', tag: `odin-crm-recado-${r.id}` })
          n.onclick = () => {
            window.focus()
            n.close()
          }
        }
    } catch {
      // Android não deixa criar Notification pela página — o aviso na tela basta
    }
  }, [data])

  const atual = data?.[0]
  const temAberto = !!atual
  useEffect(() => {
    if (!temAberto) return
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = antes
    }
  }, [temAberto])

  if (!atual) return null
  return createPortal(
    <div className="popup-overlay print:hidden fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex md:items-center justify-center md:p-6" role="dialog" aria-modal="true" aria-label="Recado">
      <div key={atual.id} className="popup-card flex flex-col w-full h-[100dvh] md:h-auto md:max-h-[92vh] md:max-w-4xl bg-dark-800 md:border-4 md:border-gold-500 md:rounded-3xl shadow-2xl overflow-hidden">
        <div className="shrink-0 flex items-center gap-3 md:gap-4 px-4 md:px-8 py-3 md:py-5 border-b border-dark-600 bg-gold-500/15">
          <span className="shrink-0 w-12 h-12 md:w-16 md:h-16 rounded-full bg-gold-500/20 ring-4 ring-gold-500/50 text-gold-400 flex items-center justify-center">
            <Megaphone className="w-6 h-6 md:w-8 md:h-8" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-lg md:text-2xl font-extrabold uppercase tracking-widest text-gold-400">{atual.expiraEm ? 'Recado do dia' : 'Recado'}</p>
            <p className="text-xs md:text-sm text-dark-300">
              De <b className="text-dark-100">{atual.autorNome}</b> · {formatDateTime(atual.createdAt)}
            </p>
          </div>
          {data!.length > 1 && <span className="shrink-0 rounded-full bg-red-600 text-white text-xs md:text-sm font-bold px-3 py-1">{data!.length} para ver</span>}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 md:px-8 py-5 md:py-7 space-y-4">
          <h2 className="text-2xl md:text-4xl font-extrabold text-dark-50 break-words">{atual.titulo}</h2>
          {atual.mensagem && <p className="text-lg md:text-xl leading-relaxed text-dark-100 whitespace-pre-wrap break-words">{atual.mensagem}</p>}
          <RecadoImagens imagens={atual.imagens} grande />
        </div>
        <div className="shrink-0 px-4 md:px-8 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:py-5 border-t border-dark-600">
          {erro && <p className="mb-2 text-sm text-red-300 text-center">{erro}</p>}
          <button
            type="button"
            disabled={marcar.isPending}
            onClick={() => marcar.mutate({ id: atual.id })}
            className="w-full flex items-center justify-center gap-2 rounded-xl py-4 text-lg md:text-xl font-bold bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white"
          >
            <CheckCircle2 /> {marcar.isPending ? 'Marcando…' : 'Marcar como visto'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
