CREATE TABLE `imp_processos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`codigo` text NOT NULL,
	`prefixo` text NOT NULL,
	`sequencia` integer NOT NULL,
	`ano` integer NOT NULL,
	`empresa_id` integer,
	`fornecedor` text,
	`importador` text,
	`status` text DEFAULT 'em_preparacao' NOT NULL,
	`status_desde` text DEFAULT (datetime('now')) NOT NULL,
	`responsavel_id` integer,
	`po_pi` text,
	`numero_invoice` text,
	`incoterm` text,
	`modal` text DEFAULT 'maritimo' NOT NULL,
	`valor_fob_usd` real,
	`condicao_pagamento` text,
	`prazo_producao_dias` integer,
	`data_pedido` text,
	`etd_previsto` text,
	`etd_real` text,
	`eta_previsto` text,
	`eta_real` text,
	`data_recebimento` text,
	`free_time_dias` integer,
	`container` text,
	`bl` text,
	`navio` text,
	`porto_origem` text,
	`porto_destino` text,
	`despachante` text,
	`numero_di` text,
	`data_di` text,
	`canal` text,
	`observacoes` text,
	`producao_atualizada_em` text,
	`aprovado_por` integer,
	`aprovado_em` text,
	`ajuste_pedido` text,
	`motivo_cancelamento` text,
	`criado_por` integer,
	`deleted_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`empresa_id`) REFERENCES `empresas`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`responsavel_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`aprovado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`criado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `imp_custos` (
	`processo_id` integer PRIMARY KEY NOT NULL,
	`cambio_di` real,
	`frete_usd` real,
	`seguro_usd` real,
	`ii` real,
	`ipi` real,
	`pis` real,
	`cofins` real,
	`icms` real,
	`taxas_portuarias` real,
	`armazenagem` real,
	`despachante` real,
	`frete_interno` real,
	`outras` real,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`processo_id`) REFERENCES `imp_processos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `imp_documentos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`processo_id` integer NOT NULL,
	`tipo` text NOT NULL,
	`nome_original` text NOT NULL,
	`nome_armazenado` text NOT NULL,
	`tipo_arquivo` text,
	`tamanho` integer,
	`enviado_por` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`processo_id`) REFERENCES `imp_processos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`enviado_por`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `imp_historico` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`processo_id` integer NOT NULL,
	`user_id` integer,
	`tipo` text NOT NULL,
	`de_status` text,
	`para_status` text,
	`texto` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`processo_id`) REFERENCES `imp_processos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `imp_itens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`processo_id` integer NOT NULL,
	`empresa_id` integer,
	`codigo` text,
	`codigo_sap` text,
	`descricao` text NOT NULL,
	`ncm` text,
	`quantidade` real DEFAULT 0 NOT NULL,
	`preco_unit_usd` real DEFAULT 0 NOT NULL,
	`custo_estimado_unit` real,
	`invoice` text,
	`e_frete` integer DEFAULT false NOT NULL,
	`ordem` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`processo_id`) REFERENCES `imp_processos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`empresa_id`) REFERENCES `empresas`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `imp_pagamentos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`processo_id` integer NOT NULL,
	`tipo` text NOT NULL,
	`moeda` text DEFAULT 'USD' NOT NULL,
	`valor` real NOT NULL,
	`vencimento` text,
	`pago` integer DEFAULT false NOT NULL,
	`data_pagamento` text,
	`cambio` real,
	`observacao` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`processo_id`) REFERENCES `imp_processos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_imp_documentos_processo` ON `imp_documentos` (`processo_id`);
--> statement-breakpoint
CREATE INDEX `idx_imp_historico_processo` ON `imp_historico` (`processo_id`);
--> statement-breakpoint
CREATE INDEX `idx_imp_itens_processo` ON `imp_itens` (`processo_id`);
--> statement-breakpoint
CREATE INDEX `idx_imp_pagamentos_processo` ON `imp_pagamentos` (`processo_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `imp_processos_codigo_unique` ON `imp_processos` (`codigo`);
--> statement-breakpoint
CREATE INDEX `idx_imp_processos_status` ON `imp_processos` (`status`);
--> statement-breakpoint
INSERT OR IGNORE INTO `sidebar_group_items` (`group_id`, `link_to`, `ordem`)
SELECT g.`id`, '/admin/importacoes', COALESCE((SELECT MAX(i.`ordem`) FROM `sidebar_group_items` i WHERE i.`group_id` = g.`id`), 0) + 1
FROM `sidebar_groups` g WHERE UPPER(TRIM(g.`nome`)) = 'COMPRAS';
