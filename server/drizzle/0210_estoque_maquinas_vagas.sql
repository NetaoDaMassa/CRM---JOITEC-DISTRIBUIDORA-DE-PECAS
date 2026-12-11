-- Porta-pallets ligados às Máquinas em Estoque (Odin Compressores, 2026-12-11):
-- container de origem na máquina + histórico de localização (não se perde
-- quando a vaga é liberada, nem quando a vaga/porta-pallet é excluída).
ALTER TABLE `estoque_maquinas` ADD `container` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `estoque_movimentos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`empresa_id` integer NOT NULL REFERENCES `empresas`(`id`),
	`maquina_id` integer REFERENCES `estoque_maquinas`(`id`) ON DELETE set null,
	`numero_serie` text NOT NULL,
	`tipo` text NOT NULL,
	`local` text NOT NULL,
	`motivo` text,
	`ordem_id` integer,
	`user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_estoque_mov_maquina` ON `estoque_movimentos` (`maquina_id`,`id`);
