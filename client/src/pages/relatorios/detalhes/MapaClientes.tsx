import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, BadgeDollarSign, ChevronRight, MapPin, Maximize2, Minimize2, Play, Square, Users, X } from 'lucide-react'
import { trpc } from '../../../lib/trpc'
import { Abas, Carregando, Chips, KpiCard, Ranking, Secao, moeda, numero, pct } from '../../../components/relatorios/blocos'
import TabelaDados from '../../../components/relatorios/TabelaDados'
import type { Coluna } from '../../../components/relatorios/TabelaDados'
import { useExportacao } from '../../../components/relatorios/exportacao'
import { formatarDataCurta } from '../../../components/relatorios/filtros'
import MapaBrasil from '../../../components/relatorios/mapa/MapaBrasil'
import type { Alvo } from '../../../components/relatorios/mapa/MapaBrasil'
import { MEDIDAS, NOME_REGIAO, NOME_UF, REGIAO_DO_UF, ZERO, medir, somar, useBrasil } from '../../../components/relatorios/mapa/dados'
import type { Medida, Numeros } from '../../../components/relatorios/mapa/dados'
import type { PropsDetalhe } from './tipos'

// Mapa de clientes (João, 2026-12-10): onde estão os clientes no Brasil,
// clicando estado → cidade → lista de clientes, com gráfico, tabela e as
// cidades que pedem mais atenção.

type Grupo = 'todos' | 'carteira' | 'banco' | 'prospeccao'
type Foco = 'sem_cliente' | 'pouca' | 'parados' | 'caindo'
type LinhaCidade = Numeros & { cod: number | null; uf: string | null; nome: string }
type LinhaFoco = LinhaCidade & { tipo: Foco; motivo: string; espaco: number | null; peso: number }

const FOCOS: { valor: Foco; rotulo: string; cor: string; oQue: string }[] = [
  { valor: 'sem_cliente', rotulo: 'Sem cliente', cor: '#8b5cf6', oQue: 'Cidades de 50 mil habitantes ou mais sem nenhum cliente cadastrado.' },
  { valor: 'pouca', rotulo: 'Pouca presença', cor: '#3b82f6', oQue: 'Cidades grandes com menos da metade dos clientes que teriam pela média do estado.' },
  { valor: 'parados', rotulo: 'Clientes parados', cor: '#f97316', oQue: 'Cidades com 5 clientes ou mais em que menos de 10% compraram em 180 dias.' },
  { valor: 'caindo', rotulo: 'Vendas caindo', cor: '#e34948', oQue: 'Cidades que venderam 30% a menos (ou pior) que no período anterior.' },
]

const classeBotao = 'h-9 px-3 rounded-lg border border-dark-600 bg-dark-800 text-sm text-dark-200 hover:text-gold-400 hover:border-gold-500 flex items-center gap-1.5 transition-colors'

