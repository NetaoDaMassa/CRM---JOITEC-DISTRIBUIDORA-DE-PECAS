// Quadro por etapa (estilo Trello/ClickUp): arrasta a peça entre as etapas,
// mostra responsável, prazo (data de postar), atrasadas em vermelho e peças
// paradas. Também cria as peças da semana e as demandas complementares.
// Etapas (João, 2026-11-23): Ideia → Roteiro → Aprovação do roteiro →
// Produção → Aprovação final → Agendado na mLabs (exige o vídeo/arte anexado).
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { trpc } from '../../../lib/trpc'
import { useAuth } from '../../../contexts/AuthContext'
import Button from '../../../components/ui/Button'
import Modal from '../../../components/ui/Modal'
import { STATUS, atrasada, cls, dataHora, diaLabel, diasParada, hojeBR, iniciais, nomeCurtoMarca, semanasDoMes, faixaSemana, tempoDesde, visualMarca } from './comum'
import type { Peca } from './PecaModal'
import { PreviaAnexo } from './Anexos'
import type { Anexo } from './comum'

// Prévia do que foi construído no fim do processo (João, 2026-11-30): o último
// vídeo/imagem anexado aparece no próprio cartão; clicando abre em tamanho grande.
const ETAPAS_COM_PREVIA = ['Aprovação final', 'Agendado na mLabs']
const midiaFinal = (p: Peca): Anexo | undefined => [...(p.anexos || [])].reverse().find((a) => a.tipo.startsWith('video/') || a.tipo.startsWith('image/'))
function Miniatura({ a, abrir }: { a: Anexo; abrir: () => void }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); abrir() }} className="relative block w-full rounded-md overflow-hidden bg-black group" title="Ver prévia">
      {a.tipo.startsWith('video/')
        ? <video src={`${a.path}#t=0.5`} muted playsInline preload="metadata" className="w-full h-32 object-cover pointer-events-none" />
        : <img src={a.path} alt={a.nome} loading="lazy" className="w-full h-32 object-cover" />}
      <span className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/40 text-white text-xs font-semibold">{a.tipo.startsWith('video/') ? '▶ ver vídeo' : '🔍 ver arte'}</span>
    </button>
  )
}

type Marca = { empresaId: number; nome: string }

/** Logo da marca numa etiqueta branca (os logos são azuis, somem no fundo escuro). Sem logo: sigla colorida. */
export function LogoMarca({ empresaId, nome }: { empresaId: number; nome: string }) {
  const v = visualMarca(empresaId)
  return v.logo
    ? <span className="inline-flex items-center bg-white rounded px-1 h-5 shrink-0" title={nome}><img src={v.logo} alt={nome} className="h-4 w-auto max-w-[56px] object-contain" /></span>
    : <span className={`inline-flex items-center justify-center h-5 px-1.5 rounded text-[10px] font-bold bg-dark-700 ${v.texto}`} title={nome}>{v.sigla}</span>
}
const DICA_COL: Record<string, string> = { Ideia: 'só a pauta', Roteiro: 'escrevendo', 'Aprovação do roteiro': 'esperando revisor', Produção: 'gravar, editar e anexar', 'Aprovação final': 'vídeo/arte pronto', 'Agendado na mLabs': 'pronto' }

