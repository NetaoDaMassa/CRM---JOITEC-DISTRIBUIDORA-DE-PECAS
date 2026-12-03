-- Pré-cadastro da Odin Compressores (João, 2026-12-03): toda proposta ganha um código L00001… preso ao CNPJ/CPF.
-- Ninguém mais cria Lead no Portal One; no Fechado o cadastro é completado e vai pra aprovação (Isa).
CREATE TABLE `pre_cadastros_odin` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`empresa_id` integer NOT NULL REFERENCES `empresas`(`id`) ON DELETE cascade,
	`codigo` text NOT NULL,
	`documento` text NOT NULL,
	`nome` text NOT NULL,
	`proposta_id` integer REFERENCES `propostas`(`id`) ON DELETE set null,
	`lead_id` integer REFERENCES `leads`(`id`) ON DELETE set null,
	`vendedor_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`criado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
	`cadastro_sap_id` integer REFERENCES `cadastros_clientes_sap`(`id`) ON DELETE set null,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_pre_cadastro_odin_codigo` ON `pre_cadastros_odin` (`empresa_id`,`codigo`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_pre_cadastro_odin_doc` ON `pre_cadastros_odin` (`empresa_id`,`documento`);
