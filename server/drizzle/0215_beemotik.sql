-- Beemotik (João, 2026-12-14): conversas de WhatsApp lidas pela Beemotik
-- viram contato confirmado no CRM. Ver lib/beemotik.ts.
CREATE TABLE IF NOT EXISTS `beemotik_numeros` (
  `numero` text PRIMARY KEY NOT NULL,
  `user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `atualizado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `beemotik_eventos` (
  `id` text PRIMARY KEY NOT NULL,
  `tipo` text NOT NULL,
  `sessao_id` text,
  `recebido_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `beemotik_conversas` (
  `sessao_id` text PRIMARY KEY NOT NULL,
  `revisao` integer DEFAULT 0 NOT NULL,
  `canal_numero` text,
  `contato_telefone` text,
  `contato_nome` text,
  `primeira_direcao` text,
  `mensagens` integer,
  `ligacoes` integer,
  `iniciada_em` text,
  `encerrada_em` text,
  `resumo` text,
  `user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `empresa_id` integer REFERENCES `empresas`(`id`) ON DELETE set null,
  `cliente_id` integer REFERENCES `clientes`(`id`) ON DELETE set null,
  `lead_id` integer REFERENCES `leads`(`id`) ON DELETE set null,
  `registro_contato_id` integer REFERENCES `registro_contato`(`id`) ON DELETE set null,
  `prospeccao_registro_id` integer REFERENCES `prospeccao_registros`(`id`) ON DELETE set null,
  `motivo` text,
  `criado_em` text DEFAULT (datetime('now')) NOT NULL,
  `atualizado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_beemotik_conversas_iniciada` ON `beemotik_conversas` (`iniciada_em`);
