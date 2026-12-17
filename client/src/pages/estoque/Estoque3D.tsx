// Almoxarifado em 3D (Odin Compressores — pedido do João, 2026-12-14:
// "ver nosso estoque de uma forma mais dinâmica"). Desenha os porta-pallets
// cadastrados na aba Porta-Pallets, com as vagas e as máquinas que estão
// nelas, usando os MESMOS dados (estoque.listarRacks) — não é um cadastro
// à parte. Cores: verde = vaga livre, azul = máquina guardada, amarelo =
// reservada pra pedido, vermelho = parada há mais tempo que o filtro.
//
// Onde cada porta-pallet fica no chão é só desenho (estoque.layout3d, em
// metros). Sem posição salva, entra numa fileira padrão; "Organizar planta"
// deixa arrastar e girar cada um até ficar igual ao galpão.
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import toast from 'react-hot-toast'
import { Search, Move, RotateCw, Save, X, Crosshair, Maximize2 } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import { FotoProduto } from '../../components/FotoProduto'
import { ModalVaga, tituloVaga, codigoFotoModelo, ehEstante, faltaNaCaixa, fichaMaquina, indicePallet, ocupacaoVaga, resumoPallets, reservada, situacaoVaga, vagaCheia, type MaquinaNaVaga, type Rack, type Vaga } from '../Estoque'

// Medidas em metros (aproximadas — é pra visualizar, não pra projeto).
const LARG_VAGA = 1.4 // uma vaga = 2 unidades (2 máquinas pequenas lado a lado)
const PROF = 1.1
const ALT_ANDAR = 1.7
const COLUNA = 0.08
const VIGA = 0.12
// Estante de prateleira (João, 2026-12-16): caixa ~42 cm, nível ~42 cm.
const LARG_CAIXA = 0.42
const ALT_NIVEL = 0.42
const PROF_EST = 0.5

const COR = {
  livre: 0x22c55e,
  guardada: 0x3b82f6,
  reservada: 0xf59e0b,
  parada: 0xef4444,
  coluna: 0xf97316, // porta-pallet laranja, igual galpão
  viga: 0x1e3a8a,
  chao: 0x2a2f38,
  selecao: 0xffffff,
}

type Posicao = { x: number; z: number; rot: number }
type Layout = Record<string, Posicao>

type Info =
  | { tipo: 'vaga'; vagaId: number; rackId: number }
  | { tipo: 'maquina'; vagaId: number; rackId: number; maquinaId: number }
  | { tipo: 'rack'; rackId: number }

function diasNoEstoque(m: MaquinaNaVaga): number | null {
  const data = m.dataEntrada || m.createdAt
  if (!data) return null
  const t = new Date(data.length <= 10 ? `${data}T12:00:00` : data.replace(' ', 'T')).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000))
}

function larguraRack(r: Rack) {
  const maxPos = r.vagas.reduce((m, v) => Math.max(m, v.posicao), 0)
  return Math.max(1, maxPos) * (ehEstante(r.tipo) ? LARG_CAIXA : LARG_VAGA)
}
function andaresRack(r: Rack) {
  return Math.max(r.andaresCount, r.vagas.reduce((m, v) => Math.max(m, v.andar), 0), 1)
}

// Sem posição salva: fileiras de ~24 m, corredor de 3 m entre elas.
function layoutPadrao(racks: Rack[], salvo: Layout): Layout {
  const out: Layout = {}
  let x = 0
  let z = 0
  for (const r of racks) {
    if (salvo[r.id]) {
      out[r.id] = salvo[r.id]
      continue
    }
    const w = larguraRack(r)
    if (x > 0 && x + w > 24) {
      x = 0
      z += PROF + 3
    }
    out[r.id] = { x, z, rot: 0 }
    x += w + 1
  }
  return out
}

function textoSprite(texto: string, cor = '#ffffff', fundo = 'rgba(15,17,21,0.85)') {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const fonte = 'bold 44px system-ui, sans-serif'
  ctx.font = fonte
  const w = Math.ceil(ctx.measureText(texto).width) + 36
  canvas.width = w
  canvas.height = 72
  ctx.font = fonte
  ctx.fillStyle = fundo
  ctx.beginPath()
  ctx.roundRect(0, 0, w, 72, 16)
  ctx.fill()
  ctx.fillStyle = cor
  ctx.textBaseline = 'middle'
  ctx.fillText(texto, 18, 38)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }))
  sprite.scale.set((w / 72) * 0.5, 0.5, 1)
  sprite.renderOrder = 10
  return sprite
}

function liberar(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : []
    for (const m of mats) {
      const mm = m as THREE.MeshStandardMaterial & THREE.SpriteMaterial
      mm.map?.dispose()
      m.dispose()
    }
  })
}

