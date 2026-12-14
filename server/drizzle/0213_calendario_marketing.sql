-- Calendário de datas do marketing (João, 2026-12-11): aniversários, tempo de
-- casa, datas comemorativas e de função; recado do dia no CRM e controle da arte.
CREATE TABLE IF NOT EXISTS `mkt_colaboradores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nome` text NOT NULL,
	`apelido` text NOT NULL,
	`user_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`empresa` text DEFAULT '' NOT NULL,
	`cargo` text DEFAULT '' NOT NULL,
	`setor` text DEFAULT '' NOT NULL,
	`nascimento` text,
	`admissao` text,
	`ativo` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `mkt_datas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chave` text,
	`tipo` text NOT NULL,
	`titulo` text NOT NULL,
	`data` text NOT NULL,
	`colaborador_id` integer REFERENCES `mkt_colaboradores`(`id`) ON DELETE cascade,
	`publico` text DEFAULT '' NOT NULL,
	`obs` text DEFAULT '' NOT NULL,
	`situacao` text DEFAULT 'anotada' NOT NULL,
	`responsavel_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`antecedencia` integer DEFAULT 7 NOT NULL,
	`no_crm` integer DEFAULT true NOT NULL,
	`nos_grupos` integer DEFAULT true NOT NULL,
	`nas_redes` integer DEFAULT true NOT NULL,
	`alvo` text DEFAULT '{"tipo":"todas"}' NOT NULL,
	`recado_data` text NOT NULL,
	`recado_titulo` text DEFAULT '' NOT NULL,
	`recado_texto` text DEFAULT '' NOT NULL,
	`legenda` text DEFAULT '' NOT NULL,
	`imagens` text DEFAULT '[]' NOT NULL,
	`arte_em` text,
	`arte_por` text,
	`recado_id` integer REFERENCES `recados`(`id`) ON DELETE set null,
	`recado_em` text,
	`grupos_em` text,
	`grupos_por` text,
	`redes_em` text,
	`redes_por` text,
	`avisos` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_mkt_datas_chave` ON `mkt_datas` (`chave`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_mkt_datas_data` ON `mkt_datas` (`data`);
--> statement-breakpoint
ALTER TABLE `recados` ADD `expira_em` text;
