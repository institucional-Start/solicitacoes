-- Banco de dados do sistema de Solicitação de Amostras (Cloudflare D1 / SQLite)
-- Rode este arquivo UMA vez no console do D1 (Cloudflare > D1 > seu banco > Console).

CREATE TABLE IF NOT EXISTS tecnicos (
  cod          INTEGER PRIMARY KEY,          -- código de parceiro no Sankhya
  nome         TEXT NOT NULL,
  gm           TEXT,                         -- GM responsável (opcional)
  diretor      TEXT,                         -- 'Spini' ou 'Neidson' (quem aprova)
  telefone     TEXT,
  ativo        INTEGER NOT NULL DEFAULT 1,
  pin_hash     TEXT,
  pin_salt     TEXT,
  criado_em    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS usuarios (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  login        TEXT NOT NULL UNIQUE,
  nome         TEXT NOT NULL,
  papel        TEXT NOT NULL CHECK (papel IN ('admin','equipe','diretor')),
  diretor_de   TEXT,                         -- para diretores: 'Spini' / 'Neidson'
  senha_hash   TEXT NOT NULL,
  senha_salt   TEXT NOT NULL,
  ativo        INTEGER NOT NULL DEFAULT 1,
  criado_em    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS solicitacoes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  tecnico_cod      INTEGER NOT NULL,
  tecnico_nome     TEXT NOT NULL,
  diretor          TEXT,                     -- diretor responsável pela aprovação
  tipo             TEXT NOT NULL DEFAULT 'amostra',   -- amostra | peca
  data_necessaria  TEXT,                     -- até quando precisa receber
  observacao       TEXT,
  status           TEXT NOT NULL DEFAULT 'aguardando_aprovacao',
  aprovado_por     TEXT,
  aprovado_em      TEXT,
  motivo_recusa    TEXT,
  responsavel_id   INTEGER,                  -- pessoa da equipe que assumiu o envio
  responsavel_nome TEXT,
  num_orcamento    TEXT,                     -- nº do orçamento/pedido no Sankhya
  num_nota         TEXT,                     -- nº da nota fiscal
  criado_em        TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sol_status  ON solicitacoes(status);
CREATE INDEX IF NOT EXISTS idx_sol_tecnico ON solicitacoes(tecnico_cod);

CREATE TABLE IF NOT EXISTS sol_clientes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  solicitacao_id  INTEGER NOT NULL REFERENCES solicitacoes(id) ON DELETE CASCADE,
  cod_cliente     TEXT,                      -- pode ficar vazio em prospecção (cliente sem cadastro)
  nome_cliente    TEXT NOT NULL,
  cidade          TEXT,
  finalidade      TEXT NOT NULL,             -- teste | prospeccao | demonstracao | reposicao
  data_teste      TEXT NOT NULL,
  motivo          TEXT
);
CREATE INDEX IF NOT EXISTS idx_cli_sol ON sol_clientes(solicitacao_id);

CREATE TABLE IF NOT EXISTS sol_itens (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  solicitacao_id  INTEGER NOT NULL REFERENCES solicitacoes(id) ON DELETE CASCADE,
  cliente_id      INTEGER REFERENCES sol_clientes(id) ON DELETE CASCADE,
  cod_produto     INTEGER,
  descricao       TEXT NOT NULL,
  qtd             REAL NOT NULL,
  unidade         TEXT NOT NULL,             -- UN (unidade avulsa) | CX (caixa fechada)
  fora_catalogo   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_item_sol ON sol_itens(solicitacao_id);

CREATE TABLE IF NOT EXISTS historico (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  solicitacao_id  INTEGER NOT NULL,
  quando          TEXT NOT NULL DEFAULT (datetime('now')),
  quem            TEXT NOT NULL,
  acao            TEXT NOT NULL,
  detalhe         TEXT
);
CREATE INDEX IF NOT EXISTS idx_hist_sol ON historico(solicitacao_id);

-- controle de tentativas de login (bloqueia após 5 erros em 15 min)
CREATE TABLE IF NOT EXISTS tentativas_login (
  chave   TEXT NOT NULL,
  quando  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tent ON tentativas_login(chave, quando);
