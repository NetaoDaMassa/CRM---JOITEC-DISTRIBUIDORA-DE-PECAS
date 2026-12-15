import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import { trpc } from './lib/trpc'
import Layout from './components/Layout'
import { FEATURES_SEMPRE_LIBERADAS, FEATURES_GUIA_FINANCEIRO } from './components/Sidebar'
import Login from './pages/Login'
import TrocarSenha from './pages/TrocarSenha'
import EsqueciSenha from './pages/EsqueciSenha'
import Clientes from './pages/Clientes'
import ClienteNovo from './pages/ClienteNovo'
import ClienteDetail from './pages/ClienteDetail'
import BoletosCarteira from './pages/BoletosCarteira'
import ConferenciaSap from './pages/ConferenciaSap'
import PedidosTrocados from './pages/PedidosTrocados'
import Cotacoes from './pages/Cotacoes'
import ClientesSap from './pages/ClientesSap'
import Prospeccao from './pages/Prospeccao'
import ProspeccaoOdin from './pages/ProspeccaoOdin'
import Demonstracoes from './pages/Demonstracoes'
import MarcosConversas from './pages/admin/MarcosConversas'
import AdminAprovacoes from './pages/admin/Aprovacoes'

import AdminDashboard from './pages/admin/Dashboard'
import AdminUsers from './pages/admin/Users'
import AdminCarteira from './pages/admin/Carteira'
import AdminBancoClientes from './pages/admin/BancoClientes'
import AdminLixeira from './pages/admin/Lixeira'
import ResumoRelatorios from './pages/relatorios/Resumo'
import DetalheRelatorio from './pages/relatorios/Detalhe'
import ExportarRelatorios from './pages/relatorios/Exportar'
import AdminMessageTemplates from './pages/admin/MessageTemplates'
import AdminConfiguracoes from './pages/admin/Configuracoes'
import AdminCaixa from './pages/admin/Caixa'
import AdminCompras from './pages/admin/Compras'
import AdminBackup from './pages/admin/Backup'
import AdminMetas from './pages/admin/Metas'
import AdminKanban from './pages/admin/Kanban'
import AdminCalendario from './pages/admin/Calendario'
import MinhaAgenda from './pages/MinhaAgenda'
import SalasReuniao from './pages/SalasReuniao'
import AdminPermissoes from './pages/admin/Permissoes'
import AdminAcessos from './pages/admin/Acessos'
import AdminFuncoes from './pages/admin/Funcoes'
import AdminVagas from './pages/admin/Vagas'
import AdminCandidatos from './pages/admin/Candidatos'
import AdminMensagensRh from './pages/admin/MensagensRh'
import AdminAnalytics from './pages/admin/Analytics'
import MarketingModulo from './pages/admin/MarketingModulo'
import DatasDoAno from './pages/admin/DatasDoAno'
import MarketingRelatorioGeral from './pages/admin/MarketingRelatorioGeral'
import Leads from './pages/admin/Leads'
import LeadDetail from './pages/admin/LeadDetail'
import LeadsKanban from './pages/admin/LeadsKanban'
import LeadsDesqualificados from './pages/admin/LeadsDesqualificados'
import LeadsRelatorios from './pages/admin/LeadsRelatorios'
import Campanhas from './pages/admin/Campanhas'
import IntegracaoBrevo from './pages/admin/IntegracaoBrevo'
import IntegracaoInstagram from './pages/admin/IntegracaoInstagram'
import LeadsRegioes from './pages/admin/LeadsRegioes'
import SidebarGrupos from './pages/admin/SidebarGrupos'
import HistoricoSap from './pages/admin/HistoricoSap'
import AutomacaoLeads from './pages/admin/AutomacaoLeads'
import WhatsappCaptura from './pages/admin/WhatsappCaptura'
import Demandas from './pages/Demandas'
import Recados from './pages/Recados'
import Boletos from './pages/admin/Boletos'
import Negociacoes from './pages/admin/Negociacoes'

