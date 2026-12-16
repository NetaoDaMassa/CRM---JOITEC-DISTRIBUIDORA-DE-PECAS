-- Almoxarifado (João, 2026-12-16): estantes de prateleira pros itens
-- pequenos. Estante = porta-pallet com tipo 'estante'; cada caixa é uma
-- vaga (andar = nível, posição = caixa, capacidade 1). Caixa pode ter um
-- mínimo de um item: abaixo dele vira alerta de reposição.
ALTER TABLE `estoque_porta_pallets` ADD `tipo` text DEFAULT 'porta_pallet' NOT NULL;
--> statement-breakpoint
ALTER TABLE `estoque_vagas` ADD `minimo` real;
--> statement-breakpoint
ALTER TABLE `estoque_vagas` ADD `item_minimo` text;
