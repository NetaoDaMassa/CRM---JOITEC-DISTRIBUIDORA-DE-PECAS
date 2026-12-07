import { useState } from 'react'
import toast from 'react-hot-toast'
import { CreditCard, Paperclip, FileDown } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { usePersistedState } from '../../lib/usePersistedState'
import { Input } from '../../components/ui/Input'
import Select from '../../components/ui/Select'
import Button from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { hojeBrString } from '../../lib/utils'
import { formatarMoeda } from '../../lib/moeda'
import BotaoImprimir from '../../components/relatorios/BotaoImprimir'
import { parseValorBr } from '../../lib/valorBr'

const CATEGORIA_LABEL: Record<string, string> = {
  combustivel: 'Combustível',
  alimentacao: 'Alimentação',
  hospedagem: 'Hospedagem',
  pedagio: 'Pedágio',
  estacionamento: 'Estacionamento',
  manutencao: 'Manutenção',
  outro: 'Outro',
  sem_categoria: 'Sem categoria',
}

function dataBr(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('pt-BR')
}

// Baixa o PDF com o resumo + todos os comprovantes (gerado no servidor,
// /api/cartao-credito-pdf). Sem vendedorId = todos, um atrás do outro.
function BotaoPdf({ de, ate, vendedorId, rotulo }: { de: string; ate: string; vendedorId?: number; rotulo: string }) {
  const [gerando, setGerando] = useState(false)
  async function baixar() {
    setGerando(true)
    try {
      const token = localStorage.getItem('odin_token')
      const empresaAtivaId = localStorage.getItem('empresa_ativa_id')
      const qs = new URLSearchParams({ de, ate, ...(vendedorId ? { vendedorId: String(vendedorId) } : {}) })
      const r = await fetch(`/api/cartao-credito-pdf?${qs}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(empresaAtivaId ? { 'x-empresa-id': empresaAtivaId } : {}) },
      })
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Não deu pra gerar o PDF')
      const nome = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'cartao.pdf'
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = nome
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGerando(false)
    }
  }
  return (
    <Button size="sm" variant="secondary" loading={gerando} onClick={baixar} className="print:hidden">
      <FileDown size={14} className="mr-1" /> {rotulo}
    </Button>
  )
}

// Limite de cada um + fechamento da fatura (João/Jessica, 2026-12-07). Quem
// tem o relatório do cartão define o limite e informa o dia em que a fatura
// fechou (o banco fecha entre 05 e 09; vence dia 20).
function LinhaLimite({ p }: { p: { userId: number; nome: string; empresaNome: string; limite: number | null; usadoCartao: number; gastoDinheiro: number; disponivel: number | null } }) {
  const utils = trpc.useUtils()
  const [valor, setValor] = useState(p.limite == null ? '' : String(p.limite).replace('.', ','))
  const salvar = trpc.cartao.salvarLimite.useMutation({
    onSuccess: () => {
      toast.success(`Limite de ${p.nome} salvo`)
      utils.cartao.limites.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const mudou = valor !== (p.limite == null ? '' : String(p.limite).replace('.', ','))
  const estourou = p.disponivel != null && p.disponivel < 0
  return (
    <tr className="border-t border-dark-700">
      <td className="px-3 py-2 text-dark-100">
        {p.nome} <span className="text-dark-500 text-xs">({p.empresaNome})</span>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-2 print:hidden">
          <input
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && mudou && salvar.mutate({ userId: p.userId, limite: valor.trim() ? parseValorBr(valor) : null })}
            placeholder="sem limite"
            className="w-28 rounded-lg bg-dark-700 border border-dark-600 px-2 py-1 text-sm text-dark-100"
          />
          {mudou && (
            <Button size="sm" loading={salvar.isPending} onClick={() => salvar.mutate({ userId: p.userId, limite: valor.trim() ? parseValorBr(valor) : null })}>
              Salvar
            </Button>
          )}
        </div>
        <span className="hidden print:inline">{p.limite == null ? '—' : formatarMoeda(p.limite)}</span>
      </td>
      <td className="px-3 py-2 text-right text-sky-300 whitespace-nowrap">{formatarMoeda(p.usadoCartao)}</td>
      <td className={`px-3 py-2 text-right font-medium whitespace-nowrap ${p.disponivel == null ? 'text-dark-500' : estourou ? 'text-red-400' : 'text-emerald-300'}`}>
        {p.disponivel == null ? '—' : formatarMoeda(p.disponivel)}
        {estourou && <span className="block text-xs">passou do limite</span>}
      </td>
      <td className="px-3 py-2 text-right text-emerald-300/80 whitespace-nowrap">{formatarMoeda(p.gastoDinheiro)}</td>
    </tr>
  )
}

function LimitesCartao() {
  const utils = trpc.useUtils()
  const { data } = trpc.cartao.limites.useQuery()
  const [aberto, setAberto] = usePersistedState('cartaoCreditoRelatorio:limitesAberto', true)
  const [dataFech, setDataFech] = useState(hojeBrString())
  // Só quem tem limite ou lançou nesta fatura; o resto (só tem acesso à tela) fica escondido.
  const [verTodos, setVerTodos] = useState(false)
  const fech = trpc.cartao.salvarFechamento.useMutation({
    onSuccess: () => {
      toast.success('Fechamento salvo')
      utils.cartao.limites.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!data) return null
  const { ciclo, fechamentos } = data
  const lista = verTodos ? data.lista : data.lista.filter((p) => p.limite != null || p.qtd > 0)
  const escondidos = data.lista.length - data.lista.filter((p) => p.limite != null || p.qtd > 0).length
  return (
    <div className="bg-dark-800 border border-dark-600 rounded-2xl overflow-hidden">
      <button type="button" onClick={() => setAberto(!aberto)} className="w-full p-4 flex items-center justify-between text-left">
        <div>
          <p className="text-base font-medium text-dark-50">Limite de cada um — fatura aberta</p>
          <p className="text-xs text-dark-400">
            Gastos no cartão desde {dataBr(ciclo.ultimoFechamento)} (dia seguinte ao fechamento{ciclo.ultimoInformado ? '' : ' — dia 07, ainda não informado'}). Próximo fechamento:{' '}
            {ciclo.proximoFechamento ? dataBr(ciclo.proximoFechamento) : `entre ${dataBr(ciclo.proximoFechamentoPrevisto.de)} e ${dataBr(ciclo.proximoFechamentoPrevisto.ate)}`} · vence {dataBr(ciclo.vencimento)}. Dinheiro não desconta do limite.
          </p>
        </div>
        <span className="text-dark-400 text-sm print:hidden">{aberto ? '▲' : '▼'}</span>
      </button>
      {aberto && (
        <>
          <div className="px-4 pb-3 flex flex-wrap items-end gap-3 print:hidden">
            <Input label="A fatura fechou no dia" type="date" value={dataFech} onChange={(e) => setDataFech(e.target.value)} className="w-44" />
            <Button size="sm" loading={fech.isPending} onClick={() => dataFech && fech.mutate({ data: dataFech })}>
              Salvar fechamento
            </Button>
            {fechamentos.length > 0 && (
              <p className="text-xs text-dark-400 pb-2">
                Fechamentos informados:{' '}
                {fechamentos.slice(-4).map((f) => (
                  <span key={f} className="inline-flex items-center gap-1 mr-2">
                    {dataBr(f)}
                    <button type="button" className="text-dark-500 hover:text-red-400" title="Apagar" onClick={() => fech.mutate({ data: f, remover: true })}>
                      ✕
                    </button>
                  </span>
                ))}
              </p>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-dark-500">
                  <th className="px-3 py-2 font-normal">Pessoa</th>
                  <th className="px-3 py-2 font-normal">Limite</th>
                  <th className="px-3 py-2 font-normal text-right">💳 Usado no cartão</th>
                  <th className="px-3 py-2 font-normal text-right">Disponível</th>
                  <th className="px-3 py-2 font-normal text-right">💵 Dinheiro</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((p) => (
                  <LinhaLimite key={`${p.userId}-${p.limite}`} p={p} />
                ))}
                {!lista.length && (
                  <tr>
                    <td colSpan={5} className="px-3 py-3 text-xs text-dark-500">
                      Ninguém com limite definido nem gasto nesta fatura.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {escondidos > 0 && (
            <button type="button" onClick={() => setVerTodos(!verTodos)} className="m-3 text-xs text-gold-400 hover:underline print:hidden">
              {verTodos ? 'Mostrar só quem tem limite ou gasto' : `Mostrar todos com acesso ao cartão (+${escondidos} sem limite e sem gasto)`}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function fimDoMes(ano: number, mes0: number) {
  const fim = new Date(ano, mes0 + 1, 0)
  return `${fim.getFullYear()}-${String(fim.getMonth() + 1).padStart(2, '0')}-${String(fim.getDate()).padStart(2, '0')}`
}

// Relatório do cartão corporativo — pedido do João, 2026-11-24: separar por
// vendedor e por datas, imprimir todos os comprovantes por vendedor e gerar
// relatório. Quem vê: permissão cartao_credito_relatorio — todas as empresas
// desde 2026-11-25.
export default function CartaoCreditoRelatorio() {
  const hoje = hojeBrString()
  const [de, setDe] = usePersistedState('cartaoCreditoRelatorio:de', `${hoje.slice(0, 7)}-01`)
  const [ate, setAte] = usePersistedState('cartaoCreditoRelatorio:ate', hoje)
  const [vendedorId, setVendedorId] = usePersistedState('cartaoCreditoRelatorio:vendedorId', '')
  const periodoOk = !!de && !!ate && de <= ate
  const { data: relatorio, isLoading } = trpc.cartao.relatorio.useQuery({ de, ate, vendedorId: vendedorId ? Number(vendedorId) : undefined }, { enabled: periodoOk })

  function atalhoMes(offset: number) {
    const [a, m] = hoje.split('-').map(Number)
    const d = new Date(a, m - 1 + offset, 1)
    const ini = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
    setDe(ini)
    setAte(offset === 0 ? hoje : fimDoMes(d.getFullYear(), d.getMonth()))
  }

  return (
    <div className="p-6 max-w-5xl space-y-4">
      <div className="flex items-center gap-2">
        <CreditCard size={20} className="text-gold-400" />
        <div>
          <h1 className="font-heading text-xl text-dark-50">Cartão de Crédito — Relatório</h1>
          <p className="text-sm text-dark-400">
            Gastos (cartão corporativo ou dinheiro) por vendedor, de todas as empresas. {relatorio && <>Período: {dataBr(relatorio.de)} a {dataBr(relatorio.ate)}.</>}
          </p>
        </div>
      </div>

      <LimitesCartao />

      <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 flex flex-wrap items-end gap-3 print:hidden">
        <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} className="w-40" />
        <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="w-40" />
        <div className="w-56">
          <Select
            label="Vendedor"
            value={vendedorId}
            onChange={(e) => setVendedorId(e.target.value)}
            options={[{ value: '', label: 'Todos' }, ...(relatorio?.vendedores ?? []).map((v) => ({ value: String(v.id), label: v.nome }))]}
          />
        </div>
        <div className="flex gap-3 text-xs pb-2">
          <button type="button" className="text-gold-400 hover:underline" onClick={() => atalhoMes(0)}>
            este mês
          </button>
          <button type="button" className="text-gold-400 hover:underline" onClick={() => atalhoMes(-1)}>
            mês passado
          </button>
        </div>
        <div className="flex gap-2 ml-auto">
          <BotaoImprimir nomeArquivo={`cartao-credito-${de}-a-${ate}`} />
          {relatorio && relatorio.porVendedor.length > 0 && (
            <BotaoPdf de={de} ate={ate} vendedorId={vendedorId ? Number(vendedorId) : undefined} rotulo={vendedorId ? 'PDF com comprovantes' : 'PDF de todos com comprovantes'} />
          )}
        </div>
      </div>
      {!periodoOk && <p className="text-sm text-red-400">Escolha o período: a data "De" precisa ser antes da data "Até".</p>}

      {isLoading && periodoOk && <p className="text-dark-400 text-sm">Carregando...</p>}

      {relatorio && (
        <>
          <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 space-y-2">
            <p className="text-sm text-dark-400">
              Total do período: <span className="text-dark-100 font-semibold">{formatarMoeda(relatorio.totalGeral)}</span> ({relatorio.quantidadeGeral} gastos)
              <span className="ml-3 text-sky-300">💳 Cartão: {formatarMoeda(relatorio.totalCartao)}</span>
              <span className="ml-3 text-emerald-300">💵 Dinheiro: {formatarMoeda(relatorio.totalDinheiro)}</span>
            </p>
            <div className="space-y-1">
              {relatorio.porVendedor.map((v) => (
                <div key={v.vendedorId} className="flex items-center justify-between text-sm">
                  <span className="text-dark-300">
                    {v.vendedorNome} <span className="text-dark-500 text-xs">({v.empresaNome})</span>
                  </span>
                  <span className="text-dark-100">
                    {formatarMoeda(v.total)} <span className="text-dark-500 text-xs">({v.qtd})</span>
                  </span>
                </div>
              ))}
              {!relatorio.porVendedor.length && <p className="text-xs text-dark-500">Nenhum gasto nesse período.</p>}
            </div>
          </div>

          {relatorio.porVendedor.map((v) => (
            <div key={v.vendedorId} className="bg-dark-800 border border-dark-600 rounded-2xl overflow-hidden break-inside-avoid-page">
              <div className="p-4 flex items-start justify-between gap-3 flex-wrap border-b border-dark-700">
                <div>
                  <p className="text-base font-medium text-dark-50">{v.vendedorNome}</p>
                  <p className="text-xs text-dark-400">
                    {v.empresaNome} · {v.qtd} gasto{v.qtd === 1 ? '' : 's'} · <span className="text-dark-100 font-semibold">{formatarMoeda(v.total)}</span>
                    {v.semAnexo > 0 && <span className="text-red-400"> · {v.semAnexo} sem comprovante</span>}
                  </p>
                  <p className="text-xs mt-0.5">
                    <span className="text-sky-300">💳 Cartão: {formatarMoeda(v.totalCartao)}</span>
                    <span className="text-emerald-300 ml-3">💵 Dinheiro: {formatarMoeda(v.totalDinheiro)}</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {v.porCategoria.map((c) => (
                      <span
                        key={c.categoria}
                        className={`text-xs px-2 py-0.5 rounded-full border ${c.categoria === 'sem_categoria' ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-dark-700 border-dark-600 text-dark-300'}`}
                      >
                        {CATEGORIA_LABEL[c.categoria] ?? c.categoria}: {formatarMoeda(c.total)}
                      </span>
                    ))}
                  </div>
                </div>
                <BotaoPdf de={de} ate={ate} vendedorId={v.vendedorId} rotulo="PDF com comprovantes" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-dark-500">
                      <th className="px-3 py-2 font-normal">Data</th>
                      <th className="px-3 py-2 font-normal">O que foi</th>
                      <th className="px-3 py-2 font-normal">Descrição</th>
                      <th className="px-3 py-2 font-normal">Pago com</th>
                      <th className="px-3 py-2 font-normal text-right">Valor</th>
                      <th className="px-3 py-2 font-normal">Comprovante</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.lancamentos.map((l) => (
                      <tr key={l.id} className="border-t border-dark-700">
                        <td className="px-3 py-2 text-dark-300 whitespace-nowrap">{dataBr(l.data)}</td>
                        <td className="px-3 py-2">
                          {l.categoria ? <span className="text-dark-200">{CATEGORIA_LABEL[l.categoria] ?? l.categoria}</span> : <span className="text-red-400 text-xs">sem categoria</span>}
                        </td>
                        <td className="px-3 py-2 text-dark-400">{l.descricao}</td>
                        <td className={`px-3 py-2 whitespace-nowrap text-xs ${l.formaPagamento === 'dinheiro' ? 'text-emerald-300' : 'text-sky-300'}`}>{l.formaPagamento === 'dinheiro' ? '💵 Dinheiro' : '💳 Cartão'}</td>
                        <td className="px-3 py-2 text-dark-100 font-medium text-right whitespace-nowrap">{formatarMoeda(l.valor)}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-2">
                            {l.anexos.map((a) => (
                              <a key={a.id} href={a.urlArquivo} target="_blank" rel="noreferrer" className="text-xs text-gold-400 hover:underline flex items-center gap-1">
                                <Paperclip size={10} /> {a.nomeArquivo}
                              </a>
                            ))}
                            {!l.anexos.length && <Badge className="bg-red-500/15 text-red-400 border-red-500/30">sem anexo</Badge>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  )
}
