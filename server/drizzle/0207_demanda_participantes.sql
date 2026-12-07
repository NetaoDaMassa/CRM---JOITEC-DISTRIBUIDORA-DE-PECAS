-- Demandas pessoais (João, 2026-12-07): o cartão é de quem criou; só aparece
-- pra outra pessoa se ela for responsável, estiver sendo esperada ou for
-- adicionada aqui.
CREATE TABLE IF NOT EXISTS `demanda_participantes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`demanda_id` integer NOT NULL REFERENCES `demandas`(`id`) ON DELETE cascade,
	`user_id` integer NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_demanda_participante` ON `demanda_participantes` (`demanda_id`,`user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_demanda_participantes_user` ON `demanda_participantes` (`user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_demandas_rotina` ON `demandas` (`rotina_id`);
