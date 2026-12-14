import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Folder, FolderPlus, FolderUp, FolderInput, Upload, Download, Trash2, ChevronRight, Home,
  FileImage, FileVideo, FileText, File as FileIcon, Users, Pencil, Eye, EyeOff, Lock, MessageCircle, ExternalLink, CloudUpload, HardDrive, CheckSquare, Square, X, Search,
} from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import { Input } from '../components/ui/Input'
import Select from '../components/ui/Select'
import { formatDateTime } from '../lib/utils'
import { buildNotificarAnexoWaLink } from '../lib/marketingWhatsapp'

// Renderiza cada página do PDF num <canvas> → vira <img> (PNG). Não usa o
// visualizador nativo de PDF do navegador (iframe) de propósito: no celular
// (principalmente iOS Safari) PDF dentro de iframe muitas vezes só fica em
// branco ou nem carrega — funcionava no desktop mas não no celular, achado
// do João, 2026-09-05. Desenhando a página como imagem funciona igual nos
// dois, e de quebra não tem toolbar nativa nenhuma pra se preocupar em
// esconder (era o problema anterior do botão de baixar embutido no PDF).
//
// `pdfjs-dist` (~600KB gzipado) é importado dinamicamente aqui dentro, não
// no topo do arquivo — o app inteiro não tem code-splitting por rota, um
// import estático pesaria no carregamento de TODAS as páginas do CRM pra
// uma biblioteca que só serve pra essa prévia específica.
function VisualizadorPdf({ blob }: { blob: Blob }) {
  const [paginas, setPaginas] = useState<string[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let cancelado = false
    setPaginas([])
    setErro(null)
    setCarregando(true)
    Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.mjs?url'), blob.arrayBuffer()])
      .then(async ([pdfjsLib, workerUrlModule, buf]) => {
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlModule.default
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise
        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelado) return
          const page = await pdf.getPage(i)
          const viewport = page.getViewport({ scale: 1.5 })
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          const ctx = canvas.getContext('2d')
          if (!ctx) continue
          await page.render({ canvasContext: ctx, canvas, viewport }).promise
          if (cancelado) return
          const dataUrl = canvas.toDataURL('image/png')
          setPaginas((prev) => [...prev, dataUrl])
        }
      })
      .catch(() => { if (!cancelado) setErro('Não foi possível abrir esse PDF pra visualização') })
      .finally(() => { if (!cancelado) setCarregando(false) })
    return () => { cancelado = true }
  }, [blob])

  if (erro) return <p className="text-red-400 text-sm">{erro}</p>
  return (
    <div className="space-y-3 w-full max-h-[70vh] overflow-y-auto">
      {paginas.map((src, i) => (
        <img key={i} src={src} alt={`Página ${i + 1}`} className="w-full rounded-lg select-none" draggable={false} />
      ))}
      {carregando && <p className="text-dark-400 text-sm text-center py-2">Carregando página {paginas.length + 1}...</p>}
    </div>
  )
}

function formatarTamanho(bytes: number | null | undefined): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function IconeArquivo({ tipo }: { tipo: string | null | undefined }) {
  if (tipo?.startsWith('image/')) return <FileImage size={22} className="text-cyan-400" />
  if (tipo?.startsWith('video/')) return <FileVideo size={22} className="text-purple-400" />
  if (tipo === 'application/pdf') return <FileText size={22} className="text-red-400" />
  return <FileIcon size={22} className="text-dark-400" />
}

// Miniatura de verdade pra imagem (pedido do João, 2026-10-08: com vários
// arquivos de nome parecido tipo "VENTOINHA 15HP.png"/"EIXO 15HP.png", o
// ícone genérico não ajudava a diferenciar sem abrir um por um) — vídeo/PDF/
// outros continuam só com o ícone, que já basta pra eles. Clicável, abre a
// mesma prévia do botão "olho".
function MiniaturaArquivo({
  tipo,
  nomeArmazenado,
  nomeOriginal,
  onClick,
}: {
  tipo: string | null | undefined
  nomeArmazenado: string | null
  nomeOriginal: string
  onClick: () => void
}) {
  if (tipo?.startsWith('image/') && nomeArmazenado) {
    return (
      <button
        onClick={onClick}
        className="w-11 h-11 rounded-lg overflow-hidden shrink-0 border border-dark-600 hover:border-gold-500 transition-colors"
        title={`Ver ${nomeOriginal}`}
      >
        <img src={`/uploads/${nomeArmazenado}`} alt={nomeOriginal} className="w-full h-full object-cover" loading="lazy" />
      </button>
    )
  }
  return (
    <div className="w-11 h-11 rounded-lg bg-dark-900/60 border border-dark-700 flex items-center justify-center shrink-0">
      <IconeArquivo tipo={tipo} />
    </div>
  )
}

