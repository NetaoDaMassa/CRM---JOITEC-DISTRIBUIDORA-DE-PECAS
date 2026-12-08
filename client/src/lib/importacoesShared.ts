import { useAuth } from '../contexts/AuthContext'
import { trpc } from './trpc'
import type { InvoiceLida } from '@server/lib/importacoesPlanilhas'
import type { DocumentoFiscal } from '@server/lib/importacoesFiscalTipos'

// Importações 2.0 (João, 2026-12-07) — helpers da tela. Regras (status,
// avisos, custo de entrada) ficam em @server/lib/importacoesRegras.

export function useBaseImp() {
  const { user } = useAuth()
  return user?.role === 'admin' ? '/admin' : '/vendedor'
}

export function useAcessoImp() {
  return trpc.importacoes.meuAcesso.useQuery(undefined, { staleTime: 60_000 })
}

const token = () => localStorage.getItem('odin_token')

export async function enviarDocumentos(processoId: number, tipo: string, arquivos: File[]) {
  const fd = new FormData()
  fd.append('processoId', String(processoId))
  fd.append('tipo', tipo)
  for (const f of arquivos) fd.append('files', f)
  const r = await fetch('/upload/importacao-documento', { method: 'POST', headers: token() ? { Authorization: `Bearer ${token()}` } : {}, body: fd })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'Falha ao enviar (até 50 MB por arquivo)')
  return j as { ok: true; total: number }
}