export function MapaClientes({ f, simples, mostrarResumo, clientesBase }: PropsDetalhe) {
  const exp = useExportacao()
  const navigate = useNavigate()
  const { brasil, erro } = useBrasil()
  const [grupo, setGrupo] = useState<Grupo>('todos')
  const [medida, setMedida] = useState<Medida>('clientes')
  const [cores, setCores] = useState<'estado' | 'cidade'>('estado')
  const [pontos, setPontos] = useState(true)
  const [alvo, setAlvo] = useState<Alvo>({ uf: null, cod: null })
  const [tabela, setTabela] = useState<'cidade' | 'estado' | 'regiao'>('cidade')
  const [foco, setFoco] = useState<Foco | null>(null)
  const [verPendentes, setVerPendentes] = useState(false)
  const [passeio, setPasseio] = useState(-1)
  const [cheia, setCheia] = useState(false)
  const areaRef = useRef<HTMLDivElement>(null)

  const entrada = { ...f.periodo, antInicio: f.anterior.dataInicio, antFim: f.anterior.dataFim, grupo }
  const { data, isLoading, error } = trpc.mapaClientes.resumo.useQuery(entrada, { placeholderData: (a) => a })

  // Trocou o filtro de região: volta pro enquadramento dela.
  useEffect(() => {
    setAlvo({ uf: null, cod: null })
    setPasseio(-1)
  }, [f.regiao])

  const d = useMemo(() => {
    const porCidade = new Map<number, Numeros>()
    const porUf = new Map<string, Numeros>()
    const porRegiao = new Map<string, Numeros & { estados: Set<string>; cidades: number }>()
    const cidades: LinhaCidade[] = []
    let total = ZERO
    let semCidade = 0
    for (const l of data ?? []) {
      total = somar(total, l)
      if (!l.cod) semCidade += l.clientes
      const pop = l.cod ? (brasil?.cidades.get(l.cod)?.pop ?? 0) : 0
      cidades.push({ ...somar({ ...ZERO, pop }, l), cod: l.cod, uf: l.uf, nome: l.nome ?? 'Sem cidade no cadastro' })
      if (l.cod) porCidade.set(l.cod, somar({ ...ZERO, pop }, l))
      if (l.uf) {
        porUf.set(l.uf, somar(porUf.get(l.uf) ?? { ...ZERO, pop: brasil?.popUf.get(l.uf) ?? 0 }, l))
        const r = REGIAO_DO_UF[l.uf]
        const a = porRegiao.get(r) ?? { ...ZERO, estados: new Set<string>(), cidades: 0 }
        a.estados.add(l.uf)
        porRegiao.set(r, { ...somar(a, l), estados: a.estados, cidades: a.cidades + (l.cod ? 1 : 0) })
      }
    }
    return { porCidade, porUf, porRegiao, cidades, total, semCidade, qtdCidades: porCidade.size }
  }, [data, brasil])

  // "Sem cliente"/"pouca presença" só fazem sentido olhando a empresa
  // inteira: com vendedor ou grupo filtrado, o cliente pode ser de outro.
  const visaoInteira = !simples && !f.periodo.vendedorId && grupo === 'todos'
  const focos = useMemo(() => {
    const r: LinhaFoco[] = []
    if (!brasil || !data) return r
    for (const c of brasil.cidades.values()) {
      if (f.regiao && REGIAO_DO_UF[c.uf] !== f.regiao) continue
      const n = d.porCidade.get(c.cod) ?? { ...ZERO, pop: c.pop }
      const base = { ...n, cod: c.cod, uf: c.uf, nome: c.nome }
      const uf = d.porUf.get(c.uf)
      const esperado = uf && uf.pop ? (uf.clientes / uf.pop) * c.pop : 0
      const espaco = Math.round(esperado - n.clientes)
      if (visaoInteira && c.pop >= 50000) {
        if (n.clientes === 0) r.push({ ...base, tipo: 'sem_cliente', motivo: `${numero(c.pop)} habitantes e nenhum cliente`, espaco: Math.max(espaco, 0), peso: c.pop })
        else if (n.clientes < esperado / 2 && espaco >= 2) r.push({ ...base, tipo: 'pouca', motivo: `${numero(n.clientes)} cliente(s); pela média do estado teria ${numero(Math.round(esperado))}`, espaco, peso: espaco * 1000 })
      }
      if (n.clientes >= 5 && n.ativos / n.clientes < 0.1) r.push({ ...base, tipo: 'parados', motivo: `Só ${numero(n.ativos)} de ${numero(n.clientes)} compraram em 180 dias`, espaco: null, peso: n.clientes - n.ativos })
      if (n.valorAnterior - n.valor >= 1000 && n.valor <= n.valorAnterior * 0.7)
        r.push({ ...base, tipo: 'caindo', motivo: `Caiu de ${moeda(n.valorAnterior)} para ${moeda(n.valor)}`, espaco: null, peso: n.valorAnterior - n.valor })
    }
    return r.sort((a, b) => b.peso - a.peso)
  }, [brasil, data, d, f.regiao, visaoInteira])
  const focosDisponiveis = FOCOS.filter((x) => visaoInteira || x.valor === 'parados' || x.valor === 'caindo')
  const focoAtual = focosDisponiveis.find((x) => x.valor === foco) ?? focosDisponiveis[0]
  const listaFoco = focos.filter((x) => x.tipo === focoAtual.valor && (!alvo.uf || x.uf === alvo.uf))

  const topUfs = useMemo(() => [...d.porUf].sort((a, b) => medir(b[1], medida) - medir(a[1], medida)), [d.porUf, medida])

  // ── Passeio automático: Brasil → cada estado, do maior pro menor ──
  const paradas = useMemo(() => topUfs.slice(0, 6).map(([uf]) => uf), [topUfs])
  useEffect(() => {
    if (passeio < 0) return
    if (passeio >= paradas.length) {
      setPasseio(-1)
      setAlvo({ uf: null, cod: null })
      return
    }
    setAlvo({ uf: paradas[passeio], cod: null })
    const t = setTimeout(() => setPasseio((p) => (p < 0 ? p : p + 1)), 4500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passeio])

  useEffect(() => {
    const mudou = () => setCheia(document.fullscreenElement === areaRef.current)
    document.addEventListener('fullscreenchange', mudou)
    return () => document.removeEventListener('fullscreenchange', mudou)
  }, [])

  const escolher = useCallback((a: Alvo) => {
    setPasseio(-1)
    setAlvo(a)
  }, [])
  const irParaCidade = useCallback(
    (c: { uf: string | null; cod: number | null }) => {
      if (!c.uf) return
      escolher({ uf: c.uf, cod: c.cod })
      areaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    [escolher]
  )

  const formatar = useCallback((v: number) => (medida === 'valor' ? moeda(v) : medida === 'densidade' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : numero(Math.round(v))), [medida])
  const dica = useCallback(
    (nome: string, sub: string, n: Numeros | undefined): ReactNode => (
      <>
        <p className="text-sm font-semibold text-dark-50 leading-tight">{nome}</p>
        <p className="text-[11px] text-dark-400 mb-1.5">{sub}</p>
        {n && n.clientes ? <Fichinha n={n} /> : <p className="text-xs text-dark-300">Nenhum cliente aqui</p>}
      </>
    ),
    []
  )

  if (error) return <p className="text-sm text-red-400">Não consegui carregar o mapa de clientes. Clique em Atualizar.</p>
  if (isLoading && !data) return <Carregando />

  const rotuloMedida = MEDIDAS.find((m) => m.valor === medida)!.rotulo
  const nomeLocal = (c: LinhaCidade) => (c.uf ? `${c.nome} · ${c.uf}` : c.nome)
  const nAlvo = alvo.cod ? d.porCidade.get(alvo.cod) : alvo.uf ? d.porUf.get(alvo.uf) : d.total
  const tituloAlvo = alvo.cod ? brasil?.cidades.get(alvo.cod)?.nome : alvo.uf ? NOME_UF[alvo.uf] : f.regiao ? NOME_REGIAO[f.regiao] : 'Brasil'
  const cidadesVisiveis = d.cidades.filter((c) => !alvo.uf || c.uf === alvo.uf)
  const topCidades = cidadesVisiveis.filter((c) => c.cod && medir(c, medida) > 0).sort((a, b) => medir(b, medida) - medir(a, medida))
  const totalClientes = d.total.clientes

  const colunasNumeros = <T extends Numeros>(): Coluna<T>[] => [
    { id: 'clientes', rotulo: 'Clientes', valor: (l) => l.clientes, formato: 'numero', somar: true },
    { id: 'share', rotulo: '% dos clientes', valor: (l) => (totalClientes ? Math.round((l.clientes / totalClientes) * 1000) / 10 : 0), formato: 'pct' },
    { id: 'carteira', rotulo: 'Na carteira', valor: (l) => l.carteira, formato: 'numero', somar: true, oculta: simples },
    { id: 'banco', rotulo: 'Banco de Clientes', valor: (l) => l.banco, formato: 'numero', somar: true, oculta: simples },
    { id: 'prospeccao', rotulo: 'Prospecção', valor: (l) => l.prospeccao, formato: 'numero', somar: true, oculta: true },
    { id: 'ativos', rotulo: 'Ativos (180 dias)', valor: (l) => l.ativos, formato: 'numero', somar: true },
    { id: 'compraram', rotulo: 'Compraram', valor: (l) => l.compraram, formato: 'numero', somar: true },
    { id: 'valor', rotulo: 'Faturamento', valor: (l) => l.valor, formato: 'moeda', somar: true },
    { id: 'anterior', rotulo: 'Período anterior', valor: (l) => l.valorAnterior, formato: 'moeda', somar: true, oculta: true },
    { id: 'pop', rotulo: 'População', valor: (l) => l.pop || null, formato: 'numero', oculta: true },
    { id: 'densidade', rotulo: 'Clientes / 100 mil hab.', valor: (l) => (l.pop ? Math.round(medir(l, 'densidade') * 10) / 10 : null), formato: 'numero' },
  ]
  type LinhaUf = Numeros & { uf: string; cidades: number }
  const linhasUf: LinhaUf[] = [...d.porUf].map(([uf, n]) => ({ ...n, uf, cidades: d.cidades.filter((c) => c.uf === uf && c.cod).length }))
  type LinhaReg = Numeros & { regiao: string; estados: number; cidades: number }
  const linhasReg: LinhaReg[] = [...d.porRegiao].map(([regiao, n]) => ({ ...n, regiao, estados: n.estados.size, pop: [...n.estados].reduce((s, u) => s + (brasil?.popUf.get(u) ?? 0), 0) }))

  const colCidade: Coluna<LinhaCidade>[] = [
    {
      id: 'cidade', rotulo: 'Cidade', valor: (l) => l.nome,
      render: (l) =>
        l.cod && !exp ? (
          <button type="button" onClick={() => irParaCidade(l)} className="font-medium text-dark-50 hover:text-gold-400 text-left">{l.nome}</button>
        ) : (
          <span className="font-medium text-dark-50">{l.nome}</span>
        ),
    },
    { id: 'uf', rotulo: 'Estado', valor: (l) => l.uf },
    { id: 'regiao', rotulo: 'Região', valor: (l) => (l.uf ? NOME_REGIAO[REGIAO_DO_UF[l.uf]] : null) },
    ...colunasNumeros<LinhaCidade>(),
  ]
  const colUf: Coluna<LinhaUf>[] = [
    {
      id: 'estado', rotulo: 'Estado', valor: (l) => NOME_UF[l.uf],
      render: (l) => (exp ? NOME_UF[l.uf] : <button type="button" onClick={() => irParaCidade({ uf: l.uf, cod: null })} className="font-medium text-dark-50 hover:text-gold-400">{NOME_UF[l.uf]}</button>),
    },
    { id: 'sigla', rotulo: 'UF', valor: (l) => l.uf },
    { id: 'regiao', rotulo: 'Região', valor: (l) => NOME_REGIAO[REGIAO_DO_UF[l.uf]] },
    { id: 'cidades', rotulo: 'Cidades com cliente', valor: (l) => l.cidades, formato: 'numero', somar: true },
    ...colunasNumeros<LinhaUf>(),
  ]
  const colReg: Coluna<LinhaReg>[] = [
    { id: 'regiao', rotulo: 'Região', valor: (l) => NOME_REGIAO[l.regiao], render: (l) => <span className="font-medium text-dark-50">{NOME_REGIAO[l.regiao]}</span> },
    { id: 'estados', rotulo: 'Estados', valor: (l) => l.estados, formato: 'numero', somar: true },
    { id: 'cidades', rotulo: 'Cidades com cliente', valor: (l) => l.cidades, formato: 'numero', somar: true },
    ...colunasNumeros<LinhaReg>(),
  ]
  const colFoco: Coluna<LinhaFoco>[] = [
    { id: 'cidade', rotulo: 'Cidade', valor: (l) => l.nome, render: (l) => (exp ? l.nome : <button type="button" onClick={() => irParaCidade(l)} className="font-medium text-dark-50 hover:text-gold-400 text-left">{l.nome}</button>) },
    { id: 'uf', rotulo: 'Estado', valor: (l) => l.uf },
    ...(exp ? [{ id: 'tipo', rotulo: 'Tipo', valor: (l: LinhaFoco) => FOCOS.find((x) => x.valor === l.tipo)!.rotulo }] : []),
    { id: 'motivo', rotulo: 'Por que focar', valor: (l) => l.motivo, quebrar: true },
    { id: 'clientes', rotulo: 'Clientes', valor: (l) => l.clientes, formato: 'numero' },
    ...(focoAtual.valor === 'sem_cliente' || focoAtual.valor === 'pouca' || exp ? [{ id: 'espaco', rotulo: 'Espaço (clientes)', valor: (l: LinhaFoco) => l.espaco, formato: 'numero' as const }] : []),
    { id: 'pop', rotulo: 'População', valor: (l) => l.pop, formato: 'numero' },
    { id: 'valor', rotulo: 'Faturamento', valor: (l) => l.valor, formato: 'moeda' },
    { id: 'peso', rotulo: 'Prioridade', valor: (l) => l.peso, formato: 'numero', oculta: true },
  ]

  const tabCidade = <TabelaDados id="mapa-cidade" linhas={cidadesVisiveis} colunas={colCidade} chave={(l) => `${l.cod}-${l.uf}`} buscaEm={(l) => `${l.nome} ${l.uf ?? ''} ${NOME_UF[l.uf ?? ''] ?? ''}`} placeholderBusca="Buscar cidade ou estado..." nomeArquivo="clientes-por-cidade.csv" ordemInicial={{ coluna: 'clientes', direcao: 'desc' }} simples={simples} />
  const tabUf = <TabelaDados id="mapa-estado" linhas={linhasUf} colunas={colUf} chave={(l) => l.uf} buscaEm={(l) => `${l.uf} ${NOME_UF[l.uf]}`} placeholderBusca="Buscar estado..." nomeArquivo="clientes-por-estado.csv" ordemInicial={{ coluna: 'clientes', direcao: 'desc' }} simples={simples} porPaginaInicial={50} />
  const tabReg = <TabelaDados id="mapa-regiao" linhas={linhasReg} colunas={colReg} chave={(l) => l.regiao} nomeArquivo="clientes-por-regiao.csv" ordemInicial={{ coluna: 'clientes', direcao: 'desc' }} simples={simples} />

  return (
    <div className="space-y-5">
      {!exp && (
        <div className="flex items-center gap-3 flex-wrap">
          {!simples && (
            <Chips<Grupo>
              valor={grupo}
              onChange={(v) => setGrupo(v ?? 'todos')}
              opcoes={[
                { valor: 'todos', rotulo: 'Todos os clientes' },
                { valor: 'carteira', rotulo: 'Carteira dos vendedores' },
                { valor: 'banco', rotulo: 'Banco de Clientes' },
                { valor: 'prospeccao', rotulo: 'Prospecção' },
              ]}
            />
          )}
        </div>
      )}

      {mostrarResumo && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard titulo="Clientes" icone={Users} valor={numero(d.total.clientes)} detalhe={`${numero(d.porUf.size)} estados · ${numero(d.qtdCidades)} cidades`} />
          <KpiCard titulo="Compraram no período" icone={MapPin} cor="#22a861" valor={numero(d.total.compraram)} detalhe={`${pct(totalClientes ? (d.total.compraram / totalClientes) * 100 : 0)} dos clientes`} />
          <KpiCard titulo="Faturamento" icone={BadgeDollarSign} cor="#8b5cf6" valor={moeda(d.total.valor)} atual={d.total.valor} anterior={d.total.valorAnterior} />
          <KpiCard
            titulo="Sem cidade no cadastro" icone={AlertTriangle} cor="#f97316" valor={numero(d.semCidade)}
            detalhe={d.semCidade ? 'não aparecem no mapa · ver lista' : 'todos estão no mapa'}
            onClick={d.semCidade && !exp ? () => setVerPendentes(true) : undefined}
          />
        </div>
      )}

      <div ref={areaRef} className={`scroll-mt-4 ${cheia ? 'bg-dark-950 p-4 h-screen flex flex-col' : ''} space-y-3`}>
        {!exp && (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <nav className="flex items-center gap-1 text-sm">
              <button type="button" onClick={() => escolher({ uf: null, cod: null })} className={alvo.uf ? 'text-gold-500 hover:underline' : 'font-semibold text-dark-50'}>
                {f.regiao ? NOME_REGIAO[f.regiao] : 'Brasil'}
              </button>
              {alvo.uf && (
                <>
                  <ChevronRight size={14} className="text-dark-500" />
                  <button type="button" onClick={() => escolher({ uf: alvo.uf, cod: null })} className={alvo.cod ? 'text-gold-500 hover:underline' : 'font-semibold text-dark-50'}>
                    {NOME_UF[alvo.uf]}
                  </button>
                </>
              )}
              {alvo.cod && (
                <>
                  <ChevronRight size={14} className="text-dark-500" />
                  <span className="font-semibold text-dark-50">{tituloAlvo}</span>
                </>
              )}
            </nav>
            <div className="flex items-center gap-2 flex-wrap">
              <select value={alvo.uf ?? ''} onChange={(e) => escolher({ uf: e.target.value || null, cod: null })} aria-label="Ir para o estado" className="h-9 bg-dark-800 border border-dark-600 rounded-lg text-sm text-dark-100 px-2.5">
                <option value="">Escolher estado...</option>
                {Object.entries(NOME_UF).filter(([uf]) => !f.regiao || REGIAO_DO_UF[uf] === f.regiao).sort((a, b) => a[1].localeCompare(b[1])).map(([uf, nome]) => (
                  <option key={uf} value={uf}>{nome}</option>
                ))}
              </select>
              <select value={medida} onChange={(e) => setMedida(e.target.value as Medida)} aria-label="O que o mapa mostra" className="h-9 bg-dark-800 border border-dark-600 rounded-lg text-sm text-dark-100 px-2.5">
                {MEDIDAS.map((m) => <option key={m.valor} value={m.valor}>Mostrar: {m.rotulo}</option>)}
              </select>
              <select value={cores} onChange={(e) => setCores(e.target.value as 'estado' | 'cidade')} aria-label="Pintar por" className="h-9 bg-dark-800 border border-dark-600 rounded-lg text-sm text-dark-100 px-2.5">
                <option value="estado">Pintar estados</option>
                <option value="cidade">Pintar cidades</option>
              </select>
              <label className={`${classeBotao} cursor-pointer`}>
                <input type="checkbox" checked={pontos} onChange={(e) => setPontos(e.target.checked)} className="accent-gold-500" /> Pontos
              </label>
              <button type="button" onClick={() => (passeio < 0 ? setPasseio(0) : escolher({ uf: null, cod: null }))} className={classeBotao} title="Passa sozinho pelos estados com mais clientes">
                {passeio < 0 ? <Play size={14} /> : <Square size={13} />} {passeio < 0 ? 'Passeio' : 'Parar'}
              </button>
              <button type="button" onClick={() => (cheia ? document.exitFullscreen() : areaRef.current?.requestFullscreen?.().catch(() => {}))} className={classeBotao}>
                {cheia ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {cheia ? 'Sair' : 'Tela cheia'}
              </button>
            </div>
          </div>
        )}

        <div className={`grid lg:grid-cols-[minmax(0,1fr)_320px] gap-3 ${cheia ? 'flex-1 min-h-0' : ''}`}>
          {brasil ? (
            <MapaBrasil
              brasil={brasil} porCidade={d.porCidade} porUf={d.porUf} medida={medida} cores={cores} pontos={pontos} alvo={alvo} regiao={f.regiao}
              aoEscolher={escolher} formatar={formatar} dica={dica} estatico={!!exp} altura={cheia ? '100%' : exp ? 520 : 'min(680px, 78vh, 120vw)'}
            />
          ) : (
            <div className="rounded-xl bg-dark-900 border border-dark-700 flex items-center justify-center text-sm text-dark-400 min-h-96">{erro ? 'O mapa não carregou. Atualize a página.' : 'Carregando o mapa...'}</div>
          )}
          <aside className={`bg-dark-800 border border-dark-600 rounded-xl p-4 overflow-y-auto ${cheia ? '' : 'lg:max-h-[min(680px,78vh)]'}`}>
            <div key={`${alvo.uf}-${alvo.cod}`} className="animate-[mapaEntrar_.45s_ease-out]">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-bold text-dark-50 leading-tight">{tituloAlvo}</h2>
                {alvo.uf && !exp && (
                  <button type="button" aria-label="Voltar" onClick={() => escolher(alvo.cod ? { uf: alvo.uf, cod: null } : { uf: null, cod: null })} className="text-dark-400 hover:text-dark-50">
                    <X size={17} />
                  </button>
                )}
              </div>
              <div className="mt-2 mb-4">{nAlvo && nAlvo.clientes ? <Fichinha n={nAlvo} grande /> : <p className="text-sm text-dark-300">Nenhum cliente aqui ainda.</p>}</div>
              {alvo.cod ? (
                <ClientesDaCidade key={alvo.cod} entrada={entrada} cod={alvo.cod} aoAbrir={(id) => navigate(`${clientesBase}/${id}`)} />
              ) : (
                <>
                  <p className="text-xs text-dark-400 mb-2">{alvo.uf ? 'Cidades' : 'Estados'} por {rotuloMedida.toLowerCase()}</p>
                  <ul className="space-y-0.5 -mx-2">
                    {(alvo.uf
                      ? topCidades.slice(0, 25).map((c) => ({ chave: String(c.cod), nome: c.nome, v: medir(c, medida), ir: () => escolher({ uf: c.uf, cod: c.cod }) }))
                      : topUfs.filter(([, n]) => medir(n, medida) > 0).map(([uf, n]) => ({ chave: uf, nome: NOME_UF[uf], v: medir(n, medida), ir: () => escolher({ uf, cod: null }) }))
                    ).map((l, i, todos) => (
                      <li key={l.chave}>
                        <button type="button" onClick={l.ir} className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-dark-700">
                          <span className="flex justify-between gap-2 text-sm">
                            <span className="text-dark-200 truncate"><span className="text-dark-500 tabular-nums mr-1.5">{i + 1}.</span>{l.nome}</span>
                            <span className="text-dark-50 font-semibold tabular-nums">{formatar(l.v)}</span>
                          </span>
                          <span className="block h-1 rounded-full bg-dark-700 mt-1 overflow-hidden">
                            <span className="block h-full rounded-full bg-[#3987e5]" style={{ width: `${(l.v / (todos[0]?.v || 1)) * 100}%` }} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>

      {mostrarResumo && (
        <div className="grid lg:grid-cols-2 gap-5">
          <Secao titulo={`${rotuloMedida} por região`} subtitulo="Norte, Nordeste, Centro-Oeste, Sudeste e Sul">
            <Ranking
              itens={linhasReg.map((l) => ({ rotulo: NOME_REGIAO[l.regiao], valor: medir(l, medida), extra: medida === 'densidade' ? undefined : pct(medir(d.total, medida) ? (medir(l, medida) / medir(d.total, medida)) * 100 : 0) })).sort((a, b) => b.valor - a.valor)}
              formatar={formatar} cor="#3987e5"
            />
          </Secao>
          <Secao titulo={`As 10 cidades com mais ${medida === 'valor' ? 'faturamento' : medida === 'compraram' ? 'clientes comprando' : 'clientes'}${medida === 'densidade' ? ' por habitante' : ''}`} subtitulo={alvo.uf ? NOME_UF[alvo.uf] : 'Em todo o mapa'}>
            <Ranking itens={topCidades.slice(0, 10).map((c) => ({ rotulo: nomeLocal(c), valor: medir(c, medida) }))} formatar={formatar} cor="#3987e5" />
          </Secao>
        </div>
      )}

      <Secao titulo="Cidades para focar" subtitulo={exp ? 'Sugestões pelos números do período' : `${focoAtual.oQue}${alvo.uf ? ` Mostrando só ${NOME_UF[alvo.uf]}.` : ''}`}>
        {!exp && (
          <div className="mb-3">
            <Chips<Foco>
              valor={focoAtual.valor}
              onChange={(v) => v && setFoco(v)}
              opcoes={focosDisponiveis.map((x) => ({ valor: x.valor, cor: x.cor, rotulo: `${x.rotulo} (${numero(focos.filter((y) => y.tipo === x.valor && (!alvo.uf || y.uf === alvo.uf)).length)})` }))}
            />
            {!visaoInteira && !simples && <p className="text-xs text-dark-400 mt-2">"Sem cliente" e "Pouca presença" aparecem com todos os vendedores e todos os clientes.</p>}
          </div>
        )}
        <TabelaDados key={focoAtual.valor} id="mapa-foco" linhas={exp ? focos : listaFoco} colunas={colFoco} chave={(l) => `${l.tipo}-${l.cod}`} buscaEm={(l) => `${l.nome} ${l.uf}`} placeholderBusca="Buscar cidade..." nomeArquivo="cidades-para-focar.csv" ordemInicial={{ coluna: 'peso', direcao: 'desc' }} porPaginaInicial={10} simples={simples} vazio="Nenhuma cidade nessa situação." />
      </Secao>

      {exp ? (
        <div className="space-y-5">{tabReg}{tabUf}{tabCidade}</div>
      ) : (
        <div className="space-y-3">
          <Abas<'cidade' | 'estado' | 'regiao'>
            valor={tabela} onChange={setTabela}
            opcoes={[
              { valor: 'cidade', rotulo: alvo.uf ? `Cidades de ${alvo.uf}` : 'Por cidade', contagem: cidadesVisiveis.filter((c) => c.cod).length },
              { valor: 'estado', rotulo: 'Por estado', contagem: linhasUf.length },
              { valor: 'regiao', rotulo: 'Por região', contagem: linhasReg.length },
            ]}
          />
          <div key={tabela}>{tabela === 'cidade' ? tabCidade : tabela === 'estado' ? tabUf : tabReg}</div>
        </div>
      )}

      {verPendentes && <Pendentes entrada={entrada} clientesBase={clientesBase} aoFechar={() => setVerPendentes(false)} />}
    </div>
  )
}

function Fichinha({ n, grande }: { n: Numeros; grande?: boolean }) {
  const linhas: [string, string][] = [
    ['Clientes', numero(n.clientes)],
    ['Ativos (180 dias)', `${numero(n.ativos)} · ${pct(n.clientes ? (n.ativos / n.clientes) * 100 : 0, 0)}`],
    ['Compraram no período', numero(n.compraram)],
    ['Faturamento', moeda(n.valor)],
  ]
  if (grande && n.pop) linhas.push(['População', numero(n.pop)])
  return (
    <dl className={grande ? 'text-sm space-y-1' : 'text-xs space-y-0.5'}>
      {linhas.map(([r, v]) => (
        <div key={r} className="flex justify-between gap-3">
          <dt className="text-dark-400">{r}</dt>
          <dd className="text-dark-50 font-semibold tabular-nums whitespace-nowrap">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

type Entrada = { dataInicio: string; dataFim: string; antInicio: string; antFim: string; vendedorId?: number; regiao?: 'norte' | 'nordeste' | 'centro_oeste' | 'sudeste' | 'sul'; grupo: Grupo }

function ClientesDaCidade({ entrada, cod, aoAbrir }: { entrada: Entrada; cod: number; aoAbrir: (id: number) => void }) {
  const { data, isLoading } = trpc.mapaClientes.clientes.useQuery({ ...entrada, cod })
  const [busca, setBusca] = useState('')
  const [quantos, setQuantos] = useState(40)
  if (isLoading) return <p className="text-sm text-dark-400">Carregando clientes...</p>
  const lista = (data ?? []).filter((c) => `${c.razaoSocial} ${c.codigo} ${c.vendedor}`.toLowerCase().includes(busca.trim().toLowerCase()))
  return (
    <>
      <input value={busca} onChange={(e) => { setBusca(e.target.value); setQuantos(40) }} placeholder="Buscar cliente ou vendedor..." className="w-full h-9 bg-dark-900 border border-dark-600 rounded-lg text-sm text-dark-100 px-2.5 mb-2 focus:outline-none focus:border-gold-500" />
      <ul className="-mx-2">
        {lista.slice(0, quantos).map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => aoAbrir(c.id)} className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-dark-700">
              <span className="block text-sm text-dark-100 truncate">{c.razaoSocial}</span>
              <span className="flex justify-between gap-2 text-[11px] text-dark-400">
                <span className="truncate">{c.vendedor} · {c.ultima ? `comprou ${formatarDataCurta(c.ultima)}` : 'sem compra'}</span>
                {c.valor > 0 && <span className="text-dark-200 font-medium tabular-nums">{moeda(c.valor)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {lista.length > quantos && <button type="button" onClick={() => setQuantos(quantos + 100)} className="mt-2 text-sm text-gold-500 hover:underline">Ver mais ({numero(lista.length - quantos)})</button>}
      {!lista.length && <p className="text-sm text-dark-400">Nenhum cliente encontrado.</p>}
    </>
  )
}

function Pendentes({ entrada, clientesBase, aoFechar }: { entrada: Entrada; clientesBase: string; aoFechar: () => void }) {
  const { data, isLoading } = trpc.mapaClientes.clientes.useQuery({ ...entrada, cod: null })
  type C = NonNullable<typeof data>[number]
  const colunas: Coluna<C>[] = [
    { id: 'nome', rotulo: 'Cliente', valor: (c) => c.razaoSocial, render: (c) => <span className="font-medium text-dark-50">{c.razaoSocial}</span> },
    { id: 'codigo', rotulo: 'Código', valor: (c) => c.codigo },
    { id: 'cidade', rotulo: 'Cidade no cadastro', valor: (c) => c.cidade },
    { id: 'estado', rotulo: 'Estado no cadastro', valor: (c) => c.estado },
    { id: 'vendedor', rotulo: 'Vendedor', valor: (c) => c.vendedor },
  ]
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [aoFechar])
  return (
    <div className="fixed inset-0 z-[9000] bg-black/60 flex items-center justify-center p-4" onClick={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label="Clientes sem cidade no cadastro" className="bg-dark-800 border border-dark-600 rounded-2xl w-full max-w-4xl max-h-[88vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-dark-50">Clientes sem cidade no cadastro</h2>
            <p className="text-sm text-dark-400">Complete a cidade e o estado na ficha do cliente que ele passa a aparecer no mapa.</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={aoFechar} className="text-dark-400 hover:text-dark-50"><X size={20} /></button>
        </div>
        <TabelaDados id="mapa-pendentes" linhas={data} colunas={colunas} chave={(c) => c.id} buscaEm={(c) => `${c.razaoSocial} ${c.codigo}`} placeholderBusca="Buscar cliente..." nomeArquivo="clientes-sem-cidade.csv" link={(c) => `${clientesBase}/${c.id}`} carregando={isLoading} />
      </div>
    </div>
  )
}