async function uploadArquivoMarketing(file: File): Promise<{ path: string; nome: string; tipo: string; tamanho: number }> {
  const token = localStorage.getItem('odin_token')
  const form = new FormData()
  form.append('file', file)
  const res = await fetch('/upload/marketing-arquivo', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Falha ao enviar o arquivo')
  return { path: data.path, nome: data.nome, tipo: data.tipo, tamanho: data.tamanho }
}

// Modal de visualização — usada pra arquivo "somente visualização": busca o
// conteúdo pela rota autenticada (o front nunca fica sabendo o nome real em
// disco desse arquivo) e mostra sem oferecer link de download nenhum.
// Não é uma trava perfeita: quem está vendo sempre pode tirar print ou
// salvar pelo DevTools — só tira o "baixar com 1 clique".
function ModalVisualizarArquivo({ arquivo, onClose }: { arquivo: { id: number; nomeOriginal: string; tipoArquivo: string | null } | null; onClose: () => void }) {
  const [blob, setBlob] = useState<Blob | null>(null)
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (!arquivo) return
    let urlCriada: string | null = null
    setBlob(null)
    setBlobUrl(null)
    setErro(null)
    const token = localStorage.getItem('odin_token')
    fetch(`/marketing-arquivo/${arquivo.id}/conteudo`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Não foi possível carregar o arquivo (erro ${res.status})`)
        const b = await res.blob()
        if (b.size === 0) throw new Error('O arquivo veio vazio do servidor')
        setBlob(b)
        urlCriada = URL.createObjectURL(b)
        setBlobUrl(urlCriada)
      })
      .catch((e) => setErro(e.message))
    return () => {
      if (urlCriada) URL.revokeObjectURL(urlCriada)
    }
  }, [arquivo?.id])

  return (
    <Modal open={!!arquivo} onClose={onClose} title={arquivo?.nomeOriginal ?? ''} size="lg">
      <div className="flex items-center justify-center min-h-[300px]" onContextMenu={(e) => e.preventDefault()}>
        {erro && <p className="text-red-400 text-sm">{erro}</p>}
        {!erro && !blobUrl && <p className="text-dark-400 text-sm">Carregando...</p>}
        {/* Cadeia de ternários (em vez de blocos && separados) de propósito
            — com && separados, um `tipoArquivo` vazio/nulo/inesperado não
            batia em NENHUM bloco (nem no de "sem prévia", que também exigia
            `tipoArquivo` truthy) e a prévia ficava simplesmente em branco,
            sem nenhuma mensagem — achado do João, 2026-09-05. Assim sempre
            cai em algum ramo quando `blobUrl` existe. */}
        {blobUrl && blob && (
          arquivo?.tipoArquivo?.startsWith('image/') ? (
            <img src={blobUrl} alt={arquivo.nomeOriginal} className="max-h-[70vh] max-w-full rounded-lg select-none" draggable={false} />
          ) : arquivo?.tipoArquivo?.startsWith('video/') ? (
            <video src={blobUrl} controls controlsList="nodownload" playsInline className="max-h-[70vh] max-w-full rounded-lg" />
          ) : arquivo?.tipoArquivo === 'application/pdf' ? (
            <VisualizadorPdf blob={blob} />
          ) : (
            <p className="text-dark-400 text-sm">Esse tipo de arquivo não tem prévia — peça pro admin liberar o download.</p>
          )
        )}
      </div>
    </Modal>
  )
}

// Escolher quem pode ver uma pasta (e o que tem dentro dela) — pedido do
// João, 2026-09-11. Ninguém marcado = pasta aberta pra todo mundo da
// empresa (comportamento padrão, igual antes de existir esse controle).
function ModalAcessoPasta({ pasta, onClose }: { pasta: { id: number; nome: string } | null; onClose: () => void }) {
  const utils = trpc.useUtils()
  const { data: usuarios } = trpc.users.list.useQuery(undefined, { enabled: !!pasta })
  const { data: acesso, isLoading } = trpc.marketing.obterAcessoPasta.useQuery(
    { pastaId: pasta?.id ?? 0 },
    { enabled: !!pasta }
  )
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set())

  useEffect(() => {
    setSelecionados(new Set(acesso?.userIds ?? []))
  }, [acesso, pasta?.id])

  const salvarMut = trpc.marketing.definirAcessoPasta.useMutation({
    onSuccess() {
      toast.success(selecionados.size === 0 ? 'Pasta liberada pra todo mundo' : 'Acesso atualizado')
      utils.marketing.listarPastas.invalidate()
      onClose()
    },
    onError: (e) => toast.error(e.message),
  })

  function toggle(id: number) {
    setSelecionados((prev) => {
      const novo = new Set(prev)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return novo
    })
  }

  return (
    <Modal open={!!pasta} onClose={onClose} title={`Quem pode ver "${pasta?.nome ?? ''}"`} size="sm">
      <div className="p-5 space-y-3">
        <p className="text-xs text-dark-400">Ninguém marcado = pasta aberta pra todo mundo da empresa. Marque só quem deve ver esse conteúdo.</p>
        <div className="max-h-72 overflow-y-auto space-y-0.5 border border-dark-700 rounded-lg p-1.5">
          {isLoading ? (
            <p className="text-xs text-dark-500 p-2">Carregando...</p>
          ) : !usuarios?.length ? (
            <p className="text-xs text-dark-500 p-2">Nenhum usuário nesta empresa.</p>
          ) : (
            usuarios
              .filter((u) => u.isActive)
              .map((u) => (
                <label key={u.id} className="flex items-center gap-2 text-sm text-dark-200 px-2 py-1.5 rounded-lg hover:bg-dark-700/50 cursor-pointer">
                  <input type="checkbox" checked={selecionados.has(u.id)} onChange={() => toggle(u.id)} className="rounded accent-gold-500" />
                  <span className="flex-1 min-w-0 truncate">{u.name}</span>
                  <span className="text-[10px] text-dark-500 uppercase shrink-0">{u.role === 'admin' ? 'Admin' : 'Vendedor'}</span>
                </label>
              ))
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button
            className="flex-1"
            loading={salvarMut.isPending}
            onClick={() => pasta && salvarMut.mutate({ pastaId: pasta.id, userIds: Array.from(selecionados) })}
          >
            Salvar
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export default function MarketingArquivos() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const utils = trpc.useUtils()

  // "?pasta=<id>" — link direto pra uma pasta, sem passar pela raiz. Vem do
  // botão "Ver arquivo" do card de Solicitar Arte (o pedido aprovado com a
  // pasta final já vinculada, ver design.ts `arquivoPastaId`), mas serve
  // pra qualquer link externo/favorito também. Só lido na abertura da
  // página — depois disso a navegação por clique funciona normal.
  const [searchParams] = useSearchParams()
  const pastaParam = searchParams.get('pasta')
  const [pastaAtualId, setPastaAtualId] = useState<number | null>(pastaParam ? Number(pastaParam) : null)
  const [modalNovaPasta, setModalNovaPasta] = useState(false)
  const [nomeNovaPasta, setNomeNovaPasta] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [verDownloadsDe, setVerDownloadsDe] = useState<{ id: number; nome: string } | null>(null)
  const [renomeando, setRenomeando] = useState<{ tipo: 'pasta' | 'arquivo'; id: number; nome: string } | null>(null)
  const [movendo, setMovendo] = useState<{ tipo: 'pasta' | 'arquivo' | 'lote'; id: number; nome: string } | null>(null)
  // Seleção (João, 2026-11-16: "selecionar os arquivos para mover ou baixar
  // ou fazer alterações"). Vale só pra pasta aberta — limpa ao trocar.
  const [selArquivos, setSelArquivos] = useState<Set<number>>(new Set())
  const [selPastas, setSelPastas] = useState<Set<number>>(new Set())
  const [emLote, setEmLote] = useState(false)
  const [pastaDestinoEscolhida, setPastaDestinoEscolhida] = useState('')
  const [gerenciandoAcesso, setGerenciandoAcesso] = useState<{ id: number; nome: string } | null>(null)
  const [somenteVisualizacaoUpload, setSomenteVisualizacaoUpload] = useState(false)
  const [visualizando, setVisualizando] = useState<{ id: number; nomeOriginal: string; tipoArquivo: string | null } | null>(null)
  const [progressoUpload, setProgressoUpload] = useState<{ atual: number; total: number } | null>(null)
  const [notificando, setNotificando] = useState<{ nomeOriginal: string; enviadoPorUser: { name: string } | null } | null>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  // Barra de pesquisa (pedido do João, 2026-12-14): procura pastas e
  // arquivos em todas as pastas da empresa, não só na aberta. Espera parar
  // de digitar 300 ms antes de buscar.
  const [busca, setBusca] = useState('')
  const [buscaAtiva, setBuscaAtiva] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setBuscaAtiva(busca.trim()), 300)
    return () => clearTimeout(t)
  }, [busca])
  const buscando = buscaAtiva.length >= 2
  const { data: resultadoBusca, isFetching: procurando } = trpc.marketing.buscar.useQuery(
    { texto: buscaAtiva },
    { enabled: buscando, placeholderData: (anterior) => anterior }
  )
  function irParaPasta(id: number | null) {
    setBusca('')
    setBuscaAtiva('')
    setPastaAtualId(id)
  }

  // `webkitdirectory`/`directory` não são atributos reconhecidos pelo React
  // (não fazem parte do HTML padrão, embora todo navegador grande os
  // suporte) — por isso setados direto no elemento em vez de como prop JSX.
  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '')
    folderInputRef.current?.setAttribute('directory', '')
  }, [])

  const argPasta = { pastaId: pastaAtualId ?? undefined }
  const { data: pastas, isLoading: carregandoPastas, error: erroPastas } = trpc.marketing.listarPastas.useQuery(argPasta)
  const { data: arquivos, isLoading: carregandoArquivos } = trpc.marketing.listarArquivos.useQuery(argPasta)
  const { data: trilha } = trpc.marketing.caminhoPasta.useQuery({ pastaId: pastaAtualId! }, { enabled: pastaAtualId != null })
  // Google Drive (2026-10-21): link da pasta atual + se ela é restrita (aí
  // só admin recebe link — a equipe não teria acesso lá).
  const { data: drive } = trpc.marketing.linkDrive.useQuery(argPasta)
  const podeVerNoDrive = !!drive?.conectado && (!drive.restrita || isAdmin)
  const { data: todasPastas } = trpc.marketing.listarTodasPastas.useQuery(undefined, { enabled: isAdmin && !!movendo })
  const { data: todosUsuarios } = trpc.users.list.useQuery()
  const nomePastaAtual = pastaAtualId == null ? 'Raiz' : (trilha?.[trilha.length - 1]?.nome ?? '')
  // Só admin com WhatsApp cadastrado (em Usuários) pode receber o aviso —
  // sem filtro de ativo/inativo de propósito, não vale a pena esconder um
  // admin que ainda não desativou a conta por esquecimento.
  const adminsComWhatsapp = (todosUsuarios ?? []).filter((u) => u.role === 'admin' && u.whatsapp)

  function notificarAdmin(admin: { id: number; name: string; whatsapp: string | null }) {
    if (!notificando || !admin.whatsapp) return
    const pastaUrl = `${window.location.origin}/${isAdmin ? 'admin' : 'vendedor'}/arquivos${pastaAtualId != null ? `?pasta=${pastaAtualId}` : ''}`
    const link = buildNotificarAnexoWaLink({
      adminWhatsapp: admin.whatsapp,
      nomeArquivo: notificando.nomeOriginal,
      pastaNome: nomePastaAtual,
      pastaUrl,
      enviadoPor: notificando.enviadoPorUser?.name ?? user?.name ?? 'Alguém',
    })
    window.open(link, '_blank')
    setNotificando(null)
  }

  // Link direto (ou volta atrás no navegador) pra uma pasta que não existe
  // mais/foi apagada/perdeu o acesso — sem isso a página ficava travada
  // numa pasta inválida sem explicar por quê.
  useEffect(() => {
    if (erroPastas && pastaAtualId != null) {
      toast.error(erroPastas.message || 'Essa pasta não existe mais ou você não tem mais acesso a ela.')
      setPastaAtualId(null)
    }
  }, [erroPastas, pastaAtualId])

  useEffect(() => {
    setSelArquivos(new Set())
    setSelPastas(new Set())
  }, [pastaAtualId])

  function invalidarLista() {
    utils.marketing.listarPastas.invalidate(argPasta)
    utils.marketing.listarArquivos.invalidate(argPasta)
  }

  const criarPastaMut = trpc.marketing.criarPasta.useMutation({
    onSuccess() {
      toast.success('Pasta criada')
      setModalNovaPasta(false)
      setNomeNovaPasta('')
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const renomearPastaMut = trpc.marketing.renomearPasta.useMutation({
    onSuccess() {
      toast.success('Pasta renomeada')
      setRenomeando(null)
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const renomearArquivoMut = trpc.marketing.renomearArquivo.useMutation({
    onSuccess() {
      toast.success('Arquivo renomeado')
      setRenomeando(null)
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const excluirPastaMut = trpc.marketing.excluirPasta.useMutation({
    onSuccess() {
      toast.success('Pasta excluída')
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  function fecharMover() {
    setMovendo(null)
    setPastaDestinoEscolhida('')
  }
  const moverPastaMut = trpc.marketing.moverPasta.useMutation({
    onSuccess() {
      toast.success('Pasta movida')
      fecharMover()
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const moverArquivoMut = trpc.marketing.moverArquivo.useMutation({
    onSuccess() {
      toast.success('Arquivo movido')
      fecharMover()
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const registrarArquivoMut = trpc.marketing.registrarArquivo.useMutation()
  const garantirCaminhoPastaMut = trpc.marketing.garantirCaminhoPasta.useMutation()
  const alternarVisualizacaoMut = trpc.marketing.alternarVisualizacao.useMutation({
    onSuccess() {
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const excluirArquivoMut = trpc.marketing.excluirArquivo.useMutation({
    onSuccess() {
      toast.success('Arquivo excluído')
      invalidarLista()
    },
    onError: (e) => toast.error(e.message),
  })
  const prepararDownloadMut = trpc.marketing.prepararDownload.useMutation()
  // Versões "mudas" pra ação em lote (sem um aviso por item).
  const moverArquivoLote = trpc.marketing.moverArquivo.useMutation()
  const moverPastaLote = trpc.marketing.moverPasta.useMutation()
  const excluirArquivoLote = trpc.marketing.excluirArquivo.useMutation()
  const excluirPastaLote = trpc.marketing.excluirPasta.useMutation()
  const visualizacaoLote = trpc.marketing.alternarVisualizacao.useMutation()
  const { data: downloadsDoArquivo } = trpc.marketing.listarDownloads.useQuery(
    { arquivoId: verDownloadsDe?.id ?? 0 },
    { enabled: !!verDownloadsDe }
  )

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivosSelecionados = Array.from(e.target.files ?? [])
    if (!arquivosSelecionados.length) return
    setEnviando(true)
    let falhas = 0
    for (let i = 0; i < arquivosSelecionados.length; i++) {
      const file = arquivosSelecionados[i]
      setProgressoUpload({ atual: i + 1, total: arquivosSelecionados.length })
      try {
        const up = await uploadArquivoMarketing(file)
        await registrarArquivoMut.mutateAsync({
          pastaId: pastaAtualId ?? undefined,
          nomeOriginal: up.nome,
          nomeArmazenado: up.path.replace('/uploads/', ''),
          tipoArquivo: up.tipo,
          tamanhoBytes: up.tamanho,
          somenteVisualizacao: somenteVisualizacaoUpload,
        })
      } catch (err: any) {
        falhas++
        toast.error(`Falha ao enviar "${file.name}": ${err.message}`)
      }
    }
    setEnviando(false)
    setProgressoUpload(null)
    e.target.value = ''
    if (falhas === 0) toast.success('Upload concluído')
    else toast.error(`${falhas} de ${arquivosSelecionados.length} arquivo(s) falharam`)
    invalidarLista()
  }

  // Envio de PASTA inteira — o navegador entrega os arquivos com
  // `webkitRelativePath` tipo "Catálogo 2026/Fotos/produto1.jpg". Recria
  // essa estrutura como pastas de verdade (reaproveitando pasta já
  // existente com o mesmo nome, não duplica) e sobe cada arquivo dentro da
  // pasta certa. Pastas vazias (sem nenhum arquivo dentro, em nenhum
  // nível) não aparecem pro navegador — não tem como recriar essas, é uma
  // limitação de toda ferramenta de upload de pasta na web, não só daqui.
  async function handleUploadPasta(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivosSelecionados = Array.from(e.target.files ?? [])
    if (!arquivosSelecionados.length) return
    setEnviando(true)
    const cachePastas = new Map<string, number>()
    let falhas = 0
    for (let i = 0; i < arquivosSelecionados.length; i++) {
      const file = arquivosSelecionados[i]
      setProgressoUpload({ atual: i + 1, total: arquivosSelecionados.length })
      try {
        const caminhoRelativo = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
        const segmentos = caminhoRelativo.split('/').slice(0, -1) // tira o nome do arquivo, sobra só as pastas
        let pastaIdAlvo = pastaAtualId ?? undefined
        if (segmentos.length) {
          const chave = segmentos.join('/')
          const emCache = cachePastas.get(chave)
          if (emCache !== undefined) {
            pastaIdAlvo = emCache
          } else {
            const resultado = await garantirCaminhoPastaMut.mutateAsync({ caminho: segmentos, pastaPaiId: pastaAtualId ?? undefined })
            pastaIdAlvo = resultado.pastaId
            cachePastas.set(chave, resultado.pastaId)
          }
        }
        const up = await uploadArquivoMarketing(file)
        await registrarArquivoMut.mutateAsync({
          pastaId: pastaIdAlvo,
          nomeOriginal: up.nome,
          nomeArmazenado: up.path.replace('/uploads/', ''),
          tipoArquivo: up.tipo,
          tamanhoBytes: up.tamanho,
          somenteVisualizacao: somenteVisualizacaoUpload,
        })
      } catch (err: any) {
        falhas++
        toast.error(`Falha ao enviar "${file.name}": ${err.message}`)
      }
    }
    setEnviando(false)
    setProgressoUpload(null)
    e.target.value = ''
    if (falhas === 0) toast.success('Pasta enviada')
    else toast.error(`${falhas} de ${arquivosSelecionados.length} arquivo(s) falharam`)
    invalidarLista()
  }

  // Download de verdade (João, 2026-11-16): antes abria /uploads numa aba e
  // foto/PDF/vídeo só eram MOSTRADOS. Agora o servidor manda como anexo, com
  // o nome original; vários arquivos vêm num .zip.
  async function baixarIds(ids: number[]) {
    if (!ids.length) return
    const carregando = toast.loading(ids.length > 1 ? `Preparando ${ids.length} arquivos...` : 'Preparando download...')
    try {
      const r = await prepararDownloadMut.mutateAsync({ arquivoIds: ids })
      const a = document.createElement('a')
      a.href = r.url
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
      toast.success(r.total > 1 ? `Baixando ${r.total} arquivos (.zip)` : 'Download iniciado', { id: carregando })
      if (r.bloqueados) toast(`${r.bloqueados} arquivo(s) só de visualização ficaram de fora`)
      utils.marketing.listarArquivos.invalidate(argPasta)
    } catch (e) {
      toast.error((e as Error).message, { id: carregando })
    }
  }
  function baixar(arquivo: { id: number }) {
    baixarIds([arquivo.id])
  }

  const podeBaixar = (a: { somenteVisualizacao: boolean }) => isAdmin || !a.somenteVisualizacao
  const podeSelecionarArquivo = (a: { somenteVisualizacao: boolean }) => isAdmin || podeBaixar(a)
  const arquivosSelecionaveis = (arquivos ?? []).filter(podeSelecionarArquivo)
  const totalSelecionado = selArquivos.size + selPastas.size
  const tudoSelecionado =
    arquivosSelecionaveis.every((a) => selArquivos.has(a.id)) && (!isAdmin || (pastas ?? []).every((p) => selPastas.has(p.id))) && totalSelecionado > 0
  function alternar(set: Set<number>, setter: (s: Set<number>) => void, id: number) {
    const n = new Set(set)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setter(n)
  }
  function selecionarTudo() {
    if (tudoSelecionado) {
      setSelArquivos(new Set())
      setSelPastas(new Set())
      return
    }
    setSelArquivos(new Set(arquivosSelecionaveis.map((a) => a.id)))
    if (isAdmin) setSelPastas(new Set((pastas ?? []).map((p) => p.id)))
  }
  function limparSelecao() {
    setSelArquivos(new Set())
    setSelPastas(new Set())
  }
  const idsBaixaveisSelecionados = (arquivos ?? []).filter((a) => selArquivos.has(a.id) && podeBaixar(a)).map((a) => a.id)

  // Ações em lote: uma chamada por item, reaproveitando as mesmas checagens
  // do servidor (pasta dentro dela mesma, acesso etc.). Se algum falhar, os
  // outros seguem e o erro aparece no fim.
  async function emCadaUm(itens: { tipo: 'pasta' | 'arquivo'; id: number }[], fazer: (i: { tipo: 'pasta' | 'arquivo'; id: number }) => Promise<unknown>, ok: string) {
    setEmLote(true)
    const erros: string[] = []
    for (const i of itens) {
      try {
        await fazer(i)
      } catch (e) {
        erros.push((e as Error).message)
      }
    }
    setEmLote(false)
    invalidarLista()
    utils.marketing.listarTodasPastas.invalidate()
    if (erros.length) toast.error(`${itens.length - erros.length} de ${itens.length} feitos. Erro: ${[...new Set(erros)].join(' · ')}`)
    else toast.success(ok)
    limparSelecao()
  }
  function itensSelecionados() {
    return [...[...selPastas].map((id) => ({ tipo: 'pasta' as const, id })), ...[...selArquivos].map((id) => ({ tipo: 'arquivo' as const, id }))]
  }
  async function moverSelecionados(pastaDestinoId: number | undefined) {
    const itens = itensSelecionados().filter((i) => !(i.tipo === 'pasta' && i.id === pastaDestinoId))
    await emCadaUm(
      itens,
      (i) => (i.tipo === 'arquivo' ? moverArquivoLote.mutateAsync({ id: i.id, pastaDestinoId }) : moverPastaLote.mutateAsync({ id: i.id, pastaDestinoId })),
      `${itens.length} ${itens.length === 1 ? 'item movido' : 'itens movidos'}`
    )
    fecharMover()
  }
  function excluirSelecionados() {
    const itens = itensSelecionados()
    const txtPastas = selPastas.size ? ` (inclui ${selPastas.size} pasta(s) — apaga também tudo que estiver dentro delas)` : ''
    if (!confirm(`Excluir ${itens.length} ${itens.length === 1 ? 'item' : 'itens'}${txtPastas}?`)) return
    emCadaUm(
      itens,
      (i) => (i.tipo === 'arquivo' ? excluirArquivoLote.mutateAsync({ id: i.id }) : excluirPastaLote.mutateAsync({ id: i.id })),
      `${itens.length} ${itens.length === 1 ? 'item excluído' : 'itens excluídos'}`
    )
  }
  function visualizacaoSelecionados(somenteVisualizacao: boolean) {
    const itens = [...selArquivos].map((id) => ({ tipo: 'arquivo' as const, id }))
    emCadaUm(
      itens,
      (i) => visualizacaoLote.mutateAsync({ id: i.id, somenteVisualizacao }),
      somenteVisualizacao ? `Download bloqueado em ${itens.length} arquivo(s)` : `Download liberado em ${itens.length} arquivo(s)`
    )
  }

  const carregando = carregandoPastas || carregandoArquivos

  return (
    <div className="p-6">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
        <h1 className="font-heading text-2xl text-dark-50 font-bold flex items-center gap-3 flex-wrap">
          Arquivos/Mídia
          {drive?.url && (
            <a
              href={drive.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-dark-600 bg-dark-800 text-dark-100 hover:border-gold-500 hover:text-gold-400 transition-colors"
              title={`Abrir "${nomePastaAtual}" no Google Drive`}
            >
              <HardDrive size={14} className="text-gold-400" />
              Abrir no Google Drive
              <ExternalLink size={13} />
            </a>
          )}
          {drive?.conectado && !drive.url && (!drive.restrita || isAdmin) && (
            <span className="text-xs font-normal text-dark-400 flex items-center gap-1">
              <CloudUpload size={13} /> enviando pro Google Drive…
            </span>
          )}
        </h1>
        {isAdmin && (
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-dark-400 cursor-pointer select-none" title="Quem não é admin só vai poder visualizar, sem botão de baixar">
              <input type="checkbox" checked={somenteVisualizacaoUpload} onChange={(e) => setSomenteVisualizacaoUpload(e.target.checked)} className="accent-gold-600" />
              Somente visualização
            </label>
            <Button size="sm" variant="secondary" onClick={() => setModalNovaPasta(true)}>
              <FolderPlus size={14} className="mr-1" /> Nova pasta
            </Button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-dark-700 hover:bg-dark-600 text-dark-100 border border-dark-600 font-medium cursor-pointer transition-colors">
              <FolderUp size={14} /> {enviando ? 'Enviando...' : 'Enviar pasta'}
              <input ref={folderInputRef} type="file" multiple className="hidden" onChange={handleUploadPasta} disabled={enviando} />
            </label>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-gold-600 hover:bg-gold-700 text-dark-950 font-medium cursor-pointer transition-colors">
              <Upload size={14} /> {enviando ? 'Enviando...' : 'Enviar arquivo'}
              <input type="file" multiple className="hidden" onChange={handleUpload} disabled={enviando} />
            </label>
          </div>
        )}
      </div>

      {progressoUpload && (
        <p className="text-xs text-dark-400 mb-3">Enviando arquivo {progressoUpload.atual} de {progressoUpload.total}...</p>
      )}

      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm text-dark-400 mb-5 flex-wrap">
        <button onClick={() => setPastaAtualId(null)} className="flex items-center gap-1 hover:text-gold-400 transition-colors">
          <Home size={13} /> Raiz
        </button>
        {trilha?.map((p) => (
          <span key={p.id} className="flex items-center gap-1.5">
            <ChevronRight size={13} />
            <button onClick={() => setPastaAtualId(p.id)} className="hover:text-gold-400 transition-colors">
              {p.nome}
            </button>
          </span>
        ))}
      </div>

      <div className="relative mb-4 max-w-xl">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-400 pointer-events-none" />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setBusca('') }}
          placeholder="Pesquisar pastas e arquivos (em todas as pastas)..."
          className="w-full pl-9 pr-9 py-2 rounded-lg bg-dark-800 border border-dark-600 text-sm text-dark-100 placeholder:text-dark-500 focus:outline-none focus:border-gold-500"
        />
        {busca && (
          <button onClick={() => setBusca('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-dark-400 hover:text-dark-100 p-1" title="Limpar pesquisa">
            <X size={15} />
          </button>
        )}
      </div>

      {busca.trim().length === 1 && <p className="text-xs text-dark-500 -mt-2 mb-4">Digite pelo menos 2 letras.</p>}

      {buscando && (
        <div className="space-y-5">
          {!resultadoBusca ? (
            <p className="text-dark-400 text-sm">Procurando...</p>
          ) : resultadoBusca.pastas.length === 0 && resultadoBusca.arquivos.length === 0 ? (
            <p className="text-dark-400 text-sm">Nada encontrado com "{buscaAtiva}".</p>
          ) : (
            <>
              <p className="text-xs text-dark-400">
                {resultadoBusca.pastas.length} {resultadoBusca.pastas.length === 1 ? 'pasta' : 'pastas'} e {resultadoBusca.arquivos.length}{' '}
                {resultadoBusca.arquivos.length === 1 ? 'arquivo' : 'arquivos'} com "{buscaAtiva}"
                {resultadoBusca.maisResultados && ' — mostrando só os primeiros 60; escreva mais para afinar'}
                {procurando && ' · atualizando...'}
              </p>
              {resultadoBusca.pastas.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {resultadoBusca.pastas.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => irParaPasta(p.id)}
                      className="bg-dark-800 border border-dark-600 rounded-xl p-4 flex items-center gap-3 hover:border-gold-600/40 transition-colors text-left"
                    >
                      <Folder size={26} className="text-gold-400 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="text-sm text-dark-100 font-medium flex items-center gap-1.5">
                          <span className="truncate">{p.nome}</span>
                          {p.restrita && <Lock size={11} className="text-amber-400 shrink-0" />}
                        </span>
                        <span className="block text-xs text-dark-500 truncate" title={p.caminho}>em {p.caminho}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {resultadoBusca.arquivos.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {resultadoBusca.arquivos.map((a) => (
                    <div key={a.id} className="bg-dark-800 border border-dark-600 rounded-xl p-4 flex flex-col gap-2">
                      <div className="flex items-center gap-3">
                        <MiniaturaArquivo
                          tipo={a.tipoArquivo}
                          nomeArmazenado={a.nomeArmazenado}
                          nomeOriginal={a.nomeOriginal}
                          onClick={() => setVisualizando({ id: a.id, nomeOriginal: a.nomeOriginal, tipoArquivo: a.tipoArquivo })}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-dark-100 font-medium truncate" title={a.nomeOriginal}>{a.nomeOriginal}</p>
                          <p className="text-xs text-dark-500">{formatarTamanho(a.tamanhoBytes)}</p>
                        </div>
                      </div>
                      <button onClick={() => irParaPasta(a.pastaId)} className="text-xs text-dark-400 hover:text-gold-400 text-left truncate flex items-center gap-1" title={`Abrir a pasta ${a.caminho}`}>
                        <Folder size={12} className="shrink-0" /> <span className="truncate">{a.caminho}</span>
                      </button>
                      <div className="flex items-center gap-3 mt-1">
                        <button
                          onClick={() => setVisualizando({ id: a.id, nomeOriginal: a.nomeOriginal, tipoArquivo: a.tipoArquivo })}
                          className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300"
                        >
                          <Eye size={13} /> Ver
                        </button>
                        {!(a.somenteVisualizacao && !isAdmin) && (
                          <button onClick={() => baixar(a)} className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300">
                            <Download size={13} /> Baixar
                          </button>
                        )}
                        {a.somenteVisualizacao && (
                          <span className="flex items-center gap-1 text-[11px] text-amber-400 ml-auto">
                            <Lock size={11} /> Somente visualização
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {!buscando && !carregando && (arquivosSelecionaveis.length > 0 || (isAdmin && (pastas?.length ?? 0) > 0)) && (
        <div
          className={`sticky top-0 z-20 mb-3 flex items-center gap-2 flex-wrap rounded-xl border px-3 py-2 text-sm ${
            totalSelecionado ? 'bg-dark-800 border-gold-600/50 shadow-lg' : 'border-transparent'
          }`}
        >
          <button onClick={selecionarTudo} className="flex items-center gap-1.5 text-dark-300 hover:text-gold-400">
            {tudoSelecionado ? <CheckSquare size={16} className="text-gold-400" /> : <Square size={16} />}
            {tudoSelecionado ? 'Desmarcar tudo' : 'Selecionar tudo'}
          </button>
          {totalSelecionado > 0 && (
            <>
              <span className="text-dark-100 font-semibold ml-1">
                {totalSelecionado} {totalSelecionado === 1 ? 'selecionado' : 'selecionados'}
              </span>
              <span className="flex-1" />
              <Button size="sm" disabled={!idsBaixaveisSelecionados.length || emLote} loading={prepararDownloadMut.isPending} onClick={() => baixarIds(idsBaixaveisSelecionados)}>
                <Download size={14} className="mr-1" />
                Baixar{idsBaixaveisSelecionados.length > 1 ? ` ${idsBaixaveisSelecionados.length} (.zip)` : ''}
              </Button>
              {isAdmin && (
                <>
                  <Button size="sm" variant="secondary" disabled={emLote} onClick={() => setMovendo({ tipo: 'lote', id: 0, nome: `${totalSelecionado} ${totalSelecionado === 1 ? 'item' : 'itens'}` })}>
                    <FolderInput size={14} className="mr-1" /> Mover
                  </Button>
                  {selArquivos.size > 0 && (
                    <>
                      <Button size="sm" variant="secondary" disabled={emLote} onClick={() => visualizacaoSelecionados(true)} title="Quem não é admin só vai poder visualizar">
                        <EyeOff size={14} className="mr-1" /> Bloquear download
                      </Button>
                      <Button size="sm" variant="secondary" disabled={emLote} onClick={() => visualizacaoSelecionados(false)}>
                        <Eye size={14} className="mr-1" /> Liberar download
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="secondary" disabled={emLote} onClick={excluirSelecionados} className="!text-red-400">
                    <Trash2 size={14} className="mr-1" /> Excluir
                  </Button>
                </>
              )}
              <button onClick={limparSelecao} className="text-dark-400 hover:text-dark-100 p-1" title="Limpar seleção">
                <X size={16} />
              </button>
            </>
          )}
          {emLote && <span className="text-xs text-dark-400">Aplicando...</span>}
        </div>
      )}

      {buscando ? null : carregando ? (
        <p className="text-dark-400 text-sm">Carregando...</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {pastas?.map((pasta) => (
            <div
              key={pasta.id}
              className={`bg-dark-800 border rounded-xl p-4 flex items-center gap-3 hover:border-gold-600/40 transition-colors cursor-pointer group ${selPastas.has(pasta.id) ? 'border-gold-500 ring-1 ring-gold-500/50' : 'border-dark-600'}`}
              onClick={() => (totalSelecionado > 0 && isAdmin ? alternar(selPastas, setSelPastas, pasta.id) : setPastaAtualId(pasta.id))}
            >
              {isAdmin && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    alternar(selPastas, setSelPastas, pasta.id)
                  }}
                  className={`shrink-0 ${selPastas.has(pasta.id) ? 'text-gold-400' : 'text-dark-500 hover:text-dark-200'}`}
                  title="Selecionar pasta"
                >
                  {selPastas.has(pasta.id) ? <CheckSquare size={17} /> : <Square size={17} />}
                </button>
              )}
              <Folder size={26} className="text-gold-400 shrink-0" />
              <span className="text-sm text-dark-100 font-medium flex-1 min-w-0 flex items-center gap-1.5">
                <span className="truncate">{pasta.nome}</span>
                {pasta.restrita && (
                  <span title="Só usuários específicos podem ver essa pasta">
                    <Lock size={11} className="text-amber-400 shrink-0" />
                  </span>
                )}
              </span>
              {isAdmin && (
                <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => setGerenciandoAcesso({ id: pasta.id, nome: pasta.nome })}
                    className={pasta.restrita ? 'text-amber-400 hover:text-amber-300' : 'text-dark-400 hover:text-gold-400'}
                    title="Gerenciar quem pode ver essa pasta"
                  >
                    <Users size={14} />
                  </button>
                  <button onClick={() => setRenomeando({ tipo: 'pasta', id: pasta.id, nome: pasta.nome })} className="text-dark-400 hover:text-gold-400">
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => setMovendo({ tipo: 'pasta', id: pasta.id, nome: pasta.nome })} className="text-dark-400 hover:text-gold-400" title="Mover pasta">
                    <FolderInput size={14} />
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`Excluir a pasta "${pasta.nome}"? Isso apaga também tudo que estiver dentro dela.`)) excluirPastaMut.mutate({ id: pasta.id })
                    }}
                    className="text-dark-400 hover:text-red-400"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </div>
          ))}

          {arquivos?.map((arquivo) => (
            <div
              key={arquivo.id}
              className={`bg-dark-800 border rounded-xl p-4 flex flex-col gap-2 ${selArquivos.has(arquivo.id) ? 'border-gold-500 ring-1 ring-gold-500/50' : 'border-dark-600'}`}
            >
              <div className="flex items-center gap-3">
                {podeSelecionarArquivo(arquivo) && (
                  <button
                    onClick={() => alternar(selArquivos, setSelArquivos, arquivo.id)}
                    className={`shrink-0 ${selArquivos.has(arquivo.id) ? 'text-gold-400' : 'text-dark-500 hover:text-dark-200'}`}
                    title="Selecionar arquivo"
                  >
                    {selArquivos.has(arquivo.id) ? <CheckSquare size={17} /> : <Square size={17} />}
                  </button>
                )}
                <MiniaturaArquivo
                  tipo={arquivo.tipoArquivo}
                  nomeArmazenado={arquivo.nomeArmazenado}
                  nomeOriginal={arquivo.nomeOriginal}
                  onClick={() => setVisualizando({ id: arquivo.id, nomeOriginal: arquivo.nomeOriginal, tipoArquivo: arquivo.tipoArquivo })}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-dark-100 font-medium truncate" title={arquivo.nomeOriginal}>{arquivo.nomeOriginal}</p>
                  <p className="text-xs text-dark-500">{formatarTamanho(arquivo.tamanhoBytes)}</p>
                </div>
              </div>
              <p className="text-xs text-dark-500">
                Enviado por {arquivo.enviadoPorUser?.name ?? '—'} · {formatDateTime(arquivo.createdAt)}
              </p>
              {arquivo.somenteVisualizacao && (
                <span className="flex items-center gap-1 text-[11px] text-amber-400 w-fit">
                  <Lock size={11} /> Somente visualização
                </span>
              )}
              <div className="flex items-center justify-between gap-2 mt-1">
                {arquivo.somenteVisualizacao && !isAdmin ? (
                  <button
                    onClick={() => setVisualizando({ id: arquivo.id, nomeOriginal: arquivo.nomeOriginal, tipoArquivo: arquivo.tipoArquivo })}
                    className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300"
                  >
                    <Eye size={13} /> Visualizar
                  </button>
                ) : (
                  <button onClick={() => baixar(arquivo)} className="flex items-center gap-1 text-xs font-semibold text-gold-400 hover:text-gold-300">
                    <Download size={13} /> Baixar
                  </button>
                )}
                <div className="flex items-center gap-2">
                  {podeVerNoDrive && arquivo.driveFileId && (
                    <a
                      href={`https://drive.google.com/file/d/${arquivo.driveFileId}/view`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-dark-400 hover:text-gold-400"
                      title="Ver no Google Drive"
                    >
                      <ExternalLink size={13} />
                    </a>
                  )}
                  {isAdmin && drive?.conectado && !arquivo.driveFileId && (
                    <span className="text-dark-500" title={arquivo.driveErro ? `Não foi pro Drive: ${arquivo.driveErro}` : 'Enviando pro Google Drive…'}>
                      <CloudUpload size={13} className={arquivo.driveErro ? 'text-red-400' : ''} />
                    </span>
                  )}
                  <button
                    onClick={() => setNotificando(arquivo)}
                    className="text-dark-400 hover:text-green-400"
                    title="Notificar anexo no WhatsApp"
                  >
                    <MessageCircle size={13} />
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => setRenomeando({ tipo: 'arquivo', id: arquivo.id, nome: arquivo.nomeOriginal })}
                      className="text-dark-400 hover:text-gold-400"
                      title="Renomear arquivo"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      onClick={() => setMovendo({ tipo: 'arquivo', id: arquivo.id, nome: arquivo.nomeOriginal })}
                      className="text-dark-400 hover:text-gold-400"
                      title="Mover arquivo"
                    >
                      <FolderInput size={13} />
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      onClick={() => alternarVisualizacaoMut.mutate({ id: arquivo.id, somenteVisualizacao: !arquivo.somenteVisualizacao })}
                      className="text-dark-400 hover:text-amber-400"
                      title={arquivo.somenteVisualizacao ? 'Liberar download' : 'Bloquear download (somente visualização)'}
                    >
                      {arquivo.somenteVisualizacao ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      onClick={() => setVerDownloadsDe({ id: arquivo.id, nome: arquivo.nomeOriginal })}
                      className="flex items-center gap-1 text-xs text-dark-400 hover:text-dark-200"
                      title="Ver quem baixou"
                    >
                      <Users size={13} /> {arquivo.totalDownloads}
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      onClick={() => {
                        if (confirm(`Excluir o arquivo "${arquivo.nomeOriginal}"?`)) excluirArquivoMut.mutate({ id: arquivo.id })
                      }}
                      className="text-dark-400 hover:text-red-400"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}

          {pastas?.length === 0 && arquivos?.length === 0 && (
            <p className="text-dark-500 text-sm col-span-full py-8 text-center">
              {isAdmin ? 'Nada aqui ainda — crie uma pasta ou envie um arquivo.' : 'Nada aqui ainda.'}
            </p>
          )}
        </div>
      )}

      <Modal open={modalNovaPasta} onClose={() => setModalNovaPasta(false)} title="Nova pasta" size="sm">
        <div className="space-y-4">
          <Input label="Nome da pasta" value={nomeNovaPasta} onChange={(e) => setNomeNovaPasta(e.target.value)} autoFocus />
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setModalNovaPasta(false)}>Cancelar</Button>
            <Button
              className="flex-1"
              loading={criarPastaMut.isPending}
              disabled={!nomeNovaPasta.trim()}
              onClick={() => criarPastaMut.mutate({ nome: nomeNovaPasta.trim(), pastaPaiId: pastaAtualId ?? undefined })}
            >
              Criar
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={!!renomeando} onClose={() => setRenomeando(null)} title={renomeando?.tipo === 'arquivo' ? 'Renomear arquivo' : 'Renomear pasta'} size="sm">
        {renomeando && (
          <div className="space-y-4">
            <Input
              label={renomeando.tipo === 'arquivo' ? 'Nome do arquivo' : 'Nome da pasta'}
              value={renomeando.nome}
              onChange={(e) => setRenomeando({ ...renomeando, nome: e.target.value })}
              autoFocus
            />
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setRenomeando(null)}>Cancelar</Button>
              <Button
                className="flex-1"
                loading={renomearPastaMut.isPending || renomearArquivoMut.isPending}
                disabled={!renomeando.nome.trim()}
                onClick={() =>
                  renomeando.tipo === 'arquivo'
                    ? renomearArquivoMut.mutate({ id: renomeando.id, nome: renomeando.nome.trim() })
                    : renomearPastaMut.mutate({ id: renomeando.id, nome: renomeando.nome.trim() })
                }
              >
                Salvar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!movendo} onClose={fecharMover} title={movendo?.tipo === 'lote' ? `Mover ${movendo.nome}` : movendo?.tipo === 'arquivo' ? `Mover "${movendo?.nome ?? ''}"` : `Mover pasta "${movendo?.nome ?? ''}"`} size="sm">
        {movendo && (
          <div className="space-y-4">
            <Select
              label="Pasta de destino"
              value={pastaDestinoEscolhida}
              onChange={(e) => setPastaDestinoEscolhida(e.target.value)}
              placeholder="Raiz (fora de qualquer pasta)"
              options={(todasPastas ?? [])
                .filter((p) => !(movendo.tipo === 'pasta' && p.id === movendo.id) && !(movendo.tipo === 'lote' && selPastas.has(p.id)))
                .map((p) => ({ value: String(p.id), label: p.caminho }))}
            />
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={fecharMover}>Cancelar</Button>
              <Button
                className="flex-1"
                loading={moverPastaMut.isPending || moverArquivoMut.isPending || emLote}
                onClick={() => {
                  const pastaDestinoId = pastaDestinoEscolhida ? Number(pastaDestinoEscolhida) : undefined
                  if (movendo.tipo === 'lote') moverSelecionados(pastaDestinoId)
                  else if (movendo.tipo === 'arquivo') moverArquivoMut.mutate({ id: movendo.id, pastaDestinoId })
                  else moverPastaMut.mutate({ id: movendo.id, pastaDestinoId })
                }}
              >
                Mover
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!verDownloadsDe} onClose={() => setVerDownloadsDe(null)} title={`Quem baixou "${verDownloadsDe?.nome ?? ''}"`} size="sm">
        <div className="space-y-2">
          {downloadsDoArquivo?.length ? (
            downloadsDoArquivo.map((d) => (
              <div key={d.id} className="flex items-center justify-between text-sm border-b border-dark-700 pb-2">
                <span className="text-dark-100">{d.user?.name ?? 'Usuário removido'}</span>
                <span className="text-dark-500 text-xs">{formatDateTime(d.baixadoEm)}</span>
              </div>
            ))
          ) : (
            <p className="text-dark-500 text-sm">Ninguém baixou esse arquivo ainda.</p>
          )}
        </div>
      </Modal>

      <ModalVisualizarArquivo arquivo={visualizando} onClose={() => setVisualizando(null)} />
      <ModalAcessoPasta pasta={gerenciandoAcesso} onClose={() => setGerenciandoAcesso(null)} />

      <Modal open={!!notificando} onClose={() => setNotificando(null)} title={`Notificar "${notificando?.nomeOriginal ?? ''}"`} size="sm">
        <p className="text-xs text-dark-500 mb-3">Escolha pra quem avisar no WhatsApp:</p>
        <div className="space-y-1">
          {adminsComWhatsapp.map((admin) => (
            <button
              key={admin.id}
              onClick={() => notificarAdmin(admin)}
              className="w-full flex items-center gap-2 text-left text-sm text-dark-100 hover:bg-dark-700/50 rounded-lg px-3 py-2"
            >
              <MessageCircle size={14} className="text-green-500 shrink-0" />
              {admin.name}
            </button>
          ))}
          {!adminsComWhatsapp.length && (
            <p className="text-dark-500 text-sm">Nenhum admin com WhatsApp cadastrado (cadastre em Usuários).</p>
          )}
        </div>
      </Modal>
    </div>
  )
}
