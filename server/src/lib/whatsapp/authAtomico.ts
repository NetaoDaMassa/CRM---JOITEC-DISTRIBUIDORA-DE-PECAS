// Guarda o login do WhatsApp (pareação) em arquivos, como o useMultiFileAuthState
// do Baileys, mas SEM corromper quando o servidor reinicia no meio de uma gravação.
//
// Por quê (João, 2026-11-30): às 04:45 o servidor reiniciou enquanto o Baileys
// regravava creds.json; o arquivo ficou com 0 bytes e Odin Tubos + Odin
// Compressores perderam a pareação (pediram QR de novo, captura parada 6h).
//
// Como resolve:
//  - toda gravação vai para um arquivo temporário e só depois troca pelo
//    verdadeiro (rename é atômico: ou fica o antigo inteiro, ou o novo inteiro);
//  - creds.json pareado também é copiado para creds.backup.json; se o principal
//    sumir ou estiver estragado, o backup volta sozinho.
import fs from 'fs'
import path from 'path'
import { initAuthCreds, BufferJSON, proto, type AuthenticationState, type AuthenticationCreds, type SignalDataTypeMap } from 'baileys7'

const filas = new Map<string, Promise<unknown>>()
function emFila<T>(arquivo: string, fn: () => Promise<T>): Promise<T> {
  const antes = filas.get(arquivo) ?? Promise.resolve()
  const agora = antes.catch(() => undefined).then(fn)
  filas.set(arquivo, agora.catch(() => undefined))
  return agora
}

async function gravarAtomico(arquivo: string, conteudo: string) {
  const tmp = `${arquivo}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  const fh = await fs.promises.open(tmp, 'w')
  try {
    await fh.writeFile(conteudo)
    await fh.sync()
  } finally {
    await fh.close()
  }
  await fs.promises.rename(tmp, arquivo)
}

function lerJson(arquivo: string): unknown | null {
  try {
    const txt = fs.readFileSync(arquivo, 'utf-8')
    if (!txt.trim()) return null
    return JSON.parse(txt, BufferJSON.reviver)
  } catch {
    return null
  }
}

const nomeSeguro = (f: string) => f.replace(/\//g, '__').replace(/:/g, '-')

/** Login salvo e pareado (tem o número do aparelho)? Olha principal e backup. */
export function loginValido(pasta: string): boolean {
  for (const f of ['creds.json', 'creds.backup.json']) {
    const c = lerJson(path.join(pasta, f)) as { me?: { id?: string } } | null
    if (c?.me?.id) return true
  }
  return false
}

export async function useAuthAtomico(pasta: string, aviso?: (msg: string) => void): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  fs.mkdirSync(pasta, { recursive: true })
  // Restos de gravações interrompidas.
  for (const f of fs.readdirSync(pasta)) if (f.includes('.tmp-')) fs.rmSync(path.join(pasta, f), { force: true })

  const arqCreds = path.join(pasta, 'creds.json')
  const arqBackup = path.join(pasta, 'creds.backup.json')
  let creds = lerJson(arqCreds) as AuthenticationCreds | null
  if (!creds?.me?.id) {
    const bk = lerJson(arqBackup) as AuthenticationCreds | null
    if (bk?.me?.id) {
      creds = bk
      await gravarAtomico(arqCreds, JSON.stringify(bk, BufferJSON.replacer))
      aviso?.('login estava estragado/ausente — recuperado do backup (creds.backup.json)')
    }
  }
  if (!creds) creds = initAuthCreds()

  const gravar = (arquivo: string, dado: unknown) => emFila(arquivo, () => gravarAtomico(arquivo, JSON.stringify(dado, BufferJSON.replacer)))
  const ler = (arquivo: string) => emFila(arquivo, async () => lerJson(arquivo))
  const apagar = (arquivo: string) => emFila(arquivo, () => fs.promises.rm(arquivo, { force: true }))

  const state: AuthenticationState = {
    creds,
    keys: {
      get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        const out: { [id: string]: SignalDataTypeMap[T] } = {}
        await Promise.all(ids.map(async (id) => {
          let v = await ler(path.join(pasta, nomeSeguro(`${type}-${id}.json`)))
          if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v as object)
          out[id] = v as SignalDataTypeMap[T]
        }))
        return out
      },
      set: async (data) => {
        const tarefas: Promise<unknown>[] = []
        for (const cat in data) {
          const porId = data[cat as keyof typeof data] as Record<string, unknown> | undefined
          for (const id in porId) {
            const v = porId[id]
            const arq = path.join(pasta, nomeSeguro(`${cat}-${id}.json`))
            tarefas.push(v ? gravar(arq, v) : apagar(arq))
          }
        }
        await Promise.all(tarefas)
      },
    },
  }

  const saveCreds = async () => {
    await gravar(arqCreds, creds)
    if (creds!.me?.id) await gravar(arqBackup, creds)
  }
  return { state, saveCreds }
}
