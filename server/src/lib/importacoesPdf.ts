import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod/v4'
import Anthropic from '@anthropic-ai/sdk'
import { empresaPorNome, type InvoiceLida, type ItemLido } from './importacoesPlanilhas.js'

// Importações 2.0 — invoice em PDF (João, 2026-12-08: "libera pra subir pdf
// também"). O fornecedor às vezes manda só o PDF escaneado (sem texto), como
// as MST20260908/0909 da Joitec. Cada página vira imagem (pdftoppm, pacote
// poppler-utils no Dockerfile) e a IA lê a tabela — pelo OpenRouter, mesmo
// caminho do Lead por print. Sem OpenRouter, manda o PDF direto à Anthropic.
// A soma dos itens é conferida com o TOTAL da invoice e a tela mostra tudo
// antes de gravar.

const run = promisify(execFile)
const MAX_PAGINAS = 8

const ItemIa = z.object({
  codigo: z.string().nullable(),
  descricao: z.string(),
  ncm: z.string().nullable(),
  quantidade: z.number().nullable(),
  precoUnitUsd: z.number().nullable(),
  totalUsd: z.number().nullable(),
  eFrete: z.boolean(),
})
const InvoiceIa = z.object({
  ehInvoice: z.boolean(),
  numero: z.string().nullable(),
  data: z.string().nullable(),
  comprador: z.string().nullable(),
  exportador: z.string().nullable(),
  fabricante: z.string().nullable(),
  pagamento: z.string().nullable(),
  incoterm: z.enum(['EXW', 'FOB', 'CFR', 'CIF', 'DDP']).nullable(),
  localIncoterm: z.string().nullable(),
  portoOrigem: z.string().nullable(),
  portoDestino: z.string().nullable(),
  modal: z.enum(['maritimo', 'aereo']).nullable(),
  totalInvoiceUsd: z.number().nullable(),
  quantidadeTotal: z.number().nullable(),
  itens: z.array(ItemIa),
})
type InvoiceIa = z.infer<typeof InvoiceIa>

const PROMPT =
  'Estas imagens são as páginas de um PDF com a COMMERCIAL INVOICE (às vezes junto com a PACKING LIST e anexos) ' +
  'de uma importação da China para o Brasil. Leia a tabela de itens da COMMERCIAL INVOICE e devolva em JSON.\n\n' +
  'Regras:\n' +
  '- Use só as páginas da Commercial Invoice (ou Proforma Invoice). Ignore a Packing List (pesos, caixas, CBM) e ' +
  'os anexos/attachments que só detalham uma linha que já está na invoice — não some nada deles.\n' +
  '- A tabela pode continuar na página seguinte: junte as linhas na ordem, sem repetir.\n' +
  '- Um item por linha numerada da invoice: descricao (copie como está, numa linha só), quantidade, precoUnitUsd ' +
  '(preço unitário em dólar; se a coluna estiver vazia, null) e totalUsd (valor da linha / amount).\n' +
  '- codigo: código/modelo do item se houver coluna própria; senão null. ncm: HS code/NCM se houver; senão null.\n' +
  '- Linha de frete/seguro (ex.: "sea freight and insurance premium"): eFrete=true, quantidade 1, totalUsd = valor. ' +
  'Nos outros itens eFrete=false. NÃO crie item para a linha TOTAL.\n' +
  '- totalInvoiceUsd: o valor da linha TOTAL (ou "SAY TOTAL US DOLLARS ..."). quantidadeTotal: a quantidade da linha ' +
  'TOTAL da invoice (soma das quantidades impressa no rodapé da tabela); se não houver, null.\n' +
  '- Números: só o número em dólar, ponto como decimal (ex.: "US$1,171.37" → 1171.37). Copie os dígitos com ' +
  'cuidado — a soma dos itens precisa bater com o TOTAL.\n' +
  '- Cabeçalho: numero (Invoice number), data (AAAA-MM-DD), comprador (primeira linha do "Sold to"), exportador ' +
  '(empresa no topo da invoice), fabricante (Manufacturer, se houver), pagamento (Payment term, texto), incoterm ' +
  '(EXW/FOB/CFR/CIF/DDP) e localIncoterm (ex.: "NINGBO"), portoOrigem (Loading port), portoDestino (Discharging ' +
  'port), modal ("maritimo" se SEA/ocean, "aereo" se AIR). O que não aparecer: null.\n' +
  '- Se o documento não for uma invoice de importação, ehInvoice=false e itens vazio.'

