-- Estoque da Sala (dezembro/2026)
-- O site já aplica esta atualização sozinho no primeiro acesso depois do deploy
-- (e migra o estoque antigo das camisetas). Este arquivo é só para rodar à mão, se preferir:
--   npx wrangler d1 execute solicitacoes-teste --remote --file=migrations/2026-12_estoque_sala.sql
-- Se as duas colunas de sol_itens já existirem, o D1 avisa "duplicate column": é só ignorar essas duas linhas.

ALTER TABLE sol_itens ADD COLUMN estoque_chave TEXT;
ALTER TABLE sol_itens ADD COLUMN estoque TEXT;

CREATE TABLE IF NOT EXISTS estoque_itens ( id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE, categoria TEXT NOT NULL, cod_produto INTEGER, nome TEXT NOT NULL, embalagem TEXT, un_caixa INTEGER, qtd_sala INTEGER NOT NULL DEFAULT 0, minimo INTEGER, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE TABLE IF NOT EXISTS estoque_reservas ( id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, solicitacao_id INTEGER NOT NULL, sol_item_id INTEGER NOT NULL, qtd INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'reservado', criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE TABLE IF NOT EXISTS estoque_movs ( id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, tipo TEXT NOT NULL, qtd INTEGER NOT NULL, saldo INTEGER, solicitacao_id INTEGER, origem TEXT, obs TEXT, quem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE INDEX IF NOT EXISTS idx_res_item ON estoque_reservas(item_id, status);
CREATE INDEX IF NOT EXISTS idx_res_sol ON estoque_reservas(solicitacao_id);
CREATE INDEX IF NOT EXISTS idx_mov_item ON estoque_movs(item_id);
