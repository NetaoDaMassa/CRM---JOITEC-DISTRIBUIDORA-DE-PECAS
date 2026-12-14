import { z } from 'zod'
import { eq, inArray } from 'drizzle-orm'
import { router, protectedProcedure, superAdminProcedure } from './_base.js'
import { db } from '../db/client.js'
import { permissoesAdmin, users } from '../db/schema.js'
import { registrarAuditoria } from '../lib/auditoria.js'
import { gravarChavesComoExcecoes } from '../lib/acessos.js'
import { FEATURE_CREDITO, creditoLiberadoPelaEmpresa } from '../lib/creditoVendedores.js'

// Chaves fixas — 1:1 com ADMIN_LINKS em client/src/components/Sidebar.tsx.
// superAdmin nunca depende dessa lista: sempre vê tudo (ver Sidebar/rotas).
export const FEATURES_ADMIN = [
  // Cotações no CRM (troca do Portal One, 2026-11-10) — mesma chave em FEATURES_VENDEDOR.
  'cotacoes',
  // Cadastro de cliente no CRM → SAP (2026-11-12) — mesma chave em FEATURES_VENDEDOR.
  'cadastro_cliente_sap',
  'dashboard',
  'kanban',
  // Board de Demandas (estilo Trello) — mesma chave em FEATURES_VENDEDOR,
  // é tela de uso diário de todo mundo, não só admin.
  'demandas',
  'pos_venda',
  'agenda',
  'clientes',
  'prospeccao',
  'aprovacoes',
  // 'importar' virou uma seção dentro da própria tela de Carteira em
  // 2026-09-24 (pedido do João) — não é mais item de menu separado, então
  // saiu daqui. Quem gerencia carteira (feature 'carteira') já gerencia
  // importação também.
  'carteira',
  // Excluir card do Kanban direto (descarte de cliente/limpeza da carteira,
  // não é a Lixeira — o cliente continua existindo, só o card do mês some).
  // Era poder só do superAdmin; virou delegável em 2026-09-29 pra outros
  // admins não precisarem chamar o João toda vez. Não liga com 'carteira'
  // (dá pra ter uma sem a outra).
  'funil_excluir_card',
  // Garantias — ETAPA 2 (oficina/avaliação técnica), liberada à parte de
  // 'garantias_odin' — não tem item de menu próprio (fica numa aba dentro
  // do detalhe do processo), entra na mão igual 'funil_excluir_card'.
  // Pedido do João, 2026-10-02.
  'garantias_oficina',
  'banco_clientes',
  'relatorios',
  'usuarios',
  'metas',
  'mensagens',
  'caixa',
  'compras',
  // Setor de Compras — processo completo (solicitação → cotação →
  // negociação → aprovação → pedido → recebimento). Ver comprasProcesso.ts.
  // Pedido do João, 2026-11-04.
  'compras_solicitar',
  'compras_gestao',
  'compras_aprovar',
  'compras_relatorios',
  // Importações 2.0 (João, 2026-12-07): opera / aprova (dono).
  'importacoes',
  'importacoes_aprovar',
  'lixeira',
  'configuracoes',
  'backup',
  'painel_financeiro',
  'painel_tv',
  // Painel de TV específico da Odin Compressores (funil visitas/leads →
  // propostas → vendas) — mesmo padrão de painel_tv/painel_financeiro,
  // rota própria fora da sidebar normal.
  'painel_tv_odin',
  // Painel de TV só de Marketing/Leads (telão de 75") — mesmo padrão dos
  // outros painéis de TV, rota própria fora da sidebar normal.
  'painel_tv_marketing',
  // Painel de TV do E-commerce (metas das vendedoras, dados da Aton) + a
  // tela onde a gestora configura metas/contas. João, 2026-11-18.
  'painel_ecommerce',
  'painel_ecommerce_config',
  // Financeiro/Cobrança (planilhas), pedido do João — admin-only de
  // propósito, não existe em FEATURES_VENDEDOR. Concedido manualmente em
  // Permissões pra quem cuida disso (não libera pra todo mundo por padrão,
  // diferente de 'demandas').
  'boletos',
  'negociacoes',
  // Relatório geral de gastos do cartão corporativo (todos os lançamentos da
  // empresa, não só os do próprio admin) — era superAdmin-only (pedido do
  // João, 2026-09-15), virou delegável em 2026-09-22. Admin comum concedido
  // só vê a própria empresa; superAdmin continua vendo o grupo inteiro (ver
  // cartao.ts, relatorio).
  'cartao_credito_relatorio',
  // Board "Faturamento Geral" da Compretec Loja Física — mesma chave/tela de
  // FEATURES_VENDEDOR. Nasceu como tela só de vendedor (Daniela), mas quando
  // essa pessoa vira admin (função Financeiro) o link some do menu, que é
  // filtrado por ADMIN_LINKS. Ter a chave aqui deixa conceder em Permissões
  // pro admin também (o link em ADMIN_LINKS + rota /admin/faturamento-geral).
  'faturamento_geral',
  'marketing_analytics',
  'marketing',
  // "Solicitar Arte" — mesma chave/tela de FEATURES_VENDEDOR. Por padrão só
  // vendedor via essa tela (pedido pra marketing), mas admin sem carteira
  // própria (ex: função Financeiro/Compras) às vezes também precisa pedir
  // arte — concedido manualmente aqui, igual 'boletos'/'negociacoes'.
  'solicitar_design',
  // Devolução (Grupo Odin) — 'devolucoes' já libera o Kanban de chamados
  // pra admin (que sempre passa por ser admin); as demais são poderes extra
  // que um admin normal não tem por padrão, precisam ser concedidos:
  // 'devolucoes_mecanica' (módulo Mecânica, equivalente ao antigo "gestor de
  // estoque"), 'devolucoes_demonstracao', 'devolucoes_ver_comissao' (campos
  // "quem errou"/impacto na comissão — sigiloso, nunca on por padrão),
  // 'devolucoes_excluir_chamado' e 'devolucoes_finalizar_fora_ordem' (os 2
  // poderes que no sistema original eram fixos por e-mail — Paola/Andreia —
  // agora concedidos por aqui, a quem for). 'devolucoes_visao_global' é pra
  // quem trata devolução das 4 empresas do grupo (hoje só a Amanda) — em vez
  // de logar em cada empresa separada, essa feature junta as 4 numa tela só.
  'devolucoes',
  'devolucoes_mecanica',
  'devolucoes_demonstracao',
  // Devolução E-commerce (Compretec E-commerce) — log de devoluções de
  // marketplace (ML/Shopee/TikTok), mundo separado do resto de Devolução
  // acima (sem chamado/workflow). Pedido do João, 2026-10-06. Também existe
  // em FEATURES_VENDEDOR.
  'devolucoes_ecommerce',
  'devolucoes_ver_comissao',
  'devolucoes_excluir_chamado',
  'devolucoes_finalizar_fora_ordem',
  'devolucoes_visao_global',
  // Módulo de RH (vagas/candidatos), portado do CRM-GRUPO-ODIN — nome
  // 'mensagens_rh' de propósito diferente de 'mensagens' (templates de
  // venda), pra não colidir.
  'vagas',
  'candidatos',
  'mensagens_rh',
  // Datas do ano (calendário do marketing) sem o resto do módulo — pro RH.
  'datas_do_ano',
  // Leads de venda (site) — módulo novo, portado do sistema CRM-GRUPO-ODIN.
  // Diferente do RH, também existe em FEATURES_VENDEDOR (é tela de uso
  // diário do vendedor, não só do admin).
  'leads',
  // Dashboard consolidado (pedidos+propostas+visitas+alertas+performance) —
  // só Odin Compressores, portado do odincrm.duckdns.org. Também existe em
  // FEATURES_VENDEDOR (vendedor vê a mesma tela, só com os próprios números).
  'dashboard_odin',
  // Kanban de Pedidos (pós-venda) — só Odin Compressores, portado do
  // odincrm.duckdns.org. Também existe em FEATURES_VENDEDOR (é tela de uso
  // diário do vendedor, que cria pedido e preenche dados de várias etapas).
  'pedidos_odin',
  // Garantias — só Odin Compressores. Processo de atendimento (ETAPA 1) +
  // 'garantias_oficina' abaixo é a ETAPA 2 (avaliação técnica), liberada à
  // parte pro time de Manutenção. Também existe em FEATURES_VENDEDOR.
  // Pedido do João, 2026-10-02.
  'garantias_odin',
  // Funil de Propostas — só Odin Compressores, portado do odincrm.duckdns.org.
  // Também existe em FEATURES_VENDEDOR (vendedor cria e acompanha as próprias).
  'propostas_odin',
  // Lista de Revendas — só Odin Compressores, portado do odincrm.duckdns.org.
  'revendas_odin',
  // Almoxarifado (porta-pallets, vagas, máquinas em estoque, catálogo de
  // modelos) — só Odin Compressores, portado do odincrm.duckdns.org. Só
  // existe em FEATURES_ADMIN — no sistema original é gestor-only, vendedor
  // nunca tem acesso a essa tela.
  'estoque_odin',
  // Visitas de campo — só Odin Compressores, portado do odincrm.duckdns.org.
  // Também existe em FEATURES_VENDEDOR (é a tela de uso diário do vendedor em campo).
  'visitas_odin',
  // Prospecção Odin — esteira da Bruna (cadastra clientes que já compraram
  // máquina, registra tentativas de contato, classifica Revenda/Consumidor
  // Final e envia pra carteira). Só Odin Compressores; também em
  // FEATURES_VENDEDOR (é tela de uso diário dela).
  'prospeccao_odin',
  // Controle de Demonstrações (máquinas enviadas pro cliente testar) — só
  // Odin Compressores. Também em FEATURES_VENDEDOR: o vendedor acompanha as
  // próprias demonstrações, o admin vê as da empresa toda. 2026-09-28.
  'demonstracoes_odin',
  // Controle de Qualidade (resumo de anexos+histórico de Pedidos) — só Odin
  // Compressores, gestor-only, não existe em FEATURES_VENDEDOR.
  'qualidade_odin',
  // Configurações auxiliares (condições de pagamento, transportadoras,
  // modelos de e-mail) — só Odin Compressores, gestor-only.
  'configuracoes_odin',
  // Relatórios (propostas/pipeline/pós-venda/faturamento/máquinas/visitas)
  // — só Odin Compressores, gestor-only.
  'relatorios_odin',
  // Requisição Posto (abastecimento) — cross-empresa por design, mesmo
  // padrão de 'painel_financeiro'. Grupo Odin — hub de atalhos gerais.
  // Ambos 2026-09-15.
  'requisicao_posto',
  // Controle SUFRAMA (Financeiro) — sem isso o save de Permissões descartava
  // a caixinha em silêncio (só entra o que está nesta lista). 2026-10-29.
  'controle_suframa',
  // Créditos Odin / Pagamentos Odin (Financeiro, revendas da Odin
  // Compressores) — João 2026-11-26. _aprovar = aprova/recusa crédito.
  'creditos_odin',
  'creditos_odin_aprovar',
  'pagamentos_odin',
  // Controle do Estoque / Expedição (fila do SAP, separação → conferência →
  // embalagem → coleta, desempenho da equipe). Pedido do João, 2026-10-29.
  'controle_estoque',
  // Pedidos × clientes trocados (SAP × CRM) — revisão, João 2026-11-19.
  'pedidos_trocados',
  // Descartar pedido da Expedição (o pedido voltou / o SAP mudou o picking)
  // — só admin, pedido do João, 2026-10-29.
  'expedicao_descartar',
  // Painel de TV "Controle Logístico" (Financeiro), 2026-10-29.
  'painel_logistica',
  // Loja virtual nova (Compretec): comportamento dos visitantes, 2026-11-03.
  'loja_rastreamento',
  // Relatório de ligações da PABXONE360 (3 empresas Odin) — tentativas x
  // efetivas por vendedor. 2026-10-30.
  'relatorio_ligacoes',
  'grupo_odin',
  // Liberação de Crédito — cross-empresa igual as duas acima. Pedido do
  // João, 2026-09-24: registro de liberações feitas pelo Financeiro (hoje a
  // Rubia), vale pras 4 empresas numa tela só.
  'liberacao_credito',
  // Adiantamento PIX (financeiro, 2026-11-13) — cross-empresa (Joitec, Odin
  // Tubos, Odin Automação): confere o comprovante do PIX das vendas à vista.
  'adiantamento_pix',
  // Financeiro 2026-11-13: link de pagamento (quem CRIA o link — o vendedor
  // pede sem permissão), faturista dos isentos (Dani) e arquivos para
  // contabilidade (Suy; _gerenciar = renomear/apagar pasta, lixeira).
  'link_pagamento',
  'faturamento_isentos',
  'arquivos_contabilidade',
  'arquivos_contabilidade_gerenciar',
  // Cobrança automática (contas a receber SAP → régua → cartório → RC).
  'cobranca_sap',
  // Consulta/Solicitação de Crédito — fluxo pedido (vendedor) → resposta
  // (financeiro), cross-empresa igual liberacao_credito. Mesma chave existe
  // em FEATURES_VENDEDOR abaixo: aqui controla quem RESPONDE (financeiro),
  // lá controla quem PODE PEDIR (vendedor) — nunca colide, Sidebar já separa
  // por role antes de checar a feature. Pedido do João, 2026-10-01.
  'solicitacao_credito',
  // Admin que vende (Odin Compressores, 2026-11-27) pede crédito pela tela
  // do vendedor sem ganhar a tela do Financeiro.
  'pedir_credito',
  // Gestor vê (só leitura) as consultas de crédito de todos os vendedores da
  // própria empresa — Flavio, Loja Física (2026-12-10). Fora do catálogo.
  'ver_credito_empresa',
  // Odin Compressores (2026-12-04): quem faz as consultas/limites pedidos
  // pelas propostas (Agatha). Fora do catálogo de funções.
  'credito_propostas_odin',
  // Relatório Tempo de resposta do crédito — só João (superAdmin) e Jessica (2026-11-27).
  'credito_tempo_resposta',
  // Aprovação de cadastros de cliente feitos no CRM → SAP (Izabelly do
  // financeiro, 2026-11-12). Cross-empresa.
  'aprovacao_cadastro_cliente',
  // Chat Grupo Odin — não é item de ADMIN_LINKS (saiu do menu, virou popup
  // + botão flutuante), então não existe row correspondente no Sidebar;
  // entra aqui na mão, igual 'painel_financeiro'. Controlado via
  // chatProcedure (ver _base.ts). Mesma chave em FEATURES_VENDEDOR abaixo.
  // Pedido do João, 2026-10-02: quer escolher pessoa por pessoa antes de
  // mandar pra produção.
  'chat',
  // Dar recados (João, 2026-12-10) — receber/ver recado é de todo mundo.
  'dar_recados',
] as const

