// DANFE (PDF) e XML da NF-e de saída, direto do SAP (João, 2026-11-09).
// O TaxPlus anexa os dois arquivos na aba Anexos da nota depois da
// autorização (Parâmetros Gerais → Outros (6) → "Importar XML autorizado na
// aba anexo" e "Importar DANFe na aba anexo", marcados em todas as empresas
// em 09/11/2026). Notas emitidas antes disso não têm anexo — o CRM avisa.
// Só leitura: GET da nota, do anexo e do arquivo.
import { comSessaoSap, type SapSessao } from './sapServiceLayer.js'

// Filial (BPL_ID) do SAP por empresa do CRM.
export const FILIAL_SAP_POR_SLUG: Record<string, number> = { 'odin-compressores': 1, joitec: 3, 'odin-tubos': 4 }

export type ArquivoNota = { dados: Buffer; nome: string; tipo: string }
type Resultado = ArquivoNota | { erro: string }

// Pela filial já conhecida (Expedição: a empresa do card é a filial).
export async function baixarArquivoNotaSap(filial: number, nfNumero: string, formato: 'pdf' | 'xml'): Promise<Resultado> {
  return comSessaoSap((sap) => arquivoDaNota(sap, filial, nfNumero, formato))
}

// Pelo pedido de venda do SAP (venda do card do cliente): a filial vem do
// pedido, porque vendedor da Odin Tubos/Automação também vende pela filial
// da Joitec — a empresa do card não diz de qual filial é a nota.
export async function baixarArquivoNotaDoPedidoSap(pedidoEntry: number, nfNumero: string, formato: 'pdf' | 'xml'): Promise<Resultado> {
  return comSessaoSap(async (sap) => {
    const pedido = await sap.get<{ BPL_IDAssignedToInvoice: number }>(`/Orders(${pedidoEntry})?$select=BPL_IDAssignedToInvoice`)
    return arquivoDaNota(sap, pedido.BPL_IDAssignedToInvoice, nfNumero, formato)
  })
}

async function arquivoDaNota(sap: SapSessao, filial: number, nfNumero: string, formato: 'pdf' | 'xml'): Promise<Resultado> {
  const numero = Number(nfNumero)
  if (!Number.isInteger(numero) || numero <= 0) return { erro: 'Número da NF inválido' }
  const { value: notas } = await sap.get<{ value: { DocEntry: number; AttachmentEntry: number | null; DocDate: string }[] }>(
    `/Invoices?$filter=SequenceSerial eq ${numero} and BPL_IDAssignedToInvoice eq ${filial} and Cancelled eq 'tNO'&$select=DocEntry,AttachmentEntry,DocDate&$orderby=DocEntry desc&$top=1`
  )
  const nota = notas[0]
  if (!nota) {
    // Nota cancelada no SAP (ex.: KSA NF 2290, 02/12/2026): a nota tem
    // Cancelled = tYES e o documento de cancelamento repete o número.
    const { value: canceladas } = await sap.get<{ value: { DocEntry: number }[] }>(
      `/Invoices?$filter=SequenceSerial eq ${numero} and BPL_IDAssignedToInvoice eq ${filial} and Cancelled eq 'tYES'&$select=DocEntry&$top=1`
    )
    if (canceladas.length) return { erro: `A NF ${numero} foi CANCELADA no SAP — confira com o faturamento se o pedido vai ganhar uma nota nova.` }
    return { erro: `NF ${numero} não encontrada no SAP` }
  }
  // Nota recém-emitida: o TaxPlus só anexa o DANFE/XML depois que a SEFAZ
  // autoriza — com a NF rápida (lib/sapNfRapida.ts) o botão aparece antes.
  const recente = Date.now() - Date.parse(`${nota.DocDate.slice(0, 10)}T00:00:00-03:00`) < 2 * 86400_000
  if (!nota.AttachmentEntry && recente)
    return { erro: `O DANFE/XML da NF ${numero} ainda não foi anexado no SAP — a nota acabou de sair e está esperando a autorização da SEFAZ. Tente de novo em 1 ou 2 minutos.` }
  // Sem anexo: antes de 09/11/2026 o TaxPlus não anexava; depois disso é
  // falha pontual do TaxPlus (ex.: Junditech NF 6516, 30/11/2026).
  const antesDoAjuste = nota.DocDate.slice(0, 10) < '2026-11-09'
  if (!nota.AttachmentEntry)
    return {
      erro: antesDoAjuste
        ? `A NF ${numero} não tem o DANFE/XML anexado no SAP (as notas emitidas antes do ajuste no SAP, em 09/11/2026, ficaram sem anexo)`
        : `O TaxPlus não anexou o DANFE/XML da NF ${numero} no SAP. Peça ao faturamento para importar de novo o XML autorizado e o DANFE na aba Anexos da nota — depois disso o botão baixa na hora.`,
    }
  const anexo = await sap.get<{ Attachments2_Lines?: { FileName: string; FileExtension: string }[] }>(`/Attachments2(${nota.AttachmentEntry})`)
  const linhas = (anexo.Attachments2_Lines ?? []).filter((l) => l.FileExtension?.toLowerCase() === formato)
  // XML: prefere o procNFe (nota + protocolo de autorização).
  const linha = linhas.find((l) => /^procnfe/i.test(l.FileName)) ?? linhas[0]
  if (!linha && recente) return { erro: `${formato === 'pdf' ? 'O DANFE (PDF)' : 'O XML'} da NF ${numero} ainda não foi anexado no SAP. Tente de novo em 1 ou 2 minutos.` }
  if (!linha) return { erro: `A NF ${numero} não tem ${formato === 'pdf' ? 'o DANFE (PDF)' : 'o XML'} anexado no SAP` }
  const nomeArquivo = `${linha.FileName}.${linha.FileExtension}`
  const { dados } = await sap.getArquivo(`/Attachments2(${nota.AttachmentEntry})/$value?filename='${encodeURIComponent(nomeArquivo)}'`)
  if (!dados.length) return { erro: 'O SAP devolveu o arquivo vazio' }
  return {
    dados,
    nome: `${formato === 'pdf' ? 'DANFE' : 'XML'} NF ${numero}.${formato}`,
    tipo: formato === 'pdf' ? 'application/pdf' : 'application/xml',
  }
}
