import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { UserCheck, UserX, ClipboardList } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'

// Aviso grande do cadastro de cliente (João, 2026-12-03: "mostrar card de
// cliente cadastrado bem grande igual de consulta, e se deu erro mostrar o que
// falta, com notificação e pop up igual de consulta"). Mesmo jeito do
// CreditoRespostaPopup: aparece uma vez por aviso, lembra por navegador.
//  - cadastro_aprovado  (vendedor) → verde  "CLIENTE CADASTRADO"
//  - cadastro_devolvido (vendedor) → vermelho "CADASTRO DEVOLVIDO" + o que falta
//  - cadastro_para_aprovar (Isa)   → azul "CADASTRO PARA APROVAR" + quantos na fila
type Aviso = { id: number; type: string; title: string; message: string; read: boolean; clienteId?: number | null }
const CHAVE = 'cadastro_popup_vistos'
const TIPOS = ['cadastro_aprovado', 'cadastro_devolvido', 'cadastro_para_aprovar']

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

// Só os avisos de hoje/ontem viram pop-up (os antigos ficam só no sino).
const recente = (iso: string) => Date.now() - new Date(`${iso.replace(' ', 'T')}Z`).getTime() < 36 * 3600_000

export default function CadastroAvisoPopup({ items }: { items: (Aviso & { createdAt: string })[] | undefined }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const vistos = useRef<Set<number>>(lerVistos())
  const [atual, setAtual] = useState<Aviso | null>(null)
  const markReadMut = trpc.notifications.markRead.useMutation({ onSuccess: () => utils.notifications.list.invalidate() })
  const ehAprovador = atual?.type === 'cadastro_para_aprovar'
  const { data: naFila } = trpc.cadastrosClientes.pendentes.useQuery(undefined, { enabled: ehAprovador, retry: false })

  useEffect(() => {
    if (atual || !items) return
    const proximo = items.find((n) => !n.read && TIPOS.includes(n.type) && recente(n.createdAt) && !vistos.current.has(n.id))
    if (proximo) setAtual(proximo)
  }, [items, atual])

  if (!atual) return null
  const aprovado = atual.type === 'cadastro_aprovado'
  const cor = ehAprovador ? 'blue' : aprovado ? 'green' : 'red'
  const base = user?.role === 'admin' ? '/admin' : '/vendedor'

  function fechar(abrir: boolean) {
    if (!atual) return
    vistos.current.add(atual.id)
    gravarVistos(vistos.current)
    if (abrir) {
      markReadMut.mutate({ id: atual.id })
      if (ehAprovador) navigate('/admin/aprovacao-cadastros')
      else if (aprovado && atual.clienteId) navigate(`${base}/clientes/${atual.clienteId}`)
      else if (/Corrija na proposta/.test(atual.message)) navigate(`${base}/propostas`)
      else navigate(`${base}/cadastro-clientes${atual.clienteId ? `?abrirCliente=${atual.clienteId}` : ''}`)
    }
    setAtual(null)
  }

  // Devolvido: a mensagem é "NOME (C0…): motivo. Corrija…" — destaca o motivo.
  const motivo = !aprovado && !ehAprovador ? atual.message.replace(/^.*?\)\s*:\s*/, '').replace(/\.\s*Corrija (em Cadastro de clientes|na proposta).*$/, '') : ''
  const nomeCliente = atual.message.match(/^(.*?)\s*\((C\d+|L\d+)\)/)?.[1] ?? ''
  const classes = {
    blue: { borda: 'border-sky-400', anel: 'bg-sky-500/15 text-sky-300 ring-4 ring-sky-400/60', texto: 'text-sky-300', botao: 'bg-sky-600 hover:bg-sky-500 text-white', brilho: 'rgba(56, 189, 248, 0.55)' },
    green: { borda: 'border-green-500', anel: 'bg-green-500/15 text-green-400 ring-4 ring-green-500/60', texto: 'text-green-400', botao: 'bg-green-600 hover:bg-green-500 text-white', brilho: 'rgba(34, 197, 94, 0.55)' },
    red: { borda: 'border-red-500', anel: 'bg-red-500/15 text-red-400 ring-4 ring-red-500/60', texto: 'text-red-400', botao: 'bg-red-600 hover:bg-red-500 text-white', brilho: 'rgba(239, 68, 68, 0.55)' },
  }[cor]
  const Icone = ehAprovador ? ClipboardList : aprovado ? UserCheck : UserX

  return createPortal(
    <div className="popup-overlay fixed inset-0 z-[60] overflow-y-auto bg-black/75 backdrop-blur-sm" onClick={() => fechar(false)}>
      <div className="min-h-full flex items-center justify-center p-4">
        <div className={`popup-card bg-dark-800 border-4 ${classes.borda} rounded-3xl px-6 py-6 md:px-10 [@media(min-height:760px)]:py-10 text-center shadow-2xl w-full max-w-md`} onClick={(e) => e.stopPropagation()}>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-dark-400">{ehAprovador ? 'Cadastro de cliente' : 'Resposta do cadastro'}</p>
          <div
            className={`credito-moeda mx-auto mt-4 w-20 h-20 [@media(min-height:760px)]:w-28 [@media(min-height:760px)]:h-28 rounded-full flex items-center justify-center ${classes.anel}`}
            style={{ ['--credito-cor' as string]: classes.brilho }}
          >
            <Icone className="w-12 h-12 [@media(min-height:760px)]:w-16 [@media(min-height:760px)]:h-16" strokeWidth={1.6} />
          </div>
          <p className={`mt-4 [@media(min-height:760px)]:mt-6 text-3xl md:text-4xl font-extrabold ${classes.texto}`}>
            {ehAprovador ? 'CADASTRO PARA APROVAR' : aprovado ? 'CLIENTE CADASTRADO' : 'CADASTRO DEVOLVIDO'}
          </p>
          {nomeCliente && <p className="mt-3 text-lg font-bold text-dark-50">{nomeCliente}</p>}
          {aprovado && <p className="mt-2 text-sm text-dark-300">{atual.message}</p>}
          {ehAprovador && (
            <>
              <p className="mt-2 text-sm text-dark-300">{atual.message}</p>
              {!!naFila && (
                <p className="mt-3 rounded-xl border border-sky-500/60 bg-sky-900/30 px-3 py-2 text-sm font-bold text-sky-100">
                  {naFila} cadastro{naFila > 1 ? 's' : ''} esperando você
                </p>
              )}
            </>
          )}
          {!aprovado && !ehAprovador && (
            <div className="mt-3 rounded-xl border border-red-500/60 bg-red-900/30 px-3 py-2 text-left">
              <p className="text-[11px] font-bold uppercase tracking-wider text-red-300">O que falta corrigir</p>
              <p className="mt-1 text-sm font-semibold text-red-50 whitespace-pre-wrap">{motivo || atual.message}</p>
            </div>
          )}
          <div className="mt-5 [@media(min-height:760px)]:mt-7 flex flex-col gap-2">
            <button type="button" onClick={() => fechar(true)} className={`w-full rounded-xl py-3 font-semibold ${classes.botao}`}>
              {ehAprovador ? 'Abrir aprovação de cadastros' : aprovado ? 'Abrir o cliente' : 'Corrigir agora'}
            </button>
            <button type="button" onClick={() => fechar(false)} className="text-sm text-dark-400 hover:text-dark-200 underline">
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
