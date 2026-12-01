// Comprovante(s) do pagamento do cliente ISENTO (João, 2026-12-01): a
// faturista anexa em Faturamento isentos ao marcar "Pago"; a Expedição vê
// junto com a NF. Fica em expedicao_pedidos.pagamento_comprovantes (JSON).
export type ComprovanteIsento = { path: string; nome: string; tipo?: string | null }

export function lerComprovantes(json: string | null | undefined): ComprovanteIsento[] {
  if (!json) return []
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((c) => c && typeof c.path === 'string' && c.path.startsWith('/uploads/')) : []
  } catch {
    return []
  }
}
