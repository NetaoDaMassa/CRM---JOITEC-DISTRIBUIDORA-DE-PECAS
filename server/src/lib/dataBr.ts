import { toUtcISO, toLocalDateKey } from './businessHours.js'

// Todo cálculo de data do negócio usa o fuso America/Sao_Paulo (UTC-3, sem
// horário de verão desde 2019), nunca o fuso do servidor.
const TZ_OFFSET_MS = 3 * 60 * 60 * 1000

export function hojeBr(): Date {
  return new Date(Date.now() - TZ_OFFSET_MS)
}

// "Agora" no mesmo formato que o SQLite usa em `default(sql\`(datetime('now'))\`)`
// — "YYYY-MM-DD HH:MM:SS", sem "T"/"Z"/milissegundos. Usar em qualquer coluna
// de data gravada manualmente em código (fora do default do schema): um
// `new Date().toISOString()" solto grava "T"/"Z" no meio da string, e como
// essas colunas são TEXT comparadas lexicograficamente (`between`, `>=`) contra
// strings no formato do SQLite, o "T" (0x54) ordena depois do espaço (0x20) —
// a linha passa a comparar como "maior" que o fim do dia e desaparece de
// qualquer filtro de intervalo de data (relatórios, "vendas hoje" etc.).
export function agoraSqlite(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19)
}

// YYYY-MM-DD de hoje no fuso do Brasil — usado pra montar os limites de
// "hoje" (00:00:00 a 23:59:59) em consultas do painel de TV.
export function hojeBrString(): string {
  return hojeBr().toISOString().slice(0, 10)
}

// YYYY-MM-DD da segunda-feira da semana atual (fuso BR) — início do
// intervalo pro ranking semanal do painel de TV/dashboard. Domingo conta
// como fim da semana anterior, não início da atual.
export function inicioSemanaBrString(): string {
  const hoje = hojeBr()
  const diaSemana = hoje.getUTCDay()
  const diasDesdeSegunda = diaSemana === 0 ? 6 : diaSemana - 1
  const inicio = new Date(hoje)
  inicio.setUTCDate(hoje.getUTCDate() - diasDesdeSegunda)
  return inicio.toISOString().slice(0, 10)
}

// Segunda-feira da semana anterior — usada pra comparar "essa semana vs a
// passada" (quem mais evoluiu), não só o total acumulado da semana atual.
export function inicioSemanaPassadaBrString(): string {
  const inicioAtual = new Date(`${inicioSemanaBrString()}T00:00:00Z`)
  inicioAtual.setUTCDate(inicioAtual.getUTCDate() - 7)
  return inicioAtual.toISOString().slice(0, 10)
}

export function mesReferenciaAtual(): string {
  const hoje = hojeBr()
  const ano = hoje.getUTCFullYear()
  const mes = String(hoje.getUTCMonth() + 1).padStart(2, '0')
  return `${ano}-${mes}-01`
}

// Feriados nacionais fixos (Lei 6.802/1980 + Lei 14.759/2023 pro 20/11) —
// data igual todo ano, não precisa calcular.
const FERIADOS_NACIONAIS_FIXOS = [
  '01-01', // Confraternização Universal
  '04-21', // Tiradentes
  '05-01', // Dia do Trabalho
  '09-07', // Independência do Brasil
  '10-12', // Nossa Senhora Aparecida
  '11-02', // Finados
  '11-15', // Proclamação da República
  '11-20', // Consciência Negra (federal desde 2023)
  '12-25', // Natal
]

// Domingo de Páscoa de um ano (algoritmo de Gauss/Meeus, base do calendário
// gregoriano) — só usado pra achar a Sexta-feira Santa, único feriado
// nacional móvel. Carnaval e Corpus Christi NÃO são feriado nacional oficial
// (são ponto facultativo/municipal, varia de cidade) — se a empresa não
// trabalha nesses dias, entram em FERIADOS_EXTRAS abaixo.
export function pascoa(ano: number): Date {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(ano, mes - 1, dia))
}

function feriadosNacionaisDoAno(ano: number): Set<string> {
  const set = new Set<string>()
  for (const md of FERIADOS_NACIONAIS_FIXOS) set.add(`${ano}-${md}`)
  const sextaSanta = new Date(pascoa(ano).getTime() - 2 * 24 * 60 * 60 * 1000)
  set.add(sextaSanta.toISOString().slice(0, 10))
  return set
}

