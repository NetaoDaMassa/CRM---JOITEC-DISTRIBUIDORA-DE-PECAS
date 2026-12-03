import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ChevronRight, AlertCircle, MessageSquareWarning, Zap, FileText, MessageCircle, ArrowRight, ArrowLeft, RefreshCcw, Pencil, Trash2, Copy, Upload, CheckCircle2 } from 'lucide-react'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import { timeAgo, formatDateTime } from '../lib/utils'
import { Badge } from './ui/Badge'
import Button from './ui/Button'
import Modal from './ui/Modal'
import { Input } from './ui/Input'
import { AvatarIniciais } from './ui/Visual'
import { SeloPreCadastro } from './propostas/CompletarCadastroOdin'
import { CabecalhoColuna, Pilula, corIdade, diasDesdeData } from './painel/PainelVisual'
import { PROPOSTA_BOARD_COLUMNS, PROPOSTA_STAGE_LABELS, PROPOSTA_STAGE_NEXT, PROPOSTA_STAGE_PREV, isOverdue, type PropostaStage } from '../lib/propostasShared'

// Visual novo (pedido do João, 2026-10-22): cor por etapa, "parada há X
// dias" no card. Ordem da coluna: mais recentes (criação) primeiro — pedido
// do João (2026-10-27), antes era urgentes + último mexido e as novas se perdiam.
export const COR_ETAPA_PROPOSTA: Record<string, string> = {
  proposta: '#3987e5',
  negociacao: '#e8c440',
  fechado: '#22a861',
  perdido: '#e5534b',
  chamar_depois: '#f97316',
  convertido: '#0ea5a4',
}
export const ETAPAS_ABERTAS_PROPOSTA = ['proposta', 'negociacao']

// Data que ordena a coluna: a criação OU o último PDF anexado, o que for mais
// recente — proposta refeita (alteração pedida, a Agatta anexa o PDF novo)
// volta pro topo em vez de ficar lá embaixo pela data de criação antiga.
// Pedido do João, 2026-11-11.
function ultimoPdf(p: Pick<PropostaCard, 'arquivos'>): string | null {
  let ultimo: string | null = null
  for (const a of p.arquivos) {
    if (a.fileCategory === 'proposta_pdf' || a.tipoArquivo?.includes('pdf')) {
      if (!ultimo || a.createdAt > ultimo) ultimo = a.createdAt
    }
  }
  return ultimo
}
export function dataOrdemProposta(p: Pick<PropostaCard, 'createdAt' | 'arquivos'>): string {
  const pdf = ultimoPdf(p)
  return pdf && pdf > p.createdAt ? pdf : p.createdAt
}
export const DIAS_PARADA_ATENCAO = 3
export const DIAS_PARADA_ALERTA = 7

export type PropostaCard = {
  id: number
  clienteNome: string
  cnpj?: string | null
  stage: string
  prioridade: string
  vendedorId: number
  motivoUrgencia: string | null
  motivoPerda: string | null
  dataRetorno: string | null
  produtosDescricao: string | null
  comissao: string | null
  revenda: string | null
  formaPagamento: string | null
  semProposta?: boolean
  convertidoParaOrdemId?: number | null
  createdAt: string
  updatedAt: string
  vendedor: { id: number; name: string; whatsapp: string | null } | null
  arquivos: { id: number; fileCategory: string | null; tipoArquivo: string | null; nomeArmazenado: string; createdAt: string }[]
  alteracoes: unknown[]
}

function buildPropostaWhatsAppText(p: PropostaCard, pdfUrlAbsoluto: string | null): string {
  return [
    'Olá! Segue o resumo da proposta:',
    '',
    `Cliente: *${p.clienteNome}*`,
    p.produtosDescricao ? `Produtos/Serviços: ${p.produtosDescricao}` : null,
    p.formaPagamento ? `Forma de pagamento: ${p.formaPagamento}` : null,
    p.comissao ? `Comissão: ${p.comissao}` : null,
    p.revenda ? `Revenda: ${p.revenda}` : null,
    pdfUrlAbsoluto ? `\n📄 PDF da proposta:\n${pdfUrlAbsoluto}` : null,
    '',
    p.vendedor?.name ? `Vendedor: ${p.vendedor.name}` : null,
  ].filter((l) => l !== null).join('\n')
}

