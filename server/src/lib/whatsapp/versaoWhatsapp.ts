// Versão do WhatsApp Web que o CRM diz usar ao conectar.
//
// Por quê (João, 2026-12-01): na noite de 30/11 o WhatsApp passou a recusar
// (erro 405 "Connection Failure") a versão que o Baileys informa
// (fetchLatestBaileysVersion devolvia 2.3000.1043857760, desatualizada) e as
// 3 capturas caíram. A versão certa é a que o próprio web.whatsapp.com publica
// (client_revision no sw.js). Guarda por 6 h; se não conseguir ler, usa a do
// Baileys e, por último, a embutida.
import { fetchLatestBaileysVersion } from 'baileys7'

type Versao = [number, number, number]
let cache: { v: Versao; em: number } | null = null

export async function versaoWhatsapp(): Promise<Versao | undefined> {
  if (cache && Date.now() - cache.em < 6 * 3600_000) return cache.v
  try {
    const r = await fetch('https://web.whatsapp.com/sw.js', { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10_000) })
    const rev = Number(((await r.text()).match(/client_revision\\?":\s*(\d+)/) || [])[1])
    if (rev > 0) { cache = { v: [2, 3000, rev], em: Date.now() }; return cache.v }
  } catch { /* tenta o Baileys */ }
  try { return (await fetchLatestBaileysVersion()).version as Versao } catch { return cache?.v }
}

/** Erro 405: versão recusada — esquece o cache para buscar de novo. */
export function esquecerVersao() { cache = null }
