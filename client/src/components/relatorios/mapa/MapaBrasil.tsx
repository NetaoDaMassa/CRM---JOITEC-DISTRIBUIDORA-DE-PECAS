import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { faixaDe, faixas, medir, rampa, REGIAO_DO_UF, NOME_UF } from './dados'
import type { Brasil, Caixa, CidadeMapa, Medida, Numeros } from './dados'

// Mapa do Brasil em canvas (João, 2026-12-10): estados/cidades pintados,
// pontos por cidade, zoom animado até o estado e a cidade. Canvas em vez de
// SVG porque são 5.570 cidades e o zoom precisa ficar liso.

type Camera = { x: number; y: number; k: number } // centro (no mapa) e escala
export type Alvo = { uf: string | null; cod: number | null }
export type ControleMapa = { enquadrar: () => void }

type Props = {
  brasil: Brasil
  porCidade: Map<number, Numeros>
  porUf: Map<string, Numeros>
  medida: Medida
  cores: 'estado' | 'cidade'
  pontos: boolean
  alvo: Alvo
  regiao: string
  aoEscolher: (a: Alvo) => void
  formatar: (v: number) => string
  dica: (nome: string, sub: string, n: Numeros | undefined) => ReactNode
  estatico?: boolean
  altura: number | string
  children?: ReactNode
}

const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const estouro = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2

