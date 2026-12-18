// API do sistema de Solicitação de Amostras — Cloudflare Pages Functions + D1
// Todas as rotas /api/* passam por aqui.
// Precisa de: binding D1 chamado "DB" e variável secreta "AUTH_SECRET".
import CARTEIRAS from '../../lib/carteiras.js';
import { lerEspelhoSankhya } from '../../lib/espelho.js';

// ---------- fluxo de status (ordem e quem pode mudar) ----------
export const STATUS = {
  aguardando_lancamento: 'Aguardando lançamento',
  aguardando_aprovacao:  'Aguardando aprovação',
  aprovado:              'Aprovado',
  confirmado:            'Confirmado no sistema',
  carregamento:          'Aguardando carregamento',
  concluido:             'Entregue',
  recusado:              'Recusado',
  cancelado:             'Cancelado',
};
const ATIVOS = ['aguardando_lancamento', 'aguardando_aprovacao', 'aprovado', 'confirmado', 'carregamento'];
// cada parte do pedido (CIF e Folder) anda sozinha por estas etapas; a aprovação da diretoria é uma só
const ETAPAS = ['pedido', 'lancado', 'aprovado', 'confirmado', 'carregamento', 'entregue'];
const ROT_ETAPA = { pedido: 'Pedido', lancado: 'Lançado/Separado', aprovado: 'Aprovado', confirmado: 'Confirmado no sistema', carregamento: 'Aguardando carregamento', entregue: 'Entregue' };
const ROT_PARTE = { cif: 'CX', folder: 'Folder' };
// status geral do pedido a partir das partes. Antes da aprovação: com parte CX, o espelho anexado (CX lançada) já libera
// a diretoria, mesmo que o Folder ainda não tenha sido separado; pedido só de Folder libera quando o Folder é separado.
function statusGeral(stCif, stFolder, aprovado) {
  const ps = [stCif, stFolder].filter(Boolean);
  if (!ps.length) return 'aguardando_lancamento';
  if (!aprovado) {
    const chave = stCif || stFolder;
    return chave === 'lancado' ? 'aguardando_aprovacao' : 'aguardando_lancamento';
  }
  const ordem = { pedido: 0, lancado: 0, aprovado: 0, confirmado: 1, carregamento: 2, entregue: 3 };
  const idx = Math.min(...ps.map((x) => ordem[x] ?? 0));
  return ['aprovado', 'confirmado', 'carregamento', 'concluido'][idx];
}
// adesivo: antes de chegar na sala, a etapa da arte decide (modelo anexado = aguardando a diretoria)
const ETAPAS_ARTE = ['modelo', 'aprov_modelo', 'orcamento', 'grafica', 'sala'];
// administrador supremo: o único que cria/promove administradores, tira o cargo de adm e mexe na própria conta dele
const ADMIN_SUPREMO = 'gabriel.caldeira';
// acesso Diretor (senha única do Spini e do Neidson): depois de entrar, a pessoa diz quem é; o nome vai nas aprovações e comentários
const QUEM_DIRETOR = ['Spini', 'Neidson'];
// confere usuário e senha no Monitorados (login único do app). Usa o service binding MONITORADOS se existir no Cloudflare.
const MONITORADOS_URL = 'https://monitorados.institucional-a91.workers.dev';
const normNome = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
async function conferirMonitorados(env, usuario, senha) {
  const req = new Request(MONITORADOS_URL + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: usuario, senha, app: true }) });
  let r;
  try { r = env.MONITORADOS ? await env.MONITORADOS.fetch(req) : await fetch(req); }
  catch (e) { falha('Não consegui conferir o login no Monitorados agora. Tente de novo.', 502); }
  if (r.status === 401 || r.status === 400) return null;
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.ok || !j.token) { if (r.ok || r.status === 401) return null; falha('Não consegui conferir o login no Monitorados agora. Tente de novo.', 502); }
  try {
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((j.token.split('.')[0].length + 3) % 4)), (c) => c.charCodeAt(0))));
    return { usuario: p.u, nome: p.n, role: p.r, tecnico_nome: p.t };
  } catch (e) { return { usuario, nome: j.nome, role: j.role }; }
}
// só o Spini (diretor que fica na sala da equipe) pode pedir o espelho impresso na mesa dele
const PEDE_IMPRESSAO = 'Spini';
function statusPedido(stCif, stFolder, aprovado, arte) {
  if (arte && arte !== 'sala' && !aprovado) return arte === 'aprov_modelo' ? 'aguardando_aprovacao' : 'aguardando_lancamento';
  return statusGeral(stCif, stFolder, aprovado);
}
const FINALIDADES = ['teste', 'prospeccao', 'demonstracao', 'reposicao', 'manutencao', 'brinde'];
const FIN_PECA = ['pecas', 'manutencao'];
// kits com vários itens no estoque da sala (retirada do kit inteiro de uma vez)
const KITS_SALA = { indy: { nome: 'Kit Indy Studio', itens: [82498, 84764, 82454, 82085, 82083, 82120, 82455, 82499, 82457, 82456],
  nomes: { 82498: 'No Bac', 84764: 'Shamol', 82454: 'York', 82085: 'Graphon', 82083: 'Shift', 82120: 'Bravo', 82455: 'Renew', 82499: 'Bolt', 82457: 'Diamond', 82456: 'Splend' } } }; // peças: instalação/troca ou manutenção
const BRINDE_OCASIAO = { visita: 'Visita ao cliente', treinamento: 'Treinamento', evento: 'Evento Start', workshop: 'Workshop', feira: 'Feira' };
const BRINDE_PORTE = { ate20: 'Até 20 funcionários', '20a100': '20 a 100 funcionários', mais100: 'Mais de 100 funcionários' };
// avisos de pedido repetido (dias por categoria; 0 = desligado) e brinde acima do público (itens por pessoa)
const REGRAS_PADRAO = { ferramenta: 180, camiseta: 180, epi: 60, amostra: 30, peca: 30, brinde_por_pessoa: 1 };
async function regrasAviso(db) {
  const r = await db.prepare("SELECT valor FROM config WHERE chave='regras_aviso'").first();
  let v = {}; try { v = r ? JSON.parse(r.valor) : {}; } catch {}
  const out = { ...REGRAS_PADRAO };
  for (const k of Object.keys(REGRAS_PADRAO)) if (Number.isFinite(Number(v[k])) && Number(v[k]) >= 0) out[k] = Number(v[k]);
  return out;
}
const nnRep = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// mesmo item para o aviso de repetido: mesma categoria e produto (código ou nome); camiseta no mesmo modelo e tamanho; amostra e peça no mesmo cliente
// ferramenta: vale o tipo da ferramenta, não a marca ("Parafusadeira" = "Parafusadeira Bosch" = "Parafusadeira a bateria").
// Nomes genéricos (chave, alicate, jogo…) usam também a palavra seguinte: "chave de fenda" é diferente de "chave philips".
const FERR_GENERICAS = new Set(['CHAVE', 'ALICATE', 'JOGO', 'KIT', 'CONJUNTO', 'BROCA', 'SERRA', 'MANGUEIRA', 'ESCOVA', 'FITA', 'CABO', 'BOLSA', 'CAIXA', 'DISCO', 'LIXA', 'ROLO', 'PINCEL']);
const FERR_LIGACAO = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'A', 'O', 'AS', 'OS', 'E', 'COM', 'PARA', 'P', 'EM', 'NO', 'NA', 'UM', 'UMA', 'SEM', 'PRA']);
function tipoFerramenta(desc) {
  const p = nnRep(desc).replace(/[^A-Z0-9 ]/g, ' ').split(' ').filter((w) => w && !FERR_LIGACAO.has(w)).map((w) => (w.length > 4 && w.endsWith('S') ? w.slice(0, -1) : w));
  if (!p.length) return nnRep(desc);
  return FERR_GENERICAS.has(p[0]) && p[1] ? p[0] + ' ' + p[1] : p[0];
}
function chaveRep(it, c) {
  const cat = it.categoria || 'amostra';
  let k = cat + '|' + (parseInt(it.cod_produto, 10) ? 'c' + parseInt(it.cod_produto, 10) : cat === 'ferramenta' ? 'f' + tipoFerramenta(it.descricao) : 'd' + nnRep(it.descricao));
  if (cat === 'camiseta') k += '|' + (it.modelo || 'polo_start') + '|' + (it.tamanho || '');
  if (cat === 'amostra' || cat === 'peca') k += '|' + (txt(c.cod_cliente) ? 'k' + txt(c.cod_cliente) : 'n' + nnRep(c.nome_cliente));
  return k;
}
// unidades de um item de brinde: caixa conta as unidades de dentro (4X5L = 4)
function unidadesItem(it) {
  const q = Number(it.qtd) || 0;
  if (it.unidade !== 'CX') return q;
  const m = String(it.descricao || '').toUpperCase().match(/\b(\d+)\s*X\s*\d/);
  return q * (m ? parseInt(m[1], 10) : 1);
}
const dataUTC = (s) => Date.parse(String(s || '').replace(' ', 'T') + (String(s || '').includes('Z') ? '' : 'Z'));
// tipos de pedido (um tipo por pedido) e as categorias de item que cada um aceita
const TIPOS_PED = { amostra: ['amostra'], peca: ['peca'], divulgacao: ['banner', 'adesivo'], material: ['camiseta', 'epi'], ferramenta: ['ferramenta'] };
const FIN_TIPO = { peca: 'pecas', divulgacao: 'divulgacao', material: 'uso_proprio', ferramenta: 'uso_proprio' };
const SEM_CLIENTE = ['material', 'ferramenta']; // pedidos para o próprio técnico
const CAMISETAS = { P: [34359, 'CAMISETA POLO START/QUALIFOOD AZUL TAM 7 (P)'], M: [24646, 'CAMISETA POLO START/QUALIFOOD AZUL TAM 8 (M)'],
  G: [24647, 'CAMISETA POLO START/QUALIFOOD AZUL TAM 9 (G)'], XG: [24648, 'CAMISETA POLO START/QUALIFOOD AZUL TAM 10 (XG)'] };
// modelos de camiseta: a polo Start/Qualifood azul vai direto pelo sistema (CX); as outras saem do estoque da sala (Folder)
const MODELOS_CAMISETA = {
  polo_start: { nome: 'Camiseta polo Start/Qualifood azul', tams: Object.keys(CAMISETAS), estoque: false },
  polo_indy: { nome: 'Camiseta polo Indy Studio', tams: ['M', 'G', 'GG'], estoque: true },
  social_start: { nome: 'Camiseta social Start', tams: ['P', 'G', 'GG', 'EGG'], estoque: true },
};
const ESTOQUE_INICIAL = { polo_indy: { M: 3, G: 11, GG: 6 }, social_start: { P: 2, G: 1, GG: 2, EGG: 2 } };
const CODS_POLO_START = Object.values(CAMISETAS).map((x) => x[0]);

