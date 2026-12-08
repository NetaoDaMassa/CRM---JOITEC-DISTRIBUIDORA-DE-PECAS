-- Importações 2.0 — condição de pagamento personalizável (João, 2026-12-08:
-- "30% antes, 30% depois, 40% final — total personalizável"). Cada parcela
-- do fornecedor tem nome livre, % do FOB e ordem.
ALTER TABLE `imp_pagamentos` ADD `rotulo` text;
--> statement-breakpoint
ALTER TABLE `imp_pagamentos` ADD `percentual` real;
--> statement-breakpoint
ALTER TABLE `imp_pagamentos` ADD `ordem` integer DEFAULT 1000 NOT NULL;
