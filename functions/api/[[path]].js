// API do site "Pedidos · Equipe Institucional" (Cloudflare Pages Functions + D1)
// ---------------------------------------------------------------------------
// Login: o MESMO da equipe no site de solicitações. Este site não guarda senha:
//   POST /api/login  -> repassa para  <SOLICITACOES_URL>/api/login/painel  e devolve o token de lá.
//   Cada chamada traz esse token; ele é conferido em <SOLICITACOES_URL>/api/me (com cache de 10 min).
// A senha do Sankhya NUNCA passa por aqui: ela vai do navegador direto para a ponte no PC da pessoa.
//
// Tabelas (schema.sql): lancamentos, vistas, eventos, sessoes
// Status de um lançamento: previa -> aprovado -> lancando -> lancado   (reprovado = pendência, erro)

const SOL_PADRAO = 'https://solicitacoes-1rt.pages.dev';
const ROT = { previa: 'Aguardando aprovação no site', reprovado: 'Pendência', aprovado: 'Pronto para lançar', lancando: 'Lançando', lancado: 'Lançado', erro: 'Erro ao lançar' };

class Falha extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const falha = (m, s) => { throw new Falha(m, s); };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const agora = () => new Date().toISOString();
const b64 = { para: (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); },
  de: (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)) };
// o D1 devolve BLOB como lista de números (ou ArrayBuffer, conforme a versão): sempre vira bytes de verdade
const bytesDe = (x) => x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x)
  : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength)
  : Array.isArray(x) ? Uint8Array.from(x) : typeof x === 'string' ? b64.de(x) : new Uint8Array(0);

async function sha(t) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''); }

let esquemaOk = false;
async function garantirEsquema(db) {
  if (esquemaOk) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS lancamentos (id TEXT PRIMARY KEY, sol_id INTEGER, status TEXT NOT NULL, dados TEXT NOT NULL,
      previa BLOB, espelho BLOB, criado_em TEXT, atualizado_em TEXT, atualizado_por TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ix_lanc_status ON lancamentos(status)'),
    db.prepare('CREATE TABLE IF NOT EXISTS vistas (sol_id INTEGER PRIMARY KEY, dados TEXT NOT NULL, em TEXT)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, lanc_id TEXT, sol_id INTEGER, quando TEXT, quem TEXT, acao TEXT, detalhe TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ix_ev_lanc ON eventos(lanc_id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS sessoes (hash TEXT PRIMARY KEY, usuario TEXT NOT NULL, valida_ate INTEGER NOT NULL)'),
  ]);
  esquemaOk = true;
}

// ------------------------------------------------------------------ login (via site de solicitações)
async function solicitacoes(env, caminho, { metodo = 'GET', corpo, token } = {}) {
  const base = (env.SOLICITACOES_URL || SOL_PADRAO).replace(/\/+$/, '');
  const r = await fetch(`${base}/api/${caminho}`, {
    method: metodo, body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
  });
  let d = null; try { d = await r.json(); } catch {}
  if (!r.ok) falha((d && d.erro) || `Site de solicitações respondeu ${r.status}.`, r.status === 401 ? 401 : 502);
  return d;
}
const podeUsar = (u) => u && u.t === 'usr' && ['equipe', 'admin'].includes(u.papel);
const podeVer = podeUsar; // só a equipe Institucional (e administradores)

