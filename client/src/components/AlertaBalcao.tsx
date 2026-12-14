import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import { formatarMoeda } from '../lib/moeda'

// Alarme do balcão (João, 2026-12-09): comprovante PIX ou consulta de crédito
// de cliente esperando na loja — só quando o vendedor marca "cliente no
// balcão" (desde 2026-12-14; antes a Loja Física apitava por tudo) — faixa vermelha em qualquer tela + apito
// a cada poucos segundos até alguém conferir/responder.

let audioCtx: AudioContext | null = null
function contexto(): AudioContext | null {
  try {
    if (!audioCtx) {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      audioCtx = new C()
    }
    if (audioCtx.state === 'suspended') void audioCtx.resume()
    return audioCtx
  } catch {
    return null
  }
}

// Navegador só libera som depois do 1º clique na página.
if (typeof window !== 'undefined') {
  const liberar = () => contexto()
  window.addEventListener('pointerdown', liberar, { once: true })
  window.addEventListener('keydown', liberar, { once: true })
}

function apitar() {
  const ctx = contexto()
  if (!ctx) return
  // 3 bipes curtos, agudo-grave-agudo — dá pra ouvir de longe.
  ;[0, 0.22, 0.44].forEach((t, i) => {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'square'
    o.frequency.value = i === 1 ? 740 : 1046
    o.connect(g)
    g.connect(ctx.destination)
    const ini = ctx.currentTime + t
    g.gain.setValueAtTime(0.0001, ini)
    g.gain.exponentialRampToValueAtTime(0.25, ini + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, ini + 0.18)
    o.start(ini)
    o.stop(ini + 0.2)
  })
}

const SILENCIO_MS = 60_000
const INTERVALO_APITO_MS = 6_000

export default function AlertaBalcao() {
  const { user } = useAuth()
  const ativo = user?.role === 'admin'
  const { data } = trpc.alertaBalcao.pendentes.useQuery(undefined, {
    enabled: ativo,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  })
  const [silencioAte, setSilencioAte] = useState(0)
  const [aberto, setAberto] = useState(true)
  const total = (data?.pix.length ?? 0) + (data?.credito.length ?? 0)
  const chaves = [...(data?.pix ?? []).map((p) => `p${p.vendaId}`), ...(data?.credito ?? []).map((c) => `c${c.id}`)].join(',')
  const chavesAntes = useRef('')

  // Chegou coisa nova: reabre a faixa e cancela o silêncio.
  useEffect(() => {
    const novos = chaves.split(',').filter((k) => k && !chavesAntes.current.split(',').includes(k))
    if (novos.length) {
      setAberto(true)
      setSilencioAte(0)
    }
    chavesAntes.current = chaves
  }, [chaves])

  useEffect(() => {
    if (!total) return
    const tocar = () => {
      if (Date.now() >= silencioAte) apitar()
    }
    tocar()
    const t = setInterval(tocar, INTERVALO_APITO_MS)
    return () => clearInterval(t)
  }, [total, silencioAte])

  // Título da aba pisca — aparece mesmo com o CRM em outra aba.
  useEffect(() => {
    if (!total) return
    const original = document.title
    let alterna = false
    const t = setInterval(() => {
      alterna = !alterna
      document.title = alterna ? `🔴 CLIENTE NO BALCÃO (${total})` : original
    }, 1000)
    return () => {
      clearInterval(t)
      document.title = original
    }
  }, [total])

  if (!ativo || !total) return null
  const silenciado = Date.now() < silencioAte

  if (!aberto)
    return (
      <button
        onClick={() => setAberto(true)}
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] rounded-full bg-red-600 text-white text-sm font-bold px-4 py-2 shadow-2xl animate-pulse"
      >
        🔴 {total} cliente{total > 1 ? 's' : ''} esperando no balcão
      </button>
    )

  return (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[60] w-[min(640px,calc(100vw-1rem))] rounded-xl border-2 border-red-400 bg-red-700 text-white shadow-2xl">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-red-500/60">
        <p className="font-bold text-sm animate-pulse">🔴 CLIENTE ESPERANDO NA LOJA — conferir agora</p>
        <div className="flex items-center gap-2 text-[11px]">
          <button
            className="rounded bg-red-900/60 px-2 py-1 hover:bg-red-900"
            onClick={() => setSilencioAte(silenciado ? 0 : Date.now() + SILENCIO_MS)}
          >
            {silenciado ? '🔔 ligar som' : '🔕 silenciar 1 min'}
          </button>
          <button className="rounded bg-red-900/60 px-2 py-1 hover:bg-red-900" onClick={() => setAberto(false)} title="Minimizar (continua apitando)">
            ▁
          </button>
        </div>
      </div>
      <ul className="max-h-60 overflow-y-auto divide-y divide-red-500/40">
        {data?.pix.map((p) => (
          <li key={`p${p.vendaId}`} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-0">
              <b>💸 Comprovante PIX</b> · {p.cliente}
              <span className="block text-[11px] text-red-100">
                {p.empresa} · 👤 {p.vendedor}
                {p.valor != null && ` · ${formatarMoeda(p.valor)}`}
              </span>
            </span>
            <Link to="/admin/adiantamento-pix" className="shrink-0 rounded-lg bg-white text-red-700 font-bold text-xs px-3 py-1.5 hover:bg-red-50">
              Conferir
            </Link>
          </li>
        ))}
        {data?.credito.map((c) => (
          <li key={`c${c.id}`} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-0">
              <b>🔎 {c.tipo === 'pagamento' ? 'Confirmar pagamento' : c.tipo === 'limite' ? 'Pedido de limite' : 'Consulta de crédito'}</b> · {c.cliente}
              <span className="block text-[11px] text-red-100">
                {c.empresa} · 👤 {c.vendedor}
              </span>
            </span>
            <Link to="/admin/solicitacao-credito" className="shrink-0 rounded-lg bg-white text-red-700 font-bold text-xs px-3 py-1.5 hover:bg-red-50">
              Responder
            </Link>
          </li>
        ))}
      </ul>
      <p className="px-3 py-1.5 text-[10px] text-red-100">Apita até alguém conferir ou responder. Se não tocar, clique em qualquer lugar da página (o navegador só libera o som depois de um clique).</p>
    </div>
  )
}
