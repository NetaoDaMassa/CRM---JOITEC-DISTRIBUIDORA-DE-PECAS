// Classificação de prioridades (pedido da Jéssica, 2026-12-07) — "para
// evitar que tudo seja tratado como urgente".
export const PRIORIDADES = [
  { value: 'critica', label: 'Crítica', significado: 'Risco financeiro, vencimento imediato ou impacto operacional grave', cor: 'bg-red-600', texto: 'text-red-300', borda: 'border-l-red-500', chip: 'bg-red-900/40 text-red-200 border-red-700/50' },
  { value: 'alta', label: 'Alta', significado: 'Precisa ser resolvida no mesmo dia', cor: 'bg-orange-500', texto: 'text-orange-300', borda: 'border-l-orange-500', chip: 'bg-orange-900/40 text-orange-200 border-orange-700/50' },
  { value: 'normal', label: 'Normal', significado: 'Deve ser concluída dentro do prazo definido', cor: 'bg-blue-500', texto: 'text-blue-300', borda: 'border-l-blue-500', chip: 'bg-blue-900/30 text-blue-200 border-blue-700/40' },
  { value: 'programada', label: 'Programada', significado: 'Tem data futura e precisa ser acompanhada', cor: 'bg-slate-500', texto: 'text-slate-300', borda: 'border-l-slate-500', chip: 'bg-slate-800/60 text-slate-300 border-slate-600/50' },
] as const

export type Prioridade = (typeof PRIORIDADES)[number]['value']
export const PRIORIDADE_ORDEM: Record<string, number> = { critica: 0, alta: 1, normal: 2, programada: 3 }
export function infoPrioridade(p: string | null | undefined) {
  return PRIORIDADES.find((x) => x.value === p) ?? PRIORIDADES[2]
}

export function hojeIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function dataBr(d: string | null | undefined) {
  if (!d) return ''
  const [a, m, dia] = d.slice(0, 10).split('-')
  return `${dia}/${m}${a !== String(new Date().getFullYear()) ? `/${a.slice(2)}` : ''}`
}
