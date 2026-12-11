import Anthropic from '@anthropic-ai/sdk'
import { PDFDocument } from 'pdf-lib'

// Fotos e PDFs mandados pro Marcos (limites do João, 2026-12-11). Ficam só na
// memória: vão pra IA e não são gravados no CRM.
export const MAX_ARQUIVOS = 3
export const MAX_ARQUIVOS_DIA = 10
export const MAX_PAGINAS = 20
export const MAX_BYTES = 10 * 1024 * 1024
// Foto maior que isso a IA recusa; a tela já reduz antes de mandar.
const MAX_BYTES_FOTO = 4 * 1024 * 1024

export type Anexo = { nome: string; bloco: Anthropic.ImageBlockParam | Anthropic.DocumentBlockParam }

export class ErroAnexo extends Error {}

// Pelo conteúdo, não pelo nome: arquivo renomeado não passa.
function tipoReal(b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf' | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif'
  if (b.subarray(0, 1024).toString('latin1').includes('%PDF-')) return 'application/pdf'
  return null
}

export async function lerAnexo(nomeOriginal: string, b: Buffer): Promise<Anexo> {
  const nome = nomeOriginal.replace(/[\u0000-\u001f[\]]/g, '').slice(0, 120) || 'arquivo'
  const tipo = tipoReal(b)
  if (!tipo) throw new ErroAnexo(`"${nome}" não é foto nem PDF.`)
  const data = b.toString('base64')
  if (tipo !== 'application/pdf') {
    if (b.length > MAX_BYTES_FOTO) throw new ErroAnexo(`A foto "${nome}" é grande demais.`)
    return { nome, bloco: { type: 'image', source: { type: 'base64', media_type: tipo, data } } }
  }
  let paginas: number
  try {
    paginas = (await PDFDocument.load(b, { updateMetadata: false })).getPageCount()
  } catch {
    throw new ErroAnexo(`Não consegui abrir "${nome}". O PDF pode ter senha ou estar com defeito.`)
  }
  if (paginas > MAX_PAGINAS) throw new ErroAnexo(`"${nome}" tem ${paginas} páginas. O máximo são ${MAX_PAGINAS}.`)
  return { nome, bloco: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } }
}
