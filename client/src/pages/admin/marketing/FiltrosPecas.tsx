// Filtros das peças em todo o processo do marketing (Hoje, Quadro, Revisão,
// Calendário): tipo (vídeo/post), origem (da meta da semana ou demanda
// complementar), para onde vai (redes/site/interno) e período. Pedido do João,
// 2026-11-30. Fica salvo no navegador de cada pessoa.
import { useEffect, useState } from 'react'
import { Filter, X } from 'lucide-react'
import { cls, CANAL_SITE, CANAL_INTERNO, vaiParaRede } from './comum'
import type { Peca } from './PecaModal'

export type Filtros = { tipo: 'todos' | 'Vídeo' | 'Post'; origem: 'todas' | 'meta' | 'complementar'; destino: 'todos' | 'rede' | 'site' | 'interno'; de: string; ate: string }
export const FILTROS_VAZIOS: Filtros = { tipo: 'todos', origem: 'todas', destino: 'todos', de: '', ate: '' }
const CHAVE = 'mkt_filtros_pecas'

export function useFiltrosPecas() {
  const [f, setF] = useState<Filtros>(() => {
    try { return { ...FILTROS_VAZIOS, ...JSON.parse(localStorage.getItem(CHAVE) || '{}') } } catch { return FILTROS_VAZIOS }
  })
  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(f)) } catch { /* sem armazenamento */ } }, [f])
  return [f, setF] as const
}

export const filtrosAtivos = (f: Filtros) => f.tipo !== 'todos' || f.origem !== 'todas' || f.destino !== 'todos' || !!f.de || !!f.ate

export function aplicarFiltros<T extends Pick<Peca, 'tipo' | 'origem' | 'canais' | 'data'>>(lista: T[], f: Filtros): T[] {
  return lista.filter((p) => {
    if (f.tipo === 'Vídeo' && p.tipo === 'Post') return false
    if (f.tipo === 'Post' && p.tipo !== 'Post') return false
    if (f.origem === 'complementar' && p.origem !== 'complementar') return false
    if (f.origem === 'meta' && p.origem === 'complementar') return false
    if (f.destino === 'rede' && !vaiParaRede(p)) return false
    if (f.destino === 'site' && (vaiParaRede(p) || !(p.canais || []).includes(CANAL_SITE))) return false
    if (f.destino === 'interno' && (vaiParaRede(p) || !(p.canais || []).includes(CANAL_INTERNO))) return false
    if ((f.de || f.ate) && !p.data) return false
    if (f.de && p.data && p.data < f.de) return false
    if (f.ate && p.data && p.data > f.ate) return false
    return true
  })
}

function Grupo<V extends string>({ valor, opcoes, mudar }: { valor: V; opcoes: [V, string][]; mudar: (v: V) => void }) {
  return (
    <div className="flex rounded-lg border border-dark-600 overflow-hidden">
      {opcoes.map(([v, rot]) => (
        <button key={v} onClick={() => mudar(v)} className={`px-2.5 py-1 text-xs ${valor === v ? 'bg-dark-100 text-dark-900 font-semibold' : 'text-dark-300 hover:text-dark-100'}`}>{rot}</button>
      ))}
    </div>
  )
}

export default function FiltrosPecas({ f, setF, total, mostrando }: { f: Filtros; setF: (f: Filtros) => void; total: number; mostrando: number }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dark-700 bg-dark-800/60 px-3 py-2">
      <span className="flex items-center gap-1 text-xs text-dark-400"><Filter className="w-3.5 h-3.5" />Filtrar</span>
      <Grupo valor={f.tipo} mudar={(tipo) => setF({ ...f, tipo })} opcoes={[['todos', 'Tudo'], ['Vídeo', 'Vídeos'], ['Post', 'Posts']]} />
      <Grupo valor={f.origem} mudar={(origem) => setF({ ...f, origem })} opcoes={[['todas', 'Todas'], ['meta', 'Da meta'], ['complementar', 'Complementares']]} />
      <Grupo valor={f.destino} mudar={(destino) => setF({ ...f, destino })} opcoes={[['todos', 'Qualquer destino'], ['rede', 'Redes'], ['site', 'Site'], ['interno', 'Interno']]} />
      <span className="flex items-center gap-1 text-xs text-dark-400">de <input type="date" className={cls.input + ' !w-36 !py-1'} value={f.de} onChange={(e) => setF({ ...f, de: e.target.value })} /> até <input type="date" className={cls.input + ' !w-36 !py-1'} value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} /></span>
      {filtrosAtivos(f) && (
        <>
          <span className="text-xs text-gold-300">{mostrando} de {total} peças</span>
          <button onClick={() => setF(FILTROS_VAZIOS)} className="flex items-center gap-1 text-xs text-dark-300 hover:text-dark-100"><X className="w-3.5 h-3.5" />limpar</button>
        </>
      )}
    </div>
  )
}