// "Arquivos/Mídia" (Marketing) NÃO tem chave aqui de propósito — é liberado
// pra todo mundo direto (ver FEATURES_SEMPRE_LIBERADAS em
// client/src/components/Sidebar.tsx e marketing.ts no router), não passa
// por Permissões. Só admin cria pasta/sobe arquivo, mas isso é checado por
// role no próprio router, não por essa tabela.

// Chaves fixas — 1:1 com VENDOR_LINKS em Sidebar.tsx. Repete de propósito
// algumas chaves que também existem em FEATURES_ADMIN (kanban, agenda,
// clientes, prospeccao, pos_venda, banco_clientes, relatorios) — é a mesma
// string, mas nunca colide: o Sidebar já filtra ADMIN_LINKS ou VENDOR_LINKS
// pelo role antes de checar a feature, então cada papel só enxerga os itens
// da própria lista.
export const FEATURES_VENDEDOR = [
  'cotacoes',
  'cadastro_cliente_sap',
  'meu_painel',
  'fila_hoje',
  'pos_venda',
  'kanban',
  // Board de Demandas — mesma chave de FEATURES_ADMIN acima.
  'demandas',
  'agenda',
  'clientes',
  'prospeccao',
  'banco_clientes',
  'relatorios',
  'solicitar_design',
  // Visão "Faturamento Geral" (Compretec Loja Física) — todos os cards
  // Fechado/Faturamento da empresa, de qualquer vendedor, num board só.
  'faturamento_geral',
  // Devolução — mesmas chaves de FEATURES_ADMIN (ver comentário lá). Um
  // vendedor com 'devolucoes' + 'devolucoes_mecanica' concedidos, por
  // exemplo, cobre o antigo papel "gestor padrão" do sistema original, sem
  // precisar virar admin de verdade (que abriria todo o resto do CRM).
  'devolucoes',
  'devolucoes_mecanica',
  'devolucoes_demonstracao',
  // Devolução E-commerce — mesma chave de FEATURES_ADMIN acima.
  'devolucoes_ecommerce',
  'devolucoes_ver_comissao',
  'devolucoes_excluir_chamado',
  'devolucoes_finalizar_fora_ordem',
  // Leads de venda (site) — mesma chave de FEATURES_ADMIN acima.
  'leads',
  // Dashboard consolidado — mesma chave de FEATURES_ADMIN acima.
  'dashboard_odin',
  // Kanban de Pedidos (pós-venda) — mesma chave de FEATURES_ADMIN acima.
  'pedidos_odin',
  // Garantias — mesma chave de FEATURES_ADMIN acima.
  'garantias_odin',
  'garantias_oficina',
  // Funil de Propostas — mesma chave de FEATURES_ADMIN acima.
  'propostas_odin',
  // Quem faz as consultas/limites pedidos pelas propostas — mesma chave de FEATURES_ADMIN.
  'credito_propostas_odin',
  // Lista de Revendas — mesma chave de FEATURES_ADMIN acima.
  'revendas_odin',
  // Visitas de campo — mesma chave de FEATURES_ADMIN acima.
  'visitas_odin',
  // Prospecção Odin (esteira da Bruna) — mesma chave de FEATURES_ADMIN acima.
  'prospeccao_odin',
  // Controle de Demonstrações — mesma chave de FEATURES_ADMIN acima.
  'demonstracoes_odin',
  // Cartão de Crédito (gastos com comprovante) — pensado pro vendedor
  // externo da Odin Compressores. 2026-09-15.
  'cartao_credito',
  // Consulta/Solicitação de Crédito — mesma chave de FEATURES_ADMIN acima
  // (lá controla quem responde, aqui quem pode abrir um pedido).
  'solicitacao_credito',
  // Setor de Compras — mesmas chaves de FEATURES_ADMIN (vendedor também pode
  // pedir compra, ou até ser comprador/aprovador, se liberado).
  'compras_solicitar',
  'compras_gestao',
  'compras_aprovar',
  'compras_relatorios',
  // Importações 2.0 — mesmas chaves de FEATURES_ADMIN.
  'importacoes',
  'importacoes_aprovar',
  // Chat Grupo Odin — mesma chave de FEATURES_ADMIN acima.
  'chat',
  // Dar recados (João, 2026-12-10) — receber/ver recado é de todo mundo.
  'dar_recados',
] as const