import VendorDashboard from './pages/vendor/Dashboard'
import VendorKanban from './pages/vendor/Kanban'
import FilaHoje from './pages/vendor/FilaHoje'
import SolicitarDesign from './pages/vendor/SolicitarDesign'
import RequisicaoPosto from './pages/admin/RequisicaoPosto'
import ControleSuframa from './pages/admin/ControleSuframa'
import RevendasFinanceiroOdin from './pages/admin/RevendasFinanceiroOdin'
import Expedicao from './pages/admin/Expedicao'
import ExpedicaoDesempenho from './pages/admin/ExpedicaoDesempenho'
import ExpedicaoEquipe from './pages/admin/ExpedicaoEquipe'
import CadastroClientesSap from './pages/CadastroClientesSap'
import AprovacaoCadastros from './pages/admin/AprovacaoCadastros'
import LojaRastreamento from './pages/admin/LojaRastreamento'
import LigacoesPabx from './pages/admin/LigacoesPabx'
import Beemotik, { MeuWhatsapp } from './pages/admin/Beemotik'
import ResumoWhatsapp from './pages/ResumoWhatsapp'
import AgendaContatos from './pages/AgendaContatos'
import ObservacoesDoMes from './pages/ObservacoesDoMes'
import Servicos from './pages/Servicos'
import GrupoOdin from './pages/admin/GrupoOdin'
import LiberacaoCredito from './pages/admin/LiberacaoCredito'
import AdiantamentoPix from './pages/admin/AdiantamentoPix'
import LinksPagamento from './pages/admin/LinksPagamento'
import LinkPagamentoVendor from './pages/vendor/LinkPagamento'
import FaturamentoIsentos from './pages/admin/FaturamentoIsentos'
import ArquivosContabilidade from './pages/admin/ArquivosContabilidade'
import CobrancaSap from './pages/admin/CobrancaSap'
import PilotoFinanceiro from './pages/admin/PilotoFinanceiro'
import SolicitacaoCreditoAdmin from './pages/admin/SolicitacaoCredito'
import CreditoTempoResposta from './pages/admin/CreditoTempoResposta'
import CadastroTempoAprovacao from './pages/admin/CadastroTempoAprovacao'
import SolicitacaoCreditoVendor from './pages/vendor/SolicitacaoCredito'
import CartaoCredito from './pages/vendor/CartaoCredito'
import CartaoCreditoRelatorio from './pages/admin/CartaoCreditoRelatorio'
import GuiaFinanceiro from './pages/admin/GuiaFinanceiro'
import MotivosPerda from './pages/admin/MotivosPerda'
import PainelPerdas from './pages/admin/PainelPerdas'
import ClientesDuplicados from './pages/admin/ClientesDuplicados'
import FaturamentoGeral from './pages/vendor/FaturamentoGeral'
import Chat from './pages/Chat'
import FilaPosVenda from './pages/FilaPosVenda'
import PesquisaPosVenda from './pages/PesquisaPosVenda'
import AprovarPecas from './pages/AprovarPecas'
import PedirMarketing from './pages/PedirMarketing'
import PainelTV from './pages/PainelTV'
import PainelFinanceiro from './pages/PainelFinanceiro'
import PainelTvOdin from './pages/PainelTvOdin'
import PainelTvMarketing from './pages/PainelTvMarketing'
import PainelEcommerce from './pages/PainelEcommerce'
import PainelEcommerceConfig from './pages/admin/PainelEcommerceConfig'
import PainelTvLogistica from './pages/PainelTvLogistica'
import Devolucoes from './pages/Devolucoes'
import MarketingArquivos from './pages/MarketingArquivos'
import OrdensKanban from './pages/OrdensKanban'
import GarantiasKanban from './pages/GarantiasKanban'
import PropostasKanban from './pages/PropostasKanban'
import Revendas from './pages/Revendas'
import Estoque from './pages/Estoque'
import Visitas from './pages/Visitas'
import ControleQualidade from './pages/ControleQualidade'
import ConfiguracoesOdin from './pages/ConfiguracoesOdin'
import RelatoriosOdin from './pages/RelatoriosOdin'
import DashboardOdin from './pages/DashboardOdin'
import ResultadosOdin from './pages/ResultadosOdin'
import CalendarioOdin from './pages/CalendarioOdin'
import DevolucaoSolicitar from './pages/DevolucaoSolicitar'
import DevolucaoAcompanhar from './pages/DevolucaoAcompanhar'
import DevolucaoMecanica from './pages/DevolucaoMecanica'
import DevolucaoDemonstracao from './pages/DevolucaoDemonstracao'
import DevolucaoRelatorios from './pages/DevolucaoRelatorios'
import DevolucaoEcommerce from './pages/DevolucaoEcommerce'
// Setor de Compras — processo completo (2026-11-04)
import SolicitarCompra from './pages/compras/SolicitarCompra'
import ComprasQuadro from './pages/compras/ComprasQuadro'
import CompraDetalhe from './pages/compras/CompraDetalhe'
import AprovarCompras from './pages/compras/AprovarCompras'
import FornecedoresCompras from './pages/compras/Fornecedores'
import DashboardCompras from './pages/compras/DashboardCompras'
import RelatoriosCompras from './pages/compras/RelatoriosCompras'
import Importacoes from './pages/importacoes/Importacoes'
import ImportacaoDetalhe from './pages/importacoes/ImportacaoDetalhe'

function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth()
  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-dark-950">
        <div className="text-gold-500 text-xl font-heading">Carregando...</div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  if (user?.role !== 'admin') return <Navigate to="/vendedor" replace />
  return <>{children}</>
}

function SuperAdminGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  if (!user?.superAdmin) return <Navigate to="/" replace />
  return <>{children}</>
}

