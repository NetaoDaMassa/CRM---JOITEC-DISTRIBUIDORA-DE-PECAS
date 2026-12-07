import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { trpc } from '../../lib/trpc'
import Button from '../ui/Button'
import { Textarea } from '../ui/Input'
import { CardDemanda, type DemandaCard } from '../DemandasBoard'
import { PRIORIDADE_ORDEM, hojeIso } from './prioridade'

type Item = DemandaCard & { quadro?: { id: number; nome: string } | null; estagio?: { id: number; nome: string } | null }

function Secao({ titulo, cor, itens, vazio, onAbrir }: { titulo: string; cor: string; itens: Item[]; vazio: string; onAbrir: (d: Item) => void }) {
  return (
    <div className="bg-dark-900/40 border border-dark-700 rounded-2xl p-3">
      <h3 className={`text-sm font-semibold mb-2 ${cor}`}>
        {titulo} <span className="text-dark-500 font-normal">({itens.length})</span>
      </h3>
      <div className="space-y-2">
        {itens.length === 0 && <p className="text-xs text-dark-500">{vazio}</p>}
        {itens.map((d) => (
          <div key={d.id}>
            <CardDemanda demanda={d} onClick={() => onAbrir(d)} />
            <p className="text-[10px] text-dark-500 mt-0.5 ml-1">
              {d.quadro?.nome} · {d.estagio?.nome}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

// "Meu dia" (pedido da Jéssica): ao começar o dia a pessoa sabe o que está
// pendente, o que vence hoje, o que é urgente, o que depende dos outros e o
// que precisa de retorno/aprovação dela. No fim do dia, fecha o dia. Na
// sexta, revisão da semana.
export default function MeuDia({ onAbrir }: { onAbrir: (d: { id: number; quadroId?: number | null }) => void }) {
  const utils = trpc.useUtils()
  const { data } = trpc.demandas.meuDia.useQuery()
  const [fechando, setFechando] = useState<'dia' | 'semana' | null>(null)
  const [form, setForm] = useState({ concluidas: '', pendentes: '', repassar: '', riscos: '' })

  const hoje = hojeIso()
  const grupos = useMemo(() => {
    const ordenar = (l: Item[]) =>
      l.slice().sort((a, b) => (PRIORIDADE_ORDEM[a.prioridade ?? 'normal'] ?? 2) - (PRIORIDADE_ORDEM[b.prioridade ?? 'normal'] ?? 2) || (a.dataLimite ?? '9').localeCompare(b.dataLimite ?? '9'))
    const minhas = (data?.minhas ?? []) as Item[]
    const urgentes = minhas.filter((d) => d.prioridade === 'critica' || d.prioridade === 'alta' || (d.dataLimite && d.dataLimite.slice(0, 10) < hoje))
    const idsUrg = new Set(urgentes.map((d) => d.id))
    const hojeL = minhas.filter((d) => !idsUrg.has(d.id) && d.dataLimite?.slice(0, 10) === hoje)
    const idsHoje = new Set(hojeL.map((d) => d.id))
    const dependo = minhas.filter((d) => d.aguardandoUser && !idsUrg.has(d.id) && !idsHoje.has(d.id))
    const idsDep = new Set(dependo.map((d) => d.id))
    const demais = minhas.filter((d) => !idsUrg.has(d.id) && !idsHoje.has(d.id) && !idsDep.has(d.id))
    return {
      urgentes: ordenar(urgentes),
      hoje: ordenar(hojeL),
      dependo: ordenar(dependo),
      esperandoMim: ordenar((data?.esperandoMim ?? []) as Item[]),
      demais: ordenar(demais),
    }
  }, [data, hoje])

  const fecharMut = trpc.demandas.fecharDia.useMutation({
    onSuccess(_d, v) {
      toast.success(v.tipo === 'dia' ? 'Dia fechado. Bom descanso!' : 'Revisão da semana registrada')
      setFechando(null)
      utils.demandas.meuDia.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })

  function abrirFechamento(tipo: 'dia' | 'semana') {
    setForm({
      concluidas: (data?.concluidasHoje ?? []).map((c) => `• ${c.titulo}`).join('\n'),
      pendentes: (data?.minhas ?? []).map((c) => `• ${c.titulo}`).join('\n'),
      repassar: '',
      riscos: '',
    })
    setFechando(tipo)
  }

  if (!data) return <p className="text-dark-500 text-sm">Carregando...</p>
  const abrir = (d: Item) => onAbrir({ id: d.id, quadroId: d.quadro?.id })

  return (
    <div className="space-y-4">
      {/* Avisos de rotina do dia */}
      <div className="flex flex-wrap gap-2">
        {!data.fechouDia ? (
          <Button size="sm" variant="secondary" onClick={() => abrirFechamento('dia')}>
            🌙 Fechar o dia
          </Button>
        ) : (
          <span className="text-xs rounded-lg border border-green-700/40 bg-green-900/20 text-green-300 px-2.5 py-1.5">✅ Dia fechado</span>
        )}
        {data.sexta &&
          (!data.fechouSemana ? (
            <Button size="sm" onClick={() => abrirFechamento('semana')}>
              📋 Sexta-feira: atualizar pendências da semana
            </Button>
          ) : (
            <span className="text-xs rounded-lg border border-green-700/40 bg-green-900/20 text-green-300 px-2.5 py-1.5">✅ Revisão da semana feita</span>
          ))}
        <span className="text-xs text-dark-500 self-center ml-auto">
          {data.concluidasHoje.length} concluída(s) hoje · {data.minhas.length} aberta(s) com você
        </span>
      </div>

      {fechando && (
        <div className="bg-dark-800 border border-gold-600/40 rounded-2xl p-4 space-y-3">
          <h3 className="font-heading text-gold-400">{fechando === 'dia' ? '🌙 Fechamento do dia' : '📋 Revisão da semana'}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Textarea label="O que foi concluído?" rows={4} value={form.concluidas} onChange={(e) => setForm({ ...form, concluidas: e.target.value })} />
            <Textarea label="O que ficou pendente?" rows={4} value={form.pendentes} onChange={(e) => setForm({ ...form, pendentes: e.target.value })} />
            <Textarea label="O que precisa ser repassado? (pra quem)" rows={3} value={form.repassar} onChange={(e) => setForm({ ...form, repassar: e.target.value })} />
            <Textarea
              label={fechando === 'dia' ? 'Alguma situação pode gerar problema amanhã?' : 'Algum risco para a próxima semana?'}
              rows={3}
              value={form.riscos}
              onChange={(e) => setForm({ ...form, riscos: e.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <Button onClick={() => fecharMut.mutate({ tipo: fechando, ...form })} loading={fecharMut.isPending}>
              Salvar
            </Button>
            <Button variant="secondary" onClick={() => setFechando(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
        <Secao titulo="🔥 Urgentes e atrasadas" cor="text-red-300" itens={grupos.urgentes} vazio="Nada urgente. 👏" onAbrir={abrir} />
        <Secao titulo="📅 Concluir hoje" cor="text-amber-300" itens={grupos.hoje} vazio="Nada vence hoje." onAbrir={abrir} />
        <Secao titulo="🛡️ Precisam de retorno ou aprovação sua" cor="text-purple-300" itens={grupos.esperandoMim} vazio="Ninguém esperando você." onAbrir={abrir} />
        <Secao titulo="⏳ Dependem de outras pessoas" cor="text-amber-200" itens={grupos.dependo} vazio="Nada parado esperando alguém." onAbrir={abrir} />
        <Secao titulo="📌 Outras pendentes" cor="text-dark-200" itens={grupos.demais} vazio="Sem outras pendências." onAbrir={abrir} />
      </div>
    </div>
  )
}