// Estante: colunas e prateleiras cinza metálico; cada caixa é uma base
// (cor = livre/ocupada/abaixo do mínimo) e os itens dela dividem a largura.
function desenharEstante(g: THREE.Group, r: Rack, larg: number, niveis: number) {
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.6 })
  const matPrat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.5, metalness: 0.4 })
  const altura = niveis * ALT_NIVEL + 0.12
  const nCol = Math.max(1, Math.ceil(larg / 1.5))
  for (let i = 0; i <= nCol; i++) {
    for (const z of [0, PROF_EST]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.04, altura, 0.04), matMetal)
      col.position.set((larg * i) / nCol, altura / 2, z)
      col.castShadow = true
      g.add(col)
    }
  }
  for (let n = 0; n <= niveis; n++) {
    const prat = new THREE.Mesh(new THREE.BoxGeometry(larg, 0.025, PROF_EST), matPrat)
    prat.position.set(larg / 2, n * ALT_NIVEL + 0.08, PROF_EST / 2)
    prat.castShadow = true
    prat.receiveShadow = true
    g.add(prat)
  }
  for (const v of r.vagas) {
    const x0 = (v.posicao - 1) * LARG_CAIXA
    const y0 = (v.andar - 1) * ALT_NIVEL + 0.095
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(LARG_CAIXA - 0.04, 0.02, PROF_EST - 0.06),
      new THREE.MeshStandardMaterial({ color: COR.livre, transparent: true, opacity: 0.45 })
    )
    base.position.set(x0 + LARG_CAIXA / 2, y0 + 0.01, PROF_EST / 2)
    base.userData = { info: { tipo: 'vaga', vagaId: v.id, rackId: r.id } satisfies Info, papel: 'base', vaga: v, estante: true }
    g.add(base)
    const n = v.maquinas.length
    v.maquinas.forEach((m, i) => {
      const w = (LARG_CAIXA - 0.06) / n
      const h = ALT_NIVEL * 0.62
      const cx = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(w - 0.02, 0.04), h, PROF_EST - 0.12),
        new THREE.MeshStandardMaterial({ color: COR.guardada, roughness: 0.5, transparent: true })
      )
      cx.position.set(x0 + 0.03 + i * w + w / 2, y0 + 0.02 + h / 2, PROF_EST / 2)
      cx.castShadow = true
      cx.userData = { info: { tipo: 'maquina', vagaId: v.id, rackId: r.id, maquinaId: m.id } satisfies Info, papel: 'maquina', maquina: m, vaga: v, estante: true }
      g.add(cx)
    })
  }
  const rotulo = textoSprite(r.codigo, '#cbd5e1')
  rotulo.position.set(larg / 2, altura + 0.35, PROF_EST / 2)
  rotulo.userData.papel = 'rotulo'
  g.add(rotulo)
}

