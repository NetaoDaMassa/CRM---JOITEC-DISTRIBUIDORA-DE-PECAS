// CNPJ ou CPF do cliente (Propostas da Odin aceitam os dois — tem cliente
// pessoa física). Guardado só com dígitos.
import { cnpjValido } from './cnpj.js'
import { cpfValido } from './cpf.js'

export const soDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

// Cliente do exterior (Paraguai — pedido do João 2026-11-30): o documento
// é o RUC, guardado como "RUC 80012345-6" (com o prefixo, sem validar dígito).
export const ehDocumentoExterior = (s: string | null | undefined) => /^\s*RUC\b/i.test(s ?? '')

export function normalizarDocumento(doc: string | null | undefined): string {
  if (ehDocumentoExterior(doc)) {
    const resto = (doc ?? '').replace(/^\s*RUC\b[\s:.-]*/i, '').toUpperCase().replace(/[^0-9A-Z.\-/]/g, '')
    return resto ? `RUC ${resto}` : ''
  }
  return soDigitos(doc)
}

export function documentoValido(doc: string): boolean {
  if (ehDocumentoExterior(doc)) return soDigitos(doc).length >= 5
  const d = soDigitos(doc)
  return (d.length === 14 && cnpjValido(d)) || (d.length === 11 && cpfValido(d))
}