// Bloqueia acesso direto por URL a uma página que o admin não tem
// permissão pra ver (o Sidebar já filtra o link, isso cobre quem digita a
// URL na mão). superAdmin sempre passa, sem depender de linha na tabela.
// `feature` aceita uma lista: basta ter UMA delas liberada (ex: Guia do
// Financeiro abre pra quem tem qualquer tela do Financeiro).
function FeatureGuard({ feature, children }: { feature: string | string[]; children: React.ReactNode }) {
  const { user } = useAuth()
  const { data: minhasFeatures, isLoading } = trpc.permissoes.minhasPermissoes.useQuery(undefined, {
    enabled: !!user && user.role === 'admin' && !user.superAdmin,
  })
  // Features liberadas pra todo mundo (ex: 'arquivos'/Arquivos-Mídia) não
  // dependem de linha em Permissões — o Sidebar já mostra o link pra qualquer
  // um, então a página tem que abrir igual, senão o admin não-superAdmin clica
  // e leva "sem permissão". Mesma lista usada no Sidebar.
  const lista = Array.isArray(feature) ? feature : [feature]
  if (lista.some((f) => FEATURES_SEMPRE_LIBERADAS.has(f))) return <>{children}</>
  if (!user || user.role !== 'admin' || user.superAdmin) return <>{children}</>
  if (isLoading) return null
  if (!lista.some((f) => minhasFeatures?.includes(f))) {
    return (
      <div className="p-6 text-center text-dark-400">
        <p>Você não tem permissão pra acessar essa área. Fale com o administrador.</p>
      </div>
    )
  }
  return <>{children}</>
}

// Tela inicial do vendedor: o Kanban (que tem o Painel do dia no topo) —
// o antigo "Meu Painel" repetia o Painel do dia e os Relatórios. Quem não
// tem o Kanban liberado continua caindo no Meu Painel. Pedido do João,
// 2026-10-22.
// Odin Compressores não usa o Dashboard padrão (ele soma só as vendas do
// Kanban e ignora pedidos de máquina — mostrava a meta da empresa errada):
// a tela inicial lá é o Resultados Odin. Pedido do João, 2026-10-26.
function useEhOdinCompressores() {
  const { empresaAtivaId } = useAuth()
  const { data: empresas } = trpc.empresas.list.useQuery()
  return { carregando: !empresas, odin: empresas?.find((e) => e.id === empresaAtivaId)?.slug === 'odin-compressores' }
}

function InicioAdmin() {
  const { user } = useAuth()
  const { carregando, odin } = useEhOdinCompressores()
  const { data: minhasFeatures, isLoading } = trpc.permissoes.minhasPermissoes.useQuery(undefined, {
    enabled: user?.role === 'admin' && !user.superAdmin,
  })
  if (carregando || (!user?.superAdmin && isLoading)) return null
  if (odin && (user?.superAdmin || minhasFeatures?.includes('dashboard_odin'))) return <Navigate to="/admin/resultados-odin" replace />
  return (
    <FeatureGuard feature="dashboard">
      <AdminDashboard />
    </FeatureGuard>
  )
}

function InicioVendedor() {
  const { user } = useAuth()
  const { carregando, odin } = useEhOdinCompressores()
  const { data: minhasFeatures, isLoading } = trpc.permissoes.minhasPermissoes.useQuery(undefined, {
    enabled: user?.role === 'vendor',
  })
  if (user?.role === 'vendor') {
    if (isLoading || carregando) return null
    if (odin && minhasFeatures?.includes('dashboard_odin')) return <Navigate to="/vendedor/resultados-odin" replace />
    if (minhasFeatures?.includes('kanban')) return <Navigate to="/vendedor/kanban" replace />
  }
  return <VendorDashboard />
}