// Abas de dentro de Relatórios — controle mais fino que o 'relatorios' acima
// (esse continua controlando a página inteira pro admin; estas controlam
// aba por aba, tanto pra admin quanto pra vendedor). "Todas as Empresas" não
// entra aqui: é superAdminOnly sempre, direto no componente, sem depender
// dessa tabela. Reaproveita a mesma tabela `permissoes_admin` (o nome ficou
// datado, mas a coluna `feature` é só uma string livre, serve pra qualquer
// papel de usuário).
export const FEATURES_RELATORIOS = [
  'relatorio_visao_geral',
  'relatorio_contatos',
  'relatorio_orcamentos',
  // Itens do SAP mês a mês — antes vinha junto com relatorio_orcamentos
  // (João, 2026-11-24, migração 0181 copiou pra quem já tinha).
  'relatorio_itens_sap',
  'relatorio_alertas',
] as const

// "Poderes de gestor" em Leads (pedido do João, 2026-09-30) — nascem sem
// efeito nenhum, liberados 1 a 1 pelo superAdmin na tela de Permissões.
// Concedíveis tanto pro papel 'gestor' quanto pra um vendedor comum sem
// ele virar gestor de verdade (ex: a Emily, vendedora E com esses
// poderes numa conta só — ver gestorFeatureProcedure em _base.ts).
// 'leads_gerenciar_todos' é o poder mais forte dos três: sem ele, mesmo
// com transferir/excluir liberado, a pessoa só edita/muda etapa/anota nos
// PRÓPRIOS leads — com ele, pode fazer isso em qualquer lead da empresa.
export const FEATURES_GESTOR = [
  'leads_transferir',
  'leads_excluir',
  'leads_gerenciar_todos',
] as const