async function usuario(env, req) {
  const tk = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!tk) falha('Faça login.', 401);
  const h = await sha(tk);
  const s = await env.DB.prepare('SELECT usuario, valida_ate FROM sessoes WHERE hash=?').bind(h).first();
  if (s && s.valida_ate > Date.now()) return { ...JSON.parse(s.usuario), token: tk };
  const r = await solicitacoes(env, 'me', { token: tk });
  const u = r.usuario;
  if (!podeVer(u)) falha('Apenas para a equipe Institucional.', 403);
  const pub = { t: u.t, id: u.id, nome: u.quem || u.nome, papel: u.papel, login: u.login || '' };
  await env.DB.prepare('INSERT OR REPLACE INTO sessoes (hash, usuario, valida_ate) VALUES (?,?,?)').bind(h, JSON.stringify(pub), Date.now() + 10 * 60e3).run();
  if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM sessoes WHERE valida_ate < ?').bind(Date.now()).run();
  return { ...pub, token: tk };
}
// a diretoria já aprovou a solicitação no site de solicitações? (só então lança no Sankhya)
async function diretoria(env, u, solId) {
  const s = await solicitacoes(env, `solicitacoes/${parseInt(solId, 10)}`, { token: u.token });
  const sol = s && s.solicitacao ? s.solicitacao : s;
  if (!sol) falha('Não achei a solicitação no site de solicitações.', 404);
  if (['recusado', 'cancelado'].includes(sol.status)) return { ok: false, fim: sol.status, motivo: sol.motivo_recusa || '' };
  return { ok: !!sol.aprovado_em, por: sol.aprovado_por || '', em: sol.aprovado_em || '' };
}
const exigirEquipe = (u) => { if (!podeUsar(u)) falha('A diretoria só visualiza. Aprovar e lançar é com a equipe.', 403); };

// ------------------------------------------------------------------ helpers
async function evento(db, lc, quem, acao, detalhe = '') {
  await db.prepare('INSERT INTO eventos (lanc_id, sol_id, quando, quem, acao, detalhe) VALUES (?,?,?,?,?,?)')
    .bind(lc.id, lc.sol_id ?? null, agora(), quem, acao, String(detalhe || '').slice(0, 500)).run();
}
async function pegar(db, id) {
  const r = await db.prepare('SELECT id, sol_id, status, dados, criado_em, atualizado_em, atualizado_por, previa IS NOT NULL AS tem_previa, espelho IS NOT NULL AS tem_espelho FROM lancamentos WHERE id=?').bind(id).first();
  if (!r) falha('Lançamento não encontrado.', 404);
  return { ...JSON.parse(r.dados), id: r.id, sol_id: r.sol_id, status: r.status, criado_em: r.criado_em, atualizado_em: r.atualizado_em,
    atualizado_por: r.atualizado_por, tem_previa: !!r.tem_previa, tem_espelho: !!r.tem_espelho };
}
async function gravar(db, lc, status, quem, { previa, espelho } = {}) {
  const { tem_previa, tem_espelho, ...dados } = lc;
  delete dados.status;
  const sets = ['status=?', 'dados=?', 'atualizado_em=?', 'atualizado_por=?'];
  const vals = [status, JSON.stringify(dados), agora(), quem];
  if (previa) { sets.push('previa=?'); vals.push(previa); }
  if (espelho) { sets.push('espelho=?'); vals.push(espelho); }
  await db.prepare(`UPDATE lancamentos SET ${sets.join(', ')} WHERE id=?`).bind(...vals, lc.id).run();
}
// muda o status só se ainda estiver num dos esperados (evita dois cliques ao mesmo tempo)
async function trocarStatus(db, id, de, para, quem) {
  const r = await db.prepare(`UPDATE lancamentos SET status=?, atualizado_em=?, atualizado_por=? WHERE id=? AND status IN (${de.map(() => '?').join(',')})`)
    .bind(para, agora(), quem, id, ...de).run();
  return r.meta && r.meta.changes > 0;
}