// Nova peça pelo Quadro (João, 2026-11-30):
//  - normal: vídeo/post padrão — conta na meta e passa pela aprovação do roteiro;
//  - complementar: fora do plano (story, feedback, evento) — não conta na meta e
//    não passa pela aprovação do roteiro.
function NovaComplementar({ open, marcas, marcaPadrao, onClose, complementar: compInicial = true }: { open: boolean; marcas: Marca[]; marcaPadrao: number; onClose: () => void; complementar?: boolean }) {
  const [complementar, setComplementar] = useState(compInicial)
  const utils = trpc.useUtils()
  const equipe = trpc.marketingFluxo.equipe.useQuery()
  const [f, setF] = useState({ empresaId: marcaPadrao || marcas[0]?.empresaId || 4, tipo: 'Vídeo' as 'Vídeo' | 'Post', titulo: '', data: hojeBR(), responsavelId: null as number | null, obs: '', status: (compInicial ? 'Produção' : 'Roteiro') as (typeof STATUS)[number] })
  const criar = trpc.marketingFluxo.criarComplementar.useMutation({ onSuccess: () => { utils.marketingModulo.pecas.invalidate(); toast.success(complementar ? 'Demanda complementar criada' : 'Peça criada'); onClose() }, onError: (e) => toast.error(e.message) })
  const etapasPermitidas = complementar ? STATUS.slice(0, 4) : STATUS.slice(0, 2)
  const mudarModo = (c: boolean) => { setComplementar(c); if (!c && !['Ideia', 'Roteiro'].includes(f.status)) setF((o) => ({ ...o, status: 'Roteiro' })) }
  const campo = (rot: string, el: React.ReactNode) => <label className="block space-y-1"><span className={cls.rotulo}>{rot}</span>{el}</label>
  return (
    <Modal open={open} onClose={onClose} title={complementar ? 'Nova demanda complementar' : 'Nova peça (vídeo ou post normal)'} size="lg">
      <div className="space-y-3">
        <div className="flex rounded-lg border border-dark-600 overflow-hidden w-fit">
          <button onClick={() => mudarModo(false)} className={`px-3 py-1.5 text-sm ${!complementar ? 'bg-dark-100 text-dark-900 font-semibold' : 'text-dark-300'}`}>Normal (conta na meta)</button>
          <button onClick={() => mudarModo(true)} className={`px-3 py-1.5 text-sm ${complementar ? 'bg-dark-100 text-dark-900 font-semibold' : 'text-dark-300'}`}>Complementar</button>
        </div>
        {!complementar && <p className="text-sm text-dark-400">Vídeo ou post padrão da marca: <b>conta na meta da semana</b> e segue o caminho completo (roteiro → aprovação do roteiro → produção → aprovação final).</p>}
        {complementar && <p className="text-sm text-dark-400">Para o que está fora do plano do mês: story, post de feedback de cliente, vídeo de evento, arte avulsa. Não conta na meta de 3 vídeos + 2 posts e não passa pela aprovação do roteiro — mas também precisa do anexo e da aprovação final para ir para Agendado.</p>}
        {campo('O que é', <input className={cls.input} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Ex.: Story da feira, post de feedback da Metalúrgica X" />)}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {campo('Marca', <select className={cls.input} value={f.empresaId} onChange={(e) => setF({ ...f, empresaId: Number(e.target.value) })}>{marcas.map((m) => <option key={m.empresaId} value={m.empresaId}>{nomeCurtoMarca(m.nome)}</option>)}</select>)}
          {campo('Tipo', <select className={cls.input} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as 'Vídeo' | 'Post' })}><option>Vídeo</option><option>Post</option></select>)}
          {campo('Data', <input type="date" className={cls.input} value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />)}
          {campo('Começa em', <select className={cls.input} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as (typeof STATUS)[number] })}>{etapasPermitidas.map((s) => <option key={s}>{s}</option>)}</select>)}
        </div>
        {campo('Responsável', <select className={cls.input} value={f.responsavelId ?? ''} onChange={(e) => setF({ ...f, responsavelId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{(equipe.data || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>)}
        {campo('Detalhes', <textarea rows={3} className={cls.input} value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} />)}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={() => criar.mutate({ ...f, complementar })} loading={criar.isPending}>Criar</Button></div>
      </div>
    </Modal>
  )
}

export default function AbaQuadro({ mes, marcas, pecas, abrirPeca }: { mes: string; marcas: Marca[]; pecas: Peca[]; abrirPeca: (p: Peca) => void }) {
  const { user } = useAuth()
  const utils = trpc.useUtils()
  const [fMarca, setFMarca] = useState<number | 0>(0)
  const [fResp, setFResp] = useState<'todos' | 'meus' | 'sem'>('todos')
  const [fSemana, setFSemana] = useState(0)
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [novaComp, setNovaComp] = useState<false | 'normal' | 'complementar'>(false)
  const [previa, setPrevia] = useState<Peca | null>(null)
  // "Organizar por marca" (João, 2026-11-30): uma faixa por empresa, com as
  // mesmas etapas lado a lado — dá para ver tudo de cada marca separado.
  // Fica salvo no navegador.
  const [porMarca, setPorMarca] = useState(() => { try { return localStorage.getItem('mkt_quadro_por_marca') === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem('mkt_quadro_por_marca', porMarca ? '1' : '0') } catch { /* sem armazenamento */ } }, [porMarca])
  const [fechadas, setFechadas] = useState<Set<number>>(new Set())
  const equipe = trpc.marketingFluxo.equipe.useQuery()
  const auto = trpc.marketingFluxo.autoSemana.useQuery()
  const salvarAuto = trpc.marketingFluxo.salvarAutoSemana.useMutation({ onSuccess: () => utils.marketingFluxo.autoSemana.invalidate() })
  const retornos = trpc.marketingFluxo.ultimosRetornos.useQuery({ pecaIds: pecas.map((p) => p.id) }, { enabled: pecas.length > 0 })
  const mover = trpc.marketingModulo.salvarPeca.useMutation({ onSuccess: () => utils.marketingModulo.pecas.invalidate() })
  const gerar = trpc.marketingFluxo.gerarSemana.useMutation({
    onSuccess: (r) => {
      utils.marketingModulo.pecas.invalidate(); utils.marketingModulo.planos.invalidate()
      toast.success(r.total ? `${r.total} peças criadas (${r.marcas.filter((m) => m.videos + m.posts).map((m) => `${nomeCurtoMarca(m.nome)}: ${m.videos}V ${m.posts}P`).join(' · ')})` : 'Todas as marcas já têm as peças da semana.', { duration: 8000 })
    },
    onError: (e) => toast.error(e.message),
  })

  const semanas = semanasDoMes(mes)
  const nomeMarca = (id: number) => nomeCurtoMarca(marcas.find((m) => m.empresaId === id)?.nome || '')
  const nomePessoa = (id?: number | null) => equipe.data?.find((u) => u.id === id)?.name || ''
  const lista = useMemo(() => {
    let l = pecas
    if (fMarca) l = l.filter((p) => p.empresaId === fMarca)
    if (fResp === 'meus') l = l.filter((p) => p.responsavelId === user?.id)
    if (fResp === 'sem') l = l.filter((p) => !p.responsavelId)
    if (fSemana) { const [a, b] = faixaSemana(mes, semanas[fSemana - 1]); l = l.filter((p) => p.data && p.data >= a && p.data <= b) }
    return [...l].sort((a, b) => (a.data || '9').localeCompare(b.data || '9'))
  }, [pecas, fMarca, fResp, fSemana, user?.id])

  // Carga da semana atual por pessoa (peças ainda não agendadas).
  const carga = useMemo(() => {
    const h = hojeBR()
    const w = semanas.find((s) => { const [a, b] = faixaSemana(mes, s); return h >= a && h <= b })
    if (!w) return []
    const [a, b] = faixaSemana(mes, w)
    const abertas = pecas.filter((p) => p.data && p.data >= a && p.data <= b && p.status !== 'Agendado na mLabs')
    const m = new Map<string, number>()
    abertas.forEach((p) => { const k = nomePessoa(p.responsavelId) || 'Sem responsável'; m.set(k, (m.get(k) || 0) + 1) })
    return [...m.entries()].sort((x, y) => y[1] - x[1])
  }, [pecas, equipe.data])

  const gruposMarca = useMemo(() => {
    const ordem = [...marcas.map((m) => m.empresaId), ...lista.map((p) => p.empresaId)]
    return [...new Set(ordem)].map((id) => ({ m: marcas.find((x) => x.empresaId === id) || { empresaId: id, nome: nomeMarca(id) || `Empresa ${id}` }, cards: lista.filter((p) => p.empresaId === id) })).filter((g) => g.cards.length > 0)
  }, [lista, marcas])

  function quadro(cards: Peca[]) {
    return (
          <div className="flex gap-3 overflow-x-auto pb-3">
            {STATUS.map((st) => {
              const col = cards.filter((p) => (p.status || 'Ideia') === st)
              return (
                <div key={st} className={`min-w-[250px] w-[250px] flex-shrink-0 rounded-xl border ${arrastando ? 'border-dashed border-dark-500' : 'border-dark-700'} bg-dark-900/40`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); setArrastando(null); const p = pecas.find((x) => x.id === id); if (p && p.status !== st) mover.mutate({ id, status: st }, { onError: (err) => toast.error(err.message, { duration: 8000 }) }) }}>
                  <div className="px-3 py-2 border-b border-dark-700"><div className="flex justify-between text-sm"><b className="text-dark-100">{st}</b><span className="text-dark-400">{col.length}</span></div><div className="text-[11px] text-dark-500">{DICA_COL[st]}</div></div>
                  <div className={`p-2 space-y-2 ${porMarca ? "min-h-[56px]" : "min-h-[120px]"}`}>
                    {col.map((p) => {
                      const atr = atrasada(p)
                      const par = diasParada(p)
                      const ret = retornos.data?.[p.id]
                      const resp = nomePessoa(p.responsavelId)
                      const feitos = (p.checklist || []).filter((c) => c.ok).length
                      return (
                        <div key={p.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', p.id); setArrastando(p.id) }} onDragEnd={() => setArrastando(null)} onClick={() => abrirPeca(p)}
                          className={`cursor-pointer rounded-lg p-2.5 space-y-1.5 border border-l-4 bg-dark-800 hover:border-dark-500 ${visualMarca(p.empresaId).borda} ${visualMarca(p.empresaId).fundo} ${atr ? 'border-red-600' : 'border-dark-700'}`}>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-dark-400"><span className="flex items-center gap-1.5 min-w-0"><LogoMarca empresaId={p.empresaId} nome={nomeMarca(p.empresaId)} /><span className={`truncate font-semibold ${visualMarca(p.empresaId).texto}`}>{nomeMarca(p.empresaId)}</span><span>· {p.tipo}</span></span><span className={`shrink-0 ${atr ? 'text-red-400 font-semibold' : ''}`}>{diaLabel(p.data)}</span></div>
                          <div className="text-sm font-semibold text-dark-100 leading-snug">{p.titulo || 'Sem título'}</div>
                          {ETAPAS_COM_PREVIA.includes(p.status) && midiaFinal(p) && <Miniatura a={midiaFinal(p)!} abrir={() => setPrevia(p)} />}
                          {p.roteiroAprovadoEm && p.status === 'Produção' && <div className="text-[11px] font-semibold px-2 py-0.5 rounded bg-green-900/50 text-green-200 inline-block">✅ Liberado para gravação</div>}
                          {p.finalAprovadoEm && p.status === 'Aprovação final' && <div className="text-[11px] font-semibold px-2 py-0.5 rounded bg-green-900/50 text-green-200 inline-block">✅ Aprovado — agendar na mLabs</div>}
                          {p.etapaDesde && <div className="text-[11px] text-dark-400" title={p.etapaDesdeEstimado ? 'Data aproximada: peça criada antes do registro de etapas' : 'Quando a peça entrou nesta etapa'}>nesta etapa desde {p.etapaDesdeEstimado ? '≈ ' : ''}{dataHora(p.etapaDesde)} · {tempoDesde(p.etapaDesde)}</div>}
                          {p.status === 'Produção' && !(p.anexos || []).length && <div className="text-[11px] text-orange-300">falta anexar o {p.tipo === 'Post' ? 'post' : 'vídeo'}</div>}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {resp ? <span title={resp} className="w-6 h-6 rounded-full bg-gold-900/50 text-gold-200 flex items-center justify-center font-bold">{iniciais(resp)}</span> : <span className="text-dark-500">sem responsável</span>}
                            {(p.checklist || []).length > 0 && <span className="text-dark-300">☑ {feitos}/{p.checklist!.length}</span>}
                            {atr && <span className="text-red-400 font-semibold">atrasada</span>}
                            {!atr && par >= 3 && <span className="text-orange-300">parada {par}d</span>}
                            {ret?.tipo === 'ajuste' && ['Roteiro', 'Produção'].includes(p.status) && <span className="text-yellow-300" title={ret.texto}>ajuste pedido</span>}
                            {p.origem === 'complementar' && <span className="px-1.5 py-0.5 rounded bg-purple-900/50 text-purple-200">complementar</span>}
                            {(p.anexos || []).length > 0 && <span className="text-dark-300" title={(p.anexos || []).map((a) => a.nome).join(', ')}>📎 {(p.anexos || []).length}</span>}
                            {p.origem === 'auto' && p.titulo.includes('pauta a definir') && <span className="text-dark-500">automática</span>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
    )
  }

  const atrasadas = lista.filter(atrasada).length
  const paradas = lista.filter((p) => diasParada(p) >= 3).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[{ empresaId: 0, nome: 'Todas' }, ...marcas].map((m) => (
            <button key={m.empresaId} onClick={() => setFMarca(m.empresaId)} className={`px-3 py-1 rounded-full text-xs border ${fMarca === m.empresaId ? 'bg-dark-100 text-dark-900 border-dark-100 font-semibold' : 'border-dark-600 text-dark-300'}`}>{nomeCurtoMarca(m.nome)}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className={cls.input + ' w-auto'} value={fSemana} onChange={(e) => setFSemana(Number(e.target.value))}><option value={0}>Mês inteiro</option>{semanas.map((s) => <option key={s.n} value={s.n}>Semana {s.n} ({s.ini}–{s.fim})</option>)}</select>
          <select className={cls.input + ' w-auto'} value={fResp} onChange={(e) => setFResp(e.target.value as any)}><option value="todos">Todos</option><option value="meus">Só as minhas</option><option value="sem">Sem responsável</option></select>
          <Button size="sm" variant={porMarca ? 'primary' : 'secondary'} onClick={() => setPorMarca(!porMarca)} title="Mostra uma faixa para cada empresa, com as etapas lado a lado">{porMarca ? '✓ Organizado por marca' : '▤ Organizar por marca'}</Button>
          <Button size="sm" variant="secondary" onClick={() => gerar.mutate({ empresaId: fMarca || undefined })} loading={gerar.isPending}>Criar peças da semana</Button>
          <Button size="sm" onClick={() => setNovaComp('normal')}>+ Vídeo / post normal</Button>
          <Button size="sm" variant="secondary" onClick={() => setNovaComp('complementar')}>+ Demanda complementar</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <span className="text-dark-300">{lista.length} peças</span>
        {atrasadas > 0 && <span className="text-red-400 font-semibold">{atrasadas} atrasadas</span>}
        {paradas > 0 && <span className="text-orange-300">{paradas} paradas há 3+ dias</span>}
        {carga.length > 0 && <span className="text-dark-400">Carga desta semana: {carga.map(([n, q]) => <b key={n} className="text-dark-200 mr-2">{n.split(' ')[0]} {q}</b>)}</span>}
        <label className="ml-auto flex items-center gap-2 text-dark-400 cursor-pointer">
          <input type="checkbox" checked={!!auto.data?.ligado} onChange={(e) => salvarAuto.mutate({ ligado: e.target.checked })} />
          Criar sozinho toda segunda às 6h (meta da semana de cada marca)
        </label>
      </div>

      {!porMarca && quadro(lista)}
      {porMarca && (
        <div className="space-y-4">
          {gruposMarca.length === 0 && <p className="text-sm text-dark-400">Nenhuma peça com esses filtros.</p>}
          {gruposMarca.map(({ m, cards }) => {
            const aberta = !fechadas.has(m.empresaId)
            const atrM = cards.filter(atrasada).length
            const agend = cards.filter((p) => p.status === 'Agendado na mLabs').length
            return (
              <section key={m.empresaId} className={`rounded-2xl border border-l-4 border-dark-700 ${visualMarca(m.empresaId).borda} bg-dark-800/40`}>
                <button type="button" onClick={() => setFechadas((f) => { const n = new Set(f); if (n.has(m.empresaId)) n.delete(m.empresaId); else n.add(m.empresaId); return n })}
                  className="w-full flex flex-wrap items-center gap-3 px-4 py-2.5 text-left">
                  <span className="text-dark-400 text-xs w-3">{aberta ? '▼' : '▶'}</span>
                  <LogoMarca empresaId={m.empresaId} nome={m.nome} />
                  <b className={`text-base ${visualMarca(m.empresaId).texto}`}>{nomeCurtoMarca(m.nome)}</b>
                  <span className="text-sm text-dark-300">{cards.length} peça{cards.length === 1 ? '' : 's'}</span>
                  <span className="text-xs text-dark-400">{cards.filter((p) => p.tipo !== 'Post').length} vídeo(s) · {cards.filter((p) => p.tipo === 'Post').length} post(s) · {agend} agendada(s)</span>
                  {atrM > 0 && <span className="text-xs text-red-400 font-semibold">{atrM} atrasada(s)</span>}
                  <span className="ml-auto flex flex-wrap gap-1 text-[11px]">
                    {STATUS.map((st) => { const q = cards.filter((p) => (p.status || 'Ideia') === st).length; return q ? <span key={st} className="px-1.5 py-0.5 rounded bg-dark-700 text-dark-300">{st} {q}</span> : null })}
                  </span>
                </button>
                {aberta && <div className="px-2">{quadro(cards)}</div>}
              </section>
            )
          })}
        </div>
      )}

      {previa && (
        <Modal open={!!previa} onClose={() => setPrevia(null)} title={`Prévia — ${previa.titulo || 'sem título'}`} size="lg">
          <div className="space-y-3">
            <div className="text-xs text-dark-400">{nomeMarca(previa.empresaId)} · {previa.tipo} · {diaLabel(previa.data)} · {previa.status}</div>
            {midiaFinal(previa) && <PreviaAnexo a={midiaFinal(previa)!} grande />}
            {(previa.anexos || []).filter((a) => a !== midiaFinal(previa)).length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs">Outros anexos: {(previa.anexos || []).filter((a) => a !== midiaFinal(previa)).map((a) => <a key={a.arquivoId} href={a.path} target="_blank" rel="noopener noreferrer" className="text-gold-400 hover:underline">{a.nome}</a>)}</div>
            )}
            {previa.legenda && <div><div className={cls.rotulo}>Legenda</div><p className="whitespace-pre-wrap text-sm text-dark-200 bg-dark-900 rounded-lg p-3 mt-1">{previa.legenda}</p></div>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPrevia(null)}>Fechar</Button>
              <Button onClick={() => { const p = previa; setPrevia(null); abrirPeca(p) }}>Abrir a peça</Button>
            </div>
          </div>
        </Modal>
      )}
      {novaComp && <NovaComplementar key={novaComp} open={!!novaComp} complementar={novaComp === 'complementar'} marcas={marcas} marcaPadrao={fMarca} onClose={() => setNovaComp(false)} />}
    </div>
  )
}
