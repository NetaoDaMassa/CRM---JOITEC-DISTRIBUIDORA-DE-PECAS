-- Almoxarifado (João, 2026-12-14): pedido de mudança — todo mover/retirar
-- fica registrado (quem pediu, quem fez, quando), e o histórico passa a
-- guardar a quantidade de cada movimento.
CREATE TABLE `estoque_pedidos_mudanca` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`empresa_id` integer NOT NULL REFERENCES `empresas`(`id`),
	`tipo` text NOT NULL,
	`item_codigo` text NOT NULL,
	`item_nome` text,
	`maquina_id` integer REFERENCES `estoque_maquinas`(`id`) ON DELETE set null,
	`peca_id` integer,
	`origem` text,
	`destino_vaga_id` integer REFERENCES `estoque_vagas`(`id`) ON DELETE set null,
	`destino_pallet` integer,
	`destino` text,
	`quantidade` real,
	`motivo` text,
	`status` text DEFAULT 'pendente' NOT NULL,
	`criado_por` integer REFERENCES `users`(`id`) ON DELETE set null,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`feito_por` integer REFERENCES `users`(`id`) ON DELETE set null,
	`feito_em` text,
	`obs_execucao` text
);
--> statement-breakpoint
CREATE INDEX `estoque_pedidos_mudanca_empresa_status_idx` ON `estoque_pedidos_mudanca` (`empresa_id`,`status`);
--> statement-breakpoint
ALTER TABLE `estoque_movimentos` ADD `quantidade` real;
--> statement-breakpoint
ALTER TABLE `estoque_movimentos` ADD `pedido_id` integer;
--> statement-breakpoint
CREATE INDEX `estoque_movimentos_empresa_created_idx` ON `estoque_movimentos` (`empresa_id`,`created_at`);
