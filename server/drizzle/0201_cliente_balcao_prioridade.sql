-- Prioridade de cliente no balcão (João, 2026-12-03): consulta de crédito e conferência do PIX.
ALTER TABLE `solicitacoes_credito` ADD `cliente_balcao` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `adiantamentos_pix` ADD `cliente_balcao` integer DEFAULT 0 NOT NULL;
