// CNPJ/CPF do cliente nas Propostas (Odin) — mesma regra do servidor
// (server/src/lib/cnpj.ts + cpf.ts). 2026-11-17.
export const soDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

function dvCnpj(base: string, pesos: number[]) {
  const r = base.split('').reduce((a, d, i) => a + Number(d) * pesos[i], 0) % 11
  return r < 2 ? 0 : 11 - r
}
function cnpjValido(d: string) {
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  return dvCnpj(d.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12]) && dvCnpj(d.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13])
}
function dvCpf(base: string, peso: number) {
  const r = (base.split('').reduce((a, d, i) => a + Number(d) * (peso - i), 0) * 10) % 11
  return r === 10 ? 0 : r
}
function cpfValido(d: string) {
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  return dvCpf(d.slice(0, 9), 10) === Number(d[9]) && dvCpf(d.slice(0, 10), 11) === Number(d[10])
}

// Cliente do exterior (Paraguai, 2026-11-30): RUC guardado como "RUC 80012345-6".
export const ehDocumentoExterior = (s: string | null | undefined) => /^\s*RUC\b/i.test(s ?? '')

export function normalizarDocumento(doc: string | null | undefined): string {
  if (ehDocumentoExterior(doc)) {
    const resto = (doc ?? '').replace(/^\s*RUC\b[\s:.-]*/i, '').toUpperCase().replace(/[^0-9A-Z.\-/]/g, '')
    return resto ? `RUC ${resto}` : ''
  }
  return soDigitos(doc)
}

export function documentoValido(doc: string) {
  if (ehDocumentoExterior(doc)) return soDigitos(doc).length >= 5
  const d = soDigitos(doc)
  return d.length === 14 ? cnpjValido(d) : d.length === 11 ? cpfValido(d) : false
}

export function formatarDocumento(doc: string | null | undefined) {
  if (ehDocumentoExterior(doc)) return normalizarDocumento(doc)
  const d = soDigitos(doc)
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return doc ?? ''
}
