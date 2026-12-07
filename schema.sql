CREATE TABLE IF NOT EXISTS tecnicos ( id INTEGER PRIMARY KEY AUTOINCREMENT, cod INTEGER UNIQUE, nome TEXT NOT NULL, gm TEXT, diretor TEXT, telefone TEXT, ativo INTEGER NOT NULL DEFAULT 1, pin_hash TEXT, pin_salt TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')), retira_local INTEGER NOT NULL DEFAULT 0, papel TEXT NOT NULL DEFAULT 'Técnico', cidade TEXT, regiao TEXT, plt_cod INTEGER, plt_nome TEXT, carga_dias TEXT, carga_horario TEXT );
CREATE TABLE IF NOT EXISTS usuarios ( id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, papel TEXT NOT NULL CHECK (papel IN ('admin','equipe','diretor')), diretor_de TEXT, senha_hash TEXT NOT NULL, senha_salt TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE TABLE IF NOT EXISTS solicitacoes ( id INTEGER PRIMARY KEY AUTOINCREMENT, tecnico_cod INTEGER NOT NULL DEFAULT 0, tecnico_nome TEXT NOT NULL, diretor TEXT, tipo TEXT NOT NULL DEFAULT 'amostra', data_necessaria TEXT, observacao TEXT, status TEXT NOT NULL DEFAULT 'aguardando_aprovacao', aprovado_por TEXT, aprovado_em TEXT, motivo_recusa TEXT, responsavel_id INTEGER, responsavel_nome TEXT, num_orcamento TEXT, num_nota TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')), atualizado_em TEXT NOT NULL DEFAULT (datetime('now')), tecnico_id INTEGER, folder_caixas INTEGER, st_cif TEXT, st_folder TEXT, entrega_cif TEXT, entrega_folder TEXT, contestacao TEXT, fob TEXT, arte TEXT, arte_prev TEXT, imprimir TEXT, estoque_baixado INTEGER DEFAULT 0, trava TEXT );
CREATE INDEX IF NOT EXISTS idx_sol_tec_id ON solicitacoes(tecnico_id);
CREATE INDEX IF NOT EXISTS idx_sol_status ON solicitacoes(status);
CREATE INDEX IF NOT EXISTS idx_sol_tecnico ON solicitacoes(tecnico_cod);
CREATE TABLE IF NOT EXISTS sol_clientes ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL REFERENCES solicitacoes(id) ON DELETE CASCADE, cod_cliente TEXT, nome_cliente TEXT NOT NULL, cidade TEXT, finalidade TEXT NOT NULL, data_teste TEXT NOT NULL, motivo TEXT, cnpj TEXT, contato TEXT, telefone TEXT, feedback TEXT );
CREATE INDEX IF NOT EXISTS idx_cli_sol ON sol_clientes(solicitacao_id);
CREATE TABLE IF NOT EXISTS sol_itens ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL REFERENCES solicitacoes(id) ON DELETE CASCADE, cliente_id INTEGER REFERENCES sol_clientes(id) ON DELETE CASCADE, cod_produto INTEGER, descricao TEXT NOT NULL, qtd REAL NOT NULL, unidade TEXT NOT NULL, fora_catalogo INTEGER NOT NULL DEFAULT 0, envio TEXT, categoria TEXT NOT NULL DEFAULT 'amostra', fornecedor TEXT, tamanho TEXT, detalhe TEXT, modelo TEXT, estoque_chave TEXT, estoque TEXT );
CREATE INDEX IF NOT EXISTS idx_item_sol ON sol_itens(solicitacao_id);
CREATE TABLE IF NOT EXISTS historico ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL, quando TEXT NOT NULL DEFAULT (datetime('now')), quem TEXT NOT NULL, acao TEXT NOT NULL, detalhe TEXT, modelo TEXT );
CREATE INDEX IF NOT EXISTS idx_hist_sol ON historico(solicitacao_id);
CREATE TABLE IF NOT EXISTS tentativas_login ( chave TEXT NOT NULL, quando TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE INDEX IF NOT EXISTS idx_tent ON tentativas_login(chave, quando);
CREATE TABLE IF NOT EXISTS clientes_base ( parte INTEGER PRIMARY KEY, dados TEXT NOT NULL );
CREATE TABLE IF NOT EXISTS clientes_extra ( cod TEXT PRIMARY KEY, nome TEXT NOT NULL, origem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE TABLE IF NOT EXISTS config ( chave TEXT PRIMARY KEY, valor TEXT );
CREATE TABLE IF NOT EXISTS anexos ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL, tipo TEXT NOT NULL, nome TEXT, tamanho INTEGER, dados BLOB NOT NULL, enviado_por TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE INDEX IF NOT EXISTS idx_anexo_sol ON anexos(solicitacao_id);
CREATE TABLE IF NOT EXISTS clientes_novos ( id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, cnpj TEXT, cidade TEXT, contato TEXT, telefone TEXT, origem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );

CREATE TABLE IF NOT EXISTS estoque_camisetas ( modelo TEXT NOT NULL, tamanho TEXT NOT NULL, qtd INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (modelo, tamanho) );
CREATE TABLE IF NOT EXISTS avisos ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL, tipo TEXT NOT NULL, texto TEXT, quem TEXT NOT NULL, origem TEXT, lido_em TEXT, lido_por TEXT, tratado_em TEXT, tratado_por TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE INDEX IF NOT EXISTS idx_aviso_sol ON avisos(solicitacao_id);

-- estoque da sala (itens do Folder): saldo, reservas dos pedidos aprovados e histórico de movimentações
CREATE TABLE IF NOT EXISTS estoque_itens ( id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE, categoria TEXT NOT NULL, cod_produto INTEGER, nome TEXT NOT NULL, embalagem TEXT, un_caixa INTEGER, qtd_sala INTEGER NOT NULL DEFAULT 0, minimo INTEGER, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE TABLE IF NOT EXISTS estoque_reservas ( id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, solicitacao_id INTEGER NOT NULL, sol_item_id INTEGER NOT NULL, qtd INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'reservado', criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE TABLE IF NOT EXISTS estoque_movs ( id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, tipo TEXT NOT NULL, qtd INTEGER NOT NULL, saldo INTEGER, solicitacao_id INTEGER, origem TEXT, obs TEXT, quem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) );
CREATE INDEX IF NOT EXISTS idx_res_item ON estoque_reservas(item_id, status);
CREATE INDEX IF NOT EXISTS idx_res_sol ON estoque_reservas(solicitacao_id);
CREATE INDEX IF NOT EXISTS idx_mov_item ON estoque_movs(item_id);
