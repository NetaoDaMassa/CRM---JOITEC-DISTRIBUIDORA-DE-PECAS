-- Agenda pessoal com convidados + sala de reunião (João, 2026-12-07): cada um tem a própria agenda,
-- pode convidar outras pessoas (de qualquer empresa do grupo) e reservar uma sala sem choque de horário.
CREATE TABLE `salas_reuniao` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nome` text NOT NULL,
	`local` text,
	`capacidade` integer,
	`ativo` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
ALTER TABLE `compromissos` ADD `duracao_min` integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `compromissos` ADD `sala_id` integer REFERENCES `salas_reuniao`(`id`) ON DELETE set null;--> statement-breakpoint
CREATE TABLE `compromisso_participantes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`compromisso_id` integer NOT NULL REFERENCES `compromissos`(`id`) ON DELETE cascade,
	`user_id` integer NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
	`resposta` text DEFAULT 'pendente' NOT NULL,
	`respondido_em` text,
	`notificado` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_compromisso_participante` ON `compromisso_participantes` (`compromisso_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_compromisso_participantes_user` ON `compromisso_participantes` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_compromissos_sala_data` ON `compromissos` (`sala_id`,`data_hora`);
