import { sqliteTable, text, integer, real, unique, uniqueIndex, index, primaryKey, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import { relations, sql } from 'drizzle-orm'

// Multi-empresa (adicionado quando a Odin Tubos e Conexões entrou no mesmo
// CRM) — cada empresa é isolada (clientes/vendedores próprios); só o
// `superAdmin` (users.superAdmin) consegue trocar de empresa sem logar de
// novo, via header `x-empresa-id` resolvido em `createContext`. Tabelas que
// penduram em `clientes`/`users` (funil, vendas, contatos, metas...) não
// ganharam `empresaId` próprio — o isolamento delas vem do join em
// `clientes.empresaId`/`users.empresaId` em cada query de listagem.
export const empresas = sqliteTable('empresas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  slug: text('slug').notNull().unique(),
  // Token secreto da URL do webhook de e-mail marketing (Brevo) dessa
  // empresa — /api/brevo/webhook/:slug/:token, ver server/src/routes/
  // brevo.ts. Nulo até alguém gerar em Configurações/Integrações. Cada
  // empresa tem o seu (contas Brevo são separadas por empresa).
  brevoWebhookToken: text('brevo_webhook_token'),
  // Chave de API do Brevo (Configurações > SMTP e API > Chaves de API, lá no
  // Brevo) — opcional, só usada pra enriquecer lead criado a partir de
  // clique/resposta (buscar nome/telefone/empresa/cidade do cadastro do
  // contato no Brevo, ver server/src/lib/brevoApi.ts). Sem ela, o lead
  // continua nascendo só com nome chutado a partir do e-mail.
  brevoApiKey: text('brevo_api_key'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Configurações gerais do sistema, chave-valor (valor sempre armazenado como
// texto — quem lê decide o parse, ex: Number(valor)). Compartilhada entre
// todas as empresas por enquanto (não virou multi-empresa nesta rodada).
export const configuracoes = sqliteTable('configuracoes', {
  chave: text('chave').primaryKey(),
  valor: text('valor').notNull(),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Modelos de função pra criação de usuário (Vendedor/Admin/Compras/RH/
// Financeiro/Marketing e o que mais o superAdmin quiser criar em Funções) —
// cada um decide o `role` (só quem marca 'vendor' vira vendedor de verdade,
// com carteira/Kanban/meta; o resto é admin com acesso restrito) e a lista
// de telas que um usuário criado com ele já nasce enxergando (ver
// funcaoTemplateFeatures). Por empresa — cada empresa do grupo pode ter seu
// próprio conjunto de funções.
// Funções vivas (2026-11-09) — substituem os "modelos" de funcaoTemplates.
// A pessoa fica LIGADA à função (users.funcaoId): mudou a função, muda pra
// todo mundo dela. O que a pessoa tem de diferente fica em
// usuarioExcecoes. Ninguém lê estas tabelas pra decidir acesso: lib/acessos.ts
// recalcula `permissoes_admin` a partir delas, e o resto do CRM continua
// conferindo permissoes_admin como sempre. Catálogo de itens/níveis:
// lib/acessosCatalogo.ts.
export const funcoes = sqliteTable('funcoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull().unique(),
  descricao: text('descricao'),
  // 'grupo' = setor que atende todas as empresas (Financeiro, Compras...);
  // 'empresa' = cargo dentro de uma empresa (Gerente, Vendedor...).
  camada: text('camada', { enum: ['grupo', 'empresa'] }).notNull().default('empresa'),
  // Tipo de conta sugerido pra quem é criado nessa função (vendedor tem
  // carteira/meta). Trocar aqui NÃO muda o tipo de quem já existe.
  tipoConta: text('tipo_conta', { enum: ['admin', 'vendor', 'gestor'] }).notNull().default('admin'),
  ordem: integer('ordem').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Nível de cada item do catálogo na função (sem linha = Não vê).
export const funcaoItens = sqliteTable(
  'funcao_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    funcaoId: integer('funcao_id').notNull().references(() => funcoes.id, { onDelete: 'cascade' }),
    item: text('item').notNull(),
    nivel: integer('nivel').notNull(),
  },
  (t) => ({ funcaoItem: unique().on(t.funcaoId, t.item) })
)

// Exceção de UMA pessoa, por chave de permissoes_admin: 'add' = tem a mais
// que a função, 'remove' = não tem, mesmo a função dando.
export const usuarioExcecoes = sqliteTable(
  'usuario_excecoes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(),
    modo: text('modo', { enum: ['add', 'remove'] }).notNull(),
    criadoPor: integer('criado_por'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ usuarioFeature: unique().on(t.userId, t.feature) })
)

export const funcaoTemplates = sqliteTable('funcao_templates', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  nome: text('nome').notNull(),
  role: text('role', { enum: ['admin', 'vendor', 'gestor'] }).notNull().default('admin'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Telas liberadas por template — presença de (templateId, feature) = essa
// função nasce com aquela tela marcada. Mesma ideia normalizada de
// permissoesAdmin, só que por template em vez de por usuário.
export const funcaoTemplateFeatures = sqliteTable(
  'funcao_template_features',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    templateId: integer('template_id').notNull().references(() => funcaoTemplates.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(),
  },
  (t) => ({
    templateFeature: unique().on(t.templateId, t.feature),
  })
)

export const funcaoTemplatesRelations = relations(funcaoTemplates, ({ many }) => ({
  features: many(funcaoTemplateFeatures),
}))

export const funcaoTemplateFeaturesRelations = relations(funcaoTemplateFeatures, ({ one }) => ({
  template: one(funcaoTemplates, { fields: [funcaoTemplateFeatures.templateId], references: [funcaoTemplates.id] }),
}))

// Grupos colapsáveis da sidebar (ex: "Marketing" contendo Leads/Kanban de
// Leads/Solicitar Arte) — o superAdmin monta em Configurações > Grupos da
// Sidebar. Globais (SEM empresaId): é organização do menu em si, não um
// dado de negócio que varie por empresa — mesmas telas existem em todo
// lugar, só a visibilidade de cada uma já é filtrada por feature/empresa
// como sempre foi (ver Sidebar.tsx). Item que não está em nenhum grupo
// continua aparecendo solto.
export const sidebarGroups = sqliteTable('sidebar_groups', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  icone: text('icone').notNull(),
  // Hex (#rrggbb) escolhido em Grupos da Sidebar — null = cor automática.
  cor: text('cor'),
  // null = grupo do layout padrão (todas as empresas). Com empresa = layout
  // exclusivo dela: se a empresa tem pelo menos um grupo próprio, a sidebar
  // dela usa SÓ os próprios (pedido do João, 2026-10-23, pra Odin
  // Compressores ter uma sidebar só dela).
  empresaId: integer('empresa_id').references(() => empresas.id, { onDelete: 'cascade' }),
  ordem: integer('ordem').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Itens dentro de um grupo — `linkTo` é o `to`/`href` do item na sidebar
// (ex: '/admin/leads'), validado contra uma lista fixa no router (não é FK,
// não existe tabela de "links" — mesma ideia de `feature` em
// funcaoTemplateFeatures, texto livre validado na borda).
export const sidebarGroupItems = sqliteTable(
  'sidebar_group_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    groupId: integer('group_id').notNull().references(() => sidebarGroups.id, { onDelete: 'cascade' }),
    linkTo: text('link_to').notNull(),
    ordem: integer('ordem').notNull().default(0),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    grupoLink: unique().on(t.groupId, t.linkTo),
  })
)

export const sidebarGroupsRelations = relations(sidebarGroups, ({ many }) => ({
  itens: many(sidebarGroupItems),
}))

export const sidebarGroupItemsRelations = relations(sidebarGroupItems, ({ one }) => ({
  grupo: one(sidebarGroups, { fields: [sidebarGroupItems.groupId], references: [sidebarGroups.id] }),
}))

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  name: text('name').notNull(),
  // Continua único globalmente (não composto com empresaId) — o login não
  // tem seletor de empresa, resolve o usuário só pelo username.
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['admin', 'vendor', 'gestor'] }).notNull().default('vendor'),
  // Função escolhida na criação (aponta pra um modelo em funcaoTemplates,
  // que o próprio superAdmin cria/edita em Funções) — só rótulo + atalho pra
  // semear as permissões certas na hora de criar o usuário. Quem decide o
  // que a pessoa realmente enxerga continua sendo `role` + a tabela
  // permissoesAdmin; editar o template depois NÃO reaplica nada em quem já
  // foi criado com ele (evita apagar ajuste manual que o superAdmin já fez
  // pra alguém específico em Permissões). `set null` no delete do template
  // pra não travar a exclusão nem apagar o usuário — só perde o rótulo.
  funcaoTemplateId: integer('funcao_template_id').references(() => funcaoTemplates.id, { onDelete: 'set null' }),
  // Função viva (ver `funcoes`). Null = pessoa ainda fora do sistema novo:
  // permissoes_admin dela não é recalculada por ninguém.
  funcaoId: integer('funcao_id').references((): AnySQLiteColumn => funcoes.id, { onDelete: 'set null' }),
  // Só verdadeiro pra conta(s) que podem trocar de empresa ativa sem logar de
  // novo (o dono/gestor geral) — ver createContext.
  superAdmin: integer('super_admin', { mode: 'boolean' }).notNull().default(false),
  regiao: text('regiao', {
    enum: ['norte', 'nordeste', 'centro_oeste', 'sudeste', 'sul'],
  }),
  fotoUrl: text('foto_url'),
  // Usado pelos botões de WhatsApp do módulo de Devolução (notificar o
  // vendedor quando o status do chamado muda) — opcional, nem todo mundo
  // precisa preencher.
  whatsapp: text('whatsapp'),
  temaPreferido: text('tema_preferido', { enum: ['claro', 'escuro'] }).notNull().default('claro'),
  senhaTrocarNoLogin: integer('senha_trocar_no_login', { mode: 'boolean' }).notNull().default(false),
  // "Esqueci minha senha" self-service — cadastrada pela própria pessoa na
  // hora de trocar a senha (obrigatória ou não), sem depender de e-mail ou
  // WhatsApp (que não é confiável pra isso). Pergunta fica em texto puro
  // (precisa mostrar na tela); resposta vai hasheada, igual senha. Pedido
  // do João, 2026-10-07: vai virando padrão conforme ele for resetando
  // senha de cada um manualmente.
  recuperacaoPergunta: text('recuperacao_pergunta'),
  recuperacaoRespostaHash: text('recuperacao_resposta_hash'),
  tentativasLoginFalhas: integer('tentativas_login_falhas').notNull().default(0),
  bloqueadoAte: text('bloqueado_ate'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  // Continua vendedor normal (login, carteira, Kanban) — só some do
  // ranking/gráficos do Painel de TV, pra casos tipo alguém de licença ou
  // que o gestor não quer expor no telão por qualquer motivo específico.
  ocultoPainelTv: integer('oculto_painel_tv', { mode: 'boolean' }).notNull().default(false),
  // Hoje só usado pelo Painel de TV da Odin Compressores — separa quem
  // trabalha em campo (visita → proposta → venda) de quem só atende leads
  // do site (Emily/Rodrigo/Matheus: lead → proposta → venda, sem visita).
  // Fica na tabela global de users, igual regiao/ocultoPainelTv, mesmo só
  // fazendo sentido pra essa empresa hoje.
  // 'pecas' = vendedor interno de peças (Bruna/Ruan: carteira → atendimento
  // ou proposta → venda, pelo Kanban/Carteira) e 'nenhum' = não é vendedor
  // (operacional, gestão, logins legados) — pedido do João, 2026-10-19, pra
  // o Dashboard Odin mostrar o trabalho de cada equipe do jeito dela.
  canalVenda: text('canal_venda', { enum: ['visitas', 'leads', 'pecas', 'nenhum'] }).notNull().default('visitas'),
  // Ponto de partida/chegada do Roteiro do dia (vendedor externo, Odin) —
  // casa do vendedor, pedido do João 2026-10-22. Só o próprio vendedor e o
  // gestor enxergam (ver router/roteiros.ts).
  casaEndereco: text('casa_endereco'),
  casaLat: real('casa_lat'),
  casaLng: real('casa_lng'),
  // Só o último — o histórico dia a dia de acesso fica em logAcessoUsuario.
  lastLoginAt: text('last_login_at'),
  // Presença do Chat Grupo Odin — atualizado pelo socket (chatSocket.ts) a
  // cada conexão/desconexão, não por polling. `chatOnline` reflete se
  // AINDA existe alguma aba/dispositivo conectado agora (uma pessoa pode
  // ter mais de um socket — só fica offline quando o último cai);
  // `chatUltimaAtividadeEm` é o "visto por último" pra quando está offline.
  chatOnline: integer('chat_online', { mode: 'boolean' }).notNull().default(false),
  chatUltimaAtividadeEm: text('chat_ultima_atividade_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Vincula duas contas que são a mesma pessoa em empresas diferentes (ex:
// Sergio tem login separado em Joitec e em Odin Tubos, cada carteira
// pertence à empresa certa) — permite "trocar empresa" sem digitar senha
// de novo, sem precisar de um modelo real de multi-empresa por usuário.
// Sempre gravado nos dois sentidos (par simétrico): se A pode trocar pra
// B, B também pode trocar pra A.
export const contasVinculadas = sqliteTable(
  'contas_vinculadas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contaVinculadaId: integer('conta_vinculada_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    parUnico: unique().on(t.userId, t.contaVinculadaId),
  })
)

// Um registro por login — dá o histórico de acesso dia a dia (não só o
// último login), pra admin ver quais vendedores não estão entrando no CRM.
export const logAcessoUsuario = sqliteTable(
  'log_acesso_usuario',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    usuarioId: integer('usuario_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    usuarioIdx: index('idx_log_acesso_usuario_usuario').on(t.usuarioId),
  })
)

export const logAcessoUsuarioRelations = relations(logAcessoUsuario, ({ one }) => ({
  usuario: one(users, { fields: [logAcessoUsuario.usuarioId], references: [users.id] }),
}))

// Acumulado de tempo online por dia — o frontend manda um "ping" a cada
// minuto enquanto a aba está em foco, e cada ping soma o intervalo desde o
// ping anterior (só se for pequeno o suficiente pra não ser um hiato de aba
// fechada/computador dormindo — ver activityRouter.ping).
export const atividadeDiariaUsuario = sqliteTable(
  'atividade_diaria_usuario',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    usuarioId: integer('usuario_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    data: text('data').notNull(), // YYYY-MM-DD, fuso de Brasília
    segundosOnline: integer('segundos_online').notNull().default(0),
    primeiroPingEm: text('primeiro_ping_em').notNull(),
    ultimoPingEm: text('ultimo_ping_em').notNull(),
  },
  (t) => ({
    usuarioData: unique().on(t.usuarioId, t.data),
    usuarioIdx: index('idx_atividade_diaria_usuario_usuario').on(t.usuarioId),
  })
)

export const atividadeDiariaUsuarioRelations = relations(atividadeDiariaUsuario, ({ one }) => ({
  usuario: one(users, { fields: [atividadeDiariaUsuario.usuarioId], references: [users.id] }),
}))

export const clientes = sqliteTable('clientes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  razaoSocial: text('razao_social').notNull(),
  // Nem todo cliente tem CNPJ (boa parte da carteira real são pessoas físicas/
  // pequenos clientes) — por isso é opcional, e o identificador único de
  // verdade é `codigo`, não o CNPJ. Únicos por empresa (não globais), senão
  // uma segunda empresa nunca conseguiria ter um código/CNPJ que coincida
  // por acaso com o de um cliente da outra.
  cnpj: text('cnpj'),
  // Pessoa física — alternativa ao CNPJ, não os dois juntos (o formulário de
  // cadastro pergunta "pessoa física ou jurídica" e mostra só o campo certo).
  cpf: text('cpf'),
  codigo: text('codigo').notNull(),
  codigoAntigo: text('codigo_antigo'),
  inscricaoEstadual: text('inscricao_estadual'),
  // Nulo pra cliente cadastrado sem estado conhecido (ex: carga de Restrição
  // de Crédito, 2026-09-24 — só tinha CNPJ/razão social, sem cidade/UF) —
  // antes era obrigatória, mas exigir "chutar" uma região pra quem não tem
  // esse dado é pior que deixar em branco até alguém completar de verdade.
  regiao: text('regiao', {
    enum: ['norte', 'nordeste', 'centro_oeste', 'sudeste', 'sul'],
  }),
  estado: text('estado'),
  cidade: text('cidade'),
  // `endereco` é o logradouro (rua/avenida) — os 4 campos abaixo completam
  // o endereço estruturado (número, complemento, bairro, CEP), que antes
  // não existiam. Faltavam pra cadastro completo servir de fonte única na
  // hora de gerar um Pedido (Odin Compressores), sem redigitar nada — pedido
  // do João, 2026-09-15.
  endereco: text('endereco'),
  numero: text('numero'),
  complemento: text('complemento'),
  bairro: text('bairro'),
  cep: text('cep'),
  telefoneWhatsapp: text('telefone_whatsapp'),
  email: text('email'),
  // Nome da pessoa de contato na empresa do cliente — diferente da razão
  // social (nome da empresa em si). Pedido do João pra vendedor saber com
  // quem falar sem depender só do WhatsApp/e-mail salvos.
  nomeContato: text('nome_contato'),
  // Status fiscal do cliente perante impostos (isento, contribuinte normal
  // ou consumidor final — pessoa física/quem compra sem repassar/revender) —
  // o vendedor completa isso no cadastro, junto com CNPJ/IE.
  statusFiscal: text('status_fiscal', { enum: ['isento', 'normal', 'consumidor_final'] }),
  vendedorAtualId: integer('vendedor_atual_id').references(() => users.id, { onDelete: 'set null' }),
  // Revenda responsável pelo cliente — só Odin Compressores, igual o
  // cadastro do sistema legado ("Revenda Responsável *" no Novo Cliente).
  // Diferente de `classificacaoComercial`: aquele classifica o CLIENTE em
  // si (ele É uma revenda ou um consumidor final); este aqui é QUAL
  // revenda vendeu/apresentou esse cliente (normalmente um consumidor
  // final que comprou através de uma revenda). Pedido do João, 2026-10-06.
  revendaId: integer('revenda_id').references(() => revendas.id, { onDelete: 'set null' }),
  // Rótulo de origem quando o cliente entra sem vendedor (importação em
  // massa cujo Vendedor era "Banco de Clientes X" / "-Nenhum vendedor-") —
  // fica visível na tela "Banco de Clientes" pro admin distribuir depois.
  // Null pra qualquer cliente que já nasceu com vendedor (importado ou
  // cadastrado manualmente).
  origemBanco: text('origem_banco'),
  dataUltimaCompra: text('data_ultima_compra'),
  // Contexto livre sobre o cliente/prospect (ex: "revenda já vendeu Odin",
  // "assistente técnico", quem indicou) — vem principalmente de importações
  // de planilhas de prospecção que não são pedidos formais de compra, sem
  // um lugar melhor pra guardar isso hoje.
  observacoes: text('observacoes'),
  ticketMedioHistorico: real('ticket_medio_historico'),
  cadastradoPor: integer('cadastrado_por').references(() => users.id, { onDelete: 'set null' }),
  // Prospect cadastrado pelo próprio vendedor (lead que ele caçou, ex: Google)
  // — fica fora do Kanban/funil normal (nenhum `funil_mensal` é criado) até o
  // vendedor decidir "enviar pra carteira", quando vira cliente de verdade.
  emProspeccao: integer('em_prospeccao', { mode: 'boolean' }).notNull().default(false),
  // Canal por onde o vendedor encontrou o prospect — só preenchido pra
  // clientes que nasceram via aba de Prospecção, pra entender depois qual
  // canal cada vendedor mais usa (Google, indicação etc.).
  canalOrigem: text('canal_origem', {
    enum: ['google', 'indicacao', 'redes_sociais', 'porta_a_porta', 'outro'],
  }),
  // Cliente veio de uma ação de Marketing (ads, campanha etc.) — diferente
  // de `canalOrigem` (que é só pra prospecção feita pelo próprio vendedor).
  // Marcado manualmente no "Completar cadastro", pra dar pra medir depois o
  // retorno de vendas dos clientes de Marketing separado do resto.
  origemMarketing: integer('origem_marketing', { mode: 'boolean' }).notNull().default(false),
  // Só preenchido quando origemMarketing é true — "padrao" é o que já
  // existia (qualquer ação de Marketing: ads, campanha etc.), "site" é o
  // canal novo (cliente veio do site próprio da empresa). Pedido do João,
  // 2026-10-13, pra separar esse canal nos relatórios de Marketing.
  origemMarketingTipo: text('origem_marketing_tipo', { enum: ['padrao', 'site'] }),
  // Classificação comercial — Revenda (compra pra repassar/revender) ou
  // Consumidor Final (usa a máquina). Hoje só a Prospecção Odin preenche
  // (server/src/router/prospeccaoOdin.ts); é obrigatório na hora de enviar
  // o prospect pra carteira. Fica no cliente pra sobreviver à ida pra
  // carteira e servir de filtro depois.
  classificacaoComercial: text('classificacao_comercial', { enum: ['revenda', 'consumidor_final'] }),
  // Situação do prospect na esteira da Prospecção Odin (a Bruna liga pros
  // clientes que já compraram máquina, registra o retorno e move a situação
  // até "pronto pra carteira"). Só faz sentido enquanto emProspeccao=true.
  prospeccaoSituacao: text('prospeccao_situacao', {
    enum: ['novo', 'em_negociacao', 'sem_interesse', 'retornar_depois', 'pronto_carteira'],
  }).notNull().default('novo'),
  // ── Prospecção nova (2026-11-05, migração 0144) — Joitec, Odin Tubos,
  // Odin Automação e Compretec (a Odin Compressores segue com a da Bruna,
  // acima). Só vale com emProspeccao=true E prospeccaoOrigem preenchida:
  // origem nula = cliente de balcão (venda rápida também nasce em
  // prospecção) ou prospect da Bruna — fica fora da tela nova.
  prospeccaoEtapa: text('prospeccao_etapa', {
    enum: ['novo', 'tentando', 'conversando', 'orcamento', 'ganho', 'perdido', 'desqualificado'],
  }),
  // manual = cadastrado pelo vendedor | banco = "Pegar cliente" do Banco de
  // Clientes | sap_grupo = compra de outra empresa do grupo | sap_parou /
  // crm_parou = parou de comprar (SAP ou vendas do CRM, ex. Compretec)
  prospeccaoOrigem: text('prospeccao_origem', { enum: ['manual', 'banco', 'sap_grupo', 'sap_parou', 'crm_parou'] }),
  prospeccaoProximoContato: text('prospeccao_proximo_contato'), // YYYY-MM-DD (BR)
  prospeccaoMotivo: text('prospeccao_motivo'), // motivo de Perdido/Desqualificado
  prospeccaoInfo: text('prospeccao_info'), // de onde veio a sugestão (ex. "Compra da Odin Tubos · R$ 38.200 em 12 meses")
  prospeccaoDesde: text('prospeccao_desde'),
  prospeccaoEncerradoEm: text('prospeccao_encerrado_em'),
  // Motivo, quando um cliente do Banco foi desqualificado na prospecção —
  // volta pro banco escondido (a tela do banco só mostra com filtro).
  bancoDesqualificado: text('banco_desqualificado'),
  versao: integer('versao').notNull().default(1),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
  // Exclusão de cliente exige motivo + comprovante (print/imagem) — fica
  // registrado aqui pra dar pra conferir depois quem excluiu o quê e por quê,
  // mesmo que o cliente seja restaurado (não se apagam ao restaurar).
  motivoExclusao: text('motivo_exclusao'),
  comprovanteExclusaoPath: text('comprovante_exclusao_path'),
  // Cadastro-relâmpago feito de dentro de Negociações/Liberação de Crédito
  // (financeiro precisa lançar algo pra um cliente que ainda não existe na
  // base e não pode esperar) — só nome + vendedor + o mínimo, pra não travar
  // o processo. Vira um selo "🆕 Cadastro rápido" no card do Kanban avisando
  // o vendedor que falta completar o cadastro de verdade; zera sozinho
  // assim que alguém salva uma edição no cliente (clientes.update). Pedido
  // do João, 2026-10-01.
  cadastroRapido: integer('cadastro_rapido', { mode: 'boolean' }).notNull().default(false),
  // Selo "🆕 Adicionado recentemente" — mesma ideia/mecânica do
  // cadastroRapido acima (zera sozinho assim que alguém edita o cliente),
  // mas pra outro motivo: identificar cliente que entrou por importação em
  // massa de planilha (ver scripts de importação), não cadastro-relâmpago
  // manual. Campo separado de propósito, pra não misturar os dois
  // significados num badge só. Pedido do João, 2026-10-13.
  importadoRecentemente: integer('importado_recentemente', { mode: 'boolean' }).notNull().default(false),
  // Selo "🆕 Novo do SAP · dd/mm às hh:mm" — cliente que entrou pelo SAP
  // (lib/sapClientes.ts); guarda quando foi cadastrado no SAP (horário de
  // Brasília, "YYYY-MM-DD HH:MM"). Some sozinho quando alguém edita o
  // cliente, igual aos selos acima. Pedido do João, 2026-11-01.
  novoDoSapEm: text('novo_do_sap_em'),
}, (t) => ({
  empresaCnpj: unique().on(t.empresaId, t.cnpj),
  empresaCodigo: unique().on(t.empresaId, t.codigo),
  vendedorIdx: index('idx_clientes_vendedor').on(t.vendedorAtualId),
}))

// Telefones extras de um cliente, além do principal (`clientes.telefoneWhatsapp`)
// — pedido do João pra vendedores conseguirem cadastrar mais de um número
// (ex: contato financeiro, um segundo celular) sem perder o que já usa o
// campo principal (busca, casamento de ligação do GoTo, importação de
// planilha continuam olhando só pra `telefoneWhatsapp`).
export const clienteTelefones = sqliteTable('cliente_telefones', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  numero: text('numero').notNull(),
  rotulo: text('rotulo'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// E-mails extras de um cliente, além do principal (`clientes.email`) — mesmo
// padrão dos telefones extras, pra vendedor cadastrar mais de um contato
// (ex: financeiro, compras) sem perder o campo principal já usado em
// outros lugares do sistema.
export const clienteEmails = sqliteTable('cliente_emails', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  rotulo: text('rotulo'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Linha do tempo de contatos/informações de um prospect (aba Prospecção) —
// prospect não tem `funilMensal` aberto (só nasce quando "enviar pra
// carteira"), então não dá pra reaproveitar `registroContato` (que exige
// funilMensalId) — esse é o equivalente pra quem ainda tá em prospecção.
// Uma linha só serve tanto pra registrar um contato (ligação/whatsapp/
// email/visita) quanto uma informação solta sobre o prospect (tipo='nota')
// — mesma lista, ordem cronológica, sem separar em duas telas. Pedido do
// João, 2026-09-02: "atualização dinâmica" pra registrar o que tá
// rolando com cada prospecção, pra todas as empresas que usam esse módulo.
export const prospeccaoRegistros = sqliteTable('prospeccao_registros', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  tipo: text('tipo', { enum: ['ligacao', 'whatsapp', 'email', 'visita', 'nota'] }).notNull(),
  observacao: text('observacao').notNull(),
  registradoPorId: integer('registrado_por_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  // Prospecção nova (0144): clique no WhatsApp/E-mail/Ligar (sem PABX) fica
  // pendente até o vendedor confirmar se respondeu — igual card da carteira.
  resultado: text('resultado', { enum: ['respondeu', 'nao_respondeu'] }),
  pendente: integer('pendente', { mode: 'boolean' }).notNull().default(false),
  origem: text('origem', { enum: ['manual', 'clique', 'pabx', 'beemotik'] }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Histórico de carteira — todo cliente que já teve vendedor responsável,
// preservado mesmo após transferência (a venda fica creditada a quem estava
// na carteira no momento do fechamento — ver funilMensal.vendedorId).
export const carteiraHistorico = sqliteTable('carteira_historico', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const funilMensal = sqliteTable('funil_mensal', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  mesReferencia: text('mes_referencia').notNull(), // YYYY-MM-01
  etapa: text('etapa', {
    // 'faturamento' só existe pra Compretec Loja Física (ver
    // ETAPAS_FATURAMENTO no FunilBoard.tsx) — vem sempre depois de
    // 'fechado', pro card já vendido acompanhar se saiu cupom/nota fiscal.
    // 'consumidor_final' é diferente de 'consumidor_final_loja': a primeira
    // exige escolher pra qual empresa o cliente foi repassado (uso das
    // empresas que NÃO vendem no varejo, tipo Tubos e Odin Compressores); a
    // segunda é só uma etapa simples, exclusiva da Compretec Loja Física
    // (que JÁ é a loja de varejo), sem exigir nada — Daniela só joga o card
    // pra lá depois de visualizar/processar a venda pro consumidor final.
    enum: [
      'novo',
      'abordagem',
      'interessado',
      'negociacao',
      'fechado',
      'faturamento',
      'perdido',
      'sem_contato',
      'consumidor_final',
      'consumidor_final_loja',
      // Etapa "estacionamento", exclusiva da Odin Tubos e Conexões — cliente
      // específico de PPR Verde ou outra linha que a empresa ainda não
      // trabalha, mas vale manter na carteira. Igual a 'faturamento'/
      // 'consumidor_final_loja': fica parado onde está, não volta pra "novo"
      // no reset mensal (ver ETAPAS_TERMINAIS_SEM_CARD em resetMensal.ts).
      'outras_linhas_ppr_verde',
    ],
  }).notNull().default('novo'),
  dataEntradaEtapa: text('data_entrada_etapa').notNull().default(sql`(datetime('now'))`),
  qtdTentativasContato: integer('qtd_tentativas_contato').notNull().default(0),
  dataUltimoContato: text('data_ultimo_contato'),
  valorOrcado: real('valor_orcado'),
  // Categorias novas desde 2026-11-25 (lib/motivosPerda.ts); as 3 antigas
  // (estoque/financeiro/compras) ficam nos perdidos de antes.
  motivoPerdaCategoria: text('motivo_perda_categoria', {
    enum: [
      'preco_concorrente', 'falta_peca', 'restricao_credito', 'prazo_entrega', 'sem_retorno', 'cliente_final', 'adiou', 'cadastro_errado',
      'estoque', 'financeiro', 'compras',
    ],
  }),
  motivoPerdaOpcao: text('motivo_perda_opcao'),
  motivoPerdaItem: text('motivo_perda_item'),
  motivoPerdaObservacao: text('motivo_perda_observacao'),
  // Preço/Concorrente: pra quem perdeu.
  motivoPerdaConcorrente: text('motivo_perda_concorrente'),
  // Perdido de novembro/2026 que o vendedor precisa reclassificar com a
  // categoria nova e o texto detalhado (migração 0185). O que estava antes
  // fica guardado nas colunas *_antiga/_antigo.
  motivoPerdaReclassificar: integer('motivo_perda_reclassificar', { mode: 'boolean' }).notNull().default(false),
  motivoPerdaCategoriaAntiga: text('motivo_perda_categoria_antiga'),
  motivoPerdaTextoAntigo: text('motivo_perda_texto_antigo'),
  // Tela Motivos de perda: quem do setor (ou gerência, se a categoria não é
  // de setor) já viu. Comentários ficam em funil_perda_comentarios.
  motivoPerdaVistoPor: integer('motivo_perda_visto_por'),
  motivoPerdaVistoEm: text('motivo_perda_visto_em'),
  empresaRepasse: text('empresa_repasse', {
    enum: ['tubos_conexoes', 'compressores', 'outra'],
  }),
  motivoRepasseObservacao: text('motivo_repasse_observacao'),
  // PDF de proposta/orçamento anexado durante a Negociação — separado do
  // `pdfPedidoPath` de cada venda (que só existe quando fecha de verdade),
  // pra ficar visível/consultável mesmo que o vendedor feche o card e volte
  // depois, em vez de servir só pra IA ler os itens na hora e sumir.
  pdfPropostaPath: text('pdf_proposta_path'),
  carregadoMesAnterior: integer('carregado_mes_anterior', { mode: 'boolean' }).notNull().default(false),
  versao: integer('versao').notNull().default(1),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
}, (t) => ({
  // Índices (2026-10-21): sem eles a tarefa de toda hora (reset mensal +
  // alerta de cliente sem contato) lia a tabela inteira a cada cliente e
  // travava o servidor ~1min47s por hora. Ver migração 0121.
  clienteMesIdx: index('idx_funil_mensal_cliente_mes').on(t.clienteId, t.mesReferencia),
  vendedorMesIdx: index('idx_funil_mensal_vendedor_mes').on(t.vendedorId, t.mesReferencia),
}))

// Um pedido/venda individual — um cliente pode ter várias no mesmo mês
// (funilMensal continua sendo só o rastreador de etapa/relacionamento,
// "em que pé está" com aquele cliente; cada compra de verdade vira uma
// linha aqui, ligada ao mesmo card do mês).
export const vendas = sqliteTable('vendas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  funilMensalId: integer('funil_mensal_id').notNull().references(() => funilMensal.id, { onDelete: 'cascade' }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  mesReferencia: text('mes_referencia').notNull(),
  valorFechado: real('valor_fechado').notNull(),
  condicaoPagamento: text('condicao_pagamento'),
  numeroCupomFiscal: text('numero_cupom_fiscal'),
  numeroNotaFiscal: text('numero_nota_fiscal'),
  // Só a venda rápida (Compretec Loja Física) exige isso — pedido direto do
  // João pra identificar o card na hora (aparece junto do nome do cliente
  // no Kanban, ex: "Consumidor Final - 10210").
  numeroPedido: text('numero_pedido'),
  pdfPedidoPath: text('pdf_pedido_path'),
  dataFechamento: text('data_fechamento').notNull().default(sql`(datetime('now'))`),
  // Etapa "Faturamento" (Compretec Loja Física) — tipo do comprovante fiscal
  // dessa venda e se já foi emitido de verdade. `tipoComprovante` fica null
  // até alguém confirmar; `faturado` sempre começa falso mesmo se o
  // vendedor já escolheu o tipo (só vira true quando confirma que saiu).
  tipoComprovante: text('tipo_comprovante', { enum: ['cupom_fiscal', 'nota_fiscal'] }),
  faturado: integer('faturado', { mode: 'boolean' }).notNull().default(false),
  // Odin Compressores (Carteira da Bruna, "Pedido de Peças") — cada venda
  // fechada aqui também vira um Pedido de verdade no módulo Pedidos
  // (ordens, orderType='peca'), pra entrar no funil de faturamento que já
  // conta só por `ordens` (ver server/src/router/financeiro.ts). Pedido do
  // João, 2026-09-01. Nunca preenchido pra outras empresas.
  convertidoParaOrdemId: integer('convertido_para_ordem_id').references(() => ordens.id, { onDelete: 'set null' }),
  // Pedido de venda do SAP desta venda (DocEntry) — preenchido pela venda
  // automática (lib/sapVendasAuto.ts, pedido do João, 2026-10-30): ou o CRM
  // criou a venda a partir do pedido (`criadaPeloSap`), ou ligou o pedido a
  // uma venda que o vendedor já tinha registrado na mão. É a trava contra
  // venda duplicada.
  pedidoSapEntry: integer('pedido_sap_entry'),
  criadaPeloSap: integer('criada_pelo_sap', { mode: 'boolean' }).notNull().default(false),
  // Venda de balcão (Compretec Loja Física): não cria mais um cliente por
  // venda — todas caem no cadastro "CONSUMIDOR FINAL" do vendedor
  // (lib/consumidorFinalBalcao.ts) e quem comprou fica aqui, na venda.
  // Pedido do João, 2026-11-11. A origem de Marketing também passa a ser da
  // venda (antes ia no cliente criado na hora).
  nomeComprador: text('nome_comprador'),
  telefoneComprador: text('telefone_comprador'),
  origemMarketing: integer('origem_marketing', { mode: 'boolean' }).notNull().default(false),
  origemMarketingTipo: text('origem_marketing_tipo', { enum: ['padrao', 'site'] }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
}, (t) => ({
  clienteIdx: index('idx_vendas_cliente').on(t.clienteId),
  funilIdx: index('idx_vendas_funil').on(t.funilMensalId),
  pedidoSapIdx: index('idx_vendas_pedido_sap').on(t.pedidoSapEntry),
}))

export const itensPedido = sqliteTable('itens_pedido', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  vendaId: integer('venda_id').notNull().references(() => vendas.id, { onDelete: 'cascade' }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  descricao: text('descricao').notNull(),
  quantidade: real('quantidade'),
  valorUnitario: real('valor_unitario'),
  valorTotal: real('valor_total'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
})

// Compressor(es) já vendido(s) pra esse cliente — usado pelo pós-venda da
// Odin Compressores pra saber quando oferecer filtro de ar/óleo de novo.
// Como não tem telemetria remota do horímetro real, o acompanhamento é por
// estimativa: horas de uso por dia informadas na hora do cadastro, projetando
// a data da próxima troca a partir da última troca (ou da instalação, se
// nunca trocou). `quantidade` também serve pra calibrar quantidade de peça a
// oferecer (cliente com 5 máquinas iguais provavelmente compra kit de 5).
export const maquinasCliente = sqliteTable('maquinas_cliente', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  modelo: text('modelo').notNull(),
  quantidade: integer('quantidade').notNull().default(1),
  dataInstalacao: text('data_instalacao').notNull(),
  horasUsoDia: real('horas_uso_dia').notNull(),
  // Consumidor final pra quem a revenda repassou essa máquina — texto livre
  // (não vira cliente completo, não tem carteira/funil próprio), só pra
  // entender que a revenda comprou da gente e revendeu pra esse cliente.
  consumidorFinalNome: text('consumidor_final_nome'),
  consumidorFinalTelefone: text('consumidor_final_telefone'),
  observacoes: text('observacoes'),
  // Cliente antigo: a 1ª preventiva já foi feita antes do sistema — os itens
  // sem leitura somem do cartão em vez de pedir "Registrar primeira
  // preventiva" (João, 2026-10-29).
  preventivaDesconsiderada: integer('preventiva_desconsiderada', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
})

// Itens de manutenção configuráveis por empresa (só Odin Compressores usa
// isso por enquanto) — substitui os campos fixos de filtro de ar/óleo que
// existiam antes. Admin cadastra quantos itens quiser (filtro de ar,
// filtro de óleo, elemento separador, óleo...), cada um com seu intervalo
// em horas.
export const itensManutencao = sqliteTable('itens_manutencao', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  intervaloHoras: integer('intervalo_horas').notNull(),
  ordem: integer('ordem').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
})

// Status de manutenção de UM item numa máquina específica. `horasNaReferencia`
// + `dataReferencia` são a base pra projetar a próxima troca (mesma lógica de
// projeção por dias × horas/dia que já existia, só que agora por item
// configurável em vez de 2 campos fixos). O primeiro registro pra um par
// máquina+item é a "primeira preventiva": a leitura real de horas da peça
// naquele momento (não necessariamente 0 — a máquina pode já estar em uso há
// tempo quando é cadastrada no sistema). "Marcar troca" depois só zera
// horasNaReferencia e atualiza dataReferencia pra hoje.
export const maquinaManutencaoStatus = sqliteTable(
  'maquina_manutencao_status',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    maquinaId: integer('maquina_id').notNull().references(() => maquinasCliente.id, { onDelete: 'cascade' }),
    itemId: integer('item_id').notNull().references(() => itensManutencao.id, { onDelete: 'cascade' }),
    horasNaReferencia: real('horas_na_referencia').notNull().default(0),
    dataReferencia: text('data_referencia').notNull(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    maquinaItemUnico: unique().on(t.maquinaId, t.itemId),
  })
)

// Catálogo de produtos da Odin Compressores — nasceu só com compressor (pra
// alimentar o dropdown de "Modelo" em Nova Máquina), mas cobre o catálogo
// inteiro (secadores de ar, outros itens) por pedido do João. `tipo`
// distingue os três; só os `compressor` aparecem no dropdown de máquina
// vendida (secador/outro item não tem o ciclo de filtro de ar/óleo). Campos
// específicos de compressor (bar, energiaKw etc.) ficam null pros outros
// tipos — a especificação deles vai resumida em `especificacoes`, mesmo
// padrão que a aba "Outros Itens" da planilha já usava. Por empresa pra já
// suportar outra empresa ter seu próprio catálogo no futuro.
export const catalogoCompressores = sqliteTable('catalogo_compressores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  tipo: text('tipo', { enum: ['compressor', 'secador', 'outro'] }).notNull().default('compressor'),
  categoria: text('categoria'),
  modelo: text('modelo').notNull(),
  linha: text('linha'),
  bar: real('bar'),
  energiaKw: real('energia_kw'),
  motorHp: real('motor_hp'),
  pcm: real('pcm'),
  nivelRuido: text('nivel_ruido'),
  resfriamento: text('resfriamento'),
  eletricidade: text('eletricidade'),
  pesoKg: real('peso_kg'),
  especificacoes: text('especificacoes'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  empresaModelo: unique().on(t.empresaId, t.modelo),
}))

export const registroContato = sqliteTable('registro_contato', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  funilMensalId: integer('funil_mensal_id').notNull().references(() => funilMensal.id, { onDelete: 'cascade' }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tipo: text('tipo', { enum: ['ligacao', 'whatsapp', 'email', 'visita'] }).notNull(),
  // 'confirmado' é o resultado do botão "Confirmar" (card do Kanban) — o
  // vendedor confirma que o contato aconteceu sem precisar dizer se a
  // pessoa respondeu ou não; por isso não conta como `efetiva` sozinho,
  // só tira o registro do estado "aguardando confirmação".
  resultado: text('resultado', { enum: ['respondeu', 'nao_respondeu', 'numero_errado', 'caixa_postal', 'confirmado'] }),
  // De onde veio o registro — pra distinguir contato registrado de verdade
  // pelo vendedor (manual) de captura automática (clique no WhatsApp, ou
  // ligação real via GoTo Connect). Fica junto do registro pra sempre (não
  // é derivado do texto da observação, que pode ser editado depois).
  origem: text('origem', { enum: ['manual', 'whatsapp_automatico', 'ligacao_automatica', 'beemotik'] })
    .notNull()
    .default('manual'),
  observacao: text('observacao').notNull(),
  // Só preenchido pra tipo='ligacao' — duração real (GoTo Connect) ou nula
  // quando registrada manualmente sem cronômetro. `efetiva` é a métrica que
  // importa pros relatórios, e só vira true quando o vendedor confirma
  // resultado="respondeu" — a duração sozinha não prova que teve conversa
  // (caixa postal pode durar mais que uma ligação atendida de verdade).
  duracaoSegundos: integer('duracao_segundos'),
  efetiva: integer('efetiva', { mode: 'boolean' }),
  dataHora: text('data_hora').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
}, (t) => ({
  funilIdx: index('idx_registro_contato_funil').on(t.funilMensalId),
  vendedorDataIdx: index('idx_registro_contato_vendedor_data').on(t.vendedorId, t.dataHora),
}))

export const metasMensais = sqliteTable('metas_mensais', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  mesReferencia: text('mes_referencia').notNull(),
  metaFaturamento: real('meta_faturamento'),
  metaPctCarteiraAtivada: real('meta_pct_carteira_ativada'),
  metaLigacoesDia: integer('meta_ligacoes_dia').notNull().default(25),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  vendedorMes: unique().on(t.vendedorId, t.mesReferencia),
}))

// Metas do módulo de Leads/marketing — diferente de metasMensais (que é por
// vendedor, faturamento de venda): aqui é por empresa inteira, um alvo só
// pro mês, comparado com os números já calculados em leadsRelatorios.reportGeral.
export const metasMarketing = sqliteTable('metas_marketing', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  mesReferencia: text('mes_referencia').notNull(),
  metaTaxaConversaoPct: real('meta_taxa_conversao_pct'),
  // "Atendimento rápido" — meta de horas úteis até o 1º contato (quanto
  // menor, melhor), comparado com tempoMedioPrimeiroContatoHoras.
  metaAtendimentoRapidoHoras: real('meta_atendimento_rapido_horas'),
  // Meta de clientes GANHOS no mês (leads com status "ganho" — totalGanhos),
  // não de leads recebidos. Nome da coluna é do tempo em que era "clientes
  // abertos"; o significado mudou a pedido do João, 2026-10-19.
  metaClientesAbertos: integer('meta_clientes_abertos'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  empresaMes: unique().on(t.empresaId, t.mesReferencia),
}))

export const logAuditoria = sqliteTable('log_auditoria', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tabela: text('tabela').notNull(),
  registroId: integer('registro_id').notNull(),
  acao: text('acao', {
    enum: ['criar', 'editar', 'excluir', 'restaurar', 'mudar_etapa', 'transferir_carteira'],
  }).notNull(),
  campo: text('campo'),
  valorAnterior: text('valor_anterior'),
  valorNovo: text('valor_novo'),
  alteradoPor: integer('alterado_por').references(() => users.id, { onDelete: 'set null' }),
  alteradoEm: text('alterado_em').notNull().default(sql`(datetime('now'))`),
})

// Idempotência da integração GoTo Connect (Call Events Report API) —
// persistida em tabela (não Set/Map em memória) pra sobreviver a redeploy.
// `conversationSpaceId` é o identificador de chamada que a GoTo usa tanto
// na notificação (evento REPORT_SUMMARY) quanto pra buscar o relatório
// completo — vira a chave única. O fluxo faz um "claim" (insert com
// unique, ignora se já existe) antes de processar, pra duas notificações
// da mesma ligação (ex: reconexão do canal) nunca processarem em paralelo.
export const gotoLigacoesProcessadas = sqliteTable('goto_ligacoes_processadas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  conversationSpaceId: text('conversation_space_id').notNull().unique(),
  direcao: text('direcao', { enum: ['INBOUND', 'OUTBOUND'] }),
  numeroExterno: text('numero_externo'),
  duracaoSegundos: integer('duracao_segundos'),
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  registroContatoId: integer('registro_contato_id').references(() => registroContato.id, { onDelete: 'set null' }),
  status: text('status', { enum: ['processando', 'concluido', 'erro'] }).notNull().default('processando'),
  // Por que não virou registroContato (ex: "nenhum cliente com telefone
  // batendo", "cliente ambíguo", "sem vendedor") — só pra debug rápido sem
  // precisar cruzar com goto_log_integracao.
  motivoNaoRegistrado: text('motivo_nao_registrado'),
  payloadBruto: text('payload_bruto'),
  // Quantas vezes já tentou buscar o relatório (erro de rede → tenta de novo).
  tentativas: integer('tentativas').notNull().default(0),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
})

// Log estruturado de TODA chamada HTTP da integração GoTo (troca/renovação
// de token, criar canal, criar assinatura, buscar relatório) — request,
// status code e corpo da resposta, sucesso ou erro — além do payload bruto
// de cada notificação recebida pelo WebSocket, antes de qualquer
// processamento. Access/refresh token nunca vão pro corpo logado (só o
// necessário pra debugar, sem duplicar segredo em mais um lugar).
export const gotoLogIntegracao = sqliteTable('goto_log_integracao', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  operacao: text('operacao').notNull(),
  metodo: text('metodo'),
  url: text('url'),
  statusCode: integer('status_code'),
  requestBody: text('request_body'),
  responseBody: text('response_body'),
  sucesso: integer('sucesso', { mode: 'boolean' }).notNull(),
  erro: text('erro'),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
})

// Idempotência do polling da PABXONE360 (Odin Tubos e Conexões, teste
// isolado — não tem relação nenhuma com a integração GoTo Connect acima,
// são empresas/telefonias diferentes). Como não tem webhook, cada rodada
// de sincronização busca as ligações recentes de novo — essa tabela evita
// registrar a mesma chamada duas vezes entre uma rodada e outra.
export const pabxLigacoesProcessadas = sqliteTable('pabx_ligacoes_processadas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadaId: text('chamada_id').notNull().unique(),
  direcao: text('direcao', { enum: ['INBOUND', 'OUTBOUND'] }),
  numeroExterno: text('numero_externo'),
  duracaoSegundos: integer('duracao_segundos'),
  sipCode: text('sip_code'),
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  registroContatoId: integer('registro_contato_id').references(() => registroContato.id, { onDelete: 'set null' }),
  // Por que não virou registroContato (ex: "nenhum cliente com telefone
  // batendo", "cliente ambíguo", "sem vendedor", "sem ramal identificado").
  motivoNaoRegistrado: text('motivo_nao_registrado'),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
  // Daqui pra baixo: 2026-10-30, integração refeita pras 3 empresas Odin
  // (Compressores, Tubos, Automação — uma conta só na PABXONE360) com 1
  // ramal por vendedor. Toda chamada fica guardada aqui (casando ou não com
  // cliente/lead) — é a fonte do relatório de ligações (tentativa x efetiva).
  empresaId: integer('empresa_id').references(() => empresas.id, { onDelete: 'set null' }),
  // Vendedor dono do ramal (pabx_ramais) — quem LIGOU/ATENDEU, não o dono
  // da carteira do cliente.
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  ramal: text('ramal'),
  dataHora: text('data_hora'), // UTC, mesmo formato do resto do banco
  efetiva: integer('efetiva', { mode: 'boolean' }),
  // atendida | nao_atendida | ocupado | falha | curta (atendida mas abaixo
  // da duração mínima)
  statusChamada: text('status_chamada'),
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
  linkGravacao: text('link_gravacao'),
  resumo: text('resumo'),
  transcricao: text('transcricao'),
  // 2026-11-17 (João): 'whatsapp' = ligação pelo WhatsApp registrada pelo
  // vendedor no card, com print da tela da ligação (anexoPrint) como prova.
  // Nulo = central telefônica (PABXONE360/GoTo).
  fonte: text('fonte'),
  anexoPrint: text('anexo_print'),
  // Botão "Não foi conversa (caixa postal)": quem tirou a ligação das
  // efetivas e quando. efetiva vira false; fica registrado pra auditoria.
  naoEfetivaPorId: integer('nao_efetiva_por_id').references(() => users.id, { onDelete: 'set null' }),
  naoEfetivaEm: text('nao_efetiva_em'),
}, (t) => ({
  dataIdx: index('idx_pabx_ligacoes_data').on(t.dataHora),
  userDataIdx: index('idx_pabx_ligacoes_user_data').on(t.userId, t.dataHora),
}))

// Recados (João, 2026-12-10) — ver router/recados.ts. `imagens` = JSON
// [{path,nome}]. Nome/empresa de quem recebeu ficam gravados no envio pra o
// histórico de "quem viu" não depender da conta continuar existindo.
export const recados = sqliteTable('recados', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  autorNome: text('autor_nome').notNull(),
  titulo: text('titulo').notNull(),
  mensagem: text('mensagem').notNull().default(''),
  imagens: text('imagens').notNull().default('[]'),
  alvo: text('alvo', { enum: ['todas', 'empresas', 'pessoas'] }).notNull(),
  alvoDescricao: text('alvo_descricao').notNull(),
  retiradoEm: text('retirado_em'),
  retiradoPorNome: text('retirado_por_nome'),
  // Recado do dia (calendário do marketing): depois dessa data não aparece mais.
  expiraEm: text('expira_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const recadoDestinatarios = sqliteTable('recado_destinatarios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  recadoId: integer('recado_id').notNull().references(() => recados.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  userNome: text('user_nome').notNull(),
  empresaNome: text('empresa_nome').notNull(),
  vistoEm: text('visto_em'),
}, (t) => ({
  uq: uniqueIndex('uq_recado_destinatario').on(t.recadoId, t.userId),
  userIdx: index('idx_recado_destinatarios_user').on(t.userId, t.vistoEm),
}))

// "Analisar ligação" (João, 2026-11-23): transcrição + avaliação por IA de
// uma gravação (lib/avaliacaoLigacao.ts). Uma por ligação; refazer
// sobrescreve. pontosFortes/pontosMelhorar = JSON (lista de textos).
export const ligacaoAvaliacoes = sqliteTable('ligacao_avaliacoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ligacaoId: integer('ligacao_id').notNull().references(() => pabxLigacoesProcessadas.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['processando', 'pronta', 'erro'] }).notNull().default('processando'),
  transcricao: text('transcricao'),
  // 'central' = veio pronta da PABXONE360 (grátis); 'ia' = transcrita pelo OpenRouter
  fonteTranscricao: text('fonte_transcricao'),
  nota: integer('nota'),
  resumo: text('resumo'),
  pontosFortes: text('pontos_fortes'),
  pontosMelhorar: text('pontos_melhorar'),
  proximoPasso: text('proximo_passo'),
  modelo: text('modelo'),
  erro: text('erro'),
  criadoPorId: integer('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  ligacaoIdx: uniqueIndex('idx_ligacao_avaliacoes_ligacao').on(t.ligacaoId),
}))

// Ramal da PABXONE360 → vendedor do CRM (1 ramal por vendedor). Quem tem
// conta em mais de uma empresa Odin (contas_vinculadas) liga pelo mesmo
// ramal — o registro vai pra conta da empresa do cliente/lead.
export const pabxRamais = sqliteTable('pabx_ramais', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ramal: text('ramal').notNull().unique(),
  nome: text('nome'), // nome do ramal lá no PABX
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Ramais da GoTo Connect (Joitec) → vendedor do CRM (João, 2026-11-05:
// "mesma coisa da 360one"). Preenchido sozinho com ramal + nome que vêm em
// cada ligação; o admin liga cada ramal a um usuário em Configurações.
export const gotoRamais = sqliteTable('goto_ramais', {
  ramal: text('ramal').primaryKey(),
  nome: text('nome'),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
})

// Comentários do setor/gerência sobre um perdido (tela Motivos de perda,
// 2026-11-25) — cada um vira notificação pro vendedor.
export const funilPerdaComentarios = sqliteTable(
  'funil_perda_comentarios',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    funilMensalId: integer('funil_mensal_id').notNull().references(() => funilMensal.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    texto: text('texto').notNull(),
    // 'comentario' = setor/gerente escreveu (vira notificação pro vendedor);
    // 'complemento' = vendedor acrescentou ao motivo já travado (0193).
    tipo: text('tipo', { enum: ['comentario', 'complemento'] }).notNull().default('comentario'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ porCard: index('idx_funil_perda_coment').on(t.funilMensalId) })
)

export const notifications = sqliteTable('notifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'cascade' }),
  // Motor de SLA de Leads (server/src/lib/leadsSlaScheduler.ts) — nunca
  // preenchido junto com clienteId (são dois tipos de notificação
  // diferentes: Carteira vs. Leads/marketing).
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'cascade' }),
  // Aviso de mensagem do chat sem resposta (lib/chatSemResposta.ts) — clicar abre a conversa.
  conversaId: integer('conversa_id'),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  read: integer('read', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  clienteTipoIdx: index('idx_notifications_cliente_tipo').on(t.clienteId, t.type, t.createdAt),
  vendedorIdx: index('idx_notifications_vendedor').on(t.vendedorId, t.createdAt),
}))

// Vínculo entre dois cadastros de cliente que são, na prática, a mesma
// empresa/pessoa (ex: matriz e filial, ou o mesmo cliente com CNPJs
// diferentes) — só informativo, não mistura carteira/funil/histórico dos
// dois. Uma linha por par (sem direção — pra saber os vínculos de um
// cliente, busca por cliente_id OU cliente_vinculado_id igual ao id dele).
export const clienteVinculos = sqliteTable('cliente_vinculos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  clienteVinculadoId: integer('cliente_vinculado_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Controla quem enxerga/pega cada "banco" (grupo `clientes.origemBanco`) na
// tela Banco de Clientes — pedido do João, 2026-09-02: antes qualquer
// vendedor com a feature 'banco_clientes' via TODOS os bancos misturados;
// agora um banco só aparece pro vendedor se tiver uma linha aqui liberando.
// SEM linha nenhuma pra um banco = ninguém vê (nem quem já via antes —
// decisão explícita do João, "tudo passa a valer a regra nova"). Admin
// nunca é afetado (sempre vê tudo, igual já era).
// `origemBanco` guarda o mesmo texto de `clientes.origemBanco` — usa a
// constante SEM_ORIGEM (router/clientes.ts) pro grupo dos sem-rótulo.
export const bancoClientesLiberacoes = sqliteTable(
  'banco_clientes_liberacoes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    origemBanco: text('origem_banco').notNull(),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    parUnico: unique().on(t.empresaId, t.origemBanco, t.vendedorId),
  }),
)

// Pedido do vendedor pra descartar (excluir) ou transferir um cliente da
// própria carteira — fica pendente até o admin aprovar ou recusar na aba de
// Aprovações. Se aprovado, a ação (exclusão ou transferência) é aplicada de
// verdade; se recusado, nada muda e o cliente continua com o vendedor atual.
export const solicitacoesCarteira = sqliteTable('solicitacoes_carteira', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  vendedorSolicitanteId: integer('vendedor_solicitante_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tipo: text('tipo', { enum: ['descartar', 'transferir'] }).notNull(),
  motivo: text('motivo').notNull(),
  // Só obrigatório pra 'descartar' — mesmo padrão de comprovante já exigido
  // na exclusão direta pelo admin.
  comprovantePath: text('comprovante_path'),
  status: text('status', { enum: ['pendente', 'aprovado', 'recusado'] }).notNull().default('pendente'),
  // Preenchido pelo admin na hora de aprovar um pedido de tipo 'transferir'
  // — o vendedor só pede, não escolhe o destino.
  vendedorDestinoId: integer('vendedor_destino_id').references(() => users.id, { onDelete: 'set null' }),
  respostaObservacao: text('resposta_observacao'),
  decididoPor: integer('decidido_por').references(() => users.id, { onDelete: 'set null' }),
  decididoEm: text('decidido_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Agenda de compromissos futuros (ligar de novo, visitar, reunião...) —
// alimenta o calendário do vendedor/admin e as notificações do navegador
// quando o horário chega.
export const compromissos = sqliteTable(
  'compromissos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['ligacao', 'visita', 'reuniao', 'outro'] }).notNull().default('outro'),
    titulo: text('titulo').notNull(),
    descricao: text('descricao'),
    dataHora: text('data_hora').notNull(),
    concluido: integer('concluido', { mode: 'boolean' }).notNull().default(false),
    notificado: integer('notificado', { mode: 'boolean' }).notNull().default(false),
    // Recorrência: cada ocorrência é uma linha de verdade (gerada na hora de
    // criar, não expandida em tempo de leitura) — mais simples de consultar
    // por intervalo de data, mesmo padrão que o resto do sistema já usa
    // (funil_mensal por exemplo não é "virtual"). `recorrenciaGrupoId` liga
    // todas as ocorrências da mesma série (é o id da primeira ocorrência) —
    // só a primeira tem esse campo igual ao próprio id.
    recorrencia: text('recorrencia', { enum: ['nenhuma', 'diaria', 'dias_uteis', 'semanal', 'quinzenal', 'mensal', 'mensal_semana'] }).notNull().default('nenhuma'),
    recorrenciaGrupoId: integer('recorrencia_grupo_id'),
    // Agenda com convidados + sala (0204): duração pra saber quando a sala
    // fica livre de novo; sala opcional.
    duracaoMin: integer('duracao_min').notNull().default(60),
    salaId: integer('sala_id').references((): AnySQLiteColumn => salasReuniao.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    salaDataIdx: index('idx_compromissos_sala_data').on(t.salaId, t.dataHora),
    // Toda navegação do calendário (mês/semana/dia) filtra por vendedor +
    // intervalo de data — sem índice composto isso varria a tabela inteira
    // a cada troca de mês/semana.
    vendedorDataIdx: index('idx_compromissos_vendedor_data').on(t.vendedorId, t.dataHora),
    grupoIdx: index('idx_compromissos_grupo').on(t.recorrenciaGrupoId),
  })
)

// Pedido do vendedor pra equipe de marketing criar uma arte (comunicado,
// oferta ou banner) — fica pendente até o admin aprovar ou recusar na aba de
// Aprovações, mesmo fluxo já usado pra pedidos de carteira. Aprovar aqui só
// libera o pedido pra marketing (não gera nenhuma arte sozinho).
export const solicitacoesDesign = sqliteTable('solicitacoes_design', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  vendedorSolicitanteId: integer('vendedor_solicitante_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tipo: text('tipo', { enum: ['comunicado', 'oferta', 'banner', 'video'] }).notNull(),
  descricao: text('descricao').notNull(),
  preco: text('preco'),
  produto: text('produto'),
  quantidade: text('quantidade'),
  dataLimiteEntrega: text('data_limite_entrega'),
  dataLimiteValidade: text('data_limite_validade'),
  observacoes: text('observacoes'),
  status: text('status', { enum: ['pendente', 'aprovado', 'recusado'] }).notNull().default('pendente'),
  respostaObservacao: text('resposta_observacao'),
  decididoPor: integer('decidido_por').references(() => users.id, { onDelete: 'set null' }),
  decididoEm: text('decidido_em'),
  // Página criada no Notion na aprovação (ver lib/notion.ts) — guardado pra
  // dar pra consultar o status de volta depois (pollNotionStatus.ts).
  notionPageId: text('notion_page_id'),
  // Última etapa vista no Notion ("Não iniciada"/"Em andamento"/
  // "Concluído") — cache local, atualizado por polling (o Notion não avisa
  // o CRM sozinho quando alguém muda a coluna Status lá). Null até a
  // primeira sincronização (ou se nunca foi aprovado/sincronizado).
  notionStatus: text('notion_status'),
  notionStatusAtualizadoEm: text('notion_status_atualizado_em'),
  // Pasta em Arquivos/Mídia (marketingPastas, definida mais abaixo neste
  // arquivo — referência adiante, por isso o tipo explícito) onde o
  // arquivo final (arte/vídeo pronto) foi colocado. Selecionado manualmente
  // pelo admin depois que a marketing termina — não é automático, ninguém
  // aqui sabe "quando terminou" sozinho. Preenchido, vira link direto pra
  // pasta no card do pedido (vendedor E admin). Pedido do João, 2026-09-15.
  arquivoPastaId: integer('arquivo_pasta_id').references((): AnySQLiteColumn => marketingPastas.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Inadimplência por CARD do Painel Financeiro — só um valor total +
// quantidade de clientes, atualizado manualmente pelo admin (não tem fonte
// automática de inadimplência no sistema hoje). Chave por `cardKey` (string
// fixa definida em `financeiro.ts`), não por empresaId direto, porque um
// card pode juntar mais de uma empresa (ex: Odin Compressores + Comprefer
// aparecem como um card só) — não faria sentido pedir pro admin lançar dois
// valores separados pra algo que ele vê como uma linha única. Uma linha por
// card (upsert): o histórico de quem mudou fica só no
// atualizadoPor/atualizadoEm, não guarda série temporal.
export const inadimplenciaEmpresas = sqliteTable(
  'inadimplencia_empresas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cardKey: text('card_key').notNull(),
    valorTotal: real('valor_total').notNull().default(0),
    quantidadeClientes: integer('quantidade_clientes').notNull().default(0),
    atualizadoPor: integer('atualizado_por').references(() => users.id, { onDelete: 'set null' }),
    atualizadoEm: text('atualizado_em'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    cardUnico: unique().on(t.cardKey),
  })
)

// Demandas (board estilo Trello, pedido do João) — fases/colunas do board,
// por empresa (cada empresa do grupo pode ter seu próprio fluxo). Toda
// empresa ganha as 4 fases padrão (A Fazer/Em Andamento/Aguardando/
// Concluído) na primeira vez que alguém abre o board dela — ver
// garantirEstagiosPadrao em demandas.ts, não depende de migração/seed.
// `concluido` marca a fase final do board: mover uma demanda pra lá
// preenche `demandas.concluidoEm` sozinho.
export const demandaEstagios = sqliteTable('demanda_estagios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  // Quadro (0205) — cada quadro tem as próprias fases.
  quadroId: integer('quadro_id').references((): AnySQLiteColumn => demandaQuadros.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  ordem: integer('ordem').notNull().default(0),
  concluido: integer('concluido', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Demanda em si — só o admin cria (pedido do João), endereçada a uma
// empresa do grupo e, opcionalmente, a uma pessoa específica dentro dela
// (sem pessoa = demanda da empresa/setor como um todo, todo mundo de lá
// vê no board). Qualquer um (admin ou vendedor) pode mover de fase depois
// de criada — só o conteúdo (título/descrição/prazo/etc) é admin-only.
// `mostrarPainelFinanceiro` é um recorte manual do admin (ex: cobrança
// pendente, nota a emitir) pra aparecer também no Painel Financeiro — não
// infere nada sozinho a partir do texto.
export const demandas = sqliteTable('demandas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  estagioId: integer('estagio_id').notNull().references(() => demandaEstagios.id),
  titulo: text('titulo').notNull(),
  descricao: text('descricao'),
  criadoPorId: integer('criado_por_id').notNull().references(() => users.id),
  atribuidoParaId: integer('atribuido_para_id').references(() => users.id, { onDelete: 'set null' }),
  dataLimite: text('data_limite'),
  lembreteEm: text('lembrete_em'),
  mostrarPainelFinanceiro: integer('mostrar_painel_financeiro', { mode: 'boolean' }).notNull().default(false),
  // Estilo Trello (0205)
  quadroId: integer('quadro_id').references((): AnySQLiteColumn => demandaQuadros.id, { onDelete: 'cascade' }),
  prioridade: text('prioridade', { enum: ['critica', 'alta', 'normal', 'programada'] }).notNull().default('normal'),
  // 'pessoa' = depende de alguém; 'aprovacao' = precisa do OK de alguém
  aguardandoTipo: text('aguardando_tipo', { enum: ['pessoa', 'aprovacao'] }),
  aguardandoUserId: integer('aguardando_user_id').references(() => users.id, { onDelete: 'set null' }),
  rotinaId: integer('rotina_id').references((): AnySQLiteColumn => demandaRotinas.id, { onDelete: 'set null' }),
  // Posição do card dentro da coluna (drag and drop) — maior primeiro na
  // hora de reordenar, igual não existe ainda em nenhuma outra tela, mas
  // segue o mesmo espírito de `sidebarGroupItems.ordem`.
  ordem: integer('ordem').notNull().default(0),
  concluidoEm: text('concluido_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const demandaAnexos = sqliteTable('demanda_anexos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  demandaId: integer('demanda_id').notNull().references(() => demandas.id, { onDelete: 'cascade' }),
  nomeArquivo: text('nome_arquivo').notNull(),
  path: text('path').notNull(),
  tamanho: integer('tamanho'),
  enviadoPorId: integer('enviado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const demandaComentarios = sqliteTable('demanda_comentarios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  demandaId: integer('demanda_id').notNull().references(() => demandas.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id),
  texto: text('texto').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Quadros de demandas (0205) — vários por empresa. Sem membros = todo
// mundo da empresa vê; com membros = só eles (e o superAdmin).
export const demandaQuadros = sqliteTable('demanda_quadros', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  cor: text('cor').notNull().default('gold'),
  criadoPorId: integer('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
  arquivado: integer('arquivado', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const demandaQuadroMembros = sqliteTable(
  'demanda_quadro_membros',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    quadroId: integer('quadro_id').notNull().references(() => demandaQuadros.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => ({ uq: uniqueIndex('uq_demanda_quadro_membro').on(t.quadroId, t.userId) })
)

// Rotina = atividade que se repete (ex: Conferência bancária, diária) — o
// CRM cria o cartão sozinho no dia certo (ver gerarRotinas em demandas.ts).
export const demandaRotinas = sqliteTable('demanda_rotinas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  quadroId: integer('quadro_id').notNull().references(() => demandaQuadros.id, { onDelete: 'cascade' }),
  titulo: text('titulo').notNull(),
  descricao: text('descricao'),
  responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
  frequencia: text('frequencia', { enum: ['diaria', 'semanal', 'mensal'] }).notNull(),
  // semanal: 1=segunda … 5=sexta; mensal: dia do mês (31 = último dia)
  diaSemana: integer('dia_semana'),
  diaMes: integer('dia_mes'),
  prioridade: text('prioridade', { enum: ['critica', 'alta', 'normal', 'programada'] }).notNull().default('normal'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  ultimaGeracao: text('ultima_geracao'),
  criadoPorId: integer('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const demandaChecklist = sqliteTable(
  'demanda_checklist',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    demandaId: integer('demanda_id').notNull().references(() => demandas.id, { onDelete: 'cascade' }),
    texto: text('texto').notNull(),
    feito: integer('feito', { mode: 'boolean' }).notNull().default(false),
    ordem: integer('ordem').notNull().default(0),
    feitoPorId: integer('feito_por_id').references(() => users.id, { onDelete: 'set null' }),
    feitoEm: text('feito_em'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ demandaIdx: index('idx_demanda_checklist_demanda').on(t.demandaId) })
)

// Pessoas adicionadas ao cartão (além de quem criou / responsável / esperado).
export const demandaParticipantes = sqliteTable(
  'demanda_participantes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    demandaId: integer('demanda_id').notNull().references(() => demandas.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ uq: uniqueIndex('uq_demanda_participante').on(t.demandaId, t.userId), userIdx: index('idx_demanda_participantes_user').on(t.userId) })
)

export const demandaParticipantesRelations = relations(demandaParticipantes, ({ one }) => ({
  demanda: one(demandas, { fields: [demandaParticipantes.demandaId], references: [demandas.id] }),
  user: one(users, { fields: [demandaParticipantes.userId], references: [users.id] }),
}))

// Fechamento do dia / revisão da semana de cada pessoa.
export const demandaFechamentos = sqliteTable(
  'demanda_fechamentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['dia', 'semana'] }).notNull(),
    data: text('data').notNull(),
    concluidas: text('concluidas'),
    pendentes: text('pendentes'),
    repassar: text('repassar'),
    riscos: text('riscos'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ uq: uniqueIndex('uq_demanda_fechamento').on(t.userId, t.tipo, t.data) })
)

export const demandaQuadrosRelations = relations(demandaQuadros, ({ one, many }) => ({
  empresa: one(empresas, { fields: [demandaQuadros.empresaId], references: [empresas.id] }),
  criadoPor: one(users, { fields: [demandaQuadros.criadoPorId], references: [users.id] }),
  membros: many(demandaQuadroMembros),
}))

export const demandaQuadroMembrosRelations = relations(demandaQuadroMembros, ({ one }) => ({
  quadro: one(demandaQuadros, { fields: [demandaQuadroMembros.quadroId], references: [demandaQuadros.id] }),
  user: one(users, { fields: [demandaQuadroMembros.userId], references: [users.id] }),
}))

export const demandaRotinasRelations = relations(demandaRotinas, ({ one }) => ({
  quadro: one(demandaQuadros, { fields: [demandaRotinas.quadroId], references: [demandaQuadros.id] }),
  responsavel: one(users, { fields: [demandaRotinas.responsavelId], references: [users.id], relationName: 'rotina_responsavel' }),
  criadoPor: one(users, { fields: [demandaRotinas.criadoPorId], references: [users.id], relationName: 'rotina_criador' }),
}))

export const demandaChecklistRelations = relations(demandaChecklist, ({ one }) => ({
  demanda: one(demandas, { fields: [demandaChecklist.demandaId], references: [demandas.id] }),
}))

export const demandaEstagiosRelations = relations(demandaEstagios, ({ one, many }) => ({
  empresa: one(empresas, { fields: [demandaEstagios.empresaId], references: [empresas.id] }),
  quadro: one(demandaQuadros, { fields: [demandaEstagios.quadroId], references: [demandaQuadros.id] }),
  demandas: many(demandas),
}))

export const demandasRelations = relations(demandas, ({ one, many }) => ({
  empresa: one(empresas, { fields: [demandas.empresaId], references: [empresas.id] }),
  estagio: one(demandaEstagios, { fields: [demandas.estagioId], references: [demandaEstagios.id] }),
  quadro: one(demandaQuadros, { fields: [demandas.quadroId], references: [demandaQuadros.id] }),
  criadoPor: one(users, { fields: [demandas.criadoPorId], references: [users.id] }),
  atribuidoPara: one(users, { fields: [demandas.atribuidoParaId], references: [users.id] }),
  aguardandoUser: one(users, { fields: [demandas.aguardandoUserId], references: [users.id] }),
  anexos: many(demandaAnexos),
  comentarios: many(demandaComentarios),
  checklist: many(demandaChecklist),
  participantes: many(demandaParticipantes),
}))

export const demandaAnexosRelations = relations(demandaAnexos, ({ one }) => ({
  demanda: one(demandas, { fields: [demandaAnexos.demandaId], references: [demandas.id] }),
  enviadoPor: one(users, { fields: [demandaAnexos.enviadoPorId], references: [users.id] }),
}))

export const demandaComentariosRelations = relations(demandaComentarios, ({ one }) => ({
  demanda: one(demandas, { fields: [demandaComentarios.demandaId], references: [demandas.id] }),
  user: one(users, { fields: [demandaComentarios.userId], references: [users.id] }),
}))

// Boletos em aberto (planilha do Financeiro) — sempre de um cliente já
// cadastrado, sem empresaId próprio (isolamento vem do join em
// clientes.empresaId, mesmo padrão do resto do schema). `valorAtual` some
// do `valorOriginal` quando o admin renegocia (registra em boletoAlteracoes,
// não sobrescreve sem rastro); `status` só muda por ação explícita —
// "vencido" é calculado na hora (vencimento passado + não pago), nunca
// gravado, pra não depender de um job rodando toda noite.
export const boletos = sqliteTable('boletos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id),
  numeroBoleto: text('numero_boleto'),
  valorOriginal: real('valor_original').notNull(),
  valorAtual: real('valor_atual').notNull(),
  vencimento: text('vencimento').notNull(),
  status: text('status', { enum: ['em_aberto', 'renegociado', 'pago'] }).notNull().default('em_aberto'),
  observacoes: text('observacoes'),
  criadoPorId: integer('criado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Histórico de alteração de cada boleto (valor, vencimento, status) — pedido
// explícito do João ("alteração de boletos/renegociação/alteração de
// valor"), guarda de/para pra saber o que mudou, quando e quem mudou.
export const boletoAlteracoes = sqliteTable('boleto_alteracoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  boletoId: integer('boleto_id').notNull().references(() => boletos.id, { onDelete: 'cascade' }),
  tipo: text('tipo', { enum: ['criacao', 'valor', 'vencimento', 'status'] }).notNull(),
  valorAnterior: text('valor_anterior'),
  valorNovo: text('valor_novo'),
  observacao: text('observacao'),
  alteradoPorId: integer('alterado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Fila de pedidos de alteração de boleto (mudar vencimento/valor/cancelar) —
// cliente ou vendedor pede, fica registrado aqui como uma planilha e o
// Financeiro acompanha até executar (diferente de `boletoAlteracoes`, que é
// o histórico do que já foi de fato alterado num boleto específico). Pedido
// do João, 2026-09-01: virou uma planilha de verdade — número do boleto,
// valor e tipo de alteração pedida, com data de criação e data em que a
// troca foi efetivamente feita. `criadoPorId` é quem lançou o pedido
// (normalmente o vendedor, mostrado como "Vendedor" na tela).
export const boletoPedidosAlteracao = sqliteTable('boleto_pedidos_alteracao', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id),
  numeroBoleto: text('numero_boleto'),
  valor: real('valor'),
  tipoAlteracao: text('tipo_alteracao', { enum: ['data', 'valor', 'cancelamento'] }).notNull(),
  descricao: text('descricao'),
  dataTroca: text('data_troca'),
  status: text('status', { enum: ['lancado', 'em_execucao', 'concluido'] }).notNull().default('lancado'),
  criadoPorId: integer('criado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Negociações/cobrança (Financeiro) — 3 planilhas separadas, pedido do
// João: log do dia a dia (sem fase, é só histórico de contato), Cartório
// (pra lembrar de cobrar de novo quando o cliente "voltar") e RC (clientes
// mandados pra assessoria de cobrança terceirizada, até fechar acordo ou
// não). Todas cliente-scoped sem empresaId próprio, mesmo padrão de boletos.
export const cobrancasRegistro = sqliteTable('cobrancas_registro', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id),
  canal: text('canal', { enum: ['whatsapp', 'ligacao', 'email'] }).notNull(),
  retornoCliente: text('retorno_cliente').notNull(),
  // Valor/vencimento da cobrança em si — antes só existia o log de contato,
  // sem nenhum dado de quanto/quando, então não dava pra gerar relatório
  // nenhum por data nem saber se o cliente pagou. `status` fecha o ciclo:
  // pendente → pago, ou pendente → cartorio/rc (que também cria a linha
  // correspondente em clientesCartorio/clientesRc — ver `cobrancaMarcarStatus`).
  valor: real('valor'),
  dataVencimento: text('data_vencimento'),
  status: text('status', { enum: ['pendente', 'pago', 'cartorio', 'rc'] }).notNull().default('pendente'),
  // Régua de cobrança (pedido do João, 2026-10-28): em quais dos 5 dias
  // úteis depois do vencimento o cliente foi cobrado — lista "1,3,4".
  // No 6º dia útil, ainda pendente, vai sozinha pro Cartório e grava
  // `cartorioAutoEm` (pra não mandar de novo se alguém voltar pra pendente).
  diasCobrados: text('dias_cobrados'),
  cartorioAutoEm: text('cartorio_auto_em'),
  registradoPorId: integer('registrado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const clientesCartorio = sqliteTable('clientes_cartorio', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id),
  valor: real('valor'),
  enviadoEm: text('enviado_em').notNull(),
  // 'avisado' = cliente já foi avisado de que o título foi pro cartório.
  status: text('status', { enum: ['aguardando', 'avisado', 'voltou_cobrar', 'cobranca_feita'] }).notNull().default('aguardando'),
  // Cobrança de origem (Cobrança do dia → Cartório, manual ou automático).
  cobrancaId: integer('cobranca_id'),
  observacoes: text('observacoes'),
  criadoPorId: integer('criado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const clientesRc = sqliteTable('clientes_rc', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id),
  valor: real('valor'),
  enviadoEm: text('enviado_em').notNull(),
  status: text('status', { enum: ['em_negociacao', 'acordo_fechado', 'nao_fechou'] }).notNull().default('em_negociacao'),
  // Quantidade de parcelas do acordo fechado com a RC — só um número (não
  // um cronograma linha-a-linha tipo Boletos). Nulo até o acordo definir
  // quantas parcelas, editável a qualquer momento. Pedido do João, 2026-09-25.
  parcelas: integer('parcelas'),
  observacoes: text('observacoes'),
  criadoPorId: integer('criado_por_id').notNull().references(() => users.id),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const boletosRelations = relations(boletos, ({ one, many }) => ({
  cliente: one(clientes, { fields: [boletos.clienteId], references: [clientes.id] }),
  criadoPor: one(users, { fields: [boletos.criadoPorId], references: [users.id] }),
  alteracoes: many(boletoAlteracoes),
}))

export const boletoAlteracoesRelations = relations(boletoAlteracoes, ({ one }) => ({
  boleto: one(boletos, { fields: [boletoAlteracoes.boletoId], references: [boletos.id] }),
  alteradoPor: one(users, { fields: [boletoAlteracoes.alteradoPorId], references: [users.id] }),
}))

export const boletoPedidosAlteracaoRelations = relations(boletoPedidosAlteracao, ({ one }) => ({
  cliente: one(clientes, { fields: [boletoPedidosAlteracao.clienteId], references: [clientes.id] }),
  criadoPor: one(users, { fields: [boletoPedidosAlteracao.criadoPorId], references: [users.id] }),
}))

export const cobrancasRegistroRelations = relations(cobrancasRegistro, ({ one }) => ({
  cliente: one(clientes, { fields: [cobrancasRegistro.clienteId], references: [clientes.id] }),
  registradoPor: one(users, { fields: [cobrancasRegistro.registradoPorId], references: [users.id] }),
}))

export const clientesCartorioRelations = relations(clientesCartorio, ({ one }) => ({
  cliente: one(clientes, { fields: [clientesCartorio.clienteId], references: [clientes.id] }),
  criadoPor: one(users, { fields: [clientesCartorio.criadoPorId], references: [users.id] }),
}))

export const clientesRcRelations = relations(clientesRc, ({ one }) => ({
  cliente: one(clientes, { fields: [clientesRc.clienteId], references: [clientes.id] }),
  criadoPor: one(users, { fields: [clientesRc.criadoPorId], references: [users.id] }),
}))

// Caixa da empresa (entradas/saídas de dinheiro, registro manual do
// admin) — pedido do João pra Compretec Loja Física acompanhar movimento
// de caixa mês a mês, mas escopado por empresaId igual o resto do app
// (não é exclusivo dela). `data` é a data do movimento em si (o admin pode
// lançar retroativo), não necessariamente hoje — por isso fica separada
// de `createdAt`.
export const caixaMovimentacoes = sqliteTable('caixa_movimentacoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  tipo: text('tipo', { enum: ['entrada', 'saida'] }).notNull(),
  valor: real('valor').notNull(),
  data: text('data').notNull(),
  descricao: text('descricao'),
  // Preenchido só quando a entrada nasceu sozinha de uma venda de balcão
  // (Compretec Loja Física, `vendas.registrarVendaRapida`) — nunca setado em
  // lançamento manual. Serve pra saber a origem e não deixar cair pro null
  // "sem querer" se a venda for excluída de verdade um dia.
  origemVendaId: integer('origem_venda_id').references(() => vendas.id, { onDelete: 'set null' }),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Setor Compras — controle de invoices de importação (container) das 3
// empresas que importam (Odin Tubos, Odin Compressores, Joitec). Sem
// `empresaId`/escopo de tenant de propósito: é um setor único do Grupo
// Odin, compartilhado — qualquer admin, de qualquer empresa ativa, vê e
// edita a mesma lista (a coluna `empresa` já diz de qual das 3 é cada
// invoice). Alimenta a segunda página do Painel Financeiro (TV).
export const comprasInvoices = sqliteTable('compras_invoices', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresa: text('empresa', { enum: ['odin-tubos', 'odin-compressores', 'joitec'] }).notNull(),
  numeroInvoice: text('numero_invoice').notNull(),
  fornecedor: text('fornecedor'),
  status: text('status', { enum: ['em_producao', 'embarcado', 'a_caminho', 'chegou'] }).notNull().default('em_producao'),
  dataEmbarque: text('data_embarque'),
  dataChegada: text('data_chegada'),
  // Regra de negócio: o dólar só é exibido no painel depois que a invoice
  // está paga — por isso fica um campo separado do "pago", nunca inferido
  // (evita mostrar R$ 0,00 pra invoice ainda não paga).
  invoicePaga: integer('invoice_paga', { mode: 'boolean' }).notNull().default(false),
  valorDolar: real('valor_dolar'),
  valorInvoiceReais: real('valor_invoice_reais'),
  numeroContainer: text('numero_container'),
  navio: text('navio'),
  portoOrigem: text('porto_origem'),
  portoDestino: text('porto_destino'),
  observacoes: text('observacoes'),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Compras nacionais — aba separada de `comprasInvoices` (que é só pra
// importação/container). Toda solicitação nasce em "aguardando_aprovacao"
// e precisa passar pelo diretor de compras (aprovar/recusar) antes de
// virar uma compra em andamento de verdade.
export const comprasNacionais = sqliteTable('compras_nacionais', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  fornecedor: text('fornecedor').notNull(),
  produtos: text('produtos').notNull(),
  valorTotal: real('valor_total').notNull(),
  status: text('status', {
    enum: ['aguardando_aprovacao', 'a_caminho', 'chegou', 'entrada_nota', 'recusado'],
  })
    .notNull()
    .default('aguardando_aprovacao'),
  dataPrevistaChegada: text('data_prevista_chegada'),
  observacoes: text('observacoes'),
  solicitadoPor: integer('solicitado_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoEm: text('aprovado_em'),
  motivoRecusa: text('motivo_recusa'),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Módulo de RH — vagas publicadas pros sites do grupo (Trabalhe Conosco) e os
// candidatos que se aplicam. Portado do sistema separado CRM-GRUPO-ODIN
// (crm-odin.duckdns.org) pra dentro do CRM principal.
export const jobPostings = sqliteTable('job_postings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description').notNull(),
  benefits: text('benefits'),
  requirements: text('requirements'),
  city: text('city'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const candidates = sqliteTable(
  'candidates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    jobPostingId: integer('job_posting_id').notNull().references(() => jobPostings.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    message: text('message'),
    resumeFilename: text('resume_filename'),
    resumeOriginalName: text('resume_original_name'),
    status: text('status', {
      enum: ['novo', 'em_analise', 'entrevista', 'aprovado', 'reprovado'],
    })
      .notNull()
      .default('novo'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    jobIdx: index('idx_candidates_job').on(t.jobPostingId),
  })
)

// Mensagens automáticas de WhatsApp usadas pelo RH ao abordar candidatos —
// nome diferente de messageTemplates (que é do time de vendas) de propósito.
export const candidateMessageTemplates = sqliteTable('candidate_message_templates', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  whatsappText: text('whatsapp_text').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const jobPostingsRelations = relations(jobPostings, ({ one, many }) => ({
  empresa: one(empresas, { fields: [jobPostings.empresaId], references: [empresas.id] }),
  candidates: many(candidates),
}))

export const candidatesRelations = relations(candidates, ({ one }) => ({
  empresa: one(empresas, { fields: [candidates.empresaId], references: [empresas.id] }),
  jobPosting: one(jobPostings, { fields: [candidates.jobPostingId], references: [jobPostings.id] }),
}))

export const candidateMessageTemplatesRelations = relations(candidateMessageTemplates, ({ one }) => ({
  empresa: one(empresas, { fields: [candidateMessageTemplates.empresaId], references: [empresas.id] }),
}))

// Módulo de Leads — leads de venda captados nos sites do grupo (formulário,
// download de ebook, etc.), com distribuição automática por rodízio
// (região/DDD → vendedor). Portado do sistema separado CRM-GRUPO-ODIN
// (crm-odin.duckdns.org/admin/leads) pra dentro do CRM principal — fase 1
// (núcleo: lista/Kanban/ficha/etapas/notas/anexos/fila de desqualificado +
// rodízio na criação; SLA/alertas automáticos/relatórios ficam pra depois,
// ver server/src/lib/scheduler.ts do sistema antigo pro que falta portar).
// Nomes de campo em inglês de propósito, espelhando o sistema de origem —
// mesma escolha já feita no módulo de RH acima.
export const leadRegions = sqliteTable('lead_regions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const leadDdds = sqliteTable(
  'lead_ddds',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    ddd: integer('ddd').notNull(),
    regionId: integer('region_id').notNull().references(() => leadRegions.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    empresaDdd: unique().on(t.empresaId, t.ddd),
  })
)

// Quais vendedores atendem cada região — a lista que o rodízio percorre.
export const leadRegionVendedores = sqliteTable('lead_region_vendedores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  regionId: integer('region_id').notNull().references(() => leadRegions.id, { onDelete: 'cascade' }),
  vendorId: integer('vendor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Cursor do rodízio — 1 linha por região, `nextIndex` é um contador que só
// cresce (o índice real na lista de vendedores ativos é `nextIndex %
// quantidade`), ver server/src/lib/leadsRoundRobin.ts.
export const leadRoundRobinState = sqliteTable('lead_round_robin_state', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  regionId: integer('region_id').notNull().unique().references(() => leadRegions.id, { onDelete: 'cascade' }),
  nextIndex: integer('next_index').notNull().default(0),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const leadCampaigns = sqliteTable('lead_campaigns', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  channel: text('channel', {
    enum: ['facebook', 'instagram', 'google', 'whatsapp', 'site', 'indicacao', 'outro'],
  }).notNull().default('outro'),
  description: text('description'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const leads = sqliteTable(
  'leads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Nulo só pra lead que veio de e-mail marketing (Brevo) sem telefone
    // extraível — todo outro fluxo de criação continua exigindo os dois (ver
    // leads.create). Sem ddd não dá pra rodízio por região (getVendorByDDD),
    // então esse lead nasce sem vendedor até alguém completar o telefone.
    phone: text('phone'),
    ddd: integer('ddd'),
    email: text('email'),
    company: text('company'),
    city: text('city'),
    segment: text('segment', {
      enum: ['assistente_tecnico', 'instalador', 'revendedor_lojista', 'outros'],
    }).default('outros'),
    status: text('status', {
      enum: ['novo', 'novo_consumidor_final', 'abordagem', 'qualificado', 'repasse_comercial', 'em_negociacao', 'ganho', 'perdido', 'desqualificado', 'consumidor_final'],
    }).notNull().default('novo'),
    vendorId: integer('vendor_id').references(() => users.id, { onDelete: 'set null' }),
    // Etapa "Repasse Comercial" (só Odin Compressores, pedido do João
    // 2026-11-11): o lead é encaminhado a um vendedor EXTERNO pra visita/
    // negociação com divisão de comissão. O dono do lead (vendorId) continua
    // sendo o interno; aqui fica só pra qual externo foi e quando — substitui
    // a folha de papel "Visitas Leads" por vendedor. Fica gravado mesmo se o
    // lead avançar (pra saber quem divide a comissão).
    repasseVendedorId: integer('repasse_vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    repasseEm: text('repasse_em'),
    regionId: integer('region_id').references(() => leadRegions.id, { onDelete: 'set null' }),
    campaignId: integer('campaign_id').references(() => leadCampaigns.id, { onDelete: 'set null' }),
    source: text('source'),
    observations: text('observations'),
    nextContactAt: text('next_contact_at'),
    followUpCount: integer('follow_up_count').notNull().default(0),
    requiresAttachment: integer('requires_attachment', { mode: 'boolean' }).notNull().default(false),
    statusChangedAt: text('status_changed_at'),
    // Campos de SLA/automação — só escritos hoje pelas ações manuais do
    // núcleo (changeStatus/addContactAttempt zeram/atualizam). O motor que os
    // preenche sozinho (scheduler.ts do sistema antigo) ainda não foi
    // portado — ver plano da migração — mantidos aqui pra já bater 1:1 com
    // os dados históricos migrados e não exigir 2ª migração de schema depois.
    idleAlertSentAt: text('idle_alert_sent_at'),
    autoReassignedAt: text('auto_reassigned_at'),
    lastContactAt: text('last_contact_at'),
    attemptCount: integer('attempt_count'),
    slaStatus: text('sla_status', { enum: ['em_risco', 'critico'] }),
    abordagem4hAlertSentAt: text('abordagem_4h_alert_sent_at'),
    lastContactStaleAlertSentAt: text('last_contact_stale_alert_sent_at'),
    codSap: text('cod_sap'),
    orderValue: real('order_value'),
    finalOrderValue: real('final_order_value'),
    paymentMethod: text('payment_method', { enum: ['avista', 'boleto', 'boleto_entrada', 'cartao_credito'] }),
    lossReason: text('loss_reason'),
    disqualifyReason: text('disqualify_reason'),
    finalConsumerReason: text('final_consumer_reason'),
    negotiationTag: text('negotiation_tag', { enum: ['vermelho', 'amarelo'] }),
    // Etiquetas de linha de produto — pedido do João, 2026-09-17: só Odin
    // Tubos e Conexões usa (etapa "Qualificado" em diante), pra marcar leads
    // de PPR Verde/outras linhas fora do catálogo normal e conseguir tirar
    // relatório disso depois (ver leadsRelatorios.reportGeral). Booleanos em
    // vez de enum único porque um lead pode ter as duas ao mesmo tempo.
    tagPprVerde: integer('tag_ppr_verde', { mode: 'boolean' }).notNull().default(false),
    tagOutrasLinhas: integer('tag_outras_linhas', { mode: 'boolean' }).notNull().default(false),
    // Preenchido quando um lead "Ganho" é transferido pra frente — Carteira
    // (Joitec/Odin Tubos, cadastro completo de cliente) ou Propostas (Odin
    // Compressores, que não usa Carteira e segue o funil normal de
    // propostas). Só um dos dois é preenchido, nunca os dois; nenhum é
    // preenchido pra quem nunca transferiu. Ver leads.transferirParaCarteira/
    // transferirParaPropostas.
    convertidoParaClienteId: integer('convertido_para_cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    convertidoParaPropostaId: integer('convertido_para_proposta_id').references(() => propostas.id, { onDelete: 'set null' }),
    // Id numérico do lead no sistema antigo — só pra rastreabilidade e pra
    // permitir rodar o script de migração de novo sem duplicar (ver
    // server/scripts/migrar-leads-crm-marketing.ts). Nulo pra lead criado
    // direto aqui.
    origemLeadId: integer('origem_lead_id'),
    // Lead vindo da automação de Instagram (ver instagramLeads.ts) — nasce
    // sem telefone/DDD (mesmo padrão do lead de e-mail marketing/Brevo:
    // `vendorId`/`regionId` ficam null até alguém completar o telefone e
    // atribuir na mão, já que não dá pra rodízio por DDD sem telefone).
    // `source` guarda 'instagram_comment_keyword' ou 'instagram_first_dm'
    // (mesmo campo livre já usado por brevo_* — ver leadsBrevo.ts). Pedido
    // do João, 2026-09-21.
    igUserId: text('ig_user_id'),
    igUsername: text('ig_username'),
    igTriggerText: text('ig_trigger_text'),
    // Lead do formulário da Meta (Instant Forms) — o Apps Script da planilha
    // manda tudo que a pessoa respondeu + de qual campanha/conjunto/anúncio/
    // formulário/plataforma veio. JSON: { campanha, conjunto, anuncio,
    // formulario, plataforma, preenchidoEm, respostas: { pergunta: resposta } }.
    // `compressorAtual` é a resposta de "qual compressor possui atualmente?"
    // tirada dali pra aparecer em destaque. `dadosReceita` = consulta do CNPJ
    // na Receita (BrasilAPI) feita sozinha quando o lead informa CNPJ.
    // Pedido do João, 2026-10-27.
    metaDados: text('meta_dados'),
    cnpj: text('cnpj'),
    dadosReceita: text('dados_receita'),
    compressorAtual: text('compressor_atual'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
    assignedAt: text('assigned_at'),
    deletedAt: text('deleted_at'),
    deletedBy: integer('deleted_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => ({
    origemIdx: unique().on(t.empresaId, t.origemLeadId),
    emailIdx: index('leads_email_idx').on(t.email),
    igUserIdx: index('leads_ig_user_idx').on(t.empresaId, t.igUserId),
  })
)

// Eventos de e-mail marketing (Brevo, por enquanto) — um por recebido via
// webhook (server/src/routes/brevo.ts). 'aberto' só vira histórico (nunca
// cria lead sozinho, sinal fraco demais); 'clicado'/'resposta' entram na
// fila de "Respostas sem vínculo" quando não batem com nenhum lead pelo
// e-mail (ver leadsBrevo.ts) — resposta com telefone reconhecível no texto
// cria o lead na hora, sem passar pela fila.
export const emailMarketingEventos = sqliteTable('email_marketing_eventos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  origem: text('origem', { enum: ['brevo'] }).notNull().default('brevo'),
  tipo: text('tipo', {
    enum: ['entregue', 'aberto', 'clicado', 'resposta', 'rejeitado', 'spam', 'descadastrado', 'bloqueado'],
  }).notNull(),
  email: text('email').notNull(),
  nomeCampanha: text('nome_campanha'),
  assunto: text('assunto'),
  url: text('url'), // só em 'clicado'
  motivo: text('motivo'), // só em 'rejeitado'/'bloqueado'
  conteudo: text('conteudo'), // corpo da resposta, só em 'resposta'
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
  leadCriadoAutomaticamente: integer('lead_criado_automaticamente', { mode: 'boolean' }).notNull().default(false),
  payloadBruto: text('payload_bruto'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const leadNotes = sqliteTable('lead_notes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type', { enum: ['nota', 'followup', 'lembrete'] }).notNull().default('nota'),
  content: text('content').notNull(),
  nextContactAt: text('next_contact_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Metadados do anexo — o arquivo em si fica em server/uploads/, igual ao
// resto do CRM (`filename` é o nome em disco, `originalName` o nome que o
// usuário enviou).
export const leadAttachments = sqliteTable('lead_attachments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  originalName: text('original_name').notNull(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Trilha de auditoria do lead (mudança de etapa, transferência,
// reatribuição automática, exclusão...). `action` é texto livre — valores
// usados pelo router: criado, status_alterado, reaberto_desqualificado,
// desqualificacao_aprovada, tentativa_contato, transferido, excluido,
// reatribuicao_automatica.
export const leadHistory = sqliteTable('lead_history', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  fromVendorId: integer('from_vendor_id').references(() => users.id, { onDelete: 'set null' }),
  toVendorId: integer('to_vendor_id').references(() => users.id, { onDelete: 'set null' }),
  details: text('details'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  leadIdx: index('idx_lead_history_lead').on(t.leadId),
}))

// Conversa do WhatsApp da empresa capturada pelo CRM (Fase 1, pedido do João
// 2026-11-25): toda mensagem recebida/enviada no número conectado em
// "WhatsApp → captura de leads" vira linha aqui, ligada ao lead. Só leitura —
// o CRM não manda nada por essa sessão. wa_message_id é único por empresa
// (reconexão do WhatsApp reenvia eventos). lead_id nulo = mensagem que a
// empresa mandou para um número que ainda não é lead (liga depois, pelo jid).
export const leadWhatsappMensagens = sqliteTable('lead_whatsapp_mensagens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'cascade' }),
  // Número que já é cliente da carteira: não vira lead, a conversa fica no cliente.
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  waMessageId: text('wa_message_id').notNull(),
  jid: text('jid').notNull(),
  telefone: text('telefone'),
  direcao: text('direcao', { enum: ['recebida', 'enviada'] }).notNull(),
  tipo: text('tipo').notNull().default('texto'),
  texto: text('texto').notNull().default(''),
  pushName: text('push_name'),
  enviadaEm: text('enviada_em').notNull(),
  // Vendedor dono do cliente abriu o card e viu a mensagem (selo "nova" some).
  vistaEm: text('vista_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  msgUnica: uniqueIndex('uq_lead_wa_msg').on(t.empresaId, t.waMessageId),
  leadIdx: index('idx_lead_wa_msg_lead').on(t.leadId, t.enviadaEm),
  jidIdx: index('idx_lead_wa_msg_jid').on(t.empresaId, t.jid),
  clienteIdx: index('idx_lead_wa_msg_cliente').on(t.clienteId, t.enviadaEm),
  naoVistaIdx: index('idx_lead_wa_msg_nao_vista').on(t.empresaId, t.clienteId, t.vistaEm),
}))

export const leadContactAttempts = sqliteTable('lead_contact_attempts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  channel: text('channel', { enum: ['ligacao', 'whatsapp', 'email'] }).notNull(),
  // Null = pendente (mesmo esquema da Carteira: clicar em Ligar/WhatsApp já
  // abre o app e registra a tentativa como pendente; só vira 'confirmado'
  // quando o vendedor volta e confirma que ligou/mandou de verdade — só aí
  // conta pra métrica de "tempo até 1º contato" e pro attemptCount do lead.
  // Pedido do João, 2026-09-02. As demais opções continuam existindo pro
  // registro manual completo (LeadContactAttemptForm), que já grava com
  // resultado certo na hora, sem passar pelo pendente.
  result: text('result', {
    enum: ['confirmado', 'sem_resposta', 'nao_atendeu', 'reagendou', 'recusou', 'avancou'],
  }),
  nextActionAt: text('next_action_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  leadIdx: index('idx_lead_contact_attempts_lead').on(t.leadId),
}))

// Visitante do site (identificado por um uid gerado no navegador,
// localStorage) — alimenta a timeline "veio do site" na ficha do lead. A
// captação ao vivo (tracker.js nos sites) continua apontando pro sistema
// antigo por enquanto (ver plano da migração) — estas tabelas guardam só o
// histórico já migrado.
export const leadTrackingVisitors = sqliteTable(
  'lead_tracking_visitors',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    visitorUid: text('visitor_uid').notNull(),
    firstSeenAt: text('first_seen_at').notNull().default(sql`(datetime('now'))`),
    lastSeenAt: text('last_seen_at').notNull().default(sql`(datetime('now'))`),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
  },
  (t) => ({
    empresaVisitorUid: unique().on(t.empresaId, t.visitorUid),
    leadIdx: index('idx_lead_tracking_visitors_lead').on(t.leadId),
  })
)

export const leadTrackingEvents = sqliteTable(
  'lead_tracking_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    visitorId: integer('visitor_id').notNull().references(() => leadTrackingVisitors.id, { onDelete: 'cascade' }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    eventType: text('event_type', {
      enum: ['page_view', 'click', 'form_submit', 'ebook_download', 'blog_signup'],
    }).notNull(),
    pageUrl: text('page_url'),
    pageTitle: text('page_title'),
    metadata: text('metadata'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    visitorIdx: index('idx_lead_tracking_events_visitor').on(t.visitorId),
    empresaTypeIdx: index('idx_lead_tracking_events_empresa_type').on(t.empresaId, t.eventType),
  })
)

export const leadRegionsRelations = relations(leadRegions, ({ one, many }) => ({
  empresa: one(empresas, { fields: [leadRegions.empresaId], references: [empresas.id] }),
  ddds: many(leadDdds),
  vendedores: many(leadRegionVendedores),
}))

export const leadDddsRelations = relations(leadDdds, ({ one }) => ({
  empresa: one(empresas, { fields: [leadDdds.empresaId], references: [empresas.id] }),
  region: one(leadRegions, { fields: [leadDdds.regionId], references: [leadRegions.id] }),
}))

export const leadRegionVendedoresRelations = relations(leadRegionVendedores, ({ one }) => ({
  region: one(leadRegions, { fields: [leadRegionVendedores.regionId], references: [leadRegions.id] }),
  vendor: one(users, { fields: [leadRegionVendedores.vendorId], references: [users.id] }),
}))

export const leadRoundRobinStateRelations = relations(leadRoundRobinState, ({ one }) => ({
  region: one(leadRegions, { fields: [leadRoundRobinState.regionId], references: [leadRegions.id] }),
}))

export const leadCampaignsRelations = relations(leadCampaigns, ({ one }) => ({
  empresa: one(empresas, { fields: [leadCampaigns.empresaId], references: [empresas.id] }),
}))

export const leadsRelations = relations(leads, ({ one, many }) => ({
  empresa: one(empresas, { fields: [leads.empresaId], references: [empresas.id] }),
  vendor: one(users, { fields: [leads.vendorId], references: [users.id] }),
  repasseVendedor: one(users, { fields: [leads.repasseVendedorId], references: [users.id] }),
  region: one(leadRegions, { fields: [leads.regionId], references: [leadRegions.id] }),
  campaign: one(leadCampaigns, { fields: [leads.campaignId], references: [leadCampaigns.id] }),
  convertidoParaCliente: one(clientes, { fields: [leads.convertidoParaClienteId], references: [clientes.id] }),
  convertidoParaProposta: one(propostas, { fields: [leads.convertidoParaPropostaId], references: [propostas.id] }),
  notes: many(leadNotes),
  attachments: many(leadAttachments),
  history: many(leadHistory),
  contactAttempts: many(leadContactAttempts),
  trackingVisitors: many(leadTrackingVisitors),
  emailMarketingEventos: many(emailMarketingEventos),
}))

export const leadNotesRelations = relations(leadNotes, ({ one }) => ({
  lead: one(leads, { fields: [leadNotes.leadId], references: [leads.id] }),
  user: one(users, { fields: [leadNotes.userId], references: [users.id] }),
}))

export const emailMarketingEventosRelations = relations(emailMarketingEventos, ({ one }) => ({
  empresa: one(empresas, { fields: [emailMarketingEventos.empresaId], references: [empresas.id] }),
  lead: one(leads, { fields: [emailMarketingEventos.leadId], references: [leads.id] }),
}))

export const leadAttachmentsRelations = relations(leadAttachments, ({ one }) => ({
  lead: one(leads, { fields: [leadAttachments.leadId], references: [leads.id] }),
  user: one(users, { fields: [leadAttachments.userId], references: [users.id] }),
}))

export const leadHistoryRelations = relations(leadHistory, ({ one }) => ({
  empresa: one(empresas, { fields: [leadHistory.empresaId], references: [empresas.id] }),
  lead: one(leads, { fields: [leadHistory.leadId], references: [leads.id] }),
  user: one(users, { fields: [leadHistory.userId], references: [users.id] }),
}))

export const leadContactAttemptsRelations = relations(leadContactAttempts, ({ one }) => ({
  lead: one(leads, { fields: [leadContactAttempts.leadId], references: [leads.id] }),
  user: one(users, { fields: [leadContactAttempts.userId], references: [users.id] }),
}))

export const leadTrackingVisitorsRelations = relations(leadTrackingVisitors, ({ one, many }) => ({
  empresa: one(empresas, { fields: [leadTrackingVisitors.empresaId], references: [empresas.id] }),
  lead: one(leads, { fields: [leadTrackingVisitors.leadId], references: [leads.id] }),
  events: many(leadTrackingEvents),
}))

export const leadTrackingEventsRelations = relations(leadTrackingEvents, ({ one }) => ({
  visitor: one(leadTrackingVisitors, { fields: [leadTrackingEvents.visitorId], references: [leadTrackingVisitors.id] }),
  empresa: one(empresas, { fields: [leadTrackingEvents.empresaId], references: [empresas.id] }),
}))

// Permissões por item de menu, por admin — presença de uma linha
// (userId, feature) = acesso liberado. superAdmin nunca precisa de linhas
// aqui (sempre vê tudo, ver `superAdmin` na tabela users). `feature` é uma
// das chaves fixas de ADMIN_LINKS no Sidebar do client.
export const permissoesAdmin = sqliteTable(
  'permissoes_admin',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    usuarioFeature: unique().on(t.userId, t.feature),
  })
)

export const permissoesAdminRelations = relations(permissoesAdmin, ({ one }) => ({
  user: one(users, { fields: [permissoesAdmin.userId], references: [users.id] }),
}))

// Empresas extras liberadas pra um admin comum acessar sem precisar de uma
// conta separada em cada uma — presença de (userId, empresaId) = pode trocar
// pra aquela empresa pelo mesmo seletor que o superAdmin já usa (ver
// resolverEmpresaId em server/src/index.ts e o seletor em Sidebar.tsx).
// superAdmin nunca precisa de linhas aqui (já acessa qualquer empresa).
export const adminEmpresasExtras = sqliteTable(
  'admin_empresas_extras',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    usuarioEmpresa: unique().on(t.userId, t.empresaId),
  })
)

export const adminEmpresasExtrasRelations = relations(adminEmpresasExtras, ({ one }) => ({
  user: one(users, { fields: [adminEmpresasExtras.userId], references: [users.id] }),
  empresa: one(empresas, { fields: [adminEmpresasExtras.empresaId], references: [empresas.id] }),
}))

export const messageTemplates = sqliteTable('message_templates', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  label: text('label').notNull(),
  whatsappText: text('whatsapp_text').notNull(),
  emailSubject: text('email_subject').notNull(),
  emailBody: text('email_body').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// ─────────────────────────────────────────────────────────────────────────
// Devolução (portado do sistema separado "Controle de Devoluções — Grupo
// Odin", controle-devolucao.duckdns.org — Postgres próprio, RBAC próprio).
// Aqui não recria login/empresa próprios: usuário é `users` normal (o papel
// dentro do módulo — gestor padrão, gestor de estoque, admin de empresa,
// poder de excluir chamado, poder de finalizar fora de ordem — vira feature
// em `permissoesAdmin`, mesmo mecanismo do resto do CRM) e empresa é
// `empresas` normal (mapeamento com as 4 empresas do sistema original:
// joitec→1, odin-tubos→2, odin-compressores→4, compretec→7 "Loja Física").
// IDs viram autoincrement (era uuid no Postgres original) — a migração dos
// dados existentes remapeia os uuids antigos pra esses ids novos.
// ─────────────────────────────────────────────────────────────────────────

export const devolucaoChamados = sqliteTable('devolucao_chamados', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  protocolo: text('protocolo').notNull().unique(),
  status: text('status', {
    enum: [
      'novo',
      'analise',
      // Chamado em que já foi feita a análise, mas o cliente parou de
      // responder — fica parado aqui até voltar a dar retorno (não é
      // terminal, o admin arrasta de volta pra "Em andamento" se o
      // cliente reaparecer). Pedido do João, 2026-10-14.
      'sem_retorno_cliente',
      'em_andamento',
      'nota_fiscal_devolucao',
      'chegada_materiais',
      'preparacao_envio',
      'rastreio_transportadora',
      'finalizado',
    ],
  })
    .notNull()
    .default('novo'),
  // 'preparacao_envio'/'rastreio_transportadora' só existem no fluxo da Odin
  // Compressores (avança sozinho depois da análise, sem arrastar no Kanban).
  origem: text('origem', { enum: ['cliente', 'vendedor'] }).notNull(),
  criadoPorUserId: integer('criado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
  clienteCnpj: text('cliente_cnpj'),
  clienteWhatsapp: text('cliente_whatsapp'),
  clienteEmail: text('cliente_email'),
  clienteCodigo: text('cliente_codigo'),
  clienteNome: text('cliente_nome'),
  // Link opcional pro cadastro de cliente de verdade (carteira ou banco de
  // clientes) — nem todo chamado tem um match (cliente pode não estar
  // cadastrado ainda), por isso nullable. Usado pra puxar o histórico de
  // devoluções anteriores desse mesmo cliente ao abrir um chamado novo
  // (pedido do João, 2026-09-01).
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  numeroNotaFiscal: text('numero_nota_fiscal'),
  numeroNotaFiscalVenda: text('numero_nota_fiscal_venda'),
  numeroPedidoVenda: text('numero_pedido_venda'),
  descricao: text('descricao'),
  observacao: text('observacao'),
  // Nem sempre quem coleta o material devolvido é a mesma transportadora
  // que leva a troca/reparo de volta pro cliente — por isso 2 campos
  // separados (coleta guarda no campo antigo `transportadoraNome`, envio é
  // o novo `transportadoraEnvioNome`), o mesmo espírito do frete em 2
  // momentos logo abaixo.
  transportadoraNome: text('transportadora_nome'),
  dataChegadaPrevista: text('data_chegada_prevista'),
  // Custo do frete pontuado em 2 momentos separados — o de trazer o
  // material devolvido de volta (chegada) costuma ser pago por quem
  // devolveu ou pela transportadora combinada, já o de mandar a troca/
  // reparo de volta pro cliente (envio) é outro frete, outro valor.
  freteChegadaValor: real('frete_chegada_valor'),
  dataSaidaPrevista: text('data_saida_prevista'),
  freteEnvioValor: real('frete_envio_valor'),
  transportadoraEnvioNome: text('transportadora_envio_nome'),
  dataInicioTratamento: text('data_inicio_tratamento'),
  pularNotaFiscalDevolucao: integer('pular_nota_fiscal_devolucao', { mode: 'boolean' }).notNull().default(false),
  origemDemonstracaoId: integer('origem_demonstracao_id').references((): any => devolucaoDemonstracoes.id, { onDelete: 'set null' }),
  fechadoEm: text('fechado_em'),
  // Campos legados (pré ticket_services no sistema original) — não usados
  // por telas novas, mantidos só pra não perder dado de chamados antigos.
  legacyMaquinaNumeroSerie: text('legacy_maquina_numero_serie'),
  legacyMaquinaModelo: text('legacy_maquina_modelo'),
  legacyTecnicoPago: integer('legacy_tecnico_pago', { mode: 'boolean' }),
  legacyTecnicoValorPagamento: real('legacy_tecnico_valor_pagamento'),
  legacyTecnicoDescricaoServico: text('legacy_tecnico_descricao_servico'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoOcorrencias = sqliteTable(
  'devolucao_ocorrencias',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['envio_errado', 'falta_materiais', 'produto_defeito', 'outro'] }).notNull(),
    rotuloCustom: text('rotulo_custom'),
  },
  (t) => ({
    chamadoTipo: unique().on(t.chamadoId, t.tipo),
  })
)

export const devolucaoMateriais = sqliteTable('devolucao_materiais', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
  // Nem sempre o código do item é conhecido na hora de registrar a
  // devolução (pode ser preenchido só a descrição) — nulo é normal aqui.
  codigoItem: text('codigo_item'),
  descricaoItem: text('descricao_item').notNull(),
  quantidade: real('quantidade').notNull().default(1),
  numeroSerie: text('numero_serie'),
  // Quando a ocorrência é "envio errado", o que veio (`descricaoItem` acima)
  // não é o que deveria ter vindo — esses 2 campos guardam qual seria o
  // material certo, preenchidos na abertura ou depois durante a análise.
  codigoItemCorreto: text('codigo_item_correto'),
  descricaoItemCorreto: text('descricao_item_correto'),
  // Quantidade do material CERTO (pode ser diferente da `quantidade`
  // enviada errada ali em cima) — pedido do João, 2026-10-14.
  quantidadeCorreta: real('quantidade_correta'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// URL/nome de arquivo aleatorizados na hora do upload (mesmo motivo do
// sistema original: não deixar o nome do arquivo vazar dado do cliente nem
// virar link adivinhável) — ver rota de upload no router.
export const devolucaoAnexos = sqliteTable('devolucao_anexos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
  contexto: text('contexto', { enum: ['abertura', 'analise', 'mecanica'] }).notNull().default('abertura'),
  urlArquivo: text('url_arquivo').notNull(),
  nomeArquivo: text('nome_arquivo').notNull(),
  tipoArquivo: text('tipo_arquivo'),
  enviadoPorUserId: integer('enviado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoHistoricoStatus = sqliteTable('devolucao_historico_status', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
  statusAnterior: text('status_anterior'),
  statusNovo: text('status_novo').notNull(),
  alteradoPorUserId: integer('alterado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  nota: text('nota'),
  alteradoEm: text('alterado_em').notNull().default(sql`(datetime('now'))`),
})

// who_erred/impacto na comissão nunca podem ser mandados pro front pra quem
// não tem a feature 'devolucoes_ver_comissao' — sanitizar isso é
// responsabilidade do router (ver comentário lá), não desta tabela.
export const devolucaoAnalises = sqliteTable('devolucao_analises', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }).unique(),
  resultado: text('resultado', { enum: ['positivo', 'negativo'] }).notNull(),
  motivoNegativa: text('motivo_negativa'),
  creditoRestante: real('credito_restante'),
  quemErrou: text('quem_errou', { enum: ['cliente', 'estoque', 'transportadora', 'vendedor', 'defeito'] }),
  tipoResolucao: text('tipo_resolucao', {
    enum: ['saldo_credito', 'troca_produto', 'abatimento_boleto', 'dinheiro_volta', 'envio_materiais'],
  }),
  impactaComissao: integer('impacta_comissao', { mode: 'boolean' }).notNull().default(false),
  valorImpactoComissao: real('valor_impacto_comissao'),
  anexoNotaDevolucaoId: integer('anexo_nota_devolucao_id').references(() => devolucaoAnexos.id, { onDelete: 'set null' }),
  analisadoPorUserId: integer('analisado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  analisadoEm: text('analisado_em').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoAnaliseProdutos = sqliteTable('devolucao_analise_produtos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  analiseId: integer('analise_id').notNull().references(() => devolucaoAnalises.id, { onDelete: 'cascade' }),
  codigoProduto: text('codigo_produto'),
  descricaoProduto: text('descricao_produto').notNull(),
  quantidade: real('quantidade').notNull().default(1),
})

// 'recebido'/'manutencao' só existem no fluxo da Odin Compressores.
export const devolucaoMecanicaItens = sqliteTable('devolucao_mecanica_itens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  codigoItem: text('codigo_item'),
  descricaoItem: text('descricao_item').notNull(),
  quantidade: real('quantidade').notNull().default(1),
  status: text('status', {
    enum: ['enviado', 'retornado', 'testado', 'arrumado', 'descarte', 'recebido', 'manutencao'],
  })
    .notNull()
    .default('enviado'),
  enviadoEm: text('enviado_em'),
  retornadoEm: text('retornado_em'),
  testadoEm: text('testado_em'),
  resolvidoEm: text('resolvido_em'),
  atualizadoPorUserId: integer('atualizado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  observacao: text('observacao'),
  descricaoManutencao: text('descricao_manutencao'),
  condicaoRetorno: text('condicao_retorno', { enum: ['novo', 'usado'] }),
  motivoDescarte: text('motivo_descarte'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoMecanicaHistorico = sqliteTable('devolucao_mecanica_historico', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  itemId: integer('item_id').notNull().references(() => devolucaoMecanicaItens.id, { onDelete: 'cascade' }),
  statusAnterior: text('status_anterior'),
  statusNovo: text('status_novo').notNull(),
  alteradoPorUserId: integer('alterado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  alteradoEm: text('alterado_em').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoFeedbacks = sqliteTable('devolucao_feedbacks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
  textoFeedback: text('texto_feedback').notNull(),
  recebidoVia: text('recebido_via').notNull().default('whatsapp'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoAtualizacoes = sqliteTable('devolucao_atualizacoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }),
  autorUserId: integer('autor_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  mensagem: text('mensagem').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoServicos = sqliteTable('devolucao_servicos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chamadoId: integer('chamado_id').notNull().references(() => devolucaoChamados.id, { onDelete: 'cascade' }).unique(),
  teveServico: integer('teve_servico', { mode: 'boolean' }).notNull(),
  valorCobrado: real('valor_cobrado'),
  horasTrabalhadas: real('horas_trabalhadas'),
  executadoPor: text('executado_por'),
  statusPagamento: text('status_pagamento', { enum: ['credito', 'pago'] }),
  valorFinal: real('valor_final'),
  registradoPorUserId: integer('registrado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  registradoEm: text('registrado_em').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoDemonstracoes = sqliteTable('devolucao_demonstracoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  clienteNome: text('cliente_nome').notNull(),
  anexoNotaUrl: text('anexo_nota_url'),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  enviadoEm: text('enviado_em').notNull().default(sql`(date('now'))`),
  retornoPrevistoEm: text('retorno_previsto_em'),
  observacao: text('observacao'),
  status: text('status', { enum: ['ativa', 'retornada', 'convertida_venda', 'devolucao_aberta'] }).notNull().default('ativa'),
  criadoPorUserId: integer('criado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  contagemRenovacao: integer('contagem_renovacao').notNull().default(0),
  numeroNotaVenda: text('numero_nota_venda'),
  chamadoVinculadoId: integer('chamado_vinculado_id').references(() => devolucaoChamados.id, { onDelete: 'set null' }),
  clienteCnpj: text('cliente_cnpj'),
  clienteLocalizacao: text('cliente_localizacao'),
  nomeClienteVenda: text('nome_cliente_venda'),
  dataVenda: text('data_venda'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const devolucaoDemonstracaoItens = sqliteTable('devolucao_demonstracao_itens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  demonstracaoId: integer('demonstracao_id').notNull().references(() => devolucaoDemonstracoes.id, { onDelete: 'cascade' }),
  descricaoProduto: text('descricao_produto').notNull(),
  numeroSerie: text('numero_serie'),
  quantidade: real('quantidade').notNull().default(1),
})

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  clientesCarteira: many(clientes),
  carteiraHistorico: many(carteiraHistorico),
  funis: many(funilMensal),
  contatos: many(registroContato),
  notifications: many(notifications),
  metas: many(metasMensais),
  logsAcesso: many(logAcessoUsuario),
  atividadesDiarias: many(atividadeDiariaUsuario),
  funcaoTemplate: one(funcaoTemplates, { fields: [users.funcaoTemplateId], references: [funcaoTemplates.id] }),
  funcao: one(funcoes, { fields: [users.funcaoId], references: [funcoes.id] }),
}))

export const clientesRelations = relations(clientes, ({ one, many }) => ({
  vendedorAtual: one(users, { fields: [clientes.vendedorAtualId], references: [users.id] }),
  cadastradoPorUser: one(users, { fields: [clientes.cadastradoPor], references: [users.id] }),
  revenda: one(revendas, { fields: [clientes.revendaId], references: [revendas.id] }),
  carteiraHistorico: many(carteiraHistorico),
  funis: many(funilMensal),
  itensPedido: many(itensPedido),
  notifications: many(notifications),
  maquinas: many(maquinasCliente),
  telefonesExtras: many(clienteTelefones),
  emailsExtras: many(clienteEmails),
}))

export const clienteTelefonesRelations = relations(clienteTelefones, ({ one }) => ({
  cliente: one(clientes, { fields: [clienteTelefones.clienteId], references: [clientes.id] }),
}))

export const clienteEmailsRelations = relations(clienteEmails, ({ one }) => ({
  cliente: one(clientes, { fields: [clienteEmails.clienteId], references: [clientes.id] }),
}))

export const maquinasClienteRelations = relations(maquinasCliente, ({ one, many }) => ({
  cliente: one(clientes, { fields: [maquinasCliente.clienteId], references: [clientes.id] }),
  statusManutencao: many(maquinaManutencaoStatus),
}))

export const itensManutencaoRelations = relations(itensManutencao, ({ one, many }) => ({
  empresa: one(empresas, { fields: [itensManutencao.empresaId], references: [empresas.id] }),
  status: many(maquinaManutencaoStatus),
}))

export const maquinaManutencaoStatusRelations = relations(maquinaManutencaoStatus, ({ one }) => ({
  maquina: one(maquinasCliente, { fields: [maquinaManutencaoStatus.maquinaId], references: [maquinasCliente.id] }),
  item: one(itensManutencao, { fields: [maquinaManutencaoStatus.itemId], references: [itensManutencao.id] }),
}))

export const carteiraHistoricoRelations = relations(carteiraHistorico, ({ one }) => ({
  cliente: one(clientes, { fields: [carteiraHistorico.clienteId], references: [clientes.id] }),
  vendedor: one(users, { fields: [carteiraHistorico.vendedorId], references: [users.id] }),
}))

export const prospeccaoRegistrosRelations = relations(prospeccaoRegistros, ({ one }) => ({
  cliente: one(clientes, { fields: [prospeccaoRegistros.clienteId], references: [clientes.id] }),
  registradoPor: one(users, { fields: [prospeccaoRegistros.registradoPorId], references: [users.id] }),
}))

export const funilMensalRelations = relations(funilMensal, ({ one, many }) => ({
  cliente: one(clientes, { fields: [funilMensal.clienteId], references: [clientes.id] }),
  vendedor: one(users, { fields: [funilMensal.vendedorId], references: [users.id] }),
  contatos: many(registroContato),
  vendas: many(vendas),
}))

export const solicitacoesCarteiraRelations = relations(solicitacoesCarteira, ({ one }) => ({
  cliente: one(clientes, { fields: [solicitacoesCarteira.clienteId], references: [clientes.id] }),
  vendedorSolicitante: one(users, { fields: [solicitacoesCarteira.vendedorSolicitanteId], references: [users.id] }),
  vendedorDestino: one(users, { fields: [solicitacoesCarteira.vendedorDestinoId], references: [users.id] }),
  decisor: one(users, { fields: [solicitacoesCarteira.decididoPor], references: [users.id] }),
}))

export const inadimplenciaEmpresasRelations = relations(inadimplenciaEmpresas, ({ one }) => ({
  atualizadoPorUser: one(users, { fields: [inadimplenciaEmpresas.atualizadoPor], references: [users.id] }),
}))

export const caixaMovimentacoesRelations = relations(caixaMovimentacoes, ({ one }) => ({
  criadoPorUser: one(users, { fields: [caixaMovimentacoes.criadoPor], references: [users.id] }),
}))

export const comprasInvoicesRelations = relations(comprasInvoices, ({ one }) => ({
  criadoPorUser: one(users, { fields: [comprasInvoices.criadoPor], references: [users.id] }),
}))

export const comprasNacionaisRelations = relations(comprasNacionais, ({ one }) => ({
  solicitadoPorUser: one(users, { fields: [comprasNacionais.solicitadoPor], references: [users.id] }),
  aprovadoPorUser: one(users, { fields: [comprasNacionais.aprovadoPor], references: [users.id] }),
}))

export const solicitacoesDesignRelations = relations(solicitacoesDesign, ({ one }) => ({
  vendedorSolicitante: one(users, { fields: [solicitacoesDesign.vendedorSolicitanteId], references: [users.id] }),
  decisor: one(users, { fields: [solicitacoesDesign.decididoPor], references: [users.id] }),
}))

export const vendasRelations = relations(vendas, ({ one, many }) => ({
  funil: one(funilMensal, { fields: [vendas.funilMensalId], references: [funilMensal.id] }),
  cliente: one(clientes, { fields: [vendas.clienteId], references: [clientes.id] }),
  vendedor: one(users, { fields: [vendas.vendedorId], references: [users.id] }),
  itensPedido: many(itensPedido),
}))

export const itensPedidoRelations = relations(itensPedido, ({ one }) => ({
  venda: one(vendas, { fields: [itensPedido.vendaId], references: [vendas.id] }),
  cliente: one(clientes, { fields: [itensPedido.clienteId], references: [clientes.id] }),
}))

export const registroContatoRelations = relations(registroContato, ({ one }) => ({
  funil: one(funilMensal, { fields: [registroContato.funilMensalId], references: [funilMensal.id] }),
  vendedor: one(users, { fields: [registroContato.vendedorId], references: [users.id] }),
}))

export const metasMensaisRelations = relations(metasMensais, ({ one }) => ({
  vendedor: one(users, { fields: [metasMensais.vendedorId], references: [users.id] }),
}))

export const notificationsRelations = relations(notifications, ({ one }) => ({
  vendedor: one(users, { fields: [notifications.vendedorId], references: [users.id] }),
  cliente: one(clientes, { fields: [notifications.clienteId], references: [clientes.id] }),
}))

// Salas de reunião do grupo (0204) — reservadas pela agenda, sem choque de horário.
export const salasReuniao = sqliteTable('salas_reuniao', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  local: text('local'),
  capacidade: integer('capacidade'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Convidados de um compromisso (0204). O dono continua sendo
// compromissos.vendedorId; o convidado vê na agenda dele e responde.
export const compromissoParticipantes = sqliteTable(
  'compromisso_participantes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    compromissoId: integer('compromisso_id').notNull().references(() => compromissos.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    resposta: text('resposta', { enum: ['pendente', 'sim', 'nao', 'talvez'] }).notNull().default('pendente'),
    respondidoEm: text('respondido_em'),
    notificado: integer('notificado', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    uq: uniqueIndex('uq_compromisso_participante').on(t.compromissoId, t.userId),
    userIdx: index('idx_compromisso_participantes_user').on(t.userId),
  })
)

export const compromissoParticipantesRelations = relations(compromissoParticipantes, ({ one }) => ({
  compromisso: one(compromissos, { fields: [compromissoParticipantes.compromissoId], references: [compromissos.id] }),
  user: one(users, { fields: [compromissoParticipantes.userId], references: [users.id] }),
}))

export const compromissosRelations = relations(compromissos, ({ one, many }) => ({
  vendedor: one(users, { fields: [compromissos.vendedorId], references: [users.id] }),
  cliente: one(clientes, { fields: [compromissos.clienteId], references: [clientes.id] }),
  sala: one(salasReuniao, { fields: [compromissos.salaId], references: [salasReuniao.id] }),
  participantes: many(compromissoParticipantes),
}))

export const devolucaoChamadosRelations = relations(devolucaoChamados, ({ one, many }) => ({
  empresa: one(empresas, { fields: [devolucaoChamados.empresaId], references: [empresas.id] }),
  criadoPor: one(users, { fields: [devolucaoChamados.criadoPorUserId], references: [users.id] }),
  vendedor: one(users, { fields: [devolucaoChamados.vendedorId], references: [users.id] }),
  cliente: one(clientes, { fields: [devolucaoChamados.clienteId], references: [clientes.id] }),
  origemDemonstracao: one(devolucaoDemonstracoes, {
    fields: [devolucaoChamados.origemDemonstracaoId],
    references: [devolucaoDemonstracoes.id],
  }),
  ocorrencias: many(devolucaoOcorrencias),
  materiais: many(devolucaoMateriais),
  anexos: many(devolucaoAnexos),
  historicoStatus: many(devolucaoHistoricoStatus),
  analise: one(devolucaoAnalises, { fields: [devolucaoChamados.id], references: [devolucaoAnalises.chamadoId] }),
  mecanicaItens: many(devolucaoMecanicaItens),
  feedbacks: many(devolucaoFeedbacks),
  atualizacoes: many(devolucaoAtualizacoes),
  servicos: one(devolucaoServicos, { fields: [devolucaoChamados.id], references: [devolucaoServicos.chamadoId] }),
}))

export const devolucaoOcorrenciasRelations = relations(devolucaoOcorrencias, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoOcorrencias.chamadoId], references: [devolucaoChamados.id] }),
}))

export const devolucaoMateriaisRelations = relations(devolucaoMateriais, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoMateriais.chamadoId], references: [devolucaoChamados.id] }),
}))

export const devolucaoAnexosRelations = relations(devolucaoAnexos, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoAnexos.chamadoId], references: [devolucaoChamados.id] }),
  enviadoPor: one(users, { fields: [devolucaoAnexos.enviadoPorUserId], references: [users.id] }),
}))

export const devolucaoHistoricoStatusRelations = relations(devolucaoHistoricoStatus, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoHistoricoStatus.chamadoId], references: [devolucaoChamados.id] }),
  alteradoPor: one(users, { fields: [devolucaoHistoricoStatus.alteradoPorUserId], references: [users.id] }),
}))

export const devolucaoAnalisesRelations = relations(devolucaoAnalises, ({ one, many }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoAnalises.chamadoId], references: [devolucaoChamados.id] }),
  anexoNotaDevolucao: one(devolucaoAnexos, { fields: [devolucaoAnalises.anexoNotaDevolucaoId], references: [devolucaoAnexos.id] }),
  analisadoPor: one(users, { fields: [devolucaoAnalises.analisadoPorUserId], references: [users.id] }),
  produtos: many(devolucaoAnaliseProdutos),
}))

export const devolucaoAnaliseProdutosRelations = relations(devolucaoAnaliseProdutos, ({ one }) => ({
  analise: one(devolucaoAnalises, { fields: [devolucaoAnaliseProdutos.analiseId], references: [devolucaoAnalises.id] }),
}))

export const devolucaoMecanicaItensRelations = relations(devolucaoMecanicaItens, ({ one, many }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoMecanicaItens.chamadoId], references: [devolucaoChamados.id] }),
  empresa: one(empresas, { fields: [devolucaoMecanicaItens.empresaId], references: [empresas.id] }),
  atualizadoPor: one(users, { fields: [devolucaoMecanicaItens.atualizadoPorUserId], references: [users.id] }),
  historico: many(devolucaoMecanicaHistorico),
}))

export const devolucaoMecanicaHistoricoRelations = relations(devolucaoMecanicaHistorico, ({ one }) => ({
  item: one(devolucaoMecanicaItens, { fields: [devolucaoMecanicaHistorico.itemId], references: [devolucaoMecanicaItens.id] }),
  alteradoPor: one(users, { fields: [devolucaoMecanicaHistorico.alteradoPorUserId], references: [users.id] }),
}))

export const devolucaoFeedbacksRelations = relations(devolucaoFeedbacks, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoFeedbacks.chamadoId], references: [devolucaoChamados.id] }),
}))

export const devolucaoAtualizacoesRelations = relations(devolucaoAtualizacoes, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoAtualizacoes.chamadoId], references: [devolucaoChamados.id] }),
  autor: one(users, { fields: [devolucaoAtualizacoes.autorUserId], references: [users.id] }),
}))

export const devolucaoServicosRelations = relations(devolucaoServicos, ({ one }) => ({
  chamado: one(devolucaoChamados, { fields: [devolucaoServicos.chamadoId], references: [devolucaoChamados.id] }),
  registradoPor: one(users, { fields: [devolucaoServicos.registradoPorUserId], references: [users.id] }),
}))

export const devolucaoDemonstracoesRelations = relations(devolucaoDemonstracoes, ({ one, many }) => ({
  empresa: one(empresas, { fields: [devolucaoDemonstracoes.empresaId], references: [empresas.id] }),
  vendedor: one(users, { fields: [devolucaoDemonstracoes.vendedorId], references: [users.id] }),
  criadoPor: one(users, { fields: [devolucaoDemonstracoes.criadoPorUserId], references: [users.id] }),
  chamadoVinculado: one(devolucaoChamados, { fields: [devolucaoDemonstracoes.chamadoVinculadoId], references: [devolucaoChamados.id] }),
  itens: many(devolucaoDemonstracaoItens),
}))

export const devolucaoDemonstracaoItensRelations = relations(devolucaoDemonstracaoItens, ({ one }) => ({
  demonstracao: one(devolucaoDemonstracoes, {
    fields: [devolucaoDemonstracaoItens.demonstracaoId],
    references: [devolucaoDemonstracoes.id],
  }),
}))

// ── Devolução E-commerce (Compretec E-commerce, marketplaces ML/Shopee/
// TikTok) — registro simples (sem workflow de etapas, diferente do resto de
// Devolução) pedido do João, 2026-10-06: hoje é controlado numa planilha
// (coluna por coluna: plataforma, pedido, NF entrada/devolução, valor de
// venda, motivo, recurso, custo da devolução, erro de expedição, valor de
// recurso). `marketplace` e `loja` vêm separados porque na planilha a coluna
// "PLATAFORMA" mistura as duas coisas (ex: "ML HIDROPLAC" = marketplace
// Mercado Livre + conta/loja Hidroplac). `statusRecurso` cobre os estados
// que a planilha já usa (sem recurso por padrão; aguardando/aprovado/
// negado/reembolsado só quando teve recurso) — "com recurso" pro relatório
// do Painel Financeiro é simplesmente `statusRecurso != 'sem_recurso'`.
export const devolucaoEcommerce = sqliteTable(
  'devolucao_ecommerce',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    data: text('data').notNull(), // YYYY-MM-DD — data da devolução (não da digitação)
    marketplace: text('marketplace', { enum: ['mercado_livre', 'shopee', 'tiktok', 'outro'] }).notNull(),
    loja: text('loja').notNull(),
    pedido: text('pedido').notNull(),
    nfEntrada: text('nf_entrada'),
    nfDevolucao: text('nf_devolucao'),
    valorVenda: real('valor_venda').notNull().default(0),
    motivo: text('motivo').notNull(),
    statusRecurso: text('status_recurso', {
      enum: ['sem_recurso', 'aguardando', 'aprovado', 'negado', 'reembolsado'],
    })
      .notNull()
      .default('sem_recurso'),
    valorRecurso: real('valor_recurso'),
    custoDevolucao: real('custo_devolucao'),
    erroExpedicao: integer('erro_expedicao', { mode: 'boolean' }).notNull().default(false),
    observacoes: text('observacoes'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaDataIdx: index('devolucao_ecommerce_empresa_data_idx').on(t.empresaId, t.data),
  })
)

export const devolucaoEcommerceRelations = relations(devolucaoEcommerce, ({ one }) => ({
  empresa: one(empresas, { fields: [devolucaoEcommerce.empresaId], references: [empresas.id] }),
  criadoPorUser: one(users, { fields: [devolucaoEcommerce.criadoPor], references: [users.id] }),
}))

// ── Ordens (pós-venda Odin Compressores, portado do odincrm.duckdns.org) ──
// Kanban de acompanhamento do pedido depois de vendido: liberação
// financeira, frete, preparação, faturamento, conferência, coleta, rastreio,
// qualidade e pós-venda. Só a Odin Compressores usa isso (checado por slug
// no router, ver SLUG_ORDENS em router/ordens/core.ts) — mundo totalmente
// separado do funil de vendas (`vendas`/`funilMensal`), que é sobre fechar a
// venda, não sobre entregar o que já foi vendido. Duas sequências de etapa
// diferentes conforme `orderType` (ver server/src/lib/ordensStages.ts) —
// `stage` aqui é texto livre validado em código, não enum do banco, porque
// os dois tipos têm conjuntos de valores diferentes.
export const ordens = sqliteTable(
  'ordens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    clienteId: integer('cliente_id').references(() => clientes.id),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    // Código SAP do cliente/negociação — herdado do lead (leads.codSap) na
    // hora de virar Proposta, e da Proposta na hora de virar Pedido, pra não
    // se perder no meio do funil (pedido do João, 2026-09-03: sumia ao
    // avançar do lead pra frente, e o time precisa dele visível o processo
    // inteiro). Também editável direto aqui pelo admin (pedidos criados sem
    // passar por lead/proposta não têm de onde herdar).
    codSap: text('cod_sap'),
    orderType: text('order_type', { enum: ['maquina', 'peca'] }).notNull(),
    stage: text('stage').notNull().default('cadastro'),
    status: text('status', { enum: ['ativo', 'cancelado', 'concluido'] }).notNull().default('ativo'),
    cancelMotivo: text('cancel_motivo'),
    canceladoPor: integer('cancelado_por').references(() => users.id, { onDelete: 'set null' }),
    canceladoEm: text('cancelado_em'),
    pausadoMotivo: text('pausado_motivo'),
    pausadoPor: integer('pausado_por').references(() => users.id, { onDelete: 'set null' }),
    pausadoEm: text('pausado_em'),
    enderecoEntregaCep: text('endereco_entrega_cep'),
    enderecoEntregaLogradouro: text('endereco_entrega_logradouro'),
    // Número/complemento/bairro faltavam pra bater com os campos completos
    // do cadastro do cliente (ver clientes.numero/complemento/bairro) — sem
    // eles o endereço de entrega nunca ficava completo mesmo puxando do
    // cadastro. Pedido do João, 2026-09-15.
    enderecoEntregaNumero: text('endereco_entrega_numero'),
    enderecoEntregaComplemento: text('endereco_entrega_complemento'),
    enderecoEntregaBairro: text('endereco_entrega_bairro'),
    enderecoEntregaCidade: text('endereco_entrega_cidade'),
    enderecoEntregaEstado: text('endereco_entrega_estado'),
    // Gancho pra migração dos pedidos reais do odincrm.duckdns.org (fase
    // futura) — evita duplicar se o script de importação rodar de novo.
    legacyOrdemId: integer('legacy_ordem_id').unique(),
    // Trava otimista, mesma ideia de funilMensal.versao — evita duas pessoas
    // avançando etapa ao mesmo tempo e uma pisando na outra.
    versao: integer('versao').notNull().default(1),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaStageIdx: index('ordens_empresa_stage_idx').on(t.empresaId, t.stage),
    empresaStatusIdx: index('ordens_empresa_status_idx').on(t.empresaId, t.status),
  })
)

export const ordemLiberacaoFinanceira = sqliteTable('ordem_liberacao_financeira', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  formaPagamento: text('forma_pagamento'),
  condicaoPagamento: text('condicao_pagamento'),
  dataPagamentoPrevista: text('data_pagamento_prevista'),
  observacoes: text('observacoes'),
  obsTravadaEm: text('obs_travada_em'), // observação travada após "Salvar" — edição só por gestor
  obsTravadaPor: integer('obs_travada_por').references(() => users.id, { onDelete: 'set null' }),
  aprovado: integer('aprovado', { mode: 'boolean' }).notNull().default(false),
  aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoEm: text('aprovado_em'),
  // Status de crédito pro pedido — poderes à parte da liberação financeira
  // em si (um pedido pode já ter crédito aprovado mas ainda estar esperando
  // outra coisa pra liberar, por exemplo). Pedido do João, 2026-10-06.
  creditoSolicitado: integer('credito_solicitado', { mode: 'boolean' }).notNull().default(false),
  creditoSolicitadoPor: integer('credito_solicitado_por').references(() => users.id, { onDelete: 'set null' }),
  creditoSolicitadoEm: text('credito_solicitado_em'),
  creditoAprovado: integer('credito_aprovado', { mode: 'boolean' }).notNull().default(false),
  creditoAprovadoPor: integer('credito_aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  creditoAprovadoEm: text('credito_aprovado_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemDetalhes = sqliteTable('ordem_detalhes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  numeroPedido: text('numero_pedido'),
  observacoes: text('observacoes'),
  prioridadeDespacho: text('prioridade_despacho', { enum: ['normal', 'urgente', 'lead', 'direto'] }),
  comissaoRevenda: text('comissao_revenda'),
  // Nome da revenda responsável pelo pedido — existia como texto livre em
  // Propostas (propostas.revenda) mas se perdia na conversão pra Pedido
  // (só sobrevivia dentro do texto travado de Observações). Campo próprio
  // aqui pra ficar selecionável/editável durante todo o processo do pedido,
  // não só no Pós-venda (que já tem o seu próprio, ordemPosVenda.nomeRevenda).
  revenda: text('revenda'),
  // Comissão estruturada (João, 2026-11-26 — Pagamentos Odin): percentual
  // sobre o valor do pedido ou valor fixo em R$. `comissaoRevenda` (texto)
  // continua sendo gravado com o texto formatado, pros pedidos antigos.
  // Com revenda + valor + comissão preenchidos, o pedido gera sozinho o
  // registro em Pagamentos Odin (lib/revendaFinanceiro.ts).
  comissaoModalidade: text('comissao_modalidade', { enum: ['percentual', 'fixo'] }),
  comissaoValor: real('comissao_valor'),
  valorPedido: real('valor_pedido'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemCotacoesFrete = sqliteTable('ordem_cotacoes_frete', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().references(() => ordens.id, { onDelete: 'cascade' }),
  numeroSequencial: integer('numero_sequencial').notNull(),
  numeroCotacaoTransportadora: text('numero_cotacao_transportadora'),
  transportadora: text('transportadora'),
  valor: real('valor'),
  peso: real('peso'),
  volume: real('volume'),
  prazo: text('prazo'),
  tipoFrete: text('tipo_frete', { enum: ['CIF', 'FOB'] }),
  observacoes: text('observacoes'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemAprovacaoFrete = sqliteTable('ordem_aprovacao_frete', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  cotacaoSelecionadaId: integer('cotacao_selecionada_id').references(() => ordemCotacoesFrete.id, { onDelete: 'set null' }),
  retiradaLocal: integer('retirada_local', { mode: 'boolean' }).notNull().default(false),
  retiradaEmpresa: text('retirada_empresa'),
  retiradaData: text('retirada_data'),
  semFrete: integer('sem_frete', { mode: 'boolean' }).notNull().default(false),
  semFreteObservacoes: text('sem_frete_observacoes'),
  cotacaoFinalizada: integer('cotacao_finalizada', { mode: 'boolean' }).notNull().default(false), // operador marcou "cotação finalizada" (selo no card)
  cotacaoFinalizadaEm: text('cotacao_finalizada_em'),
  cotacaoFinalizadaPor: integer('cotacao_finalizada_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoEm: text('aprovado_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Não é etapa visível no Kanban de pedido "máquina" (é pré-requisito checado
// antes de avançar de "cotação de frete" pra "frete finalizado", igual no
// odincrm) — pra pedido "peça" já é uma etapa normal do funil.
export const ordemPreparacao = sqliteTable('ordem_preparacao', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  dataEntradaEstoque: text('data_entrada_estoque'),
  observacoes: text('observacoes'),
  obsTravadaEm: text('obs_travada_em'),
  obsTravadaPor: integer('obs_travada_por').references(() => users.id, { onDelete: 'set null' }),
  operadorFinalizou: integer('operador_finalizou', { mode: 'boolean' }).notNull().default(false), // marca do operador (selo no card)
  operadorFinalizouEm: text('operador_finalizou_em'),
  operadorFinalizouPor: integer('operador_finalizou_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoGestor: integer('aprovado_gestor', { mode: 'boolean' }).notNull().default(false),
  aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoEm: text('aprovado_em'),
  entradaEm: text('entrada_em').notNull().default(sql`(datetime('now'))`),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Máquina física do pedido — usada pro checklist de conferência por máquina
// e pra exigência de fotos por máquina na aprovação de preparação. Não é a
// mesma coisa que `maquinasCliente` (aquela é pós-venda/manutenção de
// máquina já instalada, ciclo de vida diferente).
export const ordemMaquinas = sqliteTable('ordem_maquinas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().references(() => ordens.id, { onDelete: 'cascade' }),
  modelo: text('modelo').notNull(),
  numeroSerie: text('numero_serie'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemFreteFinalizado = sqliteTable('ordem_frete_finalizado', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  confirmado: integer('confirmado', { mode: 'boolean' }).notNull().default(false),
  confirmadoPor: integer('confirmado_por').references(() => users.id, { onDelete: 'set null' }),
  confirmadoEm: text('confirmado_em'),
  observacoes: text('observacoes'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemFaturamento = sqliteTable('ordem_faturamento', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  pagamentoConfirmado: integer('pagamento_confirmado', { mode: 'boolean' }).notNull().default(false),
  dataPagamento: text('data_pagamento'),
  numeroNotaFiscal: text('numero_nota_fiscal'),
  numeroPicking: text('numero_picking'),
  dataFaturamento: text('data_faturamento'),
  confirmadoPor: integer('confirmado_por').references(() => users.id, { onDelete: 'set null' }),
  confirmadoEm: text('confirmado_em'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Só existe de verdade pra pedido tipo "máquina" (checklist de embalagem +
// por máquina antes da coleta).
export const ordemConferencia = sqliteTable('ordem_conferencia', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  placaOk: integer('placa_ok', { mode: 'boolean' }).notNull().default(false),
  adesivoOk: integer('adesivo_ok', { mode: 'boolean' }).notNull().default(false),
  fichaTecnicaOk: integer('ficha_tecnica_ok', { mode: 'boolean' }).notNull().default(false),
  kitCompressor: integer('kit_compressor', { mode: 'boolean' }).notNull().default(false),
  kitReservatorio: integer('kit_reservatorio', { mode: 'boolean' }).notNull().default(false),
  kitSecador: integer('kit_secador', { mode: 'boolean' }).notNull().default(false),
  // Tri-state de propósito (null = ainda não respondido).
  inspecaoVisualAvaria: integer('inspecao_visual_avaria', { mode: 'boolean' }),
  embalagemOk: integer('embalagem_ok', { mode: 'boolean' }).notNull().default(false),
  embalagemPor: text('embalagem_por'), // quem embalou: RAFAEL | MARCUS | EDUARDO
  embalagemConfirmadoPor: integer('embalagem_confirmado_por').references(() => users.id, { onDelete: 'set null' }),
  embalagemConfirmadoEm: text('embalagem_confirmado_em'),
  observacoes: text('observacoes'),
  observacoesGerais: text('observacoes_gerais'),
  obsTravadaEm: text('obs_travada_em'),
  obsTravadaPor: integer('obs_travada_por').references(() => users.id, { onDelete: 'set null' }),
  confirmado: integer('confirmado', { mode: 'boolean' }).notNull().default(false),
  confirmadoPor: integer('confirmado_por').references(() => users.id, { onDelete: 'set null' }),
  confirmadoEm: text('confirmado_em'),
  entradaEm: text('entrada_em').notNull().default(sql`(datetime('now'))`),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemConferenciaItens = sqliteTable(
  'ordem_conferencia_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ordemId: integer('ordem_id').notNull().references(() => ordens.id, { onDelete: 'cascade' }),
    maquinaId: integer('maquina_id').notNull().references(() => ordemMaquinas.id, { onDelete: 'cascade' }),
    placaOk: integer('placa_ok', { mode: 'boolean' }).notNull().default(false),
    adesivoOk: integer('adesivo_ok', { mode: 'boolean' }).notNull().default(false),
    fichaTecnicaOk: integer('ficha_tecnica_ok', { mode: 'boolean' }).notNull().default(false),
    voltagemOk: integer('voltagem_ok', { mode: 'boolean' }).notNull().default(false),
    kitOk: integer('kit_ok', { mode: 'boolean' }).notNull().default(false),
    inspecaoVisualAvaria: integer('inspecao_visual_avaria', { mode: 'boolean' }),
    naoAplicavel: integer('nao_aplicavel', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => ({
    ordemMaquina: unique().on(t.ordemId, t.maquinaId),
  })
)

export const ordemColeta = sqliteTable('ordem_coleta', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  dataColeta: text('data_coleta'),
  horaColetaInicio: text('hora_coleta_inicio'),
  horaColetaFim: text('hora_coleta_fim'),
  transportadora: text('transportadora'),
  observacoes: text('observacoes'),
  confirmado: integer('confirmado', { mode: 'boolean' }).notNull().default(false),
  confirmadoPor: integer('confirmado_por').references(() => users.id, { onDelete: 'set null' }),
  confirmadoEm: text('confirmado_em'),
  entradaEm: text('entrada_em').notNull().default(sql`(datetime('now'))`),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemRastreio = sqliteTable('ordem_rastreio', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  transportadora: text('transportadora'),
  codigoRastreio: text('codigo_rastreio'),
  linkRastreio: text('link_rastreio'),
  observacoes: text('observacoes'),
  // Peça: previsão de chegada ao cliente, marcada na etapa Concluído e
  // mostrada no Calendário (João, 2026-10-29).
  previsaoChegada: text('previsao_chegada'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemQualidade = sqliteTable('ordem_qualidade', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  observacoes: text('observacoes'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const ordemPosVenda = sqliteTable('ordem_pos_venda', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  feedbackCliente: text('feedback_cliente'),
  npsScore: integer('nps_score'),
  dataLembrete: text('data_lembrete'),
  notaLembrete: text('nota_lembrete'),
  vendaPeca: integer('venda_peca', { mode: 'boolean' }).notNull().default(false),
  primeiraPreventiva: text('primeira_preventiva'),
  nomeRevenda: text('nome_revenda'),
  dataRecebimentoMercadoria: text('data_recebimento_mercadoria'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Pós-venda de máquina (Odin Compressores) — pedido do João, 2026-10-29.
// Uma pesquisa por pedido: o link público (/pesquisa/<token>, sem login) vai
// pro cliente junto com o PDF de cuidados/preventiva/garantia; a própria
// equipe também pode registrar a resposta (ex.: pesquisa feita por
// telefone). Respondida, o pedido vai sozinho pra "Concluído"
// (lib/posVendaOdin.ts). Notas 1 a 5.
export const posVendaPesquisas = sqliteTable('pos_venda_pesquisas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  ordemId: integer('ordem_id').notNull().unique().references(() => ordens.id, { onDelete: 'cascade' }),
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  token: text('token').notNull().unique(),
  // Quem é avaliado — preenchido pela equipe na etapa (transportadora já
  // vem da Coleta/Rastreio).
  transportadora: text('transportadora'),
  tecnicoNome: text('tecnico_nome'),
  enviadoEm: text('enviado_em'),
  enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
  respondidoEm: text('respondido_em'),
  // 'cliente' = respondeu pelo link | 'equipe' = alguém da Odin lançou
  respondidoVia: text('respondido_via', { enum: ['cliente', 'equipe'] }),
  respondidoPor: integer('respondido_por').references(() => users.id, { onDelete: 'set null' }),
  notaOdin: integer('nota_odin'),
  notaTransportadora: integer('nota_transportadora'),
  notaTecnico: integer('nota_tecnico'),
  atendeu: text('atendeu', { enum: ['sim', 'parcial', 'nao'] }),
  comentario: text('comentario'),
  querContato: integer('quer_contato', { mode: 'boolean' }).notNull().default(false),
  // Resposta que pede atenção (nota baixa, "não atendeu", quer contato) —
  // fica aberta até alguém da equipe registrar o que foi feito.
  acompanhamentoResolvidoEm: text('acompanhamento_resolvido_em'),
  acompanhamentoResolvidoPor: integer('acompanhamento_resolvido_por').references(() => users.id, { onDelete: 'set null' }),
  acompanhamentoObs: text('acompanhamento_obs'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// PDF padrão do Pós-venda (cuidados, plano de preventiva, garantia), subido
// pela Odin em Config. Odin. `modelo` vazio = vale pra qualquer máquina;
// preenchido = só pros pedidos com máquina daquele modelo (comparação por
// "contém", sem diferenciar maiúscula).
export const posVendaDocumentos = sqliteTable('pos_venda_documentos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  titulo: text('titulo').notNull(),
  modelo: text('modelo'),
  nomeOriginal: text('nome_original').notNull(),
  nomeArmazenado: text('nome_armazenado').notNull(),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Agendamentos de peças (coluna "Agendamentos" do Kanban, entre Novo e
// Abordagem, só Odin Compressores). Nasce sozinho quando um pedido de
// máquina chega em "Concluído" — NF, modelos/séries e revenda vêm do
// pedido — e vai pro vendedor de peças configurado (Bruna). Não é um card
// do funil_mensal: o cliente pode estar na carteira de outro vendedor.
export const agendamentosPecas = sqliteTable('agendamentos_pecas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  ordemId: integer('ordem_id').unique().references(() => ordens.id, { onDelete: 'set null' }),
  clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
  revendaId: integer('revenda_id').references(() => revendas.id, { onDelete: 'set null' }),
  status: text('status', { enum: ['aberto', 'concluido', 'cancelado'] }).notNull().default('aberto'),
  proximoContato: text('proximo_contato'), // YYYY-MM-DD
  observacoes: text('observacoes'),
  // Como terminou: 'venda' (vendeu peça), 'revenda' (encaminhado pra
  // revenda), 'sem_interesse', 'outro'.
  resultado: text('resultado', { enum: ['venda', 'revenda', 'sem_interesse', 'outro'] }),
  concluidoEm: text('concluido_em'),
  concluidoPor: integer('concluido_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const agendamentoPecasContatos = sqliteTable('agendamento_pecas_contatos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  agendamentoId: integer('agendamento_id').notNull().references(() => agendamentosPecas.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  tipo: text('tipo', { enum: ['whatsapp', 'ligacao', 'email', 'visita', 'outro'] }).notNull().default('whatsapp'),
  observacao: text('observacao').notNull(),
  encaminhamento: text('encaminhamento'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Pós-venda da Compretec Loja Física (coluna antes de Perdido no Kanban) —
// compressor vendido + agenda de manutenção. Ver lib/maquinasPosVenda.ts.
export const clienteMaquinas = sqliteTable(
  'cliente_maquinas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    funilMensalId: integer('funil_mensal_id').references(() => funilMensal.id, { onDelete: 'set null' }),
    vendaId: integer('venda_id').references(() => vendas.id, { onDelete: 'set null' }),
    tipo: text('tipo', { enum: ['pistao', 'parafuso', 'outro'] }).notNull().default('pistao'),
    modelo: text('modelo').notNull(),
    numeroSerie: text('numero_serie'),
    dataVenda: text('data_venda').notNull(), // YYYY-MM-DD
    proximoContato: text('proximo_contato'), // YYYY-MM-DD
    // Data que definiu o próximo contato e por quê ('venda_maquina' +30,
    // 'nova_compra' +90, 'contato' / 'manual' = vendedor escolheu).
    baseData: text('base_data'),
    baseMotivo: text('base_motivo', { enum: ['venda_maquina', 'nova_compra', 'contato', 'manual'] }),
    compromissoId: integer('compromisso_id').references(() => compromissos.id, { onDelete: 'set null' }),
    status: text('status', { enum: ['ativo', 'encerrado'] }).notNull().default('ativo'),
    encerradoMotivo: text('encerrado_motivo'),
    observacoes: text('observacoes'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaIdx: index('idx_cliente_maquinas_empresa').on(t.empresaId, t.status, t.proximoContato),
    clienteIdx: index('idx_cliente_maquinas_cliente').on(t.clienteId),
  })
)

export const clienteMaquinaContatos = sqliteTable(
  'cliente_maquina_contatos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    maquinaId: integer('maquina_id').notNull().references(() => clienteMaquinas.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    tipo: text('tipo', { enum: ['whatsapp', 'ligacao', 'visita', 'outro'] }).notNull().default('whatsapp'),
    observacao: text('observacao').notNull(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ maquinaIdx: index('idx_cliente_maquina_contatos_maquina').on(t.maquinaId) })
)

// Log genérico append-only (não é diff estruturado, exceto pra
// action='stage_change', onde fieldName/oldValue/newValue vêm preenchidos) —
// mesmo espírito de devolucaoHistoricoStatus, com os campos extras que o
// odincrm original tinha.
export const ordemHistorico = sqliteTable('ordem_historico', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().references(() => ordens.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  fieldName: text('field_name'),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  description: text('description').notNull(),
  stage: text('stage'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Nome randomizado em disco (uuid + extensão), nome original só no banco —
// mesmo motivo de devolucaoAnexos: evita link adivinhável/vazamento pelo
// nome do arquivo em /uploads (servido sem login). `fileCategory` livre tem
// a convenção `{categoria}__{maquinaId}` pra foto obrigatória por máquina
// (ver server/src/lib/ordensGates.ts).
export const ordemAnexos = sqliteTable('ordem_anexos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ordemId: integer('ordem_id').notNull().references(() => ordens.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  fileCategory: text('file_category'),
  nomeOriginal: text('nome_original').notNull(),
  nomeArmazenado: text('nome_armazenado').notNull(),
  tipoArquivo: text('tipo_arquivo'),
  tamanhoBytes: integer('tamanho_bytes'),
  enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const ordensRelations = relations(ordens, ({ one, many }) => ({
  empresa: one(empresas, { fields: [ordens.empresaId], references: [empresas.id] }),
  cliente: one(clientes, { fields: [ordens.clienteId], references: [clientes.id] }),
  vendedor: one(users, { fields: [ordens.vendedorId], references: [users.id] }),
  liberacaoFinanceira: one(ordemLiberacaoFinanceira, { fields: [ordens.id], references: [ordemLiberacaoFinanceira.ordemId] }),
  detalhes: one(ordemDetalhes, { fields: [ordens.id], references: [ordemDetalhes.ordemId] }),
  cotacoesFrete: many(ordemCotacoesFrete),
  aprovacaoFrete: one(ordemAprovacaoFrete, { fields: [ordens.id], references: [ordemAprovacaoFrete.ordemId] }),
  preparacao: one(ordemPreparacao, { fields: [ordens.id], references: [ordemPreparacao.ordemId] }),
  maquinas: many(ordemMaquinas),
  freteFinalizado: one(ordemFreteFinalizado, { fields: [ordens.id], references: [ordemFreteFinalizado.ordemId] }),
  faturamento: one(ordemFaturamento, { fields: [ordens.id], references: [ordemFaturamento.ordemId] }),
  conferencia: one(ordemConferencia, { fields: [ordens.id], references: [ordemConferencia.ordemId] }),
  coleta: one(ordemColeta, { fields: [ordens.id], references: [ordemColeta.ordemId] }),
  rastreio: one(ordemRastreio, { fields: [ordens.id], references: [ordemRastreio.ordemId] }),
  qualidade: one(ordemQualidade, { fields: [ordens.id], references: [ordemQualidade.ordemId] }),
  posVenda: one(ordemPosVenda, { fields: [ordens.id], references: [ordemPosVenda.ordemId] }),
  historico: many(ordemHistorico),
  anexos: many(ordemAnexos),
  pesquisaPosVenda: one(posVendaPesquisas, { fields: [ordens.id], references: [posVendaPesquisas.ordemId] }),
}))

export const ordemAprovacaoFreteRelations = relations(ordemAprovacaoFrete, ({ one }) => ({
  ordem: one(ordens, { fields: [ordemAprovacaoFrete.ordemId], references: [ordens.id] }),
  cotacaoSelecionada: one(ordemCotacoesFrete, { fields: [ordemAprovacaoFrete.cotacaoSelecionadaId], references: [ordemCotacoesFrete.id] }),
}))

export const ordemMaquinasRelations = relations(ordemMaquinas, ({ one, many }) => ({
  ordem: one(ordens, { fields: [ordemMaquinas.ordemId], references: [ordens.id] }),
  conferenciaItens: many(ordemConferenciaItens),
}))

export const ordemConferenciaItensRelations = relations(ordemConferenciaItens, ({ one }) => ({
  ordem: one(ordens, { fields: [ordemConferenciaItens.ordemId], references: [ordens.id] }),
  maquina: one(ordemMaquinas, { fields: [ordemConferenciaItens.maquinaId], references: [ordemMaquinas.id] }),
}))

export const ordemCotacoesFreteRelations = relations(ordemCotacoesFrete, ({ one }) => ({
  ordem: one(ordens, { fields: [ordemCotacoesFrete.ordemId], references: [ordens.id] }),
}))

export const ordemHistoricoRelations = relations(ordemHistorico, ({ one }) => ({
  ordem: one(ordens, { fields: [ordemHistorico.ordemId], references: [ordens.id] }),
  user: one(users, { fields: [ordemHistorico.userId], references: [users.id] }),
}))

export const ordemAnexosRelations = relations(ordemAnexos, ({ one }) => ({
  ordem: one(ordens, { fields: [ordemAnexos.ordemId], references: [ordens.id] }),
  enviadoPorUser: one(users, { fields: [ordemAnexos.enviadoPor], references: [users.id] }),
}))

// ─────────────────────────────────────────────────────────────────────────
// Garantias (Odin Compressores) — pedido do João, 2026-10-02: processo de
// atendimento de garantia (substituição de máquina completa, peça com
// retorno, peça sem retorno, ou peça enviada direto ao técnico autorizado).
// Pode nascer vinculado a um Pedido (ordens) já existente ou avulso, só com
// cliente/máquina preenchidos na mão. ETAPA 1 (abertura → ... →
// recebimento na Odin) fica toda nas colunas de `garantias`, igual o resto
// do CRM faz pra etapas simples de 1-2 campos; ETAPA 2 (oficina — só roda
// quando `comRetorno` é true) tem tabela própria `garantiaOficina`, 1:1,
// porque é um sub-fluxo com etapas dela mesma (entrada/avaliação/aprovação/
// entrega), igual padrão de ordemLiberacaoFinanceira etc.
export const garantias = sqliteTable(
  'garantias',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    pedidoId: integer('pedido_id').references(() => ordens.id, { onDelete: 'set null' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    // Nulos enquanto o processo está em 'analise' — só são decididos na
    // hora de "Abrir processo de garantia" (sair da Análise de vez, ver
    // garantiasCoreRouter.abrirProcesso). Pedido do João, 2026-10-06: a
    // abertura nasce leve (só cliente/produto/observações), sem perguntar
    // tipo de atendimento de cara.
    tipoAtendimento: text('tipo_atendimento', {
      enum: ['maquina_completa', 'peca_com_retorno', 'peca_sem_retorno', 'peca_tecnico'],
    }),
    // Deriva do tipo (máquina/peça-com-retorno = sempre true, peça-sem-
    // retorno = sempre false), exceto "peça ao técnico", onde quem abre
    // escolhe na hora (pode seguir os dois jeitos, conforme a peça avaliada
    // tiver ou não conserto — ver descrição do processo do João).
    comRetorno: integer('com_retorno', { mode: 'boolean' }),
    destinoEnvio: text('destino_envio', { enum: ['cliente', 'tecnico'] }),
    // Campo livre preenchido na abertura (pedido do João, 2026-10-06:
    // "Observações" no lugar do antigo "Descrição do Defeito" — menos
    // obrigatório, mais aberto). Nome da coluna ficou do jeito antigo por
    // simplicidade de migração, só mudou o rótulo/obrigatoriedade.
    descricaoDefeito: text('descricao_defeito'),
    // Reclamação do cliente — preenchida na etapa de Análise (diferente de
    // `descricaoDefeito`/Observações, que é da abertura). Pedido do João,
    // 2026-10-06.
    reclamacaoCliente: text('reclamacao_cliente'),
    diagnostico: text('diagnostico'),
    // Preenchidos só quando a reclamação é resolvida SEM precisar abrir
    // garantia (ver garantiasCoreRouter.resolverSemGarantia) — o processo
    // pula direto pra 'encerrado' nesse caso.
    solucaoSemGarantia: text('solucao_sem_garantia'),
    resolvidoSemGarantiaPor: integer('resolvido_sem_garantia_por').references(() => users.id, { onDelete: 'set null' }),
    resolvidoSemGarantiaEm: text('resolvido_sem_garantia_em'),
    // Etapa 'aprovacao_diretor' — gate entre Análise e Abrir/Finalizar.
    // 'aprovado' libera abrir o processo de garantia ou finalizar sem
    // garantia (ver abrirProcesso/resolverSemGarantia); 'nova_abordagem'
    // manda o processo de volta pra 'analise' com as observações do
    // diretor pra equipe reavaliar. Pedido do João, 2026-10-06.
    diretorDecisao: text('diretor_decisao', { enum: ['aprovado', 'nova_abordagem'] }),
    diretorObservacoes: text('diretor_observacoes'),
    diretorDecididoPor: integer('diretor_decidido_por').references(() => users.id, { onDelete: 'set null' }),
    diretorDecididoEm: text('diretor_decidido_em'),
    modeloMaquina: text('modelo_maquina'),
    numeroSerie: text('numero_serie'),
    // Só preenchido quando destinoEnvio = 'tecnico'.
    tecnicoNome: text('tecnico_nome'),
    tecnicoWhatsapp: text('tecnico_whatsapp'),
    stage: text('stage').notNull().default('analise'),
    status: text('status', { enum: ['ativo', 'encerrado', 'cancelado'] }).notNull().default('ativo'),
    cancelMotivo: text('cancel_motivo'),

    nfDevolucaoNumero: text('nf_devolucao_numero'),
    nfDevolucaoData: text('nf_devolucao_data'),
    preparacaoNovoItemEm: text('preparacao_novo_item_em'),
    preparacaoObservacao: text('preparacao_observacao'),
    nfSaidaNumero: text('nf_saida_numero'),
    nfSaidaData: text('nf_saida_data'),
    envioTransportadora: text('envio_transportadora'),
    envioCodigoRastreio: text('envio_codigo_rastreio'),
    rastreioObservacao: text('rastreio_observacao'),
    // Controle de fretes (pedido do João, 2026-11-16): na Saída o "Código
    // de rastreio" saiu da tela e entrou Modalidade (CIF/FOB) + Valor; no
    // Retorno do Item Danificado entrou Transportadora + Modalidade + Valor.
    // Regra: CIF = Odin paga → valor obrigatório; FOB = não paga → valor
    // fica nulo. Somados no relatório de fretes (garantias.core.relatorioFretes).
    envioFreteModalidade: text('envio_frete_modalidade', { enum: ['CIF', 'FOB'] }),
    envioFreteValor: real('envio_frete_valor'),
    retornoTransportadora: text('retorno_transportadora'),
    retornoFreteModalidade: text('retorno_frete_modalidade', { enum: ['CIF', 'FOB'] }),
    retornoFreteValor: real('retorno_frete_valor'),
    retornoSolicitadoEm: text('retorno_solicitado_em'),
    retornoObservacao: text('retorno_observacao'),
    recebidoOdinEm: text('recebido_odin_em'),

    // Trava otimista, mesmo padrão de ordens.versao.
    versao: integer('versao').notNull().default(1),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaStageIdx: index('garantias_empresa_stage_idx').on(t.empresaId, t.stage),
    empresaStatusIdx: index('garantias_empresa_status_idx').on(t.empresaId, t.status),
  })
)

// ETAPA 2 do processo — "tratamento do item retornado". Só existe de
// verdade (linha criada) quando a garantia chega na etapa 'oficina' (ver
// garantiasGates.ts) — antes disso não tem o que mostrar.
export const garantiaOficina = sqliteTable('garantia_oficina', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  garantiaId: integer('garantia_id').notNull().unique().references(() => garantias.id, { onDelete: 'cascade' }),
  oficinaEtapa: text('oficina_etapa', { enum: ['entrada', 'avaliacao', 'aprovacao', 'entrega', 'encerrado'] }).notNull().default('entrada'),
  entradaEm: text('entrada_em'),
  modelo: text('modelo'),
  numeroSerie: text('numero_serie'),
  nomeCliente: text('nome_cliente'),
  avaliacaoTecnica: text('avaliacao_tecnica'),
  destinacao: text('destinacao', { enum: ['reparo', 'descarte', 'retorno_estoque', 'sem_conserto'] }),
  pecasUsadas: text('pecas_usadas'),
  aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  aprovadoEm: text('aprovado_em'),
  entregaEstoqueEm: text('entrega_estoque_em'),
  entreguePor: text('entregue_por'),
  recebidoPor: text('recebido_por'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Mesmo padrão de ordemAnexos — nome randomizado em disco, nome original só
// no banco.
export const garantiaAnexos = sqliteTable('garantia_anexos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  garantiaId: integer('garantia_id').notNull().references(() => garantias.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  nomeOriginal: text('nome_original').notNull(),
  nomeArmazenado: text('nome_armazenado').notNull(),
  tipoArquivo: text('tipo_arquivo'),
  tamanhoBytes: integer('tamanho_bytes'),
  enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const garantiaHistorico = sqliteTable('garantia_historico', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  garantiaId: integer('garantia_id').notNull().references(() => garantias.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  fieldName: text('field_name'),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  description: text('description').notNull(),
  stage: text('stage'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const garantiasRelations = relations(garantias, ({ one, many }) => ({
  empresa: one(empresas, { fields: [garantias.empresaId], references: [empresas.id] }),
  pedido: one(ordens, { fields: [garantias.pedidoId], references: [ordens.id] }),
  cliente: one(clientes, { fields: [garantias.clienteId], references: [clientes.id] }),
  criadoPorUser: one(users, { fields: [garantias.criadoPor], references: [users.id] }),
  oficina: one(garantiaOficina, { fields: [garantias.id], references: [garantiaOficina.garantiaId] }),
  anexos: many(garantiaAnexos),
  historico: many(garantiaHistorico),
}))

export const garantiaOficinaRelations = relations(garantiaOficina, ({ one }) => ({
  garantia: one(garantias, { fields: [garantiaOficina.garantiaId], references: [garantias.id] }),
  aprovadoPorUser: one(users, { fields: [garantiaOficina.aprovadoPor], references: [users.id] }),
}))

export const garantiaAnexosRelations = relations(garantiaAnexos, ({ one }) => ({
  garantia: one(garantias, { fields: [garantiaAnexos.garantiaId], references: [garantias.id] }),
  enviadoPorUser: one(users, { fields: [garantiaAnexos.enviadoPor], references: [users.id] }),
}))

export const garantiaHistoricoRelations = relations(garantiaHistorico, ({ one }) => ({
  garantia: one(garantias, { fields: [garantiaHistorico.garantiaId], references: [garantias.id] }),
  user: one(users, { fields: [garantiaHistorico.userId], references: [users.id] }),
}))

// ── Propostas (funil de vendas Odin Compressores, portado do odincrm.duckdns.org) ──
// Funil de propostas comerciais anterior ao pedido — diferente de
// `funilMensal`/`vendas` (o funil próprio do Joitec CRM): aqui o cliente
// ainda é texto livre (`clienteNome`), só vira um `clientes` de verdade
// quando a proposta é convertida em pedido (ver `convertidoParaOrdemId`).
// Etapas não são uma sequência linear estrita como em `ordens` — proposta →
// negociacao → fechado é o caminho normal, mas perdido/chamar_depois são
// alcançados por ação explícita a qualquer momento (ver server/src/router/propostas.ts).
export const propostas = sqliteTable(
  'propostas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id),
    clienteNome: text('cliente_nome').notNull(),
    clienteWhatsapp: text('cliente_whatsapp'),
    produtosDescricao: text('produtos_descricao'),
    produtosItens: text('produtos_itens'), // JSON: [{modelo, qtd, voltagem}] — fonte da verdade do seletor
    semProposta: integer('sem_proposta', { mode: 'boolean' }).notNull().default(false), // fechamento direto, criado já em "fechado"
    comissao: text('comissao'),
    revenda: text('revenda'),
    // Herdado do lead (leads.codSap) quando a proposta nasce de uma
    // transferência de lead — ver leads.transferirParaPropostas. Propostas
    // criadas direto (sem lead) ficam sem, editável manualmente se preciso.
    codSap: text('cod_sap'),
    formaPagamento: text('forma_pagamento'),
    observacoes: text('observacoes'),
    // Dados do "Gerar proposta" (JSON de DadosGeracao, lib/propostaModelo/
    // gerar.ts): cliente, itens com valores, pagamento — digitados uma vez e
    // reaproveitados nas próximas versões da proposta. João, 2026-11-17.
    geracaoDados: text('geracao_dados'),
    // CNPJ (ou CPF, cliente pessoa física) do cliente, só dígitos —
    // obrigatório pra criar proposta desde 2026-11-17 (pedido da Agatta/
    // João): liga as propostas do mesmo cliente, evita duplicar e alimenta a
    // visão "Por cliente". Propostas antigas podem estar sem.
    cnpj: text('cnpj'),
    prioridade: text('prioridade', { enum: ['normal', 'urgente'] }).notNull().default('normal'),
    motivoUrgencia: text('motivo_urgencia'),
    motivoPerda: text('motivo_perda'),
    dataRetorno: text('data_retorno'),
    ultimaAlteracaoSolicitadaEm: text('ultima_alteracao_solicitada_em'),
    stage: text('stage', { enum: ['proposta', 'negociacao', 'fechado', 'convertido', 'perdido', 'chamar_depois'] })
      .notNull()
      .default('proposta'),
    convertidoParaOrdemId: integer('convertido_para_ordem_id').references(() => ordens.id, { onDelete: 'set null' }),
    // Gancho pra migração das 229 propostas reais do odincrm — evita duplicar se o script de importação rodar de novo.
    legacyPropostaId: integer('legacy_proposta_id').unique(),
    versao: integer('versao').notNull().default(1),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaStageIdx: index('propostas_empresa_stage_idx').on(t.empresaId, t.stage),
    vendedorIdx: index('propostas_vendedor_idx').on(t.vendedorId),
    empresaCnpjIdx: index('propostas_empresa_cnpj_idx').on(t.empresaId, t.cnpj),
  })
)

export const propostaArquivos = sqliteTable('proposta_arquivos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  propostaId: integer('proposta_id').notNull().references(() => propostas.id, { onDelete: 'cascade' }),
  // 'proposta_pdf' (exigido pra avançar de "Proposta" pra "Negociação") | 'dados_cadastrais' | outros.
  fileCategory: text('file_category'),
  nomeOriginal: text('nome_original').notNull(),
  nomeArmazenado: text('nome_armazenado').notNull(),
  tipoArquivo: text('tipo_arquivo'),
  tamanhoBytes: integer('tamanho_bytes'),
  enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const propostaFeedbacks = sqliteTable('proposta_feedbacks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  propostaId: integer('proposta_id').notNull().references(() => propostas.id, { onDelete: 'cascade' }),
  vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
  conteudo: text('conteudo').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// "Solicitar Alteração" — cada chamada cria uma entrada nova (histórico
// completo, não sobrescreve) e devolve a proposta pra etapa "proposta"
// pra revisão, destravando produtosDescricao pro vendedor de novo.
export const propostaAlteracoes = sqliteTable('proposta_alteracoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  propostaId: integer('proposta_id').notNull().references(() => propostas.id, { onDelete: 'cascade' }),
  solicitadoPor: integer('solicitado_por').references(() => users.id, { onDelete: 'set null' }),
  conteudo: text('conteudo').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Histórico de mudança de etapa — não existe no odincrm original (lá só tem
// `updated_at`), acrescentado aqui seguindo o mesmo padrão de auditoria já
// usado em `ordemHistorico`/`devolucaoHistoricoStatus` no resto do sistema.
export const propostaHistorico = sqliteTable('proposta_historico', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  propostaId: integer('proposta_id').notNull().references(() => propostas.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  etapaAnterior: text('etapa_anterior'),
  etapaNova: text('etapa_nova').notNull(),
  nota: text('nota'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const propostasRelations = relations(propostas, ({ one, many }) => ({
  empresa: one(empresas, { fields: [propostas.empresaId], references: [empresas.id] }),
  vendedor: one(users, { fields: [propostas.vendedorId], references: [users.id] }),
  convertidoParaOrdem: one(ordens, { fields: [propostas.convertidoParaOrdemId], references: [ordens.id] }),
  arquivos: many(propostaArquivos),
  feedbacks: many(propostaFeedbacks),
  alteracoes: many(propostaAlteracoes),
  historico: many(propostaHistorico),
}))

export const propostaArquivosRelations = relations(propostaArquivos, ({ one }) => ({
  proposta: one(propostas, { fields: [propostaArquivos.propostaId], references: [propostas.id] }),
  enviadoPorUser: one(users, { fields: [propostaArquivos.enviadoPor], references: [users.id] }),
}))

export const propostaFeedbacksRelations = relations(propostaFeedbacks, ({ one }) => ({
  proposta: one(propostas, { fields: [propostaFeedbacks.propostaId], references: [propostas.id] }),
  vendedor: one(users, { fields: [propostaFeedbacks.vendedorId], references: [users.id] }),
}))

export const propostaAlteracoesRelations = relations(propostaAlteracoes, ({ one }) => ({
  proposta: one(propostas, { fields: [propostaAlteracoes.propostaId], references: [propostas.id] }),
  solicitante: one(users, { fields: [propostaAlteracoes.solicitadoPor], references: [users.id] }),
}))

export const propostaHistoricoRelations = relations(propostaHistorico, ({ one }) => ({
  proposta: one(propostas, { fields: [propostaHistorico.propostaId], references: [propostas.id] }),
  user: one(users, { fields: [propostaHistorico.userId], references: [users.id] }),
}))

// ── Revendas (rede de revendedores Odin Compressores, portado do odincrm) ──
// Lista simples de referência (nome, contato, cidade/estado) — não é um
// Kanban, é usada como lookup em propostas/pedidos/máquinas (campo
// `revenda` em texto livre nesses módulos, sem FK — mesmo comportamento do
// odincrm original, que também guarda o nome da revenda como texto solto
// nas propostas/pedidos em vez de referenciar esta tabela por id).
export const revendas = sqliteTable(
  'revendas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    nome: text('nome').notNull(),
    nomeContato: text('nome_contato'),
    telefoneContato: text('telefone_contato'),
    cidade: text('cidade'),
    estado: text('estado'),
    observacoes: text('observacoes'),
    responsavel: text('responsavel'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    legacyRevendaId: integer('legacy_revenda_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaNomeUnique: unique().on(t.empresaId, t.nome),
  })
)

export const revendasRelations = relations(revendas, ({ one }) => ({
  empresa: one(empresas, { fields: [revendas.empresaId], references: [empresas.id] }),
  criadoPorUser: one(users, { fields: [revendas.criadoPor], references: [users.id] }),
}))

// ── Créditos Odin e Pagamentos Odin (Financeiro) — pedido do João, 2026-11-26 ──
// Créditos: a revenda atendeu em garantia pela Odin e pede o valor de volta
// como CRÉDITO pra abater em compras futuras. Fluxo igual o da Garantia:
// Análise → Aprovação (aprova com valor / devolve pra análise / recusa).
// O saldo da revenda = soma dos aprovados − abatimentos (revendaCreditoMovimentos).
export const revendaCreditos = sqliteTable(
  'revenda_creditos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    revendaId: integer('revenda_id').notNull().references(() => revendas.id),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    clienteNome: text('cliente_nome'),
    equipamento: text('equipamento'),
    numeroSerie: text('numero_serie'),
    servicoExecutado: text('servico_executado').notNull(),
    dataAtendimento: text('data_atendimento'),
    garantiaId: integer('garantia_id').references(() => garantias.id, { onDelete: 'set null' }),
    valorSolicitado: real('valor_solicitado').notNull(),
    valorAprovado: real('valor_aprovado'),
    stage: text('stage', { enum: ['analise', 'aprovacao', 'aprovado', 'recusado'] }).notNull().default('analise'),
    status: text('status', { enum: ['ativo', 'cancelado'] }).notNull().default('ativo'),
    cancelMotivo: text('cancel_motivo'),
    analiseObservacao: text('analise_observacao'),
    decisaoObservacao: text('decisao_observacao'),
    decididoPor: integer('decidido_por').references(() => users.id, { onDelete: 'set null' }),
    decididoEm: text('decidido_em'),
    responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ revendaIdx: index('revenda_creditos_revenda_idx').on(t.revendaId) })
)

// Abatimento = crédito usado numa compra da revenda. Estorno = devolve
// crédito (ex.: compra cancelada). Excluir é lógico (fica no histórico).
export const revendaCreditoMovimentos = sqliteTable(
  'revenda_credito_movimentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    revendaId: integer('revenda_id').notNull().references(() => revendas.id),
    tipo: text('tipo', { enum: ['abatimento', 'estorno'] }).notNull(),
    valor: real('valor').notNull(),
    data: text('data').notNull(),
    numeroPedido: text('numero_pedido'),
    descricao: text('descricao'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    deletedAt: text('deleted_at'),
    deletedPor: integer('deleted_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ revendaIdx: index('revenda_credito_movimentos_revenda_idx').on(t.revendaId) })
)

// Pagamentos: o que a Odin deve PAGAR à revenda — comissão de venda (nasce
// sozinha do Pedido, origem 'automatico', uma por pedido) ou serviço de
// garantia pago em dinheiro (manual). Etapas em lib/revendaFinanceiro.ts.
export const revendaPagamentos = sqliteTable(
  'revenda_pagamentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    tipo: text('tipo', { enum: ['comissao', 'garantia'] }).notNull(),
    origem: text('origem', { enum: ['automatico', 'manual'] }).notNull().default('manual'),
    ordemId: integer('ordem_id').unique().references(() => ordens.id, { onDelete: 'set null' }),
    revendaId: integer('revenda_id').references(() => revendas.id, { onDelete: 'set null' }),
    revendaNome: text('revenda_nome').notNull(),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    clienteNome: text('cliente_nome'),
    numeroPedido: text('numero_pedido'),
    equipamento: text('equipamento'),
    descricao: text('descricao'),
    valorVenda: real('valor_venda'),
    comissaoModalidade: text('comissao_modalidade', { enum: ['percentual', 'fixo'] }),
    comissaoPercentual: real('comissao_percentual'),
    valor: real('valor').notNull(),
    stage: text('stage').notNull().default('comissao_registrada'),
    status: text('status', { enum: ['ativo', 'cancelado'] }).notNull().default('ativo'),
    cancelMotivo: text('cancel_motivo'),
    dataPrevistaPagamento: text('data_prevista_pagamento'),
    dataPagamento: text('data_pagamento'),
    nfNumero: text('nf_numero'),
    observacoes: text('observacoes'),
    responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ stageIdx: index('revenda_pagamentos_stage_idx').on(t.status, t.stage) })
)

export const revendaFinanceiroHistorico = sqliteTable(
  'revenda_financeiro_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo', { enum: ['credito', 'pagamento', 'movimento'] }).notNull(),
    refId: integer('ref_id').notNull(),
    revendaId: integer('revenda_id'),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    descricao: text('descricao').notNull(),
    stage: text('stage'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ refIdx: index('revenda_fin_hist_ref_idx').on(t.tipo, t.refId) })
)

export const revendaFinanceiroAnexos = sqliteTable(
  'revenda_financeiro_anexos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo', { enum: ['credito', 'pagamento'] }).notNull(),
    refId: integer('ref_id').notNull(),
    categoria: text('categoria', { enum: ['nf', 'comprovante', 'outro'] }).notNull().default('outro'),
    nomeOriginal: text('nome_original').notNull(),
    nomeArmazenado: text('nome_armazenado').notNull(),
    tipoArquivo: text('tipo_arquivo'),
    tamanhoBytes: integer('tamanho_bytes'),
    enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ refIdx: index('revenda_fin_anexos_ref_idx').on(t.tipo, t.refId) })
)

// ── Almoxarifado (estoque de máquinas Odin Compressores, portado do odincrm) ──
// Prefixo `estoque*` pra não colidir com `maquinasCliente` (máquinas já
// instaladas no cliente, pós-venda/manutenção — conceito totalmente
// diferente) nem com o router `maquinas.ts` já existente no Joitec CRM.
export const estoquePortaPallets = sqliteTable(
  'estoque_porta_pallets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    codigo: text('codigo').notNull(),
    andaresCount: integer('andares_count').notNull().default(1),
    observacoes: text('observacoes'),
    // Estante de prateleira (João, 2026-12-16): cada vaga é uma caixa
    // (andar = nível, posição = caixa), código E01-3-C04 (0225).
    tipo: text('tipo', { enum: ['porta_pallet', 'estante'] }).notNull().default('porta_pallet'),
    legacyRackId: integer('legacy_rack_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ empresaCodigoUnique: unique().on(t.empresaId, t.codigo) })
)

// Capacidade em unidades: uma máquina "pequena" consome 1, uma "grande"
// consome a vaga inteira (2) — mesma regra do odincrm.
export const estoqueVagas = sqliteTable(
  'estoque_vagas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    portaPalletId: integer('porta_pallet_id').notNull().references(() => estoquePortaPallets.id, { onDelete: 'cascade' }),
    andar: integer('andar').notNull(),
    posicao: integer('posicao').notNull(),
    capacidade: integer('capacidade').notNull().default(2),
    // Caixa de estante: mínimo do item da caixa (abaixo = repor) (0225).
    minimo: real('minimo'),
    itemMinimo: text('item_minimo'),
    legacySlotId: integer('legacy_slot_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ rackAndarPosicaoUnique: unique().on(t.portaPalletId, t.andar, t.posicao) })
)

export const estoqueMaquinas = sqliteTable(
  'estoque_maquinas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    numeroSerie: text('numero_serie').notNull(),
    modelo: text('modelo'),
    voltagem: text('voltagem'),
    pressaoBar: text('pressao_bar'),
    // Container em que veio da China (2026-12-11).
    container: text('container'),
    porte: text('porte', { enum: ['pequeno', 'medio', 'grande'] }).notNull().default('pequeno'),
    status: text('status', { enum: ['estoque', 'reservada', 'alocada', 'vendida'] }).notNull().default('estoque'),
    vagaId: integer('vaga_id').references(() => estoqueVagas.id, { onDelete: 'set null' }),
    // Em qual pallet da vaga ela está (1 ou 2). Máquina grande ocupa os dois → null.
    pallet: integer('pallet'),
    ordemId: integer('ordem_id').references(() => ordens.id, { onDelete: 'set null' }),
    dataEntrada: text('data_entrada'),
    observacoes: text('observacoes'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    legacyMaquinaId: integer('legacy_maquina_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ empresaSerieUnique: unique().on(t.empresaId, t.numeroSerie) })
)

// Por onde cada máquina passou nos porta-pallets (lib/estoqueVagas.ts).
// `local` e `numeroSerie` em texto: continuam legíveis mesmo com a vaga ou
// a máquina excluída.
export const estoqueMovimentos = sqliteTable('estoque_movimentos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  maquinaId: integer('maquina_id').references(() => estoqueMaquinas.id, { onDelete: 'set null' }),
  numeroSerie: text('numero_serie').notNull(),
  tipo: text('tipo', { enum: ['entrada', 'saida', 'reservada', 'desvinculada'] }).notNull(),
  local: text('local').notNull(),
  motivo: text('motivo'),
  ordemId: integer('ordem_id'),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  // Quantidade movida (peças) e o pedido de mudança que gerou (0222).
  quantidade: real('quantidade'),
  pedidoId: integer('pedido_id'),
})

// Pedido de mudança do almoxarifado (João, 2026-12-14): mover ou retirar um
// item/máquina de uma posição. Fica pendente até alguém marcar "feito" — aí
// o sistema faz a mudança e grava no histórico (estoque_movimentos).
export const estoquePedidosMudanca = sqliteTable('estoque_pedidos_mudanca', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  tipo: text('tipo', { enum: ['mover', 'retirar'] }).notNull(),
  itemCodigo: text('item_codigo').notNull(),
  itemNome: text('item_nome'),
  maquinaId: integer('maquina_id').references(() => estoqueMaquinas.id, { onDelete: 'set null' }),
  pecaId: integer('peca_id'),
  origem: text('origem'),
  destinoVagaId: integer('destino_vaga_id').references(() => estoqueVagas.id, { onDelete: 'set null' }),
  destinoPallet: integer('destino_pallet'),
  destino: text('destino'),
  quantidade: real('quantidade'),
  motivo: text('motivo'),
  status: text('status', { enum: ['pendente', 'feito', 'cancelado'] }).notNull().default('pendente'),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  feitoPor: integer('feito_por').references(() => users.id, { onDelete: 'set null' }),
  feitoEm: text('feito_em'),
  obsExecucao: text('obs_execucao'),
})

// Catálogo de referência de modelos — sugere/preenche o campo "modelo" ao
// cadastrar uma máquina em estoque.
export const estoqueCatalogoModelos = sqliteTable(
  'estoque_catalogo_modelos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    categoria: text('categoria').notNull(),
    linha: text('linha'),
    modelo: text('modelo').notNull(),
    especificacoes: text('especificacoes'),
    // Quantas máquinas desse modelo cabem num pallet (João, 2026-12-14: "SEC30
    // cabe 3 por pallet"). Cada vaga continua com 2 pallets.
    porPallet: integer('por_pallet').notNull().default(1),
    legacyCatalogoId: integer('legacy_catalogo_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ empresaModeloUnique: unique().on(t.empresaId, t.modelo) })
)

// Almoxarifado de peças (Joitec e Odin Tubos, 2026-12-14): um item do SAP
// guardado num pallet de uma vaga. Tirar da vaga apaga a linha (o histórico
// fica em estoque_movimentos, com o código do item em numero_serie).
export const estoquePecas = sqliteTable('estoque_pecas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  vagaId: integer('vaga_id').notNull().references(() => estoqueVagas.id, { onDelete: 'cascade' }),
  pallet: integer('pallet').notNull().default(1),
  itemCodigo: text('item_codigo').notNull(),
  itemNome: text('item_nome'),
  quantidade: real('quantidade'),
  observacoes: text('observacoes'),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const estoquePecasRelations = relations(estoquePecas, ({ one }) => ({
  vaga: one(estoqueVagas, { fields: [estoquePecas.vagaId], references: [estoqueVagas.id] }),
}))

export const estoquePortaPalletsRelations = relations(estoquePortaPallets, ({ one, many }) => ({
  empresa: one(empresas, { fields: [estoquePortaPallets.empresaId], references: [empresas.id] }),
  vagas: many(estoqueVagas),
}))

export const estoqueVagasRelations = relations(estoqueVagas, ({ one, many }) => ({
  portaPallet: one(estoquePortaPallets, { fields: [estoqueVagas.portaPalletId], references: [estoquePortaPallets.id] }),
  maquinas: many(estoqueMaquinas),
  pecas: many(estoquePecas),
}))

export const estoqueMaquinasRelations = relations(estoqueMaquinas, ({ one }) => ({
  empresa: one(empresas, { fields: [estoqueMaquinas.empresaId], references: [empresas.id] }),
  vaga: one(estoqueVagas, { fields: [estoqueMaquinas.vagaId], references: [estoqueVagas.id] }),
  ordem: one(ordens, { fields: [estoqueMaquinas.ordemId], references: [ordens.id] }),
  criadoPorUser: one(users, { fields: [estoqueMaquinas.criadoPor], references: [users.id] }),
}))

export const estoqueCatalogoModelosRelations = relations(estoqueCatalogoModelos, ({ one }) => ({
  empresa: one(empresas, { fields: [estoqueCatalogoModelos.empresaId], references: [empresas.id] }),
}))

// ── Visitas de campo (Odin Compressores, portado do odincrm "FieldTrack") ──
// `visitasClientes` é opcional/informativo (só 3 cadastrados no odincrm
// real) — a maioria das visitas usa os campos de texto livre
// (nomeEmpresa/pessoaContato/telefoneContato) direto na visita, sem vínculo
// a um cliente formal. Prefixo `visitas*` pra não colidir com `clientes`
// (a base de clientes "de verdade" do funil de vendas, conceito diferente).
export const visitasClientes = sqliteTable('visitas_clientes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  nome: text('nome').notNull(),
  cnpj: text('cnpj'),
  nomeContato: text('nome_contato'),
  telefoneContato: text('telefone_contato'),
  endereco: text('endereco'),
  cidade: text('cidade'),
  estado: text('estado'),
  lat: real('lat'),
  lng: real('lng'),
  segmento: text('segmento'),
  observacoes: text('observacoes'),
  vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  legacyClienteId: integer('legacy_cliente_id').unique(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const visitas = sqliteTable(
  'visitas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id),
    clienteId: integer('cliente_id').references(() => visitasClientes.id, { onDelete: 'set null' }),
    clienteNome: text('cliente_nome'),
    dataVisita: text('data_visita').notNull(),
    checkinEm: text('checkin_em'),
    checkoutEm: text('checkout_em'),
    latCheckin: real('lat_checkin'),
    lngCheckin: real('lng_checkin'),
    nomeEmpresa: text('nome_empresa'),
    pessoaContato: text('pessoa_contato'),
    telefoneContato: text('telefone_contato'),
    endereco: text('endereco'),
    // Texto livre com sugestões no front (Prospecção de clientes | Visita
    // marketing | Manutenção | Pós venda) — igual ao odincrm original.
    objetivo: text('objetivo'),
    // '' (null aqui)=Em andamento | gerar_proposta | follow_up |
    // sem_interesse | nao_encontrado — mesmos valores do odincrm.
    resultado: text('resultado'),
    proximoPasso: text('proximo_passo'),
    dataRetorno: text('data_retorno'),
    observacoes: text('observacoes'),
    planejada: integer('planejada', { mode: 'boolean' }).notNull().default(false),
    propostaItens: text('proposta_itens'),
    propostaPagamento: text('proposta_pagamento'),
    propostaComissao: text('proposta_comissao'),
    propostaRevenda: text('proposta_revenda'),
    convertidoParaPropostaId: integer('convertido_para_proposta_id').references(() => propostas.id, { onDelete: 'set null' }),
    legacyVisitaId: integer('legacy_visita_id').unique(),
    // Parada do Roteiro do dia que originou a visita (null = visita antiga,
    // de antes do roteiro, ou registrada com a trava desligada). Uma parada
    // de "área de prospecção" pode ter várias visitas.
    roteiroParadaId: integer('roteiro_parada_id').references((): AnySQLiteColumn => roteiroParadas.id, { onDelete: 'set null' }),
    // Distância em metros entre o GPS do check-in e o ponto da parada — só
    // informativa (relatório "longe do cliente"), não bloqueia: GPS falha
    // dentro de galpão e a localização do cliente pode ser aproximada.
    distanciaParadaM: real('distancia_parada_m'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaVendedorIdx: index('visitas_empresa_vendedor_idx').on(t.empresaId, t.vendedorId),
  })
)

// ── Roteiro do dia (Odin Compressores, vendedores externos) ──────────────
// Pedido do João, 2026-10-22: vendedor monta o roteiro na véspera (sai de
// casa → paradas → volta), gestor aprova, e com a trava ligada só dá pra
// registrar visita em parada de roteiro aprovado. Caminho calculado de
// graça no próprio CRM (distância em linha reta, ver lib/roteiro.ts).
export const roteiros = sqliteTable(
  'roteiros',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id),
    data: text('data').notNull(), // YYYY-MM-DD (dia do roteiro, Brasília)
    status: text('status', { enum: ['rascunho', 'enviado', 'aprovado', 'devolvido'] }).notNull().default('rascunho'),
    horaSaida: text('hora_saida').notNull().default('08:00'),
    kmPrevisto: real('km_previsto'),
    enviadoEm: text('enviado_em'), // UTC
    aprovadoEm: text('aprovado_em'), // UTC
    aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
    aprovacaoAutomatica: integer('aprovacao_automatica', { mode: 'boolean' }).notNull().default(false),
    comentarioGestor: text('comentario_gestor'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    vendedorDataUq: unique('roteiros_vendedor_data_uq').on(t.vendedorId, t.data),
    empresaDataIdx: index('roteiros_empresa_data_idx').on(t.empresaId, t.data),
  })
)

export const roteiroParadas = sqliteTable(
  'roteiro_paradas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    roteiroId: integer('roteiro_id').notNull().references(() => roteiros.id, { onDelete: 'cascade' }),
    ordem: integer('ordem').notNull().default(0),
    // 'cliente' = empresa específica | 'prospeccao' = área (bairro/cidade)
    // onde o vendedor bate de porta em porta — cada empresa nova visitada
    // ali vira uma visita ligada a esta parada.
    tipo: text('tipo', { enum: ['cliente', 'prospeccao'] }).notNull().default('cliente'),
    nome: text('nome').notNull(),
    endereco: text('endereco'),
    cidade: text('cidade'),
    lat: real('lat'),
    lng: real('lng'),
    // De onde veio o ponto no mapa: GPS de visita anterior (preciso),
    // endereço (OpenStreetMap), só a cidade (aproximado) ou marcado à mão.
    localizacaoFonte: text('localizacao_fonte', { enum: ['gps_visita', 'endereco', 'cidade', 'manual'] }),
    objetivo: text('objetivo').notNull(),
    motivoSugestao: text('motivo_sugestao'), // ex. "Retorno combinado", "Proposta parada há 12 dias"
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    quantidadePrevista: integer('quantidade_prevista'), // só prospecção
    status: text('status', { enum: ['pendente', 'visitada', 'pulada'] }).notNull().default('pendente'),
    motivoPulo: text('motivo_pulo'),
    // Visita extra pedida no dia (fora do roteiro aprovado) — só libera o
    // registro depois que o gestor aprova.
    extra: integer('extra', { mode: 'boolean' }).notNull().default(false),
    extraStatus: text('extra_status', { enum: ['pendente', 'aprovada', 'recusada'] }),
    extraJustificativa: text('extra_justificativa'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    roteiroIdx: index('roteiro_paradas_roteiro_idx').on(t.roteiroId),
  })
)

export const roteirosRelations = relations(roteiros, ({ one, many }) => ({
  vendedor: one(users, { fields: [roteiros.vendedorId], references: [users.id] }),
  paradas: many(roteiroParadas),
}))

export const roteiroParadasRelations = relations(roteiroParadas, ({ one, many }) => ({
  roteiro: one(roteiros, { fields: [roteiroParadas.roteiroId], references: [roteiros.id] }),
  visitas: many(visitas),
}))

export const visitasClientesRelations = relations(visitasClientes, ({ one, many }) => ({
  empresa: one(empresas, { fields: [visitasClientes.empresaId], references: [empresas.id] }),
  vendedor: one(users, { fields: [visitasClientes.vendedorId], references: [users.id] }),
  visitas: many(visitas),
}))

export const visitasRelations = relations(visitas, ({ one }) => ({
  empresa: one(empresas, { fields: [visitas.empresaId], references: [empresas.id] }),
  vendedor: one(users, { fields: [visitas.vendedorId], references: [users.id] }),
  cliente: one(visitasClientes, { fields: [visitas.clienteId], references: [visitasClientes.id] }),
  propostaConvertida: one(propostas, { fields: [visitas.convertidoParaPropostaId], references: [propostas.id] }),
  roteiroParada: one(roteiroParadas, { fields: [visitas.roteiroParadaId], references: [roteiroParadas.id] }),
}))

// ── Configurações (Odin Compressores, portado do odincrm "settings") ──
// Três listas de referência simples — mesmo padrão de `revendas`.
export const condicoesPagamento = sqliteTable(
  'condicoes_pagamento',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    nome: text('nome').notNull(),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    legacyCondicaoId: integer('legacy_condicao_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ empresaNomeUnique: unique().on(t.empresaId, t.nome) })
)

export const transportadorasOdin = sqliteTable(
  'transportadoras_odin',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    nome: text('nome').notNull(),
    telefoneContato: text('telefone_contato'),
    observacoes: text('observacoes'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    legacyTransportadoraId: integer('legacy_transportadora_id').unique(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ empresaNomeUnique: unique().on(t.empresaId, t.nome) })
)

export const modelosEmailOdin = sqliteTable('modelos_email_odin', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  nome: text('nome').notNull(),
  assunto: text('assunto').notNull(),
  mensagem: text('mensagem').notNull(),
  etapa: text('etapa'),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  legacyModeloId: integer('legacy_modelo_id').unique(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// ── Marketing: Arquivos/Mídia ───────────────────────────────────────────────
// Biblioteca de arquivos (fotos/vídeos/PDFs) por empresa — pasta em árvore
// (parentId nullable = raiz), só admin cria pasta/sobe arquivo (checado no
// router); ver/listar/baixar é liberado pra QUALQUER usuário autenticado da
// mesma empresa, sem passar por Permissões (ver FEATURES_SEMPRE_LIBERADAS
// em client/src/components/Sidebar.tsx). Pedido do João, 2026-09-04, pra
// centralizar material de marketing/mídia que hoje circula solto por
// WhatsApp/e-mail. Nome do item na sidebar entra dentro do grupo "Marketing"
// (grupo já existe, configurado em Grupos da Sidebar).
export const marketingPastas = sqliteTable(
  'marketing_pastas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    nome: text('nome').notNull(),
    pastaPaiId: integer('pasta_pai_id').references((): AnySQLiteColumn => marketingPastas.id, { onDelete: 'cascade' }),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    // Cópia no Google Drive (lib/googleDriveSync.ts, 2026-10-21): id da pasta
    // espelho e se precisa (re)sincronizar nome/lugar. Nasce pendente.
    driveFolderId: text('drive_folder_id'),
    driveSyncPendente: integer('drive_sync_pendente', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => ({
    empresaPastaPaiIdx: index('marketing_pastas_empresa_pasta_pai_idx').on(t.empresaId, t.pastaPaiId),
  })
)

// Nome randomizado em disco (uuid + extensão), nome original só no banco —
// mesmo motivo de devolucaoAnexos/ordemAnexos: evita link adivinhável em
// /uploads (servido sem login).
export const marketingArquivos = sqliteTable(
  'marketing_arquivos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    pastaId: integer('pasta_id').references(() => marketingPastas.id, { onDelete: 'cascade' }),
    nomeOriginal: text('nome_original').notNull(),
    nomeArmazenado: text('nome_armazenado').notNull(),
    tipoArquivo: text('tipo_arquivo'),
    tamanhoBytes: integer('tamanho_bytes'),
    // Quando true, quem não é admin só visualiza (rota autenticada
    // /marketing-arquivo/:id/conteudo, sem revelar o nome_armazenado real) —
    // não tem botão de baixar e o caminho de /uploads não é mandado pro
    // front. Admin sempre pode baixar de qualquer jeito, mesmo marcado.
    // Pedido do João, 2026-09-04. Não é uma trava perfeita (print de tela
    // sempre existe), é só tirar o download fácil pelo próprio sistema.
    somenteVisualizacao: integer('somente_visualizacao', { mode: 'boolean' }).notNull().default(false),
    enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    // Cópia no Google Drive — ver marketingPastas.driveFolderId. Tentativas
    // limita o reenvio de um arquivo que falha sempre (ex.: sumiu do disco).
    driveFileId: text('drive_file_id'),
    driveSyncPendente: integer('drive_sync_pendente', { mode: 'boolean' }).notNull().default(true),
    driveTentativas: integer('drive_tentativas').notNull().default(0),
    driveErro: text('drive_erro'),
  },
  (t) => ({
    empresaPastaIdx: index('marketing_arquivos_empresa_pasta_idx').on(t.empresaId, t.pastaId),
    drivePendenteIdx: index('idx_marketing_arquivos_drive_pendente').on(t.driveSyncPendente),
  })
)

// Um registro por (download), não por (usuário, arquivo) — o mesmo usuário
// pode baixar de novo depois e o João quer ver "quando" cada baixada
// aconteceu, não só "se já baixou alguma vez". Gravado quando o front chama
// `marketing.registrarDownload` no clique do link de download (não é uma
// trava de acesso, é só o registro — pedido veio com a ressalva "se
// conseguir").
export const marketingArquivoDownloads = sqliteTable(
  'marketing_arquivo_downloads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    arquivoId: integer('arquivo_id').notNull().references(() => marketingArquivos.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    baixadoEm: text('baixado_em').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    arquivoIdx: index('marketing_arquivo_downloads_arquivo_idx').on(t.arquivoId),
  })
)

// Controle de acesso por pasta (Arquivos/Mídia) — pedido do João, 2026-09-11:
// "quero controlar pra quem de fato vai ter acesso a esse conteúdo". Sem
// nenhuma linha pra uma pasta = aberta pra todo mundo da empresa (o
// comportamento de sempre — pastas já existentes não mudam). Com 1+ linha,
// só quem está listado (mais superAdmin, que sempre vê tudo) enxerga a
// pasta e o que tem dentro. Ver assertPodeVerPasta em marketing.ts.
// Google Drive de Arquivos/Mídia (2026-10-21, pedido do João): UMA conta
// Google pro CRM inteiro (joitecpublicidade@gmail.com), escopo drive.file —
// o app só enxerga o que ele mesmo criou. Refresh token criptografado
// (lib/googleDrive.ts). Linha única (id = 1).
export const googleDriveConexao = sqliteTable('google_drive_conexao', {
  id: integer('id').primaryKey(),
  email: text('email'),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  // "Arquivos CRM" (pastas das empresas, abertas pra quem tem o link) e
  // "Arquivos CRM - Restritos" (pastas com controle de acesso, sem link).
  raizFolderId: text('raiz_folder_id'),
  restritosFolderId: text('restritos_folder_id'),
  conectadoPor: integer('conectado_por').references(() => users.id, { onDelete: 'set null' }),
  conectadoEm: text('conectado_em').notNull().default(sql`(datetime('now'))`),
})

// Pasta de cada empresa no Drive — uma dentro de "Arquivos CRM" e outra
// dentro de "Arquivos CRM - Restritos".
export const googleDriveEmpresas = sqliteTable('google_drive_empresas', {
  empresaId: integer('empresa_id').primaryKey().references(() => empresas.id, { onDelete: 'cascade' }),
  folderId: text('folder_id'),
  restritosFolderId: text('restritos_folder_id'),
})

export const marketingPastaAcessos = sqliteTable(
  'marketing_pasta_acessos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pastaId: integer('pasta_id').notNull().references(() => marketingPastas.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pastaUsuario: unique().on(t.pastaId, t.userId),
    pastaIdx: index('marketing_pasta_acessos_pasta_idx').on(t.pastaId),
  })
)

export const marketingPastasRelations = relations(marketingPastas, ({ one, many }) => ({
  empresa: one(empresas, { fields: [marketingPastas.empresaId], references: [empresas.id] }),
  pastaPai: one(marketingPastas, { fields: [marketingPastas.pastaPaiId], references: [marketingPastas.id] }),
  criadoPorUser: one(users, { fields: [marketingPastas.criadoPor], references: [users.id] }),
  arquivos: many(marketingArquivos),
  acessos: many(marketingPastaAcessos),
}))

export const marketingPastaAcessosRelations = relations(marketingPastaAcessos, ({ one }) => ({
  pasta: one(marketingPastas, { fields: [marketingPastaAcessos.pastaId], references: [marketingPastas.id] }),
  user: one(users, { fields: [marketingPastaAcessos.userId], references: [users.id] }),
}))

export const marketingArquivosRelations = relations(marketingArquivos, ({ one, many }) => ({
  empresa: one(empresas, { fields: [marketingArquivos.empresaId], references: [empresas.id] }),
  pasta: one(marketingPastas, { fields: [marketingArquivos.pastaId], references: [marketingPastas.id] }),
  enviadoPorUser: one(users, { fields: [marketingArquivos.enviadoPor], references: [users.id] }),
  downloads: many(marketingArquivoDownloads),
}))

export const marketingArquivoDownloadsRelations = relations(marketingArquivoDownloads, ({ one }) => ({
  arquivo: one(marketingArquivos, { fields: [marketingArquivoDownloads.arquivoId], references: [marketingArquivos.id] }),
  user: one(users, { fields: [marketingArquivoDownloads.userId], references: [users.id] }),
}))

// ── Requisição Posto (abastecimento) ────────────────────────────────────────
// Digitaliza a planilha "REQUISIÇÃO POSTO" que o Financeiro/Compras já usa
// pra controlar abastecimento de motorista/colaborador de qualquer empresa
// do grupo — pedido do João, 2026-09-15. Cross-empresa por design (mesmo
// padrão de financeiro.ts/painelResumo): quem tem a permissão
// `requisicao_posto` vê e lança pra TODAS as empresas numa tela só, sem
// trocar de empresa ativa — o Financeiro precisa da visão do grupo inteiro,
// não só da empresa que está selecionada no momento.
//
// Colaborador NÃO tem login próprio no CRM (é motorista/operacional, não
// vendedor) — quem lança é sempre alguém do Financeiro/Compras, escolhendo
// o nome num menu. Lista de colaboradores/placas começa vazia; quem tiver
// a permissão cadastra conforme for precisando (mesmo gesto de "adicionar
// opção nova" que a planilha do Google Sheets já tinha nos menus dela).
export const requisicaoPostoColaboradores = sqliteTable('requisicao_posto_colaboradores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Placas não são amarradas a uma empresa — lista única compartilhada (mesmo
// jeito da planilha original, onde um carro podia aparecer associado a
// nomes de empresas diferentes ao longo do tempo). Pedido explícito do
// João, 2026-09-15.
export const requisicaoPostoVeiculos = sqliteTable('requisicao_posto_veiculos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  placa: text('placa').notNull().unique(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const requisicaoPosto = sqliteTable(
  'requisicao_posto',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    colaboradorId: integer('colaborador_id').notNull().references(() => requisicaoPostoColaboradores.id),
    veiculoId: integer('veiculo_id').notNull().references(() => requisicaoPostoVeiculos.id),
    data: text('data').notNull(), // YYYY-MM-DD
    valor: real('valor').notNull(),
    // "Canhoto" = comprovante físico do abastecimento — controla se já foi
    // entregue pro Financeiro (nem sempre acontece no mesmo dia do
    // lançamento). Começa como não entregue, alguém marca depois.
    canhotoEntregue: integer('canhoto_entregue', { mode: 'boolean' }).notNull().default(false),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    dataIdx: index('requisicao_posto_data_idx').on(t.data),
  })
)

// ── Cartão de Crédito (gastos do vendedor externo) ──────────────────────────
// Controle de gastos com cartão corporativo pro vendedor EXTERNO da Odin
// Compressores (`canalVenda: 'visitas'` já é exatamente essa distinção —
// ver comentário em `users`, campo criado pro Painel de TV mas que já
// separa quem faz visita de quem só atende lead do site). Pedido do João,
// 2026-09-15: cada gasto precisa vir com nota fiscal/cupom fiscal anexado
// (pelo menos 1 arquivo, checado no router), pra dar pro admin principal
// (superAdmin) fechar relatório do mês sem ficar cobrando comprovante
// separado por WhatsApp.
export const cartaoGastos = sqliteTable('cartao_gastos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  data: text('data').notNull(), // YYYY-MM-DD, data do gasto (não do lançamento)
  valor: real('valor').notNull(),
  categoria: text('categoria', {
    enum: ['combustivel', 'alimentacao', 'hospedagem', 'pedagio', 'estacionamento', 'manutencao', 'outro'],
  }),
  descricao: text('descricao'),
  // Pago no cartão ou em dinheiro (João, 2026-11-25; migração 0187).
  formaPagamento: text('forma_pagamento', { enum: ['cartao', 'dinheiro'] }).notNull().default('cartao'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

// Mesmo shape de devolucaoAnexos (urlArquivo já pronto pra servir, nome
// aleatorizado no disco — ver rota /upload/cartao-anexo). Mais de um anexo
// por gasto porque às vezes vem nota fiscal E cupom separados.
export const cartaoGastoAnexos = sqliteTable('cartao_gasto_anexos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  gastoId: integer('gasto_id').notNull().references(() => cartaoGastos.id, { onDelete: 'cascade' }),
  urlArquivo: text('url_arquivo').notNull(),
  nomeArquivo: text('nome_arquivo').notNull(),
  tipoArquivo: text('tipo_arquivo'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const cartaoGastosRelations = relations(cartaoGastos, ({ one, many }) => ({
  vendedor: one(users, { fields: [cartaoGastos.vendedorId], references: [users.id] }),
  anexos: many(cartaoGastoAnexos),
}))

export const cartaoGastoAnexosRelations = relations(cartaoGastoAnexos, ({ one }) => ({
  gasto: one(cartaoGastos, { fields: [cartaoGastoAnexos.gastoId], references: [cartaoGastos.id] }),
}))

// ── Liberação de Crédito (Financeiro, cross-empresa) ────────────────────────
// Pedido do João, 2026-09-24: registro de "liberei esse cliente pra comprar
// mesmo com pendência/limite estourado" — feito por alguém do Financeiro
// que atende as 4 empresas do grupo de uma vez (mesmo padrão cross-empresa
// de requisicaoPosto/grupo_odin: sem trava de empresaId no router, só a
// permissão 'liberacao_credito' concedida em Permissões decide quem usa).
// empresaId/vendedorId são um SNAPSHOT do cliente no momento da liberação —
// de propósito não seguem se o cliente trocar de vendedor depois, pro
// relatório continuar mostrando quem era o vendedor responsável na hora.
export const liberacoesCredito = sqliteTable(
  'liberacoes_credito',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    // Texto livre — nem sempre é alguém com login no CRM (às vezes é uma
    // liberação combinada por telefone com a diretoria), então não é FK.
    quemLiberou: text('quem_liberou').notNull(),
    motivo: text('motivo').notNull(),
    // 'liberado' é o default pra não mudar o sentido de nenhuma linha já
    // existente (essa tela sempre foi só lançamento de liberação de
    // verdade). 'negado' só passa a existir a partir da Consulta/
    // Solicitação de Crédito (que também registra a negativa aqui, pra
    // virar histórico único) — a tela de lançamento direto (`criar`
    // abaixo) nunca lança 'negado'. Pedido do João, 2026-10-01.
    status: text('status', { enum: ['liberado', 'negado'] }).notNull().default('liberado'),
    // Só preenchido quando vem de uma Solicitação de Crédito respondida — o
    // lançamento direto nunca pediu valor.
    valorLiberado: real('valor_liberado'),
    // Rastreia de qual solicitação essa linha veio, quando aplicável — só
    // pra auditoria, nenhuma tela depende disso pra funcionar.
    origemSolicitacaoId: integer('origem_solicitacao_id').references(() => solicitacoesCredito.id, { onDelete: 'set null' }),
    // Anexo único e opcional (comprovante da liberação, se tiver) — mesmo
    // shape de cartaoGastoAnexos, só que direto na linha por ser 0-ou-1.
    urlArquivo: text('url_arquivo'),
    nomeArquivo: text('nome_arquivo'),
    tipoArquivo: text('tipo_arquivo'),
    // Registros de liberação (2026-11-13): sempre com um celular; editável.
    celular: text('celular'),
    editadoEm: text('editado_em'),
    editadoPor: integer('editado_por').references(() => users.id),
    criadoPor: integer('criado_por').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('liberacoes_credito_cliente_idx').on(t.clienteId),
    createdAtIdx: index('liberacoes_credito_created_at_idx').on(t.createdAt),
  })
)

export const liberacoesCreditoRelations = relations(liberacoesCredito, ({ one }) => ({
  cliente: one(clientes, { fields: [liberacoesCredito.clienteId], references: [clientes.id] }),
  empresa: one(empresas, { fields: [liberacoesCredito.empresaId], references: [empresas.id] }),
  vendedor: one(users, { fields: [liberacoesCredito.vendedorId], references: [users.id] }),
  criador: one(users, { fields: [liberacoesCredito.criadoPor], references: [users.id] }),
}))

// ── Consulta/Solicitação de Crédito ─────────────────────────────────────────
// Diferente de `liberacoesCredito` acima (que é só um registro direto, o
// financeiro lança já decidido) — aqui é o fluxo completo pedido→resposta:
// o vendedor abre a solicitação com tudo que tem sobre o cliente (inclusive
// anexos — print, áudio, vídeo), e quem cuida do financeiro (feature
// 'solicitacao_credito' em Permissões) responde com a decisão. Pedido do
// João, 2026-10-01. As duas telas convivem — essa não substitui a outra.
export const solicitacoesCredito = sqliteTable(
  'solicitacoes_credito',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    // Sem cadastro (só Odin Compressores, João 2026-11-27): o vendedor manda
    // só o CNPJ — cliente_id fica vazio e vale cnpj_avulso/nome_avulso.
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'cascade' }),
    cnpjAvulso: text('cnpj_avulso'),
    nomeAvulso: text('nome_avulso'),
    vendedorSolicitanteId: integer('vendedor_solicitante_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['pendente', 'liberado', 'negado'] }).notNull().default('pendente'),
    // 'consulta' cai na fila normal (Consulta/Solicitação de Crédito,
    // vira linha em Liberação de Crédito > Lançamentos quando respondida);
    // 'limite' cai na aba "Limites" de Liberação de Crédito — fila à parte,
    // não gera linha em Lançamentos (ver responder() em
    // solicitacaoCredito.ts). `tipoConsulta` só existe pra tipo='consulta':
    // 'geral' é o fluxo de sempre (libera/nega com valor); 'limpo' é só
    // confirmar se o cliente está limpo ou não, sem valor nenhum. Pedido do
    // João, 2026-10-05.
    // 'pagamento' (2026-12-10): confirmar pagamento de cliente SEM pedido — o
    // valor fica em valorSolicitado; liberado = dinheiro caiu, negado = golpe
    // (valor perdido). Não preenche valorLiberado (não é limite de crédito).
    tipo: text('tipo', { enum: ['consulta', 'limite', 'pagamento'] }).notNull().default('consulta'),
    tipoConsulta: text('tipo_consulta', { enum: ['geral', 'limpo'] }),
    // Preenchido pelo vendedor na hora de abrir.
    valorSolicitado: real('valor_solicitado'),
    informacoesFiscais: text('informacoes_fiscais'),
    observacoes: text('observacoes'),
    // Preenchido pelo financeiro na hora de responder.
    decididoPor: integer('decidido_por').references(() => users.id, { onDelete: 'set null' }),
    decididoEm: text('decidido_em'),
    valorLiberado: real('valor_liberado'),
    // Texto livre, mesmo padrão de liberacoesCredito.quemLiberou — nem
    // sempre é a mesma pessoa que está logada respondendo (ex: aprovado
    // pela diretoria, registrado pelo financeiro).
    quemLiberou: text('quem_liberou'),
    motivoResposta: text('motivo_resposta'),
    serasaObservacao: text('serasa_observacao'),
    // Resposta do financeiro (2026-11-13): primeiro se está limpo no Serasa
    // e a data da consulta; no pedido de limite, o valor do pedido de venda.
    serasaLimpo: integer('serasa_limpo', { mode: 'boolean' }),
    serasaConsultaEm: text('serasa_consulta_em'),
    valorPedido: real('valor_pedido'),
    // Pedido vindo da Cotação do CRM (cliente sem limite no SAP, venda a
    // prazo — João, 2026-11-11): liberado com valor ≥ pedido libera a
    // cotação pra gerar o pedido. Vale só aquele pedido.
    cotacaoId: integer('cotacao_id'),
    // Cliente esperando no balcão (João, 2026-12-03): o vendedor marca e o
    // pedido sobe pro topo da fila do financeiro, destacado.
    clienteBalcao: integer('cliente_balcao', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('solicitacoes_credito_cliente_idx').on(t.clienteId),
    statusIdx: index('solicitacoes_credito_status_idx').on(t.status),
  })
)

export const solicitacoesCreditoRelations = relations(solicitacoesCredito, ({ one, many }) => ({
  cliente: one(clientes, { fields: [solicitacoesCredito.clienteId], references: [clientes.id] }),
  empresa: one(empresas, { fields: [solicitacoesCredito.empresaId], references: [empresas.id] }),
  vendedorSolicitante: one(users, { fields: [solicitacoesCredito.vendedorSolicitanteId], references: [users.id] }),
  decisor: one(users, { fields: [solicitacoesCredito.decididoPor], references: [users.id] }),
  anexos: many(solicitacaoCreditoAnexos),
  respostas: many(solicitacaoCreditoRespostas),
}))

// Anexos da solicitação — vários por pedido, de qualquer tipo (print, PDF,
// áudio, vídeo), tanto do lado do vendedor (comprovantes do cliente) quanto
// do financeiro (ex: consulta do Serasa). `origem` diferencia quem anexou,
// pra render separar "anexos do pedido" de "anexos da resposta" na tela.
export const solicitacaoCreditoAnexos = sqliteTable('solicitacao_credito_anexos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  solicitacaoId: integer('solicitacao_id').notNull().references(() => solicitacoesCredito.id, { onDelete: 'cascade' }),
  origem: text('origem', { enum: ['vendedor', 'financeiro'] }).notNull(),
  urlArquivo: text('url_arquivo').notNull(),
  nomeArquivo: text('nome_arquivo').notNull(),
  tipoArquivo: text('tipo_arquivo'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const solicitacaoCreditoAnexosRelations = relations(solicitacaoCreditoAnexos, ({ one }) => ({
  solicitacao: one(solicitacoesCredito, { fields: [solicitacaoCreditoAnexos.solicitacaoId], references: [solicitacoesCredito.id] }),
}))

// Histórico de TODAS as respostas de uma solicitação — antes só dava pra
// responder uma vez (status saía de 'pendente' e travava pra sempre). Agora
// o Financeiro pode reabrir e dar uma segunda análise (ex: cliente quitou o
// boleto que motivou a negativa) sem perder o registro da primeira decisão.
// A linha principal (`solicitacoesCredito.status`/`motivoResposta`/etc)
// sempre reflete a resposta MAIS RECENTE — quem já lê direto da linha
// (fila do financeiro, meusPedidos, Liberação de Crédito > Lançamentos)
// continua funcionando sem mudança. Pedido do João, 2026-10-14.
export const solicitacaoCreditoRespostas = sqliteTable('solicitacao_credito_respostas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  solicitacaoId: integer('solicitacao_id').notNull().references(() => solicitacoesCredito.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['liberado', 'negado'] }).notNull(),
  valorLiberado: real('valor_liberado'),
  quemLiberou: text('quem_liberou').notNull(),
  motivoResposta: text('motivo_resposta').notNull(),
  serasaObservacao: text('serasa_observacao'),
  decididoPor: integer('decidido_por').references(() => users.id, { onDelete: 'set null' }),
  decididoEm: text('decidido_em').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const solicitacaoCreditoRespostasRelations = relations(solicitacaoCreditoRespostas, ({ one }) => ({
  solicitacao: one(solicitacoesCredito, { fields: [solicitacaoCreditoRespostas.solicitacaoId], references: [solicitacoesCredito.id] }),
  decisor: one(users, { fields: [solicitacaoCreditoRespostas.decididoPor], references: [users.id] }),
}))

// ── Instagram (captação de leads via Direct) ────────────────────────────────
// Pedido do João, 2026-09-21. UM Meta App só, compartilhado por todas as
// empresas (webhook único — ver server/src/routes/instagram.ts); cada
// empresa conecta a própria conta profissional do Instagram (vinculada a
// uma Página do Facebook) via OAuth, e o evento que chega no webhook é
// roteado pra empresa certa batendo `ig_business_account_id`/`ig_page_id`
// contra esta tabela. 1 conexão por empresa (`.unique()` em empresaId) —
// reconectar substitui a anterior, não acumula.
export const instagramAccounts = sqliteTable('instagram_accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().unique().references(() => empresas.id, { onDelete: 'cascade' }),
  igBusinessAccountId: text('ig_business_account_id').notNull(),
  igPageId: text('ig_page_id').notNull(),
  igUsername: text('ig_username'),
  // Token de página de longa duração, sempre criptografado (AES-256-GCM,
  // ver lib/crypto.ts) — nunca texto puro, mesmo sendo a primeira integração
  // deste CRM a fazer isso (GoTo/Brevo guardam token/API key em texto puro
  // hoje; aqui o próprio pedido do João foi explícito sobre isso).
  pageAccessTokenEnc: text('page_access_token_enc').notNull(),
  status: text('status', { enum: ['conectado', 'erro', 'desconectado'] }).notNull().default('conectado'),
  connectedAt: text('connected_at').notNull().default(sql`(datetime('now'))`),
  connectedBy: integer('connected_by').references(() => users.id, { onDelete: 'set null' }),
})

// Configuração da automação por empresa, editável na própria tela de
// Configurações (Integrações > Instagram). `triggerKeywords` guarda um JSON
// (array de strings) — texto livre porque SQLite não tem tipo array nativo,
// mesmo padrão usado noutras colunas "lista" deste schema (ex: nenhuma hoje
// como array real, mas é a saída padrão do projeto pra isso: JSON.stringify
// na escrita, JSON.parse na leitura, ver instagram.ts router).
export const instagramAutomationSettings = sqliteTable('instagram_automation_settings', {
  empresaId: integer('empresa_id').primaryKey().references(() => empresas.id, { onDelete: 'cascade' }),
  triggerKeywords: text('trigger_keywords').notNull().default('[]'),
  commentReplyMessage: text('comment_reply_message').notNull().default('Oi! Te chamei no direct 😊'),
  welcomeDmMessage: text('welcome_dm_message').notNull().default('Olá! Obrigado por entrar em contato. Já já alguém te responde por aqui.'),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const instagramAccountsRelations = relations(instagramAccounts, ({ one }) => ({
  empresa: one(empresas, { fields: [instagramAccounts.empresaId], references: [empresas.id] }),
  conectadoPorUser: one(users, { fields: [instagramAccounts.connectedBy], references: [users.id] }),
}))

export const instagramAutomationSettingsRelations = relations(instagramAutomationSettings, ({ one }) => ({
  empresa: one(empresas, { fields: [instagramAutomationSettings.empresaId], references: [empresas.id] }),
}))

export const requisicaoPostoColaboradoresRelations = relations(requisicaoPostoColaboradores, ({ one, many }) => ({
  empresa: one(empresas, { fields: [requisicaoPostoColaboradores.empresaId], references: [empresas.id] }),
  requisicoes: many(requisicaoPosto),
}))

export const requisicaoPostoRelations = relations(requisicaoPosto, ({ one }) => ({
  colaborador: one(requisicaoPostoColaboradores, { fields: [requisicaoPosto.colaboradorId], references: [requisicaoPostoColaboradores.id] }),
  veiculo: one(requisicaoPostoVeiculos, { fields: [requisicaoPosto.veiculoId], references: [requisicaoPostoVeiculos.id] }),
  criadoPorUser: one(users, { fields: [requisicaoPosto.criadoPor], references: [users.id] }),
}))

// ── Controle de Demonstrações (Odin Compressores) ───────────────────────────
// Pedido do João, 2026-09-28: substitui a planilha de máquinas enviadas pra
// cliente testar. Diferente de `devolucaoDemonstracoes` (módulo Devolução,
// Kanban com status da demonstração inteira — continua existindo, intocado):
// aqui CADA MÁQUINA tem status/prazo/retorno/venda próprios, porque uma
// máquina vendida não pode encerrar as outras da mesma nota.
//
// `demonstracoes` é o cabeçalho (1 nota fiscal de remessa = 1 linha aqui),
// `demonstracaoItens` é cada máquina enviada naquela nota, e
// `demonstracaoItemHistorico` é a "Conclusão" da planilha — virou log com
// várias entradas por máquina em vez de um campo de texto só, pra não
// perder o que foi escrito antes a cada atualização.
export const demonstracoes = sqliteTable('demonstracoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  clienteNome: text('cliente_nome').notNull(),
  clienteCidade: text('cliente_cidade'),
  clienteEstado: text('cliente_estado'),
  vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
  dataSaida: text('data_saida').notNull(), // YYYY-MM-DD
  numeroNotaSaida: text('numero_nota_saida'),
  // Prazo combinado no cadastro — copiado pra cada item na criação. Depois
  // disso só o item manda (o "Alterar prazo" mexe num item só), esse campo
  // fica como referência do que foi combinado originalmente.
  retornoPrevistoEm: text('retorno_previsto_em'),
  observacao: text('observacao'),
  criadoPorUserId: integer('criado_por_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const demonstracaoItens = sqliteTable(
  'demonstracao_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    demonstracaoId: integer('demonstracao_id').notNull().references(() => demonstracoes.id, { onDelete: 'cascade' }),
    produto: text('produto').notNull(),
    numeroSerie: text('numero_serie'),
    // 'aguardando_nf' cobre os dois lados (venda OU retorno informado sem
    // documento fiscal ainda) — o que aconteceu de fato fica no histórico.
    status: text('status', {
      enum: ['em_demonstracao', 'aguardando_nf', 'vendido', 'retorno_solicitado', 'retornado'],
    }).notNull().default('em_demonstracao'),
    retornoPrevistoEm: text('retorno_previsto_em'),
    retornoEfetivoEm: text('retorno_efetivo_em'),
    numeroNotaRetorno: text('numero_nota_retorno'),
    dataVenda: text('data_venda'),
    numeroNotaVenda: text('numero_nota_venda'),
    // Às vezes quem compra não é o mesmo cliente que ficou com a máquina em
    // teste (revenda repassa pro cliente final) — por isso separado.
    clienteVenda: text('cliente_venda'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    demonstracaoIdx: index('demonstracao_itens_demonstracao_idx').on(t.demonstracaoId),
    statusIdx: index('demonstracao_itens_status_idx').on(t.status),
  })
)

export const demonstracaoItemHistorico = sqliteTable('demonstracao_item_historico', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  itemId: integer('item_id').notNull().references(() => demonstracaoItens.id, { onDelete: 'cascade' }),
  texto: text('texto').notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const demonstracoesRelations = relations(demonstracoes, ({ one, many }) => ({
  empresa: one(empresas, { fields: [demonstracoes.empresaId], references: [empresas.id] }),
  vendedor: one(users, { fields: [demonstracoes.vendedorId], references: [users.id] }),
  criadoPorUser: one(users, { fields: [demonstracoes.criadoPorUserId], references: [users.id] }),
  itens: many(demonstracaoItens),
}))

export const demonstracaoItensRelations = relations(demonstracaoItens, ({ one, many }) => ({
  demonstracao: one(demonstracoes, { fields: [demonstracaoItens.demonstracaoId], references: [demonstracoes.id] }),
  historico: many(demonstracaoItemHistorico),
}))

export const demonstracaoItemHistoricoRelations = relations(demonstracaoItemHistorico, ({ one }) => ({
  item: one(demonstracaoItens, { fields: [demonstracaoItemHistorico.itemId], references: [demonstracaoItens.id] }),
  user: one(users, { fields: [demonstracaoItemHistorico.userId], references: [users.id] }),
}))

// ── Chat Grupo Odin ──────────────────────────────────────────────────────────
// Chat interno pra equipe inteira (as 7 empresas, sem permissão granular —
// ver FEATURES_SEMPRE_LIBERADAS em Sidebar.tsx), separado 100% da automação
// de WhatsApp (Baileys) — não chama nem depende dela em nenhum momento.
// Toda conversa nasce vinculada a um registro do CRM (lead, cliente, pedido,
// visita, consulta de crédito) OU é uma conversa direta sem vínculo — nunca
// um "bate-papo geral" solto. `tipoOrigem`+`idOrigem` genéricos de propósito,
// pra dar pra linkar outros tipos de registro no futuro sem mexer no schema
// do chat. Pedido do João, 2026-10-02 (projeto "Chat Grupo Odin", construído
// em branch separada — feature/chat-grupo-odin — testado num ambiente à
// parte antes de ir pro ar).
export const chatConversas = sqliteTable(
  'chat_conversas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipoOrigem: text('tipo_origem', {
      enum: ['lead', 'cliente', 'pedido', 'visita', 'consulta_credito', 'pix_comprovante', 'expedicao', 'direta', 'grupo'],
    }).notNull(),
    // Null quando tipoOrigem = 'direta' ou 'grupo' (conversas sem vínculo com
    // registro, só entre pessoas). Pra todo o resto é o id do registro de
    // origem.
    idOrigem: integer('id_origem'),
    // Rótulo opcional pra facilitar achar na lista (ex: nome do cliente/lead
    // no momento da criação) — snapshot, não é atualizado se o registro
    // mudar de nome depois; a tela sempre pode re-resolver o nome atual a
    // partir de tipoOrigem+idOrigem quando precisar do dado fresco. Pra
    // tipoOrigem = 'grupo' é o título que a pessoa digitou na hora de criar.
    tituloSnapshot: text('titulo_snapshot'),
    criadoPor: integer('criado_por').notNull().references(() => users.id, { onDelete: 'cascade' }),
    ultimaMensagemEm: text('ultima_mensagem_em'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    // Só usado em grupos ('grupo') — exclusão é poder de admin (ver
    // chat.ts, conversas.excluir), soft-delete pra não perder histórico à
    // toa. Conversa 'direta'/vinculada a registro não tem como excluir
    // (pedido do João, 2026-10-03: "não pode apagar, só admin mesmo").
    deletedAt: text('deleted_at'),
    // Última mensagem que já gerou o aviso "sem resposta" (avisa uma vez por mensagem).
    avisoSemRespostaMsgId: integer('aviso_sem_resposta_msg_id'),
  },
  (t) => ({
    origemIdx: index('chat_conversas_origem_idx').on(t.tipoOrigem, t.idOrigem),
  })
)

// Quem participa de cada conversa — n:n entre conversa e usuário. Uma
// conversa 'direta' sempre tem exatamente 2; uma vinculada a registro
// começa com quem abriu + o responsável atual do registro (se tiver e for
// diferente), e cresce por `chat.adicionarParticipante`.
export const chatParticipantes = sqliteTable(
  'chat_participantes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    conversaId: integer('conversa_id').notNull().references(() => chatConversas.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    entrouEm: text('entrou_em').notNull().default(sql`(datetime('now'))`),
    // Null = nunca leu nada ainda. Comparado com a mensagem mais recente da
    // conversa pra calcular "tem não lida" sem precisar contar mensagem por
    // mensagem.
    ultimaLeituraEm: text('ultima_leitura_em'),
  },
  (t) => ({
    conversaUserUnique: unique().on(t.conversaId, t.userId),
    userIdx: index('chat_participantes_user_idx').on(t.userId),
  })
)

export const chatMensagens = sqliteTable(
  'chat_mensagens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    conversaId: integer('conversa_id').notNull().references(() => chatConversas.id, { onDelete: 'cascade' }),
    autorId: integer('autor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['texto', 'arquivo', 'imagem', 'video', 'audio'] }).notNull().default('texto'),
    texto: text('texto'),
    urlArquivo: text('url_arquivo'),
    nomeArquivo: text('nome_arquivo'),
    tipoArquivoMime: text('tipo_arquivo_mime'),
    // Só preenchido pra tipo='audio' — duração da nota de voz, pro player
    // mostrar sem precisar carregar o arquivo inteiro primeiro.
    duracaoAudioSegundos: integer('duracao_audio_segundos'),
    // Resposta a uma mensagem específica (citação igual WhatsApp, 2026-11-27).
    respondeAId: integer('responde_a_id'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    conversaIdx: index('chat_mensagens_conversa_idx').on(t.conversaId),
  })
)

export const chatConversasRelations = relations(chatConversas, ({ one, many }) => ({
  criador: one(users, { fields: [chatConversas.criadoPor], references: [users.id] }),
  participantes: many(chatParticipantes),
  mensagens: many(chatMensagens),
}))

export const chatParticipantesRelations = relations(chatParticipantes, ({ one }) => ({
  conversa: one(chatConversas, { fields: [chatParticipantes.conversaId], references: [chatConversas.id] }),
  user: one(users, { fields: [chatParticipantes.userId], references: [users.id] }),
}))

export const chatMensagensRelations = relations(chatMensagens, ({ one }) => ({
  conversa: one(chatConversas, { fields: [chatMensagens.conversaId], references: [chatConversas.id] }),
  autor: one(users, { fields: [chatMensagens.autorId], references: [users.id] }),
}))

// Histórico de vendas importado do SAP (pedido do João, 2026-10-20) — só
// CONSULTA (ficha do cliente). Tabela à parte de propósito, fora de
// `vendas`: não tem vendedor nem funil e NÃO pode entrar em meta, ranking,
// Painel Financeiro etc. Cada planilha importada vira um lote
// (`sapImportacoes`) que pode ser desligado/religado (`ativo`) ou excluído de
// vez — é o "voltar atrás" se uma importação vier errada. Linha de lote
// desligado some de todas as consultas.
export const sapImportacoes = sqliteTable('sap_importacoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  nomeArquivo: text('nome_arquivo').notNull(),
  importadoPor: integer('importado_por').references(() => users.id),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  totalLinhas: integer('total_linhas').notNull().default(0),
  importadas: integer('importadas').notNull().default(0),
  naoEncontradas: integer('nao_encontradas').notNull().default(0),
  valorTotal: real('valor_total').notNull().default(0),
  dataInicio: text('data_inicio'),
  dataFim: text('data_fim'),
  // 'vendas' (sap_vendas_historico), 'cotacoes' (sap_cotacoes_historico,
  // migração 0120), 'itens' (sap_itens_historico, migração 0123) ou
  // 'cotacoes_itens' (sap_cotacoes_itens, migração 0124).
  tipo: text('tipo', { enum: ['vendas', 'cotacoes', 'itens', 'cotacoes_itens'] }).notNull().default('vendas'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const sapVendasHistorico = sqliteTable(
  'sap_vendas_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    importacaoId: integer('importacao_id').notNull().references(() => sapImportacoes.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    // Como veio na planilha (pra conferência) — o vínculo de verdade é clienteId.
    codigoCliente: text('codigo_cliente'),
    nomeCliente: text('nome_cliente'),
    cnpj: text('cnpj'),
    // YYYY-MM-DD
    dataPedido: text('data_pedido').notNull(),
    numeroPedido: text('numero_pedido'),
    valor: real('valor').notNull(),
    // Por onde a linha achou o cliente no CRM.
    casadoPor: text('casado_por', { enum: ['codigo', 'cnpj'] }).notNull(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('idx_sap_vendas_historico_cliente').on(t.clienteId, t.dataPedido),
    importacaoIdx: index('idx_sap_vendas_historico_importacao').on(t.importacaoId),
  })
)

// Cotações/orçamentos do SAP (pedido do João, 2026-10-20) — mesma ideia do
// histórico de vendas: só consulta, por lote que pode ser desligado, cliente
// achado pelo código/CNPJ. Nº da cotação é único por empresa no SAP — é por
// ele que reimportar não duplica.
export const sapCotacoesHistorico = sqliteTable(
  'sap_cotacoes_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    importacaoId: integer('importacao_id').notNull().references(() => sapImportacoes.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    codigoCliente: text('codigo_cliente'),
    nomeCliente: text('nome_cliente'),
    // YYYY-MM-DD
    dataCotacao: text('data_cotacao').notNull(),
    numeroCotacao: text('numero_cotacao').notNull(),
    valor: real('valor').notNull(),
    // Como veio do SAP: Aberto / Fechado / Cancelado.
    status: text('status', { enum: ['aberto', 'fechado', 'cancelado', 'outro'] }).notNull(),
    casadoPor: text('casado_por', { enum: ['codigo', 'cnpj'] }).notNull(),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('idx_sap_cotacoes_historico_cliente').on(t.clienteId, t.dataCotacao),
    importacaoIdx: index('idx_sap_cotacoes_historico_importacao').on(t.importacaoId),
    empresaNumeroIdx: index('idx_sap_cotacoes_historico_numero').on(t.empresaId, t.numeroCotacao),
  })
)

// Itens das notas de VENDA do SAP (pedido do João, 2026-10-21) — o detalhe
// do que foi vendido, linha por linha. São as MESMAS vendas que já entram
// pelo sap_vendas_historico (abr–jul) e pelo CRM (ago em diante): aqui só
// mora o "o quê", NUNCA soma no faturamento. Usado em itens mais
// comprados, mix por vendedor e na ficha do cliente (ver lib/sapItens.ts).
export const sapItensHistorico = sqliteTable(
  'sap_itens_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    importacaoId: integer('importacao_id').notNull().references(() => sapImportacoes.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    codigoCliente: text('codigo_cliente'),
    numeroNota: text('numero_nota').notNull(),
    // YYYY-MM-DD
    dataNota: text('data_nota').notNull(),
    codigoItem: text('codigo_item'),
    descricao: text('descricao').notNull(),
    quantidade: real('quantidade'),
    valorUnitario: real('valor_unitario'),
    valorTotal: real('valor_total'),
    // Total da NOTA com impostos/frete (DocTotal + adiantamento) — só nas
    // linhas que vieram direto do SAP (Service Layer); planilha não tinha.
    // É o que bate com o valor da venda no CRM (a soma das linhas não tem
    // IPI/ST/frete), usado pra ligar venda ↔ nota na ficha.
    valorTotalNota: real('valor_total_nota'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('idx_sap_itens_historico_cliente').on(t.clienteId, t.dataNota),
    empresaDataIdx: index('idx_sap_itens_historico_empresa_data').on(t.empresaId, t.dataNota),
    importacaoIdx: index('idx_sap_itens_historico_importacao').on(t.importacaoId),
    empresaNotaIdx: index('idx_sap_itens_historico_nota').on(t.empresaId, t.numeroNota),
  })
)

// Contas a receber em aberto no SAP (pedido do João, 2026-10-29) — foto
// refeita a cada sincronização (lib/sapContasReceber.ts), pra mostrar ao
// vendedor no card do Kanban e na ficha que o cliente está devendo. Ligado
// ao cliente pelo código do SAP (CardCode = clientes.codigo), não por id: o
// mesmo cliente existe em mais de uma empresa do CRM e a dívida é do grupo.
//   - 'nota': parcela de nota fiscal de venda;
//   - 'titulo_antigo': título do sistema anterior lançado no SAP na
//     implantação (lançamento manual de 31/03, "EFETIV. PEDIDO VENDA");
//   - 'devolucao': nota de devolução em aberto (crédito do cliente, valor
//     negativo);
//   - 'adiantamento': fatura de adiantamento em aberto (cobrança antes da
//     entrega — ex.: Omega R$ 7.000 desde 30/06).
export const sapTitulosAbertos = sqliteTable(
  'sap_titulos_abertos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    codigoCliente: text('codigo_cliente').notNull(),
    nomeCliente: text('nome_cliente'),
    tipo: text('tipo', { enum: ['nota', 'titulo_antigo', 'devolucao', 'adiantamento'] }).notNull(),
    // Nº da nota (DocNum), do lançamento (JdtNum) ou da devolução.
    documento: text('documento').notNull(),
    parcela: text('parcela'),
    // YYYY-MM-DD
    emissao: text('emissao'),
    vencimento: text('vencimento'),
    valorAberto: real('valor_aberto').notNull(),
    filialSap: integer('filial_sap'),
    empresaSlug: text('empresa_slug'),
    vendedorSap: text('vendedor_sap'),
    formaPagamento: text('forma_pagamento'),
    formaPagamentoDesc: text('forma_pagamento_desc'),
    cnpjCliente: text('cnpj_cliente'),
    atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('idx_sap_titulos_abertos_cliente').on(t.codigoCliente, t.vencimento),
  })
)

// Saldo do cliente segundo o próprio SAP (CurrentAccountBalance) x soma dos
// títulos acima — conferência: se não bater, a tela avisa em vez de mostrar
// um número que o financeiro não reconhece.
export const sapSaldosClientes = sqliteTable('sap_saldos_clientes', {
  codigoCliente: text('codigo_cliente').primaryKey(),
  nomeCliente: text('nome_cliente'),
  saldoSap: real('saldo_sap').notNull(),
  saldoCalculado: real('saldo_calculado').notNull(),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
})

// Itens de cada COTAÇÃO do SAP (pedido do João, 2026-10-22) — o "o quê" foi
// orçado. Ligado à cotação pelo nº (empresa + numeroCotacao), não por id:
// os cabeçalhos (sap_cotacoes_historico) só cobrem abr–jul, porque de
// agosto em diante o orçamento oficial é o card do CRM; os itens vêm do
// período todo e trazem data/status/cliente próprios pra se virarem sozinhos.
// Cotação da filial Joitec com qualquer item PPR é da Odin Tubos (a Joitec
// cotava PPR antes da separação) — ver importSapCotacoesItens.ts.
export const sapCotacoesItens = sqliteTable(
  'sap_cotacoes_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    importacaoId: integer('importacao_id').notNull().references(() => sapImportacoes.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    codigoCliente: text('codigo_cliente'),
    numeroCotacao: text('numero_cotacao').notNull(),
    // YYYY-MM-DD
    dataCotacao: text('data_cotacao').notNull(),
    status: text('status', { enum: ['aberto', 'fechado', 'cancelado', 'outro'] }).notNull(),
    // Valor total da cotação no SAP (com impostos) — repetido em cada linha.
    valorCotacao: real('valor_cotacao'),
    linha: integer('linha'),
    codigoItem: text('codigo_item'),
    descricao: text('descricao').notNull(),
    quantidade: real('quantidade'),
    valorUnitario: real('valor_unitario'),
    valorTotal: real('valor_total'),
    // Filial do SAP de onde veio (ex.: "joitec distribuidora" numa cotação
    // de PPR que caiu na Odin Tubos).
    filialSap: text('filial_sap'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('idx_sap_cotacoes_itens_cliente').on(t.clienteId, t.dataCotacao),
    empresaDataIdx: index('idx_sap_cotacoes_itens_empresa_data').on(t.empresaId, t.dataCotacao),
    importacaoIdx: index('idx_sap_cotacoes_itens_importacao').on(t.importacaoId),
    empresaNumeroIdx: index('idx_sap_cotacoes_itens_numero').on(t.empresaId, t.numeroCotacao),
  })
)

// Controle SUFRAMA (Financeiro) — cada nota fiscal vendida pra cliente da
// Zona Franca precisa do PIN da SUFRAMA (internação da mercadoria); o
// Financeiro acompanha nota a nota: PIN solicitado → aguardando confirmação
// de recebimento → OK. Antes era um documento Word. Cross-empresa (as notas
// saem de Joitec e Odin Tubos, ver CNPJ dentro da chave). Pedido do João,
// 2026-10-28.
export const suframaClientes = sqliteTable('suframa_clientes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  // Vínculo opcional com o cadastro do CRM (achado pelo código) — o
  // código/nome/telefone ficam copiados aqui pra não depender dele.
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  codigo: text('codigo').notNull(),
  nome: text('nome'),
  telefone: text('telefone'),
  naoPrecisaPin: integer('nao_precisa_pin', { mode: 'boolean' }).notNull().default(false),
  observacao: text('observacao'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
})

export const suframaNotas = sqliteTable(
  'suframa_notas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    suframaClienteId: integer('suframa_cliente_id').notNull().references(() => suframaClientes.id, { onDelete: 'cascade' }),
    // Chave de acesso da NF-e (44 dígitos) — número da nota, mês de emissão
    // e CNPJ do emitente são tirados dela (ver lib/chaveNfe.ts).
    chave: text('chave').notNull(),
    numeroNota: text('numero_nota').notNull(),
    mesEmissao: text('mes_emissao').notNull(), // YYYY-MM
    cnpjEmitente: text('cnpj_emitente').notNull(),
    pin: text('pin'),
    status: text('status', { enum: ['pin_solicitado', 'aguardando', 'ok'] }).notNull().default('pin_solicitado'),
    observacao: text('observacao'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    chaveIdx: unique('suframa_notas_chave_unq').on(t.chave),
    clienteIdx: index('idx_suframa_notas_cliente').on(t.suframaClienteId),
  })
)

// Histórico de cada nota (mudança de status/PIN/observação, com quem e quando).
export const suframaNotaEventos = sqliteTable('suframa_nota_eventos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  notaId: integer('nota_id').notNull().references(() => suframaNotas.id, { onDelete: 'cascade' }),
  descricao: text('descricao').notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const posVendaPesquisasRelations = relations(posVendaPesquisas, ({ one }) => ({
  ordem: one(ordens, { fields: [posVendaPesquisas.ordemId], references: [ordens.id] }),
  cliente: one(clientes, { fields: [posVendaPesquisas.clienteId], references: [clientes.id] }),
}))

export const agendamentosPecasRelations = relations(agendamentosPecas, ({ one, many }) => ({
  ordem: one(ordens, { fields: [agendamentosPecas.ordemId], references: [ordens.id] }),
  cliente: one(clientes, { fields: [agendamentosPecas.clienteId], references: [clientes.id] }),
  vendedor: one(users, { fields: [agendamentosPecas.vendedorId], references: [users.id] }),
  revenda: one(revendas, { fields: [agendamentosPecas.revendaId], references: [revendas.id] }),
  contatos: many(agendamentoPecasContatos),
}))

export const clienteMaquinaContatosRelations = relations(clienteMaquinaContatos, ({ one }) => ({
  user: one(users, { fields: [clienteMaquinaContatos.userId], references: [users.id] }),
}))

export const agendamentoPecasContatosRelations = relations(agendamentoPecasContatos, ({ one }) => ({
  agendamento: one(agendamentosPecas, { fields: [agendamentoPecasContatos.agendamentoId], references: [agendamentosPecas.id] }),
  user: one(users, { fields: [agendamentoPecasContatos.userId], references: [users.id] }),
}))

// Conferência SAP × CRM (pedido do João, 2026-10-30): venda do CRM sem pedido
// no SAP que é venda de verdade (ou pedido do SAP que não é venda — troca,
// garantia...) e o admin marcou pra não aparecer mais como pendência.
// `referencia` = vendas.id (tipo 'venda') ou DocEntry do pedido (tipo 'pedido').
export const sapConferenciaIgnorados = sqliteTable(
  'sap_conferencia_ignorados',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['venda', 'pedido'] }).notNull(),
    referencia: integer('referencia').notNull(),
    motivo: text('motivo'),
    ignoradoPor: integer('ignorado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    tipoRefUnq: unique('uq_sap_conferencia_ignorados').on(t.tipo, t.referencia),
  })
)


// Controle do Estoque / Expedição (pedido do João, 2026-10-29) — substitui
// as fichas de papel (separação, conferência, embalagem) e a planilha
// "Análise de Desempenho Estoque". Cada empresa tem estoque e equipe
// próprios (Joitec, Odin Tubos, Odin Automação). A fila nasce do SAP: cada
// lista de picking gerada vira um registro aqui (lib/sapExpedicao.ts); o
// que o SAP não sabe — quem separou/conferiu/embalou, horários, erros,
// volumes, coleta — é anotado no CRM, nos computadores do estoque.
// Prazo: 48h do picking gerado até a coleta. A NF sai enquanto embalam; a
// coleta só é agendada depois que a NF existe.
export const expedicaoColaboradores = sqliteTable('expedicao_colaboradores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  // 'geral' = faz tudo (separa, confere e embala) — ex.: o cadastro "Estoque
  // Odin Automação", onde uma pessoa só cuida do pedido inteiro.
  // 'conferente_embalador' = confere E embala (Odin Tubos: Lucas e Leonardo, João 2026-11-12).
  cargo: text('cargo', { enum: ['separador', 'conferente', 'embalador', 'conferente_embalador', 'expedicao', 'geral'] }).notNull(),
  // Taxa de erro máxima (erros ÷ pedidos) pra ser elegível à bonificação —
  // igual a aba "Orientações" da planilha (Elias 5%, o resto 1%).
  limiteErro: real('limite_erro').notNull().default(0.01),
  // Limite em QUANTIDADE de erros no período (mês), por pessoa — quando
  // preenchido, vale no lugar da % (Odin Tubos, João 2026-11-12: separador
  // 15 erros nas conexões, conferente 10 no tubo PPR).
  limiteErrosQtd: integer('limite_erros_qtd'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const expedicaoPedidos = sqliteTable(
  'expedicao_pedidos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    // Absoluteentry da lista de picking no SAP — a unidade de trabalho do
    // estoque ("gerou o picking"). Uma lista quase sempre é de um pedido só.
    // Pode repetir: pedido descartado e recriado do mesmo picking (ver descartadoEm).
    pickListSap: integer('pick_list_sap').notNull(),
    // Nº(s) do pedido de venda (DocNum) e DocEntry(s), separados por vírgula.
    pedidosSap: text('pedidos_sap').notNull(),
    orderEntriesSap: text('order_entries_sap').notNull(),
    cotacaoSap: text('cotacao_sap'),
    clienteCodigo: text('cliente_codigo'),
    clienteNome: text('cliente_nome'),
    vendedorSap: text('vendedor_sap'),
    // Observação da lista de picking (transportadora, volumes, cotação de frete).
    observacaoSap: text('observacao_sap'),
    // Endereço de entrega do pedido no SAP (Address2) — vai na etiqueta de volume.
    enderecoEntrega: text('endereco_entrega'),
    pickingGeradoPor: text('picking_gerado_por'),
    // YYYY-MM-DD
    dataPicking: text('data_picking').notNull(),
    // ps_Released (gerado) → ps_Picked (conferido, liberado p/ faturar) → ps_Closed.
    statusPickingSap: text('status_picking_sap'),
    // UTC (datetime('now')) — quando o picking entrou na fila; prazo = +48h até a coleta.
    inicioPrazo: text('inicio_prazo').notNull(),
    itens: integer('itens').notNull().default(0),
    pecas: real('pecas').notNull().default(0),
    etapa: text('etapa', { enum: ['separacao', 'conferencia', 'embalagem', 'nf', 'agendamento', 'coleta', 'coletado', 'cancelado', 'descartado'] })
      .notNull()
      .default('separacao'),
    // Já estava faturado/fechado no SAP quando a fila começou: fica fora da
    // fila e das métricas (ninguém anotou as etapas dele).
    historico: integer('historico', { mode: 'boolean' }).notNull().default(false),
    separacaoColaboradorId: integer('separacao_colaborador_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    separacaoInicio: text('separacao_inicio'),
    separacaoFim: text('separacao_fim'),
    conferenciaColaboradorId: integer('conferencia_colaborador_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    conferenciaInicio: text('conferencia_inicio'),
    conferenciaFim: text('conferencia_fim'),
    embalagemColaboradorId: integer('embalagem_colaborador_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    embalagemInicio: text('embalagem_inicio'),
    embalagemFim: text('embalagem_fim'),
    // Odin Tubos (João, 2026-11-16): quem conferiu os TUBOS na etapa da NF —
    // nem sempre é quem conferiu as conexões. tubosConferidosEm = último tubo
    // conferido (UTC).
    tubosColaboradorId: integer('tubos_colaborador_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    tubosConferidosEm: text('tubos_conferidos_em'),
    volumes: integer('volumes'),
    // O que o vendedor/faturamento lançou no pedido do SAP (TaxExtension):
    // quantidade de volumes, espécie e transportadora (nome do fornecedor).
    // Atualizado a cada rodada enquanto o card está na fila (João, 2026-11-04).
    volumesSap: integer('volumes_sap'),
    especieSap: text('especie_sap'),
    transportadoraSap: text('transportadora_sap'),
    transportadoraSapCodigo: text('transportadora_sap_codigo'),
    cabecotes: integer('cabecotes'),
    // Odin Tubos embala em packs (tubos), sacos e caixas (conexões); volumes = soma (João 2026-11-12).
    packs: integer('packs'),
    sacos: integer('sacos'),
    caixas: integer('caixas'),
    paletes: integer('paletes'),
    // Vem sozinho do SAP (nota baseada no pedido): nº da NF-e e emissão (UTC).
    nfNumero: text('nf_numero'),
    nfEmissao: text('nf_emissao'),
    // Agendamento da coleta — só depois que a NF sai (João, 2026-10-29).
    // coletaAgendada = "YYYY-MM-DDTHH:MM" no horário de Brasília (o que a
    // pessoa escolheu); agendadoEm = quando foi agendado (UTC).
    transportadora: text('transportadora'),
    coletaAgendada: text('coleta_agendada'),
    agendadoEm: text('agendado_em'),
    coletadoEm: text('coletado_em'),
    coletadoColaboradorId: integer('coletado_colaborador_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    observacao: text('observacao'),
    // Quando o aviso "passou das 48h" foi mandado (uma vez só por pedido).
    alertaAtrasoEm: text('alerta_atraso_em'),
    // O SAP mudou o pedido depois que ele entrou na fila (itens/quantidades
    // diferentes no picking, ou picking novo pro mesmo pedido) — o card avisa
    // e o admin descarta; o resumo do que mudou fica em alteracaoSap.
    alteradoSapEm: text('alterado_sap_em'),
    alteracaoSap: text('alteracao_sap'),
    // Card anterior do mesmo pedido (descartado/substituído) — o prazo de
    // 48h continua contando do primeiro picking (João, 2026-10-29).
    substituiId: integer('substitui_id'),
    // Picking refeito no SAP (o antigo foi fechado sem separar e veio outro
    // pro mesmo pedido): o que mudou em relação ao card anterior, em JSON
    // { pickingAnterior, novos, alterados, removidos: [{ descricao, quantidade }] }
    // (João, 2026-11-04: "só muda o número do picking — queremos que mostre
    // que foi alterado").
    mudancasSap: text('mudancas_sap'),
    // Descartado pelo admin (permissão expedicao_descartar): sai da fila e
    // das contas de prazo, fica na lista "Descartados" com o motivo.
    descartadoEm: text('descartado_em'),
    descartadoPor: integer('descartado_por').references(() => users.id, { onDelete: 'set null' }),
    motivoDescarte: text('motivo_descarte'),
    // Cancelado na mão (admin, 2026-11-02): mesma lista dos descartados, mas
    // não é recriado; guarda a etapa pra "Reabrir" voltar pra ela.
    etapaAntesCancelar: text('etapa_antes_cancelar'),
    // Pausado (aguardando cliente/financeiro/material): ninguém inicia etapa
    // até retomar. O prazo de 48h continua contando.
    pausadoEm: text('pausado_em'),
    pausadoPor: integer('pausado_por').references(() => users.id, { onDelete: 'set null' }),
    pausaMotivo: text('pausa_motivo'),
    // "Finalizar (já expedido)": fechado na mão sem passar pelas etapas —
    // fica fora do desempenho e do % no prazo (vai como histórico).
    finalizadoManual: integer('finalizado_manual', { mode: 'boolean' }).notNull().default(false),
    // Faturista (Dani, financeiro 2026-11-13): pedido de cliente ISENTO —
    // null/'aguardando' = aguardando pagamento, 'pago' = pago.
    pagamentoStatus: text('pagamento_status', { enum: ['aguardando', 'pago', 'removido'] }),
    pagamentoAlteradoEm: text('pagamento_alterado_em'),
    pagamentoAlteradoPor: integer('pagamento_alterado_por'),
    // Comprovante(s) do pagamento anexados pela faturista ao marcar "Pago"
    // (João, 2026-12-01) — JSON [{path,nome,tipo}]. Vão junto com a NF na Expedição.
    pagamentoComprovantes: text('pagamento_comprovantes'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaEtapaIdx: index('idx_expedicao_pedidos_empresa_etapa').on(t.empresaId, t.etapa),
    pickListIdx: index('idx_expedicao_pedidos_pick_list').on(t.pickListSap),
  })
)

export const expedicaoItens = sqliteTable(
  'expedicao_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    expedicaoId: integer('expedicao_id').notNull().references(() => expedicaoPedidos.id, { onDelete: 'cascade' }),
    pedidoSap: integer('pedido_sap'),
    // Linha do pedido no SAP (DocEntry + LineNum) — pra comparar com o
    // picking a cada rodada e perceber item novo/quantidade mudada.
    orderEntrySap: integer('order_entry_sap'),
    linhaPedidoSap: integer('linha_pedido_sap'),
    itemCodigo: text('item_codigo'),
    descricao: text('descricao').notNull(),
    deposito: text('deposito'),
    quantidade: real('quantidade').notNull(),
    // Endereço no estoque (ex.: PP02-14-01, sem o "2-REV-" do depósito) —
    // vem de sap_item_localizacao (onde o item foi retirado da última vez
    // nos pickings fechados do SAP); vazio se o SAP nunca registrou.
    localizacao: text('localizacao'),
    // Kit (estrutura de produção no SAP, ex.: KIT AMORTECEDOR): o picking
    // manda a quantidade em unidade de ESTOQUE (5 PC4 → 20); a ficha mostra
    // a do pedido (qtdVenda + unidadeVenda = 5 PC4) e a conferência conta
    // kits. qtdVenda null = linha ainda não lida do pedido.
    ehKit: integer('eh_kit', { mode: 'boolean' }).notNull().default(false),
    qtdVenda: real('qtd_venda'),
    unidadeVenda: text('unidade_venda'),
    // Picking refeito: 'novo' = linha que não estava no picking anterior;
    // 'qtd' = quantidade mudou (qtdAnterior = a de antes, unidade de estoque).
    mudancaSap: text('mudanca_sap', { enum: ['novo', 'qtd'] }),
    qtdAnterior: real('qtd_anterior'),
    // Conferência item a item, às cegas (pedido do João, 2026-10-29): o
    // conferente digita a quantidade contada sem ver a do pedido; só fica
    // conferido quando bate. Cada contagem que não bateu soma uma tentativa.
    qtdConferida: real('qtd_conferida'),
    conferidoEm: text('conferido_em'),
    tentativasConferencia: integer('tentativas_conferencia').notNull().default(0),
  },
  (t) => ({
    expedicaoIdx: index('idx_expedicao_itens_expedicao').on(t.expedicaoId),
  })
)

// Erro achado numa etapa, contado pra quem fez a etapa anterior (achado na
// conferência → separador; na embalagem → conferente; na expedição →
// embalador). Detalhado por item e tipo, pedido do João.
export const expedicaoErros = sqliteTable(
  'expedicao_erros',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    expedicaoId: integer('expedicao_id').notNull().references(() => expedicaoPedidos.id, { onDelete: 'cascade' }),
    etapa: text('etapa', { enum: ['conferencia', 'embalagem', 'expedicao'] }).notNull(),
    responsavelId: integer('responsavel_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    registradoPorId: integer('registrado_por_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    itemCodigo: text('item_codigo'),
    descricao: text('descricao'),
    // Tipos de embalagem/despacho (volume_ficou...) — erros do embalador
    // achados depois de embalar, até depois da coleta (João, 2026-11-10).
    // Coluna é texto livre no banco: tipo novo não precisa de migração.
    tipo: text('tipo', {
      enum: ['faltou', 'sobrou', 'trocado', 'quantidade', 'avaria', 'outro', 'volume_ficou', 'envio_errado', 'nao_despachado', 'etiqueta_errada', 'embalagem_mal_feita'],
    }).notNull(),
    quantidade: real('quantidade'),
    observacao: text('observacao'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    expedicaoIdx: index('idx_expedicao_erros_expedicao').on(t.expedicaoId),
  })
)

// Fotos gerais do pedido tiradas no fim da conferência (João 2026-11-12,
// Odin Tubos: "depois que termina de conferir tudo ele tem que tirar
// algumas fotos geral do pedido"). Mínimo por empresa em config
// `expedicao_fotos_min_<empresaId>` (sem config: Odin Tubos 1, resto 0).
export const expedicaoFotos = sqliteTable(
  'expedicao_fotos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    expedicaoId: integer('expedicao_id').notNull().references(() => expedicaoPedidos.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    // 'conferencia' = bancada no fim da conferência; 'nf' = pedido completo com a NF (Odin Tubos, 2026-11-12).
    tipo: text('tipo', { enum: ['conferencia', 'nf'] }).notNull().default('conferencia'),
    colaboradorId: integer('colaborador_id').references(() => expedicaoColaboradores.id, { onDelete: 'set null' }),
    enviadoPorId: integer('enviado_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    expedicaoIdx: index('idx_expedicao_fotos_expedicao').on(t.expedicaoId),
  })
)

// Histórico das pausas (expedicaoPedidos só guarda a pausa atual): tipo pro
// relatório de vendedores — falta de item / troca de item / outro.
export const expedicaoPausas = sqliteTable(
  'expedicao_pausas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    expedicaoId: integer('expedicao_id').notNull().references(() => expedicaoPedidos.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['falta_item', 'troca_item', 'outro'] }).notNull(),
    motivo: text('motivo'),
    pausadoEm: text('pausado_em').notNull(),
    pausadoPor: integer('pausado_por').references(() => users.id, { onDelete: 'set null' }),
    retomadoEm: text('retomado_em'),
  },
  (t) => ({
    expedicaoIdx: index('idx_expedicao_pausas_expedicao').on(t.expedicaoId),
    pausadoEmIdx: index('idx_expedicao_pausas_pausado_em').on(t.pausadoEm),
  })
)

// Cada tentativa de agendar a coleta (expedicaoPedidos só guarda a atual): a
// transportadora nem sempre vem e o reagendamento apagava a data anterior.
// coletaAgendada no horário de Brasília; registradoEm em UTC.
export const expedicaoAgendamentos = sqliteTable(
  'expedicao_agendamentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    expedicaoId: integer('expedicao_id').notNull().references(() => expedicaoPedidos.id, { onDelete: 'cascade' }),
    transportadora: text('transportadora'),
    coletaAgendada: text('coleta_agendada').notNull(),
    registradoEm: text('registrado_em').notNull(),
    registradoPor: integer('registrado_por').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => ({
    expedicaoIdx: index('idx_expedicao_agendamentos_expedicao').on(t.expedicaoId),
  })
)

// Pedidos do SAP ANTES do picking (pedido do João, 2026-10-29: o vendedor vê
// a jornada inteira do pedido no card) — foto refeita a cada rodada da
// fila (lib/sapExpedicao.ts): 'aprovacao' = esboço de pedido aguardando o
// financeiro liberar; 'pedido' = pedido fechado que o estoque ainda não
// transformou em picking. Do picking em diante, quem conta é expedicaoPedidos.
// Endereço de cada item no depósito (pedido do João, 2026-11-04): o SAP só
// grava a posição (2-REV-PP02-14-01) quando o picking é separado/fechado
// (DocumentLinesBinAllocations, que só vem no GET de UM picking). O CRM
// aprende com os pickings fechados: guarda o último endereço real (não o
// SYSTEM-BIN) de onde o item saiu — é o que a ficha de separação mostra.
export const sapItemLocalizacao = sqliteTable(
  'sap_item_localizacao',
  {
    deposito: text('deposito').notNull(),
    itemCodigo: text('item_codigo').notNull(),
    // Sem o prefixo do depósito ("PP02-14-01"); binCode = código completo.
    localizacao: text('localizacao').notNull(),
    binCode: text('bin_code').notNull(),
    // Picking de onde veio — só um picking mais novo substitui.
    pickListSap: integer('pick_list_sap').notNull(),
    atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.deposito, t.itemCodigo] }),
  })
)

// Pickings já lidos pra aprender endereço (não relê a cada rodada).
export const sapLocalizacaoPicksLidos = sqliteTable('sap_localizacao_picks_lidos', {
  pickListSap: integer('pick_list_sap').primaryKey(),
  lidoEm: text('lido_em').notNull().default(sql`(datetime('now'))`),
})

// Kits do SAP (estruturas de produção — ProductTrees) e como o estoque
// separa cada um (André, 2026-11-04: "montamos na hora da separação";
// padrão "por kit"): 'kit' = uma linha na ficha; 'peca' = a ficha lista as
// peças da estrutura (quantidade × kits, com endereço de cada peça).
export const expedicaoKits = sqliteTable('expedicao_kits', {
  itemCodigo: text('item_codigo').primaryKey(),
  descricao: text('descricao').notNull(),
  modo: text('modo', { enum: ['kit', 'peca'] }).notNull().default('kit'),
  // Estrutura do SAP: componentes pra `quantidadeBase` unidades do kit.
  quantidadeBase: real('quantidade_base').notNull().default(1),
  // JSON: [{ codigo, descricao, quantidade, deposito }]
  componentes: text('componentes').notNull().default('[]'),
  atualizadoSapEm: text('atualizado_sap_em'),
  alteradoPor: integer('alterado_por').references(() => users.id, { onDelete: 'set null' }),
  alteradoEm: text('alterado_em'),
})

export const sapPedidosPendentes = sqliteTable(
  'sap_pedidos_pendentes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    codigoCliente: text('codigo_cliente').notNull(),
    tipo: text('tipo', { enum: ['aprovacao', 'pedido'] }).notNull(),
    numero: text('numero').notNull(),
    // UTC (SQLite)
    data: text('data'),
    valor: real('valor'),
    vendedorSap: text('vendedor_sap'),
    empresaSlug: text('empresa_slug'),
    atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    clienteIdx: index('idx_sap_pedidos_pendentes_cliente').on(t.codigoCliente),
  })
)

// Rastreamento da loja virtual nova (Compretec, Next.js) — pedido do João,
// 2026-11-03: tudo que o visitante faz na loja vem pro CRM em lotes
// assinados (routes/lojaEventos.ts): páginas com tempo engajado e tempo até
// sair, cliques com o produto, produto visto / carrinho / checkout / compra,
// origem (UTM/referrer). `event_id` vem da loja e não repete (reenvio do
// mesmo lote não duplica). O visitante é o mesmo de lead_tracking_visitors
// (anonymous_id da loja = visitor_uid), que liga ao lead quando ele se
// identifica (telefone).
export const lojaEventos = sqliteTable(
  'loja_eventos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    visitorId: integer('visitor_id').references(() => leadTrackingVisitors.id, { onDelete: 'set null' }),
    visitorUid: text('visitor_uid').notNull(),
    sessionId: text('session_id'),
    eventType: text('event_type').notNull(),
    // UTC "YYYY-MM-DD HH:MM:SS" (quando aconteceu na loja, não quando chegou)
    ocorreuEm: text('ocorreu_em').notNull(),
    pageUrl: text('page_url'),
    pagePath: text('page_path'),
    pageTitle: text('page_title'),
    referrer: text('referrer'),
    utmSource: text('utm_source'),
    utmMedium: text('utm_medium'),
    utmCampaign: text('utm_campaign'),
    produtoSku: text('produto_sku'),
    produtoNome: text('produto_nome'),
    produtoPreco: real('produto_preco'),
    // Valor do carrinho / pedido (add_to_cart, begin_checkout, purchase)
    valor: real('valor'),
    // page_leave: tempo na página (duracao) e tempo com a aba ativa/rolando (engajado)
    duracaoMs: integer('duracao_ms'),
    engajadoMs: integer('engajado_ms'),
    // click: texto/id do botão clicado
    elemento: text('elemento'),
    metadata: text('metadata'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    empresaEvento: unique('loja_eventos_empresa_event_unique').on(t.empresaId, t.eventId),
    empresaQuandoIdx: index('idx_loja_eventos_empresa_quando').on(t.empresaId, t.ocorreuEm),
    empresaSkuIdx: index('idx_loja_eventos_empresa_sku').on(t.empresaId, t.produtoSku),
    empresaSessaoIdx: index('idx_loja_eventos_empresa_sessao').on(t.empresaId, t.sessionId),
    empresaVisitanteIdx: index('idx_loja_eventos_empresa_visitante').on(t.empresaId, t.visitorId),
  })
)

// Pedido de GARANTIA do SAP (vendedor "Garantia" no SAP ou "garantia" na
// observação) — pedido do João, 2026-11-03: não vira venda (não conta em
// meta, faturamento, ranking nem positivação), mas o vendedor vê no card do
// Kanban e na ficha que o cliente teve uma garantia (lib/sapVendasAuto.ts).
export const sapGarantias = sqliteTable(
  'sap_garantias',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    pedidoSapEntry: integer('pedido_sap_entry').notNull(),
    numeroPedido: text('numero_pedido').notNull(),
    // YYYY-MM-DD (dia do pedido no SAP)
    dataPedido: text('data_pedido').notNull(),
    valor: real('valor').notNull().default(0),
    vendedorSap: text('vendedor_sap'),
    observacao: text('observacao'),
    nfNumero: text('nf_numero'),
    cancelado: integer('cancelado', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    pedidoUnico: unique('sap_garantias_pedido_unique').on(t.pedidoSapEntry),
    clienteIdx: index('idx_sap_garantias_cliente').on(t.clienteId, t.dataPedido),
  })
)

// ─────────────────────────────────────────────────────────────────────────
// Setor de Compras — processo completo (pedido do João, 2026-11-04):
// Solicitação → Cotação → Negociação → Aprovação → Pedido de compra →
// Recebimento → Finalizado. Setor único do Grupo Odin (igual
// compras_invoices): quem tem a permissão vê as compras de todas as
// empresas; `empresaId` diz pra qual empresa é cada compra. Toda compra é
// Revenda ou Uso e Consumo (dashboard/relatórios separam os dois).
// Diferente de compras_invoices/compras_nacionais (tela "Compras" antiga,
// importação/container), que continuam como estão.
// ─────────────────────────────────────────────────────────────────────────
export const comprasFornecedores = sqliteTable('compras_fornecedores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  razaoSocial: text('razao_social'),
  cnpj: text('cnpj'),
  contato: text('contato'),
  telefone: text('telefone'),
  email: text('email'),
  cidade: text('cidade'),
  uf: text('uf'),
  // O que esse fornecedor costuma fornecer (texto livre — ex: "Tubos PPR, conexões")
  fornece: text('fornece'),
  condicaoPagamento: text('condicao_pagamento'),
  prazoEntregaDias: integer('prazo_entrega_dias'),
  // Avaliação interna 1-5 (preço/prazo/atendimento), opcional
  avaliacao: integer('avaliacao'),
  observacoes: text('observacoes'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Categorias de compra (relatório por categoria). `tipo` sugere em qual lado
// a categoria costuma cair — 'ambos' aparece nos dois.
export const comprasCategorias = sqliteTable('compras_categorias', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  tipo: text('tipo', { enum: ['revenda', 'uso_consumo', 'ambos'] }).notNull().default('ambos'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const COMPRAS_ETAPAS = ['solicitacao', 'cotacao', 'negociacao', 'aprovacao', 'pedido', 'recebimento', 'finalizado', 'reprovado', 'cancelado'] as const

export const comprasSolicitacoes = sqliteTable(
  'compras_solicitacoes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    tipo: text('tipo', { enum: ['revenda', 'uso_consumo'] }).notNull(),
    categoriaId: integer('categoria_id').references(() => comprasCategorias.id, { onDelete: 'set null' }),
    titulo: text('titulo').notNull(),
    justificativa: text('justificativa'),
    prioridade: text('prioridade', { enum: ['baixa', 'normal', 'urgente'] }).notNull().default('normal'),
    // YYYY-MM-DD — pra quando o solicitante precisa
    dataNecessidade: text('data_necessidade'),
    // Setor/centro de custo de quem pediu (texto livre — "Expedição", "Loja"...)
    setor: text('setor'),
    etapa: text('etapa', { enum: COMPRAS_ETAPAS }).notNull().default('solicitacao'),
    // Quando entrou na etapa atual (pra "parado há X dias")
    etapaDesde: text('etapa_desde').notNull().default(sql`(datetime('now'))`),
    solicitanteId: integer('solicitante_id').references(() => users.id, { onDelete: 'set null' }),
    compradorId: integer('comprador_id').references(() => users.id, { onDelete: 'set null' }),
    // Valor que o solicitante imagina (opcional)
    valorEstimado: real('valor_estimado'),
    // Cotação escolhida na negociação → fornecedor e valor final da compra
    cotacaoEscolhidaId: integer('cotacao_escolhida_id'),
    fornecedorId: integer('fornecedor_id').references(() => comprasFornecedores.id, { onDelete: 'set null' }),
    // Valor que conta como gasto (cotação escolhida, já negociada). Ajustável
    // no recebimento se a nota vier diferente.
    valorFinal: real('valor_final'),
    // Primeiro preço da cotação escolhida antes de negociar (economia)
    valorInicial: real('valor_inicial'),
    // Aprovação
    aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
    aprovadoEm: text('aprovado_em'),
    observacaoAprovacao: text('observacao_aprovacao'),
    // Pedido de compra
    numeroPedido: text('numero_pedido'),
    // YYYY-MM-DD — mês em que a compra conta no "total gasto"
    dataPedido: text('data_pedido'),
    previsaoEntrega: text('previsao_entrega'),
    condicaoPagamento: text('condicao_pagamento'),
    formaPagamento: text('forma_pagamento'),
    // Recebimento
    dataRecebimento: text('data_recebimento'),
    notaFiscal: text('nota_fiscal'),
    recebimentoSituacao: text('recebimento_situacao', { enum: ['completo', 'parcial', 'com_problema'] }),
    recebimentoObs: text('recebimento_obs'),
    recebidoPor: integer('recebido_por').references(() => users.id, { onDelete: 'set null' }),
    finalizadoEm: text('finalizado_em'),
    motivoEncerramento: text('motivo_encerramento'),
    deletedAt: text('deleted_at'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    etapaIdx: index('idx_compras_sol_etapa').on(t.etapa),
    solicitanteIdx: index('idx_compras_sol_solicitante').on(t.solicitanteId),
    dataPedidoIdx: index('idx_compras_sol_data_pedido').on(t.dataPedido),
  })
)

export const comprasItens = sqliteTable('compras_itens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  solicitacaoId: integer('solicitacao_id').notNull().references(() => comprasSolicitacoes.id, { onDelete: 'cascade' }),
  descricao: text('descricao').notNull(),
  quantidade: real('quantidade').notNull().default(1),
  unidade: text('unidade').notNull().default('un'),
  codigo: text('codigo'),
  observacao: text('observacao'),
  // Recebimento item a item (null = ainda não conferido)
  quantidadeRecebida: real('quantidade_recebida'),
  ordem: integer('ordem').notNull().default(0),
})

export const comprasCotacoes = sqliteTable('compras_cotacoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  solicitacaoId: integer('solicitacao_id').notNull().references(() => comprasSolicitacoes.id, { onDelete: 'cascade' }),
  fornecedorId: integer('fornecedor_id').notNull().references(() => comprasFornecedores.id, { onDelete: 'restrict' }),
  // Preço que o fornecedor passou (com frete)
  valorTotal: real('valor_total').notNull(),
  frete: real('frete'),
  // Preço depois de negociar (null = não negociou)
  valorNegociado: real('valor_negociado'),
  prazoEntregaDias: integer('prazo_entrega_dias'),
  condicaoPagamento: text('condicao_pagamento'),
  validade: text('validade'),
  observacoes: text('observacoes'),
  anexoUrl: text('anexo_url'),
  anexoNome: text('anexo_nome'),
  registradoPor: integer('registrado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// Preço unitário de cada item em cada cotação (opcional — dá pra lançar só o total)
export const comprasCotacaoItens = sqliteTable(
  'compras_cotacao_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cotacaoId: integer('cotacao_id').notNull().references(() => comprasCotacoes.id, { onDelete: 'cascade' }),
    itemId: integer('item_id').notNull().references(() => comprasItens.id, { onDelete: 'cascade' }),
    valorUnitario: real('valor_unitario').notNull(),
  },
  (t) => ({ unico: unique('compras_cotacao_itens_unique').on(t.cotacaoId, t.itemId) })
)

// Linha do tempo da compra (mudança de etapa, comentário, anexo)
export const comprasHistorico = sqliteTable(
  'compras_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    solicitacaoId: integer('solicitacao_id').notNull().references(() => comprasSolicitacoes.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    tipo: text('tipo', { enum: ['etapa', 'comentario', 'edicao', 'anexo'] }).notNull(),
    deEtapa: text('de_etapa'),
    paraEtapa: text('para_etapa'),
    texto: text('texto'),
    anexoUrl: text('anexo_url'),
    anexoNome: text('anexo_nome'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ solIdx: index('idx_compras_hist_sol').on(t.solicitacaoId) })
)

// Estoque e giro por item no SAP (pedido do João, 2026-11-10): itens que
// menos venderam, estoque sem venda há X dias e tempo de estoque. Foto do
// estoque de Revenda (depósitos *-REV) por filial — refeita de hora em hora
// por lib/sapEstoque.ts. filial = BPLId do SAP (3 Joitec, 4 Odin Tubos,
// 1 Odin Compressores, 5 Compretec); valor = estoque × custo médio.
export const sapEstoqueItens = sqliteTable(
  'sap_estoque_itens',
  {
    filial: integer('filial').notNull(),
    itemCodigo: text('item_codigo').notNull(),
    itemNome: text('item_nome'),
    codigoAntigo: text('codigo_antigo'),
    quantidade: real('quantidade').notNull(),
    // Físico − reservado em pedidos (Cotações). Nulo até a próxima foto.
    disponivel: real('disponivel'),
    valor: real('valor').notNull(),
    atualizadoEm: text('atualizado_em').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.filial, t.itemCodigo] }) })
)

// Devoluções (notas de crédito do SAP) por cliente do CRM e item — descontam
// do "Itens do SAP mês a mês" no mês da devolução (revisão 2026-11-18: o
// mês a mês contava devolvido como vendido; as abas de estoque já
// descontavam). Mesma regra de empresa/cliente da sincronização de itens
// (sapSyncItens.ts). Quantidade e valor POSITIVOS (o relatório subtrai).
export const sapItensDevolucoes = sqliteTable(
  'sap_itens_devolucoes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    codigoCliente: text('codigo_cliente'),
    docEntry: integer('doc_entry').notNull(),
    numeroDoc: text('numero_doc').notNull(),
    // YYYY-MM-DD
    data: text('data').notNull(),
    codigoItem: text('codigo_item').notNull(),
    descricao: text('descricao').notNull(),
    quantidade: real('quantidade').notNull(),
    valor: real('valor').notNull(),
  },
  (t) => ({
    empresaDataIdx: index('idx_sap_itens_devolucoes_empresa_data').on(t.empresaId, t.data),
    docIdx: index('idx_sap_itens_devolucoes_doc').on(t.docEntry),
  })
)

// Vendas e entradas de cada item por documento do SAP, para TODOS os
// clientes (sap_itens_historico só guarda nota de cliente do CRM).
// tipo 'venda' (origem 'nota' = nota de saída) ou 'entrada' (origem 'compra'
// = nota de entrada, 'entrada' = entrada de mercadoria, 'transferencia' =
// transferência vinda de outra filial). dia = DocDate.
export const sapItemMovimentos = sqliteTable(
  'sap_item_movimentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo', { enum: ['venda', 'entrada'] }).notNull(),
    // devolucao = nota de devolução de cliente (CreditNotes), tipo 'venda'
    // com quantidade/valor negativos (2026-11-11).
    origem: text('origem', { enum: ['nota', 'devolucao', 'compra', 'entrada', 'transferencia'] }).notNull(),
    docEntry: integer('doc_entry').notNull(),
    filial: integer('filial').notNull(),
    itemCodigo: text('item_codigo').notNull(),
    itemNome: text('item_nome'),
    dia: text('dia').notNull(),
    quantidade: real('quantidade').notNull(),
    valor: real('valor').notNull(),
  },
  (t) => ({
    filialIdx: index('idx_sap_item_mov_filial').on(t.filial, t.tipo, t.dia),
    origemIdx: index('idx_sap_item_mov_origem').on(t.origem, t.dia),
  })
)

// ── Cotações no CRM (substitui o essencial do "Portal One") ─────────────────
// Pedido do João, 2026-11-10: a equipe monta cotação/pedido no Portal One,
// que é lento e trava. Etapa 1: catálogo, preço e prazo copiados do SAP pro
// CRM (busca instantânea, sem esperar o SAP) e a cotação montada e salva no
// CRM. Etapa 2 (depois do usuário próprio + base de teste): enviar ao SAP.

// Itens de venda ativos do SAP (Items: SalesItem, Valid, não congelado).
// Refeito pela rodada do catálogo (lib/sapCatalogo.ts).
export const sapCatalogoItens = sqliteTable('sap_catalogo_itens', {
  itemCodigo: text('item_codigo').primaryKey(),
  nome: text('nome').notNull(),
  codigoAntigo: text('codigo_antigo'),
  grupo: text('grupo'),
  unidade: text('unidade'),
  pesoKg: real('peso_kg'),
  ncm: text('ncm'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  atualizadoEm: text('atualizado_em').notNull(),
})

// Preço de cada item em cada lista de preço do SAP (ItemPrices).
export const sapCatalogoPrecos = sqliteTable(
  'sap_catalogo_precos',
  {
    itemCodigo: text('item_codigo').notNull(),
    lista: integer('lista').notNull(),
    preco: real('preco').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.itemCodigo, t.lista] }) })
)

// Listas de preço (PriceLists) e prazos de pagamento (PaymentTermsTypes).
export const sapListasPreco = sqliteTable('sap_listas_preco', {
  numero: integer('numero').primaryKey(),
  nome: text('nome').notNull(),
})
export const sapPrazosPagamento = sqliteTable('sap_prazos_pagamento', {
  codigo: integer('codigo').primaryKey(),
  nome: text('nome').notNull(),
})

// Lista de preço e prazo padrão de cada cliente no SAP (BusinessPartners
// PriceListNum / PayTermsGrpCode), pelo código do cliente (CardCode).
export const sapClientesComercial = sqliteTable('sap_clientes_comercial', {
  cardCode: text('card_code').primaryKey(),
  // Nome fantasia (CardForeignName) — o CRM não tem; usado na busca da cotação.
  nomeFantasia: text('nome_fantasia'),
  listaPreco: integer('lista_preco'),
  prazoCodigo: integer('prazo_codigo'),
  bloqueado: integer('bloqueado', { mode: 'boolean' }).notNull().default(false),
  atualizadoEm: text('atualizado_em').notNull(),
  // Endereço de entrega, CNPJ/IE, telefone, e-mail e contato do cliente no
  // SAP (JSON, ver DadosClienteSap em lib/sapCatalogo.ts). Buscado só pro
  // cliente de cada cotação (ao salvar), não na cópia geral.
  dados: text('dados'),
  dadosEm: text('dados_em'),
})

export const cotacoesCrm = sqliteTable(
  'cotacoes_crm',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    // Jornada (João, 2026-11-10): rascunho → (desconto acima do livre da
    // empresa) aguardando_aprovacao → aprovada → enviada (ao cliente; vale
    // até o último dia do mês) → ganha (cliente aprovou, pode ser parcial) ou
    // perdida (motivo). "Vencida" não é status: é enviada com validaAte passado.
    status: text('status', { enum: ['rascunho', 'aguardando_aprovacao', 'aprovada', 'enviada', 'ganha', 'perdida', 'cancelada'] })
      .notNull()
      .default('rascunho'),
    listaPreco: integer('lista_preco'),
    prazoCodigo: integer('prazo_codigo'),
    observacao: text('observacao'),
    // Nº do pedido/referência do cliente (NumAtCard no SAP).
    numeroReferencia: text('numero_referencia'),
    // Dados do documento (mesmo padrão da Cotação/Pedido de Venda do SAP).
    dataEntrega: text('data_entrega'),
    contato: text('contato'),
    transportadora: text('transportadora'),
    // CIF (Incoterms 0), FOB (1) ou SEM_FRETE (9 — cliente retira).
    tipoEnvio: text('tipo_envio', { enum: ['CIF', 'FOB', 'SEM_FRETE'] }),
    // Código da transportadora no SAP (fornecedor do grupo TRANSPORTE).
    transportadoraCodigo: text('transportadora_codigo'),
    // Despesas adicionais (frete cobrado do cliente), somado no valor total.
    valorFrete: real('valor_frete').notNull().default(0),
    // Soma dos itens (sem IPI e sem frete).
    total: real('total').notNull().default(0),
    maiorDescontoPct: real('maior_desconto_pct').notNull().default(0),
    aprovadoPorId: integer('aprovado_por_id').references(() => users.id, { onDelete: 'set null' }),
    aprovadoEm: text('aprovado_em'),
    reprovacaoMotivo: text('reprovacao_motivo'),
    enviadaClienteEm: text('enviada_cliente_em'),
    // YYYY-MM-DD (último dia do mês em que foi enviada ao cliente).
    validaAte: text('valida_ate'),
    motivoPerda: text('motivo_perda'),
    motivoPerdaObs: text('motivo_perda_obs'),
    encerradaEm: text('encerrada_em'),
    // Cotação criada no SAP (Enviar ao SAP) e pedido gerado a partir dela.
    sapDocEntry: integer('sap_doc_entry'),
    sapDocNum: integer('sap_doc_num'),
    sapPedidoEntry: integer('sap_pedido_entry'),
    sapPedidoNum: integer('sap_pedido_num'),
    // Igual ao Portal One (vídeo do João, 2026-11-11): forma de pagamento
    // (PaymentMethod, ex. BOL_ITAU_99136), embalagens e peso (TaxExtension),
    // outras despesas além do frete (JSON {"2": seguro, "3": outros,
    // "4": custo importação, "5": armazenagem}) e anexos (JSON [{nome, url}]).
    formaPagamento: text('forma_pagamento'),
    qtdEmbalagens: integer('qtd_embalagens'),
    descEmbalagem: text('desc_embalagem'),
    marca: text('marca'),
    pesoLiquido: real('peso_liquido'),
    pesoBruto: real('peso_bruto'),
    despesasExtras: text('despesas_extras'),
    anexos: text('anexos'),
    // Impostos calculados pelo SAP (ICMS/IPI/ST por item + total com
    // impostos), lidos de volta quando a cotação/pedido é criada no SAP
    // (João, 2026-11-11). JSON — ver ImpostosSap em lib/sapCotacoesEscrita.ts.
    impostos: text('impostos'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    empresaIdx: index('idx_cotacoes_crm_empresa').on(t.empresaId, t.vendedorId),
    clienteIdx: index('idx_cotacoes_crm_cliente').on(t.clienteId),
  })
)

export const cotacoesCrmItens = sqliteTable(
  'cotacoes_crm_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cotacaoId: integer('cotacao_id').notNull().references(() => cotacoesCrm.id, { onDelete: 'cascade' }),
    itemCodigo: text('item_codigo').notNull(),
    nome: text('nome').notNull(),
    quantidade: real('quantidade').notNull(),
    // Preço da lista do cliente no momento; precoUnitario = com desconto.
    precoTabela: real('preco_tabela').notNull(),
    descontoPct: real('desconto_pct').notNull().default(0),
    precoUnitario: real('preco_unitario').notNull(),
    // Vendedor digitou o preço (pode ser acima da tabela, como no SAP); o
    // descontoPct fica calculado a partir dele (negativo = acréscimo).
    precoManual: integer('preco_manual', { mode: 'boolean' }).notNull().default(false),
    // Cliente aprovou esse item (pedido parcial: só os aceitos viram pedido).
    aceito: integer('aceito', { mode: 'boolean' }).notNull().default(true),
    // Utilização no SAP (Usage): 10 = V - Ven Comercial, 9 = V - Ven Prod
    // Própria, 21 = V - Ven Consumo. Todas as empresas escolhem (fiscal, 2026-11-11).
    utilizacao: integer('utilizacao'),
  },
  (t) => ({ cotacaoIdx: index('idx_cotacoes_crm_itens_cotacao').on(t.cotacaoId) })
)

// Tudo o que aconteceu com a cotação (criou, pediu aprovação, aprovou,
// enviou, perdeu…), pra aparecer na linha do tempo da cotação.
export const cotacoesCrmHistorico = sqliteTable(
  'cotacoes_crm_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cotacaoId: integer('cotacao_id').notNull().references(() => cotacoesCrm.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    acao: text('acao').notNull(),
    detalhe: text('detalhe'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ cotacaoIdx: index('idx_cotacoes_crm_historico_cotacao').on(t.cotacaoId) })
)

// Foto de cada produto (código do item no SAP) — módulo próprio, usado na
// cotação e no documento impresso (João, 2026-11-10); pode servir a outras
// telas. Origem 'catalogo' = recorte do catálogo em PDF (semente em
// data/fotosProdutos.ts); 'upload' = trocada/escolhida à mão (vale sempre);
// 'midia' = pasta de produtos do Arquivos/Mídia com o código no nome; 'tipo'
// = foto ilustrativa do tipo de peça (ver lib/fotosProdutos.ts).
export const itemFotos = sqliteTable('item_fotos', {
  itemCodigo: text('item_codigo').primaryKey(),
  url: text('url').notNull(),
  origem: text('origem', { enum: ['catalogo', 'upload', 'midia', 'tipo'] }).notNull(),
  atualizadoPorId: integer('atualizado_por_id').references(() => users.id, { onDelete: 'set null' }),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
})

// Transportadoras do SAP (fornecedores do grupo TRANSPORTE), copiadas junto
// com o catálogo — lista de escolha na cotação (João, 2026-11-11).
export const sapTransportadoras = sqliteTable('sap_transportadoras', {
  codigo: text('codigo').primaryKey(),
  nome: text('nome').notNull(),
  // Pedidos de venda desde 01/10 com essa transportadora (ordena a lista).
  usos: integer('usos').notNull().default(0),
  atualizadoEm: text('atualizado_em').notNull(),
})

// Cadastro de cliente feito no CRM → SAP (João, 2026-11-11: "vamos parar de
// puxar novos cadastros do SAP; vendedor cadastra no CRM com o que o SAP
// precisa, vai pro SAP e a Izabelly do financeiro aprova"). O CRM cria o
// cliente INATIVO no SAP (Valid tNO / Frozen tYES, igual hoje) e o cliente
// no CRM; aprovar = ativar no SAP. `dados` = JSON do formulário (ver
// lib/sapCadastroCliente.ts → DadosCadastro). historico = [{em, por, acao, detalhe}].
export const cadastrosClientesSap = sqliteTable(
  'cadastros_clientes_sap',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    status: text('status', { enum: ['rascunho', 'aguardando', 'devolvido', 'aprovado'] }).notNull().default('rascunho'),
    cardCode: text('card_code'),
    dados: text('dados').notNull(),
    motivoDevolucao: text('motivo_devolucao'),
    erroSap: text('erro_sap'),
    historico: text('historico').notNull().default('[]'),
    enviadoEm: text('enviado_em'),
    aprovadoEm: text('aprovado_em'),
    aprovadoPorId: integer('aprovado_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    statusIdx: index('idx_cadastros_sap_status').on(t.status),
    clienteIdx: index('idx_cadastros_sap_cliente').on(t.clienteId),
  })
)

// Adiantamento PIX (financeiro, 2026-11-13): venda à vista / entrada + boleto
// precisa do comprovante do PIX anexado pelo vendedor — sem ele a expedição
// não agenda nem fecha a coleta. O financeiro confere (À conferir → Conferido).
// Uma linha por venda, criada quando o vendedor anexa.
export const adiantamentosPix = sqliteTable(
  'adiantamentos_pix',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    vendaId: integer('venda_id').notNull().references(() => vendas.id, { onDelete: 'cascade' }),
    comprovantePath: text('comprovante_path'),
    comprovanteNome: text('comprovante_nome'),
    anexadoEm: text('anexado_em'),
    anexadoPor: integer('anexado_por').references(() => users.id, { onDelete: 'set null' }),
    conferidoEm: text('conferido_em'),
    conferidoPor: integer('conferido_por').references(() => users.id, { onDelete: 'set null' }),
    observacao: text('observacao'),
    // 'garantia' = vendedor avisou que não vai ter comprovante (venda de
    // garantia). Conta como "enviado": o financeiro ainda confere.
    semComprovanteMotivo: text('sem_comprovante_motivo'),
    // Erro do processo (João, 2026-12-01): o vendedor não anexou no card e
    // mandou pela conversa com a Rubia — o financeiro anexa por ele e
    // registra o erro pra melhorar o processo. null = sem erro.
    erroTipo: text('erro_tipo'),
    erroObs: text('erro_obs'),
    erroEm: text('erro_em'),
    erroPor: integer('erro_por').references(() => users.id, { onDelete: 'set null' }),
    // Cliente esperando no balcão (João, 2026-12-03): sobe pro topo da
    // conferência do financeiro, destacado.
    clienteBalcao: integer('cliente_balcao', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    vendaUq: uniqueIndex('uq_adiantamentos_pix_venda').on(t.vendaId),
  })
)

// Solicitação de link de pagamento (financeiro, 2026-11-13): o vendedor pede,
// o financeiro cria o link (beluíno) e cola aqui; o vendedor copia/manda.
export const linksPagamento = sqliteTable(
  'links_pagamento',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    clienteNome: text('cliente_nome').notNull(),
    documento: text('documento'),
    vendedorId: integer('vendedor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    valor: real('valor').notNull(),
    parcelas: integer('parcelas').notNull().default(1),
    numeroPedido: text('numero_pedido'),
    descricao: text('descricao'),
    emailCliente: text('email_cliente'),
    telefoneCliente: text('telefone_cliente'),
    observacaoVendedor: text('observacao_vendedor'),
    // Campos do formulário do beluíno (João, 2026-11-16): telefone fixo,
    // endereço de entrega (JSON {cep,numero,endereco,cidade,estado,complemento}
    // ou null = não informar), itens (JSON [{produto,preco,qtd}]), formas de
    // pagamento (cartão c/ parcelas + bandeira, PIX).
    telefoneFixo: text('telefone_fixo'),
    enderecoEntrega: text('endereco_entrega'),
    itens: text('itens'),
    cartao: integer('cartao', { mode: 'boolean' }).notNull().default(true),
    bandeira: text('bandeira'),
    pix: integer('pix', { mode: 'boolean' }).notNull().default(false),
    status: text('status', { enum: ['solicitado', 'criado', 'pago', 'cancelado'] }).notNull().default('solicitado'),
    link: text('link'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    criadoEm: text('criado_em'),
    observacaoFinanceiro: text('observacao_financeiro'),
    pagoEm: text('pago_em'),
    canceladoEm: text('cancelado_em'),
    motivoCancelamento: text('motivo_cancelamento'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    statusIdx: index('idx_links_pagamento_status').on(t.status),
  })
)

// Arquivos para contabilidade (Suy, contas a pagar, 2026-11-13): parecido com
// Arquivos/Mídia, mas só o financeiro vê e o arquivo fica numa pasta que não
// abre por link direto (rota /contabilidade-arquivo/:id checa a permissão).
export const contabilidadePastas = sqliteTable('contabilidade_pastas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  pastaPaiId: integer('pasta_pai_id').references((): AnySQLiteColumn => contabilidadePastas.id, { onDelete: 'cascade' }),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const contabilidadeArquivos = sqliteTable(
  'contabilidade_arquivos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    pastaId: integer('pasta_id').references(() => contabilidadePastas.id, { onDelete: 'cascade' }),
    nomeOriginal: text('nome_original').notNull(),
    nomeArmazenado: text('nome_armazenado').notNull(),
    tipoArquivo: text('tipo_arquivo'),
    tamanhoBytes: integer('tamanho_bytes'),
    enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    // Exclusão vai pra lixeira (só quem gerencia restaura/vê).
    excluidoEm: text('excluido_em'),
    excluidoPor: integer('excluido_por').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => ({
    pastaIdx: index('idx_contabilidade_arquivos_pasta').on(t.empresaId, t.pastaId),
  })
)

// Cobrança automática (financeiro, 2026-11-13): títulos vencidos das contas a
// receber do SAP (sap_titulos_abertos) entram sozinhos 1 dia útil depois do
// vencimento. Régua: dias úteis 1–5 cobrar (WhatsApp/ligação/e-mail, cada
// clique registra), 6º dia útil sem pagar → cartório (+ aviso ao cliente),
// 10 dias pra voltar e conferir, 60 dias do vencimento sem pagar → RC. Sumiu
// do SAP = pago. `chave` = empresa|cliente|tipo|documento|parcela.
export const cobrancaTitulos = sqliteTable(
  'cobranca_titulos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    chave: text('chave').notNull(),
    empresaSlug: text('empresa_slug'),
    codigoCliente: text('codigo_cliente').notNull(),
    nomeCliente: text('nome_cliente'),
    tipo: text('tipo').notNull(),
    documento: text('documento').notNull(),
    parcela: text('parcela'),
    emissao: text('emissao'),
    // Banco (forma de pagamento da nota no SAP) e CNPJ/CPF — 2026-11-17.
    formaPagamento: text('forma_pagamento'),
    formaPagamentoDesc: text('forma_pagamento_desc'),
    cnpjCliente: text('cnpj_cliente'),
    vencimento: text('vencimento').notNull(),
    valor: real('valor').notNull(),
    vendedorSap: text('vendedor_sap'),
    status: text('status', { enum: ['cobrar', 'cartorio', 'rc', 'pago'] }).notNull().default('cobrar'),
    cartorioEm: text('cartorio_em'),
    cartorioAvisoEm: text('cartorio_aviso_em'),
    retornoEm: text('retorno_em'),
    retornoVerificadoEm: text('retorno_verificado_em'),
    retornoResultado: text('retorno_resultado'),
    rcEm: text('rc_em'),
    pagoEm: text('pago_em'),
    pagoAuto: integer('pago_auto', { mode: 'boolean' }).notNull().default(false),
    observacao: text('observacao'),
    atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    chaveUq: uniqueIndex('uq_cobranca_titulos_chave').on(t.chave),
    statusIdx: index('idx_cobranca_titulos_status').on(t.status, t.codigoCliente),
  })
)

export const cobrancaContatos = sqliteTable(
  'cobranca_contatos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tituloId: integer('titulo_id').notNull().references(() => cobrancaTitulos.id, { onDelete: 'cascade' }),
    canal: text('canal', { enum: ['whatsapp', 'ligacao', 'email', 'outro'] }).notNull(),
    // 'observacao' = só anotação (João 2026-11-18), não conta na régua.
    tipo: text('tipo', { enum: ['cobranca', 'aviso_cartorio', 'retorno', 'observacao'] }).notNull().default('cobranca'),
    diaRegua: integer('dia_regua'),
    observacao: text('observacao'),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    // Ligação do PABX/GoTo que virou este contato (registro automático +
    // gravação) — lib/cobrancaLigacoes.ts, 2026-11-17.
    pabxLigacaoId: integer('pabx_ligacao_id').references(() => pabxLigacoesProcessadas.id, { onDelete: 'set null' }),
    // Ligação pelo WhatsApp: o print da tela é a prova (obrigatório; tempo e
    // texto opcionais) — João, 2026-11-18.
    printPath: text('print_path'),
  },
  (t) => ({
    tituloIdx: index('idx_cobranca_contatos_titulo').on(t.tituloId),
    ligacaoIdx: index('idx_cobranca_contatos_ligacao').on(t.pabxLigacaoId),
  })
)

// ---------------------------------------------------------------------------
// Módulo Marketing (0176) — planejamento de conteúdo, revisão por IA,
// persona/SWOT e Instagram via Graph API. Ver router/marketingModulo.ts.
export const mktPlanos = sqliteTable('mkt_planos', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  mes: text('mes').notNull(),
  dados: text('dados').notNull().default('{}'),
  atualizadoPor: integer('atualizado_por').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ uqEmpresaMes: uniqueIndex('uq_mkt_planos_empresa_mes').on(t.empresaId, t.mes) }))

export const mktPecas = sqliteTable('mkt_pecas', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  planoId: text('plano_id').notNull().references(() => mktPlanos.id, { onDelete: 'cascade' }),
  data: text('data'),
  hora: text('hora'),
  tipo: text('tipo').notNull().default('Vídeo'),
  pilar: text('pilar'),
  titulo: text('titulo').notNull().default(''),
  gancho: text('gancho').notNull().default(''),
  cta: text('cta').notNull().default(''),
  canais: text('canais').notNull().default('[]'),
  status: text('status').notNull().default('Ideia'),
  roteiro: text('roteiro').notNull().default(''),
  legenda: text('legenda').notNull().default(''),
  obs: text('obs').notNull().default(''),
  analise: text('analise'),
  aprovadoEm: text('aprovado_em'),
  aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
  // 0177: quadro por etapa, peças automáticas da semana e link do arquivo final.
  responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
  checklist: text('checklist').notNull().default('[]'),
  origem: text('origem').notNull().default('manual'),
  linkMidia: text('link_midia').notNull().default(''),
  // 0179: anexos (vídeo/arte, também em Arquivos/Mídia) e aprovações dos revisores.
  anexos: text('anexos').notNull().default('[]'),
  pastaId: integer('pasta_id'),
  roteiroAprovadoEm: text('roteiro_aprovado_em'),
  roteiroAprovadoPor: text('roteiro_aprovado_por'),
  finalAprovadoEm: text('final_aprovado_em'),
  finalAprovadoPor: text('final_aprovado_por'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresaData: index('idx_mkt_pecas_empresa_data').on(t.empresaId, t.data), plano: index('idx_mkt_pecas_plano').on(t.planoId) }))

export const mktIdeias = sqliteTable('mkt_ideias', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  url: text('url').notNull().default(''),
  nota: text('nota').notNull().default(''),
  status: text('status').notNull().default('nova'),
  usadaEm: text('usada_em'),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  titulo: text('titulo').notNull().default(''),
  detalhes: text('detalhes').notNull().default(''),
  adaptacao: text('adaptacao').notNull().default(''),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresa: index('idx_mkt_ideias_empresa').on(t.empresaId, t.status) }))

export const mktAnalises = sqliteTable('mkt_analises', {
  chave: text('chave').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  tipo: text('tipo').notNull(),
  mes: text('mes'),
  texto: text('texto').notNull().default(''),
  dados: text('dados'),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresa: index('idx_mkt_analises_empresa').on(t.empresaId, t.tipo) }))

export const mktPerfis = sqliteTable('mkt_perfis', {
  empresaId: integer('empresa_id').primaryKey().references(() => empresas.id),
  personas: text('personas').notNull().default('[]'),
  swot: text('swot').notNull().default('{}'),
  concorrentes: text('concorrentes').notNull().default('[]'),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const mktIgContas = sqliteTable('mkt_ig_contas', {
  empresaId: integer('empresa_id').primaryKey().references(() => empresas.id),
  pageId: text('page_id').notNull(),
  pageNome: text('page_nome'),
  igUserId: text('ig_user_id').notNull(),
  username: text('username'),
  pageToken: text('page_token'),
  ultimoSync: text('ultimo_sync'),
  ultimoErro: text('ultimo_erro'),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const mktIgMidias = sqliteTable('mkt_ig_midias', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  tipo: text('tipo').notNull(),
  mediaType: text('media_type'),
  permalink: text('permalink'),
  legenda: text('legenda').notNull().default(''),
  publicadoEm: text('publicado_em').notNull(),
  data: text('data').notNull(),
  views: integer('views').notNull().default(0),
  alcance: integer('alcance').notNull().default(0),
  curtidas: integer('curtidas').notNull().default(0),
  comentarios: integer('comentarios').notNull().default(0),
  compartilhamentos: integer('compartilhamentos').notNull().default(0),
  salvos: integer('salvos').notNull().default(0),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresaData: index('idx_mkt_ig_midias_empresa_data').on(t.empresaId, t.data) }))

// Stories das marcas (João, 2026-11-30): o Instagram apaga em 24h e a Meta só
// deixa ler os números enquanto está no ar, então o sync de hora em hora guarda
// cada story aqui (com miniatura salva em /uploads) e vai atualizando os números.
export const mktIgStories = sqliteTable('mkt_ig_stories', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  publicadoEm: text('publicado_em').notNull(),
  data: text('data').notNull(),
  mediaType: text('media_type'),
  permalink: text('permalink'),
  legenda: text('legenda').notNull().default(''),
  miniatura: text('miniatura'),
  alcance: integer('alcance').notNull().default(0),
  views: integer('views').notNull().default(0),
  respostas: integer('respostas').notNull().default(0),
  saidas: integer('saidas').notNull().default(0),
  avancos: integer('avancos').notNull().default(0),
  voltas: integer('voltas').notNull().default(0),
  proximos: integer('proximos').notNull().default(0),
  compartilhamentos: integer('compartilhamentos').notNull().default(0),
  interacoes: integer('interacoes').notNull().default(0),
  seguidores: integer('seguidores').notNull().default(0),
  visitasPerfil: integer('visitas_perfil').notNull().default(0),
  cliquesLink: integer('cliques_link').notNull().default(0),
  capturas: integer('capturas').notNull().default(0),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresaData: index('idx_mkt_ig_stories_empresa_data').on(t.empresaId, t.data) }))

export const mktIgComentarios = sqliteTable('mkt_ig_comentarios', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  midiaId: text('midia_id').notNull(),
  usuario: text('usuario'),
  texto: text('texto').notNull().default(''),
  publicadoEm: text('publicado_em').notNull(),
  respondido: integer('respondido', { mode: 'boolean' }).notNull().default(false),
  daMarca: integer('da_marca', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({ empresa: index('idx_mkt_ig_coment_empresa').on(t.empresaId, t.publicadoEm) }))

export const mktIgConversas = sqliteTable('mkt_ig_conversas', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  contato: text('contato'),
  ultimaMensagem: text('ultima_mensagem').notNull().default(''),
  ultimaEm: text('ultima_em').notNull(),
  ultimaDoCliente: integer('ultima_do_cliente', { mode: 'boolean' }).notNull().default(false),
  mensagens: text('mensagens').notNull().default('[]'),
}, (t) => ({ empresa: index('idx_mkt_ig_conversas_empresa').on(t.empresaId, t.ultimaEm) }))

export const mktIgSeguidores = sqliteTable('mkt_ig_seguidores', {
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  data: text('data').notNull(),
  seguidores: integer('seguidores').notNull(),
}, (t) => ({ pk: primaryKey({ columns: [t.empresaId, t.data] }) }))

export const mktConcorrentesFotos = sqliteTable('mkt_concorrentes_fotos', {
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  handle: text('handle').notNull(),
  data: text('data').notNull(),
  seguidores: integer('seguidores'),
  posts: integer('posts'),
  midias: text('midias').notNull().default('[]'),
  erro: text('erro'),
}, (t) => ({ pk: primaryKey({ columns: [t.empresaId, t.handle, t.data] }) }))

// 0178: números de todas as redes vindos da mLabs (robô diário → POST /api/marketing/mlabs).
export const mktRedesResumo = sqliteTable('mkt_redes_resumo', {
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  rede: text('rede').notNull(),
  data: text('data').notNull(),
  nome: text('nome'),
  seguidores: integer('seguidores'),
  ganhoPeriodo: integer('ganho_periodo'),
  crescimentoPct: real('crescimento_pct'),
  posts: integer('posts'),
  reels: integer('reels'),
  viewsMediaReel: real('views_media_reel'),
  engajamentoPct: real('engajamento_pct'),
  periodoInicio: text('periodo_inicio'),
  periodoFim: text('periodo_fim'),
}, (t) => ({ pk: primaryKey({ columns: [t.empresaId, t.rede, t.data] }) }))

export const mktRedesPosts = sqliteTable('mkt_redes_posts', {
  id: text('id').primaryKey(),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id),
  rede: text('rede').notNull(),
  publicadoEm: text('publicado_em').notNull(),
  data: text('data').notNull(),
  tipo: text('tipo'),
  texto: text('texto').notNull().default(''),
  link: text('link'),
  views: integer('views'),
  alcance: integer('alcance'),
  curtidas: integer('curtidas'),
  comentarios: integer('comentarios'),
  compartilhamentos: integer('compartilhamentos'),
  salvos: integer('salvos'),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresaData: index('idx_mkt_redes_posts_empresa_data').on(t.empresaId, t.data) }))

// Marketing parte 2 (0177) — comentários/aprovações da peça, links de
// aprovação sem login e pedidos de outros setores ao marketing.
export const mktPecaComentarios = sqliteTable('mkt_peca_comentarios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  pecaId: text('peca_id').notNull().references(() => mktPecas.id, { onDelete: 'cascade' }),
  tipo: text('tipo').notNull().default('comentario'), // comentario | aprovado | ajuste
  autorNome: text('autor_nome').notNull().default(''),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  texto: text('texto').notNull().default(''),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ peca: index('idx_mkt_peca_comentarios_peca').on(t.pecaId) }))

export const mktAprovLinks = sqliteTable('mkt_aprov_links', {
  token: text('token').primaryKey(),
  titulo: text('titulo').notNull().default(''),
  pecaIds: text('peca_ids').notNull().default('[]'),
  criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
  expiraEm: text('expira_em').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const mktDemandas = sqliteTable('mkt_demandas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').references(() => empresas.id),
  solicitanteId: integer('solicitante_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  titulo: text('titulo').notNull(),
  descricao: text('descricao').notNull().default(''),
  tipo: text('tipo').notNull().default('Arte'),
  prioridade: text('prioridade').notNull().default('Normal'),
  prazo: text('prazo'),
  status: text('status').notNull().default('Novo'),
  responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
  linkEntrega: text('link_entrega').notNull().default(''),
  resposta: text('resposta').notNull().default(''),
  concluidoEm: text('concluido_em'),
  anexos: text('anexos').notNull().default('[]'),
  pastaId: integer('pasta_id'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ status: index('idx_mkt_demandas_status').on(t.status) }))

// Marketing parte 3 (0179): versões do roteiro (cada revisor numa cor) e base de conhecimento.
export const mktPecaVersoes = sqliteTable('mkt_peca_versoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  pecaId: text('peca_id').notNull().references(() => mktPecas.id, { onDelete: 'cascade' }),
  roteiro: text('roteiro').notNull().default(''),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  autorNome: text('autor_nome').notNull().default(''),
  revisor: integer('revisor', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ peca: index('idx_mkt_peca_versoes_peca').on(t.pecaId) }))

// 0183: data em que a peça entrou/saiu de cada etapa do Quadro (gatilhos no banco).
export const mktPecaEtapas = sqliteTable('mkt_peca_etapas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  pecaId: text('peca_id').notNull().references(() => mktPecas.id, { onDelete: 'cascade' }),
  etapa: text('etapa').notNull(),
  entrouEm: text('entrou_em').notNull().default(sql`(datetime('now'))`),
  saiuEm: text('saiu_em'),
  porNome: text('por_nome').notNull().default(''),
  estimado: integer('estimado', { mode: 'boolean' }).notNull().default(false),
}, (t) => ({ peca: index('idx_mkt_peca_etapas_peca').on(t.pecaId) }))

export const mktConhecimento = sqliteTable('mkt_conhecimento', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').references(() => empresas.id),
  categoria: text('categoria').notNull().default('Informações gerais'),
  titulo: text('titulo').notNull().default(''),
  texto: text('texto').notNull().default(''),
  arquivoNome: text('arquivo_nome'),
  arquivoPath: text('arquivo_path'),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ empresa: index('idx_mkt_conhecimento_empresa').on(t.empresaId) }))

// Controle de serviços (Compretec Loja Física, João 2026-11-27) — ver
// drizzle/0197_servicos_loja.sql e router/servicos.ts.
export const STATUS_SERVICO = ['montando_orcamento', 'aguardando_cliente', 'em_andamento', 'finalizado', 'nao_aprovou'] as const
export const servicos = sqliteTable(
  'servicos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    origem: text('origem', { enum: ['carteira', 'marketing', 'prospeccao', 'avulso'] }).notNull().default('carteira'),
    clienteNome: text('cliente_nome').notNull(),
    telefone: text('telefone'),
    manutencao: integer('manutencao', { mode: 'boolean' }).notNull().default(false),
    redeAr: integer('rede_ar', { mode: 'boolean' }).notNull().default(false),
    instalacao: integer('instalacao', { mode: 'boolean' }).notNull().default(false),
    compressor: text('compressor'),
    descricao: text('descricao'),
    endereco: text('endereco'),
    valorMaoObra: real('valor_mao_obra'),
    valorMaterial: real('valor_material'),
    status: text('status', { enum: STATUS_SERVICO }).notNull().default('montando_orcamento'),
    statusDesde: text('status_desde').notNull().default(sql`(datetime('now'))`),
    // Montando orçamento: resposta ao cliente em no máximo 1 dia útil.
    prazoOrcamento: text('prazo_orcamento'),
    orcamentoRespondidoEm: text('orcamento_respondido_em'),
    // Aguardando cliente: data do próximo contato (vira ligação na agenda).
    proximoContato: text('proximo_contato'),
    compromissoId: integer('compromisso_id').references(() => compromissos.id, { onDelete: 'set null' }),
    dataExecucao: text('data_execucao'),
    motivoNaoAprovouCategoria: text('motivo_nao_aprovou_categoria'),
    motivoNaoAprovou: text('motivo_nao_aprovou'),
    finalizadoEm: text('finalizado_em'),
    vendaId: integer('venda_id').references(() => vendas.id, { onDelete: 'set null' }),
    funilMensalId: integer('funil_mensal_id').references(() => funilMensal.id, { onDelete: 'set null' }),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    empresaStatusIdx: index('idx_servicos_empresa_status').on(t.empresaId, t.status),
    clienteIdx: index('idx_servicos_cliente').on(t.clienteId),
    leadIdx: index('idx_servicos_lead').on(t.leadId),
  })
)

export const servicoEventos = sqliteTable(
  'servico_eventos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    servicoId: integer('servico_id').notNull().references(() => servicos.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    // criado | status | contato | visita | edicao | nota
    tipo: text('tipo').notNull(),
    statusDe: text('status_de'),
    statusPara: text('status_para'),
    texto: text('texto'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ servicoIdx: index('idx_servico_eventos_servico').on(t.servicoId) })
)

export const servicoVisitas = sqliteTable(
  'servico_visitas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    servicoId: integer('servico_id').notNull().references(() => servicos.id, { onDelete: 'cascade' }),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    // levantamento (medir/orçar) | execucao | retorno
    objetivo: text('objetivo', { enum: ['levantamento', 'execucao', 'retorno'] }).notNull().default('levantamento'),
    endereco: text('endereco'),
    checkinEm: text('checkin_em').notNull(),
    latCheckin: real('lat_checkin'),
    lngCheckin: real('lng_checkin'),
    precisaoCheckinM: real('precisao_checkin_m'),
    checkoutEm: text('checkout_em'),
    latCheckout: real('lat_checkout'),
    lngCheckout: real('lng_checkout'),
    observacoes: text('observacoes'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ servicoIdx: index('idx_servico_visitas_servico').on(t.servicoId) })
)

// Pré-cadastro da Odin Compressores (João, 2026-12-03): cada CNPJ/CPF que vira
// proposta ganha um código L00001… (sequencial). Um CNPJ = um código; outro
// vendedor não consegue abrir proposta pro mesmo CNPJ. No Fechado o cadastro
// é completado e vai pro SAP inativo → aprovação da Isa (cadastroSapId).
export const preCadastrosOdin = sqliteTable(
  'pre_cadastros_odin',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    codigo: text('codigo').notNull(),
    documento: text('documento').notNull(),
    nome: text('nome').notNull(),
    propostaId: integer('proposta_id').references(() => propostas.id, { onDelete: 'set null' }),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    vendedorId: integer('vendedor_id').references(() => users.id, { onDelete: 'set null' }),
    criadoPorId: integer('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
    cadastroSapId: integer('cadastro_sap_id').references(() => cadastrosClientesSap.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    codigoUq: uniqueIndex('uq_pre_cadastro_odin_codigo').on(t.empresaId, t.codigo),
    docUq: uniqueIndex('uq_pre_cadastro_odin_doc').on(t.empresaId, t.documento),
  })
)

// Odin Compressores (João, 2026-12-04): pedido de consulta/limite de crédito
// feito pela proposta → a Agatha (chave credito_propostas_odin) faz a
// solicitação de verdade em Consulta/Solicitação de Crédito.
export const pedidosCreditoProposta = sqliteTable(
  'pedidos_credito_proposta',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
    propostaId: integer('proposta_id').notNull().references(() => propostas.id, { onDelete: 'cascade' }),
    solicitanteId: integer('solicitante_id').references(() => users.id, { onDelete: 'set null' }),
    tipo: text('tipo', { enum: ['consulta', 'limite'] }).notNull().default('consulta'),
    valorPedido: real('valor_pedido'),
    observacao: text('observacao'),
    status: text('status', { enum: ['aguardando', 'feito', 'cancelado'] }).notNull().default('aguardando'),
    solicitacaoCreditoId: integer('solicitacao_credito_id').references(() => solicitacoesCredito.id, { onDelete: 'set null' }),
    feitoPorId: integer('feito_por_id').references(() => users.id, { onDelete: 'set null' }),
    feitoEm: text('feito_em'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    statusIdx: index('idx_pedidos_credito_proposta_status').on(t.empresaId, t.status),
    propostaIdx: index('idx_pedidos_credito_proposta_proposta').on(t.propostaId),
  })
)

// ─── Importações 2.0 (João, 2026-12-07) ────────────────────────────────────
// Controle completo das importações do grupo (procedimento de 13 etapas +
// planilha "Controle de Importações" de ~/Downloads/importacoes): processo →
// itens → pagamentos/câmbio → custos da DI (custo de entrada por peça) →
// documentos → histórico. Setor único do grupo (sem escopo de empresa
// ativa): empresaId diz de qual empresa é o processo (null = várias).
// Convive com a tela antiga "Importações e nacionais" (compras_invoices).
export const IMP_STATUS = [
  'em_preparacao',
  'cotacao',
  'aguardando_aprovacao',
  'aprovado',
  'enviado_fornecedor',
  'pedido_po',
  'proforma_pi',
  'sinal_pago',
  'producao',
  'inspecao',
  'embarcado',
  'em_transito',
  'no_porto',
  'desembaraco',
  'recebido',
  'cancelado',
] as const

export const impProcessos = sqliteTable(
  'imp_processos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    // "ODIN 017.26" — prefixo da empresa + sequência + ano (2 dígitos)
    codigo: text('codigo').notNull(),
    prefixo: text('prefixo').notNull(),
    sequencia: integer('sequencia').notNull(),
    ano: integer('ano').notNull(),
    empresaId: integer('empresa_id').references(() => empresas.id, { onDelete: 'set null' }),
    fornecedor: text('fornecedor'),
    importador: text('importador'), // trading (ex.: IZE)
    status: text('status', { enum: IMP_STATUS }).notNull().default('em_preparacao'),
    statusDesde: text('status_desde').notNull().default(sql`(datetime('now'))`),
    responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
    poPi: text('po_pi'),
    numeroInvoice: text('numero_invoice'),
    incoterm: text('incoterm', { enum: ['EXW', 'FOB', 'CFR', 'CIF', 'DDP'] }),
    modal: text('modal', { enum: ['maritimo', 'aereo', 'rodoviario'] }).notNull().default('maritimo'),
    valorFobUsd: real('valor_fob_usd'),
    condicaoPagamento: text('condicao_pagamento'),
    prazoProducaoDias: integer('prazo_producao_dias'),
    // Datas YYYY-MM-DD
    dataPedido: text('data_pedido'),
    etdPrevisto: text('etd_previsto'),
    etdReal: text('etd_real'),
    etaPrevisto: text('eta_previsto'),
    etaReal: text('eta_real'),
    dataRecebimento: text('data_recebimento'),
    freeTimeDias: integer('free_time_dias'),
    container: text('container'),
    bl: text('bl'),
    navio: text('navio'),
    portoOrigem: text('porto_origem'),
    portoDestino: text('porto_destino'),
    despachante: text('despachante'),
    numeroDi: text('numero_di'),
    dataDi: text('data_di'),
    canal: text('canal', { enum: ['verde', 'amarelo', 'vermelho', 'cinza'] }),
    observacoes: text('observacoes'),
    // Última atualização da produção (cobrar a cada 15 dias)
    producaoAtualizadaEm: text('producao_atualizada_em'),
    aprovadoPor: integer('aprovado_por').references(() => users.id, { onDelete: 'set null' }),
    aprovadoEm: text('aprovado_em'),
    ajustePedido: text('ajuste_pedido'),
    motivoCancelamento: text('motivo_cancelamento'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    deletedAt: text('deleted_at'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({
    codigoUnico: uniqueIndex('imp_processos_codigo_unique').on(t.codigo),
    statusIdx: index('idx_imp_processos_status').on(t.status),
  })
)

export const impItens = sqliteTable(
  'imp_itens',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    processoId: integer('processo_id').notNull().references(() => impProcessos.id, { onDelete: 'cascade' }),
    // Pedido por fornecedor pode juntar itens de várias empresas
    empresaId: integer('empresa_id').references(() => empresas.id, { onDelete: 'set null' }),
    codigo: text('codigo'),
    codigoSap: text('codigo_sap'),
    descricao: text('descricao').notNull(),
    ncm: text('ncm'),
    quantidade: real('quantidade').notNull().default(0),
    precoUnitUsd: real('preco_unit_usd').notNull().default(0),
    custoEstimadoUnit: real('custo_estimado_unit'),
    // Nº da invoice de onde o item veio (reimportar a mesma invoice troca só
    // os itens dela; um processo pode ter várias invoices).
    invoice: text('invoice'),
    // Linha de frete/seguro que vem dentro da invoice (CIF): entra no valor
    // aduaneiro, não é peça.
    eFrete: integer('e_frete', { mode: 'boolean' }).notNull().default(false),
    ordem: integer('ordem').notNull().default(0),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ processoIdx: index('idx_imp_itens_processo').on(t.processoId) })
)

export const impPagamentos = sqliteTable(
  'imp_pagamentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    processoId: integer('processo_id').notNull().references(() => impProcessos.id, { onDelete: 'cascade' }),
    // parcela = parte da condição de pagamento do fornecedor (nome livre em rotulo)
    tipo: text('tipo', { enum: ['parcela', 'sinal', 'saldo', 'frete_internacional', 'impostos', 'despesas_brasil', 'outro'] }).notNull(),
    rotulo: text('rotulo'),
    percentual: real('percentual'),
    ordem: integer('ordem').notNull().default(1000),
    moeda: text('moeda', { enum: ['USD', 'BRL'] }).notNull().default('USD'),
    valor: real('valor').notNull(),
    vencimento: text('vencimento'),
    pago: integer('pago', { mode: 'boolean' }).notNull().default(false),
    dataPagamento: text('data_pagamento'),
    cambio: real('cambio'),
    observacao: text('observacao'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ processoIdx: index('idx_imp_pagamentos_processo').on(t.processoId) })
)

// Uma linha por processo: extrato da DI/DUIMP + notas das despesas.
export const impCustos = sqliteTable('imp_custos', {
  processoId: integer('processo_id').primaryKey().references(() => impProcessos.id, { onDelete: 'cascade' }),
  cambioDi: real('cambio_di'),
  freteUsd: real('frete_usd'),
  seguroUsd: real('seguro_usd'),
  ii: real('ii'),
  ipi: real('ipi'),
  pis: real('pis'),
  cofins: real('cofins'),
  icms: real('icms'),
  taxasPortuarias: real('taxas_portuarias'),
  armazenagem: real('armazenagem'),
  despachante: real('despachante'),
  freteInterno: real('frete_interno'),
  outras: real('outras'),
  // Resumo da DUIMP lida do PDF (valor aduaneiro oficial, adições por NCM,
  // itens) — o custo usa isso pra bater com a nota. Ver importacoesRegras.ts.
  duimpJson: text('duimp_json'),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const impDocumentos = sqliteTable(
  'imp_documentos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    processoId: integer('processo_id').notNull().references(() => impProcessos.id, { onDelete: 'cascade' }),
    tipo: text('tipo').notNull(),
    nomeOriginal: text('nome_original').notNull(),
    nomeArmazenado: text('nome_armazenado').notNull(),
    tipoArquivo: text('tipo_arquivo'),
    tamanho: integer('tamanho'),
    enviadoPor: integer('enviado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ processoIdx: index('idx_imp_documentos_processo').on(t.processoId) })
)

export const impHistorico = sqliteTable(
  'imp_historico',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    processoId: integer('processo_id').notNull().references(() => impProcessos.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    tipo: text('tipo', { enum: ['status', 'edicao', 'comentario', 'aprovacao', 'documento', 'pagamento', 'custos', 'itens'] }).notNull(),
    deStatus: text('de_status'),
    paraStatus: text('para_status'),
    texto: text('texto'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ processoIdx: index('idx_imp_historico_processo').on(t.processoId) })
)

// Marcos IA (João, 2026-12-11) — ver lib/marcosIa.ts.
export const marcosPerguntas = sqliteTable(
  'marcos_perguntas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    empresaId: integer('empresa_id').notNull(),
    conversaId: text('conversa_id').notNull(),
    // Dia de Brasília (YYYY-MM-DD) — o limite diário conta por ele.
    dia: text('dia').notNull(),
    pergunta: text('pergunta').notNull(),
    resposta: text('resposta'),
    situacao: text('situacao', { enum: ['respondendo', 'respondida', 'fora_do_assunto', 'erro'] }).notNull().default('respondendo'),
    // Só os nomes dos arquivos: o conteúdo vai pra IA e não fica salvo.
    anexos: text('anexos').notNull().default('[]'),
    consultas: text('consultas').notNull().default('[]'),
    tokensEntrada: integer('tokens_entrada').notNull().default(0),
    tokensSaida: integer('tokens_saida').notNull().default(0),
    custoUsd: real('custo_usd').notNull().default(0),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ diaIdx: index('idx_marcos_dia').on(t.dia, t.userId), conversaIdx: index('idx_marcos_conversa').on(t.conversaId, t.id) })
)

// Calendário de datas do marketing (João, 2026-12-11) — lib/calendarioMkt.ts.
// Colaborador é separado de usuário porque nem todo mundo tem login no CRM.
export const mktColaboradores = sqliteTable('mkt_colaboradores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  nome: text('nome').notNull(),
  apelido: text('apelido').notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  empresa: text('empresa').notNull().default(''),
  cargo: text('cargo').notNull().default(''),
  setor: text('setor').notNull().default(''),
  nascimento: text('nascimento'),
  admissao: text('admissao'),
  ativo: integer('ativo', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const mktDatas = sqliteTable('mkt_datas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  // 'aniv:12:2027' etc. — evita criar a mesma data duas vezes. Null = criada na mão.
  chave: text('chave').unique('uq_mkt_datas_chave'),
  tipo: text('tipo', { enum: ['aniversario', 'tempo_casa', 'comemorativa', 'funcao', 'outra'] }).notNull(),
  titulo: text('titulo').notNull(),
  data: text('data').notNull(),
  colaboradorId: integer('colaborador_id').references(() => mktColaboradores.id, { onDelete: 'cascade' }),
  publico: text('publico').notNull().default(''),
  obs: text('obs').notNull().default(''),
  // anotada = só a direção vê; programada = foi pra equipe do marketing
  situacao: text('situacao', { enum: ['anotada', 'programada', 'descartada'] }).notNull().default('anotada'),
  responsavelId: integer('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
  antecedencia: integer('antecedencia').notNull().default(7),
  noCrm: integer('no_crm', { mode: 'boolean' }).notNull().default(true),
  nosGrupos: integer('nos_grupos', { mode: 'boolean' }).notNull().default(true),
  nasRedes: integer('nas_redes', { mode: 'boolean' }).notNull().default(true),
  alvo: text('alvo').notNull().default('{"tipo":"todas"}'),
  recadoData: text('recado_data').notNull(),
  recadoTitulo: text('recado_titulo').notNull().default(''),
  recadoTexto: text('recado_texto').notNull().default(''),
  legenda: text('legenda').notNull().default(''),
  imagens: text('imagens').notNull().default('[]'),
  arteEm: text('arte_em'),
  artePor: text('arte_por'),
  recadoId: integer('recado_id').references(() => recados.id, { onDelete: 'set null' }),
  recadoEm: text('recado_em'),
  gruposEm: text('grupos_em'),
  gruposPor: text('grupos_por'),
  redesEm: text('redes_em'),
  redesPor: text('redes_por'),
  // avisos do sininho já mandados (ex: 'comecar,atrasada')
  avisos: text('avisos').notNull().default(''),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => ({ dataIdx: index('idx_mkt_datas_data').on(t.data) }))

// Beemotik (João, 2026-12-14): a empresa que lê as conversas de WhatsApp dos
// vendedores avisa o CRM por webhook (routes/beemotik.ts, lib/beemotik.ts).
// Cada conversa ("sessão" pra eles: acaba depois de 8h sem mensagem) vira
// contato confirmado no card/prospect/lead — igual o vendedor clicando no
// WhatsApp e depois em Confirmar.
//
// Número de WhatsApp da empresa (canal de escuta) → vendedor. 1 número por
// vendedor (João: ninguém divide número). Preenchido sozinho com o número que
// vem em cada aviso; o superAdmin liga cada número a um usuário.
export const beemotikNumeros = sqliteTable('beemotik_numeros', {
  numero: text('numero').primaryKey(), // E.164 como veio, ex: +5547999998888
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
})

// Avisos já recebidos (webhook-id) — a Beemotik pode mandar o mesmo aviso
// mais de uma vez; esse id é o mesmo em todas as tentativas.
export const beemotikEventos = sqliteTable('beemotik_eventos', {
  id: text('id').primaryKey(),
  tipo: text('tipo').notNull(),
  sessaoId: text('sessao_id'),
  recebidoEm: text('recebido_em').notNull().default(sql`(datetime('now'))`),
})

// Uma linha por conversa. `revisao` = maior revision já aplicada (os avisos
// podem chegar fora de ordem). Quando não deu pra registrar, `motivo` diz
// Telefones a mais do lead (0221) — o principal continua em leads.ddd/phone.
export const leadTelefones = sqliteTable('lead_telefones', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  numero: text('numero').notNull(),
  rotulo: text('rotulo'),
  criadoPorId: integer('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
})

// por quê (aparece na tela pra alguém resolver).
export const beemotikConversas = sqliteTable('beemotik_conversas', {
  sessaoId: text('sessao_id').primaryKey(),
  revisao: integer('revisao').notNull().default(0),
  canalNumero: text('canal_numero'),
  contatoTelefone: text('contato_telefone'),
  contatoNome: text('contato_nome'),
  primeiraDirecao: text('primeira_direcao'), // inbound = cliente mandou primeiro
  mensagens: integer('mensagens'),
  ligacoes: integer('ligacoes'),
  iniciadaEm: text('iniciada_em'), // UTC 'YYYY-MM-DD HH:MM:SS'
  encerradaEm: text('encerrada_em'),
  resumo: text('resumo'),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  empresaId: integer('empresa_id').references(() => empresas.id, { onDelete: 'set null' }),
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
  registroContatoId: integer('registro_contato_id').references(() => registroContato.id, { onDelete: 'set null' }),
  prospeccaoRegistroId: integer('prospeccao_registro_id').references(() => prospeccaoRegistros.id, { onDelete: 'set null' }),
  // Telefone da Agenda de contatos (fornecedor/transportadora/interno) — 0218.
  agendaContatoId: integer('agenda_contato_id'),
  // Transferida pra outro vendedor (0221): passa a ser dele e conta pra ele.
  transferidoParaId: integer('transferido_para_id').references(() => users.id, { onDelete: 'set null' }),
  transferidoPorId: integer('transferido_por_id').references(() => users.id, { onDelete: 'set null' }),
  transferidoEm: text('transferido_em'),
  motivo: text('motivo'),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  iniciadaIdx: index('idx_beemotik_conversas_iniciada').on(t.iniciadaEm),
}))

// Agenda de contatos que NÃO são clientes (João, 2026-12-14): fornecedor,
// transportadora, contato interno (funcionário do Grupo Odin). Nasce da tela
// da Beemotik ("Não é cliente") ou à mão em /agenda-contatos. Conversa de
// WhatsApp com esse telefone fica marcada com o tipo e não vira pendência.
export const agendaContatos = sqliteTable('agenda_contatos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tipo: text('tipo', { enum: ['fornecedor', 'transportadora', 'interno'] }).notNull(),
  nome: text('nome').notNull(),
  empresa: text('empresa'), // nome da transportadora/fornecedor, ou setor/empresa do grupo
  telefone: text('telefone').notNull(), // E.164, ex: +5547999998888
  observacao: text('observacao'),
  criadoPorId: integer('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
  atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  telIdx: uniqueIndex('uq_agenda_contatos_telefone').on(t.telefone),
}))

// Observações do cliente (João, 2026-12-14): agora que os contatos entram
// sozinhos (Beemotik no WhatsApp + central telefônica), o vendedor precisa
// de um lugar só pra ESCREVER como está a tratativa — uma linha do tempo de
// observações. Vale pra cliente da carteira, prospect (os dois em `clientes`)
// e lead. Cobrança: pelo menos 1 observação nova por mês de cada um
// (selo no card + contador + relatório). Ninguém apaga: editar guarda o
// texto antigo em `observacao_edicoes`.
export const observacoes = sqliteTable('observacoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  empresaId: integer('empresa_id').notNull().references(() => empresas.id, { onDelete: 'cascade' }),
  clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'cascade' }),
  leadId: integer('lead_id').references(() => leads.id, { onDelete: 'cascade' }),
  texto: text('texto').notNull(),
  autorId: integer('autor_id').references(() => users.id, { onDelete: 'set null' }),
  criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`), // UTC
  editadoEm: text('editado_em'),
  editadoPorId: integer('editado_por_id').references(() => users.id, { onDelete: 'set null' }),
}, (t) => ({
  clienteIdx: index('idx_observacoes_cliente').on(t.clienteId, t.criadoEm),
  leadIdx: index('idx_observacoes_lead').on(t.leadId, t.criadoEm),
  empresaIdx: index('idx_observacoes_empresa_criado').on(t.empresaId, t.criadoEm),
}))

export const observacaoEdicoes = sqliteTable('observacao_edicoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  observacaoId: integer('observacao_id').notNull().references(() => observacoes.id, { onDelete: 'cascade' }),
  textoAnterior: text('texto_anterior').notNull(),
  textoNovo: text('texto_novo').notNull(),
  editadoPorId: integer('editado_por_id').references(() => users.id, { onDelete: 'set null' }),
  editadoEm: text('editado_em').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  obsIdx: index('idx_observacao_edicoes_obs').on(t.observacaoId),
}))

// Correção de vínculo no Meu WhatsApp (João, 2026-12-14): vendedor ligou a
// conversa ao cliente/lead errado → desfaz, e fica registrado quem corrigiu,
// quando, de onde saiu e por quê. O par telefone × cadastro errado vai pra
// cá também, pra próxima conversa desse número não cair no mesmo lugar.
export const beemotikCorrecoes = sqliteTable('beemotik_correcoes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sessaoId: text('sessao_id').notNull(),
  telefone: text('telefone'), // E.164 do contato
  clienteId: integer('cliente_id'), // cadastro errado (um dos três)
  leadId: integer('lead_id'),
  agendaContatoId: integer('agenda_contato_id'),
  antes: text('antes').notNull(), // descrição legível: "Cliente X (Joitec)"
  motivo: text('motivo'),
  porId: integer('por_id').references(() => users.id, { onDelete: 'set null' }),
  em: text('em').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  sessaoIdx: index('idx_beemotik_correcoes_sessao').on(t.sessaoId),
  telIdx: index('idx_beemotik_correcoes_tel').on(t.telefone),
}))

// Resumo do dia do WhatsApp (João, 2026-12-15) — lib/resumoWhatsappDia.ts.
// Uma linha por vendedor (dono da conversa) por dia (data BR). `dados` = JSON
// com visão geral + listas (esperando resposta, orçamentos, fechamentos,
// retornar hoje) que a IA tirou dos resumos da Beemotik.
export const beemotikResumosDia = sqliteTable('beemotik_resumos_dia', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  data: text('data').notNull(), // 'YYYY-MM-DD' (dia no horário de Brasília)
  conversas: integer('conversas').notNull().default(0),
  dados: text('dados'),
  modelo: text('modelo'),
  situacao: text('situacao', { enum: ['gerando', 'ok', 'erro'] }).notNull().default('gerando'),
  erro: text('erro'),
  // Vendedor marcou "Li o resumo" no aviso que trava a tela (igual Recados).
  lidoEm: text('lido_em'),
  geradoEm: text('gerado_em').notNull().default(sql`(datetime('now'))`),
}, (t) => ({
  uq: uniqueIndex('uq_beemotik_resumos_dia').on(t.userId, t.data),
  dataIdx: index('idx_beemotik_resumos_dia_data').on(t.data),
}))

export const observacoesRelations = relations(observacoes, ({ one, many }) => ({
  autor: one(users, { fields: [observacoes.autorId], references: [users.id], relationName: 'observacaoAutor' }),
  editadoPor: one(users, { fields: [observacoes.editadoPorId], references: [users.id], relationName: 'observacaoEditadoPor' }),
  edicoes: many(observacaoEdicoes),
}))

export const observacaoEdicoesRelations = relations(observacaoEdicoes, ({ one }) => ({
  observacao: one(observacoes, { fields: [observacaoEdicoes.observacaoId], references: [observacoes.id] }),
  editadoPor: one(users, { fields: [observacaoEdicoes.editadoPorId], references: [users.id] }),
}))

// 0224: base de conhecimento do Marcos (lib/marcosBase.ts). `tipo` arquivo =
// um PDF de Arquivos/Mídia (texto por página em marcos_trechos, com busca
// FTS5 em marcos_trechos_fts, criada só na migração); nota = texto livre da
// direção que vai inteiro nas instruções do Marcos.
export const marcosFontes = sqliteTable(
  'marcos_fontes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tipo: text('tipo', { enum: ['arquivo', 'nota'] }).notNull(),
    arquivoId: integer('arquivo_id').references(() => marketingArquivos.id, { onDelete: 'cascade' }),
    empresaId: integer('empresa_id').references(() => empresas.id, { onDelete: 'cascade' }),
    titulo: text('titulo').notNull(),
    texto: text('texto'),
    situacao: text('situacao', { enum: ['pendente', 'lendo', 'pronto', 'sem_texto', 'erro'] }).notNull().default('pendente'),
    paginas: integer('paginas').notNull().default(0),
    erro: text('erro'),
    criadoPor: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    criadoEm: text('criado_em').notNull().default(sql`(datetime('now'))`),
    atualizadoEm: text('atualizado_em').notNull().default(sql`(datetime('now'))`),
  },
  (t) => ({ arquivoUq: uniqueIndex('uq_marcos_fontes_arquivo').on(t.arquivoId) })
)

export const marcosTrechos = sqliteTable(
  'marcos_trechos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fonteId: integer('fonte_id').notNull().references(() => marcosFontes.id, { onDelete: 'cascade' }),
    pagina: integer('pagina').notNull(),
    texto: text('texto').notNull(),
  },
  (t) => ({ fonteIdx: index('idx_marcos_trechos_fonte').on(t.fonteId) })
)
