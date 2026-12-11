// Importações 2.0 — regras puras (sem banco, sem Node): usadas pelo servidor
// (router/importacoes.ts, avisos do agendador) e pela tela (via @server).
// Fonte: Procedimento_Controle_Importacoes.pdf, Guia e Manual Completo de
// Importação do Grupo Odin e a planilha Controle_Importacoes (João,
// 2026-12-07). Tudo o que a planilha calculava com fórmula está aqui.

export type ImpStatus =
  | 'em_preparacao'
  | 'cotacao'
  | 'aguardando_aprovacao'
  | 'aprovado'
  | 'enviado_fornecedor'
  | 'pedido_po'
  | 'proforma_pi'
  | 'sinal_pago'
  | 'producao'
  | 'inspecao'
  | 'embarcado'
  | 'em_transito'
  | 'no_porto'
  | 'desembaraco'
  | 'recebido'
  | 'cancelado'

export type InfoStatus = {
  rotulo: string
  etapa: number | null // etapa do procedimento (1–13)
  quem: string
  significa: string
  oQueFazer: string
  preencher: string
  prazo?: string
  cor: string // classe tailwind do selo
  coluna: ColunaQuadro
}

export type ColunaQuadro = 'preparacao' | 'aprovacao' | 'fornecedor' | 'producao' | 'transito' | 'brasil' | 'recebido' | 'cancelado'

export const COLUNAS_QUADRO: { id: ColunaQuadro; rotulo: string; dica: string }[] = [
  { id: 'preparacao', rotulo: 'Preparação', dica: 'Compras montando o pedido' },
  { id: 'aprovacao', rotulo: 'Aprovação do dono', dica: 'Esperando o dono aprovar, ou aprovado e pronto pra enviar ao agente' },
  { id: 'fornecedor', rotulo: 'Com o fornecedor', dica: 'Enviado, PI, sinal' },
  { id: 'producao', rotulo: 'Produção', dica: 'Fábrica produzindo e inspeção' },
  { id: 'transito', rotulo: 'Em trânsito', dica: 'Embarcado e navio a caminho' },
  { id: 'brasil', rotulo: 'No Brasil', dica: 'No porto e desembaraço' },
  { id: 'recebido', rotulo: 'Recebido', dica: 'No estoque' },
]

