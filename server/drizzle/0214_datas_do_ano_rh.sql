-- Datas do ano (calendário do marketing) liberado pro RH (João, 2026-12-14):
-- a função RH ganha a permissão própria 'datas_do_ano', quem está nela já
-- recebe, e o link entra no grupo RH do menu.
INSERT OR IGNORE INTO funcao_itens (funcao_id, item, nivel)
SELECT id, 'datas_do_ano', 2 FROM funcoes WHERE nome = 'RH';
--> statement-breakpoint
INSERT OR IGNORE INTO permissoes_admin (user_id, feature)
SELECT u.id, 'datas_do_ano' FROM users u JOIN funcoes f ON f.id = u.funcao_id
WHERE f.nome = 'RH' AND NOT EXISTS (SELECT 1 FROM usuario_excecoes x WHERE x.user_id = u.id AND x.feature = 'datas_do_ano' AND x.modo = 'remove');
--> statement-breakpoint
INSERT OR IGNORE INTO sidebar_group_items (group_id, link_to, ordem)
SELECT id, '/admin/datas-do-ano', 3 FROM sidebar_groups WHERE nome = 'RH' AND empresa_id IS NULL;