// ------------------------------------------------------------------ rotas
export async function onRequest(ctx) {
  const { request: req, env } = ctx;
  try {
    if (!env.DB) falha('Banco D1 não ligado: em Settings -> Bindings, adicione um D1 com o nome DB.', 500);
    await garantirEsquema(env.DB);
    const url = new URL(req.url);
    const p = (ctx.params.path || []).map(decodeURIComponent);
    const [r0, r1, r2] = p, m = req.method;
    const corpo = ['POST', 'PUT'].includes(m) ? await req.json().catch(() => ({})) : {};
    const db = env.DB;

    if (r0 === 'status' && m === 'GET') return json({ ok: true, solicitacoes: env.SOLICITACOES_URL || SOL_PADRAO });

    if (r0 === 'login' && m === 'POST') {
      const r = await solicitacoes(env, 'login/painel', { metodo: 'POST', corpo: { login: corpo.login, senha: corpo.senha } });
      if (!podeVer(r.usuario)) falha('Apenas para a equipe Institucional.', 403);
      return json({ token: r.token, usuario: { id: r.usuario.id, nome: r.usuario.quem || r.usuario.nome, papel: r.usuario.papel } });
    }

    const u = await usuario(env, req);
    if (r0 === 'eu' && m === 'GET') return json({ usuario: { nome: u.nome, papel: u.papel } });

    // ---- painel: tudo o que a tela precisa, sem os PDFs
    if (r0 === 'painel' && m === 'GET') {
      const dias = Math.min(parseInt(url.searchParams.get('dias') || '45', 10) || 45, 365);
      const desde = new Date(Date.now() - dias * 864e5).toISOString();
      const ls = await db.prepare(`SELECT id, sol_id, status, dados, criado_em, atualizado_em, atualizado_por, previa IS NOT NULL AS tem_previa, espelho IS NOT NULL AS tem_espelho
        FROM lancamentos WHERE status IN ('previa','reprovado','aprovado','lancando','erro') OR atualizado_em >= ? ORDER BY sol_id DESC, id`).bind(desde).all();
      const vs = await db.prepare('SELECT sol_id, dados, em FROM vistas ORDER BY sol_id DESC LIMIT 400').all();
      return json({
        lancamentos: ls.results.map((r) => ({ ...JSON.parse(r.dados), id: r.id, sol_id: r.sol_id, status: r.status, criado_em: r.criado_em,
          atualizado_em: r.atualizado_em, atualizado_por: r.atualizado_por, tem_previa: !!r.tem_previa, tem_espelho: !!r.tem_espelho })),
        avisos: vs.results.map((v) => ({ sol_id: v.sol_id, em: v.em, ...JSON.parse(v.dados) })).filter((v) => (v.avisos || []).length),
        usuario: { nome: u.nome, papel: u.papel },
      });
    }

    // ---- o robô / a ponte: quais solicitações já foram preparadas
    if (r0 === 'vistas' && m === 'GET') {
      const vs = await db.prepare('SELECT sol_id FROM vistas').all();
      return json({ ids: vs.results.map((v) => v.sol_id) });
    }
    // ---- o robô / a ponte: grava uma solicitação preparada (prévias + avisos) de uma vez
    if (r0 === 'preparadas' && m === 'POST') {
      exigirEquipe(u);
      const sid = parseInt(corpo.sol_id, 10); if (!sid) falha('sol_id inválido.');
      if (await db.prepare('SELECT 1 FROM vistas WHERE sol_id=?').bind(sid).first()) return json({ ok: true, ja_existia: true });
      const st = [db.prepare('INSERT INTO vistas (sol_id, dados, em) VALUES (?,?,?)').bind(sid, JSON.stringify(corpo.vista || {}), agora())];
      for (const lc of corpo.lancamentos || []) {
        const { previa_b64, status, ...d } = lc;
        st.push(db.prepare('INSERT OR IGNORE INTO lancamentos (id, sol_id, status, dados, previa, criado_em, atualizado_em, atualizado_por) VALUES (?,?,?,?,?,?,?,?)')
          .bind(lc.id, sid, 'previa', JSON.stringify(d), previa_b64 ? b64.de(previa_b64) : null, agora(), agora(), u.nome));
        st.push(db.prepare('INSERT INTO eventos (lanc_id, sol_id, quando, quem, acao, detalhe) VALUES (?,?,?,?,?,?)').bind(lc.id, sid, agora(), u.nome, 'prévia criada', ''));
      }
      await db.batch(st);
      return json({ ok: true });
    }
    // ---- preparar de novo uma solicitação (some das vistas; só se nada foi lançado)
    if (r0 === 'vistas' && r1 && m === 'DELETE') {
      exigirEquipe(u);
      const sid = parseInt(r1, 10);
      const lan = await db.prepare("SELECT 1 FROM lancamentos WHERE sol_id=? AND status IN ('lancado','lancando')").bind(sid).first();
      if (lan) falha('Essa solicitação já tem lançamento feito no Sankhya.');
      await db.batch([db.prepare('DELETE FROM lancamentos WHERE sol_id=?').bind(sid), db.prepare('DELETE FROM vistas WHERE sol_id=?').bind(sid)]);
      return json({ ok: true });
    }

    if (r0 === 'lancamentos' && r1) {
      const id = r1;
      if (!r2 && m === 'GET') {
        const lc = await pegar(db, id);
        const ev = await db.prepare('SELECT quando, quem, acao, detalhe FROM eventos WHERE lanc_id=? ORDER BY id').bind(id).all();
        return json({ ...lc, historico: ev.results });
      }
      if ((r2 === 'previa' || r2 === 'espelho') && m === 'GET') {
        const r = await db.prepare(`SELECT ${r2} AS pdf, dados FROM lancamentos WHERE id=?`).bind(id).first();
        if (!r || !r.pdf) falha('PDF não encontrado.', 404);
        const d = JSON.parse(r.dados);
        const nome = (r2 === 'previa' ? `PREVIA #${d.sol_id || ''} ` : '') + `${d.tipo_nome || ''} - ${d.codparc || ''} ${d.nomeparc || ''}`.trim() + '.pdf';
        return new Response(bytesDe(r.pdf), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(nome)}`, 'cache-control': 'no-store' } });
      }
      exigirEquipe(u);
      if (r2 === 'aprovar' && m === 'POST') {
        const lc = await pegar(db, id);
        if (!['previa', 'reprovado'].includes(lc.status)) falha(`Está "${ROT[lc.status]}".`);
        if (lc.precisa_tipneg && !lc.tipneg) falha('Escolha o tipo de negociação antes de aprovar.');
        const bloq = [...(lc.avisos || []), ...(lc.itens || []).flatMap((i) => i.avisos || [])].find((a) => /não encontrado/i.test(a));
        if (bloq) falha('Tem parceiro ou produto que não existe no Sankhya. Corrija ou reprove.');
        const dir = await diretoria(env, u, lc.sol_id);
        if (dir.fim) falha(`No site de solicitações a #${lc.sol_id} está ${dir.fim === 'recusado' ? 'recusada pela diretoria' : 'cancelada'}${dir.motivo ? ': ' + dir.motivo : ''}.`, 409);
        if (!dir.ok) falha(`A solicitação #${lc.sol_id} ainda não foi aprovada no site (pela diretoria ou pela equipe, no lugar dela). Quando aprovar, vem para "Prontos para lançar".`, 409);
        if (!(await trocarStatus(db, id, ['previa', 'reprovado'], 'aprovado', u.nome))) falha('Alguém mudou esse lançamento agora. Atualize a tela.');
        await gravar(db, { ...lc, aprovado_por: dir.por || u.nome, aprovado_em: agora(), diretoria_em: dir.em }, 'aprovado', u.nome);
        await evento(db, lc, u.nome, 'aprovado no site', dir.por ? `Aprovado no site por ${dir.por}` : 'Aprovado no site');
        return json({ ok: true });
      }
      if (r2 === 'reprovar' && m === 'POST') {
        const motivo = String(corpo.motivo || '').trim(); if (!motivo) falha('Escreva o motivo.');
        const lc = await pegar(db, id);
        if (!['previa', 'aprovado', 'erro', 'reprovado'].includes(lc.status)) falha(`Está "${ROT[lc.status]}".`);
        await gravar(db, { ...lc, motivo, reprovado_por: u.nome, reprovado_em: agora() }, 'reprovado', u.nome);
        await evento(db, lc, u.nome, 'reprovado', motivo);
        return json({ ok: true });
      }
      if (r2 === 'voltar' && m === 'POST') {
        const lc = await pegar(db, id);
        if (!['aprovado', 'erro'].includes(lc.status)) falha(`Está "${ROT[lc.status]}".`);
        await gravar(db, lc, 'previa', u.nome);
        await evento(db, lc, u.nome, 'voltou para aprovação');
        return json({ ok: true });
      }
      // a ponte grava a prévia refeita (depois de editar itens / valor / tipo de negociação)
      if (r2 === 'previa' && m === 'PUT') {
        const lc = await pegar(db, id);
        if (!['previa', 'reprovado'].includes(lc.status)) falha('Só dá para editar o que aguarda aprovação ou está em pendência.');
        const novo = { ...lc, ...corpo.dados, id: lc.id, sol_id: lc.sol_id };
        await gravar(db, novo, lc.status, u.nome, { previa: corpo.previa_b64 ? b64.de(corpo.previa_b64) : null });
        await evento(db, lc, u.nome, 'alterado', corpo.resumo || '');
        return json({ ok: true });
      }
      // a ponte reserva antes de lançar (dois cliques ao mesmo tempo: só um passa)
      if (r2 === 'reservar' && m === 'POST') {
        const antes = await pegar(db, id);
        const dir = await diretoria(env, u, antes.sol_id);
        if (!dir.ok) falha(dir.fim ? `No site a #${antes.sol_id} está ${dir.fim}: não lança.` : `A #${antes.sol_id} ainda não foi aprovada no site (diretoria ou equipe): não lança.`, 409);
        if (!(await trocarStatus(db, id, ['aprovado'], 'lancando', u.nome))) {
          const lc = await pegar(db, id); falha(`Não dá para lançar: está "${ROT[lc.status] || lc.status}".`, 409);
        }
        const lc = await pegar(db, id);
        await evento(db, lc, u.nome, 'lançando', corpo.sankhya_usuario ? `Sankhya: ${corpo.sankhya_usuario}` : '');
        return json(lc);
      }
      // a ponte devolve o resultado do lançamento
      if (r2 === 'resultado' && m === 'POST') {
        const lc = await pegar(db, id);
        if (lc.status !== 'lancando') falha(`Está "${ROT[lc.status]}".`);
        const extra = { ...corpo.dados };
        if (corpo.ok) {
          await gravar(db, { ...lc, ...extra, lancado_por: u.nome, lancado_em: agora() }, 'lancado', u.nome, { espelho: corpo.espelho_b64 ? b64.de(corpo.espelho_b64) : null });
          await evento(db, lc, u.nome, 'lançado', `Nro. Único ${extra.nunota || ''}${extra.sankhya_usuario ? ' · Sankhya: ' + extra.sankhya_usuario : ''}`);
        } else {
          await gravar(db, { ...lc, ...extra }, extra.criado_no_sankhya ? 'lancado' : 'erro', u.nome);
          await evento(db, lc, u.nome, 'erro ao lançar', extra.erro || '');
        }
        return json({ ok: true });
      }
      // depois de lançado: anexo no site de solicitações feito de novo
      if (r2 === 'anexado' && m === 'POST') {
        const lc = await pegar(db, id);
        await gravar(db, { ...lc, anexado_site: agora(), erro_site: null }, lc.status, u.nome);
        await evento(db, lc, u.nome, 'espelho anexado no site de solicitações');
        return json({ ok: true });
      }
    }
    falha('Rota não encontrada.', 404);
  } catch (e) {
    if (e instanceof Falha) return json({ erro: e.message }, e.status);
    return json({ erro: 'Erro interno: ' + (e && e.message) }, 500);
  }
}