export const STATUS: Record<ImpStatus, InfoStatus> = {
  em_preparacao: {
    rotulo: 'Em preparação',
    etapa: 2,
    quem: 'Compras',
    significa: 'Compras está montando o pedido.',
    oQueFazer: 'Juntar a necessidade das empresas e montar o pedido completo: itens, quantidades, preço-alvo, prazo de produção, Incoterm e pagamento. Comparar com o último pedido ao mesmo fornecedor.',
    preencher: 'Empresa, fornecedor, responsável e os itens.',
    prazo: 'Pedido pronto em até 2 dias úteis',
    cor: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    coluna: 'preparacao',
  },
  cotacao: {
    rotulo: 'Cotação',
    etapa: 3,
    quem: 'Compras',
    significa: 'Ainda pedindo preço a um ou mais fornecedores.',
    oQueFazer: 'Comparar fornecedores e fechar o melhor.',
    preencher: 'Fornecedor e observações.',
    cor: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    coluna: 'preparacao',
  },
  aguardando_aprovacao: {
    rotulo: 'Aguardando aprovação',
    etapa: 4,
    quem: 'Dono',
    significa: 'O pedido está com o dono para aprovar.',
    oQueFazer: 'O dono aprova ou pede ajuste aqui no CRM. Se passar de 2 dias úteis, Compras leva para a reunião de segunda.',
    preencher: 'Nada novo.',
    prazo: 'Até 2 dias úteis ou na reunião de segunda',
    cor: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    coluna: 'aprovacao',
  },
  aprovado: {
    rotulo: 'Aprovado — enviar ao agente',
    etapa: 5,
    quem: 'Compras',
    significa: 'O dono aprovou. Falta enviar ao agente na China.',
    oQueFazer: 'Enviar o pedido aprovado ao agente, sempre com o código do processo e com o dono em cópia, e pedir a PI.',
    preencher: 'Ao enviar: data do pedido.',
    prazo: 'No dia da aprovação',
    cor: 'bg-lime-500/15 text-lime-300 border-lime-500/30',
    coluna: 'aprovacao',
  },
  enviado_fornecedor: {
    rotulo: 'Enviado ao fornecedor',
    etapa: 5,
    quem: 'Compras',
    significa: 'O pedido foi enviado ao agente, que repassa ao fornecedor.',
    oQueFazer: 'Cobrar a PI do fornecedor (pelo agente).',
    preencher: 'Data do pedido e Incoterm.',
    prazo: 'PI em até 3 dias úteis',
    cor: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    coluna: 'fornecedor',
  },
  pedido_po: {
    rotulo: 'Pedido (PO)',
    etapa: 5,
    quem: 'Compras',
    significa: 'Pedido fechado; a PI ainda não chegou.',
    oQueFazer: 'Aguardar e cobrar a PI.',
    preencher: 'Fornecedor, PO/PI.',
    prazo: 'PI em até 3 dias úteis',
    cor: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    coluna: 'fornecedor',
  },
  proforma_pi: {
    rotulo: 'Proforma (PI)',
    etapa: 6,
    quem: 'Compras',
    significa: 'PI recebida e conferida.',
    oQueFazer: 'Conferir item por item com o pedido aprovado (preço, quantidade, prazo, pagamento, dados bancários). Divergência vai ao dono antes de aceitar. Lançar sinal e saldo em Pagamentos.',
    preencher: 'PO/PI, valor FOB, ETD previsto; sinal e saldo em Pagamentos.',
    cor: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    coluna: 'fornecedor',
  },
  sinal_pago: {
    rotulo: 'Sinal pago',
    etapa: 7,
    quem: 'Compras + Financeiro',
    significa: 'Adiantamento (normalmente 30%) pago. A produção começa.',
    oQueFazer: 'Confirmar com o agente que o fornecedor recebeu e iniciou a produção.',
    preencher: 'Pagamentos: pago, data e câmbio.',
    prazo: 'No vencimento',
    cor: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    coluna: 'fornecedor',
  },
  producao: {
    rotulo: 'Produção',
    etapa: 8,
    quem: 'Compras',
    significa: 'A fábrica está produzindo (em geral 30 a 60 dias).',
    oQueFazer: 'A cada 15 dias, pedir ao agente a situação e a data de embarque. Atualizar o ETD previsto se mudar.',
    preencher: 'ETD previsto, se mudar. Marcar "atualizei a produção".',
    prazo: 'Cobrar a cada 15 dias',
    cor: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    coluna: 'producao',
  },
  inspecao: {
    rotulo: 'Inspeção',
    etapa: 9,
    quem: 'Compras + Financeiro',
    significa: 'Mercadoria pronta, sendo conferida antes do embarque.',
    oQueFazer: 'Ver fotos, vídeo e contagem do agente. Com a carga aprovada, liberar o saldo ao Financeiro com o código do processo.',
    preencher: 'Pagamentos: saldo pago.',
    prazo: 'Antes do embarque',
    cor: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    coluna: 'producao',
  },
  embarcado: {
    rotulo: 'Embarcado',
    etapa: 10,
    quem: 'Compras',
    significa: 'A carga saiu da fábrica e foi colocada no navio.',
    oQueFazer: 'Pedir BL, Commercial Invoice e Packing List, conferir os três juntos e mandar ao despachante.',
    preencher: 'ETD real, ETA previsto, container, BL e free time.',
    prazo: 'No dia em que chega o BL',
    cor: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    coluna: 'transito',
  },
  em_transito: {
    rotulo: 'Em trânsito',
    etapa: 10,
    quem: 'Compras',
    significa: 'O navio está a caminho (China → Brasil leva uns 35 a 50 dias).',
    oQueFazer: 'Acompanhar a chegada e atualizar o ETA previsto se mudar.',
    preencher: 'ETA previsto, se mudar.',
    cor: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    coluna: 'transito',
  },
  no_porto: {
    rotulo: 'No porto',
    etapa: 11,
    quem: 'Compras + despachante',
    significa: 'A carga chegou ao Brasil.',
    oQueFazer: 'Avisar despachante e Logística. Vigiar o fim do free time.',
    preencher: 'ETA real.',
    prazo: 'Dentro do free time',
    cor: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
    coluna: 'brasil',
  },
  desembaraco: {
    rotulo: 'Desembaraço',
    etapa: 11,
    quem: 'Compras + despachante',
    significa: 'A Receita está analisando e os impostos estão sendo pagos.',
    oQueFazer: 'Acompanhar a liberação e o free time. Com o extrato da DI/DUIMP, lançar os custos.',
    preencher: 'Nº e data da DI, canal; aba Custos com o extrato.',
    prazo: 'Custos até 5 dias úteis após a DI',
    cor: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
    coluna: 'brasil',
  },
  recebido: {
    rotulo: 'Recebido',
    etapa: 13,
    quem: 'Logística + Compras',
    significa: 'A mercadoria chegou ao estoque.',
    oQueFazer: 'Logística confere quantidades e avarias. Compras confere se pagamentos, custos e documentos estão completos e informa o custo de entrada a quem forma preço.',
    preencher: 'Data de recebimento; conferir Pagamentos, Custos e Documentos.',
    prazo: 'No dia da chegada ao estoque',
    cor: 'bg-green-500/15 text-green-300 border-green-500/30',
    coluna: 'recebido',
  },
  cancelado: {
    rotulo: 'Cancelado',
    etapa: null,
    quem: 'Compras',
    significa: 'O pedido não vai acontecer.',
    oQueFazer: 'Anotar o motivo.',
    preencher: 'Motivo do cancelamento.',
    cor: 'bg-red-500/15 text-red-300 border-red-500/30',
    coluna: 'cancelado',
  },
}

