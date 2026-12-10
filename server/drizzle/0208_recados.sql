-- Recados (João, 2026-12-10): quem tem a permissão 'dar_recados' manda um
-- recado pra todas as empresas, algumas empresas ou pessoas. Aparece grande
-- na tela até a pessoa marcar como visto; o histórico fica guardado.
CREATE TABLE IF NOT EXISTS `recados` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`autor_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`autor_nome` text NOT NULL,
	`titulo` text NOT NULL,
	`mensagem` text DEFAULT '' NOT NULL,
	`imagens` text DEFAULT '[]' NOT NULL,
	`alvo` text NOT NULL,
	`alvo_descricao` text NOT NULL,
	`retirado_em` text,
	`retirado_por_nome` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recado_destinatarios` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recado_id` integer NOT NULL REFERENCES `recados`(`id`) ON DELETE cascade,
	`user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`user_nome` text NOT NULL,
	`empresa_nome` text NOT NULL,
	`visto_em` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_recado_destinatario` ON `recado_destinatarios` (`recado_id`,`user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_recado_destinatarios_user` ON `recado_destinatarios` (`user_id`,`visto_em`);
