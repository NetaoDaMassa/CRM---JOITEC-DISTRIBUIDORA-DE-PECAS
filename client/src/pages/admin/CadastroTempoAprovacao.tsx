import { useState } from 'react'
import { UserCheck } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { formatDateTime } from '../../lib/utils'
import { CartaoTotal, TabelaRelatorio, pct, numCsv, tempoUtil, mesBr } from './creditoRelatorioUi'

// Tempo de aprovação dos cadastros de cliente (João, 2026-12-03): igual ao
// tempo de resposta do crédito — quanto o financeiro (Isa) leva do envio do
// vendedor até aprovar ou devolver, em horário de trabalho. Só João e Jessica.
const hojeBr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const PERIODOS = [
  { id: 'mes', rotulo: 'Este mês' },
  { id: '30', rotulo: 'Últimos 30 dias' },
  { id: '90', rotulo: 'Últimos 90 dias' },
  { id: 'tudo', rotulo: 'Desde o início' },
] as const
function intervalo(p: (typeof PERIODOS)[number]['id']) {
  const ate = hojeBr()
  if (p === 'mes') return { dataDe: `${ate.slice(0, 7)}-01`, dataAte: ate }
  if (p === 'tudo') return { dataDe: '2026-01-01', dataAte: ate }
  const d = new Date(`${ate}T12:00:00`)
  d.setDate(d.getDate() - Number(p))
  return { dataDe: d.toISOString().slice(0, 10), dataAte: ate }
}

function Selo({ resultado, ok }: { resultado: 'aprovado' | 'devolvido' | 'esperando'; ok: boolean }) {
  const cor = resultado === 'aprovado' ? 'bg-green-500/10 text-green-300 border-green-500/40' : resultado === 'devolvido' ? 'bg-amber-500/10 text-amber-300 border-amber-500/40' : ok ? 'bg-sky-500/10 text-sky-300 border-sky-500/40' : 'bg-red-500/15 text-red-300 border-red-500/50'
  const txt = resultado === 'aprovado' ? 'aprovado' : resultado === 'devolvido' ? 'devolvido' : ok ? 'esperando' : 'esperando — atrasado'
  return <span className={`text-[11px] font-semibold rounded px-1.5 py-0.5 border ${cor}`}>{txt}</span>
}

