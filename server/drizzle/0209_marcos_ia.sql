-- Marcos IA (João, 2026-12-11): cada pergunta feita ao assistente, com o
-- custo em dólar. É o que segura o orçamento do mês e mostra o uso por pessoa.
CREATE TABLE IF NOT EXISTS `marcos_perguntas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`empresa_id` integer NOT NULL,
	`conversa_id` text NOT NULL,
	`dia` text NOT NULL,
	`pergunta` text NOT NULL,
	`resposta` text,
	`situacao` text DEFAULT 'respondendo' NOT NULL,
	`anexos` text DEFAULT '[]' NOT NULL,
	`consultas` text DEFAULT '[]' NOT NULL,
	`tokens_entrada` integer DEFAULT 0 NOT NULL,
	`tokens_saida` integer DEFAULT 0 NOT NULL,
	`custo_usd` real DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_marcos_dia` ON `marcos_perguntas` (`dia`,`user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_marcos_conversa` ON `marcos_perguntas` (`conversa_id`,`id`);
