-- "Cliente esperando no balcão" é só da Compretec Loja Física (João,
-- 2026-12-17). Desmarca o que vendedores de outras empresas já marcaram.
UPDATE `adiantamentos_pix` SET `cliente_balcao` = 0
WHERE `cliente_balcao` = 1 AND `venda_id` NOT IN (
  SELECT v.id FROM vendas v
  JOIN clientes c ON c.id = v.cliente_id
  JOIN empresas e ON e.id = c.empresa_id
  WHERE e.slug = 'compretec-loja-fisica'
);
--> statement-breakpoint
UPDATE `solicitacoes_credito` SET `cliente_balcao` = 0
WHERE `cliente_balcao` = 1 AND `empresa_id` NOT IN (SELECT id FROM empresas WHERE slug = 'compretec-loja-fisica');
