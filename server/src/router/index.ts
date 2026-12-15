import { marcosIaRouter } from './marcosIa.js'
import { recadosRouter } from './recados.js'
import { authRouter } from './auth.js'
import { clientesRouter } from './clientes.js'
import { funilRouter } from './funil.js'
import { contatosRouter } from './contatos.js'
import { carteiraRouter } from './carteira.js'
import { usersRouter } from './users.js'
import { reportsRouter } from './reports.js'
import { mapaClientesRouter } from './mapaClientes.js'
import { notificationsRouter } from './notifications.js'
import { messageTemplatesRouter } from './messageTemplates.js'
import { configuracoesRouter } from './configuracoes.js'
import { metasRouter } from './metas.js'
import { painelRouter } from './painel.js'
import { backupRouter } from './backup.js'
import { resumoDiarioRouter } from './resumoDiario.js'
import { gotoRouter } from './goto.js'
import { compromissosRouter } from './compromissos.js'
import { vendasRouter } from './vendas.js'
import { pedidosRouter } from './pedidos.js'
import { empresasRouter } from './empresas.js'
import { maquinasRouter } from './maquinas.js'
import { telefonesRouter } from './telefones.js'
import { prospeccaoRouter } from './prospeccao.js'
import { prospeccaoOdinRouter } from './prospeccaoOdin.js'
import { aprovacoesRouter } from './aprovacoes.js'
import { designRouter } from './design.js'
import { calendarioMktRouter } from './calendarioMkt.js'
import { marketingFluxoRouter } from './marketingFluxo.js'
import { requisicaoPostoRouter } from './requisicaoPosto.js'
import { liberacaoCreditoRouter } from './liberacaoCredito.js'
import { solicitacaoCreditoRouter } from './solicitacaoCredito.js'
import { pedidosCreditoPropostaRouter } from './pedidosCreditoProposta.js'
import { chatRouter } from './chat.js'
import { cartaoRouter } from './cartao.js'
import { suframaRouter } from './suframa.js'
import { revendaFinanceiroRouter } from './revendaFinanceiro.js'
import { adiantamentoPixRouter } from './adiantamentoPix.js'
import { pilotoFinanceiroRouter } from './pilotoFinanceiro.js'
import { linksPagamentoRouter } from './linksPagamento.js'
import { faturamentoIsentosRouter } from './faturamentoIsentos.js'
import { alertaBalcaoRouter } from './alertaBalcao.js'
import { arquivosContabilidadeRouter } from './arquivosContabilidade.js'
import { cobrancaSapRouter } from './cobrancaSap.js'
import { instagramRouter } from './instagram.js'
import { financeiroRouter } from './financeiro.js'
import { vinculosRouter } from './vinculos.js'
import { emailsRouter } from './emails.js'
import { activityRouter } from './activity.js'
import { caixaRouter } from './caixa.js'
import { comprasRouter } from './compras.js'
import { comprasProcessoRouter } from './comprasProcesso.js'
import { importacoesRouter } from './importacoes.js'
import { metaConversoesRouter } from './metaConversoes.js'
import { permissoesRouter } from './permissoes.js'
import { acessosRouter } from './acessos.js'
import { funcaoTemplatesRouter } from './funcaoTemplates.js'
import { vagasRouter } from './vagas.js'
import { candidatosRouter } from './candidatos.js'
import { mensagensRhRouter } from './mensagensRh.js'
import { contasVinculadasRouter } from './contasVinculadas.js'
import { integracoesRouter } from './integracoes.js'
import { brevoRouter } from './brevo.js'
import { leadsRouter } from './leads.js'
import { leadsRelatoriosRouter } from './leadsRelatorios.js'
import { marketingGeralRouter } from './marketingGeral.js'
import { painelMarketingRouter } from './painelMarketing.js'
import { painelEcommerceRouter } from './painelEcommerce.js'
import { exportacaoRouter } from './exportacao.js'
import { googleDriveRouter } from './googleDrive.js'
import { leadsRegioesRouter } from './leadsRegioes.js'
import { sidebarGruposRouter } from './sidebarGrupos.js'
import { historicoSapRouter } from './historicoSap.js'
import { sapFinanceiroRouter } from './sapFinanceiro.js'
import { conferenciaSapRouter } from './conferenciaSap.js'
import { pedidosTrocadosRouter } from './pedidosTrocados.js'
import { clientesSapRouter } from './clientesSap.js'
import { expedicaoRouter } from './expedicao.js'
import { lojaRastreamentoRouter } from './lojaRastreamento.js'
import { pabxRouter } from './pabx.js'
import { beemotikRouter } from './beemotik.js'
import { resumoWhatsappRouter } from './resumoWhatsapp.js'
import { agendaContatosRouter } from './agendaContatos.js'
import { observacoesRouter } from './observacoes.js'
import { motivosPerdaRouter } from './motivosPerda.js'
import { clientesDuplicadosRouter } from './clientesDuplicados.js'
import { devolucoesRouter } from './devolucoes.js'
import { devolucaoEcommerceRouter } from './devolucaoEcommerce.js'
import { ordensRouter } from './ordens/index.js'
import { garantiasRouter } from './garantias.js'
import { propostasRouter } from './propostas.js'
import { revendasRouter } from './revendas.js'
import { estoqueRouter } from './estoque.js'
import { estoqueMovRouter } from './estoqueMov.js'
import { visitasRouter } from './visitas.js'
import { roteirosRouter } from './roteiros.js'
import { qualidadeRouter } from './qualidade.js'
import { configuracoesOdinRouter } from './configuracoesOdin.js'
import { relatoriosOdinRouter } from './relatoriosOdin.js'
import { posVendaOdinRouter } from './posVendaOdin.js'
import { posVendaLojaRouter } from './posVendaLoja.js'
import { servicosRouter } from './servicos.js'
import { dashboardOdinRouter } from './dashboardOdin.js'
import { calendarioOdinRouter } from './calendarioOdin.js'
import { demandasRouter } from './demandas.js'
import { demonstracoesRouter } from './demonstracoes.js'
import { boletosRouter } from './boletos.js'
import { negociacoesRouter } from './negociacoes.js'
import { leadCampaignsRouter } from './leadCampaigns.js'
import { avisoLeadsRouter } from './avisoLeads.js'
import { whatsappCapturaRouter } from './whatsappCaptura.js'
import { marketingRouter } from './marketing.js'
import { marketingModuloRouter } from './marketingModulo.js'
import { router } from './_base.js'
import { cotacoesCrmRouter } from './cotacoesCrm.js'
import { cadastrosClientesRouter } from './cadastrosClientes.js'
import { preCadastroOdinRouter } from './preCadastroOdin.js'
import { fotosProdutosRouter } from './fotosProdutos.js'

