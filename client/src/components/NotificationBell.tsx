import { useChat } from '../contexts/ChatContext'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BadgeDollarSign, UserCheck } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import { timeAgo } from '../lib/utils'
import CreditoRespostaPopup from './CreditoRespostaPopup'
import CadastroAvisoPopup from './CadastroAvisoPopup'

function playBeep() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext
    const ctx = new AudioContextClass()
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.frequency.value = 880
    gain.gain.setValueAtTime(0.15, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35)
    oscillator.start()
    oscillator.stop(ctx.currentTime + 0.35)
  } catch {
    // Autoplay pode ser bloqueado antes de qualquer interação do usuário; ignora silenciosamente.
  }
}

// Dentro do sino do Financeiro: separa por assunto.
function rotuloFinanceiro(tipo: string): string {
  if (tipo === 'pix_comprovante') return 'PIX'
  if (tipo === 'link_pagamento') return 'Link de pagamento'
  return 'Crédito'
}

// Dentro do sino de Cadastros.
function rotuloCadastro(tipo: string, titulo: string): string {
  if (tipo === 'cadastro_para_aprovar' || /para aprovar/i.test(titulo)) return 'Para aprovar'
  if (tipo === 'cadastro_devolvido' || /devolvido/i.test(titulo)) return 'Devolvidos — corrigir'
  if (tipo === 'cadastro_aprovado' || /aprovado/i.test(titulo)) return 'Aprovados'
  return 'Cadastros'
}

function rotuloDoTipo(tipo: string, titulo: string): string {
  const t = tipo.toLowerCase()
  if (t === 'chat_sem_resposta') return 'Chat sem resposta'
  if (t === 'cliente_de_outro_vendedor' || t === 'duplicado_ganho') return 'Cliente de outro vendedor'
  if (t.includes('sem_contato') || t.includes('contato')) return 'Clientes sem contato'
  if (t.includes('lead')) return 'Leads'
  if (t.includes('demanda')) return 'Demandas'
  if (t.includes('venda') || t.includes('meta')) return 'Vendas e metas'
  if (t.includes('compromisso') || t.includes('agenda')) return 'Agenda'
  if (t.includes('resumo')) return 'Resumo do dia'
  if (t.includes('design') || t.includes('arte')) return 'Design'
  if (t.includes('credito') || t.includes('boleto')) return 'Financeiro'
  return titulo.length > 28 ? tipo.replace(/_/g, ' ') : titulo
}

function iconeDoTipo(tipo: string, titulo: string): string {
  const t = `${tipo} ${titulo}`.toLowerCase()
  if (tipo === 'chat_sem_resposta') return '💬'
  if (tipo === 'cliente_de_outro_vendedor' || tipo === 'duplicado_ganho') return '⚠️'
  if (t.includes('lead')) return '🧲'
  if (t.includes('demanda')) return '📌'
  if (t.includes('contato')) return '⏰'
  if (t.includes('venda') || t.includes('meta')) return '💰'
  if (t.includes('compromisso') || t.includes('agenda')) return '🗓️'
  if (t.includes('resumo')) return '📋'
  if (t.includes('design') || t.includes('arte')) return '🎨'
  if (tipo.startsWith('credito_resposta_') || tipo === 'credito_cotacao') return '💰'
  if (tipo === 'pix_comprovante') return '🧾'
  if (tipo === 'link_pagamento') return '🔗'
  if (tipo === 'cadastro_aprovado' || /^cadastro aprovado/i.test(titulo)) return '✅'
  if (tipo === 'cadastro_devolvido' || /^cadastro devolvido/i.test(titulo)) return '❗'
  if (tipo === 'cadastro_para_aprovar' || /^cadastro .*para aprovar/i.test(titulo)) return '📝'
  if (t.includes('credito') || t.includes('boleto')) return '💳'
  return '🔔'
}