const MapaBrasil = forwardRef<ControleMapa, Props>(function MapaBrasil({ brasil, porCidade, porUf, medida, cores, pontos, alvo, regiao, aoEscolher, formatar, dica, estatico, altura, children }, ref) {
  const caixaRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [tam, setTam] = useState({ l: 0, a: 0 })
  const [tema, setTema] = useState(0)
  const cam = useRef<Camera | null>(null)
  const voo = useRef<{ de: Camera; para: Camera; ini: number; dur: number } | null>(null)
  const nasceu = useRef(0)
  const sujo = useRef(true)
  const passando = useRef<{ uf: string; cod: number | null } | null>(null)
  const [balao, setBalao] = useState<{ x: number; y: number; uf: string; cod: number | null } | null>(null)
  const parado = estatico || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)

  // No estado aberto sempre pinta as cidades dele.
  const porCidades = cores === 'cidade' || !!alvo.uf
  const limites = useMemo(() => {
    if (!porCidades) return faixas([...porUf.values()].map((n) => medir(n, medida)))
    const lista = alvo.uf ? (brasil.porUf.get(alvo.uf) ?? []).map((c) => porCidade.get(c.cod)) : [...porCidade.values()]
    return faixas(lista.map((n) => medir(n, medida)))
  }, [porCidades, porUf, porCidade, medida, alvo.uf, brasil])

  // Pontos: maiores primeiro (os pequenos ficam por cima).
  const bolhas = useMemo(() => {
    const l: { c: CidadeMapa; v: number }[] = []
    for (const [cod, n] of porCidade) {
      const c = brasil.cidades.get(cod)
      const v = medir(n, medida)
      if (c && v > 0) l.push({ c, v })
    }
    return l.sort((a, b) => b.v - a.v)
  }, [porCidade, brasil, medida])

  const enquadrarCaixa = useCallback(
    (c: Caixa, folga = 0.9): Camera => ({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, k: Math.min((tam.l * folga) / (c.x1 - c.x0), (tam.a * folga) / (c.y1 - c.y0)) }),
    [tam]
  )
  const cameraDoAlvo = useCallback((): Camera => {
    const cidade = alvo.cod ? brasil.cidades.get(alvo.cod) : null
    if (cidade) {
      const c = enquadrarCaixa(cidade.caixa, 0.45)
      const uf = enquadrarCaixa(brasil.estados.get(cidade.uf)!.caixa)
      return { x: cidade.x, y: cidade.y, k: Math.max(uf.k, Math.min(c.k, uf.k * 5)) }
    }
    if (alvo.uf) return enquadrarCaixa(brasil.estados.get(alvo.uf)!.caixa)
    if (regiao) {
      const cs = [...brasil.estados.values()].filter((e) => REGIAO_DO_UF[e.uf] === regiao).map((e) => e.caixa)
      return enquadrarCaixa({ x0: Math.min(...cs.map((c) => c.x0)), y0: Math.min(...cs.map((c) => c.y0)), x1: Math.max(...cs.map((c) => c.x1)), y1: Math.max(...cs.map((c) => c.y1)) })
    }
    return enquadrarCaixa({ x0: 0, y0: 0, x1: brasil.l, y1: brasil.a }, 0.96)
  }, [alvo.uf, alvo.cod, regiao, brasil, enquadrarCaixa])

  const voarPara = useCallback(
    (para: Camera, dur = 950) => {
      if (!cam.current || parado) {
        cam.current = para
        voo.current = null
      } else voo.current = { de: { ...cam.current }, para, ini: performance.now(), dur }
      sujo.current = true
    },
    [parado]
  )
  useImperativeHandle(ref, () => ({ enquadrar: () => voarPara(cameraDoAlvo()) }), [voarPara, cameraDoAlvo])

  useEffect(() => {
    const el = caixaRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setTam({ l: el.clientWidth, a: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const mo = new MutationObserver(() => setTema((t) => t + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])

  const tamAnterior = useRef(tam)
  useEffect(() => {
    if (!tam.l) return
    // Mudou só o tamanho da tela: ajusta na hora, sem voar.
    if (tamAnterior.current !== tam) cam.current = null
    tamAnterior.current = tam
    voarPara(cameraDoAlvo())
  }, [cameraDoAlvo, voarPara, tam])
  // Trocou o que está sendo mostrado: os pontos "nascem" de novo.
  useEffect(() => {
    nasceu.current = performance.now()
    sujo.current = true
  }, [bolhas, pontos])

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv || !tam.l) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    cv.width = tam.l * dpr
    cv.height = tam.a * dpr
    const g = cv.getContext('2d')!
    const css = getComputedStyle(cv)
    const cor = (n: number) => css.getPropertyValue(`--color-dark-${n}`).trim()
    const claro = !!cv.closest('.doc-claro') || document.documentElement.classList.contains('light')
    const tons = rampa(claro, Math.max(limites.length, 1))
    const vazio = claro ? '#e9edf2' : '#152232'
    const borda = cor(800)
    const tinta = cor(50)
    const fundo = cor(900)
    const PONTO = '#f2a516'
    const maxV = bolhas[0]?.v ?? 1
    const pintar = (v: number) => {
      const i = faixaDe(limites, v)
      return i < 0 ? vazio : tons[i]
    }
    let raf = 0
    sujo.current = true

    const quadro = (agora: number) => {
      raf = requestAnimationFrame(quadro)
      const v = voo.current
      if (v) {
        const t = Math.min(1, (agora - v.ini) / v.dur)
        const e = suave(t)
        // Escala em progressão geométrica (senão o zoom "dispara" no fim);
        // o centro acompanha a escala pra não balançar.
        const k = v.de.k * (v.para.k / v.de.k) ** e
        const f = Math.abs(v.para.k - v.de.k) < 1e-6 ? e : (1 / v.de.k - 1 / k) / (1 / v.de.k - 1 / v.para.k)
        cam.current = { k, x: v.de.x + (v.para.x - v.de.x) * f, y: v.de.y + (v.para.y - v.de.y) * f }
        sujo.current = true
        if (t >= 1) {
          cam.current = v.para
          voo.current = null
        }
      }
      const idade = parado ? 99999 : agora - nasceu.current
      if (idade < 2200) sujo.current = true
      if (!sujo.current || !cam.current) return
      sujo.current = false

      const c = cam.current
      const k = c.k * dpr
      const tx = cv.width / 2 - c.x * k
      const ty = cv.height / 2 - c.y * k
      const dentro = (b: Caixa) => b.x1 * k + tx > 0 && b.x0 * k + tx < cv.width && b.y1 * k + ty > 0 && b.y0 * k + ty < cv.height
      const px = dpr / k
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.fillStyle = fundo
      g.fillRect(0, 0, cv.width, cv.height)
      g.setTransform(k, 0, 0, k, tx, ty)
      g.lineJoin = 'round'

      const entrada = Math.min(1, idade / 700)
      for (const e of brasil.estados.values()) {
        if (!dentro(e.caixa)) continue
        const apagado = (alvo.uf && alvo.uf !== e.uf) || (!!regiao && REGIAO_DO_UF[e.uf] !== regiao)
        g.globalAlpha = apagado ? 0.3 : 1
        if (cores === 'estado' && e.uf !== alvo.uf) {
          g.fillStyle = pintar(porCidades ? 0 : medir(porUf.get(e.uf), medida))
          g.fill(e.forma)
        } else {
          for (const m of brasil.porUf.get(e.uf) ?? []) {
            if (!dentro(m.caixa)) continue
            g.fillStyle = pintar(medir(porCidade.get(m.cod), medida))
            g.fill(m.forma)
            g.strokeStyle = e.uf === alvo.uf ? borda : g.fillStyle
            g.lineWidth = e.uf === alvo.uf ? 0.7 * px : 0.6 * px
            g.stroke(m.forma)
          }
        }
      }
      g.globalAlpha = 1
      g.strokeStyle = borda
      g.lineWidth = 1.2 * px
      for (const e of brasil.estados.values()) if (dentro(e.caixa)) g.stroke(e.forma)
      if (alvo.uf) {
        g.strokeStyle = tinta
        g.lineWidth = 1.6 * px
        g.stroke(brasil.estados.get(alvo.uf)!.forma)
      }
      const p = passando.current
      const marcado = p ? (p.cod ? brasil.cidades.get(p.cod)?.forma : brasil.estados.get(p.uf)?.forma) : null
      if (marcado) {
        g.strokeStyle = tinta
        g.lineWidth = 1.8 * px
        g.stroke(marcado)
      }
      const cidadeAlvo = alvo.cod ? brasil.cidades.get(alvo.cod) : null
      if (cidadeAlvo) {
        g.strokeStyle = PONTO
        g.lineWidth = 2.5 * px
        g.stroke(cidadeAlvo.forma)
      }

      // ── Pontos (em pixels de tela) ──
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const tela = (x: number, y: number) => [(x * k + tx) / dpr, (y * k + ty) / dpr] as const
      if (pontos) {
        const rMax = alvo.uf ? 24 : 17
        const lista = bolhas.filter((b) => (!alvo.uf || b.c.uf === alvo.uf))
        const maior = alvo.uf ? (lista[0]?.v ?? 1) : maxV
        lista.forEach((b, i) => {
          const [x, y] = tela(b.c.x, b.c.y)
          if (x < -30 || y < -30 || x > tam.l + 30 || y > tam.a + 30) return
          const t = Math.max(0, Math.min(1, (idade - 250 - Math.min(1, i / Math.max(lista.length, 1)) * 1200) / 450))
          if (!t) return
          const r = Math.max(alvo.uf ? 2.2 : 1.3, Math.sqrt(b.v / maior) * rMax) * (parado ? 1 : estouro(t))
          if (r <= 0) return
          g.beginPath()
          g.arc(x, y, r, 0, 7)
          g.globalAlpha = r > 5 ? 0.62 : 0.85
          g.fillStyle = PONTO
          g.fill()
          g.globalAlpha = 1
          if (r > 3) {
            g.strokeStyle = claro ? '#8a5a00' : fundo
            g.lineWidth = 1
            g.stroke()
          }
        })
      }

      // ── Nomes ──
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.globalAlpha = entrada
      const fonte = css.fontFamily || 'sans-serif'
      const escrever = (txt: string, x: number, y: number, tamFonte: number) => {
        g.font = `600 ${tamFonte}px ${fonte}`
        g.lineWidth = 3
        g.strokeStyle = fundo
        g.strokeText(txt, x, y)
        g.fillStyle = tinta
        g.fillText(txt, x, y)
      }
      if (!alvo.uf) {
        for (const e of brasil.estados.values()) {
          const [x, y] = tela(e.x, e.y)
          // Estado pequeno só ganha a sigla quando cabe.
          if ((e.caixa.x1 - e.caixa.x0) * c.k > 24) escrever(e.uf, x, y, 11)
        }
      } else {
        const usados: { x: number; y: number; l: number }[] = []
        const nomes = bolhas.filter((b) => b.c.uf === alvo.uf && b.c.cod !== alvo.cod).slice(0, 14)
        if (cidadeAlvo) nomes.unshift({ c: cidadeAlvo, v: 0 })
        for (const b of nomes) {
          const [x, y0] = tela(b.c.x, b.c.y)
          g.font = `600 11px ${fonte}`
          const l = g.measureText(b.c.nome).width / 2
          const y = y0 + Math.max(8, Math.sqrt(b.v / (bolhas[0]?.v || 1)) * 4 + 9)
          if (usados.some((u) => Math.abs(u.x - x) < u.l + l + 6 && Math.abs(u.y - y) < 15)) continue
          usados.push({ x, y, l })
          escrever(b.c.nome, x, y, 11)
        }
      }
      g.globalAlpha = 1
    }
    raf = requestAnimationFrame(quadro)
    return () => cancelAnimationFrame(raf)
  }, [tam, tema, limites, bolhas, brasil, porCidade, porUf, medida, cores, porCidades, pontos, alvo, regiao, parado])

  // ── Mouse / toque ──
  function achar(cx: number, cy: number): { uf: string; cod: number | null } | null {
    const c = cam.current
    const cv = canvasRef.current
    if (!c || !cv) return null
    const x = (cx - tam.l / 2) / c.k + c.x
    const y = (cy - tam.a / 2) / c.k + c.y
    const g = cv.getContext('2d')!
    const em = (b: Caixa) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    let r: { uf: string; cod: number | null } | null = null
    for (const e of brasil.estados.values()) {
      if (!em(e.caixa) || !g.isPointInPath(e.forma, x, y)) continue
      r = { uf: e.uf, cod: null }
      if (e.uf === alvo.uf || cores === 'cidade') {
        const m = (brasil.porUf.get(e.uf) ?? []).find((m) => em(m.caixa) && g.isPointInPath(m.forma, x, y))
        if (m) r.cod = m.cod
      }
      break
    }
    g.restore()
    return r
  }

  const dedos = useRef(new Map<number, { x: number; y: number }>())
  const arrasto = useRef<{ x: number; y: number; moveu: boolean; dist: number } | null>(null)
  const pos = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const aproximar = useCallback(
    (fator: number, ponto: { x: number; y: number } | null, animado = false) => {
      const c = cam.current
      if (!c) return
      const minimo = Math.min(tam.l / brasil.l, tam.a / brasil.a) * 0.8
      const k = Math.max(minimo, Math.min(minimo * 90, c.k * fator))
      const p = ponto ?? { x: tam.l / 2, y: tam.a / 2 }
      const mx = (p.x - tam.l / 2) / c.k + c.x
      const my = (p.y - tam.a / 2) / c.k + c.y
      const para = { k, x: mx - (p.x - tam.l / 2) / k, y: my - (p.y - tam.a / 2) / k }
      if (animado) voarPara(para, 300)
      else {
        voo.current = null
        cam.current = para
        sujo.current = true
      }
    },
    [tam, brasil, voarPara]
  )
  // Rodinha precisa ser "não passiva" pra não rolar a página junto. Só dá
  // zoom com Ctrl/⌘ ou com um estado aberto/tela cheia — senão rola a página.
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const roda = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && !alvo.uf && !document.fullscreenElement) return
      e.preventDefault()
      setBalao(null)
      aproximar(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), pos(e))
    }
    cv.addEventListener('wheel', roda, { passive: false })
    return () => cv.removeEventListener('wheel', roda)
  }, [aproximar, alvo.uf])

  const nBalao = balao ? (balao.cod ? porCidade.get(balao.cod) : porUf.get(balao.uf)) : undefined
  // Contagem: a faixa termina um antes da próxima ("até 50", "51 a 149").
  const teto = (v: number) => (medida === 'clientes' || medida === 'compraram' ? v - 1 : v)
  const tonsLegenda = (() => {
    const claro = !!canvasRef.current?.closest('.doc-claro') || document.documentElement.classList.contains('light')
    return { tons: rampa(claro, limites.length), vazio: claro ? '#e9edf2' : '#152232' }
  })()

  return (
    <div ref={caixaRef} className="relative overflow-hidden rounded-xl bg-dark-900 border border-dark-700 select-none" style={{ height: altura }}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Mapa do Brasil com os clientes por estado e cidade. Os mesmos números estão na tabela abaixo."
        className="absolute inset-0 w-full h-full"
        style={{ cursor: balao ? 'pointer' : 'grab', touchAction: alvo.uf ? 'none' : 'pan-y' }}
        onPointerDown={(e) => {
          const p = pos(e)
          dedos.current.set(e.pointerId, p)
          arrasto.current = { ...p, moveu: false, dist: 0 }
        }}
        onPointerMove={(e) => {
          const p = pos(e)
          const a = arrasto.current
          if (a && dedos.current.has(e.pointerId)) {
            dedos.current.set(e.pointerId, p)
            const ds = [...dedos.current.values()]
            if (ds.length === 2) {
              const dist = Math.hypot(ds[0].x - ds[1].x, ds[0].y - ds[1].y)
              if (a.dist) aproximar(dist / a.dist, { x: (ds[0].x + ds[1].x) / 2, y: (ds[0].y + ds[1].y) / 2 })
              a.dist = dist
              a.moveu = true
              return
            }
            if (!a.moveu && Math.hypot(p.x - a.x, p.y - a.y) < 5) return
            if (!a.moveu) e.currentTarget.setPointerCapture(e.pointerId)
            a.moveu = true
            const c = cam.current
            if (c) {
              voo.current = null
              cam.current = { ...c, x: c.x - (p.x - a.x) / c.k, y: c.y - (p.y - a.y) / c.k }
              sujo.current = true
            }
            a.x = p.x
            a.y = p.y
            setBalao(null)
            return
          }
          if (e.pointerType !== 'mouse' || voo.current) return
          const r = achar(p.x, p.y)
          const antes = passando.current
          if (r?.uf !== antes?.uf || r?.cod !== antes?.cod) {
            passando.current = r
            sujo.current = true
          }
          setBalao(r ? { ...p, ...r } : null)
        }}
        onPointerUp={(e) => {
          dedos.current.delete(e.pointerId)
          const a = arrasto.current
          if (dedos.current.size === 0) arrasto.current = null
          if (!a || a.moveu) return
          const p = pos(e)
          const r = achar(p.x, p.y)
          passando.current = null
          setBalao(null)
          if (!r) return alvo.uf ? aoEscolher({ uf: null, cod: null }) : undefined
          // Primeiro toque abre o estado; dentro dele, a cidade.
          if (r.uf !== alvo.uf) aoEscolher({ uf: r.uf, cod: null })
          else aoEscolher({ uf: r.uf, cod: r.cod && r.cod !== alvo.cod ? r.cod : null })
        }}
        onPointerCancel={(e) => {
          dedos.current.delete(e.pointerId)
          arrasto.current = null
        }}
        onPointerLeave={() => {
          passando.current = null
          sujo.current = true
          setBalao(null)
        }}
      />
      {!estatico && (
        <div className="absolute right-3 bottom-3 flex flex-col rounded-lg border border-dark-600 bg-dark-800 overflow-hidden print:hidden">
          <button type="button" aria-label="Aproximar" onClick={() => aproximar(1.6, null, true)} className="w-9 h-9 flex items-center justify-center text-dark-200 hover:bg-dark-700">
            <Plus size={16} />
          </button>
          <button type="button" aria-label="Afastar" onClick={() => aproximar(1 / 1.6, null, true)} className="w-9 h-9 flex items-center justify-center text-dark-200 hover:bg-dark-700 border-t border-dark-600">
            <Minus size={16} />
          </button>
        </div>
      )}
      <div className="absolute left-3 bottom-3 rounded-lg border border-dark-600 bg-dark-800/90 px-3 py-2 text-[11px] text-dark-200 pointer-events-none">
        <div className="flex items-center gap-1.5 py-px">
          <span className="w-4 h-3 rounded-sm border border-dark-600" style={{ background: tonsLegenda.vazio }} /> nenhum
        </div>
        {limites.map((l, i) => (
          <div key={l} className="flex items-center gap-1.5 py-px tabular-nums">
            <span className="w-4 h-3 rounded-sm" style={{ background: tonsLegenda.tons[i] }} />
            {i === limites.length - 1 ? (limites.length === 1 ? 'tem' : `${formatar(l)} ou mais`) : i === 0 ? `até ${formatar(teto(limites[1]))}` : `${formatar(l)} a ${formatar(teto(limites[i + 1]))}`}
          </div>
        ))}
        {pontos && (
          <div className="flex items-center gap-1.5 pt-1 mt-1 border-t border-dark-600">
            <span className="w-3 h-3 mx-0.5 rounded-full" style={{ background: '#f2a516' }} /> cidade (maior = mais)
          </div>
        )}
      </div>
      {balao && (
        <div
          className="absolute z-10 pointer-events-none rounded-xl border border-dark-600 bg-dark-800 shadow-xl px-3 py-2.5 w-56"
          style={{ left: Math.max(4, Math.min(balao.x + 14, tam.l - 232)), top: balao.y > tam.a - 190 ? undefined : balao.y + 14, bottom: balao.y > tam.a - 190 ? tam.a - balao.y + 14 : undefined }}
        >
          {balao.cod ? dica(brasil.cidades.get(balao.cod)!.nome, NOME_UF[balao.uf], nBalao) : dica(NOME_UF[balao.uf], 'Clique para abrir', nBalao)}
        </div>
      )}
      {children}
    </div>
  )
})
export default MapaBrasil
