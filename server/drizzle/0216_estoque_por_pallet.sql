-- Almoxarifado Odin Compressores (João, 2026-12-14): cada vaga continua com
-- 2 pallets, mas um pallet pode levar mais de uma máquina pequena (ex.: SEC30
-- cabe 3). Quantas cabem fica no Catálogo de Modelos; a máquina guarda em
-- qual pallet está.
ALTER TABLE `estoque_catalogo_modelos` ADD `por_pallet` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `estoque_maquinas` ADD `pallet` integer;
--> statement-breakpoint
-- Máquinas pequenas que já estão em vaga: 1ª no pallet 1, 2ª no pallet 2.
UPDATE `estoque_maquinas` SET `pallet` = (
  SELECT CASE WHEN COUNT(*) % 2 = 0 THEN 2 ELSE 1 END FROM `estoque_maquinas` m2
  WHERE m2.`vaga_id` = `estoque_maquinas`.`vaga_id` AND m2.`porte` = 'pequeno' AND m2.`id` <= `estoque_maquinas`.`id`
) WHERE `vaga_id` IS NOT NULL AND `porte` = 'pequeno';
