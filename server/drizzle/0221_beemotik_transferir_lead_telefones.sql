-- Meu WhatsApp (João, 2026-12-14): a equipe de leads recebe no WhatsApp de um
-- o cliente que é de outro (hoje repassam num grupo). Agora a conversa pode
-- ser transferida pra quem é o dono, e passa a contar pra ele.
ALTER TABLE `beemotik_conversas` ADD `transferido_para_id` integer REFERENCES `users`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `beemotik_conversas` ADD `transferido_por_id` integer REFERENCES `users`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `beemotik_conversas` ADD `transferido_em` text;
--> statement-breakpoint
-- Lead com mais de um telefone (vincular conversa do WhatsApp a um lead que
-- já tem outro número). Entra no casamento de telefone da Beemotik e do PABX.
CREATE TABLE `lead_telefones` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `lead_id` integer NOT NULL REFERENCES `leads`(`id`) ON DELETE cascade,
  `numero` text NOT NULL,
  `rotulo` text,
  `criado_por_id` integer REFERENCES `users`(`id`) ON DELETE set null,
  `criado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_lead_telefones_lead` ON `lead_telefones` (`lead_id`);
