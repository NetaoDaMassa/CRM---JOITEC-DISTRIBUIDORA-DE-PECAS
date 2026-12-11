import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { FileText, AlertTriangle, Info } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import { brl, dataBr, enviarDocumentos, lerFiscais, usd, usdPreco, type ArquivoFiscal } from '../../lib/importacoesShared'
import { CAMPOS_FISCAIS, juntarFiscais, type CampoFiscal, type DocumentoFiscal } from '@server/lib/importacoesFiscalTipos'

// Importar DI/DUIMP + nota fiscal (DANFE) em PDF (João, 2026-12-08): lê os
// valores, acha o processo pelo código citado no documento ("JOI 014.26"),
// mostra hoje × lido campo a campo e grava só o que estiver marcado. Os
// arquivos vão pra Documentos (DUIMP → DI; nota → Notas das despesas).

const ROTULO: Record<CampoFiscal, string> = {
  cambioDi: 'Câmbio da DI',
  freteUsd: 'Frete internacional (US$)',
  seguroUsd: 'Seguro (US$)',
  ii: 'II',
  ipi: 'IPI',
  pis: 'PIS',
  cofins: 'COFINS',
  icms: 'ICMS',
  taxasPortuarias: 'Taxas portuárias / AFRMM / Siscomex',
  outras: 'Outras despesas',
}
const fmt = (k: CampoFiscal, n: number | null | undefined) =>
  n == null ? '—' : k === 'cambioDi' ? n.toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : k === 'freteUsd' || k === 'seguroUsd' ? usd(n) : brl(n)
const ROT_DADO: Record<string, string> = { numeroDi: 'Nº da DI/DUIMP', dataDi: 'Data da DI', canal: 'Canal', bl: 'BL / conhecimento', despachante: 'Despachante', etaReal: 'Chegada (ETA real)', importador: 'Importador (trading)' }

type Lido = Extract<ArquivoFiscal, { erro: null }>