export const ORDEM_STATUS = Object.keys(STATUS) as ImpStatus[]
export const ATIVO = (s: ImpStatus) => s !== 'recebido' && s !== 'cancelado'

// Próximo passo "normal" (botão Avançar). Aprovação tem botões próprios.
export const PROXIMO: Partial<Record<ImpStatus, ImpStatus>> = {
  em_preparacao: 'aguardando_aprovacao',
  cotacao: 'aguardando_aprovacao',
  aprovado: 'enviado_fornecedor',
  enviado_fornecedor: 'proforma_pi',
  pedido_po: 'proforma_pi',
  proforma_pi: 'sinal_pago',
  sinal_pago: 'producao',
  producao: 'inspecao',
  inspecao: 'embarcado',
  embarcado: 'em_transito',
  em_transito: 'no_porto',
  no_porto: 'desembaraco',
  desembaraco: 'recebido',
}

export const INCOTERMS: { id: 'EXW' | 'FOB' | 'CFR' | 'CIF' | 'DDP'; entrega: string; voce: string; naPlanilha: string }[] = [
  { id: 'EXW', entrega: 'Na porta da fábrica', voce: 'Tudo a partir dali', naPlanilha: 'Valor da PI em Valor FOB e os custos na China (transporte ao porto, despacho de exportação) em "Outras despesas" ou junto com o frete.' },
  { id: 'FOB', entrega: 'Carregado no navio, no porto da China', voce: 'Frete marítimo, seguro e tudo no Brasil. É o mais comum na China.', naPlanilha: 'Valor da PI em Valor FOB; frete e seguro nos campos próprios dos Custos.' },
  { id: 'CFR', entrega: 'No porto do Brasil, com frete pago', voce: 'Seguro (opcional), impostos e despesas no Brasil', naPlanilha: 'O valor da PI já inclui o frete: deixe o frete em branco nos Custos, pra não contar duas vezes.' },
  { id: 'CIF', entrega: 'No porto do Brasil, com frete e seguro pagos', voce: 'Impostos e despesas no Brasil', naPlanilha: 'O valor da PI já inclui frete e seguro: deixe os dois em branco nos Custos.' },
  { id: 'DDP', entrega: 'Na sua porta, com impostos pagos', voce: 'Nada além do preço (raro e caro)', naPlanilha: 'Só o valor da PI.' },
]

export const TIPOS_PAGAMENTO: { id: 'parcela' | 'sinal' | 'saldo' | 'frete_internacional' | 'impostos' | 'despesas_brasil' | 'outro'; rotulo: string }[] = [
  { id: 'parcela', rotulo: 'Parcela do fornecedor' },
  { id: 'sinal', rotulo: 'Sinal' },
  { id: 'saldo', rotulo: 'Saldo' },
  { id: 'frete_internacional', rotulo: 'Frete internacional' },
  { id: 'impostos', rotulo: 'Impostos' },
  { id: 'despesas_brasil', rotulo: 'Despesas no Brasil' },
  { id: 'outro', rotulo: 'Outro' },
]

// Condição de pagamento personalizável: modelos prontos (os da empresa ficam
// em configuracoes 'importacoes_modelos_pagamento'). momento = quando paga.
export type ParcelaModelo = { rotulo: string; percentual: number; momento: string }
export type ModeloPagamento = { nome: string; parcelas: ParcelaModelo[] }
export const MODELOS_PAGAMENTO_PADRAO: ModeloPagamento[] = [
  { nome: '30% sinal / 70% antes do embarque', parcelas: [{ rotulo: 'Sinal', percentual: 30, momento: 'Na confirmação da PI' }, { rotulo: 'Saldo', percentual: 70, momento: 'Antes do embarque' }] },
  { nome: '30% / 70% contra cópia do BL', parcelas: [{ rotulo: 'Sinal', percentual: 30, momento: 'Na confirmação da PI' }, { rotulo: 'Saldo', percentual: 70, momento: 'Contra cópia do BL' }] },
  {
    nome: '30% antes / 30% depois / 40% final',
    parcelas: [
      { rotulo: 'Antes da produção', percentual: 30, momento: 'Na confirmação da PI' },
      { rotulo: 'Depois da produção', percentual: 30, momento: 'Após a inspeção' },
      { rotulo: 'Final', percentual: 40, momento: 'Contra cópia do BL' },
    ],
  },
  { nome: '100% antecipado', parcelas: [{ rotulo: 'Pagamento único', percentual: 100, momento: 'Antes do embarque' }] },
]
export const MOMENTOS_PAGAMENTO = ['Na confirmação da PI', 'Antes da produção', 'Durante a produção', 'Após a inspeção', 'Antes do embarque', 'Contra cópia do BL', 'Na chegada ao porto', 'Após o desembaraço', 'Data combinada']
export const resumoCondicao = (parcelas: { rotulo: string; percentual: number | null; momento?: string | null }[]) =>
  parcelas.map((p) => `${p.percentual != null ? `${+p.percentual.toFixed(2)}% ` : ''}${p.rotulo}${p.momento && p.momento !== p.rotulo ? ` (${p.momento})` : ''}`).join(' / ')