export { router, publicProcedure, protectedProcedure, adminProcedure } from './_base.js'

export const appRouter = router({
  auth: authRouter,
  clientes: clientesRouter,
  funil: funilRouter,
  contatos: contatosRouter,
  carteira: carteiraRouter,
  users: usersRouter,
  reports: reportsRouter,
  mapaClientes: mapaClientesRouter,
  notifications: notificationsRouter,
  messageTemplates: messageTemplatesRouter,
  configuracoes: configuracoesRouter,
  metas: metasRouter,
  painel: painelRouter,
  backup: backupRouter,
  resumoDiario: resumoDiarioRouter,
  goto: gotoRouter,
  compromissos: compromissosRouter,
  vendas: vendasRouter,
  pedidos: pedidosRouter,
  empresas: empresasRouter,
  maquinas: maquinasRouter,
  telefones: telefonesRouter,
  prospeccao: prospeccaoRouter,
  prospeccaoOdin: prospeccaoOdinRouter,
  aprovacoes: aprovacoesRouter,
  design: designRouter,
  marketingFluxo: marketingFluxoRouter,
  calendarioMkt: calendarioMktRouter,
  requisicaoPosto: requisicaoPostoRouter,
  suframa: suframaRouter,
  revendaFinanceiro: revendaFinanceiroRouter,
  adiantamentoPix: adiantamentoPixRouter,
  pilotoFinanceiro: pilotoFinanceiroRouter,
  linksPagamento: linksPagamentoRouter,
  faturamentoIsentos: faturamentoIsentosRouter,
  alertaBalcao: alertaBalcaoRouter,
  arquivosContabilidade: arquivosContabilidadeRouter,
  cobrancaSap: cobrancaSapRouter,
  liberacaoCredito: liberacaoCreditoRouter,
  solicitacaoCredito: solicitacaoCreditoRouter,
  pedidosCreditoProposta: pedidosCreditoPropostaRouter,
  chat: chatRouter,
  cartao: cartaoRouter,
  instagram: instagramRouter,
  financeiro: financeiroRouter,
  vinculos: vinculosRouter,
  emails: emailsRouter,
  activity: activityRouter,
  caixa: caixaRouter,
  compras: comprasRouter,
  comprasProcesso: comprasProcessoRouter,
  importacoes: importacoesRouter,
  metaConversoes: metaConversoesRouter,
  permissoes: permissoesRouter,
  acessos: acessosRouter,
  funcaoTemplates: funcaoTemplatesRouter,
  vagas: vagasRouter,
  candidatos: candidatosRouter,
  mensagensRh: mensagensRhRouter,
  contasVinculadas: contasVinculadasRouter,
  integracoes: integracoesRouter,
  leads: leadsRouter,
  leadsRelatorios: leadsRelatoriosRouter,
  marketingGeral: marketingGeralRouter,
  painelMarketing: painelMarketingRouter,
  painelEcommerce: painelEcommerceRouter,
  exportacao: exportacaoRouter,
  googleDrive: googleDriveRouter,
  leadsRegioes: leadsRegioesRouter,
  sidebarGrupos: sidebarGruposRouter,
  historicoSap: historicoSapRouter,
  sapFinanceiro: sapFinanceiroRouter,
  conferenciaSap: conferenciaSapRouter,
  pedidosTrocados: pedidosTrocadosRouter,
  clientesSap: clientesSapRouter,
  pabx: pabxRouter,
  beemotik: beemotikRouter,
  resumoWhatsapp: resumoWhatsappRouter,
  agendaContatos: agendaContatosRouter,
  observacoes: observacoesRouter,
  motivosPerda: motivosPerdaRouter,
  clientesDuplicados: clientesDuplicadosRouter,
  devolucoes: devolucoesRouter,
  devolucaoEcommerce: devolucaoEcommerceRouter,
  ordens: ordensRouter,
  garantias: garantiasRouter,
  propostas: propostasRouter,
  revendas: revendasRouter,
  estoque: estoqueRouter,
  estoqueMov: estoqueMovRouter,
  visitas: visitasRouter,
  roteiros: roteirosRouter,
  qualidade: qualidadeRouter,
  configuracoesOdin: configuracoesOdinRouter,
  relatoriosOdin: relatoriosOdinRouter,
  posVendaOdin: posVendaOdinRouter,
  posVendaLoja: posVendaLojaRouter,
  servicos: servicosRouter,
  dashboardOdin: dashboardOdinRouter,
  calendarioOdin: calendarioOdinRouter,
  demandas: demandasRouter,
  demonstracoes: demonstracoesRouter,
  boletos: boletosRouter,
  negociacoes: negociacoesRouter,
  leadCampaigns: leadCampaignsRouter,
  avisoLeads: avisoLeadsRouter,
  whatsappCaptura: whatsappCapturaRouter,
  marketing: marketingRouter,
  marketingModulo: marketingModuloRouter,
  brevo: brevoRouter,
  expedicao: expedicaoRouter,
  lojaRastreamento: lojaRastreamentoRouter,
  cotacoesCrm: cotacoesCrmRouter,
  cadastrosClientes: cadastrosClientesRouter,
  preCadastroOdin: preCadastroOdinRouter,
  fotosProdutos: fotosProdutosRouter,
  recados: recadosRouter,
  marcosIa: marcosIaRouter,
})

export type AppRouter = typeof appRouter
