import { format, formatDistanceToNow, intervalToDuration } from 'date-fns'
import { ptBR } from 'date-fns/locale'

// O SQLite grava os timestamps padrão (`datetime('now')`) como "YYYY-MM-DD HH:MM:SS"
// (UTC, sem sufixo de fuso). Sem o "Z", o navegador interpreta a string como hora local
// do computador do usuário, deslocando a exibição pelo fuso local. Normalizamos para ISO
// UTC explícito antes de parsear — mesma correção já aplicada no backend (businessHours.ts).
function toUtcDate(date: string | Date): Date {
  if (date instanceof Date) return date
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(date)) return new Date(date)
  return new Date(date.replace(' ', 'T') + 'Z')
}

// O date-fns (format/formatDistanceToNow/intervalToDuration) lança
// RangeError em vez de devolver algo exibível quando a data é inválida —
// sem essa checagem antes, um lead com data corrompida/vazia-mas-não-nula
// derrubava a tela inteira (React desmonta tudo no erro, fica preto).
// Achado real: Kanban de Leads do Marcos (Compretec Loja Física), 2026-09-24.
function dataValida(d: Date): boolean {
  return !Number.isNaN(d.getTime())
}

// Compara ignorando acento/maiúscula — pra campo de busca em lista longa
// (Vendedores, Funções, Permissões, Grupos da Sidebar) não exigir digitar
// "ç"/"ã" certinho pra achar "Prospecção"/"Região".
export function textoContem(texto: string, busca: string): boolean {
  const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  return normalizar(texto).includes(normalizar(busca))
}

// Percentuais de meta vêm do backend com 1 casa decimal (ex: 5.3) — formata
// com vírgula (padrão BR) igual ao resto do app, em vez do ponto do JS puro.
export function formatarPercentual(v: number | null | undefined): string {
  return (v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

export function formatDate(date: string | Date | null | undefined): string {
  if (!date) return '—'
  const d = toUtcDate(date)
  if (!dataValida(d)) return '—'
  return format(d, 'dd/MM/yyyy', { locale: ptBR })
}

export function formatDateTime(date: string | Date | null | undefined): string {
  if (!date) return '—'
  const d = toUtcDate(date)
  if (!dataValida(d)) return '—'
  return format(d, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })
}

export function timeAgo(date: string | Date | null | undefined): string {
  if (!date) return '—'
  const d = toUtcDate(date)
  if (!dataValida(d)) return '—'
  return formatDistanceToNow(d, { addSuffix: true, locale: ptBR })
}

// Próximo contato com a data de verdade (Emilly/Odin Compressores, 2026-12-04:
// "em cerca de 1 mês" não dizia QUANDO). Ex.: "08/01 (sex) · em cerca de 1 mês".
export function dataProximoContato(date: string | Date | null | undefined, comRelativo = true): string {
  if (!date) return '—'
  const d = toUtcDate(date)
  if (!dataValida(d)) return '—'
  const ano = d.getFullYear() !== new Date().getFullYear() ? '/yyyy' : ''
  const txt = format(d, `dd/MM${ano} (EEE)`, { locale: ptBR }).replace('.', '')
  return comRelativo ? `${txt} · ${formatDistanceToNow(d, { addSuffix: true, locale: ptBR })}` : txt
}

// Usado no painel de TV (bloco 10) pro "tempo de venda ao vivo".
export function formatElapsed(from: string | Date, to?: string | Date | null): string {
  const start = toUtcDate(from)
  const end = to ? toUtcDate(to) : new Date()
  if (!dataValida(start) || !dataValida(end)) return '—'
  const duration = intervalToDuration({ start, end })
  const parts: string[] = []
  if (duration.days) parts.push(`${duration.days}d`)
  if (duration.hours) parts.push(`${duration.hours}h`)
  if (!duration.days && duration.minutes) parts.push(`${duration.minutes}min`)
  return parts.length ? parts.join(' ') : 'menos de 1min'
}

// YYYY-MM-DD de hoje no fuso do Brasil — usado como valor padrão de filtros
// de data (input type="date" espera exatamente esse formato).
export function hojeBrString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function primeiroDiaMesString(): string {
  return hojeBrString().slice(0, 8) + '01'
}

export function downloadBase64Excel(base64: string, filename: string) {
  const byteCharacters = atob(base64)
  const byteNumbers = new Array(byteCharacters.length)
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i)
  }
  const byteArray = new Uint8Array(byteNumbers)
  const blob = new Blob([byteArray], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  // Mesmo motivo do baixarCsv: precisa estar no DOM pro clique disparar o
  // download de forma confiável, e revogar a URL só num próximo tick.
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