// Checklist de documentos do procedimento (pasta de cada processo).
export const DOCUMENTOS: { id: string; rotulo: string; quando: string; opcional?: boolean }[] = [
  { id: 'pedido_aprovado', rotulo: 'Pedido aprovado pelo dono', quando: 'Etapa 4' },
  { id: 'pi', rotulo: 'PI (proforma)', quando: 'Etapa 6' },
  { id: 'comprovante_sinal', rotulo: 'Comprovante do sinal', quando: 'Etapa 7' },
  { id: 'inspecao', rotulo: 'Relatório de inspeção', quando: 'Etapa 9', opcional: true },
  { id: 'comprovante_saldo', rotulo: 'Comprovante do saldo', quando: 'Etapa 9' },
  { id: 'commercial_invoice', rotulo: 'Commercial Invoice', quando: 'Etapa 10' },
  { id: 'packing_list', rotulo: 'Packing List', quando: 'Etapa 10' },
  { id: 'bl', rotulo: 'BL', quando: 'Etapa 10' },
  { id: 'di', rotulo: 'Extrato da DI/DUIMP', quando: 'Etapa 11' },
  { id: 'notas_despesas', rotulo: 'Notas de frete, armazenagem e despachante', quando: 'Etapas 11–13' },
  { id: 'recebimento', rotulo: 'Confirmação de recebimento da Logística', quando: 'Etapa 13' },
  { id: 'outro', rotulo: 'Outro documento', quando: 'Qualquer etapa', opcional: true },
]

// Prefixo do código por empresa (ODIN 017.26, JOI 018.26) — o mesmo que já
// usam com a trading. Editável na configuração da tela.
export const PREFIXO_PADRAO: Record<string, string> = {
  'odin-compressores': 'ODIN',
  joitec: 'JOI',
  'odin-tubos': 'OTC',
  'joitec-automacao': 'AUT',
  'compretec-ecommerce': 'CTEC',
  'compretec-loja-fisica': 'CTEC',
  comprefer: 'CFER',
  varias: 'GRP',
}

export function montarCodigo(prefixo: string, sequencia: number, ano: number): string {
  return `${prefixo} ${String(sequencia).padStart(3, '0')}.${String(ano % 100).padStart(2, '0')}`
}

// "ODIN 014.26" / "JOI 015.26" → partes (pra importar a planilha real)
export function lerCodigo(codigo: string): { prefixo: string; sequencia: number; ano: number } | null {
  const m = codigo.trim().toUpperCase().match(/^([A-Z]+)[\s-]*(\d{1,4})[.\/-](\d{2,4})$/)
  if (!m) return null
  const ano = Number(m[3])
  return { prefixo: m[1], sequencia: Number(m[2]), ano: ano < 100 ? 2000 + ano : ano }
}

// ── Datas (YYYY-MM-DD, dia de Brasília) ────────────────────────────────────
export function hojeIso(agora = new Date()): string {
  return new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10)
}
export function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000)
}
export function somarDias(d: string, n: number): string {
  return new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}
// Dias úteis entre duas datas (seg–sex; feriados ficam por conta do servidor)
export function diasUteisEntre(de: string, ate: string): number {
  let n = 0
  for (let d = de; d < ate; d = somarDias(d, 1)) {
    const dia = new Date(`${somarDias(d, 1)}T12:00:00Z`).getUTCDay()
    if (dia !== 0 && dia !== 6) n++
  }
  return n
}

// ── Números da planilha (colunas automáticas) ───────────────────────────────
export type ProcessoDatas = {
  status: ImpStatus
  statusDesde: string // datetime UTC "YYYY-MM-DD HH:MM:SS"
  dataPedido: string | null
  etdPrevisto: string | null
  etaPrevisto: string | null
  etaReal: string | null
  freeTimeDias: number | null
  dataDi: string | null
  producaoAtualizadaEm: string | null
}

export function fimFreeTime(p: Pick<ProcessoDatas, 'etaReal' | 'freeTimeDias'>): string | null {
  return p.etaReal && p.freeTimeDias != null ? somarDias(p.etaReal, p.freeTimeDias) : null
}
export function atrasoDias(p: Pick<ProcessoDatas, 'etaPrevisto' | 'etaReal'>, hoje = hojeIso()): number | null {
  if (!p.etaPrevisto) return null
  if (p.etaReal) return diasEntre(p.etaPrevisto, p.etaReal)
  return Math.max(0, diasEntre(p.etaPrevisto, hoje))
}
export function leadTimeDias(p: Pick<ProcessoDatas, 'dataPedido' | 'etaReal'>): number | null {
  return p.dataPedido && p.etaReal ? diasEntre(p.dataPedido, p.etaReal) : null
}

