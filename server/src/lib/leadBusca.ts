// Busca de lead por nome, empresa, e-mail ou telefone (João, 2026-12-14:
// "coloca o número inteiro e não acha nenhum lead"). O telefone do lead fica
// em 2 campos (ddd + phone, às vezes com máscara): compara só os dígitos,
// com e sem DDD/55, e o 9 extra do celular não atrapalha (mesmo DDD + 8
// últimos dígitos). Usado na lista/Kanban de leads e no Meu WhatsApp.
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export function criarFiltroLead(termo: string) {
  const s = semAcento(termo)
  let dig = termo.replace(/\D/g, '')
  if (dig.length >= 12 && dig.startsWith('55')) dig = dig.slice(2)
  dig = dig.replace(/^0+/, '')
  const temLetra = /[a-zà-ú]/i.test(termo)
  const fim8 = dig.length >= 10 ? dig.slice(-8) : null
  const telBate = (ddd: number | null | undefined, phone: string | null | undefined) => {
    const tel = (phone ?? '').replace(/\D/g, '').replace(/^0+/, '')
    if (!tel) return false
    const completo = ddd && tel.length <= 9 ? `${ddd}${tel}` : tel.replace(/^55(?=\d{10,11}$)/, '')
    if (completo.includes(dig) || tel.includes(dig)) return true
    return !!fim8 && completo.endsWith(fim8) && completo.slice(0, 2) === dig.slice(0, 2)
  }
  return (l: { name: string; company?: string | null; email?: string | null; ddd?: number | null; phone?: string | null }, extras: string[] = []) => {
    if (semAcento(l.name).includes(s) || (l.company ? semAcento(l.company).includes(s) : false) || (l.email ? l.email.toLowerCase().includes(s) : false)) return true
    if (temLetra || dig.length < 4) return false
    return telBate(l.ddd, l.phone) || extras.some((n) => telBate(null, n))
  }
}
