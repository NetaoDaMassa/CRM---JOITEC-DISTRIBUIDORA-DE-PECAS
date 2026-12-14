-- Agenda de contatos que não são clientes (João, 2026-12-14): fornecedor,
-- transportadora e contato interno. Ver schema.ts agendaContatos.
CREATE TABLE IF NOT EXISTS `agenda_contatos` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `tipo` text NOT NULL,
  `nome` text NOT NULL,
  `empresa` text,
  `telefone` text NOT NULL,
  `observacao` text,
  `criado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `criado_em` text DEFAULT (datetime('now')) NOT NULL,
  `atualizado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `uq_agenda_contatos_telefone` ON `agenda_contatos` (`telefone`);
--> statement-breakpoint
ALTER TABLE `beemotik_conversas` ADD `agenda_contato_id` integer;