// ── Avisos ─────────────────────────────────────────────────────────────────
export type Alerta = { chave: string; nivel: 'perigo' | 'atencao' | 'info'; texto: string; oQueFazer: string }

const dataDe = (sqliteUtc: string) => hojeIso(new Date(`${sqliteUtc.replace(' ', 'T')}Z`))

export function alertasDoProcesso(
  p: ProcessoDatas & { custosLancados: boolean; pendenciasEncerramento?: string[] },
  hoje = hojeIso()
): Alerta[] {
  const a: Alerta[] = []
  if (!ATIVO(p.status)) {
    if (p.status === 'recebido' && p.pendenciasEncerramento?.length)
      a.push({ chave: 'encerramento', nivel: 'info', texto: `Encerramento incompleto: ${p.pendenciasEncerramento.join(', ')}`, oQueFazer: 'Completar antes de dar o processo por encerrado.' })
    return a
  }
  const fim = fimFreeTime(p)
  if (fim) {
    const falta = diasEntre(hoje, fim)
    if (falta <= 3)
      a.push({
        chave: 'free_time',
        nivel: 'perigo',
        texto: falta < 0 ? `⚠ Free time acabou há ${-falta} dia(s) — demurrage correndo` : `⚠ Free time acaba ${falta === 0 ? 'hoje' : `em ${falta} dia(s)`}`,
        oQueFazer: 'Falar hoje com o despachante e a trading: o que falta para liberar e retirar a carga.',
      })
  } else if (p.etaPrevisto && !p.etaReal) {
    const falta = diasEntre(hoje, p.etaPrevisto)
    if (falta < 0)
      a.push({ chave: 'eta_vencido', nivel: 'perigo', texto: `⚠ ETA vencido há ${-falta} dia(s)`, oQueFazer: 'Perguntar ao agente de carga ou à trading. Se chegou, preencher o ETA real; se atrasou, atualizar o ETA previsto.' })
    else if (falta <= 7)
      a.push({ chave: 'chega_7', nivel: 'atencao', texto: `Chega ${falta === 0 ? 'hoje' : `em ${falta} dia(s)`}`, oQueFazer: 'Confirmar com o despachante que os documentos estão completos, avisar a Logística e conferir se há caixa para os impostos.' })
  }
  const desde = dataDe(p.statusDesde)
  const uteis = diasUteisEntre(desde, hoje)
  if (p.status === 'aguardando_aprovacao' && uteis > 2)
    a.push({ chave: 'aprovacao_parada', nivel: 'atencao', texto: `Esperando o dono há ${uteis} dias úteis`, oQueFazer: 'Levar para a reunião de segunda.' })
  if (p.status === 'aprovado' && uteis > 0)
    a.push({ chave: 'enviar_agente', nivel: 'atencao', texto: 'Aprovado e ainda não enviado ao agente', oQueFazer: 'Enviar hoje ao agente, com o código do processo, e pedir a PI.' })
  if ((p.status === 'enviado_fornecedor' || p.status === 'pedido_po') && uteis > 3)
    a.push({ chave: 'cobrar_pi', nivel: 'atencao', texto: `PI não chegou (${uteis} dias úteis)`, oQueFazer: 'Cobrar a PI do agente.' })
  if (p.status === 'producao') {
    const ultima = p.producaoAtualizadaEm ? dataDe(p.producaoAtualizadaEm) : desde
    const dias = diasEntre(ultima, hoje)
    if (dias >= 15)
      a.push({ chave: 'cobrar_producao', nivel: 'atencao', texto: `Produção sem atualização há ${dias} dias`, oQueFazer: 'Pedir ao agente a situação da produção e a data de embarque.' })
  }
  if (p.etdPrevisto && ['proforma_pi', 'sinal_pago', 'producao', 'inspecao'].includes(p.status) && p.etdPrevisto < hoje)
    a.push({ chave: 'etd_vencido', nivel: 'atencao', texto: `Embarque previsto (${p.etdPrevisto.split('-').reverse().join('/')}) já passou`, oQueFazer: 'Confirmar com o agente a nova data e atualizar o ETD previsto.' })
  if (p.dataDi && !p.custosLancados && diasUteisEntre(p.dataDi, hoje) > 5)
    a.push({ chave: 'custos', nivel: 'atencao', texto: 'Custos da DI ainda não lançados', oQueFazer: 'Lançar o extrato da DI/DUIMP e as notas na aba Custos (até 5 dias úteis após a DI).' })
  return a
}

