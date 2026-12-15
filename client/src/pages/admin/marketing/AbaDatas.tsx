// Datas do ano (João, 2026-12-11): aniversários, tempo de casa, datas
// comemorativas e de função. O João programa, a equipe faz a arte no prazo, e
// no dia o CRM mostra o recado; grupos e redes a equipe posta e marca aqui.
import { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Check, ChevronLeft, ChevronRight, Copy, Download, ImagePlus, Images, Plus, Users, X } from 'lucide-react'
import { trpc } from '../../../lib/trpc'
import type { inferRouterOutputs } from '@trpc/server'
import type { AppRouter } from '@server/router/index'
import { useAuth } from '../../../contexts/AuthContext'
import Button from '../../../components/ui/Button'
import Modal from '../../../components/ui/Modal'
import Select from '../../../components/ui/Select'
import { Input, Textarea } from '../../../components/ui/Input'
import { DIAS, MESES, MESES_LONGO, hojeBR } from './comum'

type RouterOutputs = inferRouterOutputs<AppRouter>
type Item = RouterOutputs['calendarioMkt']['listar']['itens'][number]
type Feriado = RouterOutputs['calendarioMkt']['listar']['feriados'][number]
type Img = { path: string; nome: string }
type Visao = 'calendario' | 'demandas' | 'pessoas'

const TIPOS = {
  aniversario: { icone: '🎂', nome: 'Aniversário', cor: '#ec4899' },
  tempo_casa: { icone: '🏆', nome: 'Tempo de casa', cor: '#eab308' },
  comemorativa: { icone: '🎉', nome: 'Comemorativa', cor: '#3b82f6' },
  funcao: { icone: '👷', nome: 'Função', cor: '#22c55e' },
  outra: { icone: '📌', nome: 'Outra', cor: '#94a3b8' },
} as const
type Tipo = keyof typeof TIPOS
const FERIADO = {
  nacional: { nome: 'Nacional', cls: 'bg-red-600 text-white' },
  municipal: { nome: 'Joinville', cls: 'bg-red-600 text-white' },
  empresa: { nome: 'Empresa parada', cls: 'bg-red-600 text-white' },
  confirmar: { nome: 'Confirmar folga', cls: 'bg-amber-500 text-black' },
} as const

const br = (s: string) => `${s.slice(8)}/${s.slice(5, 7)}`
const brAno = (s: string | null) => (s ? s.split('-').reverse().join('/') : '')
const diaSem = (s: string) => DIAS[new Date(`${s}T12:00:00`).getDay()]
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// Em que pé está, na ordem do que é mais urgente.
function fase(d: Item, hoje: string): { id: 'anotada' | 'descartada' | 'feita' | 'postar' | 'atrasada' | 'fazer' | 'pronta' | 'futura' | 'passou'; nome: string; cls: string } {
  if (d.situacao === 'descartada') return { id: 'descartada', nome: 'Não vamos fazer', cls: 'bg-dark-700 text-dark-400 line-through' }
  if (d.situacao === 'anotada') return { id: 'anotada', nome: 'Anotada', cls: 'bg-dark-700 text-dark-200' }
  const falta = (d.nosGrupos && !d.gruposEm) || (d.nasRedes && !d.redesEm)
  if (d.recadoData <= hoje && !falta && (!d.noCrm || d.recadoEm || d.recadoData < hoje)) return { id: 'feita', nome: 'Feita', cls: 'bg-green-600 text-white' }
  if (d.recadoData <= hoje) {
    if (falta) return { id: 'postar', nome: d.recadoData === hoje ? 'Postar hoje' : 'Faltou postar', cls: 'bg-red-600 text-white' }
    return { id: 'pronta', nome: 'Sai hoje', cls: 'bg-blue-600 text-white' }
  }
  if (d.arteEm) return { id: 'pronta', nome: 'Arte pronta', cls: 'bg-blue-600 text-white' }
  if (d.prontaAte < hoje) return { id: 'atrasada', nome: 'Arte atrasada', cls: 'bg-red-600 text-white' }
  if (d.comecar <= hoje) return { id: 'fazer', nome: 'Fazer agora', cls: 'bg-amber-500 text-black' }
  return { id: 'futura', nome: 'Programada', cls: 'bg-violet-600 text-white' }
}

