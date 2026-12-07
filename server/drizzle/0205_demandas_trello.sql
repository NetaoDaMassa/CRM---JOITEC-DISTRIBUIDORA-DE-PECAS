-- Demandas estilo Trello (João/Jéssica, 2026-12-07): quadros com membros, prioridade (Crítica/Alta/Normal/Programada),
-- checklist, "esperando alguém"/"precisa de aprovação", rotinas que criam cartões sozinhas, fechamento do dia e revisão de sexta.
CREATE TABLE `demanda_quadros` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`empresa_id` integer NOT NULL REFERENCES `empresas`(`id`) ON DELETE cascade,
	`nome` text NOT NULL,
	`cor` text DEFAULT 'gold' NOT NULL,
	`criado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`arquivado` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE TABLE `demanda_quadro_membros` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quadro_id` integer NOT NULL REFERENCES `demanda_quadros`(`id`) ON DELETE cascade,
	`user_id` integer NOT NULL REFERENCES `users`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_demanda_quadro_membro` ON `demanda_quadro_membros` (`quadro_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `demanda_rotinas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quadro_id` integer NOT NULL REFERENCES `demanda_quadros`(`id`) ON DELETE cascade,
	`titulo` text NOT NULL,
	`descricao` text,
	`responsavel_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`frequencia` text NOT NULL,
	`dia_semana` integer,
	`dia_mes` integer,
	`prioridade` text DEFAULT 'normal' NOT NULL,
	`ativo` integer DEFAULT true NOT NULL,
	`ultima_geracao` text,
	`criado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE TABLE `demanda_checklist` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`demanda_id` integer NOT NULL REFERENCES `demandas`(`id`) ON DELETE cascade,
	`texto` text NOT NULL,
	`feito` integer DEFAULT false NOT NULL,
	`ordem` integer DEFAULT 0 NOT NULL,
	`feito_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`feito_em` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE INDEX `idx_demanda_checklist_demanda` ON `demanda_checklist` (`demanda_id`);--> statement-breakpoint
CREATE TABLE `demanda_fechamentos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
	`tipo` text NOT NULL,
	`data` text NOT NULL,
	`concluidas` text,
	`pendentes` text,
	`repassar` text,
	`riscos` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_demanda_fechamento` ON `demanda_fechamentos` (`user_id`,`tipo`,`data`);--> statement-breakpoint
ALTER TABLE `demanda_estagios` ADD `quadro_id` integer REFERENCES `demanda_quadros`(`id`) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `demandas` ADD `quadro_id` integer REFERENCES `demanda_quadros`(`id`) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `demandas` ADD `prioridade` text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE `demandas` ADD `aguardando_tipo` text;--> statement-breakpoint
ALTER TABLE `demandas` ADD `aguardando_user_id` integer REFERENCES `users`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `demandas` ADD `rotina_id` integer REFERENCES `demanda_rotinas`(`id`) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `idx_demandas_quadro` ON `demandas` (`quadro_id`);--> statement-breakpoint
CREATE INDEX `idx_demandas_atribuido` ON `demandas` (`atribuido_para_id`);--> statement-breakpoint
-- Cada empresa que já tinha board ganha o quadro "Geral" com as fases e cartões que já existiam.
INSERT INTO `demanda_quadros` (`empresa_id`, `nome`) SELECT DISTINCT `empresa_id`, 'Geral' FROM `demanda_estagios`;--> statement-breakpoint
UPDATE `demanda_estagios` SET `quadro_id` = (SELECT q.`id` FROM `demanda_quadros` q WHERE q.`empresa_id` = `demanda_estagios`.`empresa_id`);--> statement-breakpoint
UPDATE `demandas` SET `quadro_id` = (SELECT e.`quadro_id` FROM `demanda_estagios` e WHERE e.`id` = `demandas`.`estagio_id`);