export function alertaPagamento(pg: { pago: boolean; vencimento: string | null }, hoje = hojeIso()): Alerta | null {
  if (pg.pago || !pg.vencimento) return null
  const falta = diasEntre(hoje, pg.vencimento)
  if (falta < 0) return { chave: 'pg_vencido', nivel: 'perigo', texto: `⚠ Vencido há ${-falta} dia(s)`, oQueFazer: 'Ver com o Financeiro: se foi pago, marcar Pago; se não, pagar com urgência.' }
  if (falta <= 7) return { chave: 'pg_7', nivel: 'atencao', texto: falta === 0 ? 'Vence hoje' : `Vence em ${falta} dia(s)`, oQueFazer: 'Enviar ao Financeiro com o código do processo.' }
  return null
}

// ── Custo de entrada (landed cost) ─────────────────────────────────────────
export type Creditos = { ipi: boolean; pis: boolean; cofins: boolean; icms: boolean }
export const CREDITOS_PADRAO: Creditos = { ipi: true, pis: true, cofins: true, icms: true }

export type Custos = {
  cambioDi: number | null
  freteUsd: number | null
  seguroUsd: number | null
  ii: number | null
  ipi: number | null
  pis: number | null
  cofins: number | null
  icms: number | null
  taxasPortuarias: number | null
  armazenagem: number | null
  despachante: number | null
  freteInterno: number | null
  outras: number | null
  // Resumo da DUIMP lida do PDF (valor aduaneiro, adições por NCM, itens) — JSON
  duimpJson?: string | null
}
export type ItemCusto = { id: number; quantidade: number; precoUnitUsd: number; custoEstimadoUnit: number | null; eFrete?: boolean; descricao?: string | null; ncm?: string | null }

type AdicaoD = { ncm: string; valorAduaneiro: number; ii: number; ipi: number; pis: number; cofins: number }
type ItemD = { codigo: string | null; descricao: string; ncm: string | null; quantidade: number; totalUsd: number }
type ResumoD = { valorAduaneiro: number; vmleUsd: number | null; freteUsd: number | null; seguroUsd: number | null; adicoes: AdicaoD[]; itens: ItemD[] }

function lerResumoDuimp(json: string | null | undefined): ResumoD | null {
  if (!json) return null
  try {
    const r = JSON.parse(json) as ResumoD
    return r && typeof r.valorAduaneiro === 'number' && r.valorAduaneiro > 0 ? { ...r, adicoes: r.adicoes ?? [], itens: r.itens ?? [] } : null
  } catch {
    return null
  }
}

// Liga cada item do processo (invoice) a um item da DUIMP: pela ordem quando
// as quantidades batem uma a uma; senão pela quantidade (e NCM/descrição pra
// desempatar). Se algum item ficar sem par, não usa a DUIMP por item.
function ligarItensDuimp(itens: ItemCusto[], dItens: ItemD[]): (number | null)[] {
  if (!dItens.length) return itens.map(() => null)
  if (itens.length === dItens.length && itens.every((it, i) => Math.abs(v(it.quantidade) - dItens[i].quantidade) < 0.001)) return itens.map((_, i) => i)
  const usados = new Set<number>()
  const palavras = (t: string | null | undefined) => new Set((t ?? '').toUpperCase().match(/[A-Z0-9][A-Z0-9-]{2,}/g) ?? [])
  return itens.map((it) => {
    let cands = dItens.map((d, j) => ({ d, j })).filter(({ d, j }) => !usados.has(j) && Math.abs(d.quantidade - v(it.quantidade)) < 0.001)
    const ncm = it.ncm?.replace(/\D/g, '')
    if (cands.length > 1 && ncm) {
      const mesmoNcm = cands.filter(({ d }) => d.ncm === ncm)
      if (mesmoNcm.length) cands = mesmoNcm
    }
    if (cands.length > 1) {
      const pw = palavras(it.descricao)
      const comuns = cands.map((c) => ({ ...c, n: [...palavras(c.d.descricao)].filter((w) => pw.has(w)).length }))
      const max = Math.max(...comuns.map((c) => c.n))
      cands = max > 0 ? comuns.filter((c) => c.n === max) : cands
    }
    if (cands.length !== 1) return null
    usados.add(cands[0].j)
    return cands[0].j
  })
}

const v = (x: number | null | undefined) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