export const permissoesRouter = router({
  // Lista todos os admins (de qualquer empresa) pra tela de configuração —
  // só o superAdmin monta essa tela.
  listarAdmins: superAdminProcedure.query(async () => {
    const admins = await db.query.users.findMany({
      where: eq(users.role, 'admin'),
      columns: { id: true, name: true, username: true, empresaId: true, superAdmin: true, isActive: true },
      with: { funcaoTemplate: { columns: { nome: true } } },
      orderBy: (u, { asc }) => [asc(u.name)],
    })
    const todasPermissoes = await db.query.permissoesAdmin.findMany()
    const porUsuario = new Map<number, string[]>()
    for (const p of todasPermissoes) {
      const lista = porUsuario.get(p.userId) ?? []
      lista.push(p.feature)
      porUsuario.set(p.userId, lista)
    }
    return admins.map((a) => ({ ...a, funcaoNome: a.funcaoTemplate?.nome ?? null, features: porUsuario.get(a.id) ?? [] }))
  }),

  // Mesma ideia de listarAdmins, mas pra vendedores — itens da Sidebar dele
  // (VENDOR_LINKS) + abas de relatório, tudo junto na mesma tela.
  listarVendedores: superAdminProcedure.query(async () => {
    const vendedores = await db.query.users.findMany({
      where: eq(users.role, 'vendor'),
      columns: { id: true, name: true, username: true, empresaId: true, isActive: true },
      orderBy: (u, { asc }) => [asc(u.name)],
    })
    const todasPermissoes = await db.query.permissoesAdmin.findMany({
      where: inArray(permissoesAdmin.feature, [...FEATURES_VENDEDOR, ...FEATURES_RELATORIOS, ...FEATURES_GESTOR]),
    })
    const porUsuario = new Map<number, string[]>()
    for (const p of todasPermissoes) {
      const lista = porUsuario.get(p.userId) ?? []
      lista.push(p.feature)
      porUsuario.set(p.userId, lista)
    }
    return vendedores.map((v) => ({ ...v, features: porUsuario.get(v.id) ?? [] }))
  }),

  // Mesma ideia, pra gestores (papel novo, 2026-09-30) — features próprias
  // (FEATURES_GESTOR), não as de admin/vendedor.
  listarGestores: superAdminProcedure.query(async () => {
    const gestores = await db.query.users.findMany({
      where: eq(users.role, 'gestor'),
      columns: { id: true, name: true, username: true, empresaId: true, isActive: true },
      orderBy: (u, { asc }) => [asc(u.name)],
    })
    const todasPermissoes = await db.query.permissoesAdmin.findMany({
      where: inArray(permissoesAdmin.feature, [...FEATURES_GESTOR]),
    })
    const porUsuario = new Map<number, string[]>()
    for (const p of todasPermissoes) {
      const lista = porUsuario.get(p.userId) ?? []
      lista.push(p.feature)
      porUsuario.set(p.userId, lista)
    }
    return gestores.map((g) => ({ ...g, features: porUsuario.get(g.id) ?? [] }))
  }),

  // Features liberadas pro usuário logado — usado pelo Sidebar/route guard.
  // superAdmin sempre recebe a lista completa, sem depender de linhas na tabela.
  minhasPermissoes: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.superAdmin) return [...FEATURES_ADMIN]
    const linhas = await db.query.permissoesAdmin.findMany({ where: eq(permissoesAdmin.userId, ctx.user.id) })
    const features = linhas.map((l) => l.feature)
    if (!features.includes(FEATURE_CREDITO) && (await creditoLiberadoPelaEmpresa(ctx.user.id))) features.push(FEATURE_CREDITO)
    return features
  }),

  // Substitui o conjunto inteiro de features liberadas pra pessoa alvo
  // (itens de menu + abas de relatórios juntos) — funciona pra admin OU
  // vendedor, a mesma tabela/mecanismo pros dois papéis agora.
  atualizar: superAdminProcedure
    .input(
      z.object({
        userId: z.number(),
        // string solto (não z.enum) de propósito: quando uma feature é
        // aposentada (ex: 'importar' virou parte de Carteira, 2026-09-24),
        // quem já tinha ela concedida carregava o valor antigo pro
        // formulário sem checkbox pra desmarcar — com z.enum, QUALQUER save
        // dessa pessoa quebrava com "invalid_enum_value" (achado do João,
        // 2026-09-25). Agora só ignora silenciosamente o que não é mais
        // válido, em vez de travar a tela inteira.
        features: z.array(z.string()),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const alvo = await db.query.users.findFirst({ where: eq(users.id, input.userId) })
      if (!alvo || (alvo.role !== 'admin' && alvo.role !== 'vendor' && alvo.role !== 'gestor')) throw new Error('Usuário não encontrado')

      const featuresValidas = new Set<string>([...FEATURES_ADMIN, ...FEATURES_VENDEDOR, ...FEATURES_RELATORIOS, ...FEATURES_GESTOR])
      const features = input.features.filter((f) => featuresValidas.has(f))

      // Quem já está numa função viva: o ajuste vira exceção (senão a próxima
      // mudança na função apagaria). Quem não está: grava direto, como antes.
      const virouExcecao = await gravarChavesComoExcecoes(input.userId, features, ctx.user.id)
      if (!virouExcecao) {
        await db.delete(permissoesAdmin).where(eq(permissoesAdmin.userId, input.userId))
        if (features.length > 0) {
          await db.insert(permissoesAdmin).values(features.map((feature) => ({ userId: input.userId, feature })))
        }
      }

      await registrarAuditoria({
        tabela: 'permissoes_admin',
        registroId: input.userId,
        acao: 'editar',
        valorNovo: features.join(','),
        alteradoPor: ctx.user.id,
      })
      return { success: true }
    }),
})