async function paginasComoImagens(pdf: Buffer): Promise<string[]> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'imp-pdf-'))
  try {
    const arq = path.join(dir, 'invoice.pdf')
    await fs.writeFile(arq, pdf)
    await run('pdftoppm', ['-r', '140', '-jpeg', '-jpegopt', 'quality=82', '-f', '1', '-l', String(MAX_PAGINAS), arq, path.join(dir, 'p')], { timeout: 60_000 })
    const nomes = (await fs.readdir(dir)).filter((n) => n.startsWith('p') && n.endsWith('.jpg')).sort()
    return Promise.all(nomes.map(async (n) => (await fs.readFile(path.join(dir, n))).toString('base64')))
  } catch (e) {
    console.error('[importacoes-pdf] pdftoppm falhou:', e)
    throw new Error('Não consegui abrir esse PDF. Confirme se o arquivo não está corrompido ou com senha.')
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function lerViaOpenRouter(paginas: string[]): Promise<InvoiceIa> {
  const { $schema: _x, ...schema } = z.toJSONSchema(InvoiceIa) as Record<string, unknown>
  const partes: Array<Record<string, unknown>> = []
  paginas.forEach((b64, i) => {
    partes.push({ type: 'text', text: `Página ${i + 1}:` })
    partes.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } })
  })
  partes.push({ type: 'text', text: PROMPT })
  let res: Response
  try {
    res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json', 'X-Title': 'CRM - Importacoes invoice PDF' },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL_INVOICE || process.env.OPENROUTER_MODEL_LEAD_PRINT || 'anthropic/claude-haiku-5.5',
        max_tokens: 16000,
        temperature: 0,
        messages: [{ role: 'user', content: partes }],
        response_format: { type: 'json_schema', json_schema: { name: 'invoice', strict: true, schema } },
      }),
      signal: AbortSignal.timeout(180_000),
    })
  } catch (e) {
    console.error('[importacoes-pdf] falha de rede no OpenRouter:', e)
    throw new Error('A leitura por IA está ocupada agora — tente de novo em alguns segundos.')
  }
  if (!res.ok) {
    const corpo = await res.text().catch(() => '')
    console.error('[importacoes-pdf] OpenRouter respondeu', res.status, corpo.slice(0, 500))
    if (res.status === 402) throw new Error('Leitura por IA sem crédito no OpenRouter — avise o gestor.')
    if (res.status === 429 || res.status >= 500) throw new Error('A leitura por IA está ocupada agora — tente de novo em alguns segundos.')
    throw new Error('Não consegui ler esse PDF com a IA.')
  }
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
  const txt = json.choices?.[0]?.message?.content ?? ''
  try {
    return InvoiceIa.parse(JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)))
  } catch (e) {
    console.error('[importacoes-pdf] resposta fora do formato:', e, txt.slice(0, 500))
    throw new Error('A IA não devolveu a tabela da invoice num formato que eu entenda. Tente de novo.')
  }
}

async function lerViaAnthropic(pdf: Buffer): Promise<InvoiceIa> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Leitura de PDF por IA não configurada no servidor.')
  const { $schema: _x, ...schema } = z.toJSONSchema(InvoiceIa) as Record<string, unknown>
  const cli = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const r = await cli.messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 16000,
    tools: [{ name: 'invoice', description: 'Devolve a invoice lida', input_schema: schema as Anthropic.Tool.InputSchema }],
    tool_choice: { type: 'tool', name: 'invoice' },
    messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.toString('base64') } }, { type: 'text', text: PROMPT }] }],
  })
  const bloco = r.content.find((b) => b.type === 'tool_use')
  if (!bloco || bloco.type !== 'tool_use') throw new Error('Não consegui ler esse PDF com a IA.')
  return InvoiceIa.parse(bloco.input)
}