export default function PropostasBoard({ propostas, basePath, mostrarVendedor = true }: { propostas: PropostaCard[]; basePath: string; mostrarVendedor?: boolean }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const utils = trpc.useUtils()

  const boardRef = useRef<HTMLDivElement>(null)
  const topScrollRef = useRef<HTMLDivElement>(null)
  const [boardWidth, setBoardWidth] = useState(0)
  const [chamarDepoisId, setChamarDepoisId] = useState<number | null>(null)
  const [dataRetorno, setDataRetorno] = useState('')
  const [excluindo, setExcluindo] = useState<{ id: number; nome: string } | null>(null)
  const [uploadingId, setUploadingId] = useState<number | null>(null)

  function invalidar() { utils.propostas.listar.invalidate() }
  const moverMut = trpc.propostas.moverEtapa.useMutation({ onSuccess: () => { toast.success('Etapa alterada'); invalidar() }, onError: (e) => toast.error(e.message) })
  const atualizarMut = trpc.propostas.atualizar.useMutation()
  const excluirMut = trpc.propostas.excluir.useMutation({ onSuccess: () => { toast.success('Excluída'); setExcluindo(null); invalidar() }, onError: (e) => toast.error(e.message) })
  const registrarArquivoMut = trpc.propostas.registrarArquivo.useMutation({ onSuccess: () => { toast.success('PDF anexado'); invalidar() }, onError: (e) => toast.error(e.message) })

  async function anexarPdfRapido(propostaId: number, file: File) {
    setUploadingId(propostaId)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const token = localStorage.getItem('odin_token')
      const resp = await fetch('/upload/proposta-anexo', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData })
      const json = await resp.json()
      if (!resp.ok) throw new Error(json.error ?? 'Falha no upload')
      await registrarArquivoMut.mutateAsync({ propostaId, fileCategory: 'proposta_pdf', nomeOriginal: json.nome, nomeArmazenado: json.path.replace('/uploads/', ''), tipoArquivo: json.tipo, tamanhoBytes: json.tamanho })
    } catch (e: any) {
      toast.error(e.message ?? 'Erro no upload')
    } finally {
      setUploadingId(null)
    }
  }

  function compartilharWhatsApp(p: PropostaCard, pdfUrl: string | null) {
    const texto = buildPropostaWhatsAppText(p, pdfUrl ? `${window.location.origin}${pdfUrl}` : null)
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank')
  }

  async function copiarLinkPdf(pdfUrl: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${pdfUrl}`)
      toast.success('Link do PDF copiado')
    } catch {
      toast.error('Não foi possível copiar o link')
    }
  }

  async function confirmarChamarDepois() {
    if (!chamarDepoisId || !dataRetorno) return
    try {
      await atualizarMut.mutateAsync({ id: chamarDepoisId, dataRetorno })
      await moverMut.mutateAsync({ id: chamarDepoisId, novaEtapa: 'chamar_depois' })
      setChamarDepoisId(null)
      setDataRetorno('')
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  useEffect(() => {
    const board = boardRef.current
    if (!board) return
    const observer = new ResizeObserver(() => setBoardWidth(board.scrollWidth))
    observer.observe(board)
    setBoardWidth(board.scrollWidth)
    return () => observer.disconnect()
  }, [propostas])

  const { data: codigosPre } = trpc.preCadastroOdin.codigos.useQuery(undefined, { retry: false, staleTime: 60_000 })
  const codigosPorDoc = new Map((codigosPre ?? []).map((c) => [c.documento, c]))

  function handleTopScroll() {
    if (topScrollRef.current && boardRef.current) boardRef.current.scrollLeft = topScrollRef.current.scrollLeft
  }
  function handleBoardScroll() {
    if (topScrollRef.current && boardRef.current) topScrollRef.current.scrollLeft = boardRef.current.scrollLeft
  }

  return (
    <div>
      <div ref={topScrollRef} onScroll={handleTopScroll} className="overflow-x-auto mb-1.5" style={{ height: 12 }}>
        <div style={{ width: boardWidth, height: 1 }} />
      </div>
      <div ref={boardRef} onScroll={handleBoardScroll} className="flex gap-4 overflow-x-auto pb-4">
        {PROPOSTA_BOARD_COLUMNS.map((stage) => {
          const cards = propostas
            .filter((p) => p.stage === stage)
            .sort((a, b) => {
              const da = dataOrdemProposta(a)
              const db = dataOrdemProposta(b)
              return da < db ? 1 : da > db ? -1 : b.id - a.id
            })
          const aberta = ETAPAS_ABERTAS_PROPOSTA.includes(stage)
          const paradas = aberta ? cards.filter((c) => diasDesdeData(c.updatedAt) >= DIAS_PARADA_ALERTA).length : 0
          return (
            <div key={stage} className="shrink-0 w-72">
              <CabecalhoColuna
                rotulo={PROPOSTA_STAGE_LABELS[stage]}
                cor={COR_ETAPA_PROPOSTA[stage]}
                quantidade={cards.length}
                alerta={paradas ? `${paradas} parada${paradas > 1 ? 's' : ''}` : null}
              />
              <div className="space-y-2">
                {cards.map((p) => {
                  const pdfArquivo = p.arquivos
                    .filter((a) => a.fileCategory === 'proposta_pdf' || a.tipoArquivo?.includes('pdf'))
                    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
                  const pdfUrl = pdfArquivo ? `/uploads/${pdfArquivo.nomeArmazenado}` : null
                  // Link pra baixar/compartilhar: serve o PDF com nome amigável
                  // ("Proposta - <cliente>.pdf") em vez do "prop-<uuid>.pdf"
                  // cru (reportado pelo João, 2026-09-09). "Abrir PDF" continua
                  // no /uploads (abre no navegador, não baixa).
                  const pdfBaixarUrl = pdfArquivo ? `/proposta-arquivo/${pdfArquivo.nomeArmazenado}` : null
                  const temPdf = !!pdfArquivo
                  const isUrgente = p.prioridade === 'urgente'
                  const temAlteracao = p.alteracoes.length > 0
                  const podeAgir = isAdmin || p.vendedorId === user?.id
                  const proximaEtapa = PROPOSTA_STAGE_NEXT[stage]
                  // "Voltar" é só do gestor — corrige card que avançou errado.
                  const etapaAnterior = isAdmin ? PROPOSTA_STAGE_PREV[stage] : undefined
                  return (
                    <div
                      key={p.id}
                      onClick={() => navigate(`${basePath}/${p.id}`)}
                      style={{ boxShadow: `inset 3px 0 0 ${COR_ETAPA_PROPOSTA[stage]}` }}
                      className={`group bg-dark-800 border rounded-xl p-3 cursor-pointer hover:shadow-lg hover:shadow-black/20 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150
                        ${isUrgente ? 'border-l-4 border-l-red-500 border-y-dark-600 border-r-dark-600' : temAlteracao ? 'border-l-4 border-l-amber-400 border-y-dark-600 border-r-dark-600' : 'border-dark-600 hover:border-gold-600/50'}`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono text-dark-500">#{p.id}</span>
                          {isUrgente && (
                            <span className="rounded-full bg-red-900/30 px-2 py-0.5 text-[10px] font-bold text-red-400 flex items-center gap-0.5">
                              <Zap size={9} /> URGENTE
                            </span>
                          )}
                          {temAlteracao && (
                            <span className="rounded-full bg-amber-900/30 px-2 py-0.5 text-[10px] font-bold text-amber-400 flex items-center gap-0.5">
                              <AlertCircle size={9} /> ALTERAÇÃO{p.alteracoes.length > 1 ? ` (${p.alteracoes.length})` : ''}
                            </span>
                          )}
                          {p.semProposta && (
                            <span className="rounded-full bg-dark-700 px-2 py-0.5 text-[10px] font-bold text-dark-200">SEM PROPOSTA</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {podeAgir && (
                            <>
                              <button
                                onClick={(e) => { e.stopPropagation(); navigate(`${basePath}/${p.id}`) }}
                                className="p-1 rounded text-dark-500 hover:text-gold-400 hover:bg-dark-700 opacity-0 group-hover:opacity-100 transition-opacity"
                                title="Editar"
                              >
                                <Pencil size={12} />
                              </button>
                              {isAdmin && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setExcluindo({ id: p.id, nome: p.clienteNome }) }}
                                  className="p-1 rounded text-dark-500 hover:text-red-400 hover:bg-dark-700 opacity-0 group-hover:opacity-100 transition-opacity"
                                  title="Excluir"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </>
                          )}
                          <ChevronRight size={14} className="text-dark-600 group-hover:text-gold-400 transition-colors shrink-0" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <AvatarIniciais nome={p.clienteNome} tamanho={26} />
                        <h4 className="text-sm font-medium text-dark-100 line-clamp-1 group-hover:text-gold-400 transition-colors flex-1">{p.clienteNome}</h4>
                      </div>
                      {(() => {
                        // Pré-cadastro L00001… do CNPJ (2026-12-03).
                        const pc = p.cnpj ? codigosPorDoc.get(p.cnpj.replace(/\D/g, '')) : undefined
                        if (!pc) return null
                        return (
                          <div className="mb-1.5">
                            <SeloPreCadastro codigoL={pc.codigo} codigoSap={pc.cardCode} status={pc.cadastroStatus} />
                          </div>
                        )
                      })()}
                      {(() => {
                        // PDF refeito há pouco (depois da criação) — pra achar a
                        // proposta atualizada de bater o olho.
                        const pdf = ultimoPdf(p)
                        if (!pdf || pdf <= p.createdAt || diasDesdeData(pdf) > 3) return null
                        return (
                          <div className="mb-1.5">
                            <Pilula cor="#22a861" title="PDF da proposta anexado/atualizado recentemente">📄 PDF novo {timeAgo(pdf)}</Pilula>
                          </div>
                        )
                      })()}
                      {aberta && (() => {
                        const dias = diasDesdeData(p.updatedAt)
                        if (dias < DIAS_PARADA_ATENCAO) return null
                        return (
                          <div className="mb-1.5">
                            <Pilula cor={corIdade(dias, DIAS_PARADA_ATENCAO, DIAS_PARADA_ALERTA)} title="Dias sem nenhuma mudança nesta proposta">
                              ⏳ parada há {dias} dias
                            </Pilula>
                          </div>
                        )
                      })()}

                      {/* Ações rápidas — pegar a proposta sem abrir o detalhe */}
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5" onClick={(e) => e.stopPropagation()}>
                        {pdfUrl ? (
                          <>
                            <a
                              href={pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-1 rounded-lg bg-gold-600 hover:bg-gold-500 px-2 py-1 text-[11px] font-semibold text-dark-950 border border-gold-500 transition-colors"
                            >
                              <FileText size={11} /> Abrir PDF
                            </a>
                            <button
                              onClick={() => compartilharWhatsApp(p, pdfBaixarUrl)}
                              className="flex items-center gap-1 rounded-lg bg-green-600 hover:bg-green-500 px-2 py-1 text-[11px] font-semibold text-white transition-colors"
                            >
                              <MessageCircle size={11} /> WhatsApp
                            </button>
                            <button
                              onClick={() => copiarLinkPdf(pdfBaixarUrl!)}
                              className="flex items-center gap-1 rounded-lg bg-dark-700 hover:bg-dark-600 px-2 py-1 text-[11px] font-medium text-dark-200 transition-colors"
                            >
                              <Copy size={11} /> Copiar link
                            </button>
                          </>
                        ) : podeAgir ? (
                          <label className="flex items-center gap-1 rounded-lg border border-dashed border-gold-600/60 text-gold-400 hover:bg-gold-900/10 px-2 py-1 text-[11px] font-semibold cursor-pointer transition-colors">
                            <Upload size={11} /> {uploadingId === p.id ? 'Enviando...' : 'Anexar PDF'}
                            <input
                              type="file"
                              accept=".pdf,application/pdf"
                              className="hidden"
                              disabled={uploadingId === p.id}
                              onChange={(e) => { const f = e.target.files?.[0]; if (f) anexarPdfRapido(p.id, f); e.target.value = '' }}
                            />
                          </label>
                        ) : null}
                      </div>

                      {isUrgente && p.motivoUrgencia && (
                        <p className="text-[11px] text-red-400 bg-red-900/20 rounded px-2 py-1 mb-1.5">⚡ {p.motivoUrgencia}</p>
                      )}

                      {temAlteracao && (
                        <p className="text-[11px] text-amber-400 bg-amber-900/20 rounded px-2 py-1 mb-1.5 flex items-center gap-1">
                          <MessageSquareWarning size={11} className="shrink-0" /> Alteração solicitada — veja o histórico
                        </p>
                      )}

                      {stage === 'perdido' && p.motivoPerda && (
                        <div className="text-[11px] text-red-400 bg-red-900/20 rounded px-2 py-1 mb-1.5 line-clamp-2">❌ {p.motivoPerda}</div>
                      )}

                      {stage === 'chamar_depois' && p.dataRetorno && (
                        <Badge className={isOverdue(p.dataRetorno) ? 'text-red-400 bg-red-900/20 border-red-700/40 mb-1.5' : 'text-orange-400 bg-orange-900/20 border-orange-700/40 mb-1.5'}>
                          {isOverdue(p.dataRetorno) ? 'Retomar HOJE/atrasado' : `Retomar em ${p.dataRetorno}`}
                        </Badge>
                      )}

                      {p.produtosDescricao && <p className="text-xs text-dark-400 line-clamp-2 mb-1.5">{p.produtosDescricao}</p>}

                      <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                        {p.comissao && <Badge className="text-purple-400 bg-purple-900/20 border-purple-700/40">Comissão: {p.comissao}</Badge>}
                        {p.formaPagamento && <Badge className="text-blue-400 bg-blue-900/20 border-blue-700/40">{p.formaPagamento}</Badge>}
                        {p.revenda && <Badge className="text-orange-400 bg-orange-900/20 border-orange-700/40">{p.revenda}</Badge>}
                        {temPdf && (
                          <span className="flex items-center gap-0.5 rounded-full bg-green-900/20 px-2 py-0.5 text-[11px] text-green-400 font-medium">
                            <FileText size={9} /> PDF
                          </span>
                        )}
                        {p.vendedor?.whatsapp && (
                          <span className="flex items-center gap-0.5 rounded-full bg-green-900/10 px-2 py-0.5 text-[11px] text-green-500 font-medium">
                            <MessageCircle size={9} /> Zap
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between">
                        {mostrarVendedor && p.vendedor && (
                          <span className="text-xs bg-dark-700 text-dark-300 px-2 py-0.5 rounded-full truncate max-w-[60%]">{p.vendedor.name}</span>
                        )}
                        <div className="flex items-center gap-2 ml-auto">
                          {!temPdf && stage === 'proposta' && <AlertCircle size={12} className="text-yellow-500" />}
                        </div>
                      </div>

                      {podeAgir && stage !== 'convertido' && (proximaEtapa || etapaAnterior || stage !== 'chamar_depois') && (
                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-dark-700/60">
                          {etapaAnterior && (
                            <button
                              onClick={(e) => { e.stopPropagation(); moverMut.mutate({ id: p.id, novaEtapa: etapaAnterior }) }}
                              className="flex items-center gap-1 text-[11px] font-semibold text-dark-400 hover:text-dark-200 transition-colors"
                              title={`Voltar para "${PROPOSTA_STAGE_LABELS[etapaAnterior]}"`}
                            >
                              <ArrowLeft size={11} /> Voltar
                            </button>
                          )}
                          {proximaEtapa && (
                            <button
                              onClick={(e) => { e.stopPropagation(); moverMut.mutate({ id: p.id, novaEtapa: proximaEtapa }) }}
                              className="flex items-center gap-1 text-[11px] font-semibold text-gold-400 hover:text-gold-300 transition-colors"
                            >
                              <ArrowRight size={11} /> Avançar
                            </button>
                          )}
                          {stage !== 'chamar_depois' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); setChamarDepoisId(p.id); setDataRetorno('') }}
                              className="flex items-center gap-1 text-[11px] font-semibold text-dark-400 hover:text-dark-200 transition-colors"
                            >
                              <RefreshCcw size={11} /> Chamar Depois
                            </button>
                          )}
                        </div>
                      )}
                      <div className="text-[10px] text-dark-600 mt-1.5">atualizado {timeAgo(p.updatedAt)}</div>
                      <div className="text-[10px] text-dark-600">Criado: {formatDateTime(p.createdAt)}</div>
                    </div>
                  )
                })}

                {cards.length === 0 && (
                  <div className="h-24 border-2 border-dashed border-dark-700 rounded-xl flex items-center justify-center text-dark-600 text-xs">
                    Nenhuma proposta nesta etapa
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Finalizadas — viraram Pedido */}
      {(() => {
        const convertidas = propostas.filter((p) => p.stage === 'convertido')
        return (
          <details className="mt-2 rounded-xl border border-dark-600 bg-dark-800/40">
            <summary className="cursor-pointer select-none px-4 py-2.5 text-sm font-semibold text-dark-200 flex items-center gap-2">
              <CheckCircle2 size={14} className="text-green-400" />
              Finalizadas — viraram Pedido ({convertidas.length})
            </summary>
            <div className="border-t border-dark-600 divide-y divide-dark-700">
              {convertidas.length === 0 ? (
                <p className="px-4 py-3 text-xs text-dark-500">Nenhuma proposta convertida ainda.</p>
              ) : (
                convertidas.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <span className="font-medium text-dark-100">{p.clienteNome}</span>
                      <span className="ml-2 text-[11px] font-mono text-dark-500">#{p.id}</span>
                      {p.vendedor?.name && <span className="ml-2 text-xs text-dark-500">{p.vendedor.name}</span>}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-dark-500">{timeAgo(p.updatedAt)}</span>
                      {p.convertidoParaOrdemId && (
                        <span className="rounded-full bg-green-900/30 px-2 py-0.5 text-[11px] font-semibold text-green-400">→ Pedido #{p.convertidoParaOrdemId}</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </details>
        )
      })()}

      <Modal open={chamarDepoisId !== null} onClose={() => setChamarDepoisId(null)} title="Chamar depois" size="sm">
        <div className="p-5 space-y-4">
          <Input label="Data de retorno" type="date" value={dataRetorno} onChange={(e) => setDataRetorno(e.target.value)} />
          <Button className="w-full" disabled={!dataRetorno} loading={atualizarMut.isPending || moverMut.isPending} onClick={confirmarChamarDepois}>
            Confirmar
          </Button>
        </div>
      </Modal>

      <Modal open={!!excluindo} onClose={() => setExcluindo(null)} title="Excluir proposta" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-dark-300">Excluir a proposta de "{excluindo?.nome}"?</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setExcluindo(null)}>Cancelar</Button>
            <Button variant="danger" className="flex-1" loading={excluirMut.isPending} onClick={() => excluindo && excluirMut.mutate({ id: excluindo.id })}>Excluir</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
