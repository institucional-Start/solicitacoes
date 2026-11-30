// API do sistema de Solicitação de Amostras — Cloudflare Pages Functions + D1
// Todas as rotas /api/* passam por aqui.
// Precisa de: binding D1 chamado "DB" e variável secreta "AUTH_SECRET".

// ---------- fluxo de status (ordem e quem pode mudar) ----------
export const STATUS = {
  aguardando_aprovacao: 'Aguardando aprovação',
  aprovado:             'Aprovado – aguardando lançamento',
  em_lancamento:        'Em lançamento',
  lancado:              'Lançado no Sankhya',
  separado:             'Separado',
  faturado:             'Faturado',
  concluido:            'Enviado / concluído',
  recusado:             'Recusado',
  cancelado:            'Cancelado',
};
const ATIVOS = ['aguardando_aprovacao', 'aprovado', 'em_lancamento', 'lancado', 'separado', 'faturado'];
// ação -> [status de origem permitidos, status destino, papéis permitidos]
const ACOES = {
  aprovar:  [['aguardando_aprovacao'], 'aprovado', ['diretor', 'admin']],
  recusar:  [['aguardando_aprovacao'], 'recusado', ['diretor', 'admin']],
  assumir:  [['aprovado', 'em_lancamento', 'lancado', 'separado', 'faturado'], null, ['equipe', 'admin']],
  lancar:   [['aprovado', 'em_lancamento'], 'lancado', ['equipe', 'admin']],
  separar:  [['lancado'], 'separado', ['equipe', 'admin']],
  faturar:  [['lancado', 'separado'], 'faturado', ['equipe', 'admin']],
  concluir: [['faturado'], 'concluido', ['equipe', 'admin']],
  cancelar: [ATIVOS, 'cancelado', ['equipe', 'admin', 'tecnico']],
  reabrir:  [['recusado', 'cancelado', 'concluido'], 'aguardando_aprovacao', ['admin']],
  comentar: [Object.keys(STATUS), null, ['equipe', 'admin', 'diretor', 'tecnico']],
};
const FINALIDADES = ['teste', 'prospeccao', 'demonstracao', 'reposicao'];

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

