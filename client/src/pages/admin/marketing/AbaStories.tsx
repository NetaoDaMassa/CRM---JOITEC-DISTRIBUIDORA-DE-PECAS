// Resultados → Stories (João, 2026-11-30): controle diário dos stories de cada
// marca. O CRM guarda cada story enquanto está no ar (o Instagram apaga em 24h)
// com miniatura e números; aqui o gestor vê, dia a dia, quem bateu a meta,
// quantos dias a marca está sem story, e o raio-X da sequência de cada dia.
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { RefreshCw } from 'lucide-react'
import { trpc } from '../../../lib/trpc'
import Button from '../../../components/ui/Button'
import { cls, fmtN, hojeBR, mesLongo, nomeCurtoMarca } from './comum'

type Marca = { empresaId: number; nome: string; social?: boolean }
type Story = {
  id: string; empresaId: number; publicadoEm: string; data: string; mediaType: string | null; permalink: string | null; legenda: string; miniatura: string | null
  alcance: number; views: number; respostas: number; saidas: number; avancos: number; voltas: number; proximos: number; compartilhamentos: number; interacoes: number; seguidores: number; visitasPerfil: number; cliquesLink: number
}

const diasDoMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number)
  const n = new Date(a, m, 0).getDate()
  return Array.from({ length: n }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)
}
const diaSemana = (d: string) => { const [a, m, dd] = d.split('-').map(Number); return new Date(a, m - 1, dd).getDay() }
const util = (d: string) => { const w = diaSemana(d); return w !== 0 && w !== 6 }
const hora = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null)
const LETRA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

