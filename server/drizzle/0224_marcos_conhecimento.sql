-- Base de conhecimento do Marcos (João, 2026-12-15): a direção escolhe
-- arquivos de Arquivos/Mídia (catálogos em PDF) e escreve anotações. O texto
-- de cada página é lido uma vez e guardado; o Marcos pesquisa por palavra.
CREATE TABLE `marcos_fontes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `tipo` text NOT NULL,
  `arquivo_id` integer REFERENCES `marketing_arquivos`(`id`) ON DELETE cascade,
  `empresa_id` integer REFERENCES `empresas`(`id`) ON DELETE cascade,
  `titulo` text NOT NULL,
  `texto` text,
  `situacao` text DEFAULT 'pendente' NOT NULL,
  `paginas` integer DEFAULT 0 NOT NULL,
  `erro` text,
  `criado_por` integer REFERENCES `users`(`id`) ON DELETE set null,
  `criado_em` text DEFAULT (datetime('now')) NOT NULL,
  `atualizado_em` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_marcos_fontes_arquivo` ON `marcos_fontes` (`arquivo_id`);
--> statement-breakpoint
CREATE TABLE `marcos_trechos` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `fonte_id` integer NOT NULL REFERENCES `marcos_fontes`(`id`) ON DELETE cascade,
  `pagina` integer NOT NULL,
  `texto` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_marcos_trechos_fonte` ON `marcos_trechos` (`fonte_id`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `marcos_trechos_fts` USING fts5(`texto`, content='marcos_trechos', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER `marcos_trechos_ai` AFTER INSERT ON `marcos_trechos` BEGIN
  INSERT INTO `marcos_trechos_fts`(rowid, texto) VALUES (new.id, new.texto);
END;
--> statement-breakpoint
CREATE TRIGGER `marcos_trechos_ad` AFTER DELETE ON `marcos_trechos` BEGIN
  INSERT INTO `marcos_trechos_fts`(`marcos_trechos_fts`, rowid, texto) VALUES ('delete', old.id, old.texto);
END;