export default function CadastroTempoAprovacao() {
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number]['id']>('mes')
  const { data, isLoading, error } = trpc.cadastrosClientes.tempoAprovacao.useQuery(intervalo(periodo))
  const prazoTxt = data ? tempoUtil(data.prazoMin) : '2h'

  type Grupo = NonNullable<typeof data>['porQuem'][number]
  const cols = <T extends Omit<Grupo, 'quem'>>() => [
    { titulo: 'Análises', valor: (l: T) => <span className="font-semibold text-dark-100">{l.analises}</span>, csv: (l: T) => l.analises, alinhar: 'direita' as const },
    { titulo: 'Aprovados', valor: (l: T) => <span className="text-green-400">{l.aprovados}</span>, csv: (l: T) => l.aprovados, alinhar: 'direita' as const },
    { titulo: 'Devolvidos', valor: (l: T) => <span className="text-amber-300">{l.devolvidos}</span>, csv: (l: T) => l.devolvidos, alinhar: 'direita' as const },
    { titulo: 'Tempo médio', valor: (l: T) => tempoUtil(l.mediaMin), csv: (l: T) => l.mediaMin, alinhar: 'direita' as const },
    { titulo: '% no prazo', valor: (l: T) => pct(l.pctNoPrazo), csv: (l: T) => numCsv(l.pctNoPrazo), alinhar: 'direita' as const },
    { titulo: 'Maior demora', valor: (l: T) => tempoUtil(l.maiorMin), csv: (l: T) => l.maiorMin, alinhar: 'direita' as const },
  ]

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-6xl">
      <div className="flex items-start gap-2">
        <UserCheck size={20} className="text-sky-400 mt-1" />
        <div>
          <h1 className="font-heading text-xl text-dark-50">Tempo de aprovação — cadastros de cliente</h1>
          <p className="text-sm text-dark-400">
            Quanto o financeiro leva do envio do vendedor até <b>aprovar</b> ou <b>devolver</b> cada cadastro. Prazo: <b>{prazoTxt}</b>, contando só horário de trabalho
            (seg a sex, sem almoço e feriado). Cada reenvio depois de devolvido conta como uma nova análise. Só você e a Jessica veem esta tela.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {PERIODOS.map((p) => (
          <button key={p.id} onClick={() => setPeriodo(p.id)} className={`text-sm rounded-lg px-3 py-1.5 border ${periodo === p.id ? 'bg-gold-500/15 border-gold-500/50 text-gold-300' : 'border-dark-600 text-dark-300 hover:text-dark-100'}`}>
            {p.rotulo}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-400">{error.message}</p>}
      {isLoading && <p className="text-sm text-dark-400">Carregando...</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <CartaoTotal titulo="Tempo médio por análise" valor={tempoUtil(data.geral.mediaMin)} cor={data.geral.mediaMin != null && data.geral.mediaMin > data.prazoMin ? 'text-red-400' : 'text-green-400'} detalhe={`${data.geral.analises} análise(s) no período`} />
            <CartaoTotal titulo={`No prazo de ${prazoTxt}`} valor={pct(data.geral.pctNoPrazo)} cor="text-green-400" detalhe={`${data.geral.noPrazo} de ${data.geral.analises} · maior: ${tempoUtil(data.geral.maiorMin)}`} />
            <CartaoTotal titulo="Do 1º envio até aprovado" valor={tempoUtil(data.geral.mediaAteAprovarMin)} cor="text-dark-50" detalhe={`${data.geral.aprovadosDePrimeira} de ${data.geral.aprovadosTotal} aprovados de primeira`} />
            <CartaoTotal titulo="Esperando agora" valor={data.geral.esperando} cor={data.geral.esperandoForaPrazo ? 'text-red-400' : 'text-dark-50'} detalhe={`${data.geral.esperandoForaPrazo} já passou do prazo`} />
          </div>

          <TabelaRelatorio
            titulo="Cada análise"
            subtitulo={`do envio do vendedor até a resposta do financeiro (vermelho = passou de ${prazoTxt})`}
            arquivo="cadastro-tempo-cada-analise"
            linhas={data.itens}
            chave={(l) => l.chave}
            colunas={[
              { titulo: 'Enviado em', valor: (l) => formatDateTime(l.enviadoEm), csv: (l) => l.enviadoEm },
              { titulo: 'Cliente', valor: (l) => <span className="text-dark-100">{l.cliente} <span className="text-dark-500 text-xs">{l.cardCode}</span>{l.reenvio && <span className="ml-1 text-[10px] text-amber-300">(reenvio)</span>}</span>, csv: (l) => l.cliente },
              { titulo: 'Tempo', valor: (l) => <span className={`font-semibold ${l.noPrazo ? 'text-green-400' : 'text-red-400'}`}>{tempoUtil(l.minutos)}</span>, csv: (l) => l.minutos, alinhar: 'direita' },
              { titulo: 'Resultado', valor: (l) => <Selo resultado={l.resultado} ok={l.noPrazo} />, csv: (l) => l.resultado },
              { titulo: 'Vendedor', valor: (l) => `${l.vendedor} · ${l.empresa}`, csv: (l) => `${l.vendedor} (${l.empresa})` },
              { titulo: 'Respondido em', valor: (l) => (l.respondidoEm ? formatDateTime(l.respondidoEm) : '—'), csv: (l) => l.respondidoEm ?? '' },
              { titulo: 'Quem', valor: (l) => l.quem ?? '—', csv: (l) => l.quem ?? '' },
              { titulo: 'Motivo da devolução', valor: (l) => <span className="text-xs text-dark-400">{l.motivo ?? ''}</span>, csv: (l) => l.motivo ?? '' },
            ]}
          />

          <TabelaRelatorio
            titulo="Por quem analisou"
            arquivo="cadastro-tempo-por-quem"
            linhas={data.porQuem}
            chave={(l) => l.quem}
            colunas={[{ titulo: 'Quem', valor: (l) => <span className="text-dark-100">{l.quem}</span>, csv: (l) => l.quem }, ...cols<Grupo>()]}
          />

          <div className="grid md:grid-cols-2 gap-4">
            <TabelaRelatorio
              titulo="Por vendedor"
              subtitulo="devolvidos = cadastro que voltou para corrigir"
              arquivo="cadastro-tempo-por-vendedor"
              linhas={data.porVendedor}
              chave={(l) => l.vendedor}
              colunas={[{ titulo: 'Vendedor', valor: (l) => l.vendedor, csv: (l) => l.vendedor }, ...cols<(typeof data.porVendedor)[number]>().slice(0, 4)]}
            />
            <TabelaRelatorio
              titulo="Por mês"
              arquivo="cadastro-tempo-por-mes"
              linhas={data.porMes}
              chave={(l) => l.mes}
              colunas={[{ titulo: 'Mês', valor: (l) => mesBr(l.mes), csv: (l) => l.mes }, ...cols<(typeof data.porMes)[number]>().slice(0, 5)]}
            />
          </div>
        </>
      )}
    </div>
  )
}
