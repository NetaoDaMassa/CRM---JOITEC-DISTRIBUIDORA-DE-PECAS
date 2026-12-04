-- Odin Compressores (João, 2026-12-04): o vendedor pede a consulta/limite de crédito pela proposta e a
-- Agatha faz a solicitação na tela Consulta/Solicitação de Crédito (não bloqueia o vendedor ainda).
CREATE TABLE `pedidos_credito_proposta` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`empresa_id` integer NOT NULL REFERENCES `empresas`(`id`) ON DELETE cascade,
	`proposta_id` integer NOT NULL REFERENCES `propostas`(`id`) ON DELETE cascade,
	`solicitante_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`tipo` text DEFAULT 'consulta' NOT NULL,
	`valor_pedido` real,
	`observacao` text,
	`status` text DEFAULT 'aguardando' NOT NULL,
	`solicitacao_credito_id` integer REFERENCES `solicitacoes_credito`(`id`) ON DELETE set null,
	`feito_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`feito_em` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE INDEX `idx_pedidos_credito_proposta_status` ON `pedidos_credito_proposta` (`empresa_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_pedidos_credito_proposta_proposta` ON `pedidos_credito_proposta` (`proposta_id`);
