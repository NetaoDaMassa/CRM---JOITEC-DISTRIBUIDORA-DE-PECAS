-- Resumo do dia do WhatsApp (João, 2026-12-15): todo dia a IA junta as
-- conversas da Beemotik de cada vendedor num resumo só (esperando resposta,
-- orçamentos, fechamentos, retornar hoje). Só no CRM; o gestor vê todos.
-- `lido_em`: o vendedor é obrigado a ler (aviso na tela igual aos Recados).
CREATE TABLE `beemotik_resumos_dia` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `user_id` integer NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
  `data` text NOT NULL,
  `conversas` integer DEFAULT 0 NOT NULL,
  `dados` text,
  `modelo` text,
  `situacao` text DEFAULT 'gerando' NOT NULL,
  `erro` text,
  `lido_em` text,
  `gerado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_beemotik_resumos_dia` ON `beemotik_resumos_dia` (`user_id`,`data`);
--> statement-breakpoint
CREATE INDEX `idx_beemotik_resumos_dia_data` ON `beemotik_resumos_dia` (`data`);