// Documento é privado: baixa com o login e abre numa aba.
export async function abrirDocumento(id: number, baixar = false) {
  const janela = baixar ? null : window.open('', '_blank')
  const r = await fetch(`/importacao-documento/${id}${baixar ? '?baixar=1' : ''}`, { headers: token() ? { Authorization: `Bearer ${token()}` } : {} })
  if (!r.ok) {
    janela?.close()
    throw new Error('Não consegui abrir o documento')
  }
  const url = URL.createObjectURL(await r.blob())
  if (janela) janela.location.href = url
  else {
    const a = document.createElement('a')
    a.href = url
    a.download = decodeURIComponent((r.headers.get('content-disposition') ?? '').split("''")[1] ?? 'documento')
    a.click()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

async function enviarPlanilhas(arquivos: File[], tipo: 'invoices' | 'processos' | 'fiscal') {
  const fd = new FormData()
  fd.append('tipo', tipo)
  for (const f of arquivos) fd.append('files', f)
  const r = await fetch('/upload/importacao-planilha', { method: 'POST', headers: token() ? { Authorization: `Bearer ${token()}` } : {}, body: fd })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'Não consegui ler a planilha')
  return j
}
export type ArquivoInvoice = (InvoiceLida & { nomeArquivo: string; erro: null }) | { nomeArquivo: string; erro: string }
export async function lerInvoices(arquivos: File[]): Promise<ArquivoInvoice[]> {
  return (await enviarPlanilhas(arquivos, 'invoices')).arquivos
}
export type ArquivoFiscal = (DocumentoFiscal & { nomeArquivo: string; erro: null }) | { nomeArquivo: string; erro: string }
export async function lerFiscais(arquivos: File[]): Promise<ArquivoFiscal[]> {
  return (await enviarPlanilhas(arquivos, 'fiscal')).arquivos
}
export async function lerProcessos<T>(arquivo: File): Promise<T> {
  return enviarPlanilhas([arquivo], 'processos')
}

export const usd = (n: number | null | undefined, casas = 2) =>
  n == null ? '—' : `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}`
// Preço unitário da China vem com 3–4 casas (0,795; 8,874)
export const usdPreco = (n: number | null | undefined) =>
  n == null ? '—' : `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
export const brl = (n: number | null | undefined, casas = 2) =>
  n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas })
export const dataBr = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—')
export const dataHoraBr = (utc: string | null | undefined) =>
  utc ? new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
export const numOuNull = (v: string) => {
  const t = v.trim().replace(/\./g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
export const numParaCampo = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','))

// Explicações (ⓘ) — resumidas do Guia e do Manual Completo de Importação.
export const TERMOS: Record<string, string> = {
  codigo: 'Código interno que liga tudo do processo (itens, pagamentos, custos, documentos). Prefixo da empresa + número + ano, ex.: ODIN 017.26. O Financeiro só paga importação com esse código.',
  status: 'Em que ponto da viagem o pedido está. Sempre anda pra frente. Muito tempo parado no mesmo status é sinal de que algo travou.',
  po: 'PO (Purchase Order): o nosso pedido de compra.',
  pi: 'PI (Proforma Invoice): a "pré-nota" do fornecedor com itens, preços, prazo e pagamento. É com ela que se paga o sinal. Conferir item por item antes de pagar.',
  invoice: 'Commercial Invoice: fatura definitiva, usada no desembaraço. Precisa bater com a PI e a packing list.',
  incoterm: 'Regra que diz até onde vai a responsabilidade do fornecedor. FOB = carregado no navio na China (o mais comum). CFR/CIF = frete pago até o Brasil. EXW = na porta da fábrica.',
  fob: 'Valor total da mercadoria em dólar, como está na PI.',
  etd: 'ETD (Estimated Time of Departure): data de saída do navio. Previsto você atualiza quando muda; real você preenche uma vez, quando acontece (vem no BL).',
  eta: 'ETA (Estimated Time of Arrival): data de chegada ao porto no Brasil. O aviso "ETA vencido" aparece se a previsão passou e o ETA real está vazio.',
  freeTime: 'Dias que o armador dá de graça pra devolver o container depois da chegada (em geral 7 a 14). Depois disso cobra demurrage (multa diária). O CRM avisa 3 dias antes.',
  container: 'Número do container: 4 letras e 7 números (ex.: MSKU1234567). Vem no BL.',
  bl: 'BL (Bill of Lading): conhecimento de embarque. Prova do embarque e título de propriedade da carga — sem ele a carga não sai do porto.',
  leadTime: 'Dias entre o pedido e a chegada. Com o histórico, dá pra saber com quanta antecedência comprar de cada fornecedor.',
  atraso: 'Diferença entre a chegada prevista e a real (ou quantos dias a previsão já passou).',
  despachante: 'Representa a importação na Receita Federal: registra a DI/DUIMP, calcula e recolhe os impostos e acompanha a liberação.',
  trading: 'Empresa que faz a importação para o grupo (hoje a IZE, contato Camila): registra, cuida do câmbio e dos impostos e fatura a mercadoria.',
  di: 'DI/DUIMP: a declaração de importação no Siscomex. A DUIMP é o modelo novo. É dela que saem os números da aba Custos.',
  canal: 'Resultado da análise da Receita: verde (liberação direta), amarelo (confere documentos), vermelho (documentos e carga), cinza (investigação de valor).',
  cambio: 'Cotação do dólar no dia. Sinal, saldo e DI são de dias diferentes, então cada um tem um câmbio. Guarde o câmbio de cada pagamento.',
  cambioDi: 'Câmbio usado pela Receita no registro da DI/DUIMP (vem no extrato). É a base do custo de entrada.',
  valorAduaneiro: '(Mercadoria + frete internacional + seguro) × câmbio da DI. É a base de quase todos os impostos.',
  fator: 'Fator de custo = custo total ÷ (mercadoria em US$ × câmbio da DI). Fator 1,70 = cada R$ 1,00 pago ao fornecedor custou R$ 1,70 no total.',
  custoEntrada: 'Custo de entrada (landed cost): quanto a peça custou de verdade no estoque = preço × câmbio da DI × fator. É esse número que deve formar o preço de venda.',
  creditos: 'Imposto que a empresa recupera (vira crédito) não é custo. Configurado: IPI, PIS, COFINS e ICMS viram crédito em todas as empresas — o custo usa só o II + despesas. Dá pra mudar por empresa em Configuração.',
  sinal: 'Adiantamento (normalmente 30%) que libera a produção. Pagar só com a PI conferida.',
  saldo: 'O restante (normalmente 70%), pago antes do embarque ou contra a cópia do BL. Liberar só com a inspeção aprovada.',
  ncm: 'Código de 8 dígitos que classifica o produto e define as alíquotas de II e IPI. NCM errado pode gerar multa — a trading ou o despachante confirmam.',
  custoEstimado: 'Quanto você esperava que a peça custasse. O CRM compara com o custo real e mostra em vermelho se saiu mais caro.',
  codigoSap: 'Código do item no SAP, pra ligar a importação ao cadastro de produtos.',
}