// "Outros feriados" (estaduais/municipais, Carnaval etc.) que a empresa não
// trabalha — não dá pra calcular automático, varia por cidade. Lista curada
// pelo João (formato "YYYY-MM-DD"); pedido 2026-09-11, vazia até ele passar
// as datas — atualizar aqui quando chegar a lista.
export const FERIADOS_EXTRAS: string[] = [
  // Dezembro/2026: João (01/12) — só 13 dias úteis no mês, trabalha de 01 a
  // 17/12; o resto do mês (férias coletivas) não conta como dia útil.
  '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
  '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
]

export function ehDiaNaoUtil(d: Date): boolean {
  const diaSemana = d.getUTCDay()
  if (diaSemana === 0 || diaSemana === 6) return true
  const key = d.toISOString().slice(0, 10)
  return FERIADOS_EXTRAS.includes(key) || feriadosNacionaisDoAno(d.getUTCFullYear()).has(key)
}

// Conta dias úteis (seg-sex, sem feriado nacional nem os extras acima) num
// intervalo de datas UTC — usado pra calcular a meta acumulada até hoje
// (meta mensal / dias úteis do mês × dias úteis já passados), pra rateio de
// meta não "resetar" todo dia: se o vendedor não bate num dia, a meta
// acumulada dos dias seguintes cresce e carrega o déficit.
export function contarDiasUteis(inicio: Date, fim: Date): number {
  let total = 0
  const d = new Date(inicio)
  while (d <= fim) {
    if (!ehDiaNaoUtil(d)) total++
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return total
}

export function diasUteisNoMes(mesReferencia: string): number {
  const [ano, mes] = mesReferencia.split('-').map(Number)
  const inicio = new Date(Date.UTC(ano, mes - 1, 1))
  const fim = new Date(Date.UTC(ano, mes, 0))
  return contarDiasUteis(inicio, fim)
}

export function diasUteisDecorridos(mesReferencia: string): number {
  const [ano, mes] = mesReferencia.split('-').map(Number)
  const inicio = new Date(Date.UTC(ano, mes - 1, 1))
  const hoje = hojeBr()
  const hojeUtc = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate()))
  if (hojeUtc < inicio) return 0
  return contarDiasUteis(inicio, hojeUtc)
}

export function diasDesde(dataIso: string | null): number | null {
  if (!dataIso) return null
  const dataKey = toLocalDateKey(toUtcISO(dataIso))
  const hojeKey = toLocalDateKey(new Date().toISOString())
  const data = new Date(`${dataKey}T00:00:00Z`)
  const hoje = new Date(`${hojeKey}T00:00:00Z`)
  return Math.floor((hoje.getTime() - data.getTime()) / (1000 * 60 * 60 * 24))
}

// Trava de venda em card de mês passado (pedido do João, 2026-10-22): o
// botão "Registrar outra venda" e o "Fechado" continuavam funcionando no
// Kanban de um mês já encerrado, e a venda saía com a data do dia do
// lançamento — 15 vendas de setembro do Sergio caíram em outubro assim.
// Card do mês atual: data de hoje, como sempre. Card de mês passado: a data
// do pedido é obrigatória e tem que ser daquele mês.
export function dataFechamentoDoCard(mesReferenciaCard: string, dataPedido?: string | null): string {
  if (mesReferenciaCard >= mesReferenciaAtual()) return agoraSqlite()
  const [ano, mes] = mesReferenciaCard.split('-')
  const rotulo = `${mes}/${ano}`
  if (!dataPedido || !/^\d{4}-\d{2}-\d{2}$/.test(dataPedido)) {
    throw new Error(`Este card é de ${rotulo}. Informe a data do pedido (dentro de ${rotulo}) — ou, se a venda é deste mês, registre no card do mês atual.`)
  }
  if (dataPedido.slice(0, 7) !== mesReferenciaCard.slice(0, 7)) {
    throw new Error(`A data do pedido precisa ser de ${rotulo}, que é o mês deste card. Se a venda é de outro mês, registre no card daquele mês.`)
  }
  return `${dataPedido} ${agoraSqlite().slice(11)}`
}
