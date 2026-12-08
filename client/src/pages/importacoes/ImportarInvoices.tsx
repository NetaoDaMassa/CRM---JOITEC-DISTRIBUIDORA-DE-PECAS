import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { FileSpreadsheet, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import { type ArquivoInvoice, dataBr, enviarDocumentos, lerInvoices, usd, usdPreco } from '../../lib/importacoesShared'

// Importar invoices (Excel da Commercial Invoice): lê cada arquivo, acha o
// processo pelo nº da invoice (ou usa o processo aberto) e lança os itens.
// Frete/seguro da invoice vai separado (não é peça). Dados da invoice
// (fornecedor, Incoterm, portos, pagamento) só preenchem campo vazio.

type Lida = Extract<ArquivoInvoice, { erro: null }>

export default function ImportarInvoices({ open, onClose, processoId }: { open: boolean; onClose: () => void; processoId?: number }) {
  const utils = trpc.useUtils()
  const [arquivos, setArquivos] = useState<ArquivoInvoice[] | null>(null)
  const [lendo, setLendo] = useState(false)
  const [destino, setDestino] = useState<Record<string, string>>({})
  const [preencher, setPreencher] = useState(true)
  const [substituirTudo, setSubstituirTudo] = useState(false)
  const [aberto, setAberto] = useState<string | null>(null)
  // Arquivo original de cada invoice: depois de importar, vai pra Documentos
  const [originais, setOriginais] = useState<Record<string, File>>({})
  const lidas = (arquivos ?? []).filter((a): a is Lida => a.erro === null)
  const numeros = lidas.map((a) => a.cabecalho.numero).filter((n): n is string => !!n)
  const { data: casamento } = trpc.importacoes.casarInvoices.useQuery({ numeros }, { enabled: open && numeros.length > 0 })
  const { data: lista } = trpc.importacoes.listar.useQuery(undefined, { enabled: open && !processoId })
  const fechar = () => (setArquivos(null), setDestino({}), setAberto(null), onClose())
  const importar = trpc.importacoes.importarInvoices.useMutation({
    onSuccess: async (r, vars) => {
      toast.success(r.feitos.map((f) => `${f.codigo}: ${f.itens} item(ns)`).join(' · '), { duration: 6000 })
      // Anexa o arquivo da invoice (Excel/PDF) em Documentos do processo
      for (const inv of vars.invoices) {
        const f = inv.nomeArquivo ? originais[inv.nomeArquivo] : undefined
        if (f) await enviarDocumentos(inv.processoId, 'commercial_invoice', [f]).catch(() => toast.error(`Não consegui anexar ${f.name} em Documentos`))
      }
      utils.importacoes.invalidate()
      fechar()
    },
    onError: (e) => toast.error(e.message),
  })
  const ler = async (fs: FileList | null) => {
    if (!fs?.length) return
    setLendo(true)
    const lista = [...fs]
    if (lista.some((f) => /\.pdf$/i.test(f.name))) toast('PDF é lido por IA — pode levar até 1 minuto por arquivo.', { icon: '🤖', duration: 6000 })
    try {
      setOriginais(Object.fromEntries(lista.map((f) => [f.name, f])))
      setArquivos(await lerInvoices(lista))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLendo(false)
    }
  }
  // Processo de cada arquivo: o escolhido na mão > o processo aberto > o achado pelo nº
  const processoDe = useMemo(
    () => (a: Lida) => {
      if (destino[a.nomeArquivo] !== undefined) return destino[a.nomeArquivo] ? Number(destino[a.nomeArquivo]) : null
      if (processoId) return processoId
      const c = casamento?.find((x) => x.numero === a.cabecalho.numero)
      return c?.processos.length === 1 ? c.processos[0].id : null
    },
    [destino, processoId, casamento]
  )
  const prontas = lidas.filter((a) => processoDe(a) && a.itens.some((i) => !i.eFrete))
  const enviar = () =>
    importar.mutate({
      invoices: prontas.map((a) => ({
        processoId: processoDe(a)!,
        invoice: a.cabecalho.numero,
        substituir: substituirTudo ? 'tudo' : 'invoice',
        nomeArquivo: a.nomeArquivo,
        preencher: preencher
          ? {
              numeroInvoice: a.cabecalho.numero,
              fornecedor: a.cabecalho.exportador,
              empresaSlug: a.cabecalho.empresaSlug,
              incoterm: a.cabecalho.incoterm,
              condicaoPagamento: a.cabecalho.pagamento?.slice(0, 200) ?? null,
              portoOrigem: a.cabecalho.portoOrigem,
              portoDestino: a.cabecalho.portoDestino,
              modal: a.cabecalho.modal,
            }
          : undefined,
        itens: a.itens,
      })),
    })
  return (
    <Modal open={open} onClose={fechar} title={processoId ? 'Importar itens da invoice (Excel)' : 'Importar invoices (Excel)'} size="xl">
      <div className="space-y-3">
        {!arquivos ? (
          <>
            <p className="text-sm text-dark-300">
              Escolha a Commercial Invoice (CI&amp;PL) em Excel ou PDF{processoId ? '' : ' — pode escolher vários de uma vez'}. O CRM lê os itens (PDF, até escaneado, é lido por IA — confira antes de importar), separa o frete/seguro, anexa o arquivo em Documentos e
              {processoId ? ' lança no processo.' : ' acha o processo de cada uma pelo número da invoice.'}
            </p>
            <label className="inline-flex items-center gap-2 cursor-pointer text-sm px-4 py-2.5 rounded-xl border border-gold-600/40 text-gold-200 hover:bg-gold-600/10">
              <FileSpreadsheet size={16} /> {lendo ? 'Lendo… (PDF pela IA pode levar até 1 min)' : 'Escolher arquivo(s)'}
              <input type="file" multiple={!processoId} accept=".xlsx,.xls,.pdf" className="hidden" onChange={(e) => (ler(e.target.files), (e.target.value = ''))} />
            </label>
          </>
        ) : (
          <>
            <div className="overflow-x-auto border border-dark-700 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-dark-800">
                  <tr className="text-left text-dark-500">
                    {['Arquivo / invoice', 'Empresa', 'Itens', 'Produtos', 'Frete/seguro', 'Incoterm', 'Processo'].map((c) => (
                      <th key={c} className="px-2 py-1.5 whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {arquivos.map((a) => {
                    if (a.erro !== null)
                      return (
                        <tr key={a.nomeArquivo} className="border-t border-dark-700">
                          <td className="px-2 py-2 text-dark-200">{a.nomeArquivo}</td>
                          <td colSpan={6} className="px-2 py-2 text-red-300">
                            {a.erro}
                          </td>
                        </tr>
                      )
                    const c = casamento?.find((x) => x.numero === a.cabecalho.numero)
                    const pid = processoDe(a)
                    const ja = c?.processos.find((x) => x.id === pid)?.itensDessaInvoice ?? 0
                    const produtos = a.itens.filter((i) => !i.eFrete)
                    return (
                      <tr key={a.nomeArquivo} className="border-t border-dark-700 align-top">
                        <td className="px-2 py-2">
                          <button type="button" className="text-left hover:underline" onClick={() => setAberto(aberto === a.nomeArquivo ? null : a.nomeArquivo)}>
                            <span className="block font-mono font-semibold text-dark-100">
                              {a.cabecalho.numero ?? 'sem número'}
                              {a.lidoPorIa && <span className="ml-1.5 text-[10px] font-sans px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-200">🤖 IA</span>}
                            </span>
                            <span className="block text-dark-500 truncate max-w-[16rem]">{a.nomeArquivo}</span>
                            {a.cabecalho.data && <span className="block text-dark-500">de {dataBr(a.cabecalho.data)}</span>}
                          </button>
                        </td>
                        <td className="px-2 py-2 text-dark-300">{a.cabecalho.comprador?.split(/ - |CNPJ/)[0] ?? '—'}</td>
                        <td className="px-2 py-2 font-mono">{produtos.length}</td>
                        <td className="px-2 py-2 font-mono text-dark-100">{usd(a.totalProdutosUsd)}</td>
                        <td className="px-2 py-2 font-mono">{a.freteSeguroUsd ? usd(a.freteSeguroUsd) : '—'}</td>
                        <td className="px-2 py-2">{a.cabecalho.incoterm ? `${a.cabecalho.incoterm} ${a.cabecalho.localIncoterm ?? ''}` : '—'}</td>
                        <td className="px-2 py-2">
                          {processoId ? (
                            <span className="text-dark-300">este processo</span>
                          ) : (
                            <select
                              value={pid ? String(pid) : ''}
                              onChange={(e) => setDestino({ ...destino, [a.nomeArquivo]: e.target.value })}
                              className={`bg-dark-900 border rounded px-1.5 py-1 text-xs ${pid ? 'border-dark-600 text-dark-100' : 'border-amber-500/60 text-amber-200'}`}
                            >
                              <option value="">{c?.processos.length ? 'escolha…' : 'não achei — escolha…'}</option>
                              {(lista ?? []).map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.codigo} · {p.empresa}
                                </option>
                              ))}
                            </select>
                          )}
                          {ja > 0 && <span className="block text-[11px] text-amber-300 mt-0.5">já importada: os {ja} itens dela serão trocados</span>}
                          {pid && !ja && c?.processos.some((x) => x.id === pid) && (
                            <span className="flex items-center gap-1 text-[11px] text-green-300 mt-0.5">
                              <CheckCircle2 size={11} /> achado pelo nº da invoice
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {lidas
              .filter((a) => a.nomeArquivo === aberto || lidas.length === 1)
              .map((a) => (
                <div key={a.nomeArquivo} className="space-y-2">
                  <p className="text-xs text-dark-400">
                    Aba "{a.aba}", títulos na linha {a.linhaCabecalho}. Exportador: {a.cabecalho.exportador ?? '—'} · Pagamento: {a.cabecalho.pagamento ?? '—'} · {a.cabecalho.portoOrigem ?? '?'} → {a.cabecalho.portoDestino ?? '?'}
                    {a.totalInvoiceUsd != null && ` · TOTAL da invoice ${usd(a.totalInvoiceUsd)}`}
                  </p>
                  <div className="overflow-x-auto max-h-72 border border-dark-700 rounded-xl">
                    <table className="w-full text-xs">
                      <tbody>
                        {a.itens.map((i, k) => (
                          <tr key={k} className={`border-t border-dark-700 ${i.eFrete ? 'text-cyan-300' : ''}`}>
                            <td className="px-2 py-1">{i.eFrete ? `🚢 ${i.descricao} (frete/seguro — vai pro custo, não é peça)` : i.descricao}</td>
                            <td className="px-2 py-1 font-mono text-right">{i.eFrete ? '' : i.quantidade.toLocaleString('pt-BR')}</td>
                            <td className="px-2 py-1 font-mono text-right">{i.eFrete ? '' : usdPreco(i.precoUnitUsd)}</td>
                            <td className="px-2 py-1 font-mono text-right">{usd(i.quantidade * i.precoUnitUsd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            {lidas.length > 1 && !aberto && <p className="text-[11px] text-dark-500">Clique no número da invoice para ver os itens.</p>}
            {lidas.flatMap((a) => a.avisos.map((t) => `${a.cabecalho.numero ?? a.nomeArquivo}: ${t}`)).length > 0 && (
              <details className="text-xs text-amber-300">
                <summary className="cursor-pointer flex items-center gap-1">
                  <AlertTriangle size={12} /> Avisos da leitura
                </summary>
                <ul className="mt-1 space-y-0.5 pl-4 list-disc">
                  {lidas.flatMap((a) => a.avisos.map((t, k) => <li key={`${a.nomeArquivo}${k}`}>{`${a.cabecalho.numero ?? a.nomeArquivo}: ${t}`}</li>))}
                </ul>
              </details>
            )}
            <label className="flex items-center gap-2 text-sm text-dark-300">
              <input type="checkbox" checked={preencher} onChange={(e) => setPreencher(e.target.checked)} /> Preencher no processo o que estiver vazio (fornecedor, Incoterm, portos, pagamento, empresa)
            </label>
            {processoId && (
              <label className="flex items-center gap-2 text-sm text-dark-300">
                <input type="checkbox" checked={substituirTudo} onChange={(e) => setSubstituirTudo(e.target.checked)} /> Apagar todos os itens que já estão no processo antes (senão troca só os desta invoice)
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setArquivos(null)}>
                Escolher outros
              </Button>
              <Button disabled={!prontas.length} loading={importar.isPending} onClick={enviar}>
                Importar {prontas.length} invoice(s)
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