// arquivosIniciais: PDFs já escolhidos (ex.: anexados na aba Documentos) — lê na hora.
export default function ImportarFiscal({ open, onClose, processoId, arquivosIniciais }: { open: boolean; onClose: () => void; processoId?: number; arquivosIniciais?: File[] }) {
  const utils = trpc.useUtils()
  const [arquivos, setArquivos] = useState<ArquivoFiscal[] | null>(null)
  const [originais, setOriginais] = useState<File[]>([])
  const [lendo, setLendo] = useState(false)
  const [escolhido, setEscolhido] = useState<string>('')
  const [marcados, setMarcados] = useState<Partial<Record<CampoFiscal, boolean>>>({})
  const [lancarItens, setLancarItens] = useState(true)
  const [mesmoAssim, setMesmoAssim] = useState(false)
  const lidos = (arquivos ?? []).filter((a): a is Lido => a.erro === null)
  const { data: lista } = trpc.importacoes.listar.useQuery(undefined, { enabled: open })
  // Processo: o aberto > o escolhido > o citado no documento
  const citado = useMemo(() => {
    const cods = new Set(lidos.flatMap((d) => d.codigosProcesso))
    const achados = (lista ?? []).filter((p) => cods.has(p.codigo))
    return achados.length === 1 ? achados[0].id : null
  }, [lidos, lista])
  const pid = processoId ?? (escolhido ? Number(escolhido) : citado)
  const { data: det } = trpc.importacoes.detalhe.useQuery({ id: pid ?? 0 }, { enabled: open && !!pid })
  const junto = useMemo(() => juntarFiscais(lidos as DocumentoFiscal[]), [lidos])
  const atual = (det?.custos ?? {}) as Record<string, number | null>
  const temItens = !!det?.itens.some((i) => !i.eFrete)
  // Marca por padrão: campo vazio ou diferente do lido (o documento é a fonte oficial)
  useEffect(() => {
    if (!det) return
    const m: Partial<Record<CampoFiscal, boolean>> = {}
    for (const k of CAMPOS_FISCAIS) if (junto.custos[k] != null) m[k] = Math.abs((atual[k] ?? NaN) - junto.custos[k]!) > 0.005 || atual[k] == null
    setMarcados(m)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [det?.processo.id, det?.custos?.updatedAt, arquivos])
  const fechar = () => (setArquivos(null), setOriginais([]), setEscolhido(''), setMesmoAssim(false), onClose())
  const importar = trpc.importacoes.importarFiscal.useMutation({
    onSuccess: async (r, vars) => {
      for (const f of originais) {
        const doc = lidos.find((d) => d.nomeArquivo === f.name)
        if (doc) await enviarDocumentos(vars.processoId, doc.tipo === 'duimp' ? 'di' : 'notas_despesas', [f]).catch(() => toast.error(`Não consegui anexar ${f.name} em Documentos`))
      }
      toast.success(r.feito.length ? `Gravado: ${r.feito.join(', ')}` : 'Documentos anexados (nenhum valor novo)', { duration: 6000 })
      utils.importacoes.invalidate()
      fechar()
    },
    onError: (e) => toast.error(e.message),
  })
  const ler = async (fs: FileList | File[] | null) => {
    if (!fs?.length) return
    setMesmoAssim(false)
    setLendo(true)
    try {
      const l = [...fs]
      setOriginais(l)
      setArquivos(await lerFiscais(l))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLendo(false)
    }
  }
  useEffect(() => {
    if (open && arquivosIniciais?.length) ler(arquivosIniciais)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, arquivosIniciais])
  // Documento que cita OUTRO processo (ex.: nota do JOI 015.26 dentro do JOI 014.26)
  const codigoDestino = (lista ?? []).find((x) => x.id === pid)?.codigo ?? (det?.processo as { codigo?: string } | undefined)?.codigo
  const deOutro = codigoDestino ? lidos.filter((d) => d.codigosProcesso.length > 0 && !d.codigosProcesso.includes(codigoDestino)) : []
  const enviar = () => {
    if (!pid) return
    const custos = Object.fromEntries(CAMPOS_FISCAIS.filter((k) => marcados[k] && junto.custos[k] != null).map((k) => [k, junto.custos[k]!]))
    importar.mutate({
      processoId: pid,
      custos,
      dados: junto.dados,
      itens: lancarItens && !temItens && junto.itens.length ? junto.itens.map(({ totalUsd: _t, ...i }) => i) : undefined,
      arquivos: lidos.map((d) => d.nomeArquivo),
      duimp: junto.duimp ?? undefined,
    })
  }
  const p = det?.processo as (Record<string, unknown> & { codigo: string }) | undefined
  return (
    <Modal open={open} onClose={fechar} title="Importar DI/DUIMP e nota fiscal (PDF)" size="xl">
      <div className="space-y-3">
        {!arquivos ? (
          <>
            <p className="text-sm text-dark-300">
              Escolha o <b>extrato da DUIMP/DI</b> e/ou a <b>nota fiscal (DANFE)</b> da trading, em PDF — pode escolher os dois juntos. O CRM lê câmbio, frete, seguro, impostos e despesas, mostra o que vai mudar nos Custos e anexa os arquivos em
              Documentos. Da DUIMP também saem o nº, a data e o canal da DI e os itens (se o processo ainda não tiver).
            </p>
            <label className="inline-flex items-center gap-2 cursor-pointer text-sm px-4 py-2.5 rounded-xl border border-gold-600/40 text-gold-200 hover:bg-gold-600/10">
              <FileText size={16} /> {lendo ? 'Lendo…' : 'Escolher PDF(s)'}
              <input type="file" multiple accept=".pdf" className="hidden" onChange={(e) => (ler(e.target.files), (e.target.value = ''))} />
            </label>
          </>
        ) : (
          <>
            <div className="space-y-1">
              {arquivos.map((a) => (
                <p key={a.nomeArquivo} className={`text-xs ${a.erro ? 'text-red-300' : 'text-dark-200'}`}>
                  <span className="font-mono text-dark-400">{a.nomeArquivo}</span> — {a.erro ?? a.resumo}
                </p>
              ))}
            </div>
            {lidos.length > 0 && (
              <>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-dark-400">Processo:</span>
                  {processoId ? (
                    <b className="text-dark-100">{p?.codigo ?? '…'}</b>
                  ) : (
                    <select
                      value={pid ? String(pid) : ''}
                      onChange={(e) => setEscolhido(e.target.value)}
                      className={`bg-dark-900 border rounded px-2 py-1 text-sm ${pid ? 'border-dark-600 text-dark-100' : 'border-amber-500/60 text-amber-200'}`}
                    >
                      <option value="">{citado ? 'escolha…' : 'não achei o código no documento — escolha…'}</option>
                      {(lista ?? []).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.codigo} · {x.empresa}
                        </option>
                      ))}
                    </select>
                  )}
                  {!processoId && citado && pid === citado && <span className="text-xs text-green-300">achado pelo código citado no documento</span>}
                </div>
                {deOutro.map((d) => (
                  <div key={d.nomeArquivo} className="text-sm text-red-200 bg-red-500/10 border border-red-500/40 rounded-lg px-3 py-2 flex gap-2">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-300" />
                    <span>
                      <b>Esse documento é do {d.codigosProcesso.join(' / ')}, não do {codigoDestino}.</b> ({d.nomeArquivo})
                      <label className="flex items-center gap-2 mt-1 text-xs text-red-100">
                        <input type="checkbox" checked={mesmoAssim} onChange={(e) => setMesmoAssim(e.target.checked)} /> Conferi — gravar no {codigoDestino} mesmo assim
                      </label>
                    </span>
                  </div>
                ))}
                {[...junto.avisos, ...lidos.flatMap((d) => d.avisos)].map((t) => (
                  <p key={t} className="text-xs text-amber-300 flex gap-1.5">
                    <AlertTriangle size={13} className="shrink-0 mt-0.5" /> {t}
                  </p>
                ))}
                {pid && det && (
                  <>
                    <div className="overflow-x-auto border border-dark-700 rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-dark-800">
                          <tr className="text-left text-dark-500">
                            <th className="px-2 py-1.5 w-8" />
                            <th className="px-2 py-1.5">Campo dos Custos</th>
                            <th className="px-2 py-1.5 text-right">Hoje</th>
                            <th className="px-2 py-1.5 text-right">Lido</th>
                            <th className="px-2 py-1.5">De onde</th>
                          </tr>
                        </thead>
                        <tbody>
                          {CAMPOS_FISCAIS.filter((k) => junto.custos[k] != null).map((k) => {
                            const igual = atual[k] != null && Math.abs(atual[k]! - junto.custos[k]!) <= 0.005
                            return (
                              <tr key={k} className="border-t border-dark-800">
                                <td className="px-2 py-1.5">
                                  <input type="checkbox" checked={!!marcados[k]} onChange={(e) => setMarcados({ ...marcados, [k]: e.target.checked })} />
                                </td>
                                <td className="px-2 py-1.5 text-dark-200">{ROTULO[k]}</td>
                                <td className={`px-2 py-1.5 text-right font-mono ${atual[k] != null && !igual ? 'text-amber-200' : 'text-dark-500'}`}>{fmt(k, atual[k])}</td>
                                <td className={`px-2 py-1.5 text-right font-mono ${igual ? 'text-dark-500' : 'text-gold-200'}`}>{fmt(k, junto.custos[k])}</td>
                                <td className="px-2 py-1.5 text-dark-400">{igual ? 'já está igual' : junto.origem[k]}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    {Object.entries(junto.dados).some(([k, v]) => v && ROT_DADO[k]) && (
                      <p className="text-xs text-dark-300">
                        <b className="text-dark-200">Dados da DI</b> (só entram onde está vazio; o canal sempre atualiza):{' '}
                        {Object.entries(junto.dados)
                          .filter(([k, v]) => v && ROT_DADO[k])
                          .map(([k, v]) => {
                            const hoje = p?.[k] as string | null | undefined
                            const txt = k === 'dataDi' || k === 'etaReal' ? dataBr(v) : v
                            return `${ROT_DADO[k]}: ${txt}${hoje && k !== 'canal' && hoje !== v ? ' (já preenchido — mantém)' : ''}`
                          })
                          .join(' · ')}
                      </p>
                    )}
                    {junto.duimp && (
                      <p className="text-xs text-cyan-200 flex gap-1.5">
                        <Info size={13} className="shrink-0 mt-0.5" /> O valor aduaneiro da DUIMP ({junto.duimp.valorAduaneiro.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) e os impostos de cada NCM também são gravados: o custo total e o custo de cada peça passam a bater com a nota.
                      </p>
                    )}
                    {junto.itens.length > 0 && (
                      <div className="text-xs">
                        {temItens ? (
                          <p className="text-dark-400">A DUIMP tem {junto.itens.length} itens; o processo já tem itens, então eles não são lançados de novo.</p>
                        ) : (
                          <>
                            <label className="flex items-center gap-2 text-dark-200">
                              <input type="checkbox" checked={lancarItens} onChange={(e) => setLancarItens(e.target.checked)} /> Lançar os {junto.itens.length} itens da DUIMP (o processo está sem itens)
                            </label>
                            <ul className="mt-1 ml-6 text-dark-400 space-y-0.5">
                              {junto.itens.map((i, n) => (
                                <li key={n}>
                                  <span className="font-mono">{i.codigo ?? '—'}</span> {i.descricao} · NCM {i.ncm ?? '—'} · {i.quantidade.toLocaleString('pt-BR')} × {usdPreco(i.precoUnitUsd)}
                                </li>
                              ))}
                            </ul>
                          </>
                        )}
                      </div>
                    )}
                    {lidos.flatMap((d) => d.info).map((t) => (
                      <p key={t} className="text-xs text-dark-400 flex gap-1.5">
                        <Info size={13} className="shrink-0 mt-0.5" /> {t}
                      </p>
                    ))}
                  </>
                )}
              </>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => (setArquivos(null), setMesmoAssim(false))}>
                Escolher outros
              </Button>
              <Button disabled={!pid || !det || !lidos.length || (deOutro.length > 0 && !mesmoAssim)} loading={importar.isPending} onClick={enviar}>
                Gravar e anexar
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