// ---------- rotas ----------
async function rota(req, env, partes) {
  const db = env.DB;
  const m = req.method;
  const corpo = m === 'POST' ? await req.json().catch(() => ({})) : {};
  const url = new URL(req.url);
  const user = await lerToken(env, req);
  const [r0, r1, r2] = partes;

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
  if (r0 === 'login' && r1 === 'tecnico' && m === 'POST') {
    const cod = parseInt(corpo.cod, 10), pin = String(corpo.pin || '');
    const chave = 'tec:' + cod;
    if (!cod || !/^\d{4}$/.test(pin)) falha('Informe seu código e o PIN de 4 números.');
    if (await bloqueado(db, chave)) falha('Muitas tentativas erradas. Aguarde 15 minutos ou peça um novo PIN à equipe.', 429);
    const t = await db.prepare('SELECT * FROM tecnicos WHERE cod=? AND ativo=1').bind(cod).first();
    if (!t || !t.pin_hash || !igual((await hashSenha(pin, t.pin_salt)).hash, t.pin_hash)) {
      await registrarFalha(db, chave);
      falha('Código ou PIN incorretos.', 401);
    }
    await limparFalhas(db, chave);
    const token = await criarToken(env, { t: 'tec', id: t.cod, nome: t.nome }, 24 * 60);
    return json({ token, usuario: { cod: t.cod, nome: t.nome, gm: t.gm, diretor: t.diretor } });
  }
  if (r0 === 'login' && r1 === 'painel' && m === 'POST') {
    const login = txt(corpo.login, 40).toLowerCase(), senha = String(corpo.senha || '');
    const chave = 'usr:' + login;
    if (await bloqueado(db, chave)) falha('Muitas tentativas erradas. Aguarde 15 minutos.', 429);
    const u = await db.prepare('SELECT * FROM usuarios WHERE login=? AND ativo=1').bind(login).first();
    if (!u || !igual((await hashSenha(senha, u.senha_salt)).hash, u.senha_hash)) {
      await registrarFalha(db, chave);
      falha('Login ou senha incorretos.', 401);
    }
    await limparFalhas(db, chave);
    const dados = { t: 'usr', id: u.id, nome: u.nome, papel: u.papel, diretor_de: u.diretor_de };
    return json({ token: await criarToken(env, dados, 12), usuario: dados });
  }
  if (r0 === 'me' && m === 'GET') { exigir(user); return json({ usuario: user }); }

  // --- técnico: trocar PIN e clientes recentes ---
  if (r0 === 'tecnico' && r1 === 'pin' && m === 'POST') {
    exigir(user, 'tecnico');
    const t = await db.prepare('SELECT * FROM tecnicos WHERE cod=?').bind(user.id).first();
    if (!igual((await hashSenha(String(corpo.pinAtual || ''), t.pin_salt)).hash, t.pin_hash)) falha('PIN atual incorreto.');
    if (!/^\d{4}$/.test(String(corpo.pinNovo || ''))) falha('O novo PIN precisa ter 4 números.');
    const { hash, salt } = await hashSenha(String(corpo.pinNovo));
    await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=? WHERE cod=?').bind(hash, salt, user.id).run();
    return json({ ok: true });
  }
  if (r0 === 'clientes-recentes' && m === 'GET') {
    const papel = exigir(user);
    const cod = papel === 'tecnico' ? user.id : parseInt(url.searchParams.get('tecnico'), 10);
    const r = await db.prepare(`SELECT c.cod_cliente, c.nome_cliente, c.cidade, MAX(s.criado_em) ult FROM sol_clientes c
      JOIN solicitacoes s ON s.id=c.solicitacao_id WHERE s.tecnico_cod=? GROUP BY c.cod_cliente, c.nome_cliente ORDER BY ult DESC LIMIT 50`).bind(cod || 0).all();
    return json(r.results);
  }

  // --- solicitações ---
  if (r0 === 'solicitacoes' && !r1 && m === 'POST') {
    const papel = exigir(user, 'tecnico', 'equipe', 'admin');
    let tec;
    if (papel === 'tecnico') tec = await db.prepare('SELECT * FROM tecnicos WHERE cod=?').bind(user.id).first();
    else tec = await db.prepare('SELECT * FROM tecnicos WHERE cod=?').bind(parseInt(corpo.tecnico_cod, 10) || 0).first();
    if (!tec) falha('Técnico não encontrado.');
    const tipo = corpo.tipo === 'peca' ? 'peca' : 'amostra';
    const clientes = Array.isArray(corpo.clientes) ? corpo.clientes.slice(0, 20) : [];
    if (!clientes.length) falha('Adicione pelo menos um cliente.');
    clientes.forEach((c, i) => {
      const n = `Cliente ${i + 1}: `;
      if (!txt(c.nome_cliente)) falha(n + 'informe o nome do cliente.');
      if (!c.sem_cadastro && !/^\d+$/.test(txt(c.cod_cliente))) falha(n + 'informe o código do cliente (ou marque "cliente sem cadastro").');
      if (c.sem_cadastro && !txt(c.cidade)) falha(n + 'para cliente sem cadastro, informe a cidade.');
      if (!FINALIDADES.includes(c.finalidade)) falha(n + 'escolha a finalidade.');
      if (!dataValida(c.data_teste)) falha(n + 'informe a data do teste.');
      const itens = Array.isArray(c.itens) ? c.itens : [];
      if (!itens.length) falha(n + 'adicione pelo menos um item.');
      itens.forEach((it) => {
        if (!txt(it.descricao)) falha(n + 'item sem descrição.');
        if (!(Number(it.qtd) > 0 && Number(it.qtd) <= 999)) falha(n + `quantidade inválida em "${txt(it.descricao, 40)}".`);
        if (!['UN', 'CX'].includes(it.unidade)) falha(n + 'unidade inválida.');
      });
    });
    const quem = papel === 'tecnico' ? `Téc. ${tec.nome}` : `${user.nome} (em nome de ${tec.nome})`;
    const ins = await db.prepare(`INSERT INTO solicitacoes (tecnico_cod, tecnico_nome, diretor, tipo, data_necessaria, observacao) VALUES (?,?,?,?,?,?)`)
      .bind(tec.cod, tec.nome, tec.diretor || null, tipo, dataValida(corpo.data_necessaria) ? corpo.data_necessaria : null, txt(corpo.observacao, 1000)).run();
    const id = ins.meta.last_row_id;
    try {
      for (const c of clientes) {
        const rc = await db.prepare(`INSERT INTO sol_clientes (solicitacao_id, cod_cliente, nome_cliente, cidade, finalidade, data_teste, motivo) VALUES (?,?,?,?,?,?,?)`)
          .bind(id, c.sem_cadastro ? '' : txt(c.cod_cliente, 12), txt(c.nome_cliente, 120), txt(c.cidade, 80), c.finalidade, c.data_teste, txt(c.motivo, 500)).run();
        const cid = rc.meta.last_row_id;
        await db.batch(c.itens.slice(0, 40).map((it) => db.prepare(`INSERT INTO sol_itens (solicitacao_id, cliente_id, cod_produto, descricao, qtd, unidade, fora_catalogo) VALUES (?,?,?,?,?,?,?)`)
          .bind(id, cid, parseInt(it.cod_produto, 10) || null, txt(it.descricao, 150), Number(it.qtd), it.unidade, it.fora_catalogo ? 1 : 0)));
      }
      await historico(db, id, quem, 'Solicitação criada').run();
    } catch (e) {
      await db.batch([db.prepare('DELETE FROM sol_itens WHERE solicitacao_id=?').bind(id), db.prepare('DELETE FROM sol_clientes WHERE solicitacao_id=?').bind(id), db.prepare('DELETE FROM solicitacoes WHERE id=?').bind(id)]);
      throw e;
    }
    return json({ ok: true, id });
  }

  if (r0 === 'solicitacoes' && !r1 && m === 'GET') {
    const papel = exigir(user);
    const where = [], args = [];
    if (papel === 'tecnico') { where.push('s.tecnico_cod=?'); args.push(user.id); }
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
    const sql = `SELECT s.*,
        (SELECT GROUP_CONCAT(c.nome_cliente, ' • ') FROM sol_clientes c WHERE c.solicitacao_id=s.id) clientes,
        (SELECT MIN(c.data_teste) FROM sol_clientes c WHERE c.solicitacao_id=s.id) primeira_data_teste,
        (SELECT COUNT(*) FROM sol_itens i WHERE i.solicitacao_id=s.id) n_itens
      FROM solicitacoes s ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 500`;
    const r = await db.prepare(sql).bind(...args).all();
    return json(r.results);
  }

  if (r0 === 'solicitacoes' && r1 && !r2 && m === 'GET') {
    const papel = exigir(user);
    const id = parseInt(r1, 10);
    const s = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s || (papel === 'tecnico' && s.tecnico_cod !== user.id)) falha('Solicitação não encontrada.', 404);
    const [cl, it, hi, tec] = await db.batch([
      db.prepare('SELECT * FROM sol_clientes WHERE solicitacao_id=? ORDER BY id').bind(id),
      db.prepare('SELECT * FROM sol_itens WHERE solicitacao_id=? ORDER BY id').bind(id),
      db.prepare('SELECT * FROM historico WHERE solicitacao_id=? ORDER BY id').bind(id),
      db.prepare('SELECT cod, nome, gm, diretor, telefone FROM tecnicos WHERE cod=?').bind(s.tecnico_cod),
    ]);
    const clientes = cl.results.map((c) => ({ ...c, itens: it.results.filter((i) => i.cliente_id === c.id) }));
    return json({ ...s, clientes, historico: hi.results, tecnico: tec.results[0] || null });
  }

  if (r0 === 'solicitacoes' && r1 && r2 === 'acao' && m === 'POST') {
    const papel = exigir(user);
    const id = parseInt(r1, 10);
    const acao = corpo.acao;
    const regra = ACOES[acao];
    if (!regra) falha('Ação desconhecida.');
    const [origens, destino, papeis] = regra;
    if (!papeis.includes(papel)) falha('Você não tem permissão para essa ação.', 403);
    const s = await db.prepare('SELECT * FROM solicitacoes WHERE id=?').bind(id).first();
    if (!s || (papel === 'tecnico' && s.tecnico_cod !== user.id)) falha('Solicitação não encontrada.', 404);
    if (papel === 'tecnico' && acao === 'cancelar' && s.status !== 'aguardando_aprovacao') falha('Só é possível cancelar antes da aprovação. Fale com a equipe.');
    if (papel === 'diretor' && s.diretor && user.diretor_de && s.diretor !== user.diretor_de) falha(`Esta solicitação é aprovada por ${s.diretor}.`, 403);
    if (!origens.includes(s.status)) falha(`Não é possível "${acao}" com a solicitação em "${STATUS[s.status]}".`);
    const quem = papel === 'tecnico' ? `Téc. ${user.nome}` : user.nome;
    const obs = txt(corpo.obs, 500);
    const sets = ["atualizado_em=datetime('now')"], args = [];
    let detalhe = obs;
    if (destino) { sets.push('status=?'); args.push(destino); }
    if (acao === 'aprovar') { sets.push("aprovado_por=?", "aprovado_em=datetime('now')"); args.push(user.nome); }
    if (acao === 'recusar') { if (!obs) falha('Informe o motivo da recusa.'); sets.push('motivo_recusa=?'); args.push(obs); }
    if (acao === 'assumir' || ((acao === 'lancar' || acao === 'separar' || acao === 'faturar') && !s.responsavel_id)) {
      sets.push('responsavel_id=?', 'responsavel_nome=?'); args.push(user.id, user.nome);
      if (acao === 'assumir' && s.status === 'aprovado') { sets.push('status=?'); args.push('em_lancamento'); }
    }
    if (acao === 'lancar') {
      const n = txt(corpo.num_orcamento, 20); if (!n) falha('Informe o nº do orçamento/pedido no Sankhya.');
      sets.push('num_orcamento=?'); args.push(n); detalhe = `Orçamento ${n}` + (obs ? ` — ${obs}` : '');
    }
    if (acao === 'faturar') {
      const n = txt(corpo.num_nota, 20); if (!n) falha('Informe o nº da nota fiscal.');
      sets.push('num_nota=?'); args.push(n); detalhe = `NF ${n}` + (obs ? ` — ${obs}` : '');
    }
    if (acao === 'comentar' && !obs) falha('Escreva o comentário.');
    const nomes = { aprovar: 'Aprovou', recusar: 'Recusou', assumir: 'Assumiu o envio', lancar: 'Lançou no Sankhya', separar: 'Marcou como separado', faturar: 'Faturou', concluir: 'Marcou como enviado/concluído', cancelar: 'Cancelou', reabrir: 'Reabriu', comentar: 'Comentou' };
    await db.batch([
      db.prepare(`UPDATE solicitacoes SET ${sets.join(', ')} WHERE id=?`).bind(...args, id),
      historico(db, id, quem, nomes[acao], detalhe),
    ]);
    return json({ ok: true });
  }

  // --- técnicos (cadastro) ---
  if (r0 === 'tecnicos' && !r1 && m === 'GET') {
    exigir(user, 'equipe', 'admin', 'diretor');
    const r = await db.prepare(`SELECT cod, nome, gm, diretor, telefone, ativo, (pin_hash IS NOT NULL) tem_pin,
      (SELECT COUNT(*) FROM solicitacoes s WHERE s.tecnico_cod=t.cod) n_solicitacoes FROM tecnicos t ORDER BY nome`).all();
    return json(r.results);
  }
  if (r0 === 'tecnicos' && r1 === 'importar' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas.slice(0, 2000) : [];
    const novos = [], atualizados = [];
    const existentes = new Set((await db.prepare('SELECT cod FROM tecnicos').all()).results.map((r) => r.cod));
    const stmts = [];
    for (const l of linhas) {
      const cod = parseInt(l.cod, 10), nome = txt(l.nome, 120).toUpperCase();
      if (!cod || !nome) continue;
      const diretor = /neid/i.test(l.diretor || '') ? 'Neidson' : /spin/i.test(l.diretor || '') ? 'Spini' : null;
      if (existentes.has(cod)) {
        stmts.push(db.prepare('UPDATE tecnicos SET nome=?, gm=COALESCE(NULLIF(?,\'\'),gm), diretor=COALESCE(?,diretor), telefone=COALESCE(NULLIF(?,\'\'),telefone), ativo=1 WHERE cod=?')
          .bind(nome, txt(l.gm, 80), diretor, txt(l.telefone, 30), cod));
        atualizados.push(cod);
      } else {
        const pin = gerarPin(); const { hash, salt } = await hashSenha(pin);
        stmts.push(db.prepare('INSERT INTO tecnicos (cod, nome, gm, diretor, telefone, pin_hash, pin_salt) VALUES (?,?,?,?,?,?,?)')
          .bind(cod, nome, txt(l.gm, 80), diretor, txt(l.telefone, 30), hash, salt));
        novos.push({ cod, nome, pin }); existentes.add(cod);
      }
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    return json({ novos, atualizados: atualizados.length });
  }
  if (r0 === 'tecnicos' && r1 && r2 === 'pin' && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const pin = gerarPin(); const { hash, salt } = await hashSenha(pin);
    const r = await db.prepare('UPDATE tecnicos SET pin_hash=?, pin_salt=? WHERE cod=?').bind(hash, salt, parseInt(r1, 10)).run();
    if (!r.meta.changes) falha('Técnico não encontrado.', 404);
    await limparFalhas(db, 'tec:' + parseInt(r1, 10));
    return json({ pin });
  }
  if (r0 === 'tecnicos' && r1 && !r2 && m === 'POST') {
    exigir(user, 'equipe', 'admin');
    const diretor = ['Spini', 'Neidson'].includes(corpo.diretor) ? corpo.diretor : null;
    const r = await db.prepare('UPDATE tecnicos SET nome=?, gm=?, diretor=?, telefone=?, ativo=? WHERE cod=?')
      .bind(txt(corpo.nome, 120).toUpperCase(), txt(corpo.gm, 80), diretor, txt(corpo.telefone, 30), corpo.ativo ? 1 : 0, parseInt(r1, 10)).run();
    if (!r.meta.changes) falha('Técnico não encontrado.', 404);
    return json({ ok: true });
  }

  // --- usuários do painel ---
  if (r0 === 'usuarios' && !r1 && m === 'GET') {
    exigir(user, 'admin');
    return json((await db.prepare('SELECT id, login, nome, papel, diretor_de, ativo FROM usuarios ORDER BY nome').all()).results);
  }
  if (r0 === 'usuarios' && !r1 && m === 'POST') {
    exigir(user, 'admin');
    const login = txt(corpo.login, 40).toLowerCase(), nome = txt(corpo.nome, 80), papel = corpo.papel, senha = String(corpo.senha || '');
    if (!/^[a-z0-9._-]{3,}$/.test(login)) falha('Login: use pelo menos 3 letras/números, sem espaço.');
    if (!nome || !['admin', 'equipe', 'diretor'].includes(papel) || senha.length < 6) falha('Preencha nome, papel e senha (mínimo 6 caracteres).');
    const diretor_de = papel === 'diretor' && ['Spini', 'Neidson'].includes(corpo.diretor_de) ? corpo.diretor_de : null;
    const { hash, salt } = await hashSenha(senha);
    try {
      await db.prepare('INSERT INTO usuarios (login, nome, papel, diretor_de, senha_hash, senha_salt) VALUES (?,?,?,?,?,?)').bind(login, nome, papel, diretor_de, hash, salt).run();
    } catch { falha('Esse login já existe.'); }
    return json({ ok: true });
  }
  if (r0 === 'usuarios' && r1 && m === 'POST') {
    exigir(user, 'admin');
    const id = parseInt(r1, 10);
    if (corpo.senha) {
      if (String(corpo.senha).length < 6) falha('Senha com pelo menos 6 caracteres.');
      const { hash, salt } = await hashSenha(String(corpo.senha));
      await db.prepare('UPDATE usuarios SET senha_hash=?, senha_salt=? WHERE id=?').bind(hash, salt, id).run();
    }
    if (corpo.ativo !== undefined) {
      if (id === user.id && !corpo.ativo) falha('Você não pode desativar o próprio usuário.');
      await db.prepare('UPDATE usuarios SET ativo=? WHERE id=?').bind(corpo.ativo ? 1 : 0, id).run();
    }
    return json({ ok: true });
  }
  if (r0 === 'minha-senha' && m === 'POST') {
    exigir(user, 'admin', 'equipe', 'diretor');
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
    const r = await db.prepare(`SELECT s.id, s.criado_em, s.status, s.tecnico_cod, s.tecnico_nome, s.diretor, s.aprovado_por, s.responsavel_nome,
        s.num_orcamento, s.num_nota, c.cod_cliente, c.nome_cliente, c.cidade, c.finalidade, c.data_teste, c.motivo,
        i.cod_produto, i.descricao, i.qtd, i.unidade
      FROM solicitacoes s JOIN sol_clientes c ON c.solicitacao_id=s.id JOIN sol_itens i ON i.cliente_id=c.id
      ORDER BY s.id DESC, c.id, i.id LIMIT 20000`).all();
    const cols = ['id', 'criado_em', 'status', 'tecnico_cod', 'tecnico_nome', 'diretor', 'aprovado_por', 'responsavel_nome', 'num_orcamento', 'num_nota',
      'cod_cliente', 'nome_cliente', 'cidade', 'finalidade', 'data_teste', 'motivo', 'cod_produto', 'descricao', 'qtd', 'unidade'];
    const esc = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const linhas = r.results.map((x) => cols.map((c) => esc(c === 'status' ? STATUS[x.status] : x[c])).join(';'));
    return new Response('﻿' + [cols.join(';'), ...linhas].join('\r\n'), {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="solicitacoes_amostras.csv"' },
    });
  }

  falha('Rota não encontrada.', 404);
}

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!env.DB) return erro('Banco D1 não conectado: crie o binding "DB" nas configurações do projeto.', 500);
  if (!env.AUTH_SECRET) return erro('Falta a variável AUTH_SECRET nas configurações do projeto.', 500);
  const partes = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  try {
    return await rota(request, env, partes);
  } catch (e) {
    if (e instanceof HttpErro) return erro(e.message, e.status);
    console.error(e);
    return erro('Erro inesperado no servidor: ' + e.message, 500);
  }
}
