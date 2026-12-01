-- Faturamento isentos (João, 2026-12-01): comprovante do pagamento junto com a NF na Expedição.
ALTER TABLE `expedicao_pedidos` ADD `pagamento_comprovantes` text;