// Dois sinos no topo (João, 2026-11-30): o geral e o do Financeiro (crédito,
// PIX, link de pagamento). O do Financeiro só aparece pra quem já recebeu
// algum aviso dele. Os dois usam a mesma lista (uma busca só, cache do tRPC).
export default function NotificationBell({ categoria = 'geral' }: { categoria?: 'geral' | 'financeiro' | 'cadastro' }) {
  const financeiro = categoria === 'financeiro'
  const cadastro = categoria === 'cadastro'
  const { user } = useAuth()
  const navigate = useNavigate()
  const { abrirConversaNoPopup } = useChat()
  const utils = trpc.useUtils()
  const [open, setOpen] = useState(false)
  const seenIds = useRef<Set<number> | null>(null)

  const { data: todos } = trpc.notifications.list.useQuery(undefined, { refetchInterval: 30000 })
  const items = todos?.filter((n) => n.categoria === categoria)
  const unreadCount = items?.filter((n) => !n.read).length ?? 0
  const [gruposAbertos, setGruposAbertos] = useState<Set<string>>(new Set())

  // Design novo (teste): avisos do mesmo tipo juntos ("Cliente sem contato
  // · 12"), em vez de uma lista comprida misturada.
  const grupos = (() => {
    const mapa = new Map<string, { tipo: string; rotulo: string; itens: NonNullable<typeof items>; naoLidas: number; maisRecente: string }>()
    for (const n of items ?? []) {
      const rotulo = financeiro ? rotuloFinanceiro(n.type) : cadastro ? rotuloCadastro(n.type, n.title) : rotuloDoTipo(n.type, n.title)
      const g = mapa.get(rotulo) ?? { tipo: rotulo, rotulo, itens: [], naoLidas: 0, maisRecente: n.createdAt }
      g.itens.push(n)
      if (!n.read) g.naoLidas++
      if (n.createdAt > g.maisRecente) g.maisRecente = n.createdAt
      mapa.set(rotulo, g)
    }
    return [...mapa.values()].sort((a, b) => b.naoLidas - a.naoLidas || b.maisRecente.localeCompare(a.maisRecente))
  })()

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
    }
  }, [])

  useEffect(() => {
    if (!items) return
    const unread = items.filter((n) => !n.read)
    const unreadIds = new Set(unread.map((n) => n.id))
    if (seenIds.current !== null) {
      const newOnes = unread.filter((n) => !seenIds.current!.has(n.id))
      if (newOnes.length > 0) {
        playBeep()
        if ('Notification' in window && Notification.permission === 'granted') {
          for (const n of newOnes) {
            const desktopNotification = new Notification(n.title, {
              body: n.message,
              icon: '/logos/grupo-odin.png',
              tag: `odin-crm-notification-${n.id}`,
            })
            desktopNotification.onclick = () => {
              window.focus()
              const basePath = user?.role === 'admin' ? '/admin' : '/vendedor'
              if (n.type.startsWith('credito_resposta_')) navigate('/vendedor/solicitacao-credito')
              else if (n.conversaId) abrirConversaNoPopup(n.conversaId)
              else if (n.clienteId) navigate(`${basePath}/clientes/${n.clienteId}`)
              else if (n.leadId) navigate(`${basePath}/leads/${n.leadId}`)
              desktopNotification.close()
            }
          }
        }
      }
    }
    seenIds.current = unreadIds
  }, [todos])

  const markReadMut = trpc.notifications.markRead.useMutation({
    onSuccess: () => utils.notifications.list.invalidate(),
  })
  const markAllReadMut = trpc.notifications.markAllRead.useMutation({
    onSuccess: () => utils.notifications.list.invalidate(),
  })

  function handleNotificationClick(n: { id: number; type: string; title: string; read: boolean; clienteId: number | null; leadId: number | null; conversaId: number | null }) {
    if (!n.read) markReadMut.mutate({ id: n.id })
    setOpen(false)
    const basePath = user?.role === 'admin' ? '/admin' : '/vendedor'
    if (n.type.startsWith('credito_resposta_')) navigate('/vendedor/solicitacao-credito')
    else if (cadastro) {
      if (rotuloCadastro(n.type, n.title) === 'Para aprovar') navigate('/admin/aprovacao-cadastros')
      else if (rotuloCadastro(n.type, n.title) === 'Aprovados' && n.clienteId) navigate(`${basePath}/clientes/${n.clienteId}`)
      else if (/Corrija na proposta/.test((n as { message?: string }).message ?? '')) navigate(`${basePath}/propostas`)
      else navigate(`${basePath}/cadastro-clientes${n.clienteId ? `?abrirCliente=${n.clienteId}` : ''}`)
    } else if (n.type === 'importacoes') navigate('/admin/importacoes')
    else if (n.type === 'link_pagamento') navigate(user?.role === 'admin' ? '/admin/pedir-link-pagamento' : '/vendedor/link-pagamento')
    else if (n.type === 'pix_comprovante') navigate(`${basePath}/kanban${n.clienteId ? `?abrirCliente=${n.clienteId}` : ''}`)
    else if (n.conversaId) abrirConversaNoPopup(n.conversaId)
    else if (n.clienteId) navigate(`${basePath}/clientes/${n.clienteId}`)
    else if (n.leadId) navigate(`${basePath}/leads/${n.leadId}`)
  }

  if ((financeiro || cadastro) && !items?.length) return null

  return (
    <div className="relative">
      {financeiro && <CreditoRespostaPopup items={items} />}
      {cadastro && <CadastroAvisoPopup items={items} />}
      <button
        onClick={() => setOpen((o) => !o)}
        title={financeiro ? 'Avisos do Financeiro (crédito, PIX, link de pagamento)' : cadastro ? 'Cadastros de cliente (aprovados, devolvidos, para aprovar)' : 'Notificações'}
        aria-label={financeiro ? 'Avisos do Financeiro' : cadastro ? 'Cadastros de cliente' : 'Notificações'}
        className={`relative p-2 rounded-lg hover:bg-dark-800 transition-colors ${financeiro ? 'text-green-400 hover:text-green-300' : cadastro ? 'text-sky-400 hover:text-sky-300' : 'text-dark-300 hover:text-dark-100'}`}
      >
        {cadastro ? (
          <UserCheck size={18} className={unreadCount > 0 ? 'origin-center animate-[sino_2.4s_ease-in-out_infinite]' : ''} />
        ) : financeiro ? (
          <BadgeDollarSign size={18} className={unreadCount > 0 ? 'origin-center animate-[sino_2.4s_ease-in-out_infinite]' : ''} />
        ) : (
          <Bell size={18} className={unreadCount > 0 ? 'origin-top animate-[sino_2.4s_ease-in-out_infinite]' : ''} />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-2rem))] bg-dark-800 border border-dark-600 rounded-xl shadow-2xl shadow-black/50 z-50 max-h-[70vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-dark-600 shrink-0">
              <span className="text-sm font-medium text-dark-100">{financeiro ? 'Avisos do Financeiro' : cadastro ? 'Cadastros de cliente' : 'Notificações'}</span>
              {unreadCount > 0 && (
                <button
                  onClick={() => markAllReadMut.mutate({ categoria })}
                  className="text-xs text-gold-400 hover:text-gold-300 transition-colors"
                >
                  Marcar todas como lidas
                </button>
              )}
            </div>
            <div className="overflow-y-auto flex-1">
              {!items || items.length === 0 ? (
                <p className="text-dark-500 text-sm text-center py-6">Nenhuma notificação 🎉</p>
              ) : (
                grupos.map((g) => {
                  const aberto = gruposAbertos.has(g.tipo)
                  const visiveis = aberto ? g.itens : g.itens.slice(0, 3)
                  return (
                    <div key={g.tipo} className="border-b border-dark-700/60 last:border-0">
                      <div className="flex items-center gap-2 px-4 pt-3 pb-1">
                        <span className="text-base leading-none">{iconeDoTipo(g.itens[0].type, g.itens[0].title)}</span>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-dark-400 truncate">{g.rotulo}</span>
                        <span className="ml-auto text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-dark-700 text-dark-300">
                          {g.naoLidas > 0 ? `${g.naoLidas} nova${g.naoLidas > 1 ? 's' : ''}` : g.itens.length}
                        </span>
                      </div>
                      {visiveis.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          className={`w-full text-left px-4 py-2 hover:bg-dark-700/50 transition-colors ${!n.read ? 'bg-gold-600/5' : ''}`}
                        >
                          <div className="flex items-start gap-2">
                            <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${!n.read ? 'bg-gold-500' : 'bg-transparent'}`} />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-dark-100 font-medium truncate">{n.title}</p>
                              <p className="text-xs text-dark-400 mt-0.5 line-clamp-2">{n.message}</p>
                              <p className="text-[11px] text-dark-500 mt-0.5">{timeAgo(n.createdAt)}</p>
                            </div>
                          </div>
                        </button>
                      ))}
                      {g.itens.length > 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setGruposAbertos((prev) => {
                              const novo = new Set(prev)
                              if (novo.has(g.tipo)) novo.delete(g.tipo)
                              else novo.add(g.tipo)
                              return novo
                            })
                          }
                          className="w-full text-xs text-gold-400 hover:text-gold-300 px-4 pb-2.5 pt-1 text-left"
                        >
                          {aberto ? 'Mostrar menos' : `Ver mais ${g.itens.length - 3}`}
                        </button>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