export function calcularCustos(input: { incoterm: string | null; valorFobUsd: number | null; itens: ItemCusto[]; custos: Custos | null; creditos: Creditos }) {
  const { custos: c, creditos } = input
  // Linhas de frete/seguro que vieram na invoice (CIF) não são peça: vão pro
  // valor aduaneiro e o custo delas é rateado entre as peças pelo fator.
  const itens = input.itens.filter((i) => !i.eFrete)
  const freteInvoiceUsd = input.itens.filter((i) => i.eFrete).reduce((s, i) => s + v(i.quantidade) * v(i.precoUnitUsd), 0)
  const somaItens = itens.reduce((s, i) => s + v(i.quantidade) * v(i.precoUnitUsd), 0)
  const mercadoriaUsd = itens.length ? somaItens : v(input.valorFobUsd)
  const avisos: string[] = []
  if (input.valorFobUsd && itens.length && Math.abs(somaItens - input.valorFobUsd) > 1 && Math.abs(somaItens + freteInvoiceUsd - input.valorFobUsd) > 1)
    avisos.push(`A soma dos itens (US$ ${somaItens.toFixed(2)}) é diferente do Valor FOB do processo (US$ ${input.valorFobUsd.toFixed(2)}). O custo usa a soma dos itens.`)
  if (!c || !c.cambioDi) return { pronto: false as const, mercadoriaUsd, freteInvoiceUsd, avisos }
  const duimp = lerResumoDuimp(c.duimpJson)
  if (duimp) {
    // A DUIMP é o valor oficial: os avisos de frete em dobro não se aplicam.
  } else if (freteInvoiceUsd > 0 && v(c.freteUsd) + v(c.seguroUsd) > 0)
    avisos.push(`A invoice já traz frete/seguro (US$ ${freteInvoiceUsd.toFixed(2)}) e também tem frete/seguro lançado nos Custos — confira se não está contado duas vezes.`)
  else if (!freteInvoiceUsd && (input.incoterm === 'CFR' || input.incoterm === 'CIF') && v(c.freteUsd) > 0)
    avisos.push(`Incoterm ${input.incoterm}: o valor da PI já inclui o frete. Se ele também está nos Custos, o frete está contado duas vezes.`)
  if (!duimp && !freteInvoiceUsd && input.incoterm === 'CIF' && v(c.seguroUsd) > 0) avisos.push('Incoterm CIF: o seguro já vem na PI. Confira se não está contado duas vezes.')
  if (input.incoterm === 'EXW' && !v(c.outras) && !v(c.freteUsd)) avisos.push('Incoterm EXW: lembre de lançar os custos na China (transporte ao porto, despacho de exportação) em "Outras despesas".')

  const cambio = c.cambioDi
  const vaCalculado = (mercadoriaUsd + freteInvoiceUsd + v(c.freteUsd) + v(c.seguroUsd)) * cambio
  // Com DUIMP lançada, vale o valor aduaneiro dela (é a base dos impostos e da nota).
  const valorAduaneiro = duimp ? duimp.valorAduaneiro : vaCalculado
  const infoDuimp: string[] = []
  if (duimp && Math.abs(vaCalculado - duimp.valorAduaneiro) > 2) {
    const freteD = v(duimp.freteUsd) + v(duimp.seguroUsd)
    infoDuimp.push(
      `Valor aduaneiro da DUIMP: R$ ${duimp.valorAduaneiro.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. ` +
        `A DUIMP declarou mercadoria US$ ${v(duimp.vmleUsd).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} + frete/seguro US$ ${freteD.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` +
        `; a invoice tem mercadoria US$ ${mercadoriaUsd.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}${freteInvoiceUsd ? ` + frete/seguro US$ ${freteInvoiceUsd.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : ''}. O custo usa o da DUIMP.`
    )
  }
  const impostosTodos = v(c.ii) + v(c.ipi) + v(c.pis) + v(c.cofins) + v(c.icms)
  const creditados = (creditos.ipi ? v(c.ipi) : 0) + (creditos.pis ? v(c.pis) : 0) + (creditos.cofins ? v(c.cofins) : 0) + (creditos.icms ? v(c.icms) : 0)
  const impostosNoCusto = impostosTodos - creditados
  const despesas = v(c.taxasPortuarias) + v(c.armazenagem) + v(c.despachante) + v(c.freteInterno) + v(c.outras)
  const custoTotal = valorAduaneiro + impostosNoCusto + despesas
  const mercadoriaBrl = mercadoriaUsd * cambio
  const fator = mercadoriaBrl > 0 ? custoTotal / mercadoriaBrl : null
  // Custo por item. Com DUIMP e todos os itens ligados: igual à nota da
  // trading — valor aduaneiro do item (parte da adição do NCM pelo valor do
  // item na DUIMP, que já tem o frete rateado) + II da adição + impostos sem
  // crédito + despesas rateadas pelo valor aduaneiro. Senão: pelo fator.
  const ligacao = duimp ? ligarItensDuimp(itens, duimp.itens) : itens.map(() => null)
  const pelaDuimp = !!duimp && itens.length > 0 && ligacao.every((j) => j != null)
  if (duimp && itens.length && !pelaDuimp)
    avisos.push('Não consegui ligar todos os itens do processo aos itens da DUIMP (quantidades diferentes). O custo por item está pelo fator, não pela DUIMP.')
  const custoItemDuimp = (j: number) => {
    const d = duimp!.itens[j]
    const doNcm = duimp!.itens.filter((x) => x.ncm === d.ncm)
    const ad = duimp!.adicoes.find((a) => a.ncm === d.ncm)
    const somaNcm = doNcm.reduce((s, x) => s + x.totalUsd, 0)
    const somaTudo = duimp!.itens.reduce((s, x) => s + x.totalUsd, 0)
    const parte = ad && somaNcm > 0 ? d.totalUsd / somaNcm : 0
    const vaItem = ad ? ad.valorAduaneiro * parte : somaTudo > 0 ? (duimp!.valorAduaneiro * d.totalUsd) / somaTudo : 0
    const peso = valorAduaneiro > 0 ? vaItem / valorAduaneiro : 0
    // sem adição (DUIMP antiga): impostos totais rateados pelo valor aduaneiro
    const imp = (k: 'ii' | 'ipi' | 'pis' | 'cofins') => (ad ? ad[k] * parte : v(c[k]) * peso)
    const semCredito = (creditos.ipi ? 0 : imp('ipi')) + (creditos.pis ? 0 : imp('pis')) + (creditos.cofins ? 0 : imp('cofins')) + (creditos.icms ? 0 : v(c.icms) * peso)
    return vaItem + imp('ii') + semCredito + despesas * peso
  }
  const porItem = itens.map((i, n) => {
    const j = ligacao[n]
    const unit = pelaDuimp && j != null ? (v(i.quantidade) > 0 ? custoItemDuimp(j) / v(i.quantidade) : null) : fator != null ? v(i.precoUnitUsd) * cambio * fator : null
    return {
      id: i.id,
      precoBrl: v(i.precoUnitUsd) * cambio,
      custoUnit: unit,
      custoTotal: unit != null ? unit * v(i.quantidade) : null,
      diferencaEstimado: unit != null && i.custoEstimadoUnit ? unit / i.custoEstimadoUnit - 1 : null,
    }
  })
  return {
    pronto: true as const,
    mercadoriaUsd,
    freteInvoiceUsd,
    mercadoriaBrl,
    valorAduaneiro,
    impostosTodos,
    creditados,
    impostosNoCusto,
    despesas,
    custoTotal,
    fator,
    porItem,
    pelaDuimp,
    infoDuimp,
    avisos,
  }
}

// ── Mensagens prontas (copiar e colar no grupo "Importações – Dono") ───────
const usd = (n: number | null | undefined) => (n == null ? '—' : `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`)
const br = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/').slice(0, 5) : '—')

export type ProcessoMsg = {
  codigo: string
  empresa: string | null
  fornecedor: string | null
  valorFobUsd: number | null
  condicaoPagamento: string | null
  prazoProducaoDias: number | null
  etdPrevisto: string | null
  etdReal: string | null
  etaPrevisto: string | null
  container: string | null
  freeTimeFim: string | null
  fator: number | null
  resumoItens: string
}

export function mensagemAprovacao(p: ProcessoMsg): string {
  return [
    `APROVAÇÃO — ${p.codigo}`,
    `Empresa: ${p.empresa ?? 'Várias empresas'}`,
    `Fornecedor: ${p.fornecedor ?? 'a confirmar'}`,
    `Itens: ${p.resumoItens || '—'}`,
    `Valor total: ${usd(p.valorFobUsd)}`,
    `Pagamento: ${p.condicaoPagamento ?? '—'}`,
    `Prazo de produção: ${p.prazoProducaoDias ? `${p.prazoProducaoDias} dias` : '—'}`,
    'Aprovar no CRM: Importações 2.0 → Aguardando aprovação.',
    'Responda APROVADO ou o que mudar.',
  ].join('\n')
}

export function mensagemMarco(marco: 'pi' | 'sinal' | 'embarque' | 'porto' | 'recebido', p: ProcessoMsg, extra?: { valorSinal?: number | null; cambioSinal?: number | null }): string {
  const cab = `${p.codigo} · ${p.empresa ?? 'Várias empresas'}`
  switch (marco) {
    case 'pi':
      return `${cab} · PI recebida e conferida. ${usd(p.valorFobUsd)}, embarque previsto ${br(p.etdPrevisto)}`
    case 'sinal':
      return `${p.codigo} · Sinal de ${usd(extra?.valorSinal)} pago${extra?.cambioSinal ? ` (câmbio ${extra.cambioSinal.toFixed(2).replace('.', ',')})` : ''}. Produção iniciada`
    case 'embarque':
      return `${p.codigo} · Embarcou em ${br(p.etdReal)}. Chegada prevista ${br(p.etaPrevisto)}.${p.container ? ` Container ${p.container}` : ''}`
    case 'porto':
      return `${p.codigo} · Chegou ao porto.${p.freeTimeFim ? ` Free time até ${br(p.freeTimeFim)}.` : ''} Despachante já com os documentos`
    case 'recebido':
      return `${p.codigo} · Recebido no estoque.${p.fator ? ` Custo de entrada calculado: fator ${p.fator.toFixed(2).replace('.', ',')}` : ''}`
  }
}
