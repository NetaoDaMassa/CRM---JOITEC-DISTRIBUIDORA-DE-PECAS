-- Observações do cliente/prospect/lead + histórico de edição, e correções
-- de vínculo do Meu WhatsApp (João, 2026-12-14). Ver schema.ts.
CREATE TABLE IF NOT EXISTS `observacoes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `empresa_id` integer NOT NULL REFERENCES `empresas`(`id`) ON DELETE cascade,
  `cliente_id` integer REFERENCES `clientes`(`id`) ON DELETE cascade,
  `lead_id` integer REFERENCES `leads`(`id`) ON DELETE cascade,
  `texto` text NOT NULL,
  `autor_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `criado_em` text DEFAULT (datetime('now')) NOT NULL,
  `editado_em` text,
  `editado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_observacoes_cliente` ON `observacoes` (`cliente_id`,`criado_em`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_observacoes_lead` ON `observacoes` (`lead_id`,`criado_em`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_observacoes_empresa_criado` ON `observacoes` (`empresa_id`,`criado_em`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `observacao_edicoes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `observacao_id` integer NOT NULL REFERENCES `observacoes`(`id`) ON DELETE cascade,
  `texto_anterior` text NOT NULL,
  `texto_novo` text NOT NULL,
  `editado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `editado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_observacao_edicoes_obs` ON `observacao_edicoes` (`observacao_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `beemotik_correcoes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `sessao_id` text NOT NULL,
  `telefone` text,
  `cliente_id` integer,
  `lead_id` integer,
  `agenda_contato_id` integer,
  `antes` text NOT NULL,
  `motivo` text,
  `por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_beemotik_correcoes_sessao` ON `beemotik_correcoes` (`sessao_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_beemotik_correcoes_tel` ON `beemotik_correcoes` (`telefone`);
