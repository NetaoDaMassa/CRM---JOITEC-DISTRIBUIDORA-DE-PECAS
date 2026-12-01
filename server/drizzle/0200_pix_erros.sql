-- Adiantamento PIX (João, 2026-12-01): comprovante que veio pela conversa com a Rubia = erro do processo.
ALTER TABLE `adiantamentos_pix` ADD `erro_tipo` text;--> statement-breakpoint
ALTER TABLE `adiantamentos_pix` ADD `erro_obs` text;--> statement-breakpoint
ALTER TABLE `adiantamentos_pix` ADD `erro_em` text;--> statement-breakpoint
ALTER TABLE `adiantamentos_pix` ADD `erro_por` integer REFERENCES users(id) ON DELETE set null;
