import { useAuth } from '../contexts/AuthContext'
import CalendarBoard from '../components/CalendarBoard'

// Agenda pessoal de qualquer pessoa (admin, financeiro, vendedor...) — o que
// ela marcou + os convites que recebeu. João, 2026-12-07.
export default function MinhaAgenda() {
  const { user } = useAuth()
  return (
    <div className="p-6">
      <h1 className="font-heading text-xl text-dark-50 mb-1">Minha agenda</h1>
      <p className="text-xs text-dark-400 mb-4">Seus compromissos, feedbacks, reuniões e treinamentos. Convide pessoas e reserve a sala de reunião.</p>
      {user && <CalendarBoard vendedorId={user.role === 'admin' ? user.id : undefined} />}
    </div>
  )
}