// Resposta da IA → mesmo formato do Excel (a tela trata igual).
export function montarInvoiceDoPdf(ia: InvoiceIa): InvoiceLida {
  const avisos: string[] = ['Lido do PDF por IA — confira os itens e valores antes de importar.']
  if (!ia.ehInvoice) avisos.push('A IA achou que esse PDF não é uma commercial invoice.')
  const itens: ItemLido[] = []
  for (const [k, i] of ia.itens.entries()) {
    const desc = i.descricao.replace(/\s+/g, ' ').trim()
    if (!desc || /^(sub ?)?total\b/i.test(desc)) continue
    if (i.eFrete) {
      const v = i.totalUsd ?? i.precoUnitUsd
      if (v) itens.push({ codigo: null, codigoSap: null, descricao: desc.slice(0, 500), ncm: null, quantidade: 1, precoUnitUsd: v, custoEstimadoUnit: null, eFrete: true })
      continue
    }
    const qtd = i.quantidade
    if (!qtd || qtd <= 0) {
      avisos.push(`Item ${k + 1} (${desc.slice(0, 40)}): sem quantidade — não importei.`)
      continue
    }
    let preco = i.precoUnitUsd
    if ((preco == null || preco === 0) && i.totalUsd) {
      preco = Math.round((i.totalUsd / qtd) * 1e6) / 1e6
      avisos.push(`Item ${k + 1} (${desc.slice(0, 40)}): sem preço unitário na invoice — calculei valor ÷ quantidade (${qtd}). Se a quantidade estiver errada, o preço também fica.`)
    }
    if (preco != null && i.totalUsd != null && Math.abs(preco * qtd - i.totalUsd) > Math.max(1, i.totalUsd * 0.01))
      avisos.push(`Item ${k + 1} (${desc.slice(0, 40)}): quantidade × preço (${(preco * qtd).toFixed(2)}) não bate com o valor da linha (${i.totalUsd.toFixed(2)}).`)
    if (!preco) avisos.push(`Item ${k + 1} (${desc.slice(0, 40)}): sem preço (US$ 0).`)
    itens.push({ codigo: i.codigo?.trim() || null, codigoSap: null, descricao: desc.slice(0, 500), ncm: i.ncm?.replace(/[^\d.]/g, '') || null, quantidade: qtd, precoUnitUsd: preco ?? 0, custoEstimadoUnit: null, eFrete: false })
  }
  const totalProdutosUsd = itens.filter((i) => !i.eFrete).reduce((s, i) => s + i.quantidade * i.precoUnitUsd, 0)
  const freteSeguroUsd = itens.filter((i) => i.eFrete).reduce((s, i) => s + i.precoUnitUsd, 0)
  if (!itens.some((i) => !i.eFrete)) avisos.push('Não achei itens nesse PDF.')
  const somaQtd = itens.filter((i) => !i.eFrete).reduce((s, i) => s + i.quantidade, 0)
  const qtdBate = ia.quantidadeTotal == null || Math.abs(somaQtd - ia.quantidadeTotal) <= 0.001
  if (!qtdBate)
    avisos.push(`⚠ A soma das quantidades lidas (${somaQtd.toLocaleString('pt-BR')}) NÃO bate com a quantidade total da invoice (${ia.quantidadeTotal!.toLocaleString('pt-BR')}) — a IA leu alguma quantidade errada. Confira linha por linha.`)
  if (ia.totalInvoiceUsd != null && Math.abs(totalProdutosUsd + freteSeguroUsd - ia.totalInvoiceUsd) > 1)
    avisos.push(`⚠ A soma lida (US$ ${(totalProdutosUsd + freteSeguroUsd).toFixed(2)}) NÃO bate com o TOTAL da invoice (US$ ${ia.totalInvoiceUsd.toFixed(2)}) — a IA pode ter lido algum número errado. Confira linha por linha.`)
  else if (ia.totalInvoiceUsd != null && qtdBate)
    avisos[0] = `Lido do PDF por IA — a soma dos itens bate com o TOTAL da invoice (US$ ${ia.totalInvoiceUsd.toFixed(2)})${ia.quantidadeTotal != null ? ` e a quantidade total também (${somaQtd.toLocaleString('pt-BR')})` : ''}. Confira mesmo assim.`
  return {
    aba: 'PDF (lido por IA)',
    linhaCabecalho: 0,
    colunas: {},
    itens,
    avisos,
    cabecalho: {
      numero: ia.numero?.replace(/\s+/g, '') || null,
      data: ia.data && /^\d{4}-\d{2}-\d{2}$/.test(ia.data) ? ia.data : null,
      comprador: ia.comprador,
      empresaSlug: empresaPorNome(ia.comprador),
      exportador: ia.exportador,
      fabricante: ia.fabricante,
      pagamento: ia.pagamento,
      incoterm: ia.incoterm,
      localIncoterm: ia.localIncoterm,
      portoOrigem: ia.portoOrigem,
      portoDestino: ia.portoDestino,
      modal: ia.modal,
    },
    totalProdutosUsd,
    freteSeguroUsd,
    totalInvoiceUsd: ia.totalInvoiceUsd,
    lidoPorIa: true,
  }
}

export async function lerInvoicePdf(pdf: Buffer): Promise<InvoiceLida> {
  const ia = process.env.OPENROUTER_API_KEY ? await lerViaOpenRouter(await paginasComoImagens(pdf)) : await lerViaAnthropic(pdf)
  return montarInvoiceDoPdf(ia)
}
