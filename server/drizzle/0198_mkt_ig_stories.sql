-- Marketing → Stories (João, 2026-11-30): histórico dos stories das marcas.
CREATE TABLE `mkt_ig_stories` (
	`id` text PRIMARY KEY NOT NULL,
	`empresa_id` integer NOT NULL,
	`publicado_em` text NOT NULL,
	`data` text NOT NULL,
	`media_type` text,
	`permalink` text,
	`legenda` text DEFAULT '' NOT NULL,
	`miniatura` text,
	`alcance` integer DEFAULT 0 NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`respostas` integer DEFAULT 0 NOT NULL,
	`saidas` integer DEFAULT 0 NOT NULL,
	`avancos` integer DEFAULT 0 NOT NULL,
	`voltas` integer DEFAULT 0 NOT NULL,
	`proximos` integer DEFAULT 0 NOT NULL,
	`compartilhamentos` integer DEFAULT 0 NOT NULL,
	`interacoes` integer DEFAULT 0 NOT NULL,
	`seguidores` integer DEFAULT 0 NOT NULL,
	`visitas_perfil` integer DEFAULT 0 NOT NULL,
	`cliques_link` integer DEFAULT 0 NOT NULL,
	`capturas` integer DEFAULT 0 NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`empresa_id`) REFERENCES `empresas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_mkt_ig_stories_empresa_data` ON `mkt_ig_stories` (`empresa_id`,`data`);