// ---------- utilidades ----------
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const erro = (msg, status = 400) => json({ erro: msg }, status);
class HttpErro extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const falha = (msg, status = 400) => { throw new HttpErro(msg, status); };

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uDec = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function criarToken(env, payload, horas) {
  const p = b64u(enc.encode(JSON.stringify({ ...payload, exp: Date.now() + horas * 3600e3 })));
  return p + '.' + (await hmac(env.AUTH_SECRET, p));
}
async function lerToken(env, req) {
  const h = req.headers.get('authorization') || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [p, s] = tok.split('.');
  if (!p || !s) return null;
  if ((await hmac(env.AUTH_SECRET, p)) !== s) return null;
  const dados = JSON.parse(new TextDecoder().decode(b64uDec(p)));
  if (dados.exp < Date.now()) return null;
  return dados;
}
async function hashSenha(senha, saltHex) {
  const salt = saltHex || hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 10000 }, key, 256);
  return { hash: hex(bits), salt };
}
function igual(a, b) { // comparação em tempo constante
  if (!a || !b || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const gerarPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
const txt = (v, max = 300) => (v == null ? '' : String(v).trim().slice(0, max));
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

async function bloqueado(db, chave) {
  const r = await db.prepare("SELECT COUNT(*) n FROM tentativas_login WHERE chave=? AND quando > datetime('now','-15 minutes')").bind(chave).first();
  return r.n >= 5;
}
const registrarFalha = (db, chave) => db.prepare('INSERT INTO tentativas_login (chave) VALUES (?)').bind(chave).run();
const limparFalhas = (db, chave) => db.prepare('DELETE FROM tentativas_login WHERE chave=? OR quando < datetime(\'now\',\'-1 day\')').bind(chave).run();

function exigir(user, ...papeis) {
  if (!user) falha('Faça login novamente.', 401);
  const papel = user.t === 'tec' ? 'tecnico' : user.papel;
  if (papeis.length && !papeis.includes(papel)) falha('Você não tem permissão para isso.', 403);
  return papel;
}
const historico = (db, id, quem, acao, detalhe = '') =>
  db.prepare('INSERT INTO historico (solicitacao_id, quem, acao, detalhe) VALUES (?,?,?,?)').bind(id, quem, acao, detalhe);

// ---------- atualização automática do banco (código do técnico opcional) ----------
let esquemaOk = false;
async function garantirEsquema(db) {
  if (esquemaOk) return;
  const cols = (await db.prepare('PRAGMA table_info(tecnicos)').all()).results.map((c) => c.name);
  if (!cols.includes('id')) {
    await db.batch([
      db.prepare(`CREATE TABLE tecnicos_novo ( id INTEGER PRIMARY KEY AUTOINCREMENT, cod INTEGER UNIQUE, nome TEXT NOT NULL, gm TEXT, diretor TEXT, telefone TEXT, ativo INTEGER NOT NULL DEFAULT 1, pin_hash TEXT, pin_salt TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )`),
      db.prepare('INSERT INTO tecnicos_novo (cod, nome, gm, diretor, telefone, ativo, pin_hash, pin_salt, criado_em) SELECT cod, nome, gm, diretor, telefone, ativo, pin_hash, pin_salt, criado_em FROM tecnicos'),
      db.prepare('DROP TABLE tecnicos'),
      db.prepare('ALTER TABLE tecnicos_novo RENAME TO tecnicos'),
    ]);
  }
  const cs = (await db.prepare('PRAGMA table_info(solicitacoes)').all()).results.map((c) => c.name);
  if (!cs.includes('tecnico_id')) {
    await db.batch([
      db.prepare('ALTER TABLE solicitacoes ADD COLUMN tecnico_id INTEGER'),
      db.prepare('UPDATE solicitacoes SET tecnico_id = (SELECT t.id FROM tecnicos t WHERE t.cod = solicitacoes.tecnico_cod)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sol_tec_id ON solicitacoes(tecnico_id)'),
    ]);
  }
  const tc = (await db.prepare('PRAGMA table_info(tecnicos)').all()).results.map((c) => c.name);
  const novasTec = { retira_local: 'INTEGER NOT NULL DEFAULT 0', papel: "TEXT NOT NULL DEFAULT 'Técnico'", cidade: 'TEXT', regiao: 'TEXT', plt_cod: 'INTEGER', plt_nome: 'TEXT', carga_dias: 'TEXT', carga_horario: 'TEXT' };
  const alt = Object.entries(novasTec).filter(([c]) => !tc.includes(c)).map(([c, t]) => db.prepare(`ALTER TABLE tecnicos ADD COLUMN ${c} ${t}`));
  const sc = (await db.prepare('PRAGMA table_info(solicitacoes)').all()).results.map((c) => c.name);
  if (!sc.includes('folder_caixas')) alt.push(db.prepare('ALTER TABLE solicitacoes ADD COLUMN folder_caixas INTEGER'));
  const migrarEtapas = !sc.includes('st_cif');
  for (const c of ['st_cif', 'st_folder', 'entrega_cif', 'entrega_folder', 'contestacao', 'fob', 'arte', 'arte_prev', 'imprimir', 'trava']) if (!sc.includes(c)) alt.push(db.prepare(`ALTER TABLE solicitacoes ADD COLUMN ${c} TEXT`));
  if (!sc.includes('lancado_por')) alt.push(db.prepare('ALTER TABLE solicitacoes ADD COLUMN lancado_por TEXT'));
  if (!sc.includes('lancado_por_tec')) alt.push(db.prepare('ALTER TABLE solicitacoes ADD COLUMN lancado_por_tec INTEGER'));
  if (!sc.includes('estoque_baixado')) alt.push(db.prepare('ALTER TABLE solicitacoes ADD COLUMN estoque_baixado INTEGER DEFAULT 0'));
  const cc = (await db.prepare('PRAGMA table_info(sol_clientes)').all()).results.map((c) => c.name);
  for (const c of ['cnpj', 'contato', 'telefone', 'feedback', 'brinde_ocasiao', 'brinde_porte']) if (!cc.includes(c)) alt.push(db.prepare(`ALTER TABLE sol_clientes ADD COLUMN ${c} TEXT`));
  for (const c of ['brinde_pessoas', 'brinde_un']) if (!cc.includes(c)) alt.push(db.prepare(`ALTER TABLE sol_clientes ADD COLUMN ${c} INTEGER`));
  if (alt.length) await db.batch(alt);
  const ic = (await db.prepare('PRAGMA table_info(sol_itens)').all()).results.map((c) => c.name);
  const novasIt = { categoria: "TEXT NOT NULL DEFAULT 'amostra'", fornecedor: 'TEXT', tamanho: 'TEXT', detalhe: 'TEXT', modelo: 'TEXT', estoque_chave: 'TEXT', estoque: 'TEXT', repetido: 'TEXT', motivo_rep: 'TEXT' };
  const altIt = Object.entries(novasIt).filter(([c]) => !ic.includes(c)).map(([c, t]) => db.prepare(`ALTER TABLE sol_itens ADD COLUMN ${c} ${t}`));
  if (altIt.length) await db.batch(altIt);
  if (!ic.includes('envio')) {
    await db.prepare('ALTER TABLE sol_itens ADD COLUMN envio TEXT').run();
    const its = (await db.prepare('SELECT id, unidade, descricao FROM sol_itens').all()).results;
    for (let i = 0; i < its.length; i += 50)
      await db.batch(its.slice(i, i + 50).map((x) => db.prepare('UPDATE sol_itens SET envio=? WHERE id=?').bind(envioDoItem(x.unidade, x.descricao), x.id)));
  }
  // produto com CX/CAIXA no nome é sempre caixa fechada (CIF)
  await db.prepare(`UPDATE sol_itens SET envio='CIF' WHERE envio='FOLDER' AND COALESCE(categoria,'amostra')='amostra' AND ((' ' || UPPER(descricao) || ' ') LIKE '% CX %' OR UPPER(descricao) LIKE '%CAIXA%')`).run();
  // base de clientes: lista do Sankhya em pedaços (poucas linhas = poucas gravações) + clientes novos digitados pelos técnicos
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS clientes_base ( parte INTEGER PRIMARY KEY, dados TEXT NOT NULL )'),
    db.prepare("CREATE TABLE IF NOT EXISTS clientes_extra ( cod TEXT PRIMARY KEY, nome TEXT NOT NULL, origem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
    db.prepare('CREATE TABLE IF NOT EXISTS config ( chave TEXT PRIMARY KEY, valor TEXT )'),
  ]);
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS anexos ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL, tipo TEXT NOT NULL, nome TEXT, tamanho INTEGER, dados BLOB NOT NULL, enviado_por TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_anexo_sol ON anexos(solicitacao_id)'),
    db.prepare("CREATE TABLE IF NOT EXISTS clientes_novos ( id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, cnpj TEXT, cidade TEXT, contato TEXT, telefone TEXT, origem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
  ]);
  // estoque das camisetas da sala (só cria as linhas que faltam; o que a equipe editar fica)
  await db.prepare('CREATE TABLE IF NOT EXISTS estoque_camisetas ( modelo TEXT NOT NULL, tamanho TEXT NOT NULL, qtd INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (modelo, tamanho) )').run();
  await db.batch(Object.entries(ESTOQUE_INICIAL).flatMap(([m, ts]) => Object.entries(ts).map(([t, q]) => db.prepare('INSERT OR IGNORE INTO estoque_camisetas (modelo, tamanho, qtd) VALUES (?,?,?)').bind(m, t, q))));
  // estoque da sala: itens, reservas dos pedidos aprovados e histórico de movimentos
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS estoque_itens ( id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE, categoria TEXT NOT NULL, cod_produto INTEGER, nome TEXT NOT NULL, embalagem TEXT, un_caixa INTEGER, qtd_sala INTEGER NOT NULL DEFAULT 0, minimo INTEGER, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
    db.prepare("CREATE TABLE IF NOT EXISTS estoque_reservas ( id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, solicitacao_id INTEGER NOT NULL, sol_item_id INTEGER NOT NULL, qtd INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'reservado', criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
    db.prepare("CREATE TABLE IF NOT EXISTS estoque_movs ( id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, tipo TEXT NOT NULL, qtd INTEGER NOT NULL, saldo INTEGER, solicitacao_id INTEGER, origem TEXT, obs TEXT, quem TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_res_item ON estoque_reservas(item_id, status)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_res_sol ON estoque_reservas(solicitacao_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_mov_item ON estoque_movs(item_id)'),
  ]);
  // uma vez só: as camisetas da sala (controle antigo) viram itens do estoque da sala
  if (!(await db.prepare("SELECT valor FROM config WHERE chave='estoque_migrado'").first())) await migrarCamisetas(db);
  // leitura automática do espelho (valores tirados do PDF do Sankhya), guardada junto do anexo
  const ac = (await db.prepare('PRAGMA table_info(anexos)').all()).results.map((c) => c.name);
  if (!ac.includes('leitura')) await db.prepare('ALTER TABLE anexos ADD COLUMN leitura TEXT').run();
  // limpeza dos PDFs: o arquivo sai, a linha do anexo fica (com a data em que saiu)
  if (!ac.includes('removido_em')) await db.prepare('ALTER TABLE anexos ADD COLUMN removido_em TEXT').run();
  // último login pelo app Painel Start (para a tela "Logins do app" da Administração)
  const tcL = (await db.prepare('PRAGMA table_info(tecnicos)').all()).results.map((c) => c.name);
  for (const c of ['app_login_em', 'app_via']) if (!tcL.includes(c)) await db.prepare(`ALTER TABLE tecnicos ADD COLUMN ${c} TEXT`).run();
  // comentários dos diretores (só a equipe vê; o técnico não)
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS avisos ( id INTEGER PRIMARY KEY AUTOINCREMENT, solicitacao_id INTEGER NOT NULL, tipo TEXT NOT NULL, texto TEXT, quem TEXT NOT NULL, origem TEXT, lido_em TEXT, lido_por TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )"),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_aviso_sol ON avisos(solicitacao_id)'),
  ]);
  // aviso tratado pela equipe: sai do cartão da tela inicial, mas continua no registro do pedido
  const avc = (await db.prepare('PRAGMA table_info(avisos)').all()).results.map((c) => c.name);
  const altAv = ['tratado_em', 'tratado_por'].filter((c) => !avc.includes(c)).map((c) => db.prepare(`ALTER TABLE avisos ADD COLUMN ${c} TEXT`));
  if (altAv.length) await db.batch(altAv);
  // adiantamento Onfly: um pedido por técnico por semana (RDV dividido + combustível), conferido pelo supervisor e aprovado pelo Neidson
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS adiant ( id INTEGER PRIMARY KEY AUTOINCREMENT, tecnico_id INTEGER NOT NULL, semana TEXT NOT NULL, status TEXT NOT NULL,
      cidades TEXT, alim REAL, hotel REAL, outros REAL, outros_just TEXT, comb REAL, total REAL, obs TEXT, nao_motivo TEXT, nao_txt TEXT, fora_prazo INTEGER DEFAULT 0,
      enviado_em TEXT, sup_valor REAL, sup_obs TEXT, sup_por TEXT, sup_em TEXT, dev_obs TEXT, dir_valor REAL, dir_obs TEXT, dir_por TEXT, dir_em TEXT,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')), atualizado_em TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (tecnico_id, semana) )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS adiant_comp ( id INTEGER PRIMARY KEY AUTOINCREMENT, adiant_id INTEGER NOT NULL, tecnico_id INTEGER NOT NULL, semana TEXT NOT NULL,
      rdv REAL NOT NULL DEFAULT 0, comb REAL NOT NULL DEFAULT 0, total REAL NOT NULL, motivo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'enviado',
      dir_valor REAL, dir_obs TEXT, dir_por TEXT, dir_em TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')) )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS adiant_hist ( id INTEGER PRIMARY KEY AUTOINCREMENT, adiant_id INTEGER NOT NULL, quem TEXT NOT NULL, acao TEXT NOT NULL, detalhe TEXT, quando TEXT NOT NULL DEFAULT (datetime('now')) )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_adiant_sem ON adiant(semana)'),
  ]);
  await db.prepare(`CREATE TABLE IF NOT EXISTS push_subs ( id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    quem TEXT NOT NULL, aparelho TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')), ultimo_ok TEXT )`).run();
  const tcA = (await db.prepare('PRAGMA table_info(tecnicos)').all()).results.map((c) => c.name);
  if (!tcA.includes('eh_supervisor')) await db.prepare('ALTER TABLE tecnicos ADD COLUMN eh_supervisor INTEGER DEFAULT 0').run();
  if (!tcA.includes('partida')) await db.prepare('ALTER TABLE tecnicos ADD COLUMN partida TEXT').run();
  if (!tcA.includes('usuario')) await db.prepare('ALTER TABLE tecnicos ADD COLUMN usuario TEXT').run(); // usuário do Monitorados (login único do app) // ponto de partida da rota (endereço + coordenadas)
  const adC = (await db.prepare('PRAGMA table_info(adiant)').all()).results.map((c) => c.name);
  for (const [c, t] of [['outros_cli', 'TEXT'], ['rota', 'TEXT'], ['preco_litro', 'REAL'], ['comb_calc', 'REAL'], ['comb_just', 'TEXT']]) if (!adC.includes(c)) await db.prepare(`ALTER TABLE adiant ADD COLUMN ${c} ${t}`).run();
  const cpC = (await db.prepare('PRAGMA table_info(adiant_comp)').all()).results.map((c) => c.name);
  if (!cpC.includes('cliente')) await db.prepare('ALTER TABLE adiant_comp ADD COLUMN cliente TEXT').run();
  // os diretores agora entram com a senha única (aba Diretoria): os logins individuais antigos ficam desativados
  await db.prepare("UPDATE usuarios SET ativo=0 WHERE papel='diretor' AND ativo=1").run();
  // a trava de pedido deixou de existir
  await db.prepare('UPDATE solicitacoes SET trava=NULL WHERE trava IS NOT NULL').run();
  // pedidos feitos antes das etapas por parte: calcula CIF/Folder pelos itens e converte o status antigo
  if (migrarEtapas) {
    const sols = (await db.prepare(`SELECT s.id, s.status, (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id AND i.envio='CIF') ncif,
      (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id AND COALESCE(i.envio,'FOLDER')<>'CIF') nfol FROM solicitacoes s`).all()).results;
    const mapa = { aguardando_aprovacao: 'pedido', aprovado: 'pedido', em_lancamento: 'pedido', lancado: 'aprovado', separado: 'aprovado', faturado: 'carregamento', concluido: 'entregue' };
    const ups = sols.map((x) => {
      const et = mapa[x.status] || 'pedido';
      const cif = x.ncif ? et : null, fol = x.nfol || !x.ncif ? et : null;
      const st = ['recusado', 'cancelado'].includes(x.status) ? x.status : statusGeral(cif, fol, !['pedido'].includes(et));
      return db.prepare('UPDATE solicitacoes SET st_cif=?, st_folder=?, status=? WHERE id=?').bind(cif, fol, st, x.id);
    });
    for (let i = 0; i < ups.length; i += 50) await db.batch(ups.slice(i, i + 50));
  }
  // Spini e Neidson têm o mesmo poder: nenhum pedido fica preso a um diretor só
  await db.prepare('UPDATE solicitacoes SET diretor=NULL WHERE diretor IS NOT NULL').run();
  // cargas únicas de dados (depois de todas as colunas existirem)
  if (!(await db.prepare("SELECT 1 FROM config WHERE chave='gms_ref_2026_11'").first())) await carregarGmsRef(db);
  if (!(await db.prepare("SELECT 1 FROM config WHERE chave='usuarios_app_2026_12'").first())) await carregarUsuariosApp(db);
  if (!(await db.prepare("SELECT 1 FROM config WHERE chave='gms_ref_2026_12'").first())) {
    await carregarGmsRef(db, GMS_REF_2, 'gms_ref_2026_12');
    // Emerson Pontes saiu da empresa: fica inativo (não entra mais; o histórico continua)
    await db.prepare("UPDATE tecnicos SET ativo=0 WHERE nome='EMERSON PONTES'").run();
  }
  if (!(await db.prepare("SELECT 1 FROM config WHERE chave='gms_ref_2026_12b'").first())) await carregarGmsRef(db, GMS_REF_3, 'gms_ref_2026_12b');
  if (!(await db.prepare("SELECT 1 FROM config WHERE chave='gms_ref_2026_12c'").first())) await carregarGmsRef(db, GMS_REF_4, 'gms_ref_2026_12c');
  // Emerson Pontes: cadastro excluído de vez (pedido da equipe, dez/2026); os pedidos antigos continuam com o nome dele
  if (!(await db.prepare("SELECT 1 FROM config WHERE chave='emerson_excluido'").first())) {
    await db.batch([db.prepare("DELETE FROM tecnicos WHERE nome='EMERSON PONTES'"), db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('emerson_excluido', '1')")]);
  }
  esquemaOk = true;
}
// regra de envio: caixa fechada OU item de 10L ou mais => CIF; o resto (avulso) => FOLDER
function volumeLitros(desc) {
  const m = [...String(desc || '').toUpperCase().matchAll(/(?:\d+\s*X\s*)?(\d+(?:[.,]\d+)?)\s*(ML|LTS|LT|L|KG|G)\b/g)].pop();
  if (!m) return 0;
  const v = parseFloat(m[1].replace(',', '.'));
  return m[2] === 'ML' ? v / 1000 : ['L', 'LT', 'LTS'].includes(m[2]) ? v : 0;
}
const ehCaixa = (desc) => /\b(CX|CAIXA)\b/i.test(String(desc || ''));
// a regra de caixa/10L vale só para amostras (produtos); peças, EPIs, banners etc. vão avulsos (folder)
// amostra: caixa fechada, bombona de 10L ou mais e produto vendido em KG vão CIF; peça grande (10L ou mais, ex.: gerador de espuma 30/60L) também
const vendidoEmKg = (desc) => /\d\s*KG\b/i.test(String(desc || '')) && !/\bAQUAPOOL\b/i.test(String(desc || '')); // Aquapool em unidade sai da sala, mesmo sendo KG
// peças grandes que vão CIF (geradores de espuma móveis 30L/60L); para incluir outra, é só pôr o código aqui
const PECAS_CIF = [34326, 34327, 38436];
const envioDoItem = (unidade, desc, cat = 'amostra', cod = null) =>
  (cat === 'camiseta' && CODS_POLO_START.includes(parseInt(cod, 10))) || (cat === 'amostra' && (unidade === 'CX' || ehCaixa(desc) || volumeLitros(desc) >= 10 || vendidoEmKg(desc))) || (cat === 'peca' && PECAS_CIF.includes(parseInt(cod, 10))) ? 'CIF' : 'FOLDER';
// unidades que completam caixa viram caixa (CIF); o que sobra fica avulso (Folder).
// Ex.: SH 5000 4X5L — 6 unidades = 1 caixa + 2 unidades. Vale para qualquer embalagem NxV (4x5L, 6x2L, 12x1L…)
// bombona de 5L sem o "4X" no nome (ex.: LAT 200 FOAM 5L) também fecha caixa com 4 unidades
const porCaixa = (desc) => { const d = String(desc || '').toUpperCase(); const m = d.match(/\b(\d+)\s*X\s*\d+(?:[.,]\d+)?\s*(ML|LT|L|KG|G|M)\b/); return m ? parseInt(m[1], 10) : /\b5\s*(L|LT|LTS)\b/.test(d) ? 4 : 0; };
// ---------- estoque da sala (itens do Folder: amostras, peças, banners, adesivos e camisetas) ----------
// unidades por caixa FOB: padrão da embalagem (5L = 4, 2L = 6, 1L = 12); os outros tamanhos a equipe preenche
function unCaixaPadrao(desc) { const v = volumeLitros(desc); return v === 5 ? 4 : v === 2 ? 6 : v === 1 ? 12 : null; }
const CAT_ESTOQUE = ['amostra', 'peca', 'banner', 'adesivo', 'camiseta'];
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const TIPO_PLANILHA = { amostra: 'amostra', amostras: 'amostra', peca: 'peca', pecas: 'peca', banner: 'banner', banners: 'banner', adesivo: 'adesivo', adesivos: 'adesivo', camiseta: 'camiseta', camisetas: 'camiseta' };
// chave de um item cadastrado à mão ou pela planilha (a mesma que o pedido usa, para ligar os dois)
function chaveEstoque(cat, cod, nome, emb) {
  if ((cat === 'amostra' || cat === 'peca') && cod) return 'p:' + cod;
  if (cat === 'camiseta') {
    const n = norm(nome), mod = /indy/.test(n) ? 'polo_indy' : /social/.test(n) ? 'social_start' : null;
    const t = String(emb || '').toUpperCase().replace(/^TAM(ANHO)?\.?\s*/, '').trim();
    if (mod && MODELOS_CAMISETA[mod].tams.includes(t)) return `cam:${mod}:${t}`;
  }
  const slug = norm(nome + ' ' + (emb || '')).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  return { amostra: 'am', peca: 'pc', banner: 'ban', adesivo: 'ade', camiseta: 'cm' }[cat] + ':' + slug;
}
// chave do item no estoque: código Sankhya (amostras e peças), modelo+tamanho (camisetas) ou o item escolhido da lista (banners e adesivos)
function chaveDoItem(it) {
  if (it.envio !== 'FOLDER') return null;
  const cat = it.categoria || 'amostra';
  if (cat === 'camiseta') return MODELOS_CAMISETA[it.modelo] && MODELOS_CAMISETA[it.modelo].estoque ? `cam:${it.modelo}:${it.tamanho}` : null;
  if (cat === 'banner' || cat === 'adesivo') return it.estoque_chave || null;
  if ((cat === 'amostra' || cat === 'peca') && parseInt(it.cod_produto, 10)) return 'p:' + parseInt(it.cod_produto, 10);
  return null;
}
async function itemEstoque(db, chave, it) { // acha o item; amostra/peça/camiseta que ainda não está no estoque entra com 0
  let e = await db.prepare('SELECT * FROM estoque_itens WHERE chave=?').bind(chave).first();
  if (e || !it) return e;
  const cat = it.categoria || 'amostra';
  await db.prepare('INSERT OR IGNORE INTO estoque_itens (chave, categoria, cod_produto, nome, embalagem, un_caixa) VALUES (?,?,?,?,?,?)')
    .bind(chave, cat, parseInt(it.cod_produto, 10) || null, String(it.descricao || '').toUpperCase().slice(0, 150), cat === 'camiseta' ? 'Tam ' + it.tamanho : null, cat === 'camiseta' ? null : unCaixaPadrao(it.descricao)).run();
  return db.prepare('SELECT * FROM estoque_itens WHERE chave=?').bind(chave).first();
}
const reservadoSQL = "(SELECT COALESCE(SUM(r.qtd),0) FROM estoque_reservas r WHERE r.item_id=estoque_itens.id AND r.status='reservado')";
async function saldoItem(db, itemId) {
  return db.prepare(`SELECT qtd_sala, ${reservadoSQL} reservado FROM estoque_itens WHERE id=?`).bind(itemId).first();
}
const movSQL = (db, itemId, tipo, qtd, saldo, solId, origem, obs, quem) =>
  db.prepare('INSERT INTO estoque_movs (item_id, tipo, qtd, saldo, solicitacao_id, origem, obs, quem) VALUES (?,?,?,?,?,?,?,?)').bind(itemId, tipo, qtd, saldo, solId || null, origem || null, obs || null, quem || null);
const reservadoDoItem = async (db, solItemId) => (await db.prepare("SELECT COALESCE(SUM(qtd),0) q FROM estoque_reservas WHERE sol_item_id=? AND status IN ('reservado','baixado')").bind(solItemId).first()).q;
// diretor aprovou: o que tem na sala fica reservado; o que falta fica "aguardando FOB"
async function reservarPedido(db, solId, quem) {
  const its = (await db.prepare("SELECT * FROM sol_itens WHERE solicitacao_id=? AND envio='FOLDER' AND estoque_chave IS NOT NULL").bind(solId).all()).results;
  for (const it of its) {
    const e = await itemEstoque(db, it.estoque_chave, it); if (!e) continue;
    const ja = await reservadoDoItem(db, it.id), falta = Number(it.qtd) - ja;
    if (falta <= 0) continue;
    const sd = await saldoItem(db, e.id), disp = Math.max(0, sd.qtd_sala - sd.reservado), r = Math.min(falta, disp);
    const ops = [];
    if (r > 0) ops.push(db.prepare('INSERT INTO estoque_reservas (item_id, solicitacao_id, sol_item_id, qtd) VALUES (?,?,?,?)').bind(e.id, solId, it.id, r),
      movSQL(db, e.id, 'reserva', r, sd.qtd_sala, solId, 'Pedido aprovado', null, quem));
    ops.push(db.prepare('UPDATE sol_itens SET estoque=? WHERE id=?').bind(r >= falta ? 'sala' : 'aguardando_fob', it.id));
    await db.batch(ops);
  }
}
// pedido recusado, cancelado ou excluído: as reservas voltam para o disponível
async function liberarPedido(db, solId, quem, motivo) {
  const rs = (await db.prepare("SELECT r.*, e.qtd_sala FROM estoque_reservas r JOIN estoque_itens e ON e.id=r.item_id WHERE r.solicitacao_id=? AND r.status='reservado'").bind(solId).all()).results;
  const ops = rs.flatMap((r) => [db.prepare("UPDATE estoque_reservas SET status='liberado' WHERE id=?").bind(r.id), movSQL(db, r.item_id, 'liberacao', r.qtd, r.qtd_sala, solId, motivo, null, quem)]);
  ops.push(db.prepare("UPDATE sol_itens SET estoque=NULL WHERE solicitacao_id=? AND estoque IS NOT NULL").bind(solId));
  await db.batch(ops);
}
// Folder liberado para o carregamento (= enviado): a reserva vira baixa definitiva
async function baixarPedido(db, solId, quem) {
  const rs = (await db.prepare("SELECT r.*, e.qtd_sala FROM estoque_reservas r JOIN estoque_itens e ON e.id=r.item_id WHERE r.solicitacao_id=? AND r.status='reservado'").bind(solId).all()).results;
  const saldo = {};
  const ops = [];
  for (const r of rs) {
    saldo[r.item_id] = (saldo[r.item_id] ?? r.qtd_sala) - r.qtd;
    ops.push(db.prepare("UPDATE estoque_reservas SET status='baixado' WHERE id=?").bind(r.id),
      db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala-? WHERE id=?').bind(r.qtd, r.item_id),
      movSQL(db, r.item_id, 'baixa', r.qtd, saldo[r.item_id], solId, 'Enviado (liberado para carregamento)', null, quem));
  }
  if (ops.length) await db.batch(ops);
}
// controle antigo das camisetas → estoque da sala (pedidos em andamento que já tinham dado baixa voltam como reserva)
async function migrarCamisetas(db) {
  const rows = (await db.prepare('SELECT modelo, tamanho, qtd FROM estoque_camisetas').all().catch(() => ({ results: [] }))).results;
  for (const [mod, mo] of Object.entries(MODELOS_CAMISETA)) {
    if (!mo.estoque) continue;
    for (const t of mo.tams) {
      const q = (rows.find((x) => x.modelo === mod && x.tamanho === t) || {}).qtd || 0;
      await db.prepare('INSERT OR IGNORE INTO estoque_itens (chave, categoria, nome, embalagem, qtd_sala) VALUES (?,?,?,?,?)').bind(`cam:${mod}:${t}`, 'camiseta', mo.nome.toUpperCase(), 'Tam ' + t, q).run();
    }
  }
  const its = (await db.prepare(`SELECT i.*, s.status, s.aprovado_em FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id
    WHERE i.categoria='camiseta' AND s.estoque_baixado=1 AND s.status NOT IN ('recusado','cancelado','concluido')`).all()).results;
  for (const it of its) {
    const ch = chaveDoItem(it); if (!ch) continue;
    const e = await db.prepare('SELECT id FROM estoque_itens WHERE chave=?').bind(ch).first(); if (!e) continue;
    await db.batch([db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala+? WHERE id=?').bind(it.qtd, e.id), db.prepare('UPDATE sol_itens SET estoque_chave=? WHERE id=?').bind(ch, it.id)]);
  }
  const sols = [...new Set(its.map((x) => x.solicitacao_id))];
  for (const id of sols) { const s1 = its.find((x) => x.solicitacao_id === id); if (s1.aprovado_em) await reservarPedido(db, id, 'Migração do estoque'); }
  await db.batch([db.prepare('UPDATE solicitacoes SET estoque_baixado=0 WHERE estoque_baixado=1'),
    db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('estoque_migrado', datetime('now'))")]);
  const todos = (await db.prepare('SELECT id, qtd_sala FROM estoque_itens WHERE qtd_sala > 0').all()).results;
  if (todos.length) await db.batch(todos.map((e) => movSQL(db, e.id, 'entrada', e.qtd_sala, e.qtd_sala, null, 'Estoque inicial', 'Vindo do controle antigo de camisetas', 'Sistema')));
}
function dividirEmCaixas(itens) {
  const out = [];
  for (const it of itens) {
    const n = porCaixa(it.descricao), q = Number(it.qtd);
    if ((it.categoria || 'amostra') === 'amostra' && it.unidade === 'UN' && n >= 2 && q >= n && Number.isInteger(q)) {
      const cx = Math.floor(q / n), resto = q % n;
      out.push({ ...it, qtd: cx, unidade: 'CX' });
      if (resto) out.push({ ...it, qtd: resto, unidade: 'UN' });
    } else out.push(it);
  }
  // junta linhas repetidas do mesmo produto e unidade (ex.: 1 CX pedida + 1 CX convertida)
  const mapa = new Map(), final = [];
  for (const it of out) {
    const k = it.cod_produto && (it.categoria || 'amostra') === 'amostra' ? `${it.cod_produto}|${it.unidade}` : null;
    if (k && mapa.has(k)) mapa.get(k).qtd = Number(mapa.get(k).qtd) + Number(it.qtd);
    else { const novo = { ...it }; if (k) mapa.set(k, novo); final.push(novo); }
  }
  return final;
}
const CATEGORIAS = ['amostra', 'peca', 'epi', 'banner', 'adesivo', 'camiseta', 'ferramenta'];
const TAMANHOS = Object.keys(CAMISETAS);
const CAMPOS_TEC = ['retira_local', 'papel', 'cidade', 'regiao', 'plt_cod', 'plt_nome', 'carga_dias', 'carga_horario'];
function camposTec(l) { // normaliza os campos de cadastro vindos do painel/planilha
  return {
    papel: /^gm$/i.test(String(l.papel || '').trim()) ? 'GM' : 'Técnico',
    retira_local: l.retira_local === undefined || l.retira_local === '' ? null : (l.retira_local === true || l.retira_local === 1 || l.retira_local === '1' ? 1 : 0),
    cidade: txt(l.cidade, 80), regiao: txt(l.regiao, 80),
    plt_cod: parseInt(l.plt_cod, 10) || null, plt_nome: txt(l.plt_nome, 120),
    carga_dias: txt(l.carga_dias, 60), carga_horario: txt(l.carga_horario, 10),
  };
}
const nomeNorm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// senha do técnico: a mesma que ele já usa no painel de monitorados (texto livre, 4 a 60 caracteres)
const pinValido = (p) => { const v = String(p == null ? '' : p); return v.length >= 4 && v.length <= 60 && v.trim() === v; };

// ---------- aviso por e-mail (Resend) ----------
// Precisa da variável secreta RESEND_API_KEY no Cloudflare. Sem ela, o site funciona normal e só não manda e-mail.
const EMAIL_PARA = 'institucional@startquimica.com.br';
const escH = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// o administrador liga/desliga os avisos no painel (Usuários → Avisos por e-mail); começa desligado
async function emailLigado(env) {
  try { const r = await env.DB.prepare("SELECT valor FROM config WHERE chave='email_ativo'").first(); return !!r && r.valor === '1'; } catch { return false; }
}
function avisarEmail(env, assunto, conteudo, link, forcar = false) {
  if (!env.RESEND_API_KEY) return Promise.resolve({ ok: false, erro: 'sem chave' });
  const p = (forcar ? Promise.resolve(true) : emailLigado(env)).then((ligado) => (ligado ? enviarEmail(env, assunto, conteudo, link) : { ok: false, erro: 'desligado' }));
  if (env.ctx && !forcar) env.ctx.esperar(p);
  return p;
}
// visual do e-mail: faixa azul com a logo, quadro de informações, cliente, itens em tabela e botão (só tabelas e estilos na linha, como os clientes de e-mail exigem)
const COR_ETQ = { amarelo: ['#f6c343', '#0b1633'], verde: ['#2fb36b', '#ffffff'], vermelho: ['#e0524a', '#ffffff'], laranja: ['#f39a3d', '#0b1633'], azul: ['#c9d3ea', '#0b1633'] };
const ROT_E = 'padding:12px 16px;color:#6b7690;font-size:12px;text-transform:uppercase;letter-spacing:.05em;width:120px;vertical-align:top';
const secaoE = (rot, html) => `<tr><td style="padding:16px 28px 6px">${rot ? `<div style="color:#6b7690;font-size:12px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">${rot}</div>` : ''}${html}</td></tr>`;
// código em destaque (técnico e cliente): etiqueta azul-escura com o número em negrito
const codEmail = (cod, margem = 6) => `<span style="display:inline-block;background:#e4ebfa;color:#0b1633;border:1px solid #c9d3ea;font-size:13px;font-weight:bold;padding:3px 10px;border-radius:999px;margin-left:${margem}px;vertical-align:middle;white-space:nowrap">Cód. ${escH(cod)}</span>`;
// cliente e itens de um pedido (e-mail de nova solicitação)
function clienteEmailHTML(c) {
  const cab = c.proprio ? '<div style="font-size:15px;font-weight:bold">Para uso do próprio técnico</div>'
    : `<div style="font-size:15px;font-weight:bold">${escH(c.nome_cliente)}</div><div style="margin-top:6px">${c.sem_cadastro ? '<span style="font-size:13px;color:#6b7690">Cliente sem cadastro</span>' : codEmail(c.cod_cliente, 0)}</div>`
      + (c.motivo ? `<div style="font-size:14px;margin-top:8px"><b>Motivo:</b> ${escH(c.motivo)}</div>` : '')
      + (c.finalidade === 'brinde' ? `<div style="font-size:14px;margin-top:4px"><b>Brinde:</b> ${escH(BRINDE_OCASIAO[c.brinde_ocasiao])} · ${c.brinde_pessoas} pessoas · ${escH(BRINDE_PORTE[c.brinde_porte])} · ${c.brinde_un} un. pedidas</div>` : '');
  const td = 'padding:10px 14px;border-top:1px solid #e3e8f2';
  const itens = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e8f2;border-radius:12px;font-size:14px;margin-top:10px">
    <tr style="background:#f6f8fc"><td style="padding:10px 14px;font-size:12px;color:#6b7690;width:64px">Qtd.</td><td style="padding:10px 14px;font-size:12px;color:#6b7690;width:64px">Código</td><td style="padding:10px 14px;font-size:12px;color:#6b7690">Produto</td></tr>
    ${c.itens.map((it) => `<tr><td style="${td};font-weight:bold;white-space:nowrap">${Number(it.qtd)} ${it.unidade === 'CX' ? 'CX' : 'UN'}</td><td style="${td};color:#6b7690">${it.cod_produto ? escH(it.cod_produto) : '—'}</td><td style="${td}">${escH(it.descricao)}${it.repetido ? `<div style="color:#c0392b;font-size:12px;font-weight:bold;margin-top:3px">Pedido repetido${it.motivo_rep ? ': ' + escH(it.motivo_rep) : ''}</div>` : ''}</td></tr>`).join('')}</table>`;
  return `<div style="background:#f6f8fc;border-radius:12px;padding:14px 16px">${cab}</div>${itens}`;
}
// conteudo: lista de linhas (formato antigo) ou { etiqueta, cor, titulo, campos: [[rótulo, html]], secoes: [[rótulo, html]], mensagens: [html], obs }
function emailHTML(assunto, conteudo, link) {
  const c = Array.isArray(conteudo) ? { titulo: assunto, mensagens: conteudo } : conteudo;
  const origem = link ? new URL(link).origin : '';
  const [fundo, letra] = COR_ETQ[c.cor] || COR_ETQ.amarelo;
  const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ');
  const campos = (c.campos || []).filter((x) => x && x[1]);
  return `<!doctype html><html><body style="margin:0;padding:24px 0;background:#eef1f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#0b1633">
  <tr><td style="background:#0b1633;padding:20px 28px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:middle">${origem ? `<img src="${origem}/img/logo-start.png" alt="Start Química" height="36" style="height:36px;width:auto;display:inline-block;vertical-align:middle;border:0">` : ''}<span style="color:#f6c343;font-size:12px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase;vertical-align:middle;margin-left:${origem ? '12px' : '0'}">Solicitações</span></td>
      ${c.etiqueta ? `<td align="right" style="vertical-align:middle"><span style="display:inline-block;background:${fundo};color:${letra};font-size:12px;font-weight:bold;padding:5px 12px;border-radius:999px">${escH(c.etiqueta)}</span></td>` : ''}
    </tr></table>
    <div style="color:#ffffff;font-size:23px;font-weight:bold;margin-top:16px">${escH(c.titulo || assunto)}</div>
    <div style="color:#c9d3ea;font-size:14px;margin-top:4px">${quando}</div>
  </td></tr>
  ${campos.length ? `<tr><td style="padding:22px 28px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e8f2;border-radius:12px">
    ${campos.map(([r, v], i) => `<tr><td style="${ROT_E}${i < campos.length - 1 ? ';border-bottom:1px solid #e3e8f2' : ''}">${r}</td><td style="padding:12px 16px;font-size:15px${i < campos.length - 1 ? ';border-bottom:1px solid #e3e8f2' : ''}">${v}</td></tr>`).join('')}</table></td></tr>` : ''}
  ${(c.mensagens || []).length ? secaoE('', `<div style="font-size:15px;line-height:1.55">${c.mensagens.map((l) => `<p style="margin:6px 0">${l}</p>`).join('')}</div>`) : ''}
  ${(c.secoes || []).map(([r, h]) => secaoE(r, h)).join('')}
  ${c.obs ? secaoE('', `<div style="background:#fff7e0;border:1px solid #f3dc9a;border-radius:12px;padding:12px 16px;font-size:14px;color:#5c4710">${c.obs}</div>`) : ''}
  ${link ? `<tr><td style="padding:22px 28px 26px"><a href="${link}" style="display:inline-block;background:#0b1633;color:#ffffff;font-size:15px;font-weight:bold;padding:13px 26px;border-radius:999px;text-decoration:none">Abrir no painel →</a></td></tr>` : '<tr><td style="padding:10px"></td></tr>'}
  <tr><td style="background:#f6f8fc;padding:14px 28px;font-size:12px;color:#8a93a8">Aviso automático do site de Solicitações · Start Química · Equipe Institucional</td></tr>
</table></td></tr></table></body></html>`;
}
function enviarEmail(env, assunto, conteudo, link) {
  const html = emailHTML(assunto, conteudo, link);
  const envio = fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_DE || 'Amostras Start <onboarding@resend.dev>', to: [env.EMAIL_PARA || EMAIL_PARA], subject: assunto, html }),
  }).then((r) => (r.ok ? { ok: true } : r.text().then((t) => { console.error('e-mail não enviado:', t); return { ok: false, erro: t }; })))
    .catch((e) => { console.error('e-mail não enviado:', e.message); return { ok: false, erro: e.message }; });
  return envio;
}
const ROT_TIPO_PED = { amostra: 'Amostras', peca: 'Peças', divulgacao: 'Banners e adesivos', material: "EPI's e camisetas", ferramenta: 'Ferramentas' };
const agoraTxt = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const lerJson = (x) => { try { return x ? (typeof x === 'string' ? JSON.parse(x) : x) : null; } catch { return null; } };
// nome de quem faz a ação: no acesso Diretor é quem a pessoa disse que é (Spini ou Neidson)
// ---------- notificações no celular (Web Push) ----------
// As chaves (VAPID) são geradas pelo próprio site na primeira vez e ficam no banco. A mensagem vai criptografada (RFC 8291).
const deB64u = (s2) => Uint8Array.from(atob(String(s2).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s2).length + 3) % 4)), (c) => c.charCodeAt(0));
const juntar = (...ps) => { const t = new Uint8Array(ps.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of ps) { t.set(p, o); o += p.length; } return t; };
const TXT = new TextEncoder();
async function chavesVapid(db) {
  const r = await db.prepare("SELECT valor FROM config WHERE chave='vapid'").first();
  if (r) return JSON.parse(r.valor);
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const v = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), priv: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  await db.prepare("INSERT OR IGNORE INTO config (chave, valor) VALUES ('vapid', ?)").bind(JSON.stringify(v)).run();
  return JSON.parse((await db.prepare("SELECT valor FROM config WHERE chave='vapid'").first()).valor); // se dois chegaram juntos, vale a primeira
}
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}
// criptografa a mensagem para um celular (aes128gcm, RFC 8291/8188)
async function cifrarPush(sub, texto) {
  const uaPub = deB64u(sub.p256dh), auth = deB64u(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, juntar(TXT.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, TXT.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, TXT.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cif = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, juntar(TXT.encode(texto), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return juntar(salt, rs, new Uint8Array([asPub.length]), asPub, cif);
}
async function jwtVapid(v, endpoint) {
  const u = new URL(endpoint);
  const ini = b64u(TXT.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + b64u(TXT.encode(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:institucional@startquimica.com.br' })));
  const k = await crypto.subtle.importKey('jwk', v.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return ini + '.' + b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, TXT.encode(ini)));
}
async function enviarPush(db, v, sub, msg) {
  try {
    const corpo = await cifrarPush(sub, JSON.stringify(msg));
    const r = await fetch(sub.endpoint, { method: 'POST', body: corpo, headers: {
      authorization: `vapid t=${await jwtVapid(v, sub.endpoint)}, k=${v.pub}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'normal' } });
    if (r.status === 404 || r.status === 410) await db.prepare('DELETE FROM push_subs WHERE id=?').bind(sub.id).run(); // celular desinscreveu
    else if (r.ok) await db.prepare("UPDATE push_subs SET ultimo_ok=datetime('now') WHERE id=?").bind(sub.id).run();
    return r.status;
  } catch (e) { return 0; }
}
// tipos de aviso que o administrador pode ligar/desligar
const PUSH_TIPOS = { tec_adiant: 'Técnico: adiantamento aprovado, ajustado, devolvido ou recusado', tec_lembrete: 'Técnico: lembrete do prazo do adiantamento (segunda, terça e quarta)',
  tec_pedido: 'Técnico: pedido aprovado e pedido saiu para entrega', adiant_novo: 'Supervisor e Neidson: adiantamento enviado pelo técnico (na hora)',
  resumo_quarta: 'Supervisor e Neidson: resumo de quarta (quem não enviou)', dir_complemento: 'Neidson: pedido de complemento de adiantamento',
  dir_equipe: 'Diretoria: pedido de amostra aprovado ou recusado pela equipe no lugar dela' };
async function pushLigados(db) {
  const r = await db.prepare("SELECT valor FROM config WHERE chave='push_tipos'").first();
  const v = r ? lerJson(r.valor) || {} : {};
  return Object.fromEntries(Object.keys(PUSH_TIPOS).map((k) => [k, v[k] !== false]));
}
// manda para todos os celulares de "alvos" (ex.: 'tec:12', 'dir:Neidson'), se o tipo estiver ligado
async function notificar(env, tipo, alvos, msg) {
  const db = env.DB;
  if (!alvos.length) return 0;
  if (tipo !== 'teste' && !(await pushLigados(db))[tipo]) return 0;
  const subs = (await db.prepare(`SELECT * FROM push_subs WHERE quem IN (${alvos.map(() => '?').join(',')})`).bind(...alvos).all()).results;
  if (!subs.length) return 0;
  const v = await chavesVapid(db);
  const tarefa = Promise.all(subs.map((s2) => enviarPush(db, v, s2, { tag: tipo, ...msg })));
  if (env.ctx && tipo !== 'teste') env.ctx.esperar(tarefa); else await tarefa;
  return subs.length;
}
const alvoTec = (id) => 'tec:' + id;
// aviso imediato para supervisor/Neidson, mas no máximo um a cada 30 min (para não tocar o celular a cada pedido)
async function avisoPendentes(env, quemAvisa) {
  const db = env.DB, chave = 'push_ult:' + quemAvisa, r = await db.prepare('SELECT valor FROM config WHERE chave=?').bind(chave).first();
  if (r && Date.now() - Number(r.valor) < 30 * 60e3) return;
  await db.prepare('INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)').bind(chave, String(Date.now())).run();
  if (quemAvisa === 'sup') {
    const n = (await db.prepare("SELECT COUNT(*) n FROM adiant WHERE status='enviado'").first()).n;
    if (n) await notificar(env, 'sup_conferir', await alvosSupervisor(db), { titulo: `${n} ${n === 1 ? 'adiantamento para conferir' : 'adiantamentos para conferir'}`, corpo: 'Chegou pedido novo de técnico.', url: '/?ir=supervisor' });
  } else {
    const n = (await db.prepare("SELECT COUNT(*) n FROM adiant WHERE status='conferido'").first()).n;
    if (n) await notificar(env, 'dir_aprovar', ['dir:Neidson'], { titulo: `${n} ${n === 1 ? 'adiantamento esperando' : 'adiantamentos esperando'} sua aprovação`, corpo: 'Já conferidos pelo supervisor.', url: '/painel.html?ir=adiant' });
  }
}
async function alvosSupervisor(db) { return (await db.prepare('SELECT id FROM tecnicos WHERE ativo=1 AND eh_supervisor=1').all()).results.map((t) => alvoTec(t.id)); }
const quemPush = (user) => (user.t === 'tec' || user.t === 'sup' ? alvoTec(user.id) : user.papel === 'diretor' ? 'dir:' + (user.quem || '') : 'usr:' + user.id);
// lembretes e resumos com horário: o Cloudflare Pages não tem agendador, então o site confere quando alguém usa (no máximo a cada 5 min)
let ultimaRonda = 0;
async function rondaAvisos(env) {
  if (Date.now() - ultimaRonda < 5 * 60e3) return; ultimaRonda = Date.now();
  const db = env.DB, agora = new Date(Date.now() - BR_MS), hoje = agora.toISOString().slice(0, 10), hora = agora.getUTCHours(), dow = agora.getUTCDay(); // 1 = segunda
  const feito = async (chave) => { const r = await db.prepare("INSERT OR IGNORE INTO config (chave, valor) VALUES (?, '1')").bind('ronda:' + chave).run(); return !r.meta.changes; };
  const semana = semanaAlvo(), prazo = prazoSemana(semana);
  // técnico: lembrete do prazo (segunda, terça e quarta, a partir das 9h) para quem ainda não respondeu
  if (dow >= 1 && dow <= 3 && hora >= 9 && !(await feito('lembrete:' + hoje))) {
    const falta = (await db.prepare("SELECT t.id FROM tecnicos t WHERE t.ativo=1 AND COALESCE(t.papel,'')<>'GM' AND NOT EXISTS (SELECT 1 FROM adiant a WHERE a.tecnico_id=t.id AND a.semana=?)").bind(semana).all()).results;
    const d = Math.round((Date.parse(prazo) - Date.parse(hoje)) / 864e5);
    await notificar(env, 'tec_lembrete', falta.map((t) => alvoTec(t.id)), { titulo: d > 0 ? `${d === 1 ? 'Falta 1 dia' : `Faltam ${d} dias`} para o adiantamento` : 'Hoje é o último dia do adiantamento',
      corpo: `Envie o adiantamento da semana de ${semana.slice(8, 10)}/${semana.slice(5, 7)} pelo site.`, url: '/?ir=adiant' });
  }
  // supervisor e Neidson: o que está esperando por eles (9h e 14h)
  // (o resumo das 9h e 14h dos adiantamentos saiu: o supervisor e o Neidson são avisados na hora em que o técnico envia)

  // uma vez por dia: tira o PDF (espelho e modelo) dos pedidos encerrados há mais de 12 dias, se a limpeza estiver ligada
  if (!(await feito('limpeza:' + hoje))) await limparPdfs(db, 'automática');
  // quarta, 17h: resumo de quem não enviou
  if (dow === 3 && hora >= 17 && !(await feito('resumo:' + hoje))) {
    const falta = (await db.prepare("SELECT t.nome FROM tecnicos t WHERE t.ativo=1 AND COALESCE(t.papel,'')<>'GM' AND NOT EXISTS (SELECT 1 FROM adiant a WHERE a.tecnico_id=t.id AND a.semana=?) ORDER BY t.nome").bind(semana).all()).results.map((t) => t.nome.split(' ')[0]);
    const msg = falta.length ? { titulo: `Resumo de quarta: ${falta.length} ${falta.length === 1 ? 'técnico não enviou' : 'técnicos não enviaram'}`, corpo: falta.slice(0, 12).join(', ') + (falta.length > 12 ? '…' : '') + ' · Toque para baixar a planilha.', url: '/painel.html?ir=adiant&baixar=planilha' }
      : { titulo: 'Resumo de quarta: todos enviaram o adiantamento', corpo: `Semana de ${semana.slice(8, 10)}/${semana.slice(5, 7)}. Toque para baixar a planilha.`, url: '/painel.html?ir=adiant&baixar=planilha' };
    await notificar(env, 'resumo_quarta', [...(await alvosSupervisor(db)), 'dir:Neidson'], msg);
  }
}
// ---------- GMs de cada técnico (carga única a partir da planilha de referência da equipe Spini, nov/2026) ----------
// técnico (cód. Sankhya ou nome) -> GMs com o código do GM. Depois disso a equipe muda no cadastro do técnico (campo GM).
const GMS_REF = [
  [7175, 'CHARLITON RODRIGUES GOMES', 'AGUIMAR SANT (5099); MARCELO CELESTINO (8726); FERNANDO AUG (3782)'],
  [null, 'DANILLO DE ARAUJO E LIMA', 'PEDRO HENRIQ (219); CLEBER CESAR (9634); WALMIR (5591)'],
  [10969, 'GEFERSON SILVESTRE DAVI', 'JULIO CESAR (2315); VERA LUCIA (16799)'],
  [14264, 'GILBERTO JOSE DE SOUZA PINTO', 'LUCAS CAMPOS (15601); EDNEY MACHA (12171)'],
  [17933, 'IDEUMAR MAGELA DOS SANTOS SOARES', 'EDNEY MACHA (12171); ALISSON (6771)'],
  [5696, 'JOAO ARTHUR SOUZA COUTO', 'NOEL PINHEIR (12065)'],
  [null, 'JOAO PAULO DOS REIS BARROS', 'MARCOS VINIC (1146); PEDRO HENRIQ (219); MARCELO CELESTINO (8726); LUIZ SERGIO (15793)'],
  [4071, 'KENEDY ARAUJO DE SOUSA', 'JOB DAMIAO (10069); FELIPE TRIND (13870); BRUNO SILVA (7018)'],
  [7772, 'LEONARDO DA SILVA OLIVEIRA', 'BRUNO SILVA (7018); OSMAIR GREME (15987); LUIZ MARCIO (13753)'],
  [4989, 'MARCIO WILLIAM MICHALISKI', 'NOEL PINHEIR (12065)'],
  [4795, 'MATEUS BONFIM SANTOS DA SILVA', 'ANDRE GAMA (10624); MARCOS NUNES (6815); CRISTIANO JO (15909)'],
  [8352, 'OSVLANDO FREITAS DE CASTRO', 'MARCO AUREL (16392); ALTEREDO CAS (12687)'],
  [3021, 'PAULO SERGIO DOS SANTOS', 'IURI COSTA R (15033)'],
  [null, 'RENE FERNANDES COSTA', 'MARCOS VINIC (1146); PEDRO HENRIQ (219); MARCELO CELESTINO (8726); LUIZ SERGIO (15793)'],
  [6580, 'ROBSON DAVEL ALONSO', 'FABIO FERREI (18231); FABIANO LISB (19821)'],
  [3515, 'RONIERISSON FERREIRA REIS', 'FERNANDO AUG (3782)'],
  [5656, 'VANDERLEI JUNIOR EUGENIO', 'ANDRE VICTOR (10253); FERNANDO CAMBRAIA (2806); NOEL PINHEIR (12065)'],
  [2995, 'VAGNER CLEITON DA SILVA', 'NOEL PINHEIR (12065)'],
  [1527, 'WESLEY PEREIRA DA SILVA', 'FABIO FERREI (18231); FABIANO LISB (19821); EDNEY MACHA (12171); EDIMARIO ANT (11727); ALISSON (6771)'],
  [5352, 'WEVERTON MENDES DE ANDRADE FERREIRA', 'LUCAS CAMPOS (15601); DARLAN (4096)'],
  [10178, 'EVERTON CESAR CHAVES', 'ANDRE REMIGIO (10178)'],
];
// 2ª carga (dez/2026): técnicos que estavam sem GM, preenchidos pela equipe. Os marcados "MSG" ainda vão ser confirmados.
const GMS_REF_2 = [
  [17316, 'CAUA HENRIQUE OLIVEIRA DE SOUSA', 'BRUNO SILVA (7018); PABLO CRISTA (17923)'],
  [16780, 'ELIEBERTH MENDES DA SILVA', 'ALTEREDO CAS (12687)'],
  [16934, 'ERICK FONSECA', 'LUCAS CAMPOS (15601); EDNEY MACHA (12171)'],
  [16842, 'ESTEVAO VIANA FARIA', 'FERNANDO CAMBRAIA (2806)'],
  [19386, 'GABRIEL VINICIUS MIZAEL DE OLIVEIRA', 'BRUNO SILVA (7018); PABLO CRISTA (17923)'],
  [17040, 'HIURY DE DEUS PEREIRA', 'MARCELO CELESTINO (8726); LUIZ SERGIO (15793); PEDRO HENRIQ (219); MARCOS VINIC (1146)'],
  [2227, 'JAIME PEREIRA', 'MARCELO CELESTINO (8726); WALMIR (5591)'],
  [3577, 'JOSIMAR GOMES OLIVEIRA', 'EDNEY MACHA (12171)'],
  [15044, 'PAULO VICTOR CARVALHO DE SOUZA', 'MARCELO CELESTINO (8726); LUIZ SERGIO (15793); PEDRO HENRIQ (219); MARCOS VINIC (1146)'],
  [13985, 'RAFAEL FERREIRA', 'ANDRE REMIGIO (10178)'],
  [19657, 'ROGERIO DE CAMARGO FLORENCIO', 'MARCO AUREL (16392)'],
];
// usuários de login do app (os mesmos do Monitorados), carga única. Só o usuário: a senha continua sendo a do Monitorados.
const USUARIOS_APP = [
  [17316, 'CAUA HENRIQUE OLIVEIRA DE SOUSA', 'caua.sousa'],
  [7175, 'CHARLITON RODRIGUES GOMES', 'charliton.gomes'],
  [null, 'DANILLO DE ARAUJO E LIMA', 'danillo.lima'],
  [16780, 'ELIEBERTH MENDES DA SILVA', 'elieberth.silva'],
  [16934, 'ERICK FONSECA', 'erick.santos'],
  [19386, 'GABRIEL VINICIUS MIZAEL DE OLIVEIRA', 'gabriel.oliveira'],
  [10969, 'GEFERSON SILVESTRE DAVI', 'geferson.davi'],
  [14264, 'GILBERTO JOSE DE SOUZA PINTO', 'gilberto.pinto'],
  [17040, 'HIURY DE DEUS PEREIRA', 'hiury.pereira'],
  [17933, 'IDEUMAR MAGELA DOS SANTOS SOARES', 'ideumar.soares'],
  [2227, 'JAIME PEREIRA', 'jaime.bernardo'],
  [5696, 'JOAO ARTHUR SOUZA COUTO', 'joao.couto'],
  [null, 'JOAO PAULO DOS REIS BARROS', 'joao.barros'],
  [3577, 'JOSIMAR GOMES OLIVEIRA', 'josimar.oliveira'],
  [4071, 'KENEDY ARAUJO DE SOUSA', 'kenedy.sousa'],
  [1515, 'LEANDERSON', 'leanderson.silva'],
  [7772, 'LEONARDO DA SILVA OLIVEIRA', 'leonardo.oliveira'],
  [11242, 'MARCIO ALEXANDRO VOLMAM DA SILVA', 'marcio.silva'],
  [4989, 'MARCIO WILLIAM MICHALISKI', 'marcio.michaliski'],
  [4795, 'MATEUS BONFIM SANTOS DA SILVA', 'mateus.silva'],
  [8352, 'OSVLANDO FREITAS DE CASTRO', 'osvlando.castro'],
  [3021, 'PAULO SERGIO DOS SANTOS', 'paulo.santos'],
  [15044, 'PAULO VICTOR CARVALHO DE SOUZA', 'paulo.carvalho'],
  [null, 'RENE FERNANDES COSTA', 'rene.costa'],
  [6580, 'ROBSON DAVEL ALONSO', 'robson.alonso'],
  [3515, 'RONIERISSON FERREIRA REIS', 'ronierisson.reis'],
  [2995, 'VAGNER CLEITON DA SILVA', 'vagner.silva'],
  [5656, 'VANDERLEI JUNIOR EUGENIO', 'vanderlei.eugenio'],
  [10521, 'WESLEY JUNIOR FREITAS SILVA', 'wesley.silva'],
  [11138, 'WESLEY SANTOS SOARES', 'wesley.soares'],
  [5352, 'WEVERTON MENDES DE ANDRADE FERREIRA', 'weverton.ferreira'],
  [16842, 'ESTEVAO VIANA FARIA', 'estevao.faria'],
  [10178, 'EVERTON CESAR CHAVES', 'everton.cesar'],
  [13985, 'RAFAEL FERREIRA', 'rafael.ferreira'],
  [16933, 'LEONARDO VIEIRA MATA DE SOUZA', 'leonardo.vieira'],
  [19657, 'ROGERIO DE CAMARGO FLORENCIO', 'rogerio.florencio'],
  [1527, 'WESLEY PEREIRA DA SILVA', 'wesley.pereira'], // supervisor (gestor no Monitorados)
];
async function carregarUsuariosApp(db) {
  const tecs = (await db.prepare("SELECT id, cod, nome, usuario FROM tecnicos WHERE COALESCE(papel,'')<>'GM'").all()).results;
  const usados = new Set(tecs.map((t) => t.usuario).filter(Boolean)), ups = [];
  for (const [cod, nome, usuario] of USUARIOS_APP) {
    const t = (cod && tecs.find((x) => x.cod === cod)) || tecs.find((x) => normNome(x.nome) === normNome(nome));
    if (!t || t.usuario || usados.has(usuario)) continue; // não troca usuário já preenchido nem repete usuário
    usados.add(usuario); ups.push(db.prepare("UPDATE tecnicos SET usuario=? WHERE id=? AND (usuario IS NULL OR usuario='')").bind(usuario, t.id));
  }
  ups.push(db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('usuarios_app_2026_12', ?)").bind(String(ups.length)));
  await db.batch(ups);
}
// 3ª carga (dez/2026): respostas das mensagens. GM sem código na lista fica só com o nome, até alguém informar o código.
const GMS_REF_3 = [
  [11242, 'MARCIO ALEXANDRO VOLMAM DA SILVA', 'JULIO CESAR (2315); ZE HUMBERTO (sem código)'],
  [16933, 'LEONARDO VIEIRA MATA DE SOUZA', 'KARLOS SILVEIRA (2828); DANIEL JOSE (10457); LUCAS CAMPOS (15601)'],
  [11138, 'WESLEY SANTOS SOARES', 'ANDRE GAMA (10624); EDIMARIO ANT (11727); OSEAS SANTOS (13205)'],
  [10521, 'WESLEY JUNIOR FREITAS SILVA', 'GLEIDSON LOIOLA (7831)'],
];
// correção (dez/2026): código do Gleidson Loiola e o Oséas na região do Wesley Soares
const GMS_REF_4 = GMS_REF_3.slice(2);
async function carregarGmsRef(db, lista = GMS_REF, chave = 'gms_ref_2026_11') {
  const tecs = (await db.prepare("SELECT id, cod, nome FROM tecnicos WHERE COALESCE(papel,'')<>'GM'").all()).results;
  const ups = [];
  for (const [cod, nome, gms] of lista) {
    const t = (cod && tecs.find((x) => x.cod === cod)) || tecs.find((x) => normNome(x.nome) === normNome(nome));
    if (t) ups.push(db.prepare('UPDATE tecnicos SET gm=? WHERE id=?').bind(gms, t.id));
  }
  ups.push(db.prepare('INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)').bind(chave, String(ups.length)));
  await db.batch(ups);
}

// ---------- limpeza dos PDFs (economiza espaço no banco) ----------
const DIAS_LIMPEZA = 12, ENCERRADOS = ['concluido', 'recusado', 'cancelado'];
const limpezaLigada = async (db) => ((await db.prepare("SELECT valor FROM config WHERE chave='limpeza_pdf'").first()) || { valor: '1' }).valor !== '0';
// apaga só o arquivo: o anexo continua listado (nome, tamanho, leitura do espelho) e o pedido fica inteiro
async function limparPdfs(db, como, forcar) {
  if (!forcar && !(await limpezaLigada(db))) return { n: 0, bytes: 0 };
  const alvo = (await db.prepare(`SELECT a.id, a.solicitacao_id, a.tipo, a.tamanho FROM anexos a JOIN solicitacoes s ON s.id=a.solicitacao_id
    WHERE a.removido_em IS NULL AND s.status IN (${ENCERRADOS.map(() => '?').join(',')}) AND s.atualizado_em <= datetime('now', ?)`).bind(...ENCERRADOS, `-${DIAS_LIMPEZA} days`).all()).results;
  const bytes = alvo.reduce((t, a) => t + (a.tamanho || 0), 0);
  for (let i = 0; i < alvo.length; i += 40) {
    const parte = alvo.slice(i, i + 40);
    await db.batch(parte.flatMap((a) => [
      db.prepare("UPDATE anexos SET dados=X'', removido_em=datetime('now') WHERE id=?").bind(a.id),
      historico(db, a.solicitacao_id, 'Sistema', a.tipo === 'modelo' ? 'PDF do modelo removido pela limpeza' : a.tipo === 'nota_fiscal' ? 'PDF da nota fiscal removido pela limpeza' : 'PDF do espelho removido pela limpeza', `Limpeza ${como}: pedido encerrado há mais de ${DIAS_LIMPEZA} dias. Os dados do pedido continuam.`),
    ]));
  }
  await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('limpeza_ultima', ?)").bind(JSON.stringify({ quando: new Date().toISOString().slice(0, 19).replace('T', ' '), n: alvo.length, bytes, como })).run();
  return { n: alvo.length, bytes };
}

// ---------- adiantamento Onfly ----------
// semanas começam na segunda; o técnico pede a semana seguinte até a quarta (horário de Brasília)
const BR_MS = 3 * 3600e3;
const hojeBR = (agora = Date.now()) => new Date(agora - BR_MS).toISOString().slice(0, 10);
const somaDias = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function semanaAlvo(agora = Date.now()) {
  const d = new Date(agora - BR_MS), dow = (d.getUTCDay() + 6) % 7; // 0 = segunda
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow + 7)).toISOString().slice(0, 10);
}
const prazoSemana = (semana) => somaDias(semana, -5); // quarta da semana anterior
const segundaValida = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') && new Date(x + 'T00:00:00Z').getUTCDay() === 1;
function dinheiro(v, rot) {
  let n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(/\s|R\$/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  if (String(v ?? '').trim() === '') n = 0;
  if (!Number.isFinite(n) || n < 0 || n > 100000) falha(`Valor inválido em ${rot}.`);
  return Math.round(n * 100) / 100;
}
const valorFinal = (a) => (a.dir_valor != null ? a.dir_valor : a.sup_valor != null ? a.sup_valor : a.total);
const NAO_MOTIVOS = { ferias: 'Férias', atestado: 'Atestado', folga: 'Folga', outro: 'Outro' };
// férias/atestado com período: marca "não vai precisar" em cada semana inteira (segunda a sexta) dentro do período,
// a partir da semana "desde". Semana em que trabalha algum dia fica para o técnico pedir normalmente.
const MOT_PERIODO = ['ferias', 'atestado'];
const dataOk = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') && !Number.isNaN(Date.parse(x + 'T00:00:00Z'));
const dmy = (x) => x.split('-').reverse().join('/');
function semanasDoPeriodo(ini, fim, desde) {
  if (!dataOk(ini) || !dataOk(fim)) falha('Informe o início e o fim do período.');
  if (fim < ini) falha('O fim do período vem antes do início.');
  if ((Date.parse(fim) - Date.parse(ini)) / 864e5 + 1 > 45) falha('O período passa de 45 dias. Marque até 45 dias de uma vez.');
  const out = [];
  for (let s = desde; s <= fim; s = somaDias(s, 7)) if (s >= ini && somaDias(s, 4) <= fim) out.push(s);
  if (!out.length) falha(`Esse período não cobre nenhuma semana inteira (segunda a sexta) a partir da semana de ${dmy(desde).slice(0, 5)}. Na semana em que trabalhar algum dia, peça o adiantamento normalmente.`);
  return out;
}
// grava "não vai precisar" nas semanas; pula as que já têm pedido em andamento
async function gravarNaoPrecisa(db, tecId, semanas, mot, t, quem, acaoHist, liberados) {
  const marcadas = [], puladas = [];
  for (const semana of semanas) {
    const ja = await db.prepare('SELECT * FROM adiant WHERE tecnico_id=? AND semana=?').bind(tecId, semana).first();
    if (ja && !liberados.includes(ja.status)) { puladas.push(semana); continue; }
    if (ja) await db.prepare("UPDATE adiant SET status='nao_precisa', nao_motivo=?, nao_txt=?, dev_obs=NULL, atualizado_em=datetime('now') WHERE id=?").bind(mot, t || null, ja.id).run();
    else await db.prepare("INSERT INTO adiant (tecnico_id, semana, status, nao_motivo, nao_txt) VALUES (?,?, 'nao_precisa', ?, ?)").bind(tecId, semana, mot, t || null).run();
    const id = ja ? ja.id : (await db.prepare('SELECT id FROM adiant WHERE tecnico_id=? AND semana=?').bind(tecId, semana).first()).id;
    await histAdiant(db, id, quem, acaoHist, NAO_MOTIVOS[mot] + (t ? ' — ' + t : '')).run();
    marcadas.push(semana);
  }
  return { marcadas, puladas };
}
const lerAdiant = (a) => (a ? { ...a, cidades: lerJson(a.cidades) || [], outros_cli: lerJson(a.outros_cli), rota: lerJson(a.rota), valor_final: a.status === 'nao_precisa' ? 0 : valorFinal(a) } : null);
// cliente informado no "Outros" e no complemento: {cod, nome} da base de clientes, ou só o nome (sem cadastro)
function lerCliente(c, rot) {
  const nome = txt(c && c.nome, 120), cod = txt(c && c.cod, 20).replace(/\D/g, '');
  if (!nome) falha(`Informe o cliente ${rot}.`);
  return { cod: cod || null, nome };
}
const KM_POR_LITRO = 9; // média pedida pelo Neidson para estimar o combustível
const MARGEM_COMB = 0.15; // margem de 15% sobre o combustível calculado (valor sugerido)
const combSugerido = (km, preco) => Math.round((km / KM_POR_LITRO) * preco * (1 + MARGEM_COMB) * 100) / 100;
// endereços novos da HeiGIT (o api.openrouteservice.org foi desligado em nov/2026); a mesma chave vale nos dois
const ORS = 'https://api.heigit.org/openrouteservice', PELIAS = 'https://api.heigit.org/pelias/v1';
async function orsResp(r) {
  if (r.status === 401 || r.status === 403) falha('A chave do serviço de mapas está inválida. Fale com o administrador.');
  if (r.status === 429) falha('O serviço de mapas atingiu o limite de hoje. Tente mais tarde ou preencha o combustível explicando o valor.');
  let d = null; try { d = await r.json(); } catch {}
  if (!r.ok) falha((d && d.error && (d.error.message || d.error)) ? 'Não consegui calcular a rota: ' + String(d.error.message || d.error).slice(0, 140) : 'O serviço de mapas não respondeu. Tente de novo.');
  return d;
}
const orsGet = async (env, cam, q) => orsResp(await fetch(`${PELIAS}${cam}?${new URLSearchParams({ api_key: env.ORS_KEY, ...q })}`, { headers: { authorization: env.ORS_KEY } }));
const orsPost = async (env, cam, corpo) => orsResp(await fetch(ORS + cam, { method: 'POST', headers: { authorization: env.ORS_KEY, 'content-type': 'application/json', accept: 'application/json, application/geo+json' }, body: JSON.stringify(corpo) }));
// coordenadas da cidade ("Londrina - PR"): guardadas no banco depois da primeira busca
async function coordCidade(env, nome) {
  const db = env.DB, chave = 'geo:' + nome.toUpperCase().replace(/\s+/g, ' ').trim();
  const c = await db.prepare('SELECT valor FROM config WHERE chave=?').bind(chave).first();
  if (c) return JSON.parse(c.valor);
  const m2 = nome.match(/^(.*?)\s*(?:-|\(|\/|,)\s*([A-Za-z]{2})\)?\s*$/);
  const texto = m2 ? `${m2[1].trim()}, ${m2[2].toUpperCase()}, Brasil` : `${nome}, Brasil`;
  const r = await orsGet(env, '/search', { text: texto, 'boundary.country': 'BR', layers: 'locality,localadmin,county', size: 1 });
  const f = r.features && r.features[0];
  const v = f ? { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] } : { lat: null, lng: null };
  if (f) await db.prepare('INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)').bind(chave, JSON.stringify(v)).run();
  return v;
}
// melhor ordem para visitar as cidades (índices 1..n) saindo de 0 e voltando a 0: exata até 8 cidades, depois vizinho mais próximo + 2-opt
function melhorOrdem(D) {
  const n = D.length - 1, idx = Array.from({ length: n }, (_, i) => i + 1);
  const custo = (o) => o.reduce((t, v, i) => t + D[i ? o[i - 1] : 0][v], 0) + D[o[o.length - 1]][0];
  if (n <= 8) {
    let melhor = idx.slice(), mc = custo(melhor);
    const perm = (a, k) => { if (k === a.length) { const c = custo(a); if (c < mc) { mc = c; melhor = a.slice(); } return; } for (let i = k; i < a.length; i++) { [a[k], a[i]] = [a[i], a[k]]; perm(a, k + 1); [a[k], a[i]] = [a[i], a[k]]; } };
    perm(idx.slice(), 0); return melhor;
  }
  const o = [], livre = new Set(idx); let at = 0;
  while (livre.size) { let b = null; for (const v of livre) if (b == null || D[at][v] < D[at][b]) b = v; o.push(b); livre.delete(b); at = b; }
  for (let mudou = true; mudou;) { mudou = false; for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) { const t = o.slice(0, i).concat(o.slice(i, j + 1).reverse(), o.slice(j + 1)); if (custo(t) + 1e-9 < custo(o)) { o.splice(0, n, ...t); mudou = true; } } }
  return o;
}
// reduz a linha da rota para no máximo N pontos (para guardar no banco e desenhar o mapa)
function simplificar(pts, max) {
  if (pts.length <= max) return pts.map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);
  const passo = (pts.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => pts[Math.round(i * passo)]).map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);
}
// complemento: pedido extra depois do adiantamento aprovado; só o Neidson aprova (não passa pelo supervisor)
const valorComp = (c) => (c.status === 'aprovado' ? c.dir_valor ?? c.total : 0);
const lerComp = (c) => ({ ...c, cliente: lerJson(c.cliente), valor_final: c.dir_valor ?? c.total });
const podeComplemento = (a) => a && a.status === 'aprovado' && a.semana >= somaDias(semanaAlvo(), -7); // semana em andamento ou a próxima
async function compsDe(db, adiantIds) {
  if (!adiantIds.length) return [];
  return (await db.prepare(`SELECT * FROM adiant_comp WHERE adiant_id IN (${adiantIds.map(() => '?').join(',')}) ORDER BY id`).bind(...adiantIds).all()).results.map(lerComp);
}
const histAdiant = (db, id, quem, acao, detalhe = '') => db.prepare('INSERT INTO adiant_hist (adiant_id, quem, acao, detalhe) VALUES (?,?,?,?)').bind(id, quem, acao, detalhe || null);
const ehNeidson = (user) => user && user.papel === 'diretor' && user.quem === 'Neidson';
const brl = (n) => 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
// supervisor dos técnicos (Wesley): fica gravado como 'equipe' + diretor_de='supervisor' (a tabela antiga só aceita admin/equipe/diretor)
const papelDe = (u) => (u.papel === 'equipe' && u.diretor_de === 'supervisor' ? 'supervisor' : u.papel);
function nomeDeQuem(user) {
  if (user.papel !== 'diretor') return user.nome;
  if (!QUEM_DIRETOR.includes(user.quem)) falha('Escolha quem está acessando (Spini ou Neidson) antes de continuar.', 409);
  return user.quem;
}