export default function Estoque3D() {
  const utils = trpc.useUtils()
  const { data: racksData, isLoading } = trpc.estoque.listarRacks.useQuery()
  const { data: layoutSalvo } = trpc.estoque.layout3d.useQuery()
  // Joitec/Odin Tubos: peças do SAP no lugar das máquinas (2026-12-14).
  const { data: modoInfo } = trpc.estoque.modo.useQuery()
  const pecas = modoInfo?.modo === 'pecas'
  const { data: maquinasTodas } = trpc.estoque.listarMaquinas.useQuery({}, { enabled: modoInfo?.modo === 'maquinas' })
  const { data: pecasSemLugar } = trpc.estoque.pecasSap.useQuery({ filtro: 'sem_lugar' }, { enabled: pecas })
  const item = pecas ? { um: 'item', varios: 'itens', Um: 'Item', Varios: 'Itens' } : { um: 'máquina', varios: 'máquinas', Um: 'Máquina', Varios: 'Máquinas' }
  const salvarMut = trpc.estoque.salvarLayout3d.useMutation({
    onSuccess: () => {
      toast.success('Planta salva')
      utils.estoque.layout3d.invalidate()
      setOrganizando(false)
    },
    onError: (e) => toast.error(e.message),
  })

  const racks = (racksData ?? []) as Rack[]
  const [busca, setBusca] = useState('')
  const [diasParada, setDiasParada] = useState(0)
  const [selecao, setSelecao] = useState<Info | null>(null)
  const [vagaAberta, setVagaAberta] = useState<{ vaga: Vaga; rackCodigo: string; rackTipo?: string | null } | null>(null)
  const [organizando, setOrganizando] = useState(false)
  const [rascunho, setRascunho] = useState<Layout | null>(null)

  const layout = useMemo(() => layoutPadrao(racks, rascunho ?? layoutSalvo ?? {}), [racks, rascunho, layoutSalvo])

  const montarRef = useRef<HTMLDivElement>(null)
  const cena = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    mundo: THREE.Group
    grupos: Map<number, THREE.Group>
    enquadrado: boolean
  } | null>(null)
  // Valores lidos dentro dos eventos do canvas (que não re-renderizam).
  const estadoRef = useRef({ organizando, layout, setSelecao, setRascunho })
  estadoRef.current = { organizando, layout, setSelecao, setRascunho }

  // ── Monta o 3D uma vez ─────────────────────────────────────────────
  useEffect(() => {
    const el = montarRef.current
    if (!el) return
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(el.clientWidth, el.clientHeight)
    renderer.shadowMap.enabled = true
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x14171d)
    const camera = new THREE.PerspectiveCamera(50, el.clientWidth / el.clientHeight, 0.1, 500)
    camera.position.set(12, 14, 18)

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.1))
    const sol = new THREE.DirectionalLight(0xffffff, 1.4)
    sol.position.set(15, 25, 10)
    sol.castShadow = true
    sol.shadow.mapSize.set(2048, 2048)
    Object.assign(sol.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 100 })
    scene.add(sol)

    const chao = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: COR.chao, roughness: 1 }))
    chao.rotation.x = -Math.PI / 2
    chao.receiveShadow = true
    scene.add(chao)
    const grade = new THREE.GridHelper(400, 400, 0x3b4250, 0x323844)
    grade.position.y = 0.002
    scene.add(grade)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI / 2 - 0.05
    controls.minDistance = 2
    controls.maxDistance = 120

    const mundo = new THREE.Group()
    scene.add(mundo)
    cena.current = { renderer, scene, camera, controls, mundo, grupos: new Map(), enquadrado: false }

    // Clique (sem arrastar) seleciona; no modo Organizar, arrasta o porta-pallet.
    const ray = new THREE.Raycaster()
    const ponteiro = new THREE.Vector2()
    const planoChao = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    let inicio: { x: number; y: number } | null = null
    let arrastando: { rackId: number; dx: number; dz: number; grupo: THREE.Group } | null = null

    function mirar(ev: PointerEvent) {
      const r = renderer.domElement.getBoundingClientRect()
      ponteiro.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ponteiro, camera)
    }
    function acertou(): Info | null {
      const hits = ray.intersectObjects(mundo.children, true)
      for (const h of hits) {
        let o: THREE.Object3D | null = h.object
        while (o && !o.userData.info) o = o.parent
        if (o?.userData.info) return o.userData.info as Info
      }
      return null
    }
    function pontoNoChao() {
      const p = new THREE.Vector3()
      return ray.ray.intersectPlane(planoChao, p) ? p : null
    }

    function onDown(ev: PointerEvent) {
      inicio = { x: ev.clientX, y: ev.clientY }
      if (!estadoRef.current.organizando) return
      mirar(ev)
      const info = acertou()
      const grupo = info ? cena.current?.grupos.get(info.rackId) : undefined
      const p = pontoNoChao()
      if (info && grupo && p) {
        arrastando = { rackId: info.rackId, dx: grupo.position.x - p.x, dz: grupo.position.z - p.z, grupo }
        controls.enabled = false
        estadoRef.current.setSelecao({ tipo: 'rack', rackId: info.rackId })
        renderer.domElement.setPointerCapture(ev.pointerId)
      }
    }
    function onMove(ev: PointerEvent) {
      if (!arrastando) return
      mirar(ev)
      const p = pontoNoChao()
      if (!p) return
      const passo = 0.25
      arrastando.grupo.position.x = Math.round((p.x + arrastando.dx) / passo) * passo
      arrastando.grupo.position.z = Math.round((p.z + arrastando.dz) / passo) * passo
    }
    function onUp(ev: PointerEvent) {
      if (arrastando) {
        const { rackId, grupo } = arrastando
        arrastando = null
        controls.enabled = true
        const atual = estadoRef.current.layout
        estadoRef.current.setRascunho({ ...atual, [rackId]: { ...atual[rackId], x: grupo.position.x, z: grupo.position.z } })
        return
      }
      if (!inicio || Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) > 6) return
      mirar(ev)
      const info = acertou()
      if (estadoRef.current.organizando) estadoRef.current.setSelecao(info ? { tipo: 'rack', rackId: info.rackId } : null)
      else estadoRef.current.setSelecao(info)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerup', onUp)

    const resize = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    })
    resize.observe(el)

    let rodando = true
    renderer.setAnimationLoop(() => {
      if (!rodando) return
      controls.update()
      renderer.render(scene, camera)
    })

    return () => {
      rodando = false
      renderer.setAnimationLoop(null)
      resize.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      liberar(scene)
      renderer.dispose()
      el.removeChild(renderer.domElement)
      cena.current = null
    }
  }, [])

  // ── Desenha os porta-pallets (refaz quando os dados ou a planta mudam) ──
  useEffect(() => {
    const c = cena.current
    if (!c) return
    liberar(c.mundo)
    c.mundo.clear()
    c.grupos.clear()

    const geoColuna = new THREE.BoxGeometry(COLUNA, 1, COLUNA)
    const matColuna = new THREE.MeshStandardMaterial({ color: COR.coluna, roughness: 0.6 })
    const matViga = new THREE.MeshStandardMaterial({ color: COR.viga, roughness: 0.5 })

    for (const r of racks) {
      const pos = layout[r.id]
      if (!pos) continue
      const g = new THREE.Group()
      g.position.set(pos.x, 0, pos.z)
      g.rotation.y = (-pos.rot * Math.PI) / 180
      g.userData.info = { tipo: 'rack', rackId: r.id } satisfies Info
      const larg = larguraRack(r)
      const andares = andaresRack(r)
      if (ehEstante(r.tipo)) {
        desenharEstante(g, r, larg, andares)
        c.mundo.add(g)
        c.grupos.set(r.id, g)
        continue
      }
      const altura = andares * ALT_ANDAR + 0.3

      // Colunas nas divisas das vagas (frente e fundo).
      const nPos = Math.round(larg / LARG_VAGA)
      for (let i = 0; i <= nPos; i++) {
        for (const z of [0, PROF]) {
          const col = new THREE.Mesh(geoColuna, matColuna)
          col.scale.y = altura
          col.position.set(i * LARG_VAGA, altura / 2, z)
          col.castShadow = true
          g.add(col)
        }
      }
      // Vigas de cada andar (andar 1 = chão, sem viga).
      for (let a = 2; a <= andares + 1; a++) {
        const y = (a - 1) * ALT_ANDAR
        for (const z of [0, PROF]) {
          const viga = new THREE.Mesh(new THREE.BoxGeometry(larg, VIGA, COLUNA * 1.2), matViga)
          viga.position.set(larg / 2, y, z)
          viga.castShadow = true
          g.add(viga)
        }
      }

      for (const v of r.vagas) {
        const x0 = (v.posicao - 1) * LARG_VAGA
        const y0 = (v.andar - 1) * ALT_ANDAR + (v.andar > 1 ? VIGA / 2 : 0)
        // Base da vaga (a cor dela mostra a situação).
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(LARG_VAGA - COLUNA * 1.5, 0.05, PROF - 0.06),
          new THREE.MeshStandardMaterial({ color: COR.livre, transparent: true, opacity: 0.55 })
        )
        base.position.set(x0 + LARG_VAGA / 2, y0 + 0.03, PROF / 2)
        base.receiveShadow = true
        base.userData.info = { tipo: 'vaga', vagaId: v.id, rackId: r.id } satisfies Info
        base.userData.papel = 'base'
        base.userData.vaga = v
        g.add(base)

        // Máquinas: grande ocupa a vaga inteira; pequena fica no pallet dela,
        // e o pallet se divide pelo "cabem por pallet" do modelo (SEC30 = 3).
        const larguraPallet = (LARG_VAGA - 0.12) / Math.max(v.capacidade, 1)
        const usadoNoPallet = Array.from({ length: v.capacidade }, () => 0)
        const caixas: { m: MaquinaNaVaga; x: number; w: number }[] = []
        for (const m of v.maquinas) {
          if (m.porte === 'grande') {
            caixas.push({ m, x: 0, w: LARG_VAGA - 0.12 })
            continue
          }
          const i = indicePallet(m, v)
          // Média = palete inteiro; pequenas dividem o palete entre elas
          // (sem limite); peça = 1/porPallet do Catálogo.
          const k = m.porte === 'medio' ? 1 : m.porte === 'pequeno'
            ? Math.max(v.maquinas.filter((o) => o.porte === 'pequeno' && indicePallet(o, v) === i).length, 1)
            : Math.max(m.porPallet ?? 1, 1)
          const w = larguraPallet / k
          caixas.push({ m, x: i * larguraPallet + usadoNoPallet[i] * larguraPallet, w })
          usadoNoPallet[i] += 1 / k
        }
        for (const { m, x, w } of caixas) {
          const h = Math.min(m.porte === 'grande' ? 1.35 : m.porte === 'medio' ? 1.0 : 0.8, ALT_ANDAR - 0.3)
          const caixa = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(w - 0.05, 0.08), h, PROF - 0.2),
            new THREE.MeshStandardMaterial({ color: COR.guardada, roughness: 0.45, metalness: 0.1, transparent: true })
          )
          caixa.position.set(x0 + 0.06 + x + w / 2, y0 + 0.06 + h / 2, PROF / 2)
          caixa.castShadow = true
          caixa.receiveShadow = true
          caixa.userData.info = { tipo: 'maquina', vagaId: v.id, rackId: r.id, maquinaId: m.id } satisfies Info
          caixa.userData.papel = 'maquina'
          caixa.userData.maquina = m
          g.add(caixa)
        }
      }

      const rotulo = textoSprite(r.codigo)
      rotulo.position.set(larg / 2, altura + 0.45, PROF / 2)
      rotulo.userData.papel = 'rotulo'
      g.add(rotulo)

      c.mundo.add(g)
      c.grupos.set(r.id, g)
    }

    if (!c.enquadrado && racks.length > 0) {
      enquadrar()
      c.enquadrado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [racks, layout])

  // ── Cores: situação, pesquisa, paradas e seleção ──────────────────────
  const termo = busca
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
  const combina = (m: MaquinaNaVaga) =>
    !!termo &&
    [m.numeroSerie, m.modelo, m.container, m.ordem?.cliente?.razaoSocial, m.ordem ? `#${m.ordem.id}` : null]
      .filter(Boolean)
      .some((t) =>
        String(t)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .includes(termo)
      )

  useEffect(() => {
    const c = cena.current
    if (!c) return
    c.mundo.traverse((o) => {
      const mesh = o as THREE.Mesh
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined
      if (!mat || !('emissive' in mat)) return
      const info = o.userData.info as Info | undefined
      const selecionado =
        !!selecao &&
        !!info &&
        ((selecao.tipo === 'rack' && info.rackId === selecao.rackId) ||
          (selecao.tipo !== 'rack' && 'vagaId' in info && info.vagaId === selecao.vagaId))
      if (o.userData.papel === 'base' && o.userData.estante) {
        const v = o.userData.vaga as Vaga
        const falta = !!faltaNaCaixa(v)
        mat.color.setHex(falta ? COR.parada : v.maquinas.length === 0 ? COR.livre : 0x64748b)
        mat.opacity = termo ? 0.2 : falta ? 0.85 : v.maquinas.length === 0 ? 0.45 : 0.35
        mat.emissive.setHex(selecionado ? 0x444444 : 0x000000)
      } else if (o.userData.papel === 'base') {
        const v = o.userData.vaga as Vaga
        const sit = situacaoVaga(v)
        const livre = !vagaCheia(v)
        mat.color.setHex(sit === 'disponivel' || livre ? COR.livre : sit === 'reservada' ? COR.reservada : 0x64748b)
        mat.opacity = termo ? 0.2 : sit === 'disponivel' ? 0.75 : 0.45
        mat.emissive.setHex(selecionado ? 0x444444 : 0x000000)
      } else if (o.userData.papel === 'maquina') {
        const m = o.userData.maquina as MaquinaNaVaga
        const dias = diasNoEstoque(m)
        const parada = diasParada > 0 && !reservada(m) && dias != null && dias >= diasParada
        const baixa = o.userData.estante && !!faltaNaCaixa(o.userData.vaga as Vaga)
        mat.color.setHex(reservada(m) ? COR.reservada : parada || baixa ? COR.parada : COR.guardada)
        const acende = termo ? combina(m) : true
        mat.opacity = acende ? 1 : 0.12
        mat.depthWrite = acende
        mat.emissive.setHex(selecionado ? 0x555555 : termo && acende ? 0x333333 : 0x000000)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [racks, layout, selecao, termo, diasParada])

  function enquadrar(alvo?: THREE.Object3D) {
    const c = cena.current
    if (!c) return
    const caixa = new THREE.Box3().setFromObject(alvo ?? c.mundo)
    if (caixa.isEmpty()) return
    const centro = caixa.getCenter(new THREE.Vector3())
    const tam = caixa.getSize(new THREE.Vector3()).length()
    const dist = Math.max(tam * 0.9, alvo ? 4 : 8)
    c.controls.target.copy(centro)
    c.camera.position.set(centro.x + dist * 0.45, centro.y + dist * 0.6, centro.z + dist * 0.75)
    c.controls.update()
  }

  function verDeCima() {
    const c = cena.current
    if (!c) return
    const caixa = new THREE.Box3().setFromObject(c.mundo)
    if (caixa.isEmpty()) return
    const centro = caixa.getCenter(new THREE.Vector3())
    const tam = caixa.getSize(new THREE.Vector3())
    c.controls.target.copy(centro)
    c.camera.position.set(centro.x, Math.max(tam.x, tam.z) * 1.1 + 6, centro.z + 0.01)
    c.controls.update()
  }

  // ── Números do topo ───────────────────────────────────────────────────
  const todasVagas = racks.flatMap((r) => r.vagas)
  // Caixas de estante contam à parte (não são vaga de palete).
  const vagasPP = racks.filter((r) => !ehEstante(r.tipo)).flatMap((r) => r.vagas)
  const caixas = racks.filter((r) => ehEstante(r.tipo)).flatMap((r) => r.vagas)
  const caixasRepor = caixas.filter((v) => faltaNaCaixa(v)).length
  const vagasLivres = vagasPP.filter((v) => situacaoVaga(v) === 'disponivel').length
  const vagasReservadas = vagasPP.filter((v) => situacaoVaga(v) === 'reservada').length
  const vagasOcupadas = vagasPP.length - vagasLivres - vagasReservadas
  const capTotal = vagasPP.reduce((s, v) => s + v.capacidade, 0)
  const capUsada = vagasPP.reduce((s, v) => s + ocupacaoVaga(v), 0)
  const maquinasNasVagas = todasVagas.reduce((s, v) => s + v.maquinas.length, 0)
  const semVaga = pecas ? pecasSemLugar?.semLugar ?? 0 : (maquinasTodas ?? []).filter(
    (m) => m.status !== 'vendida' && !m.vagaId && (!m.ordem || m.ordem.status === 'cancelado' || !['rastreio', 'qualidade', 'pos_venda', 'concluido'].includes(m.ordem.stage))
  ).length
  const achadas = termo ? todasVagas.flatMap((v) => v.maquinas.filter(combina)) : []
  const paradas = diasParada > 0 ? todasVagas.flatMap((v) => v.maquinas.filter((m) => !reservada(m) && (diasNoEstoque(m) ?? -1) >= diasParada)).length : 0

  function irParaAchadas() {
    const c = cena.current
    if (!c || achadas.length === 0) return
    const ids = new Set(achadas.map((m) => m.id))
    const caixa = new THREE.Box3()
    c.mundo.traverse((o) => {
      if (o.userData.papel === 'maquina' && ids.has((o.userData.maquina as MaquinaNaVaga).id)) caixa.expandByObject(o)
    })
    if (caixa.isEmpty()) return
    const centro = caixa.getCenter(new THREE.Vector3())
    const tam = caixa.getSize(new THREE.Vector3()).length()
    const dist = Math.max(tam * 1.2, 4)
    c.controls.target.copy(centro)
    c.camera.position.set(centro.x + dist * 0.3, centro.y + dist * 0.5, centro.z + dist * 0.9)
    c.controls.update()
    if (achadas.length === 1) {
      const vaga = todasVagas.find((v) => v.maquinas.some((m) => m.id === achadas[0].id))
      const rack = vaga && racks.find((r) => r.vagas.some((x) => x.id === vaga.id))
      if (vaga && rack) setSelecao({ tipo: 'maquina', vagaId: vaga.id, rackId: rack.id, maquinaId: achadas[0].id })
    }
  }

  // ── Painel da seleção ─────────────────────────────────────────────────
  const rackSel = selecao ? racks.find((r) => r.id === selecao.rackId) ?? null : null
  const vagaSel = selecao && selecao.tipo !== 'rack' ? rackSel?.vagas.find((v) => v.id === selecao.vagaId) ?? null : null

  function girarSelecionado() {
    if (!selecao) return
    const atual = layout[selecao.rackId]
    if (!atual) return
    setRascunho({ ...layout, [selecao.rackId]: { ...atual, rot: (atual.rot + 90) % 360 } })
  }

  const sujo = !!rascunho

  return (
    <div className="space-y-3">
      <div className={`grid grid-cols-2 sm:grid-cols-3 gap-2 ${caixas.length ? 'lg:grid-cols-8' : 'lg:grid-cols-6'}`}>
        {[
          { rotulo: 'Vagas livres', valor: vagasLivres, cor: 'text-green-400' },
          { rotulo: 'Vagas ocupadas', valor: vagasOcupadas, cor: 'text-blue-400' },
          { rotulo: 'Vagas reservadas', valor: vagasReservadas, cor: 'text-amber-400' },
          { rotulo: 'Espaço usado', valor: capTotal ? `${Math.round((capUsada / capTotal) * 100)}%` : '—', cor: 'text-dark-100' },
          { rotulo: `${item.Varios} nos porta-pallets`, valor: maquinasNasVagas, cor: 'text-dark-100' },
          { rotulo: `${item.Varios} sem vaga`, valor: semVaga, cor: semVaga ? 'text-red-400' : 'text-dark-100', dica: pecas ? 'Itens com estoque no SAP que ainda não foram guardados em nenhuma vaga' : 'Em estoque, mas sem vaga marcada no sistema' },
          ...(caixas.length ? [
            { rotulo: 'Caixas livres (estantes)', valor: `${caixas.filter((v) => v.maquinas.length === 0).length}/${caixas.length}`, cor: 'text-green-400' },
            { rotulo: 'Caixas p/ repor', valor: caixasRepor, cor: caixasRepor ? 'text-red-400' : 'text-dark-100', dica: 'Caixas da estante abaixo do mínimo' },
          ] : []),
        ].map((c) => (
          <div key={c.rotulo} className="rounded-xl border border-dark-600 bg-dark-800 px-3 py-2" title={c.dica}>
            <p className="text-[11px] text-dark-400">{c.rotulo}</p>
            <p className={`text-xl font-bold ${c.cor}`}>{c.valor}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-400 pointer-events-none" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') irParaAchadas()
              if (e.key === 'Escape') setBusca('')
            }}
            placeholder={pecas ? 'Achar item: código ou descrição' : 'Achar máquina: série, modelo, container, cliente ou #pedido'}
            className="w-full pl-9 pr-8 py-2 rounded-lg bg-dark-800 border border-dark-600 text-sm text-dark-100 placeholder:text-dark-500 focus:outline-none focus:border-gold-500"
          />
          {busca && (
            <button onClick={() => setBusca('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-dark-400 hover:text-dark-100 p-1">
              <X size={14} />
            </button>
          )}
        </div>
        {termo && (
          <>
            <span className="text-xs text-dark-400">
              {achadas.length} {achadas.length === 1 ? `${item.um} encontrado(a)` : `${item.varios} encontrados(as)`}
            </span>
            {achadas.length > 0 && (
              <Button size="sm" variant="secondary" onClick={irParaAchadas}>
                <Crosshair size={14} className="mr-1" /> Mostrar
              </Button>
            )}
          </>
        )}
        <select
          value={diasParada}
          onChange={(e) => setDiasParada(Number(e.target.value))}
          className="py-2 px-2 rounded-lg bg-dark-800 border border-dark-600 text-sm text-dark-100"
          title={`Pinta de vermelho ${pecas ? 'os itens guardados' : 'as máquinas que estão no estoque'} há mais tempo (reservadas não entram)`}
        >
          <option value={0}>Destacar paradas: não</option>
          <option value={30}>Paradas há +30 dias</option>
          <option value={60}>Paradas há +60 dias</option>
          <option value={90}>Paradas há +90 dias</option>
          <option value={180}>Paradas há +180 dias</option>
        </select>
        {diasParada > 0 && <span className="text-xs text-red-400">{paradas} parada(s)</span>}
        <span className="flex-1" />
        <Button size="sm" variant="secondary" onClick={() => enquadrar()} title="Voltar a ver o galpão inteiro">
          <Maximize2 size={14} className="mr-1" /> Ver tudo
        </Button>
        <Button size="sm" variant="secondary" onClick={verDeCima}>
          Ver de cima
        </Button>
        {!organizando ? (
          <Button size="sm" variant="secondary" onClick={() => { setOrganizando(true); setSelecao(null); verDeCima() }} title="Arrastar e girar os porta-pallets até ficar igual ao galpão">
            <Move size={14} className="mr-1" /> Organizar planta
          </Button>
        ) : (
          <>
            <Button size="sm" variant="secondary" disabled={!selecao} onClick={girarSelecionado}>
              <RotateCw size={14} className="mr-1" /> Girar 90°
            </Button>
            <Button size="sm" loading={salvarMut.isPending} disabled={!sujo} onClick={() => salvarMut.mutate(layout)}>
              <Save size={14} className="mr-1" /> Salvar planta
            </Button>
            <Button size="sm" variant="secondary" onClick={() => { setRascunho(null); setOrganizando(false); setSelecao(null) }}>
              Cancelar
            </Button>
          </>
        )}
      </div>

      {organizando && (
        <p className="text-xs text-gold-400">
          Arraste cada porta-pallet com o mouse (ou o dedo) até o lugar dele no galpão. Clique num porta-pallet e use "Girar 90°" pra virar. Cada quadradinho do chão tem 1 metro. No fim, clique em Salvar planta.
        </p>
      )}

      <div className="relative">
        <div ref={montarRef} className="w-full h-[68vh] min-h-[420px] rounded-xl overflow-hidden border border-dark-600 touch-none" />

        {isLoading && <p className="absolute inset-0 flex items-center justify-center text-sm text-dark-300">Carregando...</p>}
        {!isLoading && racks.length === 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-dark-300">Nenhum porta-pallet cadastrado ainda. Cadastre na aba Porta-Pallets.</p>
        )}

        <div className="absolute left-3 bottom-3 flex flex-wrap gap-3 rounded-lg bg-dark-900/85 px-3 py-2 text-[11px] text-dark-200">
          <Legenda cor="bg-green-500" texto="Espaço livre" />
          <Legenda cor="bg-blue-500" texto={`${item.Um} guardado(a)`} />
          {!pecas && <Legenda cor="bg-amber-500" texto="Reservada p/ pedido" />}
          {diasParada > 0 && <Legenda cor="bg-red-500" texto={`Parada +${diasParada} dias`} />}
          {caixas.length > 0 && <Legenda cor="bg-red-500" texto="Caixa abaixo do mínimo" />}
          <span className="text-dark-400">Arraste p/ girar · roda/pinça p/ zoom · botão direito p/ andar</span>
        </div>

        {selecao && rackSel && !organizando && (
          <div className="absolute right-3 top-3 w-80 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-xl border border-dark-600 bg-dark-900/95 p-4 text-sm shadow-xl">
            <div className="flex items-start justify-between gap-2 mb-2">
              <p className="font-semibold text-dark-50">
                {vagaSel ? tituloVaga(rackSel.codigo, vagaSel.andar, vagaSel.posicao, rackSel.tipo) : ehEstante(rackSel.tipo) ? `Estante ${rackSel.codigo}` : rackSel.codigo}
              </p>
              <button onClick={() => setSelecao(null)} className="text-dark-400 hover:text-dark-100">
                <X size={16} />
              </button>
            </div>
            {vagaSel ? (
              <>
                <p className="text-xs text-dark-400 mb-2">
                  {ehEstante(rackSel.tipo)
                    ? (vagaSel.maquinas.length === 0 ? 'Caixa livre' : `${vagaSel.maquinas.length} item(ns) na caixa`) + (vagaSel.minimo != null ? ` · mínimo ${vagaSel.minimo} de ${vagaSel.itemMinimo}${faltaNaCaixa(vagaSel) ? ' — repor' : ''}` : '')
                    : vagaSel.maquinas.length === 0 ? 'Vaga livre (2 pallets)' : resumoPallets(vagaSel)}
                </p>
                <div className="space-y-2">
                  {vagaSel.maquinas.map((m) => {
                    const dias = diasNoEstoque(m)
                    return (
                      <div key={m.id} className={`flex gap-2 rounded-lg border p-2 ${selecao.tipo === 'maquina' && selecao.maquinaId === m.id ? 'border-gold-500' : 'border-dark-600'}`}>
                        <FotoProduto codigo={m.porte === 'peca' ? m.numeroSerie : codigoFotoModelo(m.modelo)} nome={m.modelo || m.numeroSerie} foto={m.foto ?? null} tamanho="h-14 w-14" />
                        <div className="min-w-0 flex-1">
                        <p className="font-medium text-dark-100">{m.numeroSerie}</p>
                        <p className="text-xs text-dark-400">{fichaMaquina(m) || '—'}</p>
                        <p className="text-xs text-dark-500">
                          {ehEstante(rackSel.tipo) ? 'Na caixa' : m.porte === 'grande' ? 'Grande · vaga inteira' : `${m.porte === 'medio' ? 'Média · ' : ''}Palete ${String(m.pallet ?? 1).padStart(2, '0')}`}
                          {dias != null && ` · ${dias} ${dias === 1 ? 'dia' : 'dias'} ${pecas ? 'guardado' : 'no estoque'}`}
                        </p>
                        {reservada(m) && (
                          <p className="text-xs text-amber-400 mt-0.5">
                            Reservada — Pedido #{m.ordem!.id}
                            {m.ordem!.cliente ? ` · ${m.ordem!.cliente.razaoSocial}` : ''}
                          </p>
                        )}
                      </div>
                        </div>
                    )
                  })}
                </div>
                <Button size="sm" className="w-full mt-3" onClick={() => setVagaAberta({ vaga: vagaSel, rackCodigo: rackSel.codigo, rackTipo: rackSel.tipo })}>
                  {ehEstante(rackSel.tipo) ? 'Abrir caixa (guardar, tirar, mínimo)' : !vagaCheia(vagaSel) ? `Guardar / tirar ${item.um}` : `Tirar ${item.um}`}
                </Button>
              </>
            ) : (
              <ResumoRack rack={rackSel} />
            )}
          </div>
        )}
        {organizando && selecao && rackSel && (
          <div className="absolute right-3 top-3 rounded-lg bg-dark-900/90 px-3 py-2 text-xs text-dark-100">
            Selecionado: <b>{rackSel.codigo}</b>
          </div>
        )}
      </div>

      {vagaAberta && <ModalVaga vaga={vagaAberta.vaga} rackCodigo={vagaAberta.rackCodigo} rackTipo={vagaAberta.rackTipo} onClose={() => setVagaAberta(null)} />}
    </div>
  )
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block w-3 h-3 rounded-sm ${cor}`} /> {texto}
    </span>
  )
}

function ResumoRack({ rack }: { rack: Rack }) {
  const livres = rack.vagas.filter((v) => situacaoVaga(v) === 'disponivel').length
  const maquinas = rack.vagas.reduce((s, v) => s + v.maquinas.length, 0)
  const est = ehEstante(rack.tipo)
  return (
    <div className="text-xs text-dark-300 space-y-1">
      <p>{andaresRack(rack)} {est ? 'nível(is)' : 'andar(es)'} · {rack.vagas.length} {est ? 'caixas' : 'vagas'}</p>
      {est && rack.vagas.some((v) => faltaNaCaixa(v)) && <p className="text-red-400">{rack.vagas.filter((v) => faltaNaCaixa(v)).length} caixa(s) abaixo do mínimo</p>}
      <p>{livres} livre(s) · {maquinas} guardado(s)</p>
      {rack.observacoes && <p className="text-dark-400">{rack.observacoes}</p>}
      <p className="text-dark-500 pt-1">Clique {est ? 'numa caixa' : 'numa vaga ou item'} para ver o que tem nela.</p>
    </div>
  )
}
