-- Almoxarifado de peças (Joitec e Odin Tubos, João 2026-12-14): mesmo
-- porta-pallet/vaga/pallet da Odin Compressores, mas o que vai na vaga é um
-- item do SAP (código + quantidade), não uma máquina com número de série.
CREATE TABLE `estoque_pecas` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `empresa_id` integer NOT NULL REFERENCES `empresas`(`id`),
  `vaga_id` integer NOT NULL REFERENCES `estoque_vagas`(`id`) ON DELETE cascade,
  `pallet` integer NOT NULL DEFAULT 1,
  `item_codigo` text NOT NULL,
  `item_nome` text,
  `quantidade` real,
  `observacoes` text,
  `criado_por` integer REFERENCES `users`(`id`) ON DELETE set null,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `estoque_pecas_empresa_item` ON `estoque_pecas` (`empresa_id`, `item_codigo`);