export default function App() {
  const { user } = useAuth()

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/trocar-senha" element={<TrocarSenha />} />
        <Route path="/esqueci-senha" element={<EsqueciSenha />} />
        {/* Formulário/rastreio público de Devolução — sem login, é o link
            compartilhado com o cliente de fora. */}
        <Route path="/devolucao/solicitacao" element={<DevolucaoSolicitar />} />
        <Route path="/devolucao/acompanhar" element={<DevolucaoAcompanhar />} />
        {/* Pesquisa de satisfação do Pós-venda (Odin) — link mandado pro cliente. */}
        <Route path="/pesquisa/:token" element={<PesquisaPosVenda />} />
        <Route path="/aprovar/:token" element={<AprovarPecas />} />
        <Route
          path="/painel-tv"
          element={
            <AuthGuard>
              <AdminGuard>
                <FeatureGuard feature="painel_tv">
                  <PainelTV />
                </FeatureGuard>
              </AdminGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/painel-financeiro"
          element={
            <AuthGuard>
              <AdminGuard>
                <FeatureGuard feature="painel_financeiro">
                  <PainelFinanceiro />
                </FeatureGuard>
              </AdminGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/painel-tv-odin"
          element={
            <AuthGuard>
              <AdminGuard>
                <FeatureGuard feature="painel_tv_odin">
                  <PainelTvOdin />
                </FeatureGuard>
              </AdminGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/painel-tv-logistica"
          element={
            <AuthGuard>
              <AdminGuard>
                <FeatureGuard feature="painel_logistica">
                  <PainelTvLogistica />
                </FeatureGuard>
              </AdminGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/painel-ecommerce"
          element={
            // Sem AdminGuard: as vendedoras do e-commerce (vendor) com a
            // permissão também abrem — o servidor confere (adminOrFeatureProcedure).
            <AuthGuard>
              <FeatureGuard feature="painel_ecommerce">
                <PainelEcommerce />
              </FeatureGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/painel-tv-marketing"
          element={
            <AuthGuard>
              <AdminGuard>
                <FeatureGuard feature="painel_tv_marketing">
                  <PainelTvMarketing />
                </FeatureGuard>
              </AdminGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/"
          element={
            <AuthGuard>
              <Layout />
            </AuthGuard>
          }
        >
          {/* Admin routes */}
          <Route path="admin" element={<AdminGuard><InicioAdmin /></AdminGuard>} />
          <Route path="admin/kanban" element={<AdminGuard><FeatureGuard feature="kanban"><AdminKanban /></FeatureGuard></AdminGuard>} />
          <Route path="admin/recados" element={<AdminGuard><Recados /></AdminGuard>} />
          <Route path="admin/demandas" element={<AdminGuard><FeatureGuard feature="demandas"><Demandas /></FeatureGuard></AdminGuard>} />
          <Route path="admin/calendario" element={<AdminGuard><FeatureGuard feature="agenda"><AdminCalendario /></FeatureGuard></AdminGuard>} />
          <Route path="admin/minha-agenda" element={<AdminGuard><MinhaAgenda /></AdminGuard>} />
          <Route path="admin/salas-reuniao" element={<AdminGuard><SalasReuniao /></AdminGuard>} />
          <Route path="admin/clientes" element={<AdminGuard><FeatureGuard feature="clientes"><Clientes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/boletos-carteira" element={<AdminGuard><BoletosCarteira /></AdminGuard>} />
          <Route path="admin/conferencia-sap" element={<AdminGuard><ConferenciaSap /></AdminGuard>} />
          <Route path="admin/pedidos-trocados" element={<AdminGuard><FeatureGuard feature="pedidos_trocados"><PedidosTrocados /></FeatureGuard></AdminGuard>} />
          <Route path="admin/cotacoes" element={<AdminGuard><FeatureGuard feature="cotacoes"><Cotacoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/cadastro-clientes" element={<AdminGuard><FeatureGuard feature="cadastro_cliente_sap"><CadastroClientesSap /></FeatureGuard></AdminGuard>} />
          <Route path="admin/aprovacao-cadastros" element={<AdminGuard><FeatureGuard feature="aprovacao_cadastro_cliente"><AprovacaoCadastros /></FeatureGuard></AdminGuard>} />
          <Route path="admin/clientes-sap" element={<AdminGuard><ClientesSap /></AdminGuard>} />
          <Route path="admin/prospeccao" element={<AdminGuard><FeatureGuard feature="prospeccao"><Prospeccao /></FeatureGuard></AdminGuard>} />
          <Route path="admin/aprovacoes" element={<AdminGuard><FeatureGuard feature="aprovacoes"><AdminAprovacoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/clientes/novo" element={<AdminGuard><FeatureGuard feature="clientes"><ClienteNovo /></FeatureGuard></AdminGuard>} />
          <Route path="admin/clientes/:id" element={<AdminGuard><FeatureGuard feature="clientes"><ClienteDetail /></FeatureGuard></AdminGuard>} />
          <Route path="admin/carteira" element={<AdminGuard><FeatureGuard feature="carteira"><AdminCarteira /></FeatureGuard></AdminGuard>} />
          <Route path="admin/banco-clientes" element={<AdminGuard><FeatureGuard feature="banco_clientes"><AdminBancoClientes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/lixeira" element={<AdminGuard><FeatureGuard feature="lixeira"><AdminLixeira /></FeatureGuard></AdminGuard>} />
          <Route path="admin/relatorios" element={<AdminGuard><FeatureGuard feature="relatorios"><ResumoRelatorios /></FeatureGuard></AdminGuard>} />
          <Route path="admin/relatorios/exportar" element={<AdminGuard><FeatureGuard feature="relatorios"><ExportarRelatorios /></FeatureGuard></AdminGuard>} />
          <Route path="admin/relatorios/:slug" element={<AdminGuard><FeatureGuard feature="relatorios"><DetalheRelatorio /></FeatureGuard></AdminGuard>} />
          <Route path="admin/usuarios" element={<AdminGuard><FeatureGuard feature="usuarios"><AdminUsers /></FeatureGuard></AdminGuard>} />
          <Route path="admin/mensagens" element={<AdminGuard><FeatureGuard feature="mensagens"><AdminMessageTemplates /></FeatureGuard></AdminGuard>} />
          <Route path="admin/configuracoes" element={<AdminGuard><FeatureGuard feature="configuracoes"><AdminConfiguracoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/caixa" element={<AdminGuard><FeatureGuard feature="caixa"><AdminCaixa /></FeatureGuard></AdminGuard>} />
          <Route path="admin/boletos" element={<AdminGuard><FeatureGuard feature="boletos"><Boletos /></FeatureGuard></AdminGuard>} />
          <Route path="admin/negociacoes" element={<AdminGuard><FeatureGuard feature="negociacoes"><Negociacoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/faturamento-geral" element={<AdminGuard><FeatureGuard feature="faturamento_geral"><FaturamentoGeral /></FeatureGuard></AdminGuard>} />
          <Route path="admin/cartao-credito" element={<AdminGuard><FeatureGuard feature="cartao_credito"><CartaoCredito /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras" element={<AdminGuard><FeatureGuard feature="compras"><AdminCompras /></FeatureGuard></AdminGuard>} />
          <Route path="admin/importacoes" element={<AdminGuard><FeatureGuard feature={['importacoes', 'importacoes_aprovar']}><Importacoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/importacoes/:id" element={<AdminGuard><FeatureGuard feature={['importacoes', 'importacoes_aprovar']}><ImportacaoDetalhe /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras-solicitar" element={<AdminGuard><FeatureGuard feature={['compras_solicitar', 'compras_gestao', 'compras_aprovar', 'compras_relatorios']}><SolicitarCompra /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras-quadro" element={<AdminGuard><FeatureGuard feature={['compras_gestao', 'compras_aprovar', 'compras_relatorios']}><ComprasQuadro /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras-aprovar" element={<AdminGuard><FeatureGuard feature="compras_aprovar"><AprovarCompras /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras-fornecedores" element={<AdminGuard><FeatureGuard feature={['compras_gestao', 'compras_aprovar', 'compras_relatorios']}><FornecedoresCompras /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras-dashboard" element={<AdminGuard><FeatureGuard feature={['compras_gestao', 'compras_aprovar', 'compras_relatorios']}><DashboardCompras /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras-relatorios" element={<AdminGuard><FeatureGuard feature={['compras_gestao', 'compras_aprovar', 'compras_relatorios']}><RelatoriosCompras /></FeatureGuard></AdminGuard>} />
          <Route path="admin/compras/:id" element={<AdminGuard><FeatureGuard feature={['compras_solicitar', 'compras_gestao', 'compras_aprovar', 'compras_relatorios']}><CompraDetalhe /></FeatureGuard></AdminGuard>} />
          <Route path="admin/backup" element={<AdminGuard><FeatureGuard feature="backup"><AdminBackup /></FeatureGuard></AdminGuard>} />
          <Route path="admin/metas" element={<AdminGuard><FeatureGuard feature="metas"><AdminMetas /></FeatureGuard></AdminGuard>} />
          <Route path="admin/pos-venda" element={<AdminGuard><FeatureGuard feature="pos_venda"><FilaPosVenda /></FeatureGuard></AdminGuard>} />
          <Route path="admin/chat" element={<AdminGuard><FeatureGuard feature="chat"><Chat /></FeatureGuard></AdminGuard>} />
          <Route path="admin/beemotik" element={<AdminGuard><SuperAdminGuard><Beemotik /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/marcos" element={<AdminGuard><SuperAdminGuard><MarcosConversas /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/acessos" element={<AdminGuard><SuperAdminGuard><AdminAcessos /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/piloto-financeiro" element={<AdminGuard><SuperAdminGuard><PilotoFinanceiro /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/permissoes" element={<AdminGuard><SuperAdminGuard><AdminPermissoes /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/funcoes" element={<AdminGuard><SuperAdminGuard><AdminFuncoes /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/vagas" element={<AdminGuard><FeatureGuard feature="vagas"><AdminVagas /></FeatureGuard></AdminGuard>} />
          <Route path="admin/candidatos" element={<AdminGuard><FeatureGuard feature="candidatos"><AdminCandidatos /></FeatureGuard></AdminGuard>} />
          <Route path="admin/mensagens-rh" element={<AdminGuard><FeatureGuard feature="mensagens_rh"><AdminMensagensRh /></FeatureGuard></AdminGuard>} />
          <Route path="admin/analytics" element={<AdminGuard><FeatureGuard feature="marketing_analytics"><AdminAnalytics /></FeatureGuard></AdminGuard>} />
          <Route path="admin/datas-do-ano" element={<AdminGuard><FeatureGuard feature={['datas_do_ano', 'marketing']}><DatasDoAno /></FeatureGuard></AdminGuard>} />
          <Route path="admin/marketing-modulo" element={<AdminGuard><FeatureGuard feature="marketing"><MarketingModulo /></FeatureGuard></AdminGuard>} />
          <Route path="admin/marketing-geral" element={<AdminGuard><SuperAdminGuard><MarketingRelatorioGeral /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/leads" element={<AdminGuard><FeatureGuard feature="leads"><Leads /></FeatureGuard></AdminGuard>} />
          <Route path="admin/leads/kanban" element={<AdminGuard><FeatureGuard feature="leads"><LeadsKanban /></FeatureGuard></AdminGuard>} />
          <Route path="admin/leads/:id" element={<AdminGuard><FeatureGuard feature="leads"><LeadDetail /></FeatureGuard></AdminGuard>} />
          <Route path="admin/leads-desqualificados" element={<AdminGuard><FeatureGuard feature="leads"><LeadsDesqualificados /></FeatureGuard></AdminGuard>} />
          <Route path="admin/leads-relatorios" element={<AdminGuard><FeatureGuard feature="leads"><LeadsRelatorios /></FeatureGuard></AdminGuard>} />
          <Route path="admin/campanhas" element={<AdminGuard><FeatureGuard feature="leads"><Campanhas /></FeatureGuard></AdminGuard>} />
          <Route path="admin/integracao-brevo" element={<AdminGuard><FeatureGuard feature="leads"><IntegracaoBrevo /></FeatureGuard></AdminGuard>} />
          <Route path="admin/integracao-instagram" element={<AdminGuard><FeatureGuard feature="leads"><IntegracaoInstagram /></FeatureGuard></AdminGuard>} />
          <Route path="admin/arquivos" element={<AdminGuard><FeatureGuard feature="arquivos"><MarketingArquivos /></FeatureGuard></AdminGuard>} />
          <Route path="admin/pedir-marketing" element={<AdminGuard><PedirMarketing /></AdminGuard>} />
          <Route path="admin/solicitar-design" element={<AdminGuard><FeatureGuard feature="solicitar_design"><SolicitarDesign /></FeatureGuard></AdminGuard>} />
          <Route path="admin/requisicao-posto" element={<AdminGuard><FeatureGuard feature="requisicao_posto"><RequisicaoPosto /></FeatureGuard></AdminGuard>} />
          <Route path="admin/controle-suframa" element={<AdminGuard><FeatureGuard feature="controle_suframa"><ControleSuframa /></FeatureGuard></AdminGuard>} />
          <Route path="admin/creditos-odin" element={<AdminGuard><FeatureGuard feature="creditos_odin"><RevendasFinanceiroOdin key="creditos" abaInicial="creditos" /></FeatureGuard></AdminGuard>} />
          <Route path="admin/pagamentos-odin" element={<AdminGuard><FeatureGuard feature="pagamentos_odin"><RevendasFinanceiroOdin key="pagamentos" abaInicial="pagamentos" /></FeatureGuard></AdminGuard>} />
          <Route path="admin/expedicao" element={<AdminGuard><FeatureGuard feature="controle_estoque"><Expedicao /></FeatureGuard></AdminGuard>} />
          <Route path="admin/painel-ecommerce" element={<AdminGuard><FeatureGuard feature="painel_ecommerce_config"><PainelEcommerceConfig /></FeatureGuard></AdminGuard>} />
          <Route path="admin/expedicao-desempenho" element={<AdminGuard><FeatureGuard feature="controle_estoque"><ExpedicaoDesempenho /></FeatureGuard></AdminGuard>} />
          <Route path="admin/expedicao-equipe" element={<AdminGuard><FeatureGuard feature="controle_estoque"><ExpedicaoEquipe /></FeatureGuard></AdminGuard>} />
          <Route path="admin/loja-rastreamento" element={<AdminGuard><FeatureGuard feature="loja_rastreamento"><LojaRastreamento /></FeatureGuard></AdminGuard>} />
          <Route path="admin/servicos" element={<AdminGuard><FeatureGuard feature="servicos"><Servicos /></FeatureGuard></AdminGuard>} />
          <Route path="admin/ligacoes" element={<AdminGuard><FeatureGuard feature="relatorio_ligacoes"><LigacoesPabx /></FeatureGuard></AdminGuard>} />
          <Route path="admin/grupo-odin" element={<AdminGuard><FeatureGuard feature="grupo_odin"><GrupoOdin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/liberacao-credito" element={<AdminGuard><FeatureGuard feature="liberacao_credito"><LiberacaoCredito /></FeatureGuard></AdminGuard>} />
          <Route path="admin/adiantamento-pix" element={<AdminGuard><FeatureGuard feature="adiantamento_pix"><AdiantamentoPix /></FeatureGuard></AdminGuard>} />
          <Route path="admin/links-pagamento" element={<AdminGuard><FeatureGuard feature="link_pagamento"><LinksPagamento /></FeatureGuard></AdminGuard>} />
          <Route path="admin/pedir-link-pagamento" element={<AdminGuard><LinkPagamentoVendor /></AdminGuard>} />
          <Route path="admin/faturamento-isentos" element={<AdminGuard><FeatureGuard feature="faturamento_isentos"><FaturamentoIsentos /></FeatureGuard></AdminGuard>} />
          <Route path="admin/arquivos-contabilidade" element={<AdminGuard><FeatureGuard feature="arquivos_contabilidade"><ArquivosContabilidade /></FeatureGuard></AdminGuard>} />
          <Route path="admin/cobranca" element={<AdminGuard><FeatureGuard feature="cobranca_sap"><CobrancaSap /></FeatureGuard></AdminGuard>} />
          <Route path="admin/solicitacao-credito" element={<AdminGuard><FeatureGuard feature="solicitacao_credito"><SolicitacaoCreditoAdmin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/credito-tempo-resposta" element={<AdminGuard><FeatureGuard feature="credito_tempo_resposta"><CreditoTempoResposta /></FeatureGuard></AdminGuard>} />
          <Route path="admin/cadastro-tempo-aprovacao" element={<AdminGuard><FeatureGuard feature="credito_tempo_resposta"><CadastroTempoAprovacao /></FeatureGuard></AdminGuard>} />
          <Route path="admin/cartao-relatorio" element={<AdminGuard><FeatureGuard feature="cartao_credito_relatorio"><CartaoCreditoRelatorio /></FeatureGuard></AdminGuard>} />
          <Route path="admin/motivos-perda" element={<AdminGuard><MotivosPerda /></AdminGuard>} />
          <Route path="admin/painel-perdas" element={<AdminGuard><PainelPerdas /></AdminGuard>} />
          <Route path="admin/clientes-duplicados" element={<AdminGuard><ClientesDuplicados /></AdminGuard>} />
          <Route path="admin/guia-financeiro" element={<AdminGuard><FeatureGuard feature={FEATURES_GUIA_FINANCEIRO}><GuiaFinanceiro /></FeatureGuard></AdminGuard>} />
          <Route path="admin/leads-regioes" element={<AdminGuard><SuperAdminGuard><LeadsRegioes /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/automacoes" element={<AdminGuard><SuperAdminGuard><AutomacaoLeads /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/whatsapp-captura" element={<AdminGuard><SuperAdminGuard><WhatsappCaptura /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/sidebar-grupos" element={<AdminGuard><SuperAdminGuard><SidebarGrupos /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/historico-sap" element={<AdminGuard><SuperAdminGuard><HistoricoSap /></SuperAdminGuard></AdminGuard>} />
          <Route path="admin/devolucoes" element={<AdminGuard><FeatureGuard feature="devolucoes"><Devolucoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/devolucoes-mecanica" element={<AdminGuard><FeatureGuard feature="devolucoes_mecanica"><DevolucaoMecanica /></FeatureGuard></AdminGuard>} />
          <Route path="admin/devolucoes-demonstracao" element={<AdminGuard><FeatureGuard feature="devolucoes_demonstracao"><DevolucaoDemonstracao /></FeatureGuard></AdminGuard>} />
          <Route path="admin/devolucoes-relatorios" element={<AdminGuard><FeatureGuard feature="devolucoes"><DevolucaoRelatorios /></FeatureGuard></AdminGuard>} />
          <Route path="admin/devolucoes-ecommerce" element={<AdminGuard><FeatureGuard feature="devolucoes_ecommerce"><DevolucaoEcommerce /></FeatureGuard></AdminGuard>} />
          <Route path="admin/dashboard-odin" element={<AdminGuard><FeatureGuard feature="dashboard_odin"><DashboardOdin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/resultados-odin" element={<AdminGuard><FeatureGuard feature="dashboard_odin"><ResultadosOdin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/calendario-odin" element={<AdminGuard><FeatureGuard feature="dashboard_odin"><CalendarioOdin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/ordens/:id?" element={<AdminGuard><FeatureGuard feature="pedidos_odin"><OrdensKanban /></FeatureGuard></AdminGuard>} />
          <Route path="admin/garantias/:id?" element={<AdminGuard><FeatureGuard feature="garantias_odin"><GarantiasKanban /></FeatureGuard></AdminGuard>} />
          <Route path="admin/propostas/:id?" element={<AdminGuard><FeatureGuard feature="propostas_odin"><PropostasKanban /></FeatureGuard></AdminGuard>} />
          <Route path="admin/revendas" element={<AdminGuard><FeatureGuard feature="revendas_odin"><Revendas /></FeatureGuard></AdminGuard>} />
          <Route path="admin/estoque" element={<AdminGuard><FeatureGuard feature="estoque_odin"><Estoque /></FeatureGuard></AdminGuard>} />
          <Route path="admin/visitas" element={<AdminGuard><FeatureGuard feature="visitas_odin"><Visitas /></FeatureGuard></AdminGuard>} />
          <Route path="admin/prospeccao-odin" element={<AdminGuard><FeatureGuard feature="prospeccao_odin"><ProspeccaoOdin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/demonstracoes" element={<AdminGuard><FeatureGuard feature="demonstracoes_odin"><Demonstracoes /></FeatureGuard></AdminGuard>} />
          <Route path="admin/qualidade" element={<AdminGuard><FeatureGuard feature="qualidade_odin"><ControleQualidade /></FeatureGuard></AdminGuard>} />
          <Route path="admin/configuracoes-odin" element={<AdminGuard><FeatureGuard feature="configuracoes_odin"><ConfiguracoesOdin /></FeatureGuard></AdminGuard>} />
          <Route path="admin/relatorios-odin" element={<AdminGuard><FeatureGuard feature="relatorios_odin"><RelatoriosOdin /></FeatureGuard></AdminGuard>} />

          {/* Vendor routes */}
          <Route path="vendedor" element={<InicioVendedor />} />
          <Route path="vendedor/fila-hoje" element={<FilaHoje />} />
          <Route path="vendedor/pos-venda" element={<FilaPosVenda />} />
          <Route path="vendedor/kanban" element={<VendorKanban />} />
          <Route path="vendedor/ligacoes" element={<LigacoesPabx />} />
          <Route path="vendedor/servicos" element={<Servicos />} />
          <Route path="vendedor/demandas" element={<Demandas />} />
          <Route path="vendedor/recados" element={<Recados />} />
          <Route path="meu-whatsapp" element={<MeuWhatsapp />} />
          <Route path="resumo-whatsapp" element={<ResumoWhatsapp />} />
          <Route path="agenda-contatos" element={<AgendaContatos />} />
          <Route path="observacoes-do-mes" element={<ObservacoesDoMes />} />
          <Route path="vendedor/clientes" element={<Clientes />} />
          <Route path="vendedor/boletos-carteira" element={<BoletosCarteira />} />
          <Route path="vendedor/conferencia-sap" element={<ConferenciaSap />} />
          <Route path="vendedor/cotacoes" element={<FeatureGuard feature="cotacoes"><Cotacoes /></FeatureGuard>} />
          <Route path="vendedor/cadastro-clientes" element={<FeatureGuard feature="cadastro_cliente_sap"><CadastroClientesSap /></FeatureGuard>} />
          <Route path="vendedor/prospeccao" element={<Prospeccao />} />
          <Route path="vendedor/prospeccao-odin" element={<ProspeccaoOdin />} />
          <Route path="vendedor/demonstracoes" element={<Demonstracoes />} />
          <Route path="vendedor/clientes/novo" element={<ClienteNovo />} />
          <Route path="vendedor/clientes/:id" element={<ClienteDetail />} />
          <Route path="vendedor/relatorios" element={<ResumoRelatorios />} />
          <Route path="vendedor/relatorios/exportar" element={<ExportarRelatorios />} />
          <Route path="vendedor/relatorios/:slug" element={<DetalheRelatorio />} />
          <Route path="vendedor/banco-clientes" element={<AdminBancoClientes />} />
          <Route path="vendedor/faturamento-geral" element={<FaturamentoGeral />} />
          <Route path="vendedor/calendario" element={<MinhaAgenda />} />
          <Route path="vendedor/salas-reuniao" element={<SalasReuniao />} />
          <Route path="vendedor/solicitar-design" element={<SolicitarDesign />} />
          <Route path="vendedor/pedir-marketing" element={<PedirMarketing />} />
          <Route path="vendedor/cartao-credito" element={<CartaoCredito />} />
          <Route path="vendedor/solicitacao-credito" element={<SolicitacaoCreditoVendor />} />
          <Route path="vendedor/link-pagamento" element={<LinkPagamentoVendor />} />
          <Route path="vendedor/compras-solicitar" element={<SolicitarCompra />} />
          <Route path="vendedor/compras-quadro" element={<ComprasQuadro />} />
          <Route path="vendedor/compras-aprovar" element={<AprovarCompras />} />
          <Route path="vendedor/compras-fornecedores" element={<FornecedoresCompras />} />
          <Route path="vendedor/compras-dashboard" element={<DashboardCompras />} />
          <Route path="vendedor/compras-relatorios" element={<RelatoriosCompras />} />
          <Route path="vendedor/compras/:id" element={<CompraDetalhe />} />
          <Route path="vendedor/chat" element={<Chat />} />
          <Route path="vendedor/devolucoes" element={<Devolucoes />} />
          <Route path="vendedor/devolucoes-mecanica" element={<DevolucaoMecanica />} />
          <Route path="vendedor/devolucoes-demonstracao" element={<DevolucaoDemonstracao />} />
          <Route path="vendedor/devolucoes-relatorios" element={<DevolucaoRelatorios />} />
          <Route path="vendedor/devolucoes-ecommerce" element={<DevolucaoEcommerce />} />
          <Route path="vendedor/dashboard-odin" element={<DashboardOdin />} />
          <Route path="vendedor/resultados-odin" element={<ResultadosOdin />} />
          <Route path="vendedor/calendario-odin" element={<CalendarioOdin />} />
          <Route path="vendedor/ordens/:id?" element={<OrdensKanban />} />
          <Route path="vendedor/garantias/:id?" element={<GarantiasKanban />} />
          <Route path="vendedor/propostas/:id?" element={<PropostasKanban />} />
          <Route path="vendedor/revendas" element={<Revendas />} />
          <Route path="vendedor/visitas" element={<Visitas />} />
          <Route path="vendedor/leads" element={<Leads />} />
          <Route path="vendedor/leads/kanban" element={<LeadsKanban />} />
          <Route path="vendedor/leads/:id" element={<LeadDetail />} />
          <Route path="vendedor/arquivos" element={<MarketingArquivos />} />

          <Route
            index
            element={
              <Navigate
                to={user?.role === 'admin' ? '/admin' : user?.role === 'gestor' ? '/vendedor/leads' : '/vendedor'}
                replace
              />
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