async function subirFoto(file: File): Promise<Img> {
  const form = new FormData()
  form.append('file', file)
  const r = await fetch('/upload/recado-imagem', { method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('odin_token')}` }, body: form })
  const j = await r.json().catch(() => null)
  if (!r.ok || !j?.path) throw new Error(j?.error ?? 'Não deu para enviar a foto (máximo 15 MB).')
  return { path: j.path, nome: String(j.nome).slice(0, 200) }
}

export default function AbaDatas() {
  const { user } = useAuth()
  const superAdmin = !!(user as { superAdmin?: boolean } | null)?.superAdmin
  // Programar é função do marketing e do RH também (João, 2026-12-15): quem
  // abre esta tela programa. Colaboradores (nascimento com ano): RH e direção.
  const programa = true
  const hoje = hojeBR()
  // O calendário nasceu pra 2027: em dezembro de 2026 já abre em janeiro.
  const [mes, setMes] = useState(() => (hoje < '2027-01-01' ? '2027-01' : hoje.slice(0, 7)))
  const ano = Number(mes.slice(0, 4))
  const [visao, setVisao] = useState<Visao>('calendario')
  const [tipos, setTipos] = useState<Set<Tipo>>(new Set())
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [aberta, setAberta] = useState<number | null>(null)
  const [programando, setProgramando] = useState<number[] | null>(null)
  const [nova, setNova] = useState(false)
  const [fotos, setFotos] = useState(false)
  const [verDesc, setVerDesc] = useState(false)

  const q = trpc.calendarioMkt.listar.useQuery({ ano })
  const todos = useMemo(() => q.data?.itens ?? [], [q.data])
  const itens = useMemo(() => todos.filter((d) => (verDesc || d.situacao !== 'descartada') && (!tipos.size || tipos.has(d.tipo))), [todos, tipos, verDesc])
  const feriados = q.data?.feriados ?? []
  const doMes = itens.filter((d) => d.data.startsWith(mes))
  const item = todos.find((d) => d.id === aberta) ?? null
  const trocarMes = (m: string) => { setMes(m); setSel(new Set()) }
  const andar = (n: number) => {
    const d = new Date(ano, Number(mes.slice(5)) - 1 + n, 1)
    if (d.getFullYear() >= 2026 && d.getFullYear() <= 2040) trocarMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const utils = trpc.useUtils()
  const voltar = trpc.calendarioMkt.voltar.useMutation({ onSuccess: () => { utils.calendarioMkt.listar.invalidate(); setSel(new Set()) }, onError: (e) => toast.error(e.message) })
  const alternar = (id: number) => setSel((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n })
  const anotadasAno = todos.filter((d) => d.situacao === 'anotada').length
  const anotadasMes = doMes.filter((d) => d.situacao === 'anotada')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {([['calendario', 'Calendário'], ['demandas', 'O que fazer'], ...(superAdmin || q.data?.veColaboradores ? [['pessoas', 'Colaboradores']] : [])] as [Visao, string][]).map(([id, nome]) => (
            <button key={id} role="tab" aria-selected={visao === id} onClick={() => setVisao(id)} className={`px-4 py-2 rounded-lg text-sm font-semibold ${visao === id ? 'bg-gold-500 text-dark-900' : 'border border-dark-600 text-dark-300 hover:text-dark-100'}`}>{nome}</button>
          ))}
        </div>
        {visao !== 'pessoas' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => setFotos(true)}><Images size={15} /> Subir várias fotos</Button>
            <Button size="sm" onClick={() => setNova(true)}><Plus size={15} /> Nova data</Button>
          </div>
        )}
      </div>

      {visao === 'pessoas' ? <Pessoas /> : (
        <>
          {programa && anotadasAno > 0 && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-dark-100">
              <b>{anotadasAno} datas anotadas em {ano}</b> esperando você programar. Só você vê as anotadas; a equipe só vê o que você programar.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => andar(-12)} disabled={ano <= 2026} className="p-1.5 rounded-lg text-dark-300 hover:bg-dark-700 disabled:opacity-30" aria-label="Ano anterior"><ChevronLeft size={18} /></button>
            <span className="text-xl font-bold text-dark-100 tabular-nums">{ano}</span>
            <button onClick={() => andar(12)} className="p-1.5 rounded-lg text-dark-300 hover:bg-dark-700" aria-label="Próximo ano"><ChevronRight size={18} /></button>
            <span className="mx-1 h-6 w-px bg-dark-600" />
            {(Object.keys(TIPOS) as Tipo[]).map((t) => {
              const on = tipos.has(t)
              return <button key={t} aria-pressed={on} onClick={() => setTipos((s) => { const n = new Set(s); if (!n.delete(t)) n.add(t); return n })} className={`px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-dark-100 text-dark-900 border-dark-100 font-semibold' : 'border-dark-600 text-dark-300 hover:text-dark-100'}`}>{TIPOS[t].icone} {TIPOS[t].nome}</button>
            })}
            {programa && <label className="ml-1 flex items-center gap-1.5 text-xs text-dark-400"><input type="checkbox" className="accent-gold-500" checked={verDesc} onChange={(e) => setVerDesc(e.target.checked)} /> mostrar as descartadas</label>}
          </div>

          {q.isLoading ? <p className="text-dark-400">Carregando…</p> : q.error ? <p className="text-red-400">{q.error.message}</p> : visao === 'demandas' ? <Demandas itens={itens} hoje={hoje} abrir={setAberta} /> : (
            <>
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">
                {MESES.map((nome, i) => {
                  const m = `${ano}-${String(i + 1).padStart(2, '0')}`
                  const l = itens.filter((d) => d.data.startsWith(m))
                  return (
                    <button key={m} onClick={() => trocarMes(m)} aria-current={m === mes ? 'date' : undefined} className={`rounded-xl border-2 px-2 py-2 text-center ${m === mes ? 'border-gold-500 bg-dark-700' : 'border-dark-700 bg-dark-800 hover:border-dark-500'}`}>
                      <span className="block text-sm font-bold capitalize text-dark-100">{nome}</span>
                      <span className="block text-xs text-dark-400">{l.length} {l.length === 1 ? 'data' : 'datas'}</span>
                      <FeriadosDoMes n={feriados.filter((x) => x.data.startsWith(m)).length} />
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center justify-between gap-2">
                <button onClick={() => andar(-1)} className="p-2 rounded-lg hover:bg-dark-700 text-dark-300" aria-label="Mês anterior"><ChevronLeft /></button>
                <h2 className="text-2xl font-bold text-dark-100 first-letter:uppercase">{MESES_LONGO[Number(mes.slice(5)) - 1]} de {ano}</h2>
                <button onClick={() => andar(1)} className="p-2 rounded-lg hover:bg-dark-700 text-dark-300" aria-label="Próximo mês"><ChevronRight /></button>
              </div>
              <Grade mes={mes} itens={doMes} feriados={feriados} hoje={hoje} abrir={setAberta} />
              <Feriados ano={ano} mes={mes} lista={feriados} ir={trocarMes} />
              <section className="rounded-2xl border border-dark-700 bg-dark-800 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-dark-700">
                  <h3 className="font-bold text-dark-100">Lista do mês ({doMes.length})</h3>
                  {programa && (
                    <div className="flex flex-wrap gap-2">
                      {sel.size === 0 ? (
                        anotadasMes.length > 0 && <Button size="sm" variant="secondary" onClick={() => setSel(new Set(anotadasMes.map((d) => d.id)))}>Selecionar as {anotadasMes.length} anotadas</Button>
                      ) : (
                        <>
                          <Button size="sm" onClick={() => setProgramando([...sel])}>Programar {sel.size}</Button>
                          <Button size="sm" variant="secondary" onClick={() => voltar.mutate({ ids: [...sel], situacao: 'descartada' })}>Não vamos fazer</Button>
                          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Limpar</Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
                {doMes.length === 0 && <p className="px-4 py-6 text-sm text-dark-400">Nenhuma data neste mês{tipos.size ? ' com esse filtro' : programa ? '' : ' programada ainda'}.</p>}
                {doMes.map((d) => <Linha key={d.id} d={d} hoje={hoje} abrir={() => setAberta(d.id)} marcado={programa ? sel.has(d.id) : undefined} alternar={() => alternar(d.id)} />)}
              </section>
            </>
          )}
        </>
      )}

      {item && <DataModal key={item.id} d={item} hoje={hoje} programa={programa} onClose={() => setAberta(null)} programar={() => setProgramando([item.id])} />}
      {programando && <ProgramarModal ids={programando} itens={todos} onClose={() => setProgramando(null)} feito={() => { setProgramando(null); setSel(new Set()) }} />}
      {nova && <NovaModal mes={mes} programa={programa} onClose={() => setNova(false)} />}
      {fotos && <FotosModal itens={todos.filter((d) => d.situacao !== 'descartada')} onClose={() => setFotos(false)} />}
    </div>
  )
}

function FeriadosDoMes({ n }: { n: number }) {
  return <span className={`block text-xs font-semibold ${n ? 'text-red-400' : 'invisible'}`}>{n} {n === 1 ? 'feriado' : 'feriados'}</span>
}

// O que o dia da semana do feriado muda na prática.
function quando(f: Feriado) {
  const dow = new Date(`${f.data}T12:00:00`).getDay()
  if (f.tipo === 'empresa') return ''
  if (dow === 0 || dow === 6) return 'cai no fim de semana'
  if (dow === 1 || dow === 5) return f.nome.includes('Carnaval') ? '' : 'fim de semana prolongado'
  if (f.nome.includes('Carnaval') || f.nome.includes('Cinzas')) return ''
  return dow === 2 ? 'dá para emendar a segunda' : dow === 4 ? 'dá para emendar a sexta' : 'no meio da semana'
}

function Feriados({ ano, mes, lista, ir }: { ano: number; mes: string; lista: Feriado[]; ir: (m: string) => void }) {
  const [tudo, setTudo] = useState(false)
  const l = tudo ? lista : lista.filter((f) => f.data.startsWith(mes))
  return (
    <section className="rounded-2xl border border-dark-700 bg-dark-800 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h3 className="font-bold text-dark-100">Feriados {tudo ? `de ${ano}` : 'do mês'} ({l.length})</h3>
        <Button size="sm" variant="secondary" onClick={() => setTudo(!tudo)}>{tudo ? 'Ver só este mês' : 'Ver o ano todo'}</Button>
      </div>
      {l.length === 0 && <p className="px-4 pb-4 text-sm text-dark-400">Nenhum feriado neste mês.</p>}
      {l.map((f) => (
        <button key={f.data} onClick={() => ir(f.data.slice(0, 7))} className="flex w-full items-center gap-3 px-4 py-2 border-t border-dark-700 text-left hover:bg-dark-700/50">
          <span className="shrink-0 w-12 text-center"><b className="block leading-none text-dark-100 tabular-nums">{br(f.data)}</b><span className="text-[11px] text-dark-400">{diaSem(f.data)}</span></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold text-dark-100">{f.nome}</span>{quando(f) && <span className="block text-xs text-dark-400">{quando(f)}</span>}</span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${FERIADO[f.tipo].cls}`}>{FERIADO[f.tipo].nome}</span>
        </button>
      ))}
    </section>
  )
}

function Grade({ mes, itens, feriados, hoje, abrir }: { mes: string; itens: Item[]; feriados: Feriado[]; hoje: string; abrir: (id: number) => void }) {
  const [y, m] = mes.split('-').map(Number)
  const vazios = new Date(y, m - 1, 1).getDay()
  const total = new Date(y, m, 0).getDate()
  return (
    <div className="hidden md:block rounded-2xl border border-dark-700 overflow-hidden">
      <div className="grid grid-cols-7 bg-dark-700">{DIAS.map((d) => <div key={d} className="px-2 py-2 text-xs font-semibold uppercase text-dark-300 text-center">{d}</div>)}</div>
      <div className="grid grid-cols-7 gap-px bg-dark-700">
        {Array.from({ length: vazios }, (_, i) => <div key={`v${i}`} className="bg-dark-900" />)}
        {Array.from({ length: total }, (_, i) => {
          const dia = `${mes}-${String(i + 1).padStart(2, '0')}`
          const fer = feriados.find((f) => f.data === dia)
          return (
            <div key={dia} className={`min-h-24 p-1.5 space-y-1 min-w-0 bg-dark-800 ${!fer ? '' : fer.tipo === 'confirmar' ? 'ring-2 ring-inset ring-amber-500/70' : 'ring-2 ring-inset ring-red-600/80'}`}>
              <span className={`inline-flex items-center justify-center text-xs font-semibold w-6 h-6 rounded-full ${dia === hoje ? 'bg-gold-500 text-dark-900' : 'text-dark-300'}`}>{i + 1}</span>
              {fer && <span className={`block rounded px-1.5 py-0.5 text-[11px] font-bold leading-tight ${FERIADO[fer.tipo].cls}`}>{fer.tipo === 'confirmar' ? 'Confirmar folga' : fer.tipo === 'empresa' ? '' : 'Feriado'}{fer.tipo === 'empresa' ? fer.nome : `: ${fer.nome}`}</span>}
              {itens.filter((d) => d.data === dia).map((d) => {
                const f = fase(d, hoje)
                return (
                  <button key={d.id} onClick={() => abrir(d.id)} title={`${d.titulo} · ${f.nome}`} style={{ borderLeftColor: TIPOS[d.tipo].cor }} className={`block w-full text-left text-xs leading-tight rounded-md border-l-4 bg-dark-700 px-1.5 py-1 hover:bg-dark-600 ${d.situacao === 'programada' ? 'text-dark-100 font-semibold' : 'text-dark-300'}`}>
                    {TIPOS[d.tipo].icone} {d.colaboradorId ? d.titulo.split(' — ').reverse().join(' · ') : d.titulo}
                    {(f.id === 'atrasada' || f.id === 'postar') && <span className="ml-1 text-red-400">●</span>}
                    {d.imagens.length > 0 && ' 🖼️'}
                  </button>
                )
              })}
            </div>
          )
        })}
        {Array.from({ length: (7 - ((vazios + total) % 7)) % 7 }, (_, i) => <div key={`f${i}`} className="bg-dark-900" />)}
      </div>
    </div>
  )
}

function Linha({ d, hoje, abrir, marcado, alternar }: { d: Item; hoje: string; abrir: () => void; marcado?: boolean; alternar?: () => void }) {
  const f = fase(d, hoje)
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 border-t border-dark-700 first:border-t-0 hover:bg-dark-700/50">
      {marcado !== undefined && <input type="checkbox" aria-label={`Selecionar ${d.titulo}`} className="accent-gold-500 w-4 h-4 shrink-0" checked={marcado} onChange={alternar} disabled={!!d.recadoId} />}
      <button onClick={abrir} className="flex flex-1 min-w-0 items-center gap-3 text-left">
        <span className="shrink-0 w-12 text-center"><b className="block text-lg leading-none text-dark-100 tabular-nums">{br(d.data)}</b><span className="text-[11px] text-dark-400">{diaSem(d.data)}</span></span>
        {d.imagens[0] ? <img src={d.imagens[0].path} alt="" className="shrink-0 w-10 h-10 rounded-lg object-cover" /> : <span className="shrink-0 w-10 h-10 rounded-lg bg-dark-700 flex items-center justify-center text-xl">{TIPOS[d.tipo].icone}</span>}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-dark-100 truncate">{d.titulo}</span>
          <span className="block text-xs text-dark-400 truncate">{[d.cargo || d.publico, d.empresa, d.responsavel && `👤 ${d.responsavel}`, d.situacao === 'programada' && !d.arteEm && `arte até ${br(d.prontaAte)}`].filter(Boolean).join(' · ') || TIPOS[d.tipo].nome}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${f.cls}`}>{f.nome}</span>
      </button>
    </div>
  )
}

function Demandas({ itens, hoje, abrir }: { itens: Item[]; hoje: string; abrir: (id: number) => void }) {
  const [soMeus, setSoMeus] = useState(false)
  const { user } = useAuth()
  const l = itens.filter((d) => d.situacao === 'programada' && (!soMeus || d.responsavelId === user?.id)).map((d) => ({ d, f: fase(d, hoje).id }))
  const grupos: [string, string, string[]][] = [
    ['🔴 Para resolver hoje', 'Arte atrasada ou data que chegou e ainda não foi postada.', ['atrasada', 'postar']],
    ['🟡 Fazer agora', 'Já passou da hora de começar a arte.', ['fazer']],
    ['🔵 Arte pronta', 'Só esperar o dia.', ['pronta']],
    ['🟣 Mais para frente', 'O CRM avisa quando for hora de começar.', ['futura']],
    ['🟢 Feitas', '', ['feita']],
  ]
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm text-dark-200"><input type="checkbox" className="accent-gold-500" checked={soMeus} onChange={(e) => setSoMeus(e.target.checked)} /> Só as minhas</label>
      {l.length === 0 && <p className="rounded-xl border border-dashed border-dark-600 p-6 text-sm text-dark-400">Nenhuma data programada {soMeus ? 'para você ' : ''}ainda.</p>}
      {grupos.map(([nome, sub, fs]) => {
        const g = l.filter((x) => fs.includes(x.f))
        if (!g.length) return null
        return (
          <section key={nome} className="rounded-2xl border border-dark-700 bg-dark-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-dark-700"><h3 className="font-bold text-dark-100">{nome} ({g.length})</h3>{sub && <p className="text-xs text-dark-400">{sub}</p>}</div>
            {g.map(({ d }) => <Linha key={d.id} d={d} hoje={hoje} abrir={() => abrir(d.id)} />)}
          </section>
        )
      })}
    </div>
  )
}

function DataModal({ d, hoje, programa, onClose, programar }: { d: Item; hoje: string; programa: boolean; onClose: () => void; programar: () => void }) {
  const utils = trpc.useUtils()
  const op = trpc.calendarioMkt.opcoes.useQuery()
  const atualizar = () => utils.calendarioMkt.listar.invalidate()
  const erro = (e: { message: string }) => toast.error(e.message)
  const salvar = trpc.calendarioMkt.salvar.useMutation({ onSuccess: atualizar, onError: erro })
  const marcar = trpc.calendarioMkt.marcar.useMutation({ onSuccess: atualizar, onError: erro })
  const voltar = trpc.calendarioMkt.voltar.useMutation({ onSuccess: () => { atualizar(); onClose() }, onError: erro })
  const [f, setF] = useState({ titulo: d.titulo, data: d.data, recadoData: d.recadoData, recadoTitulo: d.recadoTitulo, recadoTexto: d.recadoTexto, legenda: d.legenda, obs: d.obs, antecedencia: String(d.antecedencia), responsavelId: d.responsavelId ? String(d.responsavelId) : '', noCrm: d.noCrm, nosGrupos: d.nosGrupos, nasRedes: d.nasRedes, alvo: d.alvo })
  const [ver, setVer] = useState(false)
  const [subindo, setSubindo] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const fa = fase(d, hoje)
  const saiu = !!d.recadoId

  async function enviarFotos(files: FileList | null) {
    if (!files?.length) return
    setSubindo(true)
    try {
      const novas: Img[] = []
      for (const x of [...files].slice(0, 10 - d.imagens.length)) novas.push(await subirFoto(x))
      await salvar.mutateAsync({ id: d.id, imagens: [...d.imagens, ...novas] })
      toast.success('Foto guardada')
    } catch (e) { toast.error((e as Error).message) } finally { setSubindo(false); if (input.current) input.current.value = '' }
  }
  function gravar() {
    const ant = Number(f.antecedencia)
    if (!Number.isInteger(ant) || ant < 2 || ant > 120) return toast.error('Escolha de 2 a 120 dias antes.')
    if (!f.recadoTitulo.trim()) return toast.error('Escreva o título do recado.')
    const mexeuDia = f.recadoData !== d.recadoData
    salvar.mutate({ id: d.id, titulo: f.titulo, data: f.data, ...(mexeuDia ? { recadoData: f.recadoData } : {}), recadoTitulo: f.recadoTitulo, recadoTexto: f.recadoTexto, legenda: f.legenda, obs: f.obs, antecedencia: ant, responsavelId: f.responsavelId ? Number(f.responsavelId) : null, noCrm: f.noCrm, nosGrupos: f.nosGrupos, nasRedes: f.nasRedes, ...(programa ? { alvo: f.alvo } : {}) }, { onSuccess: () => { toast.success('Salvo'); onClose() } })
  }
  const alvoIds = f.alvo.tipo === 'empresas' ? f.alvo.ids : []
  const canal = (nome: string, k: 'noCrm' | 'nosGrupos' | 'nasRedes', dica: string) => (
    <label className={`flex items-start gap-2 rounded-xl border-2 p-3 ${f[k] ? 'border-gold-500 bg-gold-500/10' : 'border-dark-600'} ${programa && !saiu ? 'cursor-pointer' : ''}`}>
      <input type="checkbox" className="accent-gold-500 mt-1" checked={f[k]} disabled={!programa || saiu} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />
      <span><b className="block text-sm text-dark-100">{nome}</b><span className="text-xs text-dark-400">{dica}</span></span>
    </label>
  )
  const feito = (nome: string, oque: 'arte' | 'grupos' | 'redes', em: string | null, por: string | null) => (
    <button type="button" disabled={marcar.isPending} onClick={() => marcar.mutate({ id: d.id, oque, feito: !em })} className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ${em ? 'bg-green-600 text-white' : 'border border-dark-500 text-dark-200 hover:bg-dark-700'}`}>
      <Check size={16} /> {nome}{em && por ? ` · ${por.split(' ')[0]}` : ''}
    </button>
  )

  return (
    <Modal open onClose={onClose} title={`${TIPOS[d.tipo].icone} ${d.titulo}`} size="xl">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-dark-300">
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${fa.cls}`}>{fa.nome}</span>
          <span>{diaSem(d.data)}, {brAno(d.data)}</span>
          {(d.cargo || d.empresa || d.publico) && <span>· {[d.cargo, d.empresa, d.publico].filter(Boolean).join(' · ')}</span>}
        </div>
        {d.recadoData !== d.data && <p className="text-xs text-dark-400">Cai em dia sem expediente: o recado no CRM aparece {diaSem(d.recadoData)}, {br(d.recadoData)}.</p>}
        {d.situacao === 'anotada' && programa && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/10 border border-amber-500/40 px-4 py-3">
            <span className="text-sm text-dark-100">Anotada: só você está vendo. Não sai nada até programar.</span>
            <div className="flex gap-2"><Button size="sm" onClick={programar}>Programar</Button><Button size="sm" variant="ghost" onClick={() => voltar.mutate({ ids: [d.id], situacao: 'descartada' })}>Não vamos fazer</Button></div>
          </div>
        )}
        {d.situacao === 'programada' && (
          <div className="flex flex-wrap items-center gap-2">
            {feito('Arte pronta', 'arte', d.arteEm, d.artePor)}
            {d.nosGrupos && feito('Postado nos grupos', 'grupos', d.gruposEm, d.gruposPor)}
            {d.nasRedes && feito('Postado nas redes', 'redes', d.redesEm, d.redesPor)}
            {saiu && <span className="rounded-xl bg-green-600 text-white px-4 py-2.5 text-sm font-semibold">✓ Recado no CRM</span>}
            {!d.arteEm && <span className="text-xs text-dark-400">Começar {br(d.comecar)} · pronta até {br(d.prontaAte)}</span>}
          </div>
        )}

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h4 className="font-semibold text-dark-100">Foto / arte</h4>
            <Button size="sm" variant="secondary" loading={subindo} onClick={() => input.current?.click()}><ImagePlus size={15} /> Colocar foto</Button>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => enviarFotos(e.target.files)} />
          </div>
          {d.imagens.length === 0 ? <p className="rounded-xl border border-dashed border-dark-600 p-4 text-sm text-dark-400">Sem foto ainda. Coloque agora e ela já fica programada para o dia.</p> : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {d.imagens.map((im) => (
                <div key={im.path} className="relative rounded-xl overflow-hidden border border-dark-600 bg-dark-900">
                  <img src={im.path} alt={im.nome} className="w-full h-36 object-contain" />
                  <div className="absolute top-1 right-1 flex gap-1">
                    <a href={im.path} download={im.nome} title="Baixar" className="rounded-full bg-white text-black p-1.5 shadow"><Download size={14} /></a>
                    <button type="button" title="Tirar" onClick={() => salvar.mutate({ id: d.id, imagens: d.imagens.filter((x) => x.path !== im.path) })} className="rounded-full bg-white text-black p-1.5 shadow"><X size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <h4 className="font-semibold text-dark-100 mb-2">Onde vai sair</h4>
          <div className="grid sm:grid-cols-3 gap-2">
            {canal('Recado no CRM', 'noCrm', 'Aparece sozinho quando a pessoa abre o CRM no dia.')}
            {canal('Grupos do WhatsApp', 'nosGrupos', 'A equipe posta e marca aqui.')}
            {canal('Redes sociais', 'nasRedes', 'A equipe posta e marca aqui.')}
          </div>
          {programa && f.noCrm && !saiu && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-dark-300">Quem vê no CRM:</span>
              <button type="button" onClick={() => setF({ ...f, alvo: { tipo: 'todas' } })} className={`px-3 py-1 rounded-full border ${f.alvo.tipo === 'todas' ? 'bg-dark-100 text-dark-900 border-dark-100' : 'border-dark-600 text-dark-300'}`}>Todos</button>
              {(op.data?.empresas ?? []).map((e) => {
                const on = alvoIds.includes(e.id)
                return <button type="button" key={e.id} onClick={() => { const ids = on ? alvoIds.filter((x) => x !== e.id) : [...alvoIds, e.id]; setF({ ...f, alvo: ids.length ? { tipo: 'empresas', ids } : { tipo: 'todas' } }) }} className={`px-3 py-1 rounded-full border ${on ? 'bg-dark-100 text-dark-900 border-dark-100' : 'border-dark-600 text-dark-300'}`}>{e.nome}</button>
              })}
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-3">
            <h4 className="font-semibold text-dark-100">Recado no CRM</h4>
            <Input label="Título" value={f.recadoTitulo} maxLength={120} disabled={saiu} onChange={(e) => setF({ ...f, recadoTitulo: e.target.value })} />
            <Textarea label="Mensagem" rows={5} value={f.recadoTexto} disabled={saiu} onChange={(e) => setF({ ...f, recadoTexto: e.target.value })} />
            <Button size="sm" variant="ghost" onClick={() => setVer(!ver)}>{ver ? 'Esconder' : 'Ver como vai aparecer'}</Button>
          </div>
          <div className="space-y-3">
            <h4 className="font-semibold text-dark-100">Texto para grupos e redes</h4>
            <Textarea label="Legenda" rows={8} value={f.legenda} onChange={(e) => setF({ ...f, legenda: e.target.value })} />
            <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(f.legenda).then(() => toast.success('Texto copiado'), () => toast.error('Não deu para copiar'))}><Copy size={14} /> Copiar texto</Button>
          </div>
        </div>
        {ver && (
          <div className="rounded-3xl border-4 border-gold-500 bg-dark-900 p-5 space-y-3">
            <p className="text-sm font-extrabold uppercase tracking-widest text-gold-400">📣 Recado do dia</p>
            <h2 className="text-3xl font-extrabold text-dark-50 break-words">{f.recadoTitulo}</h2>
            <p className="text-lg text-dark-100 whitespace-pre-wrap">{f.recadoTexto}</p>
            {d.imagens.map((im) => <img key={im.path} src={im.path} alt="" className="w-full max-h-96 object-contain rounded-xl" />)}
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {programa && <Select label="Responsável" value={f.responsavelId} onChange={(e) => setF({ ...f, responsavelId: e.target.value })} options={[{ value: '', label: 'Ninguém ainda' }, ...(op.data?.equipe ?? []).map((u) => ({ value: u.id, label: u.name }))]} />}
          <Input label="Começar quantos dias antes" type="number" min={2} max={120} value={f.antecedencia} onChange={(e) => setF({ ...f, antecedencia: e.target.value })} />
          {programa && !saiu && <Input label="Recado aparece no dia" type="date" value={f.recadoData} onChange={(e) => e.target.value && setF({ ...f, recadoData: e.target.value })} />}
          {programa && !d.colaboradorId && !saiu && <Input label="Data" type="date" value={f.data} onChange={(e) => e.target.value && setF({ ...f, data: e.target.value })} />}
        </div>
        {programa && !d.colaboradorId && <Input label="Nome da data" value={f.titulo} maxLength={120} onChange={(e) => setF({ ...f, titulo: e.target.value })} />}
        {d.colaboradorId && <p className="text-xs text-dark-400">A data vem do cadastro da pessoa. Para corrigir, use a aba Colaboradores (RH).</p>}
        <Textarea label="Observação" rows={2} value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} />

        <div className="flex flex-wrap justify-between gap-2 border-t border-dark-700 pt-4">
          <div>{programa && !saiu && d.situacao !== 'anotada' && <Button variant="ghost" size="sm" onClick={() => voltar.mutate({ ids: [d.id], situacao: 'anotada' })}>Voltar para anotada</Button>}</div>
          <div className="flex gap-2"><Button variant="ghost" onClick={onClose}>Fechar</Button><Button loading={salvar.isPending} onClick={gravar}>Salvar</Button></div>
        </div>
      </div>
    </Modal>
  )
}

function ProgramarModal({ ids, itens, onClose, feito }: { ids: number[]; itens: Item[]; onClose: () => void; feito: () => void }) {
  const utils = trpc.useUtils()
  const op = trpc.calendarioMkt.opcoes.useQuery()
  const [resp, setResp] = useState('')
  const [dias, setDias] = useState('')
  const [mudar, setMudar] = useState(false)
  const [c, setC] = useState({ noCrm: true, nosGrupos: true, nasRedes: true })
  const mut = trpc.calendarioMkt.programar.useMutation({ onSuccess: () => { utils.calendarioMkt.listar.invalidate(); toast.success(ids.length === 1 ? 'Programada!' : `${ids.length} datas programadas!`); feito() }, onError: (e) => toast.error(e.message) })
  const l = itens.filter((d) => ids.includes(d.id))
  return (
    <Modal open onClose={onClose} title={ids.length === 1 ? 'Programar para a equipe' : `Programar ${ids.length} datas`} size="md">
      <div className="space-y-4">
        <p className="text-sm text-dark-300 max-h-28 overflow-y-auto">{l.map((d) => `${br(d.data)} ${d.titulo}`).join(' · ')}</p>
        <Select label="Quem do marketing vai fazer" value={resp} onChange={(e) => setResp(e.target.value)} options={[{ value: '', label: 'Definir depois' }, ...(op.data?.equipe ?? []).map((u) => ({ value: u.id, label: u.name }))]} />
        <Input label="Começar quantos dias antes" type="number" min={2} max={120} value={dias} placeholder="Deixe vazio: 7 dias aniversário, 15 a 45 as outras" onChange={(e) => setDias(e.target.value)} />
        <div>
          <p className="text-sm font-medium text-dark-200 mb-1">Onde vai sair</p>
          <div className="flex flex-wrap gap-4 text-sm text-dark-200">
            {([['noCrm', 'CRM'], ['nosGrupos', 'Grupos'], ['nasRedes', 'Redes sociais']] as const).map(([k, n]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" className="accent-gold-500" checked={mudar ? c[k] : l.every((d) => d[k])} onChange={(e) => { setC({ ...(mudar ? c : { noCrm: l.every((d) => d.noCrm), nosGrupos: l.every((d) => d.nosGrupos), nasRedes: l.every((d) => d.nasRedes) }), [k]: e.target.checked }); setMudar(true) }} /> {n}</label>)}
          </div>
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button loading={mut.isPending} onClick={() => { const n = dias ? Number(dias) : undefined; if (n !== undefined && (!Number.isInteger(n) || n < 2 || n > 120)) return toast.error('Escolha de 2 a 120 dias antes.'); mut.mutate({ ids, responsavelId: resp ? Number(resp) : null, antecedencia: n, ...(mudar ? c : {}) }) }}>Programar</Button></div>
      </div>
    </Modal>
  )
}

function NovaModal({ mes, programa, onClose }: { mes: string; programa: boolean; onClose: () => void }) {
  const utils = trpc.useUtils()
  const [f, setF] = useState({ titulo: '', data: `${mes}-01`, tipo: 'outra', obs: '' })
  const mut = trpc.calendarioMkt.criar.useMutation({ onSuccess: () => { utils.calendarioMkt.listar.invalidate(); toast.success(programa ? 'Data anotada' : 'Sugestão enviada. Ela aparece aqui quando a direção programar.'); onClose() }, onError: (e) => toast.error(e.message) })
  return (
    <Modal open onClose={onClose} title="Nova data" size="md">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); mut.mutate({ ...f, tipo: f.tipo as 'outra' }) }}>
        <Input label="O que é" value={f.titulo} maxLength={120} required placeholder="Ex: Aniversário do Grupo Odin" onChange={(e) => setF({ ...f, titulo: e.target.value })} />
        <Input label="Dia" type="date" min="2026-01-01" max="2040-12-31" value={f.data} required onChange={(e) => setF({ ...f, data: e.target.value })} />
        <Select label="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })} options={[{ value: 'outra', label: 'Outra' }, { value: 'comemorativa', label: 'Data comemorativa' }, { value: 'funcao', label: 'Dia de uma função' }]} />
        <Textarea label="Observação" rows={2} value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" loading={mut.isPending}>Anotar</Button></div>
      </form>
    </Modal>
  )
}

// Solta as fotos todas de uma vez: o nome do arquivo diz de quem é.
function FotosModal({ itens, onClose }: { itens: Item[]; onClose: () => void }) {
  const utils = trpc.useUtils()
  const [l, setL] = useState<{ file: File; url: string; id: string }[]>([])
  const [enviando, setEnviando] = useState(0)
  const mut = trpc.calendarioMkt.fotos.useMutation()
  const input = useRef<HTMLInputElement>(null)
  function achar(nome: string) {
    const n = norm(nome.replace(/\.[a-z0-9]+$/i, '')).replace(/[^a-z0-9]+/g, ' ')
    const palavras = new Set(n.split(' '))
    const casa = /\bcasa\b/.test(n)
    const pts = itens.map((d) => {
      const alvo = norm(d.colaboradorId ? d.titulo.split(' — ').pop()! : d.titulo).split(/[^a-z0-9]+/).filter((x) => x.length > 2 && x !== 'dia' && x !== 'dos' && x !== 'das')
      const bate = alvo.filter((x) => palavras.has(x)).length
      if (d.colaboradorId && (d.tipo === 'tempo_casa') !== casa) return { id: d.id, p: 0 }
      return { id: d.id, p: alvo.length ? bate / alvo.length : 0 }
    }).sort((a, b) => b.p - a.p)
    // Só arrisca se for um só e bater tudo; na dúvida a pessoa escolhe.
    return pts[0]?.p === 1 && pts[1]?.p !== 1 ? String(pts[0].id) : ''
  }
  async function salvar() {
    const prontos = l.filter((x) => x.id)
    const ok: { id: number; imagem: Img }[] = []
    try {
      for (const x of prontos) { setEnviando(ok.length + 1); ok.push({ id: Number(x.id), imagem: await subirFoto(x.file) }) }
      await mut.mutateAsync({ itens: ok })
      utils.calendarioMkt.listar.invalidate()
      toast.success(`${ok.length} fotos programadas`)
      onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setEnviando(0) }
  }
  const com = l.filter((x) => x.id).length
  const opcoes = [{ value: '', label: 'Escolha a data…' }, ...itens.map((d) => ({ value: d.id, label: `${br(d.data)} · ${d.titulo}` }))]
  return (
    <Modal open onClose={onClose} title="Subir várias fotos" size="xl">
      <div className="space-y-4">
        <p className="text-sm text-dark-300">Selecione todas de uma vez. Se o arquivo tiver o nome da pessoa ou da data (ex: <b>karinna lopes.jpg</b>, <b>tempo de casa karinna lopes.jpg</b>, <b>natal.png</b>), o CRM já acha o lugar. Confira antes de salvar.</p>
        <Button variant="secondary" onClick={() => input.current?.click()}><ImagePlus size={16} /> Escolher fotos</Button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => { const novos = [...(e.target.files ?? [])].map((file) => ({ file, url: URL.createObjectURL(file), id: achar(file.name) })); setL((v) => [...v, ...novos].slice(0, 200)); e.target.value = '' }} />
        <div className="space-y-2">
          {l.map((x, i) => (
            <div key={x.url} className="flex items-center gap-3 rounded-xl border border-dark-700 p-2">
              <img src={x.url} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />
              <div className="flex-1 min-w-0"><p className="text-xs text-dark-400 truncate">{x.file.name}</p><Select value={x.id} onChange={(e) => setL((v) => v.map((y, k) => (k === i ? { ...y, id: e.target.value } : y)))} options={opcoes} /></div>
              <button type="button" aria-label="Tirar" onClick={() => setL((v) => v.filter((_, k) => k !== i))} className="p-2 text-dark-400 hover:text-dark-100"><X size={16} /></button>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-end gap-3">{l.length > com && <span className="text-sm text-amber-400">{l.length - com} sem data escolhida (não vão)</span>}<Button variant="ghost" onClick={onClose}>Cancelar</Button><Button disabled={!com} loading={enviando > 0} onClick={salvar}>{enviando ? `Enviando ${enviando} de ${com}` : `Salvar ${com || ''} fotos`}</Button></div>
      </div>
    </Modal>
  )
}

type Pessoa = { id?: number; nome: string; apelido: string; empresa: string; cargo: string; setor: string; nascimento: string; admissao: string; ativo: boolean; userId?: number | null }
function Pessoas() {
  const utils = trpc.useUtils()
  const q = trpc.calendarioMkt.colaboradores.useQuery()
  const [busca, setBusca] = useState('')
  const [falta, setFalta] = useState(false)
  const [edit, setEdit] = useState<Pessoa | null>(null)
  const [rel, setRel] = useState<RouterOutputs['calendarioMkt']['importar'] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const tudo = () => { utils.calendarioMkt.invalidate() }
  const erro = (e: { message: string }) => toast.error(e.message)
  const importar = trpc.calendarioMkt.importar.useMutation({ onSuccess: (r) => { setRel(r); tudo() }, onError: erro })
  const salvar = trpc.calendarioMkt.salvarColaborador.useMutation({ onSuccess: () => { tudo(); setEdit(null); toast.success('Salvo. As datas dessa pessoa já foram acertadas.') }, onError: erro })
  const ligar = trpc.calendarioMkt.ligarConta.useMutation({ onSuccess: () => { tudo(); toast.success('Conta ligada') }, onError: erro })
  function arquivo(f?: File) {
    if (!f) return
    const r = new FileReader()
    r.onload = () => importar.mutate({ base64: String(r.result).split(',')[1] })
    r.readAsDataURL(f)
  }
  const lista = (q.data?.lista ?? []).filter((p) => norm(`${p.nome} ${p.apelido} ${p.cargo} ${p.empresa}`).includes(norm(busca)) && (!falta || (p.ativo && (!p.nascimento || !p.admissao))))
  const faltam = (q.data?.lista ?? []).filter((p) => p.ativo && (!p.nascimento || !p.admissao)).length
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button loading={importar.isPending} onClick={() => input.current?.click()}><Users size={16} /> Importar planilha</Button>
        <input ref={input} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { arquivo(e.target.files?.[0]); e.target.value = '' }} />
        <Button variant="secondary" onClick={() => setEdit({ nome: '', apelido: '', empresa: '', cargo: '', setor: '', nascimento: '', admissao: '', ativo: true })}><Plus size={15} /> Nova pessoa</Button>
        <div className="flex-1 min-w-48"><Input placeholder="Buscar nome, cargo ou empresa" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
        {faltam > 0 && <button onClick={() => setFalta(!falta)} className={`rounded-full px-3 py-1.5 text-sm border ${falta ? 'bg-amber-500 text-black border-amber-500' : 'border-amber-500/60 text-amber-400'}`}>{faltam} com data faltando</button>}
      </div>
      {rel && (
        <div className="rounded-xl border border-dark-600 bg-dark-800 p-4 text-sm text-dark-200 space-y-1">
          <div className="flex justify-between gap-2"><b className="text-dark-100">Planilha lida: {rel.total} pessoas ({rel.novos} novas, {rel.atualizados} completadas)</b><button aria-label="Fechar" onClick={() => setRel(null)}><X size={16} /></button></div>
          {rel.avisos.map((a) => <p key={a}>⚠️ {a}</p>)}
          {rel.fora.length > 0 && <p>👋 Estão aqui mas não na planilha (saíram da empresa?): {rel.fora.join(', ')}. Para parar de comemorar, abra a pessoa e desmarque “Trabalha aqui”.</p>}
        </div>
      )}
      {(q.data?.semDados.length ?? 0) > 0 && (
        <details className="rounded-xl border border-dark-700 bg-dark-800 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-dark-100">{q.data!.semDados.length} contas do CRM ainda sem colaborador ligado</summary>
          <p className="text-xs text-dark-400 mt-1">Ligue à pessoa da lista, ou cadastre as datas de quem ainda não está. Contas de setor ou de TV podem ficar assim.</p>
          <div className="mt-2 space-y-1">
            {q.data!.semDados.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-2 py-1.5 border-t border-dark-700 text-sm">
                <span className="flex-1 min-w-40 text-dark-200">{u.name} <span className="text-dark-400">· {u.empresa}</span></span>
                {u.parecidos.map((p) => <Button key={p.id} size="sm" variant="secondary" onClick={() => ligar.mutate({ id: p.id, userId: u.id })}>É {p.nome}</Button>)}
                <Button size="sm" variant="ghost" onClick={() => setEdit({ nome: u.name, apelido: '', empresa: u.empresa, cargo: '', setor: '', nascimento: '', admissao: '', ativo: true, userId: u.id })}>Colocar datas</Button>
              </div>
            ))}
          </div>
        </details>
      )}
      <div className="overflow-x-auto rounded-2xl border border-dark-700 bg-dark-800">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs uppercase text-dark-400">{['Nome', 'Como aparece', 'Nascimento', 'Entrou em', 'Cargo', 'Empresa'].map((t) => <th key={t} className="px-4 py-2 whitespace-nowrap">{t}</th>)}</tr></thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.id} onClick={() => setEdit({ ...p, nascimento: p.nascimento ?? '', admissao: p.admissao ?? '' })} className={`border-t border-dark-700 cursor-pointer hover:bg-dark-700/50 ${p.ativo ? 'text-dark-200' : 'text-dark-500 line-through'}`}>
                <td className="px-4 py-2 font-semibold text-dark-100">{p.nome}{p.contaAtiva === false && p.ativo && <span className="ml-2 text-xs text-amber-400">conta do CRM desligada</span>}</td>
                <td className="px-4 py-2">{p.apelido}</td>
                <td className="px-4 py-2 whitespace-nowrap">{brAno(p.nascimento) || <span className="text-amber-400">falta</span>}</td>
                <td className="px-4 py-2 whitespace-nowrap">{brAno(p.admissao) || <span className="text-amber-400">falta</span>}</td>
                <td className="px-4 py-2">{p.cargo}</td><td className="px-4 py-2">{p.empresa}</td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={6} className="px-4 py-6 text-dark-400">{q.isLoading ? 'Carregando…' : 'Ninguém aqui ainda. Importe a planilha de colaboradores.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? edit.nome : 'Nova pessoa'} size="md">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); salvar.mutate({ id: edit.id, nome: edit.nome, apelido: edit.apelido || undefined, empresa: edit.empresa, cargo: edit.cargo, setor: edit.setor, nascimento: edit.nascimento || null, admissao: edit.admissao || null, ativo: edit.ativo, userId: edit.userId }) }}>
            <Input label="Nome completo" required value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} />
            <Input label="Como aparece no recado" placeholder="Vazio: primeiro e último nome" value={edit.apelido} onChange={(e) => setEdit({ ...edit, apelido: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Nascimento" type="date" value={edit.nascimento} onChange={(e) => setEdit({ ...edit, nascimento: e.target.value })} />
              <Input label="Entrou na empresa em" type="date" value={edit.admissao} onChange={(e) => setEdit({ ...edit, admissao: e.target.value })} />
              <Input label="Cargo" value={edit.cargo} onChange={(e) => setEdit({ ...edit, cargo: e.target.value })} />
              <Input label="Empresa" value={edit.empresa} onChange={(e) => setEdit({ ...edit, empresa: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm text-dark-200"><input type="checkbox" className="accent-gold-500" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} /> Trabalha aqui</label>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button><Button type="submit" loading={salvar.isPending}>Salvar</Button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}