// ---------- rotas ----------
async function rota(req, env, partes) {
  const db = env.DB;
  const m = req.method;
  const ehArquivo = /application\/pdf|octet-stream/.test(req.headers.get('content-type') || '');
  const corpo = m === 'POST' && !ehArquivo ? await req.json().catch(() => ({})) : {};
  const url = new URL(req.url);
  let user = await lerToken(env, req);
  const [r0, r1, r2] = partes;
  await garantirEsquema(db);
  // usuário do painel excluído ou desativado perde o acesso na hora, mesmo com o login ainda aberto
  // acesso Diretor (senha única, sem usuário): vale enquanto a senha não for trocada
  // diretoria: só vale o login individual conferido no Monitorados (a senha única da diretoria foi desativada)
  if (user && user.t === 'usr' && user.papel === 'diretor' && user.id === 0) {
    if (user.v !== 'mon' || !QUEM_DIRETOR.includes(user.quem)) user = null;
  } else if (user && user.t === 'usr') {
    const ok = await db.prepare('SELECT papel, login, diretor_de FROM usuarios WHERE id=? AND ativo=1').bind(user.id).first();
    if (!ok) user = null;
    else { user.papel = papelDe(ok); user.login = ok.login; user.supremo = ok.login === ADMIN_SUPREMO; delete user.quem; } // cargo trocado vale na hora
  }
  // supervisor que entrou pelo login de técnico: vale enquanto ele continuar ativo e marcado como supervisor
  if (user && user.t === 'sup') {
    const ok = await db.prepare('SELECT 1 FROM tecnicos WHERE id=? AND ativo=1 AND eh_supervisor=1').bind(user.id).first();
    if (!ok) user = null; else user.papel = 'supervisor';
  }
  // técnico excluído ou desativado também perde o acesso na hora
  if (user && user.t === 'tec') {
    const ok = await db.prepare('SELECT 1 FROM tecnicos WHERE id=? AND ativo=1').bind(user.id).first();
    if (!ok) user = null;
  }

  // --- configuração inicial ---
  if (r0 === 'status' && m === 'GET') {
    const u = await db.prepare('SELECT COUNT(*) n FROM usuarios').first();
    return json({ precisaSetup: u.n === 0, status: STATUS });
  }
  if (r0 === 'setup' && m === 'POST') {
    const u = await db.prepare('SELECT COUNT(*) n FROM usuarios').first();
    if (u.n > 0) falha('O sistema já foi configurado.', 403);
    const login = txt(corpo.login, 40).toLowerCase(), nome = txt(corpo.nome, 80), senha = String(corpo.senha || '');
    if (!login || !nome || senha.length < 6) falha('Preencha login, nome e uma senha com pelo menos 6 caracteres.');
    const { hash, salt } = await hashSenha(senha);
    await db.prepare("INSERT INTO usuarios (login,nome,papel,senha_hash,senha_salt) VALUES (?,?,'admin',?,?)").bind(login, nome, hash, salt).run();
    return json({ ok: true });
  }

  // --- logins ---
  if (r0 === 'tecnicos-login' && m === 'GET') {
    const r = await db.prepare('SELECT id, nome, papel FROM tecnicos WHERE ativo=1 AND pin_hash IS NOT NULL ORDER BY nome').all();
    return json(r.results);
  }
  if (r0 === 'login' && r1 === 'tecnico' && m === 'POST') {
    const id = parseInt(corpo.id, 10), pin = String(corpo.senha ?? corpo.pin ?? '');
    const chave = 'tec:' + id;
    if (!id || !pin) falha('Escolha seu nome e digite a sua senha.');
    if (await bloqueado(db, chave)) falha('Muitas tentativas erradas. Aguarde 15 minutos ou peça uma nova senha à equipe.', 429);
    const t = await db.prepare('SELECT * FROM tecnicos WHERE id=? AND ativo=1').bind(id).first();
    if (!t || !t.pin_hash || !igual((await hashSenha(pin, t.pin_salt)).hash, t.pin_hash)) {
      await registrarFalha(db, chave);
      falha('Senha incorreta.', 401);
    }
    await limparFalhas(db, chave);
    const token = await criarToken(env, { t: 'tec', id: t.id, cod: t.cod, nome: t.nome }, 24 * 60);
    return json({ token, usuario: { id: t.id, cod: t.cod, nome: t.nome, gm: t.gm, diretor: t.diretor, papel: t.papel || 'Técnico' } });
  }
  if (r0 === 'login' && r1 === 'painel' && m === 'POST') {
    const login = txt(corpo.login, 40).toLowerCase(), senha = String(corpo.senha || '');
    const chave = 'usr:' + login;
    if (await bloqueado(db, chave)) falha('Muitas tentativas erradas. Aguarde 15 minutos.', 429);
    const quemDir = QUEM_DIRETOR.find((q) => q.toLowerCase() === login);
    if (quemDir) { // diretoria: login e senha do Monitorados (neidson / spini)
      if (!senha || !(await conferirMonitorados(env, login, senha))) { await registrarFalha(db, chave); falha('Login ou senha incorretos.', 401); }
      await limparFalhas(db, chave);
      const dados = { t: 'usr', id: 0, nome: 'Diretoria', papel: 'diretor', quem: quemDir, v: 'mon' };
      return json({ token: await criarToken(env, dados, 12), usuario: dados });
    }
    const u = await db.prepare('SELECT * FROM usuarios WHERE login=? AND ativo=1').bind(login).first();
    if (!u || !igual((await hashSenha(senha, u.senha_salt)).hash, u.senha_hash)) {
      await registrarFalha(db, chave);
      falha('Login ou senha incorretos.', 401);
    }
    if (u.papel === 'diretor') falha('A diretoria entra com o login e a senha do Monitorados (neidson ou spini).', 403);
    await limparFalhas(db, chave);
    const dados = { t: 'usr', id: u.id, nome: u.nome, papel: papelDe(u), diretor_de: u.diretor_de };
    return json({ token: await criarToken(env, dados, 12), usuario: dados });
  }
  // ---- login único do app Painel Start: um usuário e senha para tudo ----
  // equipe/admin: login das Solicitações; diretoria: neidson/spini + senha do Monitorados;
  // técnico: usuário e senha do Monitorados (conferidos lá), ligado ao cadastro do técnico pelo nome ou pelo campo "usuário"
  if (r0 === 'login' && r1 === 'app' && m === 'POST') {
    const usuario = txt(corpo.usuario, 60).toLowerCase(), senha = String(corpo.senha || '');
    if (!usuario || !senha) falha('Digite o usuário e a senha.');
    const chave = 'app:' + usuario;
    if (await bloqueado(db, chave)) falha('Muitas tentativas erradas. Aguarde 15 minutos.', 429);
    const HORAS_APP = 7 * 24;
    const errado = async (msg) => { await registrarFalha(db, chave); falha(msg || 'Usuário ou senha incorretos.', 401); };
    // 1) equipe e administradores
    const u = await db.prepare("SELECT * FROM usuarios WHERE login=? AND ativo=1 AND papel<>'diretor'").bind(usuario).first();
    if (u) {
      if (!igual((await hashSenha(senha, u.senha_salt)).hash, u.senha_hash)) await errado();
      await limparFalhas(db, chave);
      const dados = { t: 'usr', id: u.id, nome: u.nome, papel: papelDe(u), diretor_de: u.diretor_de };
      return json({ tipo: 'painel', token: await criarToken(env, dados, HORAS_APP), usuario: dados });
    }
    // 2) diretoria
    const quem = QUEM_DIRETOR.find((q) => q.toLowerCase() === usuario);
    if (quem) {
      if (!(await conferirMonitorados(env, usuario, senha))) await errado();
      await limparFalhas(db, chave);
      const dados = { t: 'usr', id: 0, nome: 'Diretoria', papel: 'diretor', quem, v: 'mon' };
      return json({ tipo: 'painel', token: await criarToken(env, dados, HORAS_APP), usuario: dados });
    }
    // 3) técnico: confere no Monitorados
    const mo = await conferirMonitorados(env, usuario, senha);
    if (!mo) {
      // técnico sem Monitorados: entra com o "usuário de login" do cadastro e a senha das Solicitações (só nas Solicitações)
      const ts = await db.prepare('SELECT * FROM tecnicos WHERE usuario=? AND ativo=1').bind(usuario).first();
      if (!ts || !ts.pin_hash || !igual((await hashSenha(senha, ts.pin_salt)).hash, ts.pin_hash)) await errado();
      await limparFalhas(db, chave);
      await db.prepare("UPDATE tecnicos SET app_login_em=datetime('now'), app_via='sol' WHERE id=?").bind(ts.id).run();
      const tk = await criarToken(env, { t: 'tec', id: ts.id, cod: ts.cod, nome: ts.nome }, HORAS_APP);
      return json({ tipo: 'tecnico', so_solicitacoes: true, token: tk, usuario: { id: ts.id, cod: ts.cod, nome: ts.nome, gm: ts.gm, diretor: ts.diretor, papel: ts.papel || 'Técnico' } });
    }
    await limparFalhas(db, chave);
    let t = await db.prepare('SELECT * FROM tecnicos WHERE usuario=? AND ativo=1').bind(usuario).first();
    if (!t) {
      const alvo = normNome(mo.tecnico_nome || mo.nome);
      const ativos = (await db.prepare('SELECT * FROM tecnicos WHERE ativo=1 AND usuario IS NULL').all()).results;
      let ach = ativos.filter((x) => normNome(x.nome) === alvo);
      if (!ach.length) ach = ativos.filter((x) => { const n = normNome(x.nome); return n && alvo && (n.startsWith(alvo + ' ') || alvo.startsWith(n + ' ')); });
      if (ach.length === 1) { t = ach[0]; await db.prepare('UPDATE tecnicos SET usuario=? WHERE id=?').bind(usuario, t.id).run(); }
    }
    if (!t) falha(`Usuário e senha certos, mas o usuário "${usuario}" ainda não está ligado ao seu cadastro nas Solicitações. Peça para a equipe Institucional ligar (Técnicos > seu nome > Usuário do Monitorados).`, 404);
    await db.prepare("UPDATE tecnicos SET app_login_em=datetime('now'), app_via='mon' WHERE id=?").bind(t.id).run();
    const token = await criarToken(env, { t: 'tec', id: t.id, cod: t.cod, nome: t.nome }, HORAS_APP);
    return json({ tipo: 'tecnico', token, usuario: { id: t.id, cod: t.cod, nome: t.nome, gm: t.gm, diretor: t.diretor, papel: t.papel || 'Técnico' } });
  }
  // aba Diretoria do login: só a senha única (definida pelos administradores em Usuários)
  if (r0 === 'login' && r1 === 'visao' && m === 'POST') {
    falha('A senha única da diretoria foi desativada. Entre com o seu login e senha do Monitorados (neidson ou spini).', 410);
    const senha = String(corpo.senha || ''), chave = 'visao';
    if (await bloqueado(db, chave)) falha('Muitas tentativas erradas. Aguarde 15 minutos.', 429);
    const c = Object.fromEntries((await db.prepare("SELECT chave, valor FROM config WHERE chave IN ('visao_hash','visao_salt','visao_versao')").all()).results.map((x) => [x.chave, x.valor]));
    if (!c.visao_hash) falha('A senha da diretoria ainda não foi definida. Peça ao administrador.', 403);
    if (!igual((await hashSenha(senha, c.visao_salt)).hash, c.visao_hash)) { await registrarFalha(db, chave); falha('Senha incorreta.', 401); }
    await limparFalhas(db, chave);
    const dados = { t: 'usr', id: 0, nome: 'Diretoria', papel: 'diretor', v: c.visao_versao };
    return json({ token: await criarToken(env, dados, 12), usuario: dados });
  }
  if (r0 === 'config' && r1 === 'visao' && m === 'GET') {
    exigir(user, 'admin');
    const c = await db.prepare("SELECT valor FROM config WHERE chave='visao_em'").first();
    return json({ definida: !!c, em: c ? c.valor : null });
  }
  if (r0 === 'config' && r1 === 'visao' && m === 'POST') {
    exigir(user, 'admin');
    const senha = String(corpo.senha || '');
    if (senha.length < 6) falha('A senha da diretoria precisa ter pelo menos 6 caracteres.');
    const { hash, salt } = await hashSenha(senha);
    await db.batch([
      db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('visao_hash', ?)").bind(hash),
      db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('visao_salt', ?)").bind(salt),
      db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('visao_versao', ?)").bind(String(Date.now())), // quem entrou com a senha antiga sai
      db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('visao_em', datetime('now'))"),
    ]);
    return json({ ok: true });
  }
  if (r0 === 'me' && m === 'GET') {
    exigir(user);
    if (user.t === 'tec') { // devolve o código atualizado (pode ter sido cadastrado depois)
      const t = await db.prepare('SELECT id, cod, nome, papel FROM tecnicos WHERE id=? AND ativo=1').bind(user.id).first();
      if (!t) falha('Acesso desativado. Fale com a equipe.', 401);
      return json({ usuario: { ...user, cod: t.cod, nome: t.nome, papel: t.papel || 'Técnico' } });
    }
    return json({ usuario: user });
  }

  // acesso Diretor: depois da senha, a pessoa escolhe quem é (vale para as aprovações e comentários)
  if (r0 === 'visao' && r1 === 'quem' && m === 'POST') {
    exigir(user, 'diretor');
    falha('Cada diretor entra com o próprio login do Monitorados: não dá mais para trocar quem está acessando.', 410);
    const quem = QUEM_DIRETOR.find((q) => q === corpo.quem);
    if (!quem) falha('Escolha Spini ou Neidson.');
    const dados = { t: 'usr', id: user.id, nome: user.nome, papel: 'diretor', quem, v: user.v };
    return json({ token: await criarToken(env, dados, 12), usuario: dados });
  }
  // técnico marcado como supervisor: abre o painel do supervisor com o mesmo login (sem outra senha)
  if (r0 === 'login' && r1 === 'supervisor' && m === 'POST') {
    exigir(user, 'tecnico');
    const t = await db.prepare('SELECT id, nome FROM tecnicos WHERE id=? AND ativo=1 AND eh_supervisor=1').bind(user.id).first();
    if (!t) falha('Você não está marcado como supervisor.', 403);
    const dados = { t: 'sup', id: t.id, nome: t.nome, papel: 'supervisor' };
    return json({ token: await criarToken(env, dados, 12), usuario: dados });
  }
  // --- técnico: trocar PIN e clientes recentes ---
  if (r0 === 'tecnico' && r1 === 'pin' && m === 'POST') {
    exigir(user, 'tecnico');
    const t = await db.prepare('SELECT * FROM tecnicos WHERE id=?').bind(user.id).first();
    if (!igual((await hashSenha(String(corpo.pinAtual || ''), t.pin_salt)).hash, t.pin_hash)) falha('Senha atual incorreta.');
    if (!pinValido(corpo.pinNovo)) falha('A nova senha precisa ter pelo menos 4 caracteres (sem espaço no começo ou no fim).');
    const { hash, salt } = await hashSenha(String(corpo.pinNovo));
    await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=? WHERE id=?').bind(hash, salt, user.id).run();
    return json({ ok: true });
  }
  // --- base de clientes (só para quem fez login) ---
  if (r0 === 'clientes' && !r1 && m === 'GET') {
    exigir(user);
    const v = await db.prepare("SELECT valor FROM config WHERE chave='clientes_versao'").first();
    if (url.searchParams.get('so') === 'versao') return json({ versao: v ? v.valor : '' });
    if (url.searchParams.get('so') === 'extra')
      return json({ extra: (await db.prepare('SELECT cod, nome FROM clientes_extra ORDER BY nome').all()).results.map((x) => [x.cod, x.nome]) });
    const partes = (await db.prepare('SELECT dados FROM clientes_base ORDER BY parte').all()).results;
    const extra = (await db.prepare('SELECT cod, nome FROM clientes_extra ORDER BY nome').all()).results.map((x) => [x.cod, x.nome]);
    // monta o JSON juntando os pedaços já prontos (sem reprocessar 30 mil clientes a cada acesso)
    const base = partes.map((x) => x.dados.trim().replace(/^\[|\]$/g, '')).filter(Boolean).join(',');
    const corpoTxt = `{"versao":${JSON.stringify(v ? v.valor : '')},"base":[${base}],"extra":${JSON.stringify(extra)}}`;
    return new Response(corpoTxt, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
  // a equipe envia a base nova em pedaços: {parte, total, dados: "[[cod,\"NOME\"],...]", qtd}
  if (r0 === 'clientes' && r1 === 'base' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const parte = parseInt(corpo.parte, 10), total = parseInt(corpo.total, 10), dados = String(corpo.dados || '');
    if (!(parte >= 0) || !(total >= 1) || parte >= total || total > 20) falha('Envio inválido.');
    if (dados.length > 1500000) falha('Pedaço grande demais.');
    let lista; try { lista = JSON.parse(dados); } catch { falha('Arquivo de clientes inválido.'); }
    if (!Array.isArray(lista) || lista.some((x) => !Array.isArray(x) || !x[0] || !x[1])) falha('Arquivo de clientes inválido.');
    if (parte === 0) await db.prepare('DELETE FROM clientes_base').run();
    await db.prepare('INSERT OR REPLACE INTO clientes_base (parte, dados) VALUES (?,?)').bind(parte, dados).run();
    if (parte === total - 1) {
      await db.prepare('DELETE FROM clientes_base WHERE parte >= ?').bind(total).run();
      await db.batch([
        db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('clientes_versao', ?)").bind(String(Date.now())),
        db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('clientes_qtd', ?)").bind(String(parseInt(corpo.qtd, 10) || 0)),
        db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('clientes_em', datetime('now'))"),
      ]);
      // quem entrou na base nova sai da lista de clientes digitados
      if (Array.isArray(corpo.cods_extra_na_base) && corpo.cods_extra_na_base.length)
        await db.batch(corpo.cods_extra_na_base.slice(0, 2000).map((c) => db.prepare('DELETE FROM clientes_extra WHERE cod=?').bind(String(c))));
    }
    return json({ ok: true });
  }
  if (r0 === 'clientes' && r1 === 'info' && m === 'GET') {
    exigir(user, 'equipe', 'admin', 'diretor');
    const c = Object.fromEntries((await db.prepare("SELECT chave, valor FROM config WHERE chave LIKE 'clientes_%'").all()).results.map((x) => [x.chave, x.valor]));
    const n = await db.prepare('SELECT COUNT(*) n FROM clientes_extra').first();
    return json({ qtd: +(c.clientes_qtd || 0), em: c.clientes_em || null, extra: n.n });
  }
  // carteira de clientes: o técnico recebe só a dele; equipe/admin recebem todas (lançamento em nome do técnico)
  if (r0 === 'carteira' && m === 'GET') {
    const papel = exigir(user);
    if (papel !== 'tecnico') { exigir(user, 'equipe', 'admin'); return json(CARTEIRAS); }
    const n = nomeNorm(user.nome);
    const k = Object.keys(CARTEIRAS).find((x) => x === n || x.startsWith(n) || n.startsWith(x));
    return json(k ? { [k]: CARTEIRAS[k] } : {});
  }
  // ---------- Administração (só administradores) ----------
  if (r0 === 'admin' && r1 === 'resumo' && m === 'GET') {
    exigir(user, 'admin');
    const r = await db.prepare("SELECT COUNT(*) n FROM tecnicos WHERE ativo=1 AND COALESCE(papel,'')<>'GM' AND (usuario IS NULL OR usuario='')").first();
    return json({ logins_pend: r.n });
  }
  if (r0 === 'admin' && r1 === 'banco' && m === 'GET') {
    exigir(user, 'admin');
    const [pd, rm, ns, nt, cfg] = await db.batch([
      db.prepare('SELECT COUNT(*) n, COALESCE(SUM(tamanho),0) b FROM anexos WHERE removido_em IS NULL'),
      db.prepare('SELECT COUNT(*) n, COALESCE(SUM(tamanho),0) b FROM anexos WHERE removido_em IS NOT NULL'),
      db.prepare('SELECT COUNT(*) n FROM solicitacoes'),
      db.prepare('SELECT COUNT(*) n FROM tecnicos'),
      db.prepare("SELECT chave, valor FROM config WHERE chave IN ('limpeza_pdf','limpeza_ultima')"),
    ]);
    // tamanho do banco: o D1 informa em cada consulta (meta.size_after); fora do Cloudflare tenta pelo SQLite
    let tamanho = pd.meta && pd.meta.size_after;
    if (!tamanho) { try { const a = await db.prepare('PRAGMA page_count').first(), b = await db.prepare('PRAGMA page_size').first(); tamanho = Object.values(a)[0] * Object.values(b)[0]; } catch (e) { tamanho = null; } }
    const c = Object.fromEntries(cfg.results.map((x) => [x.chave, x.valor]));
    const prox = (await db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(a.tamanho),0) b FROM anexos a JOIN solicitacoes s ON s.id=a.solicitacao_id
      WHERE a.removido_em IS NULL AND s.status IN (${ENCERRADOS.map(() => '?').join(',')}) AND s.atualizado_em <= datetime('now', ?)`).bind(...ENCERRADOS, `-${DIAS_LIMPEZA} days`).first());
    return json({ tamanho, limite: 500 * 1024 * 1024, pdfs: { n: pd.results[0].n, bytes: pd.results[0].b }, removidos: { n: rm.results[0].n, bytes: rm.results[0].b },
      pedidos: ns.results[0].n, tecnicos: nt.results[0].n, limpeza: { ativo: c.limpeza_pdf !== '0', dias: DIAS_LIMPEZA, ultima: lerJson(c.limpeza_ultima), prontos: prox } });
  }
  // backup: um Excel com uma aba por tabela (sem senhas, sem chaves e sem o arquivo dos PDFs)
  if (r0 === 'admin' && r1 === 'backup' && m === 'GET') {
    exigir(user, 'admin');
    const TABELAS = [['solicitacoes', 'Pedidos'], ['sol_clientes', 'Clientes dos pedidos'], ['sol_itens', 'Itens dos pedidos'], ['historico', 'Histórico dos pedidos'], ['avisos', 'Comentários e avisos'],
      ['anexos', 'PDFs (só dados)'], ['tecnicos', 'Técnicos e GMs'], ['usuarios', 'Usuários'], ['adiant', 'Adiantamentos'], ['adiant_comp', 'Complementos'], ['adiant_hist', 'Histórico adiantamentos'],
      ['estoque_itens', 'Estoque - itens'], ['estoque_movs', 'Estoque - movimentos'], ['estoque_reservas', 'Estoque - reservas'], ['clientes_novos', 'Clientes novos'], ['clientes_extra', 'Clientes extras']];
    const FORA = new Set(['pin_hash', 'pin_salt', 'senha_hash', 'senha_salt', 'dados', 'p256dh', 'auth', 'endpoint']);
    const abas = [];
    for (const [tab, nome] of TABELAS) {
      let cols; try { cols = (await db.prepare(`PRAGMA table_info(${tab})`).all()).results.map((c) => c.name).filter((c) => !FORA.has(c)); } catch (e) { continue; }
      if (!cols.length) continue;
      const linhas = (await db.prepare(`SELECT ${cols.map((c) => '"' + c + '"').join(', ')} FROM ${tab} ORDER BY 1`).all()).results;
      abas.push({ nome, cols: cols.map((c) => [c, Math.min(45, Math.max(10, c.length + 2)), 't']),
        linhas: linhas.map((l, i) => ({ fundo: i % 2, v: cols.map((c) => (l[c] == null ? '' : typeof l[c] === 'number' ? l[c] : String(l[c]).slice(0, 32000))) })) });
    }
    abas.forEach((a) => a.cols.forEach((c, i) => { if (a.linhas.length && a.linhas.every((l) => l.v[i] === '' || typeof l.v[i] === 'number')) c[2] = 'n'; }));
    const hoje = hojeBR();
    return new Response(planilhaXlsxAbas(abas), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="backup_solicitacoes_${hoje}.xlsx"`, 'cache-control': 'no-store' } });
  }
  if (r0 === 'admin' && r1 === 'limpeza' && !r2 && m === 'POST') {
    exigir(user, 'admin');
    await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('limpeza_pdf', ?)").bind(corpo.ativo ? '1' : '0').run();
    return json({ ok: true, ativo: !!corpo.ativo });
  }
  if (r0 === 'admin' && r1 === 'limpeza' && r2 === 'agora' && m === 'POST') {
    exigir(user, 'admin');
    return json({ ok: true, ...(await limparPdfs(db, 'feita por ' + user.nome, true)) });
  }
  // avisos por e-mail: só o administrador liga/desliga e testa
  if (r0 === 'config' && r1 === 'email' && !r2 && m === 'GET') {
    exigir(user, 'admin');
    return json({ ativo: await emailLigado(env), chave: !!env.RESEND_API_KEY, para: env.EMAIL_PARA || EMAIL_PARA });
  }
  if (r0 === 'config' && r1 === 'email' && !r2 && m === 'POST') {
    exigir(user, 'admin');
    const ativo = corpo.ativo ? '1' : '0';
    await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('email_ativo', ?)").bind(ativo).run();
    return json({ ok: true, ativo: ativo === '1' });
  }
  if (r0 === 'config' && r1 === 'email' && r2 === 'teste' && m === 'POST') {
    exigir(user, 'admin');
    if (!env.RESEND_API_KEY) falha('Falta a chave RESEND_API_KEY no Cloudflare (veja o passo a passo).');
    const r = await avisarEmail(env, 'Teste de aviso · site de Solicitações', { etiqueta: 'Teste', cor: 'azul', titulo: 'Teste de aviso por e-mail', mensagens: [`E-mail de teste enviado por <b>${escH(user.nome)}</b>.`, 'Se chegou, os avisos estão funcionando.'] }, new URL(req.url).origin + '/painel.html', true);
    if (!r.ok) falha('O Resend não aceitou o envio: ' + String(r.erro || '').slice(0, 200));
    return json({ ok: true });
  }


  // ================= notificações no celular =================
  if (r0 === 'push' && r1 === 'chave' && m === 'GET') { exigir(user); return json({ chave: (await chavesVapid(db)).pub }); }
  if (r0 === 'push' && r1 === 'inscrever' && m === 'POST') {
    exigir(user);
    const sub = corpo.sub || {}, k = sub.keys || {};
    if (!/^https:\/\//.test(sub.endpoint || '') || !k.p256dh || !k.auth) falha('Inscrição inválida.');
    if (user.papel === 'diretor' && !user.quem) falha('Escolha quem está acessando antes de ativar as notificações.');
    await db.prepare(`INSERT INTO push_subs (endpoint, p256dh, auth, quem, aparelho) VALUES (?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, quem=excluded.quem, aparelho=excluded.aparelho`).bind(sub.endpoint, k.p256dh, k.auth, quemPush(user), txt(corpo.aparelho, 120) || null).run();
    return json({ ok: true });
  }
  if (r0 === 'push' && r1 === 'sair' && m === 'POST') { exigir(user); await db.prepare('DELETE FROM push_subs WHERE endpoint=?').bind(String(corpo.endpoint || '')).run(); return json({ ok: true }); }
  if (r0 === 'push' && r1 === 'teste' && m === 'POST') {
    exigir(user);
    const n = await notificar(env, 'teste', [quemPush(user)], { titulo: 'Notificações ativadas ✓', corpo: 'É assim que os avisos do site vão chegar no seu celular.', url: '/' });
    if (!n) falha('Este acesso ainda não ativou as notificações em nenhum aparelho.');
    return json({ ok: true, n });
  }
  if (r0 === 'config' && r1 === 'push' && m === 'GET') {
    exigir(user, 'admin');
    const subs = (await db.prepare("SELECT quem, COUNT(*) n FROM push_subs GROUP BY quem").all()).results;
    return json({ tipos: PUSH_TIPOS, ligados: await pushLigados(db), aparelhos: subs.reduce((a, x) => a + x.n, 0), pessoas: subs.length });
  }
  if (r0 === 'config' && r1 === 'push' && m === 'POST') {
    exigir(user, 'admin');
    const v = Object.fromEntries(Object.keys(PUSH_TIPOS).map((k) => [k, !!(corpo.ligados || {})[k]]));
    await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('push_tipos', ?)").bind(JSON.stringify(v)).run();
    return json({ ok: true, ligados: v });
  }
  // ================= adiantamento Onfly =================
  // municípios do Brasil (para sugerir a cidade com o estado): buscados uma vez no IBGE e guardados no banco
  if (r0 === 'cidades' && !r1 && m === 'GET') {
    exigir(user);
    let c = await db.prepare("SELECT valor FROM config WHERE chave='cidades_br'").first();
    if (!c) {
      try {
        const r = await fetch('https://servicodados.ibge.gov.br/api/v1/localidades/municipios', { headers: { accept: 'application/json' } });
        if (!r.ok) throw new Error('IBGE respondeu ' + r.status);
        const ufDe = (x) => (x.microrregiao && x.microrregiao.mesorregiao && x.microrregiao.mesorregiao.UF && x.microrregiao.mesorregiao.UF.sigla)
          || (x['regiao-imediata'] && x['regiao-imediata']['regiao-intermediaria'] && x['regiao-imediata']['regiao-intermediaria'].UF && x['regiao-imediata']['regiao-intermediaria'].UF.sigla) || x['UF-sigla'] || '';
        const lista = (await r.json()).map((x) => `${x.nome || x['municipio-nome']} - ${ufDe(x)}`).filter((x) => !/ - $/.test(x)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
        if (lista.length < 5000) throw new Error('lista incompleta (' + lista.length + ')');
        await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('cidades_br', ?)").bind(JSON.stringify(lista)).run();
        c = { valor: JSON.stringify(lista) };
      } catch (e) { return json({ cidades: [], erro: 'Não consegui buscar as cidades no IBGE agora: ' + String(e.message || e).slice(0, 120) }); }
    }
    return new Response(`{"cidades":${c.valor}}`, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=86400' } });
  }
  // administrador: carregar a lista de cidades à mão (se o IBGE estiver fora do ar) ou apagar para buscar de novo
  if (r0 === 'cidades' && !r1 && m === 'POST') {
    exigir(user, 'admin');
    const lista = (Array.isArray(corpo.lista) ? corpo.lista : []).map((x) => txt(x, 80)).filter((x) => / - [A-Z]{2}$/.test(x));
    if (!lista.length) { await db.prepare("DELETE FROM config WHERE chave='cidades_br'").run(); return json({ ok: true, n: 0 }); }
    await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('cidades_br', ?)").bind(JSON.stringify(lista)).run();
    return json({ ok: true, n: lista.length });
  }
  // técnico: a semana que ele precisa pedir agora, o pedido dela, as últimas semanas e as cidades que ele já usou
  if (r0 === 'adiant' && r1 === 'meu' && !r2 && m === 'GET') {
    exigir(user, 'tecnico');
    const tec = await db.prepare('SELECT id, papel, eh_supervisor FROM tecnicos WHERE id=?').bind(user.id).first();
    const semana = semanaAlvo();
    const rows = (await db.prepare('SELECT * FROM adiant WHERE tecnico_id=? ORDER BY semana DESC LIMIT 40').bind(user.id).all()).results.map(lerAdiant);
    const ids = rows.map((r) => r.id);
    const hist = ids.length ? (await db.prepare(`SELECT * FROM adiant_hist WHERE adiant_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all()).results : [];
    const comps = await compsDe(db, ids);
    rows.forEach((r) => { r.hist = hist.filter((h) => h.adiant_id === r.id); r.comps = comps.filter((c) => c.adiant_id === r.id); r.pode_comp = podeComplemento(r); });
    const freq = new Map();
    rows.forEach((r, i) => r.cidades.forEach((c) => { const k = c.trim(); if (k) freq.set(k, (freq.get(k) || 0) + 1 + (rows.length - i) / 1000); }));
    const ultima = rows.find((r) => r.semana < semana && r.cidades.length);
    const pt = await db.prepare('SELECT cidade FROM tecnicos WHERE id=?').bind(user.id).first();
    const ultPreco = rows.find((r) => r.preco_litro > 0);
    return json({ semana, prazo: prazoSemana(semana), hoje: hojeBR(), fora: hojeBR() > prazoSemana(semana), gm: !tec || tec.papel === 'GM', direto: !!(tec && tec.eh_supervisor),
      rota_ativa: !!env.ORS_KEY, km_por_litro: KM_POR_LITRO, margem: MARGEM_COMB, cidade_cadastro: pt ? pt.cidade || '' : '', ultimo_preco: ultPreco ? ultPreco.preco_litro : null,
      atual: rows.find((r) => r.semana === semana) || null, semanas: rows.filter((r) => r.semana !== semana).slice(0, 12),
      cidades: [...freq].sort((x, y) => y[1] - x[1]).map((x) => x[0]).slice(0, 40), ultimas_cidades: ultima ? ultima.cidades : [] });
  }
  if (r0 === 'adiant' && r1 === 'meu' && (!r2 || r2 === 'nao') && m === 'POST') {
    exigir(user, 'tecnico');
    const tec = await db.prepare('SELECT * FROM tecnicos WHERE id=?').bind(user.id).first();
    if (!tec || tec.papel === 'GM') falha('O adiantamento é só para técnicos.');
    const semana = semanaAlvo(), quem = `Téc. ${tec.nome}`;
    // férias/atestado com período: várias semanas de uma vez (a que já tem pedido conferido fica como está)
    if (r2 === 'nao' && MOT_PERIODO.includes(corpo.motivo) && (corpo.inicio || corpo.fim)) {
      const mot = corpo.motivo, t = txt(corpo.texto, 200);
      const sems = semanasDoPeriodo(corpo.inicio, corpo.fim, semana);
      const tp = `${dmy(corpo.inicio)} a ${dmy(corpo.fim)}` + (t ? ' · ' + t : '');
      return json({ ok: true, ...(await gravarNaoPrecisa(db, tec.id, sems, mot, tp, quem, 'Não vai precisar', ['enviado', 'devolvido', 'nao_precisa'])) });
    }
    const ja = await db.prepare('SELECT * FROM adiant WHERE tecnico_id=? AND semana=?').bind(tec.id, semana).first();
    if (ja && !['enviado', 'devolvido', 'nao_precisa'].includes(ja.status)) falha('O adiantamento desta semana já foi conferido e não pode mais ser alterado. Fale com a equipe.');
    if (r2 === 'nao') {
      const mot = NAO_MOTIVOS[corpo.motivo] ? corpo.motivo : null, t = txt(corpo.texto, 200);
      if (!mot) falha('Escolha o motivo.');
      if (mot === 'outro' && !t) falha('Conte o motivo.');
      if (ja) await db.prepare("UPDATE adiant SET status='nao_precisa', nao_motivo=?, nao_txt=?, dev_obs=NULL, atualizado_em=datetime('now') WHERE id=?").bind(mot, t || null, ja.id).run();
      else await db.prepare("INSERT INTO adiant (tecnico_id, semana, status, nao_motivo, nao_txt) VALUES (?,?, 'nao_precisa', ?, ?)").bind(tec.id, semana, mot, t || null).run();
      const id = ja ? ja.id : (await db.prepare('SELECT id FROM adiant WHERE tecnico_id=? AND semana=?').bind(tec.id, semana).first()).id;
      await histAdiant(db, id, quem, 'Não vai precisar', NAO_MOTIVOS[mot] + (t ? ' — ' + t : '')).run();
      return json({ ok: true });
    }
    const cidades = (Array.isArray(corpo.cidades) ? corpo.cidades : []).map((c) => txt(c, 60)).filter(Boolean).filter((c, i, l) => l.findIndex((x) => x.toUpperCase() === c.toUpperCase()) === i).slice(0, 30);
    if (!cidades.length) falha('Escolha ou escreva as cidades da semana.');
    const alim = dinheiro(corpo.alim, 'Alimentação'), hotel = dinheiro(corpo.hotel, 'Hotel'), outros = dinheiro(corpo.outros, 'Outros'), comb = dinheiro(corpo.comb, 'Combustível');
    const just = txt(corpo.outros_just, 300);
    if (outros > 0 && !just) falha('Conte o motivo de "Outros".');
    const outrosCli = outros > 0 ? lerCliente(corpo.outros_cli, 'de "Outros" (para qual cliente é)') : null;
    // combustível: valor estimado pela rota (km ÷ 9 × preço do litro); se o técnico mudar o valor, precisa explicar
    const rota = corpo.rota && Number(corpo.rota.km) > 0 ? { km: Math.round(Number(corpo.rota.km) * 10) / 10, minutos: Math.round(Number(corpo.rota.minutos) || 0), partida: txt(corpo.rota.partida, 160),
      ordem: (Array.isArray(corpo.rota.ordem) ? corpo.rota.ordem : []).map((c) => txt(c, 60)).filter(Boolean).slice(0, 30),
      linha: Array.isArray(corpo.rota.linha) ? corpo.rota.linha.slice(0, 600).map((p) => [Math.round(Number(p[0]) * 1e5) / 1e5, Math.round(Number(p[1]) * 1e5) / 1e5]).filter((p) => isFinite(p[0]) && isFinite(p[1])) : [],
      pontos: Array.isArray(corpo.rota.pontos) ? corpo.rota.pontos.slice(0, 32).map((p) => ({ nome: txt(p.nome, 80), lat: Number(p.lat), lng: Number(p.lng) })) : [],
      sugerida: corpo.rota.sugerida && Array.isArray(corpo.rota.sugerida.ordem) ? { ordem: corpo.rota.sugerida.ordem.map((c) => txt(c, 60)).filter(Boolean).slice(0, 30), km: Math.round(Number(corpo.rota.sugerida.km) * 10) / 10 || null } : null } : null;
    // o técnico mudou a ordem sugerida (ex.: urgência de um cliente): precisa contar o motivo
    if (rota) {
      rota.alterada = !!(rota.sugerida && rota.sugerida.ordem.join('|').toUpperCase() !== rota.ordem.join('|').toUpperCase());
      rota.ordem_just = rota.alterada ? txt(corpo.rota.ordem_just, 300) : null;
      if (rota.alterada && !rota.ordem_just) falha('Você mudou a ordem da rota sugerida: conte o motivo (ex.: urgência no cliente X).');
      if (!rota.alterada) delete rota.sugerida;
      rota.margem = MARGEM_COMB; // o combustível sugerido desta rota já tem a margem
    }
    const preco = corpo.preco_litro !== undefined && corpo.preco_litro !== '' ? dinheiro(corpo.preco_litro, 'Preço do litro') : null;
    if (rota && comb > 0 && !(preco > 0)) falha('Informe o preço do litro do combustível.');
    if (preco != null && (preco < 2 || preco > 20)) falha('Confira o preço do litro do combustível.');
    const combCalc = rota && preco > 0 ? combSugerido(rota.km, preco) : null;
    const combJust = txt(corpo.comb_just, 300);
    // com a rota calculada o técnico pede o valor que quiser (o sugerido fica registrado ao lado); sem a rota, explica como chegou no valor
    if (env.ORS_KEY && comb > 0 && combCalc == null && !combJust) falha('Calcule a rota para ver o combustível sugerido, ou explique como chegou no valor.');
    const total = Math.round((alim + hotel + outros + comb) * 100) / 100;
    if (!(total > 0)) falha('Preencha os valores do adiantamento (ou toque em "Não vou precisar nesta semana").');
    const status = 'enviado'; // aguardando aprovação: o supervisor ou o Neidson, quem ver primeiro (o do supervisor só o Neidson aprova)
    const primeiro = !ja || !ja.enviado_em;
    const fora = primeiro ? (hojeBR() > prazoSemana(semana) ? 1 : 0) : ja.fora_prazo;
    const vals = [status, JSON.stringify(cidades), alim, hotel, outros, outros > 0 ? just : null, comb, total, txt(corpo.obs, 300) || null, fora,
      outrosCli ? JSON.stringify(outrosCli) : null, rota ? JSON.stringify(rota) : null, preco, combCalc, combCalc != null && Math.abs(comb - combCalc) < 1 ? null : combJust || null];
    if (ja) await db.prepare(`UPDATE adiant SET status=?, cidades=?, alim=?, hotel=?, outros=?, outros_just=?, comb=?, total=?, obs=?, fora_prazo=?, outros_cli=?, rota=?, preco_litro=?, comb_calc=?, comb_just=?, nao_motivo=NULL, nao_txt=NULL, dev_obs=NULL,
        sup_valor=NULL, sup_obs=NULL, sup_por=NULL, sup_em=NULL, enviado_em=COALESCE(enviado_em, datetime('now')), atualizado_em=datetime('now') WHERE id=?`).bind(...vals, ja.id).run();
    else await db.prepare(`INSERT INTO adiant (tecnico_id, semana, status, cidades, alim, hotel, outros, outros_just, comb, total, obs, fora_prazo, outros_cli, rota, preco_litro, comb_calc, comb_just, enviado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))`).bind(tec.id, semana, ...vals).run();
    const id = ja ? ja.id : (await db.prepare('SELECT id FROM adiant WHERE tecnico_id=? AND semana=?').bind(tec.id, semana).first()).id;
    await histAdiant(db, id, quem, ja && ja.status === 'devolvido' ? 'Corrigiu e reenviou' : ja && ja.status === 'enviado' ? 'Alterou o pedido' : 'Enviou o pedido', `${brl(total)} · ${cidades.join(', ')}${fora ? ' · fora do prazo' : ''}${rota && rota.alterada ? ' · rota alterada: ' + rota.ordem_just : ''}`).run();
    // aviso na hora para quem aprova: supervisores (menos ele mesmo) e o Neidson
    const alvosAp = [...(tec.eh_supervisor ? [] : (await alvosSupervisor(db)).filter((x) => x !== alvoTec(tec.id))), 'dir:Neidson'];
    await notificar(env, 'adiant_novo', alvosAp, { titulo: `Adiantamento ${ja && ja.status === 'devolvido' ? 'corrigido' : 'novo'}: ${tec.nome.split(' ').slice(0, 2).join(' ')}`, corpo: `${brl(total)} · semana de ${semana.slice(8, 10)}/${semana.slice(5, 7)} · aguardando aprovação`, url: '/painel.html?ir=adiant' });
    return json({ ok: true, status });
  }
  // painel: a semana inteira (todos os técnicos, com o pedido de cada um, a semana anterior e a média)
  if (r0 === 'adiant' && r1 === 'semana' && m === 'GET') {
    const papel = exigir(user, 'equipe', 'admin', 'supervisor', 'diretor');
    const alvo = semanaAlvo();
    const semana = segundaValida(url.searchParams.get('semana')) ? url.searchParams.get('semana') : alvo;
    const [tc, ad, an] = await db.batch([
      db.prepare("SELECT id, cod, nome, cidade, regiao, eh_supervisor FROM tecnicos WHERE ativo=1 AND COALESCE(papel,'')<>'GM' ORDER BY nome"),
      db.prepare('SELECT * FROM adiant WHERE semana=?').bind(semana),
      db.prepare("SELECT tecnico_id, semana, status, total, sup_valor, dir_valor FROM adiant WHERE semana < ? AND semana >= ? AND status IN ('aprovado','nao_precisa')").bind(semana, somaDias(semana, -28)),
    ]);
    const hs = ad.results.length ? (await db.prepare(`SELECT * FROM adiant_hist WHERE adiant_id IN (${ad.results.map(() => '?').join(',')}) ORDER BY id`).bind(...ad.results.map((a) => a.id)).all()).results : [];
    const cps = await compsDe(db, ad.results.map((a) => a.id)); // todos veem os complementos; só o Neidson aprova
    const linhas = tc.results.map((t) => {
      const a = lerAdiant(ad.results.find((x) => x.tecnico_id === t.id));
      if (a) { a.hist = hs.filter((h) => h.adiant_id === a.id); a.comps = cps.filter((c) => c.adiant_id === a.id); }
      const ants = an.results.filter((x) => x.tecnico_id === t.id && x.status === 'aprovado');
      const pass = an.results.find((x) => x.tecnico_id === t.id && x.semana === somaDias(semana, -7));
      return { tecnico: t, adiant: a, anterior: pass ? (pass.status === 'nao_precisa' ? 0 : valorFinal(pass)) : null,
        media4: ants.length ? Math.round(ants.reduce((s2, x) => s2 + valorFinal(x), 0) / ants.length) : null };
    });
    // quem pediu mas saiu da lista (desativado ou virou GM) continua aparecendo na semana
    for (const a of ad.results) if (!linhas.some((l) => l.tecnico.id === a.tecnico_id)) {
      const t = await db.prepare('SELECT id, cod, nome, cidade, regiao, eh_supervisor FROM tecnicos WHERE id=?').bind(a.tecnico_id).first();
      if (t) linhas.push({ tecnico: t, adiant: { ...lerAdiant(a), hist: hs.filter((h) => h.adiant_id === a.id) }, anterior: null, media4: null });
    }
    const compPend = (await db.prepare("SELECT semana, COUNT(*) n FROM adiant_comp WHERE status='enviado' GROUP BY semana").all()).results;
    return json({ semana, alvo, prazo: prazoSemana(semana), hoje: hojeBR(), linhas, comp_pendentes: compPend,
      pode: { conferir: false, eu_tec: user.t === 'sup' ? user.id : null, aprovar: papel === 'supervisor' || ehNeidson(user), marcar: papel === 'equipe' || papel === 'admin' }, km_por_litro: KM_POR_LITRO });
  }
  // planilha da semana (Excel): um técnico por linha, quem ainda não pediu primeiro — o Neidson baixa toda quarta
  if (r0 === 'adiant' && r1 === 'planilha' && m === 'GET') {
    exigir(user, 'equipe', 'admin', 'supervisor', 'diretor');
    const semana = segundaValida(url.searchParams.get('semana')) ? url.searchParams.get('semana') : semanaAlvo();
    const [tc, ad] = await db.batch([
      db.prepare("SELECT id, cod, nome, gm, cidade, regiao FROM tecnicos WHERE ativo=1 AND COALESCE(papel,'')<>'GM' ORDER BY nome"),
      db.prepare('SELECT * FROM adiant WHERE semana=?').bind(semana),
    ]);
    const tecs = tc.results.slice();
    for (const a of ad.results) if (!tecs.some((t) => t.id === a.tecnico_id)) { const t = await db.prepare('SELECT id, cod, nome, gm, cidade, regiao FROM tecnicos WHERE id=?').bind(a.tecnico_id).first(); if (t) tecs.push(t); }
    const cps = await compsDe(db, ad.results.map((a) => a.id));
    const ROT = { falta: 'Falta responder', enviado: 'Aguardando aprovação', devolvido: 'Devolvido para corrigir', conferido: 'Aguardando aprovação', aprovado: 'Aprovado', recusado: 'Recusado', nao_precisa: 'Não vai precisar' };
    const ORD = { falta: 0, devolvido: 1, enviado: 2, conferido: 3, aprovado: 4, recusado: 5, nao_precisa: 6 };
    const COR = { falta: 'vermelho', devolvido: 'vermelho', recusado: 'vermelho', enviado: 'amarelo', conferido: 'amarelo', aprovado: 'verde', nao_precisa: 't' };
    const dataBR = (v) => { if (!v) return null; const d = new Date(String(v).replace(' ', 'T') + 'Z'); if (isNaN(d)) return null; d.setUTCHours(d.getUTCHours() - 3); return Math.floor(d.getTime() / 864e5) + 25569 + (d.getUTCHours() * 60 + d.getUTCMinutes()) / 1440; };
    const L = tecs.map((t) => ({ t, a: lerAdiant(ad.results.find((x) => x.tecnico_id === t.id)) }))
      .map((x) => ({ ...x, st: x.a ? x.a.status : 'falta' }))
      .sort((p, q) => ORD[p.st] - ORD[q.st] || p.t.nome.localeCompare(q.t.nome));
    const COLS = [['Técnico', 38, 't'], ['Cód.', 8, 'n'], ['Situação', 22, 'st'], ['Enviado em', 16, 'dh'], ['Cidades da semana', 40, 't'], ['Km', 8, 'n'],
      ['Combustível', 14, 'r'], ['Alimentação', 14, 'r'], ['Hotel', 12, 'r'], ['Outros', 12, 'r'], ['Pedido', 14, 'r'], ['Aprovado', 14, 'r'], ['Complemento aprovado', 21, 'r'], ['Aprovado por', 18, 't'], ['Observação', 50, 't']];
    const linhas = L.map(({ t, a, st }, i) => {
      const comp = a ? cps.filter((c) => c.adiant_id === a.id && c.status === 'aprovado').reduce((s2, c) => s2 + (c.dir_valor != null ? c.dir_valor : c.total), 0) : 0;
      const obs = !a ? '' : st === 'nao_precisa' ? [NAO_MOTIVOS[a.nao_motivo], a.nao_txt].filter(Boolean).join(' — ')
        : [a.fora_prazo ? 'Fora do prazo' : '', a.rota && a.rota.alterada ? 'Rota alterada: ' + (a.rota.ordem_just || '') : '', a.dev_obs ? 'Devolvido: ' + a.dev_obs : '', a.dir_obs ? 'Neidson: ' + a.dir_obs : '', a.sup_obs ? 'Supervisor: ' + a.sup_obs : '', a.obs].filter(Boolean).join(' · ');
      const tem = a && st !== 'nao_precisa';
      return { fundo: i % 2, cor: COR[st], v: [t.nome, t.cod || '', ROT[st] || st, a ? dataBR(a.enviado_em || a.criado_em) : null, tem ? (a.cidades || []).join(', ') : '',
        tem && a.rota && a.rota.km ? Math.round(a.rota.km) : '', tem ? a.comb : '', tem ? a.alim : '', tem ? a.hotel : '', tem ? a.outros : '', tem ? a.total : '',
        st === 'aprovado' ? valorFinal(a) : '', comp || '', a && ['aprovado', 'recusado'].includes(st) && a.dir_por ? a.dir_por : '', obs] };
    });
    // topo: logo da Start, título com a semana (segunda a sexta), quando foi gerada e o resumo para o diretor
    const fmtD = (d) => d.toISOString().slice(8, 10) + '/' + d.toISOString().slice(5, 7);
    const seg = new Date(semana + 'T12:00:00Z'), sex = new Date(seg.getTime() + 4 * 864e5), agora = new Date(Date.now() - 3 * 36e5);
    const conta = (...sts) => L.filter((x) => sts.includes(x.st)).length;
    const vAprov = L.filter((x) => x.st === 'aprovado').reduce((t, x) => t + (Number(valorFinal(x.a)) || 0), 0);
    const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
    const resumo = [plural(L.length, 'técnico', 'técnicos'), `${plural(conta('aprovado'), 'aprovado', 'aprovados')} (${brl(vAprov)})`, `${conta('enviado', 'conferido')} aguardando aprovação`,
      conta('devolvido') ? plural(conta('devolvido'), 'devolvido para corrigir', 'devolvidos para corrigir') : '', `${conta('falta')} falta responder`,
      conta('recusado') ? plural(conta('recusado'), 'recusado', 'recusados') : '', conta('nao_precisa') ? `${conta('nao_precisa')} não ${conta('nao_precisa') === 1 ? 'vai' : 'vão'} precisar` : ''].filter(Boolean).join(' · ');
    let logo = null;
    try { const u = new URL('/img/logo-planilha.png', req.url); const r = await (env.ASSETS ? env.ASSETS.fetch(u) : fetch(u)); if (r.ok) logo = new Uint8Array(await r.arrayBuffer()); } catch (e) { logo = null; }
    const topo = { titulo: `Adiantamentos Onfly — semana de ${fmtD(seg)} a ${fmtD(sex)}/${sex.getUTCFullYear()}`,
      sub: `Start Química · equipe Institucional · gerado em ${fmtD(agora)}/${agora.getUTCFullYear()} ${agora.toISOString().slice(11, 16)}`, resumo, logo, logoW: 170, logoH: 69 };
    return new Response(planilhaXlsxAbas([{ nome: 'Semana ' + semana.slice(8, 10) + '-' + semana.slice(5, 7), cols: COLS, linhas, topo }]), {
      headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="adiantamentos_semana_${semana}.xlsx"` },
    });
  }
  // números para o menu: quanto falta conferir (supervisor) e aprovar (Neidson)
  if (r0 === 'adiant' && r1 === 'contagem' && m === 'GET') {
    exigir(user, 'equipe', 'admin', 'supervisor', 'diretor');
    const r = await db.prepare("SELECT SUM(status IN ('enviado','conferido')) aprovar, SUM(CASE WHEN status IN ('enviado','conferido') THEN COALESCE(sup_valor, total) ELSE 0 END) valor_aprovar FROM adiant").first();
    r.conferir = r.aprovar; // supervisor e Neidson veem o mesmo número: aguardando aprovação
    const sem = semanaAlvo();
    const w = await db.prepare("SELECT SUM(status='aprovado') aprovados, SUM(CASE WHEN status='aprovado' THEN COALESCE(dir_valor, sup_valor, total) ELSE 0 END) valor_aprovado, COUNT(*) respostas FROM adiant WHERE semana=?").bind(sem).first();
    const nt = await db.prepare("SELECT COUNT(*) n FROM tecnicos WHERE ativo=1 AND COALESCE(papel,'')<>'GM'").first();
    const cp = await db.prepare("SELECT COUNT(*) n, COALESCE(SUM(total),0) v FROM adiant_comp WHERE status='enviado'").first();
    return json({ conferir: r.conferir || 0, aprovar: r.aprovar || 0, valor_aprovar: r.valor_aprovar || 0, semana: sem, comp_aprovar: cp.n || 0, comp_valor: cp.v || 0,
      aprovados: w.aprovados || 0, valor_aprovado: w.valor_aprovado || 0, faltam: Math.max(0, (nt.n || 0) - (w.respostas || 0)) });
  }
  // ---- rota do combustível (OpenRouteService; a chave fica no segredo ORS_KEY do Cloudflare) ----
  if (r0 === 'rota' && r1 === 'buscar' && m === 'GET') {
    exigir(user, 'tecnico');
    if (!env.ORS_KEY) falha('O cálculo de rota ainda não foi configurado.');
    const q = txt(url.searchParams.get('q'), 120);
    if (q.length < 3) return json([]);
    const r = await orsGet(env, '/autocomplete', { text: q, 'boundary.country': 'BR', size: 6 });
    return json((r.features || []).map((f) => ({ nome: f.properties.label, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] })));
  }
  if (r0 === 'rota' && r1 === 'calcular' && m === 'POST') {
    exigir(user, 'tecnico');
    if (!env.ORS_KEY) falha('O cálculo de rota ainda não foi configurado.');
    const partNome = txt(typeof corpo.partida === 'string' ? corpo.partida : corpo.partida && corpo.partida.nome, 80);
    if (!partNome) falha('Informe a cidade de partida.');
    const cids = (Array.isArray(corpo.cidades) ? corpo.cidades : []).map((c) => txt(c, 60)).filter(Boolean).slice(0, 12);
    if (!cids.length) falha('Marque as cidades da semana.');
    if ((Array.isArray(corpo.cidades) ? corpo.cidades.length : 0) > 12) falha('A rota calcula até 12 cidades por semana.');
    const pts = [];
    for (const c of cids) pts.push({ nome: c, ...(await coordCidade(env, c)) });
    const falhou = pts.filter((x) => x.lat == null);
    if (falhou.length) falha(`Não encontrei no mapa: ${falhou.map((x) => x.nome).join(', ')}. Confira o nome (ex.: "Londrina - PR").`);
    // partida: a cidade do cadastro do técnico, ou outra cidade só nesta semana (não fica salva)
    const pc = await coordCidade(env, partNome);
    if (pc.lat == null) falha(`Não encontrei a cidade de partida no mapa: ${partNome}. Confira o nome (ex.: "Campestre - MG").`);
    const partida = { nome: partNome, lat: pc.lat, lng: pc.lng };
    // menor rota: matriz de distâncias e a melhor ordem saindo e voltando para a partida
    const locs = [partida, ...pts].map((x) => [x.lng, x.lat]);
    const mtx = await orsPost(env, '/v2/matrix/driving-car', { locations: locs, metrics: ['distance'], units: 'km' });
    const D = mtx.distances;
    if (!Array.isArray(D) || D.some((l) => l.some((v) => v == null))) falha('Não encontrei estrada entre alguma das cidades. Confira as cidades.');
    const melhor = melhorOrdem(D);
    const kmDe = (o) => Math.round((o.reduce((t, v, i) => t + D[i ? o[i - 1] : 0][v], 0) + D[o[o.length - 1]][0]) * 10) / 10;
    // ordem escolhida pelo técnico (urgência): precisa ter as mesmas cidades
    let ordem = melhor;
    if (Array.isArray(corpo.ordem) && corpo.ordem.length) {
      const nomes = corpo.ordem.map((c) => String(c || '').toUpperCase());
      const esc = nomes.map((n) => pts.findIndex((x) => x.nome.toUpperCase() === n) + 1);
      if (esc.length !== pts.length || esc.some((i) => i < 1) || new Set(esc).size !== pts.length) falha('A ordem escolhida não bate com as cidades marcadas. Calcule a rota de novo.');
      ordem = esc;
    }
    const seq = [partida, ...ordem.map((i) => pts[i - 1]), partida];
    const dir = await orsPost(env, '/v2/directions/driving-car/geojson', { coordinates: seq.map((x) => [x.lng, x.lat]), radiuses: seq.map(() => -1) });
    const f = dir.features && dir.features[0];
    if (!f) falha('Não consegui calcular a rota agora. Tente de novo.');
    const linha = simplificar(f.geometry.coordinates.map((c) => [c[1], c[0]]), 500);
    return json({ km: Math.round(f.properties.summary.distance / 100) / 10, minutos: Math.round(f.properties.summary.duration / 60),
      ordem: ordem.map((i) => pts[i - 1].nome), pontos: seq.slice(0, -1), partida: partida.nome, linha, km_por_litro: KM_POR_LITRO, margem: MARGEM_COMB,
      sugerida: { ordem: melhor.map((i) => pts[i - 1].nome), km: kmDe(melhor) } });
  }
  // ---- complemento do adiantamento ----
  if (r0 === 'adiant' && r1 && r2 === 'complemento' && m === 'POST') {
    exigir(user, 'tecnico');
    const a = await db.prepare('SELECT * FROM adiant WHERE id=? AND tecnico_id=?').bind(parseInt(r1, 10) || 0, user.id).first();
    if (!a) falha('Adiantamento não encontrado.', 404);
    if (a.status !== 'aprovado') falha('O complemento só pode ser pedido depois que o adiantamento da semana for aprovado.');
    if (!podeComplemento(a)) falha('O complemento só pode ser pedido para a semana em andamento ou a próxima.');
    const rdv = dinheiro(corpo.rdv, 'RDV'), comb = dinheiro(corpo.comb, 'Combustível'), motivo = txt(corpo.motivo, 400);
    if (!(rdv + comb > 0)) falha('Informe o valor do RDV ou do combustível.');
    if (!motivo || motivo.length < 5) falha('Conte o motivo do complemento.');
    const cli = lerCliente(corpo.cliente, 'que vai atender com o complemento');
    const total = Math.round((rdv + comb) * 100) / 100, quem = `Téc. ${user.nome}`;
    const r = await db.prepare('INSERT INTO adiant_comp (adiant_id, tecnico_id, semana, rdv, comb, total, motivo, cliente) VALUES (?,?,?,?,?,?,?,?)').bind(a.id, user.id, a.semana, rdv, comb, total, motivo, JSON.stringify(cli)).run();
    await histAdiant(db, a.id, quem, 'Pediu complemento', `${brl(total)} — ${cli.nome}: ${motivo}`).run();
    const tec = await db.prepare('SELECT nome FROM tecnicos WHERE id=?').bind(user.id).first();
    await notificar(env, 'dir_complemento', ['dir:Neidson'], { titulo: `Complemento: ${(tec ? tec.nome : 'técnico').split(' ')[0]} pediu ${brl(total)}`, corpo: `${cli.nome}: ${motivo}`, url: '/painel.html?ir=adiant' });
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (r0 === 'complemento' && r1 && r2 === 'acao' && m === 'POST') {
    exigir(user, 'diretor');
    if (!ehNeidson(user)) falha('Só o Neidson aprova os complementos.', 403);
    const c = await db.prepare('SELECT * FROM adiant_comp WHERE id=?').bind(parseInt(r1, 10) || 0).first();
    if (!c) falha('Complemento não encontrado.', 404);
    if (c.status !== 'enviado') falha('Este complemento já foi decidido.');
    const acao = corpo.acao, obs = txt(corpo.obs, 300), quem = nomeDeQuem(user);
    let sql, args, det, msg;
    if (acao === 'aprovar') { sql = "status='aprovado'"; args = []; det = brl(c.total); msg = ['Seu complemento foi aprovado', `${brl(c.total)} — ${c.motivo}`]; }
    else if (acao === 'ajustar') {
      const v = dinheiro(corpo.valor, 'valor');
      if (!(v > 0)) falha('Informe o novo valor.');
      if (!obs) falha('Conte o motivo do ajuste.');
      sql = "status='aprovado', dir_valor=?, dir_obs=?"; args = [v, obs]; det = `${brl(c.total)} → ${brl(v)} — ${obs}`; msg = ['Seu complemento foi aprovado com ajuste', `${brl(v)} — ${obs}`];
    } else if (acao === 'recusar') {
      if (!obs) falha('Conte o motivo da recusa.');
      sql = "status='recusado', dir_obs=?"; args = [obs]; det = obs; msg = ['Seu complemento foi recusado', obs];
    } else falha('Ação desconhecida.');
    await db.batch([db.prepare(`UPDATE adiant_comp SET ${sql}, dir_por=?, dir_em=datetime('now') WHERE id=?`).bind(...args, quem, c.id),
      histAdiant(db, c.adiant_id, quem, { aprovar: 'Aprovou o complemento', ajustar: 'Aprovou o complemento com ajuste', recusar: 'Recusou o complemento' }[acao], det)]);
    await notificar(env, 'tec_adiant', [alvoTec(c.tecnico_id)], { titulo: msg[0], corpo: msg[1], url: '/?ir=adiant' });
    return json({ ok: true });
  }
  if (r0 === 'complemento' && r1 && !r2 && m === 'DELETE') {
    exigir(user, 'admin');
    const c = await db.prepare('SELECT * FROM adiant_comp WHERE id=?').bind(parseInt(r1, 10) || 0).first();
    if (!c) falha('Complemento não encontrado.', 404);
    await db.batch([db.prepare('DELETE FROM adiant_comp WHERE id=?').bind(c.id), histAdiant(db, c.adiant_id, nomeDeQuem(user), 'Excluiu um complemento', `${brl(c.total)} — ${c.motivo}`)]);
    return json({ ok: true });
  }
  // gráfico: valor aprovado por semana, com a linha do mês anterior (4 semanas antes) para comparar
  if (r0 === 'adiant' && r1 === 'grafico' && m === 'GET') {
    const papelG = exigir(user, 'equipe', 'admin', 'supervisor', 'diretor');
    const n = Math.max(4, Math.min(26, parseInt(url.searchParams.get('semanas'), 10) || 8)), fim = semanaAlvo();
    const semanas = Array.from({ length: n + 4 }, (_, i) => somaDias(fim, -7 * (n + 3 - i)));
    const rs = (await db.prepare(`SELECT semana, COUNT(*) q, SUM(COALESCE(dir_valor, sup_valor, total)) v FROM adiant WHERE status='aprovado' AND semana >= ? GROUP BY semana`).bind(semanas[0]).all()).results;
    const por = Object.fromEntries(rs.map((r) => [r.semana, r]));
    // complementos aprovados entram somados
    const cs = (await db.prepare("SELECT semana, SUM(COALESCE(dir_valor, total)) v FROM adiant_comp WHERE status='aprovado' AND semana >= ? GROUP BY semana").bind(semanas[0]).all()).results;
    const cpor = Object.fromEntries(cs.map((r) => [r.semana, r.v]));
    const r2 = (x) => Math.round(x * 100) / 100, val = (sem) => (por[sem] ? por[sem].v : 0) + (cpor[sem] || 0);
    const lin = semanas.slice(4).map((sem, i) => ({ semana: sem, valor: r2(val(sem)), comp: r2(cpor[sem] || 0), qtd: por[sem] ? por[sem].q : 0, antes: r2(val(semanas[i])), semana_antes: semanas[i] }));
    return json({ semanas: lin, atual: fim, com_comp: true });
  }
  // resumo do mês por técnico: adiantamento (R$) e quantidades pedidas, com a média da equipe
  if (r0 === 'equipe' && r1 === 'resumo' && m === 'GET') {
    const papelR = exigir(user, 'equipe', 'admin', 'supervisor', 'diretor');
    let mes = String(url.searchParams.get('mes') || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) mes = hojeBR().slice(0, 7);
    const ini = mes + '-01', prox = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 1)).toISOString().slice(0, 10);
    const grupoSQL = `CASE WHEN COALESCE(i.categoria,'amostra')='amostra' AND c.finalidade='brinde' THEN 'brinde' WHEN COALESCE(i.categoria,'amostra') IN ('banner','adesivo') THEN 'divulgacao' ELSE COALESCE(i.categoria,'amostra') END`;
    const [tecs, its, peds, ads] = await db.batch([
      db.prepare("SELECT id, nome, cod FROM tecnicos WHERE ativo=1 AND COALESCE(papel,'')<>'GM' ORDER BY nome"),
      db.prepare(`SELECT s.tecnico_id t, ${grupoSQL} g, SUM(i.qtd) q FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id JOIN sol_clientes c ON c.id=i.cliente_id
        WHERE s.status NOT IN ('recusado','cancelado') AND s.criado_em >= ? AND s.criado_em < ? GROUP BY t, g`).bind(ini, prox),
      db.prepare(`SELECT tecnico_id t, COUNT(*) n FROM solicitacoes WHERE status NOT IN ('recusado','cancelado') AND criado_em >= ? AND criado_em < ? GROUP BY t`).bind(ini, prox),
      db.prepare(`SELECT tecnico_id t, COUNT(*) n, SUM(COALESCE(dir_valor, sup_valor, total)) v FROM adiant WHERE status='aprovado' AND semana >= ? AND semana < ? GROUP BY t`).bind(ini, prox),
    ]);
    const cps = (await db.prepare("SELECT tecnico_id t, COUNT(*) n, SUM(COALESCE(dir_valor, total)) v FROM adiant_comp WHERE status='aprovado' AND semana >= ? AND semana < ? GROUP BY t").bind(ini, prox).all()).results;
    const lin = new Map(tecs.results.map((t) => [t.id, { id: t.id, nome: t.nome, cod: t.cod, adiant: 0, comp: 0, comp_n: 0, adiant_total: 0, semanas: 0, pedidos: 0, amostra: 0, ferramenta: 0, brinde: 0, peca: 0, material: 0, divulgacao: 0 }]));
    for (const r of its.results) { const l = lin.get(r.t); if (l && r.g in l) l[r.g] = Math.round(Number(r.q) * 100) / 100; }
    for (const r of peds.results) { const l = lin.get(r.t); if (l) l.pedidos = r.n; }
    for (const r of ads.results) { const l = lin.get(r.t); if (l) { l.adiant = Math.round(Number(r.v) * 100) / 100; l.semanas = r.n; } }
    for (const r of cps) { const l = lin.get(r.t); if (l) { l.comp = Math.round(Number(r.v) * 100) / 100; l.comp_n = r.n; } }
    for (const l of lin.values()) l.adiant_total = Math.round((l.adiant + l.comp) * 100) / 100;
    const linhas = [...lin.values()], campos = ['adiant', 'comp', 'comp_n', 'adiant_total', 'semanas', 'pedidos', 'amostra', 'ferramenta', 'brinde', 'peca', 'material', 'divulgacao'];
    const media = Object.fromEntries(campos.map((k) => [k, linhas.length ? Math.round((linhas.reduce((a, l) => a + l[k], 0) / linhas.length) * 10) / 10 : 0]));
    const total = Object.fromEntries(campos.map((k) => [k, Math.round(linhas.reduce((a, l) => a + l[k], 0) * 100) / 100]));
    const pm = (await db.prepare("SELECT MIN(d) d FROM (SELECT MIN(criado_em) d FROM solicitacoes UNION ALL SELECT MIN(semana) d FROM adiant)").first()).d;
    return json({ mes, linhas, media, total, com_comp: true, primeiro_mes: (pm || hojeBR()).slice(0, 7), mes_atual: hojeBR().slice(0, 7) });
  }
  // equipe marca férias/atestado/folga para quem avisou por fora
  if (r0 === 'adiant' && r1 === 'nao-precisa' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const tid = parseInt(corpo.tecnico_id, 10) || 0, semana = corpo.semana;
    if (!segundaValida(semana)) falha('Semana inválida.');
    const tec = await db.prepare('SELECT id, nome FROM tecnicos WHERE id=?').bind(tid).first();
    if (!tec) falha('Técnico não encontrado.', 404);
    const mot = NAO_MOTIVOS[corpo.motivo] ? corpo.motivo : null, t = txt(corpo.texto, 200);
    if (!mot) falha('Escolha o motivo.');
    if (mot === 'outro' && !t) falha('Conte o motivo.');
    if (MOT_PERIODO.includes(mot) && (corpo.inicio || corpo.fim)) { // período: várias semanas de uma vez
      const sems = semanasDoPeriodo(corpo.inicio, corpo.fim, semana);
      const tp = `${dmy(corpo.inicio)} a ${dmy(corpo.fim)}` + (t ? ' · ' + t : '');
      return json({ ok: true, ...(await gravarNaoPrecisa(db, tid, sems, mot, tp, user.nome, 'Marcou: não vai precisar', ['nao_precisa', 'devolvido'])) });
    }
    const ja = await db.prepare('SELECT * FROM adiant WHERE tecnico_id=? AND semana=?').bind(tid, semana).first();
    if (ja && !['nao_precisa', 'devolvido'].includes(ja.status)) falha(`${tec.nome} já enviou o pedido desta semana.`);
    if (ja) await db.prepare("UPDATE adiant SET status='nao_precisa', nao_motivo=?, nao_txt=?, atualizado_em=datetime('now') WHERE id=?").bind(mot, t || null, ja.id).run();
    else await db.prepare("INSERT INTO adiant (tecnico_id, semana, status, nao_motivo, nao_txt) VALUES (?,?, 'nao_precisa', ?, ?)").bind(tid, semana, mot, t || null).run();
    const id = ja ? ja.id : (await db.prepare('SELECT id FROM adiant WHERE tecnico_id=? AND semana=?').bind(tid, semana).first()).id;
    await histAdiant(db, id, user.nome, 'Marcou: não vai precisar', NAO_MOTIVOS[mot] + (t ? ' — ' + t : '')).run();
    return json({ ok: true });
  }
  // conferir todos (supervisor) / aprovar todos (Neidson) de uma semana
  if (r0 === 'adiant' && r1 === 'lote' && m === 'POST') {
    const papel = exigir(user, 'supervisor', 'diretor');
    if (papel === 'diretor' && !ehNeidson(user)) falha('Só o Neidson e o supervisor aprovam os adiantamentos.', 403);
    const semana = corpo.semana;
    if (!segundaValida(semana)) falha('Semana inválida.');
    if (!['aprovar', 'aprovar_sup'].includes(corpo.acao)) falha('Ação desconhecida.');
    const ehSupv = papel === 'supervisor';
    // aprova todos os que esperam aprovação na semana (o supervisor não aprova o adiantamento de supervisor, nem o dele)
    const rows = (await db.prepare(`SELECT a.id FROM adiant a LEFT JOIN tecnicos t ON t.id=a.tecnico_id WHERE a.semana=? AND a.status IN ('enviado','conferido')${ehSupv ? ' AND COALESCE(t.eh_supervisor,0)=0 AND a.tecnico_id<>?' : ''}`)
      .bind(semana, ...(ehSupv ? [user.t === 'sup' ? user.id : -1] : [])).all()).results;
    if (!rows.length) falha('Nenhum pedido para aprovar nesta semana.');
    const quem = nomeDeQuem(user);
    await db.batch(rows.flatMap((r) => [
      db.prepare(`UPDATE adiant SET status='aprovado', dir_por=?, dir_em=datetime('now')${ehSupv ? ", sup_por=?, sup_em=datetime('now')" : ''}, atualizado_em=datetime('now') WHERE id=? AND status IN ('enviado','conferido')`).bind(quem, ...(ehSupv ? [quem] : []), r.id),
      histAdiant(db, r.id, quem, 'Aprovou', '(todos de uma vez)')]));
    const conferir = false;
    if (conferir) await avisoPendentes(env, 'dir');
    else {
      const ts = (await db.prepare(`SELECT tecnico_id, total, sup_valor, dir_valor FROM adiant WHERE id IN (${rows.map(() => '?').join(',')})`).bind(...rows.map((r) => r.id)).all()).results;
      for (const t of ts) await notificar(env, 'tec_adiant', [alvoTec(t.tecnico_id)], { titulo: 'Seu adiantamento foi aprovado', corpo: `Semana de ${semana.slice(8, 10)}/${semana.slice(5, 7)}: ${brl(valorFinal(t))}`, url: '/?ir=adiant' });
    }
    return json({ ok: true, n: rows.length });
  }
  // administrador exclui um adiantamento de vez (ex.: pedidos feitos em teste), em qualquer situação
  if (r0 === 'adiant' && r1 && !r2 && m === 'DELETE') {
    exigir(user, 'admin');
    const a = await db.prepare('SELECT id FROM adiant WHERE id=?').bind(parseInt(r1, 10) || 0).first();
    if (!a) falha('Pedido não encontrado.', 404);
    await db.batch([db.prepare('DELETE FROM adiant_hist WHERE adiant_id=?').bind(a.id), db.prepare('DELETE FROM adiant_comp WHERE adiant_id=?').bind(a.id), db.prepare('DELETE FROM adiant WHERE id=?').bind(a.id)]);
    return json({ ok: true });
  }
  // ações num pedido: supervisor confere/ajusta/devolve; Neidson aprova/ajusta/recusa
  // aprovar, aprovar com ajuste, devolver ou recusar: o supervisor ou o Neidson, quem ver primeiro (sem etapa de conferência).
  // O adiantamento do próprio supervisor só o Neidson decide.
  if (r0 === 'adiant' && r1 && r2 === 'acao' && m === 'POST') {
    const papel = exigir(user, 'supervisor', 'diretor');
    if (papel === 'diretor' && !ehNeidson(user)) falha('Só o Neidson e o supervisor aprovam os adiantamentos.', 403);
    const a = await db.prepare('SELECT a.*, t.eh_supervisor FROM adiant a LEFT JOIN tecnicos t ON t.id=a.tecnico_id WHERE a.id=?').bind(parseInt(r1, 10) || 0).first();
    if (!a) falha('Pedido não encontrado.', 404);
    let acao = corpo.acao;
    if (acao === 'aprovar_sup') acao = 'aprovar';
    if (acao === 'ajustar_dir' || acao === 'ajustar_sup') acao = 'aprovar';
    if (!['aprovar', 'devolver', 'recusar'].includes(acao)) falha('Ação desconhecida.');
    if (papel === 'supervisor' && (a.eh_supervisor || (user.t === 'sup' && a.tecnico_id === user.id))) falha('O adiantamento do supervisor é aprovado pelo Neidson.', 403);
    if (!['enviado', 'conferido'].includes(a.status)) falha(a.status === 'aprovado' ? 'Este adiantamento já foi aprovado.' : 'Este pedido não está esperando aprovação.', 409);
    const obs = txt(corpo.obs, 300), quem = nomeDeQuem(user), ehSupv = papel === 'supervisor';
    const temAj = acao === 'aprovar' && corpo.valor !== undefined && corpo.valor !== null && corpo.valor !== '';
    let sql, args, det = '', rotH;
    if (acao === 'aprovar') {
      const quemSql = ehSupv ? ", sup_por=?, sup_em=datetime('now')" : '';
      if (temAj) {
        const v = dinheiro(corpo.valor, 'valor');
        if (!(v > 0)) falha('Informe o novo valor.');
        if (!obs) falha('Conte o motivo do ajuste.');
        det = `${brl(valorFinal(a))} → ${brl(v)} — ${obs}`; rotH = 'Aprovou com ajuste';
        sql = `status='aprovado', dir_valor=?, dir_obs=?, dir_por=?, dir_em=datetime('now')${quemSql}`; args = [v, obs, quem, ...(ehSupv ? [quem] : [])];
      } else { det = brl(valorFinal(a)); rotH = 'Aprovou'; sql = `status='aprovado', dir_por=?, dir_em=datetime('now')${quemSql}`; args = [quem, ...(ehSupv ? [quem] : [])]; }
    } else if (acao === 'devolver') {
      if (!obs) falha('Conte o que o técnico precisa corrigir.');
      sql = "status='devolvido', dev_obs=?"; args = [obs]; det = obs; rotH = 'Devolveu para corrigir';
    } else {
      if (!obs) falha('Conte o motivo da recusa.');
      sql = "status='recusado', dir_obs=?, dir_por=?, dir_em=datetime('now')"; args = [obs, quem]; det = obs; rotH = 'Recusou';
    }
    // só muda se ainda estiver esperando (se o outro aprovou no mesmo instante, não sobrescreve)
    const r = await db.prepare(`UPDATE adiant SET ${sql}, atualizado_em=datetime('now') WHERE id=? AND status IN ('enviado','conferido')`).bind(...args, a.id).run();
    if (!r.meta.changes) falha('Outra pessoa acabou de decidir este adiantamento. Atualize a tela.', 409);
    await histAdiant(db, a.id, quem, rotH, det).run();
    const sem = `${a.semana.slice(8, 10)}/${a.semana.slice(5, 7)}`;
    const msgT = acao === 'devolver' ? ['Seu adiantamento voltou para corrigir', obs] : acao === 'recusar' ? ['Seu adiantamento foi recusado', obs]
      : temAj ? ['Seu adiantamento foi aprovado com ajuste', `Semana de ${sem}: ${brl(dinheiro(corpo.valor, 'valor'))} — ${obs}`] : ['Seu adiantamento foi aprovado', `Semana de ${sem}: ${brl(valorFinal(a))}`];
    await notificar(env, 'tec_adiant', [alvoTec(a.tecnico_id)], { titulo: msgT[0], corpo: msgT[1], url: '/?ir=adiant' });
    return json({ ok: true });
  }
  // regras dos avisos (pedido repetido e brinde): todos leem, só o administrador muda
  if (r0 === 'config' && r1 === 'regras' && !r2 && m === 'GET') { exigir(user); return json(await regrasAviso(db)); }
  if (r0 === 'config' && r1 === 'regras' && !r2 && m === 'POST') {
    exigir(user, 'admin');
    const v = {};
    for (const k of Object.keys(REGRAS_PADRAO)) {
      const n = Number(String(corpo[k] ?? '').replace(',', '.'));
      if (!Number.isFinite(n) || n < 0 || n > (k === 'brinde_por_pessoa' ? 100 : 3650)) falha('Valor inválido em ' + k + '.');
      v[k] = k === 'brinde_por_pessoa' ? Math.round(n * 10) / 10 : Math.round(n);
    }
    await db.prepare("INSERT OR REPLACE INTO config (chave, valor) VALUES ('regras_aviso', ?)").bind(JSON.stringify(v)).run();
    return json({ ok: true, regras: v });
  }
  // histórico do técnico: tudo o que ele pediu, totais por grupo e a média dos outros técnicos (o técnico só vê o dele)
  if (r0 === 'historico-tecnico' && m === 'GET') {
    const papel = exigir(user);
    const tid = papel === 'tecnico' ? user.id : parseInt(url.searchParams.get('tecnico'), 10) || 0;
    const tec = await db.prepare('SELECT id, cod, nome, cidade, regiao, papel FROM tecnicos WHERE id=?').bind(tid).first();
    if (!tec) falha('Técnico não encontrado.', 404);
    const dias = Math.max(0, Math.min(3650, parseInt(url.searchParams.get('dias'), 10) || 0));
    const per = dias ? `AND s.criado_em >= datetime('now', '-${dias} days')` : '';
    const grupoSQL = `CASE WHEN COALESCE(i.categoria,'amostra')='amostra' AND c.finalidade='brinde' THEN 'brinde' WHEN COALESCE(i.categoria,'amostra') IN ('banner','adesivo') THEN 'divulgacao' ELSE COALESCE(i.categoria,'amostra') END`;
    const [its, tot, nt] = await db.batch([
      db.prepare(`SELECT s.id sid, s.criado_em, s.status, s.tipo, ${grupoSQL} grupo, COALESCE(i.categoria,'amostra') categoria, i.cod_produto, i.descricao, i.qtd, i.unidade, i.tamanho, i.modelo, i.repetido, i.motivo_rep,
          c.finalidade, c.cod_cliente, c.nome_cliente, c.brinde_ocasiao, c.brinde_pessoas
        FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id JOIN sol_clientes c ON c.id=i.cliente_id
        WHERE s.tecnico_id=? ${per} ORDER BY s.id DESC, i.id LIMIT 1500`).bind(tid),
      db.prepare(`SELECT s.tecnico_id t, ${grupoSQL} grupo, SUM(i.qtd) q FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id JOIN sol_clientes c ON c.id=i.cliente_id
        WHERE s.status NOT IN ('recusado','cancelado') ${per} GROUP BY s.tecnico_id, grupo`),
      db.prepare(`SELECT COUNT(DISTINCT s.tecnico_id) n FROM solicitacoes s WHERE s.status NOT IN ('recusado','cancelado') ${per}`),
    ]);
    const n = (nt.results[0] && nt.results[0].n) || 0, medias = {}, meus = {};
    for (const r of tot.results) { medias[r.grupo] = (medias[r.grupo] || 0) + Number(r.q); if (r.t === tid) meus[r.grupo] = Number(r.q); }
    for (const g of Object.keys(medias)) medias[g] = n ? Math.round((medias[g] / n) * 10) / 10 : 0;
    its.results.forEach((x) => { x.repetido = lerJson(x.repetido); });
    const adi = (await db.prepare(`SELECT * FROM adiant WHERE tecnico_id=? ${dias ? 'AND semana >= ?' : ''} ORDER BY semana DESC LIMIT 60`).bind(...(dias ? [tid, somaDias(hojeBR(), -dias)] : [tid])).all()).results.map(lerAdiant);
    { const cps = await compsDe(db, adi.map((a) => a.id)); adi.forEach((a) => { a.comps = cps.filter((c) => c.adiant_id === a.id); }); }
    return json({ tecnico: tec, dias, itens: its.results, totais: meus, medias, n_tecnicos: n, ocasioes: BRINDE_OCASIAO, adiant: adi });
  }
  // produtos/peças que o técnico mais pede (sugestões na busca)
  if (r0 === 'mais-pedidos' && m === 'GET') {
    const papel = exigir(user);
    const tid = papel === 'tecnico' ? user.id : parseInt(url.searchParams.get('tecnico'), 10) || 0;
    const r = await db.prepare(`SELECT i.cod_produto c, MAX(i.descricao) d, COALESCE(i.categoria,'amostra') cat, COUNT(*) n FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id
      WHERE s.tecnico_id=? AND i.cod_produto IS NOT NULL AND COALESCE(i.categoria,'amostra') IN ('amostra','peca') GROUP BY i.cod_produto, cat ORDER BY n DESC, MAX(s.id) DESC LIMIT 16`).bind(tid).all();
    return json(r.results);
  }
  if (r0 === 'clientes-recentes' && m === 'GET') {
    const papel = exigir(user);
    const tid = papel === 'tecnico' ? user.id : parseInt(url.searchParams.get('tecnico'), 10);
    const r = await db.prepare(`SELECT c.cod_cliente, c.nome_cliente, c.cidade, MAX(s.criado_em) ult FROM sol_clientes c
      JOIN solicitacoes s ON s.id=c.solicitacao_id WHERE s.tecnico_id=? AND c.finalidade<>'uso_proprio' GROUP BY c.cod_cliente, c.nome_cliente ORDER BY ult DESC LIMIT 50`).bind(tid || 0).all();
    return json(r.results);
  }

  // --- solicitações ---
  if (r0 === 'solicitacoes' && !r1 && m === 'POST') {
    const papel = exigir(user, 'tecnico', 'equipe', 'admin');
    let tec, gm = null;
    if (papel === 'tecnico') {
      tec = await db.prepare('SELECT * FROM tecnicos WHERE id=?').bind(user.id).first();
      // GM pode lançar o pedido no código de qualquer técnico (segue a mesma aprovação de sempre)
      const para = parseInt(corpo.para_tecnico_id, 10) || 0;
      if (para && tec && para !== tec.id) {
        if (tec.papel !== 'GM') falha('Só o GM pode lançar pedido para outro técnico.', 403);
        gm = tec;
        tec = await db.prepare("SELECT * FROM tecnicos WHERE id=? AND ativo=1 AND COALESCE(papel,'')<>'GM'").bind(para).first();
      }
    } else tec = await db.prepare('SELECT * FROM tecnicos WHERE id=?').bind(parseInt(corpo.tecnico_id, 10) || 0).first();
    if (!tec) falha('Técnico não encontrado.');
    const lancadoPor = gm ? `GM ${gm.nome}` : papel === 'tecnico' ? null : user.nome;
    const tipo = TIPOS_PED[corpo.tipo] ? corpo.tipo : 'amostra';
    let clientes = Array.isArray(corpo.clientes) ? corpo.clientes.slice(0, 20) : [];
    if (SEM_CLIENTE.includes(tipo)) { // EPI's, camisetas e ferramentas são do próprio técnico: sem cliente
      const itens = clientes.flatMap((c) => (Array.isArray(c.itens) ? c.itens : []));
      clientes = [{ cod_cliente: '', nome_cliente: 'USO PRÓPRIO DO TÉCNICO', cidade: '', finalidade: 'uso_proprio', data_teste: new Date().toISOString().slice(0, 10), motivo: txt(corpo.motivo, 500), itens, sem_cadastro: true, proprio: true }];
    } else if (tipo === 'peca') clientes.forEach((c) => (c.finalidade = FIN_PECA.includes(c.finalidade) ? c.finalidade : 'pecas'));
    else if (FIN_TIPO[tipo]) clientes.forEach((c) => (c.finalidade = FIN_TIPO[tipo]));
    if (!clientes.length) falha('Adicione pelo menos um cliente.');
    clientes.forEach((c, i) => {
      const n = c.proprio ? '' : `Cliente ${i + 1}: `;
      const itens0 = Array.isArray(c.itens) ? c.itens : [];
      if (c.proprio) { if (!itens0.length) falha('Adicione pelo menos um item.'); }
      else {
      if (!txt(c.nome_cliente)) falha(n + 'informe o nome do cliente.');
      if (!c.sem_cadastro && !/^\d+$/.test(txt(c.cod_cliente))) falha(n + 'informe o código do cliente (ou marque "cliente sem cadastro").');
      if (![...FINALIDADES, 'pecas', 'divulgacao'].includes(c.finalidade)) falha(n + 'escolha a finalidade.');
      if (c.finalidade === 'brinde') {
        if (!BRINDE_OCASIAO[c.brinde_ocasiao]) falha(n + 'escolha a ocasião do brinde.');
        c.brinde_pessoas = parseInt(c.brinde_pessoas, 10);
        if (!(c.brinde_pessoas > 0 && c.brinde_pessoas <= 100000)) falha(n + 'informe quantas pessoas vão receber o brinde.');
        if (!BRINDE_PORTE[c.brinde_porte]) falha(n + 'escolha o tamanho da empresa.');
      }
      if ((tipo === 'divulgacao' || c.finalidade === 'brinde') && !dataValida(c.data_teste)) c.data_teste = ''; // banners/adesivos e brinde: data opcional
      else if (!dataValida(c.data_teste)) falha(n + 'informe a data.');
      if (!txt(c.motivo)) falha(n + (c.finalidade === 'brinde' ? 'conte para que é o brinde.' : tipo === 'amostra' ? 'conte por que esse teste vai ser feito.' : 'conte o motivo do pedido.'));
      }
      const itens = Array.isArray(c.itens) ? c.itens : [];
      if (!itens.length) falha(n + 'adicione pelo menos um item.');
      itens.forEach((it) => {
        if (!txt(it.descricao)) falha(n + 'item sem descrição.');
        if (it.categoria === 'adesivo' && !it.estoque_chave && !txt(it.detalhe)) falha(n + 'informe o que precisa estar escrito no adesivo.');
        if (it.categoria === 'ferramenta' && !txt(it.detalhe)) falha(`Conte para que você precisa de "${txt(it.descricao, 40)}".`);
        if (!(Number(it.qtd) > 0 && Number(it.qtd) <= 999)) falha(n + `quantidade inválida em "${txt(it.descricao, 40)}".`);
        if (!['UN', 'CX'].includes(it.unidade)) falha(n + 'unidade inválida.');
        it.categoria = it.categoria || 'amostra';
        if (!TIPOS_PED[tipo].includes(it.categoria)) falha(n + `"${txt(it.descricao, 40)}" não pode entrar num pedido de ${{ amostra: 'amostras', peca: 'peças', divulgacao: 'banners e adesivos', material: "EPI's e camisetas", ferramenta: 'ferramentas' }[tipo]}. Faça um pedido separado.`);
        if (it.categoria === 'camiseta') {
          const mod = MODELOS_CAMISETA[it.modelo] ? it.modelo : 'polo_start'; it.modelo = mod;
          if (!MODELOS_CAMISETA[mod].tams.includes(it.tamanho)) falha('Escolha o tamanho da camiseta.');
          if (mod === 'polo_start') [it.cod_produto, it.descricao] = CAMISETAS[it.tamanho];
          else { it.cod_produto = null; it.descricao = `${MODELOS_CAMISETA[mod].nome} TAM ${it.tamanho}`; it.qtd = Math.floor(Number(it.qtd)); }
        }
        if ((it.categoria || 'amostra') !== 'amostra') it.unidade = 'UN';
        else if (ehCaixa(it.descricao)) it.unidade = 'CX';
        else if (volumeLitros(it.descricao) >= 10 && !/\d\s*X\s*\d/i.test(it.descricao)) it.unidade = 'UN'; // não existe caixa de 10L ou mais
      });
      c.itens = dividirEmCaixas(itens);
    });
    const quem = gm ? `GM ${gm.nome} (em nome de ${tec.nome})` : papel === 'tecnico' ? `Téc. ${tec.nome}` : `${user.nome} (em nome de ${tec.nome})`;
    // banners e adesivos escolhidos da lista do estoque da sala: confere se o item existe
    for (const c of clientes) for (const it of c.itens) {
      if (!['banner', 'adesivo'].includes(it.categoria) || !it.estoque_chave) { delete it.estoque_chave; continue; }
      const e = await db.prepare('SELECT chave, nome, categoria FROM estoque_itens WHERE chave=? AND ativo=1').bind(String(it.estoque_chave)).first();
      if (!e || e.categoria !== it.categoria) delete it.estoque_chave; else it.descricao = e.nome;
    }
    // pedido repetido: o mesmo item pedido pelo técnico dentro do prazo da categoria (só avisa, não bloqueia)
    {
      const RG = await regrasAviso(db);
      const maxDias = Math.max(0, ...['ferramenta', 'camiseta', 'epi', 'amostra', 'peca'].map((k) => RG[k] || 0));
      if (maxDias > 0) {
        const ant = (await db.prepare(`SELECT i.cod_produto, i.descricao, i.categoria, i.modelo, i.tamanho, i.qtd, i.unidade, c.cod_cliente, c.nome_cliente, s.id sid, s.criado_em
          FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id JOIN sol_clientes c ON c.id=i.cliente_id
          WHERE s.tecnico_id=? AND s.status NOT IN ('recusado','cancelado') AND s.criado_em >= datetime('now', ?) ORDER BY s.id DESC LIMIT 2000`).bind(tec.id, `-${maxDias} days`).all()).results;
        const agora = Date.now();
        for (const c of clientes) for (const it of c.itens) {
          const dias = RG[it.categoria || 'amostra'] || 0;
          if (!dias) continue;
          const k = chaveRep(it, c), vistos = new Set();
          const iguais = ant.filter((a) => agora - dataUTC(a.criado_em) <= dias * 864e5 && chaveRep(a, a) === k && !vistos.has(a.sid) && vistos.add(a.sid));
          if (iguais.length) {
            it.repetido = JSON.stringify(iguais.slice(0, 6).map((a) => ({ id: a.sid, em: a.criado_em, qtd: Number(a.qtd), un: a.unidade })));
            // o técnico precisa contar por que está pedindo de novo (a equipe, lançando em nome dele, não)
            if (papel === 'tecnico' && !gm && !txt(it.motivo_rep)) {
              const d = String(iguais[0].criado_em).slice(0, 10).split('-').reverse().join('/');
              falha(`"${txt(it.descricao, 50)}": você já pediu em ${d} (pedido #${iguais[0].sid}). Conte por que está pedindo de novo.`);
            }
          } else delete it.motivo_rep;
        }
      }
    }
    for (const c of clientes) if (c.finalidade === 'brinde') c.brinde_un = c.itens.reduce((a, it) => a + unidadesItem(it), 0);
    // banners e adesivos juntos: o site divide em dois pedidos (o banner segue como Folder normal; o adesivo passa pela arte e pela gráfica)
    const grupos = [];
    if (tipo === 'divulgacao' && clientes.some((c) => c.itens.some((it) => it.categoria === 'adesivo' && !it.estoque_chave))) { // adesivo pronto da sala não passa pela arte
      const so = (adesivo) => clientes.map((c) => ({ ...c, itens: c.itens.filter((it) => (it.categoria === 'adesivo' && !it.estoque_chave) === adesivo) })).filter((c) => c.itens.length);
      const ban = so(false), ade = so(true);
      if (ban.length) grupos.push({ clientes: ban, arte: null });
      grupos.push({ clientes: ade, arte: 'modelo' });
    } else grupos.push({ clientes, arte: null });
    const ids = [];
    for (const grupo of grupos) {
      const clientes = grupo.clientes;
      const ins = await db.prepare(`INSERT INTO solicitacoes (tecnico_id, tecnico_cod, tecnico_nome, diretor, tipo, data_necessaria, observacao) VALUES (?,?,?,?,?,?,?)`)
        .bind(tec.id, tec.cod || 0, tec.nome, null, tipo, null, txt(corpo.observacao, 1000)).run(); // "precisa receber até" saiu do pedido
      const envios = clientes.flatMap((c) => c.itens.map((it) => envioDoItem(it.unidade, it.descricao, it.categoria || 'amostra', it.cod_produto)));
      const id = ins.meta.last_row_id;
      await db.prepare("UPDATE solicitacoes SET st_cif=?, st_folder=?, arte=?, status='aguardando_lancamento', lancado_por=?, lancado_por_tec=? WHERE id=?")
        .bind(envios.includes('CIF') ? 'pedido' : null, envios.includes('FOLDER') ? 'pedido' : null, grupo.arte, lancadoPor, gm ? gm.id : null, id).run();
      try {
        for (const c of clientes) {
          const br = c.finalidade === 'brinde';
          const rc = await db.prepare(`INSERT INTO sol_clientes (solicitacao_id, cod_cliente, nome_cliente, cidade, finalidade, data_teste, motivo, cnpj, contato, telefone, brinde_ocasiao, brinde_pessoas, brinde_porte, brinde_un) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .bind(id, c.sem_cadastro ? '' : txt(c.cod_cliente, 12), txt(c.nome_cliente, 120), txt(c.cidade, 80), c.finalidade, c.data_teste, txt(c.motivo, 500),
              c.sem_cadastro ? txt(c.cnpj, 20) || null : null, c.sem_cadastro ? txt(c.contato, 80) || null : null, c.sem_cadastro ? txt(c.telefone, 30) || null : null,
              br ? c.brinde_ocasiao : null, br ? c.brinde_pessoas : null, br ? c.brinde_porte : null, br ? c.brinde_un : null).run();
          // cliente sem cadastro (prospecção): guarda os dados para sugerir da próxima vez
          if (c.sem_cadastro && !c.proprio && txt(c.nome_cliente)) {
            const nm = txt(c.nome_cliente, 120).toUpperCase();
            const ja = await db.prepare('SELECT id FROM clientes_novos WHERE nome=?').bind(nm).first();
            if (ja) await db.prepare('UPDATE clientes_novos SET cnpj=COALESCE(NULLIF(?,\'\'),cnpj), cidade=COALESCE(NULLIF(?,\'\'),cidade), contato=COALESCE(NULLIF(?,\'\'),contato), telefone=COALESCE(NULLIF(?,\'\'),telefone) WHERE id=?')
              .bind(txt(c.cnpj, 20), txt(c.cidade, 80), txt(c.contato, 80), txt(c.telefone, 30), ja.id).run();
            else await db.prepare('INSERT INTO clientes_novos (nome, cnpj, cidade, contato, telefone, origem) VALUES (?,?,?,?,?,?)')
              .bind(nm, txt(c.cnpj, 20) || null, txt(c.cidade, 80) || null, txt(c.contato, 80) || null, txt(c.telefone, 30) || null, tec.nome).run();
          }
          const cid = rc.meta.last_row_id;
          if (!c.sem_cadastro && c.cliente_novo && /^\d+$/.test(txt(c.cod_cliente)) && txt(c.nome_cliente))
            await db.prepare('INSERT OR IGNORE INTO clientes_extra (cod, nome, origem) VALUES (?,?,?)').bind(txt(c.cod_cliente, 12), txt(c.nome_cliente, 120).toUpperCase(), tec.nome).run();
          await db.batch(c.itens.slice(0, 60).map((it) => db.prepare(`INSERT INTO sol_itens (solicitacao_id, cliente_id, cod_produto, descricao, qtd, unidade, fora_catalogo, envio, categoria, fornecedor, tamanho, detalhe, modelo, estoque_chave, repetido, motivo_rep) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .bind(id, cid, parseInt(it.cod_produto, 10) || null, txt(it.descricao, 150).toUpperCase(), Number(it.qtd), it.unidade, it.fora_catalogo ? 1 : 0,
              envioDoItem(it.unidade, it.descricao, it.categoria || 'amostra', it.cod_produto), it.categoria || 'amostra', txt(it.fornecedor, 30) || null, it.categoria === 'camiseta' ? it.tamanho : null, txt(it.detalhe, 300) || null, it.categoria === 'camiseta' ? it.modelo : null,
              chaveDoItem({ ...it, envio: envioDoItem(it.unidade, it.descricao, it.categoria || 'amostra', it.cod_produto) }), it.repetido || null, it.repetido ? txt(it.motivo_rep, 300) || null : null)));
        }
        await historico(db, id, quem, 'Solicitação criada', grupos.length > 1 ? (grupo.arte ? 'Parte dos adesivos (o pedido foi dividido: banners e adesivos andam separados)' : 'Parte dos banners (o pedido foi dividido: banners e adesivos andam separados)') : null).run();
      } catch (e) {
        await db.batch([db.prepare('DELETE FROM sol_itens WHERE solicitacao_id=?').bind(id), db.prepare('DELETE FROM sol_clientes WHERE solicitacao_id=?').bind(id), db.prepare('DELETE FROM solicitacoes WHERE id=?').bind(id)]);
        throw e;
      }
      {
        const link = new URL(req.url).origin + '/painel.html';
        const rotT = grupo.arte ? 'Adesivos' : ROT_TIPO_PED[tipo] || tipo;
        avisarEmail(env, `Nova solicitação #${id} · ${rotT} · ${tec.nome}`, {
          etiqueta: 'Nova solicitação', cor: 'amarelo', titulo: `Pedido #${id} · ${rotT}`,
          campos: [['Técnico', `<b>${escH(tec.nome)}</b>${tec.cod ? ` ${codEmail(tec.cod)}` : ''}`], ['Lançado por', lancadoPor ? escH(lancadoPor) : ''], ['Tipo', escH(rotT)]],
          secoes: clientes.map((c, i) => [c.proprio ? 'Itens' : clientes.length > 1 ? `Cliente ${i + 1}` : 'Cliente e itens', clienteEmailHTML(c)]),
          obs: txt(corpo.observacao) ? `<b>Observação:</b> ${escH(txt(corpo.observacao, 1000))}` : '',
        }, link);
      }
      ids.push(id);
    }
    return json({ ok: true, id: ids[0], ids });
  }

  if (r0 === 'solicitacoes' && !r1 && m === 'GET') {
    const papel = exigir(user);
    const where = [], args = [];
    if (papel === 'tecnico') { where.push('s.tecnico_id=?'); args.push(user.id); }
    const st = url.searchParams.get('status');
    if (st === 'ativos') where.push(`s.status IN (${ATIVOS.map(() => '?').join(',')})`), args.push(...ATIVOS);
    else if (st && STATUS[st]) { where.push('s.status=?'); args.push(st); }
    const q = txt(url.searchParams.get('q'), 60);
    if (q) {
      where.push(`(CAST(s.id AS TEXT)=? OR s.tecnico_nome LIKE ? OR CAST(s.tecnico_cod AS TEXT)=? OR s.num_orcamento=? OR s.num_nota=?
        OR EXISTS (SELECT 1 FROM sol_clientes c WHERE c.solicitacao_id=s.id AND (c.nome_cliente LIKE ? OR c.cod_cliente=?)))`);
      args.push(q.replace('#', ''), `%${q}%`, q, q, q, `%${q}%`, q);
    }
    const dias = parseInt(url.searchParams.get('dias'), 10);
    if (dias) { where.push(`s.criado_em > datetime('now', ?)`); args.push(`-${dias} days`); }
    const porPessoa = (await regrasAviso(db)).brinde_por_pessoa;
    const sql = `SELECT s.*,
        (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id AND i.repetido IS NOT NULL) n_rep,
        (SELECT SUM(c.brinde_pessoas) FROM sol_clientes c WHERE c.solicitacao_id=s.id AND c.finalidade='brinde') b_pessoas,
        (SELECT SUM(c.brinde_un) FROM sol_clientes c WHERE c.solicitacao_id=s.id AND c.finalidade='brinde') b_un,
        (SELECT COUNT(*) FROM sol_clientes c WHERE c.solicitacao_id=s.id AND c.finalidade='brinde' AND ? > 0 AND c.brinde_pessoas > 0 AND c.brinde_un > c.brinde_pessoas * ?) n_brinde_acima,
        (SELECT GROUP_CONCAT(c.nome_cliente, ' • ') FROM sol_clientes c WHERE c.solicitacao_id=s.id) clientes,
        (SELECT MIN(c.data_teste) FROM sol_clientes c WHERE c.solicitacao_id=s.id) primeira_data_teste,
        (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id) n_itens,
        (SELECT GROUP_CONCAT(DISTINCT COALESCE(i.categoria,'amostra')) FROM sol_itens i WHERE i.solicitacao_id=s.id) categorias,
        (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id AND COALESCE(i.envio, CASE i.unidade WHEN 'CX' THEN 'CIF' ELSE 'FOLDER' END)='CIF') n_cx,
        (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id AND COALESCE(i.envio, CASE i.unidade WHEN 'CX' THEN 'CIF' ELSE 'FOLDER' END)='FOLDER') n_un,
        (SELECT GROUP_CONCAT(DISTINCT c.finalidade) FROM sol_clientes c WHERE c.solicitacao_id=s.id) finalidades,
        (SELECT GROUP_CONCAT(x.qtd || '|' || x.unidade || '|' || x.descricao, '¦') FROM (SELECT i.qtd, i.unidade, i.descricao FROM sol_itens i WHERE i.solicitacao_id=s.id ORDER BY i.id LIMIT 3) x) itens_resumo,
        (SELECT GROUP_CONCAT(json_extract(c.feedback, '$.resultado') || '|' || json_extract(c.feedback, '$.nota'), ',') FROM sol_clientes c WHERE c.solicitacao_id=s.id AND c.feedback IS NOT NULL) fb_resumo,
        (SELECT COUNT(*) FROM sol_clientes c WHERE c.solicitacao_id=s.id AND c.feedback IS NULL AND c.finalidade IN ('teste','prospeccao','demonstracao','reposicao')) fb_faltam,
        (SELECT COUNT(*) FROM avisos a WHERE a.solicitacao_id=s.id AND a.tipo='comentario') n_coment,
        (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id AND i.estoque IN ('aguardando_fob','fob_pedido')) n_fob,
        (SELECT a.texto || '¦' || a.quem FROM avisos a WHERE a.solicitacao_id=s.id AND a.tipo='comentario' ORDER BY a.id DESC LIMIT 1) ult_coment,
        t.regiao, t.plt_cod, t.papel, t.retira_local
      FROM solicitacoes s LEFT JOIN tecnicos t ON t.id=s.tecnico_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 500`;
    const r = await db.prepare(sql).bind(porPessoa, porPessoa, ...args).all();
    // comentários dos diretores são só da equipe: o técnico não recebe
    r.results.forEach((x) => { delete x.trava; if (papel === 'tecnico') { delete x.n_coment; delete x.ult_coment; } });
    return json(r.results);
  }

  if (r0 === 'solicitacoes' && r1 && !r2 && m === 'GET') {
    const papel = exigir(user);
    const id = parseInt(r1, 10);
    const s = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s || (papel === 'tecnico' && s.tecnico_id !== user.id)) falha('Solicitação não encontrada.', 404);
    const [cl, it, hi, tec, anx, avs] = await db.batch([
      db.prepare('SELECT * FROM sol_clientes WHERE solicitacao_id=? ORDER BY id').bind(id),
      db.prepare('SELECT * FROM sol_itens WHERE solicitacao_id=? ORDER BY id').bind(id),
      db.prepare('SELECT * FROM historico WHERE solicitacao_id=? ORDER BY id').bind(id),
      db.prepare('SELECT id, cod, nome, gm, diretor, telefone, retira_local, papel, cidade, regiao, plt_cod, plt_nome, carga_dias, carga_horario FROM tecnicos WHERE id=?').bind(s.tecnico_id),
      db.prepare('SELECT id, tipo, nome, tamanho, enviado_por, criado_em, leitura, removido_em FROM anexos WHERE solicitacao_id=? ORDER BY id DESC').bind(id),
      db.prepare('SELECT id, tipo, texto, quem, origem, lido_em, lido_por, tratado_em, tratado_por, criado_em FROM avisos WHERE solicitacao_id=? ORDER BY id').bind(id),
    ]);
    // espelho anexado antes da leitura automática existir: lê agora uma vez e guarda
    const espSemLer = anx.results.find((a) => a.tipo === 'espelho' && a.leitura == null && !a.removido_em);
    if (espSemLer) {
      const b = await db.prepare('SELECT dados FROM anexos WHERE id=?').bind(espSemLer.id).first();
      if (b) { const l = await lerEspelhoSankhya(new Uint8Array(b.dados)); espSemLer.leitura = JSON.stringify(l); await db.prepare('UPDATE anexos SET leitura=? WHERE id=?').bind(espSemLer.leitura, espSemLer.id).run(); }
    }
    anx.results.forEach((a) => { a.leitura = lerJson(a.leitura); });
    // a equipe abriu o pedido: os comentários dos diretores nele contam como lidos
    if (['equipe', 'admin'].includes(papel) && avs.results.some((a) => !a.lido_em))
      await db.prepare("UPDATE avisos SET lido_em=datetime('now'), lido_por=? WHERE solicitacao_id=? AND lido_em IS NULL").bind(user.nome, id).run();
    // estoque da sala de cada item do Folder: quanto ficou reservado para este pedido e quanto tem disponível
    if (papel !== 'tecnico' && it.results.some((i) => i.estoque_chave)) {
      const chs = [...new Set(it.results.map((i) => i.estoque_chave).filter(Boolean))];
      const est = (await db.prepare(`SELECT id, chave, nome, un_caixa, qtd_sala, ${reservadoSQL} reservado FROM estoque_itens WHERE chave IN (${chs.map(() => '?').join(',')})`).bind(...chs).all()).results;
      const res = (await db.prepare("SELECT sol_item_id, status, SUM(qtd) q FROM estoque_reservas WHERE solicitacao_id=? GROUP BY sol_item_id, status").bind(id).all()).results;
      it.results.forEach((i) => {
        const e = est.find((x) => x.chave === i.estoque_chave);
        if (!e) return;
        const r = (st) => (res.find((x) => x.sol_item_id === i.id && x.status === st) || {}).q || 0;
        i.est = { item_id: e.id, un_caixa: e.un_caixa, na_sala: e.qtd_sala, disponivel: e.qtd_sala - e.reservado, reservado: r('reservado'), baixado: r('baixado') };
      });
    }
    it.results.forEach((i) => { i.repetido = lerJson(i.repetido); });
    const clientes = cl.results.map((c) => ({ ...c, feedback: lerJson(c.feedback), itens: it.results.filter((i) => i.cliente_id === c.id) }));
    const base = { ...s, entrega_cif: lerJson(s.entrega_cif), entrega_folder: lerJson(s.entrega_folder), contestacao: lerJson(s.contestacao), fob: lerJson(s.fob), imprimir: lerJson(s.imprimir),
      podeImprimir: papel === 'diretor' && user.quem === PEDE_IMPRESSAO && !!s.st_cif,
      clientes, historico: hi.results, tecnico: tec.results[0] || null, anexos: anx.results, avisos: avs.results };
    delete base.trava;
    // o técnico vê o espelho do próprio pedido (pode contestar até a aprovação), mas não os comentários dos diretores
    if (papel === 'tecnico') delete base.avisos;
    return json(base);
  }

  // excluir a solicitação de vez (testes, pedido lançado por engano): só administrador; apaga itens, clientes, histórico e espelhos
  if (r0 === 'solicitacoes' && r1 && !r2 && m === 'DELETE') {
    exigir(user, 'admin');
    const id = parseInt(r1, 10);
    const s = await db.prepare('SELECT id FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s) falha('Solicitação não encontrada.', 404);
    await liberarPedido(db, id, user.nome, 'Pedido excluído');
    await db.batch([
      db.prepare('DELETE FROM sol_itens WHERE solicitacao_id=?').bind(id),
      db.prepare('DELETE FROM sol_clientes WHERE solicitacao_id=?').bind(id),
      db.prepare('DELETE FROM historico WHERE solicitacao_id=?').bind(id),
      db.prepare('DELETE FROM anexos WHERE solicitacao_id=?').bind(id),
      db.prepare('DELETE FROM solicitacoes WHERE id=?').bind(id),
    ]);
    return json({ ok: true });
  }
  if (r0 === 'solicitacoes' && r1 && r2 === 'acao' && m === 'POST') {
    const papel = exigir(user);
    const id = parseInt(r1, 10), acao = corpo.acao, parte = corpo.parte === 'cif' ? 'cif' : corpo.parte === 'folder' ? 'folder' : null;
    const s = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s || (papel === 'tecnico' && s.tecnico_id !== user.id)) falha('Solicitação não encontrada.', 404);
    const pode = (...ps) => { if (!ps.includes(papel)) falha('Você não tem permissão para essa ação.', 403); };
    const quem = papel === 'tecnico' ? `Téc. ${user.nome}` : nomeDeQuem(user);
    const obs = txt(corpo.obs, 500);
    let st = { cif: s.st_cif, folder: s.st_folder };
    const sets = ["atualizado_em=datetime('now')"], args = [];
    let nomeAcao = '', detalhe = obs, statusFinal = null, arte = s.arte, aprovadoAgora = !!s.aprovado_em;
    const exigeArte = (...de) => { if (!s.arte) falha('Este pedido não tem adesivo.'); if (!de.includes(s.arte)) falha('O adesivo não está nessa etapa.'); if (!ativo) falha('Este pedido não está em andamento.'); };
    const exigeParte = (de) => {
      if (!parte || !st[parte]) falha('Escolha a parte do pedido (CX ou Folder).');
      if (st[parte] !== de) falha(`A parte ${ROT_PARTE[parte]} está em "${ROT_ETAPA[st[parte]]}".`);
    };
    const avancar = (para) => { st[parte] = para; };
    const ativo = ATIVOS.includes(s.status);
    if (acao === 'assumir') {
      pode('equipe', 'admin'); if (!ativo) falha('Este pedido não está em andamento.');
      sets.push('responsavel_id=?', 'responsavel_nome=?'); args.push(user.id, user.nome);
      nomeAcao = 'Assumiu o pedido';
      if (s.responsavel_id && s.responsavel_id !== user.id) detalhe = `No lugar de ${s.responsavel_nome} (${STATUS[s.status]})` + (obs ? ` — ${obs}` : '');
    } else if (acao === 'lancar') {
      pode('equipe', 'admin'); if (['recusado', 'cancelado'].includes(s.status)) falha('Este pedido não está em andamento.');
      exigeParte('pedido');
      if (parte === 'folder' && s.arte && s.arte !== 'sala') falha('O adesivo ainda não chegou na sala.');
      if (parte === 'cif') {
        const esp = await db.prepare("SELECT id FROM anexos WHERE solicitacao_id=? AND tipo='espelho' LIMIT 1").bind(id).first();
        if (!esp) falha('Anexe o PDF do espelho do orçamento: ao anexar, a parte CX fica lançada.');
      }
      // Folder separado depois que o pedido já foi aprovado segue direto como aprovado
      avancar(s.aprovado_em ? 'aprovado' : 'lancado'); nomeAcao = parte === 'cif' ? 'Lançou a parte CX (espelho anexado)' : 'Separou a parte Folder';
      if (!s.responsavel_id) { sets.push('responsavel_id=?', 'responsavel_nome=?'); args.push(user.id, user.nome); }
    } else if (acao === 'aprovar' && s.arte && s.arte !== 'sala') {
      pode('diretor', 'admin', 'equipe'); exigeArte('aprov_modelo'); // equipe: só em situação especial, no lugar da diretoria
      if (papel === 'equipe' && !obs) falha('Escreva por que a equipe está aprovando no lugar da diretoria.');
      arte = 'orcamento'; aprovadoAgora = true;
      sets.push('aprovado_por=?', "aprovado_em=datetime('now')"); args.push(papel === 'equipe' ? `${quem} (equipe, no lugar da diretoria)` : user.nome);
      nomeAcao = papel === 'equipe' ? 'Aprovou o modelo do adesivo no lugar da diretoria' : 'Aprovou o modelo do adesivo'; detalhe = obs || 'Segue para o orçamento da gráfica';
    } else if (acao === 'recusar_modelo') {
      pode('diretor', 'admin', 'equipe'); exigeArte('aprov_modelo');
      if (!obs) falha('Conte o que precisa mudar no modelo.');
      arte = 'modelo'; nomeAcao = papel === 'equipe' ? 'Pediu ajuste no modelo no lugar da diretoria' : 'Pediu ajuste no modelo do adesivo';
    } else if (acao === 'orcamento_ok') {
      pode('equipe', 'admin'); exigeArte('orcamento');
      const prev = new Date(Date.now() + 7 * 864e5 - 3 * 36e5).toISOString().slice(0, 10); // hoje (Brasília) + 7 dias
      arte = 'grafica'; sets.push('arte_prev=?'); args.push(prev);
      nomeAcao = 'Orçamento da gráfica aprovado pelo diretor'; detalhe = obs || `Em produção na gráfica · previsão ${prev.split('-').reverse().join('/')}`;
    } else if (acao === 'orcamento_recusado') {
      pode('equipe', 'admin'); exigeArte('orcamento');
      arte = 'modelo'; aprovadoAgora = false; sets.push('aprovado_por=NULL', 'aprovado_em=NULL');
      nomeAcao = 'Diretor recusou o orçamento da gráfica'; detalhe = obs || 'Volta para o modelo';
    } else if (acao === 'chegou') {
      pode('equipe', 'admin'); exigeArte('grafica');
      arte = 'sala'; nomeAcao = 'O adesivo chegou na sala'; detalhe = obs || 'Segue como Folder';
    } else if (acao === 'ja_tem') {
      pode('equipe', 'admin'); exigeArte('modelo', 'aprov_modelo');
      arte = 'sala'; nomeAcao = 'O adesivo já tem na sala'; detalhe = obs || 'Pula a arte e a gráfica e segue como Folder';
    } else if (acao === 'aprovar') {
      pode('diretor', 'admin', 'equipe'); // equipe: só em situação especial, no lugar da diretoria (com motivo, fica registrado)
      if (papel === 'equipe' && !obs) falha('Escreva por que a equipe está aprovando no lugar da diretoria.');
      if (s.aprovado_em || statusGeral(st.cif, st.folder, false) !== 'aguardando_aprovacao' || !ativo) falha(st.cif ? 'O pedido só pode ser aprovado depois que a equipe anexar o espelho do orçamento.' : 'O pedido só pode ser aprovado depois que a equipe separar o Folder.');
      for (const k of ['cif', 'folder']) if (st[k] === 'lancado') st[k] = 'aprovado'; // Folder ainda não separado continua em "Pedido" até a equipe separar
      sets.push('aprovado_por=?', "aprovado_em=datetime('now')"); args.push(papel === 'equipe' ? `${quem} (equipe, no lugar da diretoria)` : quem); aprovadoAgora = true;
      nomeAcao = papel === 'equipe' ? 'Aprovou no lugar da diretoria' : 'Aprovou';
      if (corpo.imprimir && st.cif && papel === 'diretor' && user.quem === PEDE_IMPRESSAO) { // diretor pediu o espelho impresso na mesa dele (só um aviso para a equipe)
        sets.push('imprimir=?'); args.push(JSON.stringify({ quem, quando: agoraTxt() }));
        detalhe = [obs, 'Pediu o espelho impresso na mesa'].filter(Boolean).join(' · ');
      }
    } else if (acao === 'recusar') {
      pode('diretor', 'admin', 'equipe'); if (!['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status)) falha('Só dá para recusar antes da aprovação.');
      if (papel === 'equipe' && s.status !== 'aguardando_aprovacao') falha('A equipe só recusa no lugar da diretoria quando o pedido está aguardando aprovação.');
      if (papel === 'equipe' && s.arte && s.arte !== 'sala') falha('No adesivo, a equipe aprova o modelo ou pede ajuste.');
      if (!obs) falha('Informe o motivo da recusa.');
      sets.push('motivo_recusa=?'); args.push(obs); statusFinal = 'recusado'; nomeAcao = papel === 'equipe' ? 'Recusou no lugar da diretoria' : 'Recusou';
    } else if (acao === 'confirmar') {
      pode('equipe', 'admin'); exigeParte('aprovado'); avancar('confirmado'); nomeAcao = `Confirmou no sistema a parte ${ROT_PARTE[parte]}`;
    } else if (acao === 'carregar') {
      pode('equipe', 'admin'); exigeParte('confirmado');
      if (parte === 'folder') { // não dá para enviar o que ainda não chegou na sala
        const fob = await db.prepare("SELECT descricao FROM sol_itens WHERE solicitacao_id=? AND estoque IN ('aguardando_fob','fob_pedido') LIMIT 1").bind(id).first();
        if (fob) falha(`"${fob.descricao}" ainda está aguardando a caixa FOB. Quando ela chegar, marque "Chegou a caixa FOB" no pedido.`);
      }
      avancar('carregamento'); nomeAcao = `Parte ${ROT_PARTE[parte]} aguardando carregamento`;
    } else if (acao === 'entregar') {
      pode('tecnico', 'admin'); exigeParte('carregamento');
      const rel = { completo: !!corpo.completo, faltou: txt(corpo.faltou, 300), errado: txt(corpo.errado, 300), obs };
      if (!rel.completo && !rel.faltou && !rel.errado && !obs) falha('Conte o que faltou ou veio errado.');
      sets.push(`entrega_${parte}=?`); args.push(JSON.stringify({ ...rel, quando: new Date().toISOString().replace('T', ' ').slice(0, 19), quem }));
      avancar('entregue');
      nomeAcao = `Confirmou a entrega da parte ${ROT_PARTE[parte]}` + (rel.completo ? '' : ' (com problema)');
      detalhe = rel.completo ? (obs || 'Recebeu tudo certo') : [rel.faltou && `Faltou: ${rel.faltou}`, rel.errado && `Erro da equipe: ${rel.errado}`, obs].filter(Boolean).join(' · ');
    } else if (acao === 'cancelar') {
      pode('equipe', 'admin', 'tecnico'); if (!ativo) falha('Este pedido não está em andamento.');
      if (papel === 'tecnico' && !['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status)) falha('Só é possível cancelar antes da aprovação. Fale com a equipe.');
      statusFinal = 'cancelado'; nomeAcao = 'Cancelou';
    } else if (acao === 'reabrir') {
      pode('admin'); if (!['recusado', 'cancelado', 'concluido'].includes(s.status)) falha('Só dá para reabrir pedido recusado, cancelado ou entregue.');
      for (const k of ['cif', 'folder']) if (st[k]) st[k] = 'pedido';
      sets.push('aprovado_por=NULL', 'aprovado_em=NULL'); aprovadoAgora = false; if (s.arte) { arte = 'modelo'; sets.push('arte_prev=NULL'); } nomeAcao = 'Reabriu';
    } else if (acao === 'contestar') {
      pode('tecnico', 'admin');
      if (!['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status)) falha('Só dá para contestar o espelho antes da aprovação. Depois, use "Teve problema" na entrega.');
      const esp = await db.prepare("SELECT id FROM anexos WHERE solicitacao_id=? AND tipo='espelho' LIMIT 1").bind(id).first();
      if (!esp) falha('Ainda não há espelho anexado.');
      if (!obs) falha('Conte o que está errado no espelho.');
      sets.push('contestacao=?'); args.push(JSON.stringify({ texto: obs, quem, quando: new Date().toISOString().replace('T', ' ').slice(0, 19) }));
      nomeAcao = 'Contestou o espelho';
    } else if (acao === 'impresso') {
      pode('equipe', 'admin'); if (!s.imprimir) falha('Não há pedido de impressão neste pedido.');
      sets.push('imprimir=NULL'); nomeAcao = 'Imprimiu o espelho e deixou na mesa';
      try { const q = JSON.parse(s.imprimir).quem; if (q) detalhe = obs || `Pedido por ${q}`; } catch {}
    } else if (acao === 'resolver_contestacao') {
      pode('equipe', 'admin'); if (!s.contestacao) falha('Não há contestação aberta.');
      sets.push('contestacao=NULL'); nomeAcao = 'Resolveu a contestação do espelho';
    } else if (acao === 'comentar') {
      if (!obs) falha('Escreva o comentário.'); nomeAcao = 'Comentou';
    } else falha('Ação desconhecida.');
    if (!['assumir', 'comentar', 'recusar', 'cancelar', 'contestar', 'resolver_contestacao', 'impresso'].includes(acao)) { sets.push('st_cif=?', 'st_folder=?'); args.push(st.cif, st.folder); }
    if (arte !== s.arte) { sets.push('arte=?'); args.push(arte); }
    const novo = statusFinal || (['assumir', 'comentar', 'contestar', 'resolver_contestacao', 'impresso'].includes(acao) ? s.status : statusPedido(st.cif, st.folder, aprovadoAgora, arte));
    sets.push('status=?'); args.push(novo);
    await db.batch([db.prepare(`UPDATE solicitacoes SET ${sets.join(', ')} WHERE id=?`).bind(...args, id), historico(db, id, quem, nomeAcao, detalhe)]);
    // estoque da sala: aprovado reserva, recusado/cancelado libera, Folder liberado para carregamento dá baixa
    if (acao === 'aprovar') await reservarPedido(db, id, quem); // aprovar o modelo do adesivo também aprova o pedido
    if (['recusado', 'cancelado'].includes(novo)) await liberarPedido(db, id, quem, novo === 'recusado' ? 'Pedido recusado' : 'Pedido cancelado');
    if (acao === 'carregar' && parte === 'folder') await baixarPedido(db, id, quem);
    // aviso no celular do técnico: pedido aprovado e saiu para entrega
    if (acao === 'aprovar') await notificar(env, 'tec_pedido', [alvoTec(s.tecnico_id)], { titulo: `Seu pedido #${id} foi aprovado`, corpo: `${ROT_TIPO_PED[s.tipo] || 'Pedido'} aprovado pela diretoria.`, url: '/?ir=pedido&id=' + id });
    if (papel === 'equipe' && ['aprovar', 'recusar', 'recusar_modelo'].includes(acao)) { // a diretoria fica sabendo quando a equipe decide no lugar dela
      const dirN = QUEM_DIRETOR.find((q) => q.toLowerCase() === String(s.diretor || '').toLowerCase());
      const alvos = dirN ? ['dir:' + dirN] : QUEM_DIRETOR.map((q) => 'dir:' + q);
      await notificar(env, 'dir_equipe', alvos, { titulo: s.arte && s.arte !== 'sala' ? `Adesivo #${id}: ${acao === 'aprovar' ? 'modelo aprovado' : 'ajuste pedido'} pela equipe` : `Pedido #${id} ${acao === 'aprovar' ? 'aprovado' : 'recusado'} pela equipe`, corpo: `${quem}, no lugar da diretoria: ${txt(obs, 120)}`, url: '/painel.html?ir=pedido&id=' + id });
    }
    if (acao === 'carregar') await notificar(env, 'tec_pedido', [alvoTec(s.tecnico_id)], { titulo: `Seu pedido #${id} saiu para entrega`, corpo: parte && s.st_cif && s.st_folder ? `A parte ${ROT_PARTE[parte]} foi liberada para o carregamento.` : 'Liberado para o carregamento.', url: '/?ir=pedido&id=' + id });
    // avisos por e-mail para a equipe Institucional
    const link = new URL(req.url).origin + '/painel.html';
    const camposE = [['Técnico', `<b>${escH(s.tecnico_nome)}</b>${s.tecnico_cod ? ` ${codEmail(s.tecnico_cod)}` : ''}`], ['Tipo', escH(ROT_TIPO_PED[s.tipo] || s.tipo)]];
    const aviso = (assunto, etiqueta, cor, titulo, mensagens, extra = []) => avisarEmail(env, assunto, { etiqueta, cor, titulo, campos: [...camposE, ...extra], mensagens: mensagens.filter(Boolean) }, link);
    if (acao === 'aprovar') aviso(`Pedido #${id} aprovado por ${quem}`, 'Aprovado', 'verde', `Pedido #${id} aprovado`,
      [s.arte && s.arte !== 'sala' ? 'Modelo do adesivo aprovado: segue para o orçamento da gráfica.' : 'As partes seguem para confirmar no sistema.', corpo.imprimir && st.cif && user.login === PEDE_IMPRESSAO ? '<b>Pediu o espelho impresso na mesa dele.</b>' : ''], [['Aprovado por', escH(papel === 'equipe' ? `${quem} (equipe, no lugar da diretoria) — ${obs}` : quem)]]);
    if (acao === 'recusar_modelo') aviso(`Pedido #${id}: ajuste no modelo do adesivo`, 'Ajuste no modelo', 'laranja', `Pedido #${id} · ajuste no modelo do adesivo`, [`<b>${escH(quem)} pediu:</b> ${escH(obs)}`]);
    if (acao === 'recusar') aviso(`Pedido #${id} recusado por ${quem}`, 'Recusado', 'vermelho', `Pedido #${id} recusado`, [`<b>Motivo:</b> ${escH(obs)}`], [['Recusado por', escH(papel === 'equipe' ? `${quem} (equipe, no lugar da diretoria)` : quem)]]);
    if (acao === 'contestar') aviso(`Espelho contestado · pedido #${id}`, 'Espelho contestado', 'laranja', `Pedido #${id} · espelho contestado`, [`<b>O técnico escreveu:</b> ${escH(obs)}`]);
    if (acao === 'entregar' && !corpo.completo) aviso(`Entrega com problema · pedido #${id} (${ROT_PARTE[parte]})`, 'Entrega com problema', 'vermelho', `Pedido #${id} · entrega com problema (${ROT_PARTE[parte]})`,
      [corpo.faltou ? `<b>Faltou:</b> ${escH(txt(corpo.faltou, 300))}` : '', corpo.errado ? `<b>Veio errado:</b> ${escH(txt(corpo.errado, 300))}` : '', obs ? `<b>Observação:</b> ${escH(obs)}` : '']);
    return json({ ok: true, status: novo });
  }

  // espelho do orçamento (PDF gerado no Sankhya): a equipe anexa, a diretoria e a equipe veem
  if (r0 === 'solicitacoes' && r1 && r2 === 'espelho' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const s = await db.prepare('SELECT id FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s) falha('Solicitação não encontrada.', 404);
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length) falha('Arquivo vazio.');
    if (buf.length > 1900000) falha('O PDF passa de 1,9 MB. Gere o espelho de novo ou reduza o arquivo.');
    if (String.fromCharCode(...buf.slice(0, 4)) !== '%PDF') falha('O arquivo precisa ser um PDF.');
    const nome = txt(decodeURIComponent(req.headers.get('x-nome') || 'espelho.pdf'), 120);
    const sol = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    const extra = [];
    if (sol.st_cif === 'pedido' && ATIVOS.includes(sol.status)) {
      const novo = statusGeral('lancado', sol.st_folder, !!sol.aprovado_em);
      // espelho gerado pelo robô (ponte) não escolhe ninguém: alguém da equipe assume o pedido depois
      const auto = req.headers.get('x-automatico') === '1';
      extra.push(auto
        ? db.prepare("UPDATE solicitacoes SET st_cif='lancado', status=?, atualizado_em=datetime('now') WHERE id=?").bind(novo, id)
        : db.prepare("UPDATE solicitacoes SET st_cif='lancado', status=?, responsavel_id=COALESCE(responsavel_id, ?), responsavel_nome=COALESCE(responsavel_nome, ?), atualizado_em=datetime('now') WHERE id=?").bind(novo, user.id, user.nome, id));
      extra.push(historico(db, id, auto ? 'Sistema' : user.nome, auto ? 'Espelho gerado com os dados do Sankhya' : 'Lançou a parte CX (espelho anexado)', 'Enviado para a aprovação da diretoria'));
    }
    await db.batch([
      ...extra,
      db.prepare("INSERT INTO anexos (solicitacao_id, tipo, nome, tamanho, dados, enviado_por, leitura) VALUES (?, 'espelho', ?, ?, ?, ?, ?)").bind(id, nome, buf.length, buf, user.nome, JSON.stringify(await lerEspelhoSankhya(buf))),
      db.prepare('UPDATE solicitacoes SET contestacao=NULL WHERE id=?').bind(id), // espelho corrigido encerra a contestação
      historico(db, id, user.nome, 'Anexou o espelho do orçamento', nome),
    ]);
    return json({ ok: true });
  }
  // nota fiscal (DANFE em PDF), anexada pelo robô do Sankhya quando o pedido é faturado. O técnico também vê.
  if (r0 === 'solicitacoes' && r1 && r2 === 'nota_fiscal' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const sol = await db.prepare('SELECT id, tecnico_id, num_nota FROM solicitacoes WHERE id=?').bind(id).first();
    if (!sol) falha('Solicitação não encontrada.', 404);
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length) falha('Arquivo vazio.');
    if (buf.length > 1900000) falha('O PDF passa de 1,9 MB.');
    if (String.fromCharCode(...buf.slice(0, 4)) !== '%PDF') falha('O arquivo precisa ser um PDF.');
    const nome = txt(decodeURIComponent(req.headers.get('x-nome') || 'nota_fiscal.pdf'), 120);
    const nf = txt(decodeURIComponent(req.headers.get('x-nf') || ''), 20).replace(/\D/g, '');
    // a mesma nota não entra duas vezes (o robô roda de novo todo dia)
    if (await db.prepare("SELECT 1 FROM anexos WHERE solicitacao_id=? AND tipo='nota_fiscal' AND nome=?").bind(id, nome).first()) return json({ ok: true, ja: true });
    const nums = new Set(String(sol.num_nota || '').split(/[,\s]+/).filter(Boolean)); if (nf) nums.add(nf);
    await db.batch([
      db.prepare("INSERT INTO anexos (solicitacao_id, tipo, nome, tamanho, dados, enviado_por) VALUES (?, 'nota_fiscal', ?, ?, ?, ?)").bind(id, nome, buf.length, buf, user.nome),
      db.prepare("UPDATE solicitacoes SET num_nota=?, atualizado_em=datetime('now') WHERE id=?").bind([...nums].join(', ') || null, id),
      historico(db, id, user.nome, 'Nota fiscal anexada', nf ? `NF ${nf}` : nome),
    ]);
    await notificar(env, 'tec_pedido', [alvoTec(sol.tecnico_id)], { titulo: `Nota fiscal do pedido #${id}`, corpo: nf ? `A NF ${nf} já está no pedido.` : 'A nota fiscal já está no pedido.', url: '/?ir=pedido&id=' + id });
    return json({ ok: true });
  }
  // número do pedido no Sankhya (Nro. Único) que o robô achou para a solicitação
  if (r0 === 'solicitacoes' && r1 && r2 === 'sankhya' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const sol = await db.prepare('SELECT id, num_orcamento FROM solicitacoes WHERE id=?').bind(id).first();
    if (!sol) falha('Solicitação não encontrada.', 404);
    const nums = new Set(String(sol.num_orcamento || '').split(/[,\s]+/).filter(Boolean));
    for (const n of (Array.isArray(corpo.nunotas) ? corpo.nunotas : [])) if (/^\d{3,12}$/.test(String(n))) nums.add(String(n));
    await db.prepare('UPDATE solicitacoes SET num_orcamento=? WHERE id=?').bind([...nums].join(', ') || null, id).run();
    return json({ ok: true });
  }
  // modelo do adesivo (PDF): anexar manda o pedido para a aprovação da diretoria
  if (r0 === 'solicitacoes' && r1 && r2 === 'modelo' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const sol = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    if (!sol) falha('Solicitação não encontrada.', 404);
    if (!sol.arte || !['modelo', 'aprov_modelo'].includes(sol.arte) || !ATIVOS.includes(sol.status)) falha('Este pedido não está esperando o modelo do adesivo.');
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length) falha('Arquivo vazio.');
    if (buf.length > 1900000) falha('O PDF passa de 1,9 MB. Reduza o arquivo.');
    if (String.fromCharCode(...buf.slice(0, 4)) !== '%PDF') falha('O arquivo precisa ser um PDF.');
    const nome = txt(decodeURIComponent(req.headers.get('x-nome') || 'modelo.pdf'), 120);
    await db.batch([
      db.prepare("INSERT INTO anexos (solicitacao_id, tipo, nome, tamanho, dados, enviado_por) VALUES (?, 'modelo', ?, ?, ?, ?)").bind(id, nome, buf.length, buf, user.nome),
      db.prepare("UPDATE solicitacoes SET arte='aprov_modelo', status='aguardando_aprovacao', responsavel_id=COALESCE(responsavel_id, ?), responsavel_nome=COALESCE(responsavel_nome, ?), atualizado_em=datetime('now') WHERE id=?").bind(user.id, user.nome, id),
      historico(db, id, user.nome, 'Anexou o modelo do adesivo', `${nome} · enviado para a aprovação da diretoria`),
    ]);
    return json({ ok: true });
  }
  if (r0 === 'anexos' && r1 && m === 'GET') {
    const papelA = exigir(user);
    const a = await db.prepare('SELECT a.nome, a.dados, a.removido_em, s.tecnico_id FROM anexos a JOIN solicitacoes s ON s.id=a.solicitacao_id WHERE a.id=?').bind(parseInt(r1, 10)).first();
    if (!a || (papelA === 'tecnico' && a.tecnico_id !== user.id)) falha('Arquivo não encontrado.', 404);
    if (a.removido_em) falha(`Este PDF foi removido em ${a.removido_em.slice(8, 10)}/${a.removido_em.slice(5, 7)}/${a.removido_em.slice(0, 4)} pela limpeza automática, para economizar espaço. Os dados do pedido continuam.`, 410);
    const bytes = a.dados instanceof ArrayBuffer ? new Uint8Array(a.dados) : new Uint8Array(a.dados);
    return new Response(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${encodeURIComponent(a.nome || 'espelho.pdf')}"`, 'cache-control': 'no-store' } });
  }
  if (r0 === 'anexos' && r1 && m === 'DELETE') {
    exigir(user, 'equipe', 'admin');
    const a = await db.prepare('SELECT solicitacao_id, nome, tipo FROM anexos WHERE id=?').bind(parseInt(r1, 10)).first();
    if (!a) falha('Arquivo não encontrado.', 404);
    await db.batch([db.prepare('DELETE FROM anexos WHERE id=?').bind(parseInt(r1, 10)), historico(db, a.solicitacao_id, user.nome, a.tipo === 'modelo' ? 'Removeu o modelo do adesivo' : a.tipo === 'nota_fiscal' ? 'Removeu a nota fiscal' : 'Removeu o espelho', a.nome)]);
    if (a.tipo === 'espelho') { // sem espelho nenhum e ainda sem aprovação: a parte CX volta para "Pedido" e sai da fila da diretoria
      const resta = await db.prepare("SELECT 1 FROM anexos WHERE solicitacao_id=? AND tipo='espelho'").bind(a.solicitacao_id).first();
      const sol = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(a.solicitacao_id).first();
      if (!resta && sol && sol.st_cif === 'lancado' && !sol.aprovado_em && ATIVOS.includes(sol.status))
        await db.prepare("UPDATE solicitacoes SET st_cif='pedido', status=?, atualizado_em=datetime('now') WHERE id=?").bind(statusPedido('pedido', sol.st_folder, false, sol.arte), a.solicitacao_id).run();
    }
    if (a.tipo === 'modelo') { // sem modelo nenhum, sai da fila da diretoria
      const resta = await db.prepare("SELECT 1 FROM anexos WHERE solicitacao_id=? AND tipo='modelo'").bind(a.solicitacao_id).first();
      if (!resta) await db.prepare("UPDATE solicitacoes SET arte='modelo', status='aguardando_lancamento' WHERE id=? AND arte='aprov_modelo'").bind(a.solicitacao_id).run();
    }
    return json({ ok: true });
  }
  // diretores comentam o pedido para a equipe (o técnico não vê)
  if (r0 === 'solicitacoes' && r1 && r2 === 'aviso' && m === 'POST') {
    exigir(user, 'diretor', 'admin', 'supervisor');
    const id = parseInt(r1, 10), texto = txt(corpo.texto, 600);
    if (corpo.tipo && corpo.tipo !== 'comentario') falha('Ação desconhecida.');
    const s = await db.prepare('SELECT id FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s) falha('Solicitação não encontrada.', 404);
    if (!texto) falha('Escreva o comentário.');
    await db.prepare("INSERT INTO avisos (solicitacao_id, tipo, texto, quem, origem) VALUES (?, 'comentario', ?, ?, ?)").bind(id, texto, nomeDeQuem(user), user.papel).run();
    return json({ ok: true });
  }
  // comentários dos diretores ainda não tratados (cartão da tela inicial da equipe)
  if (r0 === 'avisos' && !r1 && m === 'GET') {
    exigir(user, 'equipe', 'admin');
    const r = await db.prepare(`SELECT a.id, a.solicitacao_id, a.tipo, a.texto, a.quem, a.origem, a.lido_em, a.criado_em, s.tecnico_nome
      FROM avisos a JOIN solicitacoes s ON s.id=a.solicitacao_id WHERE a.tratado_em IS NULL ORDER BY a.id DESC LIMIT 60`).all();
    return json(r.results);
  }
  // a equipe marca o aviso como tratado: some do cartão e fica registrado no pedido
  if (r0 === 'avisos' && r1 && r2 === 'tratar' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const a = await db.prepare('SELECT id, tratado_em FROM avisos WHERE id=?').bind(parseInt(r1, 10) || 0).first();
    if (!a) falha('Aviso não encontrado.', 404);
    if (a.tratado_em) return json({ ok: true });
    await db.prepare("UPDATE avisos SET tratado_em=datetime('now'), tratado_por=?, lido_em=COALESCE(lido_em, datetime('now')), lido_por=COALESCE(lido_por, ?) WHERE id=?").bind(user.nome, user.nome, a.id).run();
    return json({ ok: true });
  }
  // feedback do teste: depois da entrega, o técnico conta como o produto foi no cliente
  if (r0 === 'solicitacoes' && r1 && r2 === 'feedback' && m === 'POST') {
    const papel = exigir(user, 'tecnico', 'admin');
    const id = parseInt(r1, 10);
    const s = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s || (papel === 'tecnico' && s.tecnico_id !== user.id)) falha('Solicitação não encontrada.', 404);
    if (s.tipo !== 'amostra') falha('O feedback é só para pedidos de amostras.');
    if (s.st_cif !== 'entregue' && s.st_folder !== 'entregue') falha('O feedback abre depois que o pedido for entregue.');
    const c = await db.prepare('SELECT id, nome_cliente, finalidade FROM sol_clientes WHERE id=? AND solicitacao_id=?').bind(parseInt(corpo.cliente_id, 10) || 0, id).first();
    if (!c) falha('Cliente não encontrado neste pedido.');
    if (c.finalidade === 'brinde') falha('Brinde não tem feedback de teste.');
    const nota = parseInt(corpo.nota, 10), resultado = corpo.resultado;
    if (!(nota >= 1 && nota <= 5)) falha('Dê uma nota de 1 a 5 para o desempenho do produto.');
    if (!['aprovado', 'reprovado'].includes(resultado)) falha('Diga se o produto foi aprovado ou não.');
    const quem = papel === 'tecnico' ? `Téc. ${user.nome}` : user.nome;
    const fb = { nota, resultado, comentario: txt(corpo.comentario, 600), quando: agoraTxt(), quem };
    await db.batch([db.prepare('UPDATE sol_clientes SET feedback=? WHERE id=?').bind(JSON.stringify(fb), c.id),
      historico(db, id, quem, 'Enviou o feedback do teste', `${c.nome_cliente}: ${resultado === 'aprovado' ? 'aprovado' : 'não aprovado'} · nota ${nota}${fb.comentario ? ' · ' + fb.comentario : ''}`)]);
    return json({ ok: true });
  }
  // ================= estoque da sala =================
  // técnico e painel: quanto tem disponível de cada item (para mostrar "Na sala: X" na solicitação) e as listas de banners e adesivos
  if (r0 === 'estoque' && r1 === 'disponivel' && m === 'GET') {
    exigir(user);
    const r = (await db.prepare(`SELECT chave, categoria, cod_produto, nome, embalagem, qtd_sala - ${reservadoSQL} disp FROM estoque_itens WHERE ativo=1`).all()).results;
    return json({ disp: Object.fromEntries(r.map((x) => [x.chave, Math.max(0, x.disp)])),
      // peças com código: o nome que a equipe deu no estoque é o que o técnico vê e pede (o código continua o mesmo)
      nomes: Object.fromEntries(r.filter((x) => x.categoria === 'peca' && x.cod_produto).map((x) => [x.chave, x.nome])),
      lista: r.filter((x) => ['banner', 'adesivo'].includes(x.categoria)).map((x) => ({ chave: x.chave, categoria: x.categoria, nome: x.nome, embalagem: x.embalagem, disp: Math.max(0, x.disp) })) });
  }
  if (r0 === 'estoque' && !r1 && m === 'GET') {
    exigir(user, 'equipe', 'admin');
    const r = await db.prepare(`SELECT estoque_itens.*, ${reservadoSQL} reservado,
        (SELECT m.tipo || '¦' || COALESCE(m.origem,'') || '¦' || COALESCE(m.solicitacao_id,'') || '¦' || m.criado_em FROM estoque_movs m WHERE m.item_id=estoque_itens.id ORDER BY m.id DESC LIMIT 1) ult
      FROM estoque_itens ORDER BY ativo DESC, categoria, nome`).all();
    return json(r.results);
  }
  if (r0 === 'estoque' && /^\d+$/.test(r1 || '') && !r2 && m === 'GET') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const e = await db.prepare(`SELECT estoque_itens.*, ${reservadoSQL} reservado FROM estoque_itens WHERE id=?`).bind(id).first();
    if (!e) falha('Item não encontrado.', 404);
    const [mv, rs] = await db.batch([
      db.prepare('SELECT * FROM estoque_movs WHERE item_id=? ORDER BY id DESC LIMIT 200').bind(id),
      db.prepare("SELECT r.solicitacao_id, r.qtd, s.tecnico_nome, s.status FROM estoque_reservas r JOIN solicitacoes s ON s.id=r.solicitacao_id WHERE r.item_id=? AND r.status='reservado' ORDER BY r.id").bind(id),
    ]);
    const aguardando = (await db.prepare(`SELECT i.solicitacao_id, i.qtd, i.estoque, s.tecnico_nome FROM sol_itens i JOIN solicitacoes s ON s.id=i.solicitacao_id
      WHERE i.estoque_chave=? AND i.estoque IN ('aguardando_fob','fob_pedido') AND s.status NOT IN ('recusado','cancelado') ORDER BY i.id`).bind(e.chave).all()).results;
    return json({ ...e, movs: mv.results, reservas: rs.results, aguardando });
  }
  // cadastrar ou editar um item (banners e adesivos da sala, ou um produto pelo código Sankhya)
  if (r0 === 'estoque' && r1 === 'itens' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r2, 10) || 0;
    const nome = txt(corpo.nome, 150).toUpperCase(), cat = corpo.categoria, emb = txt(corpo.embalagem, 40) || null;
    const unc = corpo.un_caixa === '' || corpo.un_caixa == null ? null : parseInt(corpo.un_caixa, 10);
    const min = corpo.minimo === '' || corpo.minimo == null ? null : parseInt(corpo.minimo, 10);
    if (unc != null && !(unc >= 1 && unc <= 999)) falha('Unidades por caixa: use um número de 1 a 999 (ou deixe em branco).');
    if (min != null && !(min >= 0 && min <= 99999)) falha('Estoque mínimo inválido.');
    if (id) {
      const e = await db.prepare('SELECT id FROM estoque_itens WHERE id=?').bind(id).first(); if (!e) falha('Item não encontrado.', 404);
      if (!nome) falha('Informe o nome do item.');
      await db.prepare('UPDATE estoque_itens SET nome=?, embalagem=?, un_caixa=?, minimo=?, ativo=? WHERE id=?').bind(nome, emb, unc, min, corpo.ativo === false ? 0 : 1, id).run();
      return json({ ok: true, id });
    }
    if (!CAT_ESTOQUE.includes(cat)) falha('Escolha o tipo do item.');
    if (!nome) falha('Informe o nome do item.');
    const cod = parseInt(corpo.cod_produto, 10) || null;
    const chave = chaveEstoque(cat, cod, nome, emb);
    if (await db.prepare('SELECT id FROM estoque_itens WHERE chave=?').bind(chave).first()) falha('Esse item já está no estoque.');
    const r = await db.prepare('INSERT INTO estoque_itens (chave, categoria, cod_produto, nome, embalagem, un_caixa, minimo) VALUES (?,?,?,?,?,?,?)')
      .bind(chave, cat, cod, nome, emb, unc ?? (cat === 'amostra' ? unCaixaPadrao(nome + ' ' + (emb || '')) : null), min).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }
  // excluir um item cadastrado errado (equipe/admin): apaga o item e as movimentações dele.
  // Não deixa se estiver reservado para um pedido em andamento (aí primeiro resolve o pedido, ou só inativa o item).
  if (r0 === 'estoque' && r1 === 'itens' && /^\d+$/.test(r2 || '') && m === 'DELETE') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r2, 10);
    const e = await db.prepare('SELECT id, nome FROM estoque_itens WHERE id=?').bind(id).first(); if (!e) falha('Item não encontrado.', 404);
    const res = await db.prepare("SELECT COUNT(*) n, GROUP_CONCAT(DISTINCT solicitacao_id) p FROM estoque_reservas WHERE item_id=? AND status='reservado'").bind(id).first();
    if (res && res.n) falha(`Este item está reservado para o pedido ${String(res.p).split(',').map((x) => '#' + x).join(', ')}. Resolva o pedido primeiro ou apenas inative o item.`, 409);
    await db.batch([
      db.prepare('DELETE FROM estoque_movs WHERE item_id=?').bind(id),
      db.prepare('DELETE FROM estoque_reservas WHERE item_id=?').bind(id),
      db.prepare('DELETE FROM estoque_itens WHERE id=?').bind(id),
    ]);
    return json({ ok: true });
  }
  // entrada (FOB, sobra de CX ou outro) e ajuste de inventário (contagem da sala, com motivo)
  if (r0 === 'estoque' && (r1 === 'entrada' || r1 === 'ajuste') && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const e = await db.prepare('SELECT * FROM estoque_itens WHERE id=?').bind(parseInt(corpo.item_id, 10) || 0).first();
    if (!e) falha('Escolha o item.');
    const q = parseInt(corpo.qtd, 10), obs = txt(corpo.obs, 300);
    if (r1 === 'entrada') {
      if (!(q >= 1 && q <= 99999)) falha('Informe a quantidade que entrou.');
      const origem = ['FOB', 'Reprocesso', 'Sobra de CX', 'Outro'].includes(corpo.origem) ? corpo.origem : null;
      if (!origem) falha('Escolha a origem da entrada.');
      await db.batch([db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala+? WHERE id=?').bind(q, e.id), movSQL(db, e.id, 'entrada', q, e.qtd_sala + q, null, origem, obs, user.nome)]);
    } else if (corpo.modo === 'retirada') {
      // retirada: a equipe informa quantas unidades saíram da sala (fora de um pedido) e o site desconta
      if (!(q >= 1 && q <= 99999)) falha('Informe quantas unidades foram retiradas.');
      if (!obs) falha('Conte o motivo da retirada.');
      const res = (await db.prepare(`SELECT ${reservadoSQL} r FROM estoque_itens WHERE id=?`).bind(e.id).first()).r || 0;
      if (q > e.qtd_sala) falha(`Na sala só tem ${e.qtd_sala} un. desse item.`);
      if (q > e.qtd_sala - res) falha(`Só ${Math.max(0, e.qtd_sala - res)} un. estão disponíveis: ${res} estão reservadas para pedidos aprovados.`);
      await db.batch([db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala-? WHERE id=?').bind(q, e.id), movSQL(db, e.id, 'ajuste', -q, e.qtd_sala - q, null, 'Retirada', obs, user.nome)]);
    } else {
      if (!(q >= 0 && q <= 99999)) falha('Informe a quantidade contada na sala.');
      if (!obs) falha('Conte o motivo do ajuste.');
      if (q === e.qtd_sala) falha('A quantidade contada é a mesma que já está no site.');
      await db.batch([db.prepare('UPDATE estoque_itens SET qtd_sala=? WHERE id=?').bind(q, e.id), movSQL(db, e.id, 'ajuste', q - e.qtd_sala, q, null, 'Ajuste de inventário', obs, user.nome)]);
    }
    return json({ ok: true });
  }
  // ajuste de inventário de vários itens de uma vez: um tipo (retirada ou contagem) e um motivo para todos
  if (r0 === 'estoque' && r1 === 'ajuste-lote' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const modo = corpo.modo === 'contagem' ? 'contagem' : 'retirada', obs = txt(corpo.obs, 300);
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas.slice(0, 80) : [];
    if (!linhas.length) falha('Adicione pelo menos um item.');
    if (!obs) falha(modo === 'retirada' ? 'Conte o motivo da retirada.' : 'Conte o motivo do ajuste.');
    const ids = linhas.map((l) => parseInt(l.item_id, 10) || 0);
    if (ids.some((x) => !x)) falha('Escolha o item de todas as linhas (ou tire a linha vazia).');
    if (new Set(ids).size !== ids.length) falha('O mesmo item está em duas linhas. Junte numa linha só.');
    const itens = (await db.prepare(`SELECT *, ${reservadoSQL} r FROM estoque_itens WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
    const ops = [];
    for (const [k, l] of linhas.entries()) {
      const e = itens.find((x) => x.id === ids[k]);
      if (!e) falha('Item não encontrado. Recarregue a página.');
      const q = parseInt(l.qtd, 10), n = `"${e.nome}": `;
      if (modo === 'retirada') {
        if (!(q >= 1 && q <= 99999)) falha(n + 'informe quantas unidades saíram.');
        const res = e.r || 0;
        if (q > e.qtd_sala) falha(n + `na sala só tem ${e.qtd_sala} un.`);
        if (q > e.qtd_sala - res) falha(n + `só ${Math.max(0, e.qtd_sala - res)} un. estão disponíveis (${res} reservadas para pedidos aprovados).`);
        ops.push(db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala-? WHERE id=?').bind(q, e.id), movSQL(db, e.id, 'ajuste', -q, e.qtd_sala - q, null, 'Retirada', obs, user.nome));
      } else {
        if (!(q >= 0 && q <= 99999) || l.qtd === '' || l.qtd == null) falha(n + 'informe a quantidade contada na sala.');
        if (q === e.qtd_sala) continue; // contagem igual ao site: nada a ajustar
        ops.push(db.prepare('UPDATE estoque_itens SET qtd_sala=? WHERE id=?').bind(q, e.id), movSQL(db, e.id, 'ajuste', q - e.qtd_sala, q, null, 'Ajuste de inventário', obs, user.nome));
      }
    }
    if (!ops.length) falha('As quantidades contadas são iguais às que já estão no site: nada para ajustar.');
    await db.batch(ops);
    return json({ ok: true, itens: ops.length / 2 });
  }
  // retirada de kits inteiros (ex.: saíram 2 Kits Indy Studio): desconta 1 unidade de cada item por kit, tudo de uma vez
  if (r0 === 'estoque' && r1 === 'retirar-kit' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const kit = KITS_SALA[corpo.kit];
    if (!kit) falha('Escolha o kit.');
    const n = parseInt(corpo.kits, 10), obs = txt(corpo.obs, 250);
    if (!(n >= 1 && n <= 999)) falha('Informe quantos kits saíram.');
    if (!obs) falha('Conte o motivo da retirada.');
    const its = (await db.prepare(`SELECT *, ${reservadoSQL} res FROM estoque_itens WHERE chave IN (${kit.itens.map(() => '?').join(',')})`).bind(...kit.itens.map((c) => 'p:' + c)).all()).results;
    const probs = [];
    for (const c of kit.itens) {
      const e = its.find((x) => x.chave === 'p:' + c);
      if (!e || !e.ativo) probs.push(`${kit.nomes[c] || c} (${c}) não está no estoque da sala`);
      else if (e.qtd_sala - (e.res || 0) < n) probs.push(`${kit.nomes[c] || c}: só ${Math.max(0, e.qtd_sala - (e.res || 0))} disponível`);
    }
    if (probs.length) falha(`Não deu para retirar ${n} ${n === 1 ? 'kit' : 'kits'}: ${probs.join('; ')}.`);
    const det = `${kit.nome} × ${n} — ${obs}`;
    await db.batch(its.flatMap((e) => [db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala-? WHERE id=?').bind(n, e.id), movSQL(db, e.id, 'ajuste', -n, e.qtd_sala - n, null, 'Retirada', det, user.nome)]));
    return json({ ok: true, itens: its.length });
  }
  // entrada de vários itens de uma vez (em caixas ou unidades); produto do catálogo que ainda não está no estoque é cadastrado na hora
  if (r0 === 'estoque' && r1 === 'entrada-lote' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const origem = ['FOB', 'Reprocesso', 'Sobra de CX', 'Outro'].includes(corpo.origem) ? corpo.origem : null;
    if (!origem) falha('Escolha a origem da entrada.');
    const obs = txt(corpo.obs, 300);
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas.slice(0, 100) : [];
    if (!linhas.length) falha('Adicione pelo menos um item.');
    const prontos = [];
    for (const [n, l] of linhas.entries()) {
      const ro = `Linha ${n + 1}: `;
      let e = null;
      if (l.item_id) e = await db.prepare('SELECT * FROM estoque_itens WHERE id=?').bind(parseInt(l.item_id, 10) || 0).first();
      else if ((l.categoria === 'amostra' || l.categoria === 'peca') && parseInt(l.cod_produto, 10)) {
        const cod = parseInt(l.cod_produto, 10), nome = txt(l.nome, 150).toUpperCase();
        if (!nome) falha(ro + 'item sem nome.');
        e = await db.prepare('SELECT * FROM estoque_itens WHERE chave=?').bind('p:' + cod).first();
        if (!e) {
          const r = await db.prepare('INSERT INTO estoque_itens (chave, categoria, cod_produto, nome, un_caixa) VALUES (?,?,?,?,?)')
            .bind('p:' + cod, l.categoria, cod, nome, l.categoria === 'amostra' ? unCaixaPadrao(nome) : null).run();
          e = await db.prepare('SELECT * FROM estoque_itens WHERE id=?').bind(r.meta.last_row_id).first();
        } else if (!e.ativo) await db.prepare('UPDATE estoque_itens SET ativo=1 WHERE id=?').bind(e.id).run();
      }
      if (!e) falha(ro + 'escolha o item.');
      const cx = parseInt(l.caixas, 10) || 0, unc = parseInt(l.un_caixa, 10) || 0;
      let q;
      if (cx) {
        if (!(cx >= 1 && cx <= 999)) falha(ro + 'quantidade de caixas inválida.');
        if (!(unc >= 1 && unc <= 999)) falha(ro + `informe quantas unidades vêm em cada caixa de ${e.nome}.`);
        q = cx * unc;
        if (l.salvar_un_caixa && e.un_caixa !== unc) await db.prepare('UPDATE estoque_itens SET un_caixa=? WHERE id=?').bind(unc, e.id).run();
      } else {
        q = parseInt(l.qtd, 10);
        if (!(q >= 1 && q <= 99999)) falha(ro + `informe a quantidade de ${e.nome}.`);
      }
      if (prontos.some((x) => x.e.id === e.id)) falha(ro + `${e.nome} está em duas linhas. Junte numa só.`);
      prontos.push({ e, q, det: cx ? `${cx} cx × ${unc} un.` : '' });
    }
    await db.batch(prontos.flatMap(({ e, q, det }) => [db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala+? WHERE id=?').bind(q, e.id),
      movSQL(db, e.id, 'entrada', q, e.qtd_sala + q, null, origem, [det, obs].filter(Boolean).join(' · ') || null, user.nome)]));
    return json({ ok: true, itens: prontos.length, unidades: prontos.reduce((a, x) => a + x.q, 0) });
  }
  // importar a planilha da contagem da sala: Tipo, Item, Embalagem/Tamanho, Código, Quantidade, Unidades por caixa, Mínimo
  if (r0 === 'estoque' && r1 === 'importar' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas.slice(0, 2000) : [];
    if (!linhas.length) falha('Cole as linhas da planilha.');
    let novos = 0, atualizados = 0; const erros = [];
    for (const [n, l] of linhas.entries()) {
      const cat = TIPO_PLANILHA[norm(l.tipo)];
      const nome = txt(l.item, 150).toUpperCase(), emb = txt(l.embalagem, 40) || null, cod = parseInt(l.cod, 10) || null;
      const qtd = String(l.qtd ?? '').trim() === '' ? null : parseInt(l.qtd, 10);
      const unc = parseInt(l.un_caixa, 10) || null, min = String(l.minimo ?? '').trim() === '' ? null : parseInt(l.minimo, 10);
      if (!cat) { erros.push(`Linha ${n + 1}: tipo "${txt(l.tipo, 20)}" não é Amostra, Peça, Banner, Adesivo ou Camiseta.`); continue; }
      if (!nome) { erros.push(`Linha ${n + 1}: sem o nome do item.`); continue; }
      if (qtd != null && !(qtd >= 0)) { erros.push(`Linha ${n + 1}: quantidade inválida.`); continue; }
      const chave = chaveEstoque(cat, cod, nome, emb);
      const e = await db.prepare('SELECT * FROM estoque_itens WHERE chave=?').bind(chave).first();
      let itemId;
      if (e) {
        await db.prepare('UPDATE estoque_itens SET nome=?, embalagem=COALESCE(?, embalagem), un_caixa=COALESCE(?, un_caixa), minimo=COALESCE(?, minimo), ativo=1 WHERE id=?').bind(nome, emb, unc, min, e.id).run();
        itemId = e.id; atualizados++;
      } else {
        const r = await db.prepare('INSERT INTO estoque_itens (chave, categoria, cod_produto, nome, embalagem, un_caixa, minimo) VALUES (?,?,?,?,?,?,?)')
          .bind(chave, cat, cod, nome, emb, unc ?? (cat === 'amostra' ? unCaixaPadrao(nome + ' ' + (emb || '')) : null), min).run();
        itemId = r.meta.last_row_id; novos++;
      }
      const atual = e ? e.qtd_sala : 0;
      if (qtd != null && qtd !== atual) await db.batch([db.prepare('UPDATE estoque_itens SET qtd_sala=? WHERE id=?').bind(qtd, itemId),
        movSQL(db, itemId, e ? 'ajuste' : 'entrada', qtd - atual, qtd, null, 'Importação da planilha', e ? 'Contagem da sala (planilha)' : 'Carga inicial (planilha)', user.nome)]);
    }
    return json({ novos, atualizados, erros });
  }
  // FOB de um item do pedido: a equipe marca que pediu a caixa e, quando chega, a caixa inteira entra no estoque e o pedido fica reservado
  if (r0 === 'solicitacoes' && r1 && r2 === 'fob' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const it = await db.prepare('SELECT * FROM sol_itens WHERE id=? AND solicitacao_id=?').bind(parseInt(corpo.sol_item_id, 10) || 0, id).first();
    if (!it || !it.estoque_chave) falha('Item não encontrado no pedido.');
    if (!['aguardando_fob', 'fob_pedido'].includes(it.estoque)) falha('Este item não está aguardando FOB.');
    const s = await db.prepare('SELECT status FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s || !ATIVOS.includes(s.status)) falha('Este pedido não está em andamento.');
    const e = await itemEstoque(db, it.estoque_chave, it);
    if (corpo.acao === 'pedido') {
      await db.batch([db.prepare("UPDATE sol_itens SET estoque='fob_pedido' WHERE id=?").bind(it.id),
        historico(db, id, user.nome, 'Pediu a caixa FOB', `${it.descricao}${e.un_caixa ? ' · 1 caixa (' + e.un_caixa + ' un.)' : ''}`)]);
      return json({ ok: true });
    }
    // "chegou": a caixa FOB chegou; "reprocesso": a equipe achou o item no setor de reprocesso e trouxe para a sala
    if (corpo.acao !== 'chegou' && corpo.acao !== 'reprocesso') falha('Ação desconhecida.');
    const repro = corpo.acao === 'reprocesso';
    const q = parseInt(repro ? corpo.qtd : corpo.qtd_caixa, 10);
    if (!(q >= 1 && q <= 9999)) falha(repro ? 'Informe quantas unidades pegou do reprocesso.' : 'Informe quantas unidades vieram na caixa.');
    if (!repro && corpo.salvar_un_caixa && !e.un_caixa) await db.prepare('UPDATE estoque_itens SET un_caixa=? WHERE id=?').bind(q, e.id).run();
    await db.batch([db.prepare('UPDATE estoque_itens SET qtd_sala=qtd_sala+? WHERE id=?').bind(q, e.id),
      movSQL(db, e.id, 'entrada', q, e.qtd_sala + q, id, repro ? 'Reprocesso' : 'FOB', repro ? `Pegou do reprocesso para o pedido #${id}` : `Caixa FOB do pedido #${id}`, user.nome)]);
    await reservarPedido(db, id, user.nome); // reserva o que falta deste pedido; o resto fica disponível
    const depois = await db.prepare('SELECT estoque FROM sol_itens WHERE id=?').bind(it.id).first();
    await historico(db, id, user.nome, repro ? 'Pegou do reprocesso' : 'Chegou a caixa FOB', `${it.descricao} · +${q} un. no estoque da sala${depois.estoque === 'sala' ? ' · reservado para este pedido' : ' · ainda falta para completar'}`).run();
    return json({ ok: true, completo: depois.estoque === 'sala' });
  }
  if (r0 === 'clientes-novos' && m === 'GET') {
    exigir(user);
    return json((await db.prepare('SELECT nome, cnpj, cidade, contato, telefone FROM clientes_novos ORDER BY nome').all()).results);
  }

  if (r0 === 'solicitacoes' && r1 && r2 === 'folder' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10), cx = parseInt(corpo.caixas, 10);
    if (!(cx >= 0 && cx <= 99)) falha('Informe um número de caixas entre 0 e 99.');
    const r = await db.prepare("UPDATE solicitacoes SET folder_caixas=?, atualizado_em=datetime('now') WHERE id=?").bind(cx, id).run();
    if (!r.meta.changes) falha('Solicitação não encontrada.', 404);
    await historico(db, id, user.nome, 'Definiu o folder', `${cx} caixa${cx === 1 ? '' : 's'}`).run();
    return json({ ok: true });
  }

  // --- técnicos (cadastro) ---
  if (r0 === 'tecnicos' && r1 === 'para-gm' && m === 'GET') {
    exigir(user, 'tecnico');
    const eu = await db.prepare('SELECT papel FROM tecnicos WHERE id=?').bind(user.id).first();
    if (!eu || eu.papel !== 'GM') falha('Só o GM lança pedido para outro técnico.', 403);
    return json((await db.prepare("SELECT id, cod, nome, cidade FROM tecnicos WHERE ativo=1 AND COALESCE(papel,'')<>'GM' AND id<>? ORDER BY nome").bind(user.id).all()).results);
  }
  if (r0 === 'tecnicos' && !r1 && m === 'GET') {
    exigir(user, 'equipe', 'admin');
    const r = await db.prepare(`SELECT id, cod, nome, gm, diretor, telefone, ativo, retira_local, papel, cidade, regiao, plt_cod, plt_nome, carga_dias, carga_horario, eh_supervisor, usuario, app_login_em, app_via, (pin_hash IS NOT NULL) tem_pin,
      (SELECT COUNT(*) FROM solicitacoes s WHERE s.tecnico_id=t.id) n_solicitacoes FROM tecnicos t ORDER BY nome`).all();
    return json(r.results);
  }
  // importa/cadastra: [{nome, pin?, cod?, gm?, diretor?, telefone?}] — sem pin, gera uma senha aleatória
  if (r0 === 'tecnicos' && r1 === 'importar' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas.slice(0, 2000) : [];
    const todos = (await db.prepare('SELECT id, cod, nome, papel FROM tecnicos').all()).results;
    const porCod = new Map(todos.filter((t) => t.cod).map((t) => [t.cod, t]));
    const porNome = new Map(todos.map((t) => [nomeNorm(t.nome), t]));
    const novos = [], erros = [];
    let atualizados = 0;
    for (const l of linhas) {
      const nome = txt(l.nome, 120).toUpperCase();
      const cod = parseInt(l.cod, 10) || null;
      if (!nome) continue;
      if (l.pin && !pinValido(l.pin)) { erros.push(`${nome}: a senha precisa ter pelo menos 4 caracteres`); continue; }
      const diretor = /neid/i.test(l.diretor || '') ? 'Neidson' : /spin/i.test(l.diretor || '') ? 'Spini' : null;
      const existe = (cod && porCod.get(cod)) || porNome.get(nomeNorm(nome));
      if (l.ativo === false) { // ex.: saiu da empresa — desativa se existir, não cria
        if (existe) { await db.prepare('UPDATE tecnicos SET ativo=0 WHERE id=?').bind(existe.id).run(); atualizados++; }
        continue;
      }
      if (existe) {
        if (cod && porCod.get(cod) && porCod.get(cod).id !== existe.id) { erros.push(`${nome}: o código ${cod} já é de outro técnico`); continue; }
        await db.prepare(`UPDATE tecnicos SET nome=?, cod=COALESCE(?,cod), gm=COALESCE(NULLIF(?,''),gm), diretor=COALESCE(?,diretor), telefone=COALESCE(NULLIF(?,''),telefone), ativo=1 WHERE id=?`)
          .bind(nome, cod, txt(l.gm, 400), diretor, txt(l.telefone, 30), existe.id).run();
        if (CAMPOS_TEC.some((c) => l[c] !== undefined && l[c] !== '')) {
          const c = camposTec(l);
          await db.prepare(`UPDATE tecnicos SET retira_local=COALESCE(?,retira_local), papel=?, cidade=COALESCE(NULLIF(?,''),cidade), regiao=COALESCE(NULLIF(?,''),regiao), plt_cod=COALESCE(?,plt_cod), plt_nome=COALESCE(NULLIF(?,''),plt_nome),
            carga_dias=COALESCE(NULLIF(?,''),carga_dias), carga_horario=COALESCE(NULLIF(?,''),carga_horario) WHERE id=?`)
            .bind(c.retira_local, l.papel ? c.papel : (existe.papel || 'Técnico'), c.cidade, c.regiao, c.plt_cod, c.plt_nome, c.carga_dias, c.carga_horario, existe.id).run();
        }
        if (l.pin) { const h = await hashSenha(String(l.pin)); await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=? WHERE id=?').bind(h.hash, h.salt, existe.id).run(); }
        if (cod) await db.prepare('UPDATE solicitacoes SET tecnico_cod=? WHERE tecnico_id=?').bind(cod, existe.id).run();
        atualizados++;
      } else {
        const pin = l.pin ? String(l.pin) : (l.sem_senha ? null : gerarPin());
        const { hash, salt } = pin ? await hashSenha(pin) : { hash: null, salt: null };
        const c = camposTec(l);
        // se outro envio simultâneo já gravou esse código/nome, só atualiza (evita erro de código repetido)
        const ja = cod ? await db.prepare('SELECT id FROM tecnicos WHERE cod=?').bind(cod).first()
          : await db.prepare('SELECT id FROM tecnicos WHERE UPPER(nome)=?').bind(nome).first();
        if (ja) {
          await db.prepare(`UPDATE tecnicos SET nome=?, ativo=1, retira_local=COALESCE(?,retira_local), papel=?, cidade=COALESCE(NULLIF(?,''),cidade), regiao=COALESCE(NULLIF(?,''),regiao),
            plt_cod=COALESCE(?,plt_cod), plt_nome=COALESCE(NULLIF(?,''),plt_nome), carga_dias=COALESCE(NULLIF(?,''),carga_dias), carga_horario=COALESCE(NULLIF(?,''),carga_horario) WHERE id=?`)
            .bind(nome, c.retira_local, c.papel, c.cidade, c.regiao, c.plt_cod, c.plt_nome, c.carga_dias, c.carga_horario, ja.id).run();
          if (l.pin) { const h = await hashSenha(String(l.pin)); await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=? WHERE id=?').bind(h.hash, h.salt, ja.id).run(); }
          atualizados++; continue;
        }
        let r;
        try {
          r = await db.prepare(`INSERT INTO tecnicos (cod, nome, gm, diretor, telefone, pin_hash, pin_salt, retira_local, papel, cidade, regiao, plt_cod, plt_nome, carga_dias, carga_horario)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .bind(cod, nome, txt(l.gm, 400), diretor, txt(l.telefone, 30), hash, salt, c.retira_local || 0, c.papel, c.cidade, c.regiao, c.plt_cod, c.plt_nome, c.carga_dias, c.carga_horario).run();
        } catch (e) {
          if (/UNIQUE/i.test(String(e.message))) { atualizados++; continue; } // gravado por outro envio no mesmo instante
          throw e;
        }
        const novo = { id: r.meta.last_row_id, cod, nome, pin };
        novos.push(novo); porNome.set(nomeNorm(nome), novo); if (cod) porCod.set(cod, novo);
      }
    }
    return json({ novos, atualizados, erros });
  }
  // aplica a lista de senhas (mesmas do painel de monitorados): [{id, senha}] e [{nome, senha}] para cadastrar
  if (r0 === 'tecnicos' && r1 === 'senhas' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas.slice(0, 300) : [];
    const novos = Array.isArray(corpo.novos) ? corpo.novos.slice(0, 100) : [];
    for (const l of [...linhas, ...novos]) if (!pinValido(l.senha)) falha(`Senha inválida para ${txt(l.nome || 'id ' + l.id, 60)}.`);
    const ids = [];
    for (const l of linhas) {
      const id = parseInt(l.id, 10); if (!id) continue;
      const h = await hashSenha(String(l.senha));
      const r = await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=?, ativo=1 WHERE id=?').bind(h.hash, h.salt, id).run();
      if (r.meta.changes) { ids.push(id); await limparFalhas(db, 'tec:' + id); }
    }
    let criados = 0;
    for (const l of novos) {
      const nome = txt(l.nome, 120).toUpperCase(); if (!nome) continue;
      const h = await hashSenha(String(l.senha));
      const ex = await db.prepare('SELECT id FROM tecnicos WHERE UPPER(nome)=?').bind(nome).first();
      if (ex) { await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=?, ativo=1 WHERE id=?').bind(h.hash, h.salt, ex.id).run(); ids.push(ex.id); continue; }
      const r = await db.prepare(`INSERT INTO tecnicos (nome, pin_hash, pin_salt, papel) VALUES (?,?,?,?)`).bind(nome, h.hash, h.salt, l.papel === 'GM' ? 'GM' : 'Técnico').run();
      ids.push(r.meta.last_row_id); criados++;
    }
    let apagados = 0;
    if (corpo.apagarOutros) {
      const ph = ids.length ? ids.map(() => '?').join(',') : '0';
      const r = await db.prepare(`UPDATE tecnicos SET pin_hash=NULL, pin_salt=NULL WHERE pin_hash IS NOT NULL AND id NOT IN (${ph})`).bind(...ids).run();
      apagados = r.meta.changes || 0;
    }
    return json({ ok: true, definidas: ids.length, criados, apagados });
  }
  // define a senha do técnico (a equipe digita) ou gera uma aleatória
  if (r0 === 'tecnicos' && r1 && r2 === 'pin' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    if (corpo.pin && !pinValido(corpo.pin)) falha('A senha precisa ter pelo menos 4 caracteres (sem espaço no começo ou no fim).');
    const pin = corpo.pin ? String(corpo.pin) : gerarPin(); const { hash, salt } = await hashSenha(pin);
    const id = parseInt(r1, 10);
    const r = await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=? WHERE id=?').bind(hash, salt, id).run();
    if (!r.meta.changes) falha('Técnico não encontrado.', 404);
    await limparFalhas(db, 'tec:' + id);
    return json({ pin });
  }
  // excluir técnico/GM de vez (só administrador); os pedidos dele continuam no histórico com o nome
  if (r0 === 'tecnicos' && r1 && !r2 && m === 'DELETE') {
    exigir(user, 'admin');
    const id = parseInt(r1, 10);
    const t = await db.prepare('SELECT id FROM tecnicos WHERE id=?').bind(id).first();
    if (!t) falha('Técnico não encontrado.', 404);
    await db.prepare('DELETE FROM tecnicos WHERE id=?').bind(id).run();
    return json({ ok: true });
  }
  if (r0 === 'tecnicos' && r1 && !r2 && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const id = parseInt(r1, 10);
    const diretor = ['Spini', 'Neidson'].includes(corpo.diretor) ? corpo.diretor : null;
    const cod = parseInt(corpo.cod, 10) || null;
    if (cod) {
      const outro = await db.prepare('SELECT id, nome FROM tecnicos WHERE cod=? AND id<>?').bind(cod, id).first();
      if (outro) falha(`O código ${cod} já está cadastrado para ${outro.nome}.`);
    }
    const c = camposTec(corpo);
    const r = await db.prepare(`UPDATE tecnicos SET retira_local=?, cod=?, nome=?, gm=?, diretor=?, telefone=?, ativo=?, papel=?, cidade=?, regiao=?, plt_cod=?, plt_nome=?, carga_dias=?, carga_horario=? WHERE id=?`)
      .bind(c.retira_local || 0, cod, txt(corpo.nome, 120).toUpperCase(), txt(corpo.gm, 400), diretor, txt(corpo.telefone, 30), corpo.ativo ? 1 : 0,
        c.papel, c.cidade, c.regiao, c.plt_cod, c.plt_nome, c.carga_dias, c.carga_horario, id).run();
    if (!r.meta.changes) falha('Técnico não encontrado.', 404);
    if (corpo.usuario !== undefined) { // usuário do Monitorados ligado a este técnico (login único do app)
      const us = txt(corpo.usuario, 60).toLowerCase() || null;
      if (us) { const outro = await db.prepare('SELECT nome FROM tecnicos WHERE usuario=? AND id<>?').bind(us, id).first(); if (outro) falha(`O usuário ${us} já está ligado a ${outro.nome}.`); }
      await db.prepare('UPDATE tecnicos SET usuario=? WHERE id=?').bind(us, id).run();
    }
    if (corpo.eh_supervisor !== undefined && user.papel === 'admin') await db.prepare('UPDATE tecnicos SET eh_supervisor=? WHERE id=?').bind(corpo.eh_supervisor && c.papel !== 'GM' ? 1 : 0, id).run();
    if (cod) await db.prepare('UPDATE solicitacoes SET tecnico_cod=? WHERE tecnico_id=?').bind(cod, id).run();
    return json({ ok: true });
  }

  // --- usuários do painel ---
  if (r0 === 'usuarios' && !r1 && m === 'GET') {
    exigir(user, 'admin');
    const us = (await db.prepare('SELECT id, login, nome, papel, diretor_de, ativo FROM usuarios ORDER BY nome').all()).results;
    const supTec = (await db.prepare('SELECT id, nome FROM tecnicos WHERE eh_supervisor=1').all()).results;
    return json(us.map((u) => ({ ...u, papel: papelDe(u), supremo: u.login === ADMIN_SUPREMO, tecnicos_supervisor: papelDe(u) === 'supervisor' ? supTec : undefined })));
  }
  if (r0 === 'usuarios' && !r1 && m === 'POST') {
    exigir(user, 'admin');
    const login = txt(corpo.login, 40).toLowerCase(), nome = txt(corpo.nome, 80), papel = corpo.papel, senha = String(corpo.senha || '');
    if (!/^[a-z0-9._-]{3,}$/.test(login)) falha('Login: use pelo menos 3 letras/números, sem espaço.');
    if (!nome || !['admin', 'equipe', 'supervisor'].includes(papel) || senha.length < 6) falha('Preencha nome, papel e senha (mínimo 6 caracteres).');
    if (papel === 'admin' && !user.supremo) falha('Só o administrador principal pode criar administradores.', 403);
    const diretor_de = papel === 'supervisor' ? 'supervisor' : null;
    // supervisor: o login de técnico dele (se tiver) manda o adiantamento direto para o Neidson
    if (papel === 'supervisor' && parseInt(corpo.tecnico_id, 10)) await db.prepare('UPDATE tecnicos SET eh_supervisor=1 WHERE id=?').bind(parseInt(corpo.tecnico_id, 10)).run();
    const { hash, salt } = await hashSenha(senha);
    try {
      await db.prepare('INSERT INTO usuarios (login, nome, papel, diretor_de, senha_hash, senha_salt) VALUES (?,?,?,?,?,?)').bind(login, nome, papel === 'supervisor' ? 'equipe' : papel, diretor_de, hash, salt).run();
    } catch { falha('Esse login já existe.'); }
    return json({ ok: true });
  }
  if (r0 === 'usuarios' && r1 && m === 'POST') {
    exigir(user, 'admin');
    const id = parseInt(r1, 10);
    const alvo = await db.prepare('SELECT id, login, papel, diretor_de FROM usuarios WHERE id=?').bind(id).first();
    if (alvo) alvo.papel = papelDe(alvo);
    if (!alvo) falha('Usuário não encontrado.', 404);
    if (alvo.login === ADMIN_SUPREMO && !user.supremo) falha('Só o próprio administrador principal mexe na conta dele.', 403);
    if (corpo.papel !== undefined) { // troca de cargo
      const novo = corpo.papel;
      if (!['admin', 'equipe', 'supervisor'].includes(novo)) falha('Cargo inválido.');
      if (alvo.login === ADMIN_SUPREMO) falha('O cargo do administrador principal não muda.');
      if (id === user.id) falha('Você não pode trocar o próprio cargo.');
      if ((alvo.papel === 'admin' || novo === 'admin') && !user.supremo) falha('Só o administrador principal dá ou tira o cargo de administrador.', 403);
      await db.prepare('UPDATE usuarios SET papel=?, diretor_de=? WHERE id=?').bind(novo === 'supervisor' ? 'equipe' : novo, novo === 'supervisor' ? 'supervisor' : null, id).run();
    }
    if (corpo.senha) {
      if (String(corpo.senha).length < 6) falha('Senha com pelo menos 6 caracteres.');
      const { hash, salt } = await hashSenha(String(corpo.senha));
      await db.prepare('UPDATE usuarios SET senha_hash=?, senha_salt=? WHERE id=?').bind(hash, salt, id).run();
    }
    if (corpo.ativo !== undefined) {
      if (alvo.papel === 'diretor' && corpo.ativo) falha('Login individual de diretor antigo: exclua. Os diretores entram pela aba Diretoria com a senha única.');
      if (id === user.id && !corpo.ativo) falha('Você não pode desativar o próprio usuário.');
      await db.prepare('UPDATE usuarios SET ativo=? WHERE id=?').bind(corpo.ativo ? 1 : 0, id).run();
    }
    return json({ ok: true });
  }
  if (r0 === 'usuarios' && r1 && m === 'DELETE') {
    exigir(user, 'admin');
    const id = parseInt(r1, 10);
    if (id === user.id) falha('Você não pode excluir o próprio usuário.');
    const u = await db.prepare('SELECT id, nome, papel, login FROM usuarios WHERE id=?').bind(id).first();
    if (!u) falha('Usuário não encontrado.', 404);
    if (u.login === ADMIN_SUPREMO) falha('O administrador principal não pode ser excluído.', 403);
    if (u.papel === 'admin') {
      const n = await db.prepare("SELECT COUNT(*) n FROM usuarios WHERE papel='admin' AND ativo=1 AND id<>?").bind(id).first();
      if (!n.n) falha('Não dá para excluir o único administrador.');
    }
    // o nome dele continua no histórico dos pedidos; pedidos em andamento que estavam com ele voltam para "ninguém assumiu"
    await db.batch([
      db.prepare(`UPDATE solicitacoes SET responsavel_id=NULL, responsavel_nome=NULL WHERE responsavel_id=? AND status IN (${ATIVOS.map(() => '?').join(',')})`).bind(id, ...ATIVOS),
      db.prepare('UPDATE solicitacoes SET responsavel_id=NULL WHERE responsavel_id=?').bind(id),
      db.prepare('DELETE FROM usuarios WHERE id=?').bind(id),
    ]);
    return json({ ok: true });
  }
  if (r0 === 'minha-senha' && m === 'POST') {
    exigir(user, 'admin', 'equipe'); // a senha da diretoria é de todos: só o administrador troca (em Usuários)
    const u = await db.prepare('SELECT * FROM usuarios WHERE id=?').bind(user.id).first();
    if (!igual((await hashSenha(String(corpo.atual || ''), u.senha_salt)).hash, u.senha_hash)) falha('Senha atual incorreta.');
    if (String(corpo.nova || '').length < 6) falha('A nova senha precisa ter pelo menos 6 caracteres.');
    const { hash, salt } = await hashSenha(String(corpo.nova));
    await db.prepare('UPDATE usuarios SET senha_hash=?, senha_salt=? WHERE id=?').bind(hash, salt, user.id).run();
    return json({ ok: true });
  }

  // --- exportar (planilha) ---
  if (r0 === 'exportar' && m === 'GET') {
    exigir(user, 'equipe', 'admin', 'diretor');
    const r = await db.prepare(`SELECT s.id, s.criado_em, s.status, s.tecnico_cod, s.tecnico_nome, t.papel, t.regiao, t.plt_cod, t.plt_nome, s.folder_caixas, s.st_cif, s.st_folder, s.aprovado_por, s.responsavel_nome,
        c.cod_cliente, c.nome_cliente, c.cidade, c.finalidade, c.data_teste, c.motivo,
        i.cod_produto, i.descricao, i.qtd, i.unidade, i.envio
      FROM solicitacoes s LEFT JOIN tecnicos t ON t.id=s.tecnico_id JOIN sol_clientes c ON c.solicitacao_id=s.id JOIN sol_itens i ON i.cliente_id=c.id
      ORDER BY s.id DESC, c.id, i.id LIMIT 20000`).all();
    // planilha Excel (.xlsx): uma linha por produto; as linhas do mesmo pedido têm o mesmo fundo (branco / cinza alternando)
    const FIN = { teste: 'Teste', prospeccao: 'Prospecção', demonstracao: 'Demonstração', reposicao: 'Reposição de teste', manutencao: 'Manutenção', brinde: 'Brinde', pecas: 'Instalação/troca', divulgacao: 'Divulgação', uso_proprio: 'Uso próprio' };
    const corSt = (st) => (st === 'concluido' ? 'verde' : ['recusado', 'cancelado'].includes(st) ? 'vermelho' : 'amarelo');
    const envioDe = (e) => (String(e || '').toUpperCase() === 'CIF' ? 'CX' : String(e || '').toUpperCase() === 'FOLDER' ? 'Folder' : e || '');
    const dataBR = (v) => { if (!v) return null; const d = new Date(String(v).replace(' ', 'T') + (String(v).length > 10 ? 'Z' : 'T12:00:00Z')); if (isNaN(d)) return null; if (String(v).length > 10) d.setUTCHours(d.getUTCHours() - 3); return Math.floor(d.getTime() / 864e5) + 25569; };
    const COLS = [ // [título, largura, tipo]
      ['Nº', 7, 'nb'], ['Data', 12, 'd'], ['Situação', 24, 'st'], ['Técnico', 28, 't'], ['Cód.', 9, 'n'], ['Região', 20, 't'], ['Cliente', 34, 't'], ['Cód. cliente', 12, 't'],
      ['Finalidade', 16, 't'], ['Data do teste', 13, 'd'], ['Cód. produto', 13, 'n'], ['Produto', 42, 't'], ['Qtd', 7, 'n'], ['Un.', 6, 't'], ['Envio', 8, 't'], ['Etapa', 22, 't'],
      ['Motivo', 40, 't'], ['Aprovado por', 15, 't'], ['Responsável', 18, 't'], ['Cidade', 18, 't'], ['PLT', 34, 't'], ['Caixas do Folder', 15, 'n']];
    let fundo = 1, ultimo = null;
    const linhas = r.results.map((x) => {
      if (x.id !== ultimo) { fundo = 1 - fundo; ultimo = x.id; }
      const env = envioDe(x.envio), etapa = env === 'CX' ? x.st_cif : env === 'Folder' ? x.st_folder : x.st_cif || x.st_folder;
      return { fundo, cor: corSt(x.status), v: [x.id, dataBR(x.criado_em), STATUS[x.status] || x.status, x.tecnico_nome, x.tecnico_cod || '', x.regiao, x.nome_cliente, x.cod_cliente,
        FIN[x.finalidade] || x.finalidade, dataBR(x.data_teste), x.cod_produto, x.descricao, x.qtd, x.unidade, env, ['recusado', 'cancelado'].includes(x.status) ? '' : ROT_ETAPA[etapa] || '',
        x.motivo, x.aprovado_por, x.responsavel_nome, x.cidade, [x.plt_cod, x.plt_nome].filter(Boolean).join(' · '), x.folder_caixas] };
    });
    return new Response(planilhaXlsx(COLS, linhas), {
      headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="solicitacoes.xlsx"' },
    });
  }

  falha('Rota não encontrada.', 404);
}

// ---------- planilha Excel (.xlsx) feita à mão: XML + zip "armazenado" (sem biblioteca) ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zipArmazenado(arquivos) { // [[nome, texto ou bytes]]
  const enc = new TextEncoder(), partes = [], centrais = []; let pos = 0;
  for (const [nome, texto] of arquivos) {
    const n = enc.encode(nome), d = texto instanceof Uint8Array ? texto : enc.encode(texto), crc = crc32(d);
    const loc = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, 0, 2], [12, 0x21, 2], [14, crc, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length, 2], [28, 0, 2]]
      .forEach(([o, v, t]) => (t === 4 ? loc.setUint32(o, v, true) : loc.setUint16(o, v, true)));
    const cen = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, 0, 2], [14, 0x21, 2], [16, crc, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, pos, 4]]
      .forEach(([o, v, t]) => (t === 4 ? cen.setUint32(o, v, true) : cen.setUint16(o, v, true)));
    partes.push(new Uint8Array(loc.buffer), n, d); centrais.push(new Uint8Array(cen.buffer), n);
    pos += 30 + n.length + d.length;
  }
  const tamC = centrais.reduce((t, x) => t + x.length, 0), fim = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, arquivos.length, 2], [10, arquivos.length, 2], [12, tamC, 4], [16, pos, 4], [20, 0, 2]]
    .forEach(([o, v, t]) => (t === 4 ? fim.setUint32(o, v, true) : fim.setUint16(o, v, true)));
  const todas = [...partes, ...centrais, new Uint8Array(fim.buffer)], out = new Uint8Array(todas.reduce((t, x) => t + x.length, 0));
  let o = 0; for (const x of todas) { out.set(x, o); o += x.length; }
  return out;
}
const xmlEsc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const letraCol = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// cols: [[título, largura, tipo]] tipo t=texto, n=número, nb=número em negrito, d=data, st=situação colorida; linhas: [{ fundo: 0|1, cor, v: [...] }]
function planilhaXlsx(cols, linhas, aba = 'Itens') { return planilhaXlsxAbas([{ nome: aba, cols, linhas }]); }
// várias abas no mesmo arquivo (backup): abas = [{ nome, cols, linhas, topo? }]
// topo (opcional): { titulo, sub, resumo, logo: bytes PNG, logoW, logoH } -> logo no canto, 3 linhas de título e a tabela começa na linha 5
function planilhaXlsxAbas(abas) {
  const usados = new Set();
  abas = abas.map((a, k) => { let nm = String(a.nome).replace(/[\\/?*\[\]:']/g, '').slice(0, 31) || 'Aba ' + (k + 1); while (usados.has(nm)) nm = nm.slice(0, 28) + ' ' + k; usados.add(nm); return { ...a, nome: nm }; });
  const KIND = { t: 0, nb: 1, d: 2, amarelo: 3, verde: 4, vermelho: 5, n: 6, r: 7, dh: 8 }; // estilo = 1 + fundo*9 + tipo; cabeçalho = 19
  const estilo = (tipo, fundo, cor) => 1 + fundo * 9 + KIND[tipo === 'st' ? cor : tipo];
  const cel = (ref, v, tipo, fundo, cor) => {
    const s = estilo(tipo, fundo, cor);
    if (v == null || v === '') return `<c r="${ref}" s="${s}"/>`;
    const num = ['n', 'nb', 'd', 'r', 'dh'].includes(tipo) && v !== '' && isFinite(Number(v));
    return num ? `<c r="${ref}" s="${s}"><v>${Number(v)}</v></c>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  const folhas = abas.map(({ cols, linhas, topo }, k) => {
    const h = topo ? 5 : 1; // linha do cabeçalho
    const ult = letraCol(cols.length - 1), n = linhas.length + h;
    const tit = (r, txt, st) => `<row r="${r}" ht="24" customHeight="1"><c r="C${r}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(txt || '')}</t></is></c></row>`;
    const cimo = topo ? tit(1, topo.titulo, 20) + tit(2, topo.sub, 21) + tit(3, topo.resumo, 22) : '';
    const cab = `<row r="${h}" ht="22" customHeight="1">${cols.map((c, i) => `<c r="${letraCol(i)}${h}" s="19" t="inlineStr"><is><t>${xmlEsc(c[0])}</t></is></c>`).join('')}</row>`;
    const corpo = linhas.map((l, j) => `<row r="${j + h + 1}">${l.v.map((v, i) => cel(letraCol(i) + (j + h + 1), v, cols[i][2], l.fundo, l.cor)).join('')}</row>`).join('');
    const pane = topo ? `<pane xSplit="1" ySplit="${h}" topLeftCell="B${h + 1}" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="B${h + 1}" sqref="B${h + 1}"/>`
      : `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>`;
    const desenho = topo && topo.logo ? `<drawing r:id="rId1"/>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="16"/><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[1]}" customWidth="1"/>`).join('')}</cols>
<sheetData>${cimo}${cab}${corpo}</sheetData><autoFilter ref="A${h}:${ult}${n}"/><pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${desenho}</worksheet>`;
  });
  const borda = 'borderId="1" applyBorder="1"';
  // estilos de cada célula: fonte, fundo, borda fina cinza; data em dd/mm/aaaa; tudo alinhado à esquerda (números à direita)
  const xf = (font, fill, numFmt = 0, h = 'left') => `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${numFmt ? ' applyNumberFormat="1"' : ''}><alignment horizontal="${h}" vertical="center"/></xf>`;
  const porFundo = (fill) => [xf(0, fill), xf(1, fill), xf(0, fill, 164), xf(9, 6), xf(10, 5), xf(11, 7), xf(0, fill, 0, 'right'), xf(0, fill, 165, 'right'), xf(0, fill, 166)]; // situação: fundo claro da cor
  const xt = (font) => `<xf numFmtId="0" fontId="${font}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>`;
  const estilos = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy hh:mm"/></numFmts>
<fonts count="12"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><sz val="11"/><color rgb="FF9A6B00"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF17803D"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FFB3261E"/><name val="Calibri"/></font>
<font><b/><sz val="15"/><color rgb="FF0B1633"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF6B6B6B"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF0B1633"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF8A6100"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF17803D"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFB3261E"/><name val="Calibri"/></font></fonts>
<fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF4F6FA"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B1633"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE6F4EA"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF6DB"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDECEC"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFDFE3EA"/></left><right style="thin"><color rgb="FFDFE3EA"/></right><top style="thin"><color rgb="FFDFE3EA"/></top><bottom style="thin"><color rgb="FFDFE3EA"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="23"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${[...porFundo(2), ...porFundo(3)].join('')}<xf numFmtId="0" fontId="2" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>${xt(6)}${xt(7)}${xt(8)}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const ref = (a) => { const h = a.topo ? 5 : 1; return `'${xmlEsc(a.nome).replace(/'/g, "''")}'!$A$${h}:$${letraCol(a.cols.length - 1)}$${a.linhas.length + h}`; };
  // logo: desenho com tamanho fixo (oneCellAnchor), para não esticar com a altura das linhas
  const EMU = 9525, comLogo = abas.map((a, k) => (a.topo && a.topo.logo ? k : -1)).filter((k) => k >= 0);
  const extras = comLogo.flatMap((k) => { const t = abas[k].topo, w = t.logoW || 170, hh = t.logoH || Math.round(w / 2.48); return [
    [`xl/worksheets/_rels/sheet${k + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${k + 1}.xml"/></Relationships>`],
    [`xl/drawings/drawing${k + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${6 * EMU}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${8 * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${w * EMU}" cy="${hh * EMU}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo Start"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w * EMU}" cy="${hh * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`],
    [`xl/drawings/_rels/drawing${k + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo${k + 1}.png"/></Relationships>`],
    [`xl/media/logo${k + 1}.png`, t.logo],
  ]; });
  return zipArmazenado([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${comLogo.length ? '<Default Extension="png" ContentType="image/png"/>' : ''}${comLogo.map((k) => `<Override PartName="/xl/drawings/drawing${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('')}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${abas.map((_, k) => `<Override PartName="/xl/worksheets/sheet${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${abas.map((a, k) => `<sheet name="${xmlEsc(a.nome)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets><definedNames>${abas.map((a, k) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${k}" hidden="1">${ref(a)}</definedName>`).join('')}</definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ...folhas.map((f, k) => [`xl/worksheets/sheet${k + 1}.xml`, f]),
    ['xl/styles.xml', estilos],
    ...extras,
  ]);
}

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!env.DB) return erro('Banco D1 não conectado: crie o binding "DB" nas configurações do projeto.', 500);
  if (!env.AUTH_SECRET) return erro('Falta a variável AUTH_SECRET nas configurações do projeto.', 500);
  const partes = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  try {
    // e-mails saem em segundo plano (não atrasam a resposta do site)
    const ctx = { esperar: (p) => (context.waitUntil ? context.waitUntil(p) : p) };
    const resp = await rota(request, { ...env, ctx }, partes);
    // lembretes e resumos com horário (em segundo plano, no máximo a cada 5 minutos)
    if (Date.now() - ultimaRonda >= 5 * 60e3) ctx.esperar(garantirEsquema(env.DB).then(() => rondaAvisos({ ...env, ctx })).catch((e) => console.error('ronda', e)));
    return resp;
  } catch (e) {
    if (e instanceof HttpErro) return erro(e.message, e.status);
    console.error(e);
    return erro('Erro inesperado no servidor: ' + e.message, 500);
  }
}