export default function AbaStories({ mes, marcas }: { mes: string; marcas: Marca[] }) {
  const utils = trpc.useUtils()
  const q = trpc.marketingModulo.stories.useQuery({ mes }, { refetchInterval: 5 * 60000 })
  const salvarMeta = trpc.marketingModulo.salvarMetaStories.useMutation({ onSuccess: () => utils.marketingModulo.stories.invalidate() })
  const buscar = trpc.marketingModulo.sincronizarStoriesAgora.useMutation({
    onSuccess: (r) => { utils.marketingModulo.stories.invalidate(); r.erros.length ? toast.error(r.erros.join(' · '), { duration: 9000 }) : toast.success(`${r.total} stories no ar agora — atualizados`) },
    onError: (e) => toast.error(e.message),
  })
  const [sel, setSel] = useState<{ empresaId: number; dia: string } | null>(null)
  const hoje = hojeBR()
  const dias = diasDoMes(mes)
  const meta = q.data?.meta ?? 4
  const stories = (q.data?.stories || []) as Story[]
  const contas = q.data?.contas || []
  const sociais = marcas.filter((m) => m.social !== false)

  const porMarcaDia = useMemo(() => {
    const m = new Map<string, Story[]>()
    for (const s of stories) { const k = `${s.empresaId}|${s.data}`; m.set(k, [...(m.get(k) || []), s]) }
    return m
  }, [stories])

  // Dias seguidos sem story (contando de hoje para trás, só dias úteis).
  const diasSemStory = (empresaId: number) => {
    const ultimo = stories.filter((s) => s.empresaId === empresaId).map((s) => s.data).sort().pop()
    let n = 0
    const d = new Date(hoje + 'T12:00:00')
    for (let i = 0; i < 60; i++) {
      const iso = d.toISOString().slice(0, 10)
      if (ultimo && iso <= ultimo) break
      if (util(iso) && iso < hoje) n++
      d.setDate(d.getDate() - 1)
    }
    return ultimo ? n : null
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-dark-100">Stories de {mesLongo(mes)}</h2>
          <p className="text-sm text-dark-400">O CRM guarda cada story enquanto ele está no ar (busca de hora em hora), com a miniatura e os números. Só aparecem as marcas com Instagram ligado em <b>Ajustes → Conexões</b>. Sequências de <b>4 a 9 stories</b> seguram melhor o público; conclusão acima de <b>70%</b> é ótima.</p>
        </div>
        <div className="flex items-center gap-2 text-sm text-dark-300">
          Meta por dia útil:
          <input type="number" min={0} max={30} className={cls.input + ' w-16'} defaultValue={meta} key={meta} onBlur={(e) => salvarMeta.mutate({ n: Number(e.target.value) || 0 })} /> stories
          <Button size="sm" variant="secondary" onClick={() => buscar.mutate()} loading={buscar.isPending}><RefreshCw className="w-4 h-4 mr-1" />Buscar agora</Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-dark-400">
        <span><i className="inline-block w-3 h-3 rounded-sm bg-green-600 mr-1 align-middle" />bateu a meta</span>
        <span><i className="inline-block w-3 h-3 rounded-sm bg-yellow-600 mr-1 align-middle" />postou menos que a meta</span>
        <span><i className="inline-block w-3 h-3 rounded-sm bg-red-700 mr-1 align-middle" />dia útil sem story</span>
        <span><i className="inline-block w-3 h-3 rounded-sm bg-dark-700 mr-1 align-middle" />fim de semana / ainda não chegou</span>
      </div>

      <div className={cls.card + ' overflow-x-auto'}>
        <table className="text-xs">
          <thead>
            <tr className="text-dark-500">
              <th className="p-2 text-left text-[11px] uppercase tracking-wider">Marca</th>
              {dias.map((d) => <th key={d} className={`p-0.5 font-normal ${d === hoje ? 'text-gold-400 font-bold' : ''}`}><div>{LETRA[diaSemana(d)]}</div><div>{Number(d.slice(8))}</div></th>)}
              <th className="p-2 text-left text-[11px] uppercase tracking-wider">Mês</th>
            </tr>
          </thead>
          <tbody>
            {sociais.map((m) => {
              const conta = contas.find((c) => c.empresaId === m.empresaId)
              if (!conta) return (
                <tr key={m.empresaId} className="border-t border-dark-700/60"><td className="p-2 font-semibold text-dark-200 whitespace-nowrap">{nomeCurtoMarca(m.nome)}</td><td colSpan={dias.length + 1} className="p-2 text-dark-500">Instagram não ligado — ligue em Ajustes → Conexões para acompanhar os stories.</td></tr>
              )
              let uteis = 0, batidos = 0, total = 0
              const semStory = diasSemStory(m.empresaId)
              return (
                <tr key={m.empresaId} className="border-t border-dark-700/60">
                  <td className="p-2 whitespace-nowrap">
                    <div className="font-semibold text-dark-100">{nomeCurtoMarca(m.nome)}</div>
                    <div className="text-dark-500">@{conta.username}</div>
                    {semStory !== null && semStory >= 2 && <div className="text-red-400 font-semibold">⚠ {semStory} dias úteis sem story</div>}
                    {semStory === null && <div className="text-dark-500">nenhum story guardado ainda</div>}
                  </td>
                  {dias.map((d) => {
                    const l = porMarcaDia.get(`${m.empresaId}|${d}`) || []
                    total += l.length
                    const passado = d <= hoje
                    const ehUtil = util(d)
                    if (ehUtil && d < hoje) { uteis++; if (l.length >= meta) batidos++ }
                    const cor = !passado ? 'bg-dark-800 text-dark-600' : !ehUtil ? (l.length ? 'bg-dark-600 text-dark-100' : 'bg-dark-800 text-dark-600') : l.length >= meta ? 'bg-green-600 text-white' : l.length > 0 ? 'bg-yellow-600 text-white' : d === hoje ? 'bg-dark-700 text-dark-300' : 'bg-red-700 text-white'
                    const ativo = sel?.empresaId === m.empresaId && sel.dia === d
                    return (
                      <td key={d} className="p-0.5">
                        <button onClick={() => setSel(ativo ? null : { empresaId: m.empresaId, dia: d })} disabled={!l.length} className={`w-7 h-7 rounded text-[11px] font-semibold ${cor} ${ativo ? 'ring-2 ring-gold-400' : ''} ${l.length ? 'hover:brightness-125' : 'cursor-default'}`} title={`${d.split('-').reverse().join('/')}: ${l.length} stories`}>{l.length || ''}</button>
                      </td>
                    )
                  })}
                  <td className="p-2 whitespace-nowrap text-dark-200">
                    <div className="font-mono font-semibold">{total} stories</div>
                    <div className="text-dark-400">{uteis ? `meta em ${batidos}/${uteis} dias úteis` : '—'}</div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {!sel ? <p className="text-sm text-dark-400">Clique num dia com número para ver a sequência daquele dia, story por story.</p> : (() => {
        const m = marcas.find((x) => x.empresaId === sel.empresaId)
        const l = porMarcaDia.get(`${sel.empresaId}|${sel.dia}`) || []
        const primeiro = l[0]?.alcance || 0
        const ultimo = l[l.length - 1]?.alcance || 0
        const conclusao = l.length > 1 ? pct(ultimo, primeiro) : null
        const taxaSaida = (s: Story) => (s.alcance ? s.saidas / s.alcance : 0)
        const piorSaida = l.length > 1 ? l.reduce((a, b) => (taxaSaida(b) > taxaSaida(a) ? b : a)) : null
        const soma = (k: keyof Story) => l.reduce((t, s) => t + (Number(s[k]) || 0), 0)
        const corConclusao = conclusao === null ? 'text-dark-300' : conclusao >= 70 ? 'text-green-400' : conclusao >= 50 ? 'text-yellow-300' : 'text-red-400'
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h3 className="text-lg font-bold text-dark-100">{nomeCurtoMarca(m?.nome || '')} · {sel.dia.split('-').reverse().join('/')} · {l.length} stories</h3>
              <div className="flex flex-wrap gap-4 text-sm">
                <span className={corConclusao}>Conclusão: <b>{conclusao === null ? '—' : `${conclusao}%`}</b></span>
                <span className="text-dark-300">Alcance do 1º: <b>{fmtN(primeiro)}</b></span>
                <span className="text-dark-300">Respostas: <b>{fmtN(soma('respostas'))}</b></span>
                <span className="text-dark-300">Cliques no link: <b>{fmtN(soma('cliquesLink'))}</b></span>
                <span className="text-dark-300">Visitas ao perfil: <b>{fmtN(soma('visitasPerfil'))}</b></span>
              </div>
            </div>
            {l.length < 4 && <p className="text-xs text-yellow-300">Sequência curta: os 3 primeiros stories são onde mais gente sai. De 4 a 9 por dia o público fica mais.</p>}
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>
              {l.map((s, i) => (
                <div key={s.id} className={`rounded-xl border bg-dark-800 overflow-hidden ${piorSaida?.id === s.id && taxaSaida(s) > 0 ? 'border-red-500' : 'border-dark-700'}`}>
                  <a href={s.permalink || s.miniatura || '#'} target="_blank" rel="noopener noreferrer" className="block relative bg-black aspect-[9/16]">
                    {s.miniatura ? <img src={s.miniatura} alt="" loading="lazy" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-dark-500 text-xs">sem miniatura</div>}
                    <span className="absolute top-1 left-1 text-[10px] px-1.5 py-0.5 rounded bg-black/70 text-white">{i + 1}º · {hora(s.publicadoEm)}{s.mediaType === 'VIDEO' ? ' · vídeo' : ''}</span>
                    {piorSaida?.id === s.id && taxaSaida(s) > 0 && <span className="absolute bottom-1 left-1 right-1 text-[10px] px-1.5 py-0.5 rounded bg-red-600 text-white text-center">mais gente saiu aqui</span>}
                  </a>
                  <div className="p-2 text-[11px] text-dark-300 grid grid-cols-2 gap-x-2 gap-y-0.5">
                    <span>👁 {fmtN(s.alcance)}</span>
                    <span title="Saíram dos stories aqui">🚪 {fmtN(s.saidas)}{s.alcance ? ` (${Math.round(taxaSaida(s) * 100)}%)` : ''}</span>
                    <span title="Respostas">💬 {fmtN(s.respostas)}</span>
                    <span title="Cliques no link">🔗 {fmtN(s.cliquesLink)}</span>
                    <span title="Avançaram">⏭ {fmtN(s.avancos)}</span>
                    <span title="Voltaram para ver de novo">⏮ {fmtN(s.voltas)}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-dark-500">Números baixos (menos de 5) o Instagram esconde e aparecem como 0. Os números continuam atualizando enquanto o story está no ar.</p>
          </div>
        )
      })()}
    </div>
  )
}
