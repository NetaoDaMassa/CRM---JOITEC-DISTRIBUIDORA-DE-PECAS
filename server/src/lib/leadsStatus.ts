// Regras da etapa (status) do funil de Leads — portado de
// /Users/weslley/Documents/odin-tubos-crm--master/server/src/lib/status.ts,
// sem alteração de comportamento.

export const STATUS_VALUES = [
  'novo', 'novo_consumidor_final', 'abordagem', 'qualificado', 'repasse_comercial', 'em_negociacao', 'ganho', 'perdido', 'desqualificado', 'consumidor_final',
] as const

export type LeadStatus = (typeof STATUS_VALUES)[number]

export const STATUS_LABELS: Record<LeadStatus, string> = {
  novo: 'Novo',
  // Fila de leads sem vendedor, visível pra todo mundo da região — quem
  // pegar primeiro fica com ele (vira lead "Novo" normal a partir daí, ver
  // leads.assumirConsumidorFinal). NÃO confundir com `consumidor_final`
  // abaixo, que é uma etapa de FECHAMENTO (lead que não vai virar venda).
  // Pedido do João, 2026-09-21 — só Joitec Distribuidora de Peças.
  novo_consumidor_final: 'Novo (Consumidor Final)',
  abordagem: 'Abordagem',
  qualificado: 'Qualificado',
  repasse_comercial: 'Repasse Comercial',
  em_negociacao: 'Em Negociação',
  ganho: 'Ganho',
  perdido: 'Perdido',
  desqualificado: 'Desqualificado',
  consumidor_final: 'Consumidor Final / Repassado',
}

export const TERMINAL_STATUSES: LeadStatus[] = ['ganho', 'perdido', 'desqualificado', 'consumidor_final']

// Etapa restrita a empresas específicas (por slug) — igual ao sistema de
// origem: só Odin Tubos e Joitec usam "Consumidor Final / Repassado" pra
// separar leads fora do funil normal de revenda. `novo_consumidor_final` é
// só Joitec (fila de leads sem dono, ver comentário acima).
export const COMPANY_RESTRICTED_STATUSES: Partial<Record<LeadStatus, string[]>> = {
  // Lead repassado a um vendedor externo (visita + comissão dividida) —
  // só a Odin Compressores tem equipe externa. Pedido do João, 2026-11-11.
  repasse_comercial: ['odin-compressores'],
  consumidor_final: ['odin-tubos', 'joitec'],
  novo_consumidor_final: ['joitec'],
}

export function isStatusAllowedForCompany(status: LeadStatus, empresaSlug: string): boolean {
  const allowedSlugs = COMPANY_RESTRICTED_STATUSES[status]
  return !allowedSlugs || allowedSlugs.includes(empresaSlug)
}

export function isTerminalStatus(status: string): status is LeadStatus {
  return (TERMINAL_STATUSES as string[]).includes(status)
}

// Um lead fechado (ganho/perdido/desqualificado/consumidor_final) conta no
// mês em que foi fechado, não no mês em que entrou no CRM — senão um lead
// criado em julho e ganho em agosto nunca aparece no filtro "agosto". Leads
// ainda ativos continuam contando pela data de criação.
export function getLeadEffectiveDate(lead: { status: string; createdAt: string; statusChangedAt: string | null }): string {
  if (isTerminalStatus(lead.status) && lead.statusChangedAt) return lead.statusChangedAt
  return lead.createdAt
}

export const SEGMENT_VALUES = ['assistente_tecnico', 'instalador', 'revendedor_lojista', 'outros'] as const
export const CHANNEL_VALUES = ['ligacao', 'whatsapp', 'email'] as const
export const RESULT_VALUES = ['confirmado', 'sem_resposta', 'nao_atendeu', 'reagendou', 'recusou', 'avancou'] as const
export const PAYMENT_METHOD_VALUES = ['avista', 'boleto', 'boleto_entrada', 'cartao_credito'] as const
export type PaymentMethod = (typeof PAYMENT_METHOD_VALUES)[number]
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  avista: 'À Vista',
  boleto: 'Boleto',
  boleto_entrada: 'Boleto + Entrada',
  cartao_credito: 'Cartão de Crédito',
}

export type StatusFieldKey =
  | 'codSap'
  | 'orderValue'
  | 'finalOrderValue'
  | 'paymentMethod'
  | 'lossReason'
  | 'disqualifyReason'
  | 'finalConsumerReason'

export const STATUS_FIELD_LABELS: Record<StatusFieldKey, string> = {
  codSap: 'Código SAP',
  orderValue: 'Valor do Pedido',
  finalOrderValue: 'Valor Final do Pedido',
  paymentMethod: 'Forma de Pagamento',
  lossReason: 'Motivo da Perda',
  disqualifyReason: 'Motivo da Desqualificação',
  finalConsumerReason: 'Motivo (Consumidor Final / Repassado)',
}

// Compretec (Loja Física, E-commerce) e Comprefer não usam o SAP — o ERP
// delas é outro (João, 2026-11-30). Nelas o CRM não pede código SAP.
export function empresaSemSap(slug: string | null | undefined): boolean {
  return !!slug && (slug.startsWith('compretec') || slug === 'comprefer')
}

// Odin Compressores (João, 2026-12-04): o lead não pede mais Código SAP em
// Em Negociação — o cadastro do cliente agora é feito por dentro do CRM
// (proposta → Agatha → Cadastro de clientes SAP → financeiro).
export function leadSemCodigoSap(slug: string | null | undefined): boolean {
  return empresaSemSap(slug) || slug === 'odin-compressores'
}

export const REQUIRED_FIELDS_BY_STATUS: Record<LeadStatus, StatusFieldKey[]> = {
  novo: [],
  novo_consumidor_final: [],
  abordagem: [],
  qualificado: [],
  repasse_comercial: [],
  em_negociacao: ['codSap'],
  ganho: ['finalOrderValue', 'paymentMethod'],
  perdido: ['lossReason'],
  desqualificado: ['disqualifyReason'],
  consumidor_final: ['finalConsumerReason'],
}

export function getMissingRequiredFields(
  toStatus: LeadStatus,
  payload: Partial<Record<StatusFieldKey, unknown>>
): StatusFieldKey[] {
  return REQUIRED_FIELDS_BY_STATUS[toStatus].filter((key) => {
    const value = payload[key]
    return value === undefined || value === null || value === ''
  })
}
