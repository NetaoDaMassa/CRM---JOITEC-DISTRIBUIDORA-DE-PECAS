-- Almoxarifado Odin Compressores (João, 2026-12-14): porte novo "medio".
-- Grande = vaga inteira; média = 1 palete; pequena = quantas couberem no
-- palete, sem limite fixo. Até hoje "pequeno" ocupava o palete inteiro, a
-- não ser que o modelo tivesse "cabem por pallet" > 1 no Catálogo. Pra nada
-- mudar no que já está guardado, essas viram "medio".
UPDATE `estoque_maquinas` SET `porte` = 'medio'
WHERE `porte` = 'pequeno' AND NOT EXISTS (
  SELECT 1 FROM `estoque_catalogo_modelos` c
  WHERE c.`empresa_id` = `estoque_maquinas`.`empresa_id` AND c.`por_pallet` > 1
    AND UPPER(REPLACE(REPLACE(REPLACE(REPLACE(c.`modelo`, ' ', ''), '-', ''), '.', ''), '/', ''))
      = UPPER(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(`estoque_maquinas`.`modelo`, ''), ' ', ''), '-', ''), '.', ''), '/', ''))
);
