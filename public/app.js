// Pedidos · Equipe Institucional
// Site (Cloudflare) + ponte no PC de cada pessoa (http://localhost:8765) para falar com o Sankhya.
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ler = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const guardar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const dataBR = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

const PORTA_PONTE = 8765;
const NA_PONTE = ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === String(PORTA_PONTE);
const PONTE = NA_PONTE ? '' : `http://localhost:${PORTA_PONTE}`;
const app = $('#app');
let token = ler('ped_token'), eu = ler('ped_eu');
let dados = { lancamentos: [], avisos: [] }, aba = 'previa', ponte = null, timer = null;
let simular = ler('ped_simular'); if (simular === null) simular = true;

const ROT = { previa: 'Aguardando aprovação no site', reprovado: 'Pendência', aprovado: 'Pronto para lançar', lancando: 'Lançando…', lancado: 'Lançado', erro: 'Erro ao lançar' };
const PARTE = { cx: 'Amostra · CX', folder: 'Folder', peca: 'Bonificação · Peças', retira: 'Amostra · Retira' };
const ABAS = [
  ['previa', 'Aguardando aprovação', (l) => l.status === 'previa'],
  ['reprovado', 'Pendências', (l) => l.status === 'reprovado'],
  ['aprovado', 'Prontos para lançar', (l) => ['aprovado', 'lancando', 'erro'].includes(l.status)],
  ['lancado', 'Lançados', (l) => l.status === 'lancado'],
  ['avisos', 'Avisos', null],
];
const podeMexer = () => eu && ['equipe', 'admin'].includes(eu.papel);

function toast(msg, tipo = '') {
  const t = document.createElement('div'); t.className = 'toast ' + tipo; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), tipo === 'erro' ? 7000 : 4200);
}

// ------------------------------------------------------------------ chamadas
async function api(caminho, { metodo = 'GET', corpo, bruto = false } = {}) {
  const r = await fetch('/api/' + caminho, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } });
  if (r.status === 401 && token) { sair(true); throw new Error('Sua sessão expirou. Entre de novo.'); }
  if (bruto) { if (!r.ok) throw new Error('Não consegui abrir o arquivo.'); return r.blob(); }
  let d = null; try { d = await r.json(); } catch {}
  if (!r.ok) throw new Error((d && d.erro) || 'Falha de conexão.');
  return d;
}
async function chamarPonte(rota, corpo = {}) {
  let r;
  try {
    r = await fetch(PONTE + '/ponte/' + rota, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...corpo, token }) });
  } catch { ponte = null; desenharNav(); throw new Error('A ponte não está ligada neste computador.'); }
  let d = null; try { d = await r.json(); } catch {}
  if (!r.ok) {
    if (d && d.sankhya_desconectado) { ponte = { ...(ponte || {}), sankhya: null }; desenharNav(); }
    throw new Error((d && d.erro) || 'A ponte respondeu com erro.');
  }
  return d;
}
async function verPonte() {
  try {
    const r = await fetch(PONTE + '/ponte/status', { cache: 'no-store' });
    ponte = r.ok ? await r.json() : null;
  } catch { ponte = null; }
  desenharNav();
}

// ------------------------------------------------------------------ login
function telaLogin(msg = '') {
  clearInterval(timer);
  app.innerHTML = `<div class="login"><div class="login-cx">
    <img src="/img/logo-start.png" alt="Start">
    <h1>Pedidos.</h1>
    <p>Da solicitação ao Sankhya, com a aprovação da equipe.</p>
    <form id="f-login">
      <label class="campo">Login<input id="lg" autocomplete="username" autocapitalize="none" required></label>
      <label class="campo">Senha<input id="sn" type="password" autocomplete="current-password" required></label>
      <button class="btn" id="lg-ok">Entrar</button>
    </form>
    ${msg ? `<div class="erro-box" style="margin-top:1rem">${esc(msg)}</div>` : ''}
    <small>Apenas para a equipe Institucional. Use o mesmo login da equipe no site de solicitações.</small>
  </div></div>`;
  $('#lg').focus();
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault(); const b = $('#lg-ok'); b.disabled = true; b.textContent = 'Entrando…';
    try {
      const r = await api('login', { metodo: 'POST', corpo: { login: $('#lg').value.trim(), senha: $('#sn').value } });
      token = r.token; eu = r.usuario; guardar('ped_token', token); guardar('ped_eu', eu);
      iniciar();
    } catch (er) { telaLogin(er.message); }
  };
}
function sair(expirou) { token = null; eu = null; guardar('ped_token', null); guardar('ped_eu', null); telaLogin(expirou ? 'Sua sessão expirou. Entre de novo.' : ''); }

// ------------------------------------------------------------------ tela principal (padrão Apple Store)
const SECOES = [
  { k: 'previa', t: 'Aguardando aprovação.', s: 'O espelho já está na solicitação: diretoria (ou equipe, no lugar dela) aprova no site.', vazio: ['Nada aguardando aprovação.', 'Quando chegar solicitação, ela aparece aqui.'] },
  { k: 'aprovado', t: 'Prontos para lançar.', s: 'Aprovado no site: falta o seu clique.', vazio: ['Nada pronto para lançar.', 'Quando a solicitação for aprovada no site, o pedido vem para cá.'] },
  { k: 'reprovado', t: 'Pendências.', s: 'Reprovados ou recusados: ajuste e mande de novo.', vazio: ['Nenhuma pendência.', 'Tudo em dia por aqui.'] },
  { k: 'lancado', t: 'Lançados.', s: 'Os últimos pedidos que foram para o Sankhya.', vazio: ['Nada lançado ainda.', ''] },
  { k: 'avisos', t: 'Avisos.', s: 'O que o robô não conseguiu preparar sozinho.', vazio: ['Nenhum aviso.', 'Tudo o que chegou foi preparado.'] },
];
const ROT_ATALHO = { previa: 'Aguardando', aprovado: 'Prontos', reprovado: 'Pendências', lancado: 'Lançados', avisos: 'Avisos' };
const FILTRO = { previa: (l) => l.status === 'previa', aprovado: (l) => ['aprovado', 'lancando', 'erro'].includes(l.status), reprovado: (l) => l.status === 'reprovado', lancado: (l) => l.status === 'lancado' };

function esqueleto() {
  app.innerHTML = `<header class="gnav"><div class="gnav-in">
      <button class="logo" id="ir-topo" aria-label="Início"><img src="/img/logo-start.png" alt="Start"></button>
      <nav class="links">${SECOES.map((x) => `<button data-ir="${x.k}">${ROT_ATALHO[x.k] === 'Prontos' ? 'Prontos para lançar' : ROT_ATALHO[x.k]}</button>`).join('')}</nav>
      <div class="dir" id="nav-ctl"></div></div></header>
    <div id="simbanner"></div>
    <section class="cab-loja"><h1>Pedidos</h1>
      <div class="promo"><b>Aprove e lance os pedidos da equipe.</b>
        <span id="promo-sk"></span>
        <button id="buscar">Buscar novas solicitações ↗</button>
        <small id="atualizado"></small></div></section>
    <main id="prateleiras"></main>
    <footer class="rodape-pg"><div>Pedidos · Equipe Institucional — Start Química. As prévias usam preços estimados; o valor final é o do Sankhya.
      O Sankhya é acessado pela ponte no seu computador: a sua senha não passa pela internet.</div></footer>`;
  $('#ir-topo').onclick = () => window.scrollTo({ top: 0 });
  $('#buscar').onclick = buscarNovas;
  $$('.gnav .links button').forEach((b) => (b.onclick = () => irSecao(b.dataset.ir)));
}
function irSecao(k) { const el = $('#sec-' + k); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 60 }); }
function desenharNav() {
  const ctl = $('#nav-ctl'); if (!ctl) return;
  let cls, txt;
  if (!ponte) { cls = 'erro'; txt = 'Ponte desligada'; }
  else if (!ponte.sankhya) { cls = 'alerta'; txt = 'Conectar Sankhya'; }
  else { cls = 'ok'; txt = 'Sankhya · ' + ponte.sankhya.usuario; }
  ctl.innerHTML = `${podeMexer() ? `<button class="chave ${simular ? 'on' : ''}" id="sim" title="Simulação: o botão Lançar só mostra o que seria enviado"><i></i><span class="txt">Simulação</span></button>` : ''}
    <button class="${cls}" id="p-st"><span class="ponto"></span><span class="txt">${esc(txt)}</span></button>
    <button id="eu" title="Sair"><span class="txt">${esc(eu ? eu.nome.split(' ')[0] : '')} ·</span> Sair</button>`;
  $('#p-st').onclick = async () => (!ponte ? ((await ligarPonte()) ? (ponte.sankhya || (await esperarSankhya()) ? toast('Ponte ligada.', 'ok') : conectarSankhya()) : ajudaPonte()) : !ponte.sankhya ? conectarSankhya() : desconectarSankhya());
  $('#eu').onclick = () => sair();
  const sm = $('#sim'); if (sm) sm.onclick = () => { simular = !simular; guardar('ped_simular', simular); desenharNav(); };
  const pk = $('#promo-sk');
  if (pk) pk.innerHTML = !ponte ? '<button id="pk">Ligar a ponte deste computador ↗</button>' : !ponte.sankhya ? '<button id="pk">Conectar o seu Sankhya ↗</button>' : `<button id="pk">Conectado ao Sankhya como ${esc(ponte.sankhya.usuario)} ↗</button>`;
  const b = $('#pk'); if (b) b.onclick = () => $('#p-st').click();
  desenharBanner();
}
function desenharBanner() {
  const b = $('#simbanner'); if (!b) return;
  b.innerHTML = podeMexer() && simular ? `<div class="ribbon sim">Simulação ligada: o botão Lançar só mostra o que seria enviado ao Sankhya. <button id="sim-off">Desligar para lançar de verdade ›</button></div>` : '';
  const o = $('#sim-off'); if (o) o.onclick = () => { simular = false; guardar('ped_simular', false); desenharNav(); };
}
function contagem(f) { return dados.lancamentos.filter(f).length; }
function desenhar() {
  if (!$('#prateleiras')) return;
  $('#prateleiras').innerHTML = SECOES.map((x) => {
    let itens;
    if (x.k === 'avisos') itens = dados.avisos.map(cartaoAviso);
    else {
      let l = dados.lancamentos.filter(FILTRO[x.k]);
      if (x.k === 'lancado') l = l.sort((a, b) => String(b.lancado_em || '').localeCompare(String(a.lancado_em || ''))).slice(0, 30);
      itens = l.map(cartao);
    }
    if (!itens.length) itens = [`<div class="card vazio"><div class="txt"><h3>${esc(x.vazio[0])}</h3><p>${esc(x.vazio[1])}</p></div></div>`];
    const n = x.k === 'avisos' ? dados.avisos.length : dados.lancamentos.filter(FILTRO[x.k]).length;
    return `<section class="prat" id="sec-${x.k}"><div class="prat-cab"><h2>${esc(x.t)} <span>${n ? n + ' · ' : ''}${esc(x.s)}</span></h2></div>
      <div class="trilho" id="tr-${x.k}">${itens.join('')}</div></section>`;
  }).join('');
  $$('.card[data-id]').forEach((c) => (c.onclick = () => abrir(c.dataset.id)));
  $$('[data-prep]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); prepararDeNovo(b.dataset.prep); }));
}
const total = (l) => (l.itens || []).reduce((a, i) => a + Number(i.preco || 0) * Number(i.qtd || 0), 0);
const clsTipo = (l) => (l.parte === 'folder' ? 'folder' : l.parte === 'peca' ? 'bonif' : l.parte === 'retira' ? 'retira' : 'amostra');
const nAvisos = (l) => (l.avisos || []).length + (l.itens || []).reduce((a, i) => a + (i.avisos || []).length, 0);
function cartao(l) {
  const r = l.resumo || {};
  const selo = l.status === 'lancado' ? `<span class="selo ok">Nro. Único ${esc(l.nunota || '')}</span>`
    : l.status === 'erro' ? '<span class="selo erro">Erro ao lançar</span>' : l.status === 'lancando' ? '<span class="selo">Lançando…</span>'
    : l.status === 'reprovado' ? `<span class="selo erro">Reprovado</span>` : nAvisos(l) ? `<span class="selo aviso">${nAvisos(l)} aviso${nAvisos(l) > 1 ? 's' : ''}</span>` : '';
  const itens = (l.itens || []).slice(0, 4).map((i) => `<div class="linha-item"><span>${esc(i.descr)}</span><b>${Number(i.qtd)} ${esc(i.codvol || '')}</b></div>`).join('');
  const mais = (l.itens || []).length > 4 ? `<div class="rodape"><span>+ ${(l.itens.length - 4)} item(ns)</span></div>` : '';
  const quem = `#${l.sol_id} · ${r.tecnico || ''}${(r.clientes || []).length ? ' → ' + r.clientes[0] : ''}`;
  return `<button class="card ${l.status === 'lancado' ? 'tom-lancado' : 'tom-' + clsTipo(l)}" data-id="${esc(l.id)}">
    <div class="txt"><span class="eti ${l.status === 'previa' ? 'forte' : ''}">${l.status === 'previa' ? 'Novo · ' : ''}${esc(PARTE[l.parte] || l.tipo_nome)}</span>
      <h3>${esc(l.nomeparc || 'Parceiro ' + l.codparc)}</h3>
      <div class="preco">${l.status === 'lancado' ? 'Lançado' : 'Estimado'} ${brl(total(l))}</div></div>
    <div class="vis">${itens}${mais}
      <div class="rodape"><span>${esc(quem).slice(0, 70)}</span>${selo}</div></div>
  </button>`;
}
function cartaoAviso(v) {
  const r = v.resumo || {};
  return `<div class="card aviso-card"><div class="txt"><span class="eti forte">Solicitação #${esc(v.sol_id)}</span><h3>${esc(r.tecnico || '')}</h3>
      <div class="preco" style="color:var(--sub);font-size:14px">${esc((r.clientes || []).join(', '))}</div></div>
    <div class="vis">${(v.avisos || []).map((a) => `<div class="linha-item"><span>${esc(a)}</span></div>`).join('')}
      ${podeMexer() ? `<div class="rodape"><span>Corrigiu no site?</span><button class="btn sec peq" data-prep="${v.sol_id}">Preparar de novo</button></div>` : ''}</div></div>`;
}

async function carregar(silencioso) {
  try {
    const d = await api('painel');
    dados = d; if (d.usuario) { eu = { ...eu, ...d.usuario }; guardar('ped_eu', eu); desenharNav(); }
    const a = $('#atualizado'); if (a) a.textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    desenhar();
  } catch (e) { if (!silencioso) toast(e.message, 'erro'); }
}
async function buscarNovas() {
  const b = $('#buscar'); b.disabled = true; b.textContent = 'Procurando solicitações…';
  if (!(await precisaSankhya(buscarNovas))) { b.disabled = false; b.textContent = 'Buscar novas solicitações ↗'; return; }
  try {
    const r = await chamarPonte('buscar');
    toast(r.novas ? `${r.novas} solicitação(ões) nova(s) preparada(s).` : 'Nada novo no site de solicitações.', r.novas ? 'ok' : '');
    (r.mensagens || []).filter((m) => /erro/i.test(m)).slice(0, 3).forEach((m) => toast(m, 'erro'));
    await carregar();
  } catch (e) { toast(e.message, 'erro'); }
  b.disabled = false; b.textContent = 'Buscar novas solicitações ↗';
}
async function prepararDeNovo(sid) {
  try { await api('vistas/' + sid, { metodo: 'DELETE' }); toast('Vai ser preparada de novo na próxima busca.'); await carregar(); if (ponte && ponte.sankhya) buscarNovas(); }
  catch (e) { toast(e.message, 'erro'); }
}

// ------------------------------------------------------------------ janelas (sheets)
function janela(html, { peq = false } = {}) {
  fecharJanela();
  const f = document.createElement('div'); f.className = 'fundo';
  f.innerHTML = `<div class="sheet ${peq ? 'peq' : ''}">${html}</div>`;
  f.onclick = (e) => { if (e.target === f) fecharJanela(); };
  document.body.appendChild(f); document.body.style.overflow = 'hidden';
  $$('.fechar', f).forEach((b) => (b.onclick = fecharJanela));
  return f.firstElementChild;
}
function fecharJanela() { $$('.fundo').forEach((f) => { $$('iframe', f).forEach((i) => i.dataset.url && URL.revokeObjectURL(i.dataset.url)); f.remove(); }); document.body.style.overflow = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharJanela(); });

function ajudaPonte() {
  janela(`<div class="sheet-cab"><div><h2>Ponte desligada</h2><div class="de">Ela liga este site ao Sankhya pelo seu computador.</div></div><button class="fechar">×</button></div>
    <div style="padding:22px 32px 30px;display:flex;flex-direction:column;gap:.8rem;font-size:15px">
      <p style="margin:0">1. Se o navegador perguntar <b>"Abrir pythonw?"</b> / <b>"Abrir o aplicativo?"</b>, marque <b>Sempre permitir</b> e clique em <b>Abrir</b>.</p>
      <p style="margin:0">Se nunca perguntou: na pasta <b>automacao_sankhya</b>, rode uma vez o <b>INSTALAR.bat</b> (ou abra o <b>ABRIR_PONTE.bat</b>).</p>
      <p style="margin:0">2. Libere o Chrome uma vez: clique no ícone à esquerda do endereço → <b>Configurações do site</b> → <b>Rede local</b> e <b>Apps no dispositivo</b> = <b>Permitir</b> (faça neste site e no Painel Start).</p>
      <p style="margin:0">3. Se mesmo assim não conectar, use o site por <a href="http://localhost:${PORTA_PONTE}">http://localhost:${PORTA_PONTE}</a> (a ponte mostra o mesmo site).</p>
      <div><button class="btn" id="tentar">Tentar de novo</button></div></div>`, { peq: true });
  $('#tentar').onclick = async () => { if (await ligarPonte()) { fecharJanela(); toast('Ponte ligada.', 'ok'); if (!ponte.sankhya && !(await esperarSankhya())) conectarSankhya(); } else toast('Ainda não encontrei a ponte.', 'erro'); };
}
function conectarSankhya(depois) {
  const s = janela(`<div class="sheet-cab"><div><h2>Conectar Sankhya</h2><div class="de">Com o <b>seu</b> usuário: é ele que aparece nos pedidos lançados.</div></div><button class="fechar">×</button></div>
    <form id="f-sk" style="padding:22px 32px 30px;display:flex;flex-direction:column;gap:.8rem">
      <label class="campo">Usuário do Sankhya<input id="sk-u" autocomplete="off" autocapitalize="none" required></label>
      <label class="campo">Senha do Sankhya<input id="sk-s" type="password" autocomplete="off" required></label>
      <button class="btn" id="sk-ok">Conectar</button>
      <small style="color:var(--sub)">A senha vai direto para a ponte no seu computador e dela para o Sankhya. Não passa pela internet e não fica salva.</small>
    </form>`, { peq: true });
  $('#sk-u', s).focus();
  $('#f-sk', s).onsubmit = async (e) => {
    e.preventDefault(); const b = $('#sk-ok', s); b.disabled = true; b.textContent = 'Conectando…';
    try {
      const r = await chamarPonte('sankhya/entrar', { usuario: $('#sk-u', s).value.trim(), senha: $('#sk-s', s).value });
      ponte = r; desenharNav(); fecharJanela(); toast('Sankhya conectado: ' + r.sankhya.usuario, 'ok');
      if (depois) depois();
    } catch (er) { toast(er.message, 'erro'); b.disabled = false; b.textContent = 'Conectar'; }
  };
}
async function desconectarSankhya() {
  if (!confirm('Desconectar o Sankhya desta ponte?')) return;
  try { ponte = await chamarPonte('sankhya/sair'); desenharNav(); } catch (e) { toast(e.message, 'erro'); }
}
// Liga a ponte do computador pelo atalho "pedidosponte:" (criado pelo INSTALAR.bat) e espera ela responder.
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
function chamarAtalhoPonte() {
  const a = document.createElement('a'); a.href = 'pedidosponte://ligar'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
}
async function ligarPonte() {
  await verPonte(); if (ponte) return true;
  toast('Ligando a ponte deste computador…');
  chamarAtalhoPonte();
  for (let i = 0; i < 20; i++) { await espera(1000); await verPonte(); if (ponte) return true; }
  return false;
}
// A ponte conecta sozinha no Sankhya com o login salvo no credenciais.ini do computador; espera alguns segundos.
async function esperarSankhya() {
  for (let i = 0; i < 15 && ponte && !ponte.sankhya && ponte.conectando; i++) { await espera(1000); await verPonte(); }
  return !!(ponte && ponte.sankhya);
}
async function precisaSankhya(depois) {
  if (!ponte && !(await ligarPonte())) { ajudaPonte(); return false; }
  if (!ponte.sankhya && !(await esperarSankhya())) { conectarSankhya(depois); return false; }
  return true;
}

// ------------------------------------------------------------------ detalhe de um lançamento
async function abrir(id) {
  let l;
  try { l = await api('lancamentos/' + encodeURIComponent(id)); } catch (e) { return toast(e.message, 'erro'); }
  const r = l.resumo || {};
  const editavel = podeMexer() && ['previa', 'reprovado'].includes(l.status);
  const folder = l.tipo_key === '2';
  const s = janela(`
    <div class="sheet-cab"><div>
        <span class="eti">${esc(PARTE[l.parte] || l.tipo_nome)} · TOP ${esc(l.top)}</span>
        <h2>${esc(l.nomeparc || 'Parceiro ' + l.codparc)}</h2>
        <div class="de">Parceiro ${esc(l.codparc)} · Solicitação #${esc(l.sol_id)} · ${esc(ROT[l.status] || l.status)}</div></div>
      <button class="fechar" aria-label="Fechar">×</button></div>
    <div class="sheet-corpo">
      <div class="esq">
        ${l.status === 'reprovado' ? `<div class="erro-box"><b>Reprovado</b> por ${esc(l.reprovado_por || '')}: ${esc(l.motivo || '')}<br>Ajuste o que precisa, salve e aprove de novo.</div>` : ''}
        ${l.status === 'erro' ? `<div class="erro-box"><b>Erro na última tentativa:</b> ${esc(l.erro || '')}<br>Confira no Sankhya se o pedido chegou a ser criado antes de tentar de novo.</div>` : ''}
        ${l.status === 'lancado' && l.nunota ? emailConfirmacaoHTML(l) : ''}
        ${l.status === 'lancado' ? `<div class="ok-box"><b>Lançado</b> por ${esc(l.lancado_por || '')} (Sankhya: ${esc(l.sankhya_usuario || '')}) em ${dataBR(l.lancado_em)} · Nro. Único <b>${esc(l.nunota || '')}</b>${l.numnota ? ' · Nota ' + esc(l.numnota) : ''}</div>` : ''}
        ${l.status === 'lancado' && l.erro_site ? `<div class="erro-box">Não anexou no site de solicitações: ${esc(l.erro_site)}</div>` : ''}
        <div class="bloco"><h4>Solicitação</h4><dl class="info">
          <dt>Técnico</dt><dd>${esc(r.tecnico || '')} ${r.tecnico_cod ? '(' + esc(r.tecnico_cod) + ')' : ''}</dd>
          ${(r.clientes || []).length ? `<dt>Cliente</dt><dd>${esc(r.clientes.join('; '))}</dd>` : ''}
          <dt>Frete</dt><dd>${l.frete === 'F' ? 'FOB' : 'CIF'}</dd>
          <dt>Tipo neg.</dt><dd id="tn-area">${esc(l.tipneg || '—')} ${esc(l.tipneg_nome || '')}</dd>
          ${r.observacao ? `<dt>Obs.</dt><dd>${esc(r.observacao)}</dd>` : ''}
          ${l.itens_folder ? `<dt>Avulsos</dt><dd>${esc(l.itens_folder)}</dd>` : ''}</dl></div>
        ${(l.avisos || []).map((a) => `<div class="aviso-box">${esc(a)}</div>`).join('')}
        <div class="bloco"><h4>${folder ? 'Palete do técnico' : 'Itens'}</h4>${tabelaItens(l, editavel)}
          ${editavel && !folder ? `<div class="linha-incluir"><input id="inc-cod" placeholder="Código" inputmode="numeric"><input id="inc-qtd" type="number" min="1" value="1" style="width:80px"><button class="btn sec peq" id="inc-ok">Incluir produto</button></div>` : ''}
          ${editavel && folder ? `<div style="margin-top:.8rem;display:flex;gap:.6rem;align-items:center;flex-wrap:wrap"><span class="de" style="color:var(--sub);font-size:14px">Valor do folder</span>
            <div class="seg" id="vf">${[20, 50, 100].map((v) => `<button data-v="${v}" class="${Number(l.itens[0].preco_fixo || l.itens[0].preco) === v ? 'on' : ''}">R$ ${v}</button>`).join('')}</div>
            <input id="vf-outro" type="number" min="1" step="0.01" placeholder="Outro" style="width:90px;border:1px solid var(--line);border-radius:10px;padding:.35rem .5rem"></div>` : ''}
          <p style="font-size:12.5px;color:var(--sub);margin:.6rem 0 0">Preço da prévia é estimado (último valor lançado). O valor final é o do Sankhya${folder ? '' : ''}${folder ? ', exceto o folder, que usa o valor escolhido' : ''}.</p></div>
        <div class="bloco"><h4>Histórico</h4><ul class="hist">${(l.historico || []).map((h) => `<li><b>${esc(h.acao)}</b> · ${esc(h.quem)} · ${dataBR(h.quando)}${h.detalhe ? ' · ' + esc(h.detalhe) : ''}</li>`).join('') || '<li>—</li>'}</ul></div>
      </div>
      <div class="dir"><iframe class="pdf" id="pdf" title="Espelho"></iframe>
        <div class="pdf-rod"><span id="pdf-rot">${l.tem_espelho ? 'Espelho do Sankhya' : 'Prévia (ainda não lançado)'}</span><span class="pdf-bts"><button id="pdf-ampliar" disabled>Ampliar</button><a id="pdf-baixar" href="#" aria-disabled="true">Baixar PDF</a><a id="pdf-aba" href="#">Abrir em nova aba</a></span></div></div>
    </div>
    <div class="sheet-rod" id="acoes"></div>`);
  s.dataset.id = l.id;
  // PDF: prévia ou espelho final
  const qual = l.tem_espelho ? 'espelho' : 'previa';
  if (l.tem_espelho || l.tem_previa) {
    api(`lancamentos/${encodeURIComponent(l.id)}/${qual}`, { bruto: true }).then((b) => {
      const u = URL.createObjectURL(b); const fr = $('#pdf', s); if (!fr) return URL.revokeObjectURL(u);
      const ver = u + '#navpanes=0&view=FitH';   // sem miniaturas, página na largura toda
      fr.dataset.url = u;
      if (ehMovel()) mostrarPdfMovel(s, b, u); else fr.src = ver;
      const nome = ((qual === 'previa' ? `PREVIA #${l.sol_id || ''} ` : '') + `${l.tipo_nome || ''} - ${l.codparc || ''} ${l.nomeparc || ''}`).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
      const bx = $('#pdf-baixar', s); bx.href = u; bx.download = nome; bx.removeAttribute('aria-disabled');
      const ab = $('#pdf-aba', s); ab.href = ver; ab.target = '_blank';
      const am = $('#pdf-ampliar', s); am.disabled = false; am.onclick = () => (s._imgs ? ampliarImagens(s._imgs, u, nome) : ampliarPdf(ver, u, nome));
      s._nome = nome;
    }).catch(() => { $('#pdf-rot', s).textContent = 'PDF indisponível'; });
  } else $('#pdf-rot', s).textContent = 'Sem PDF';
  if (editavel) ligarEdicao(s, l);
  $$('[data-copiar]', s).forEach((bt) => (bt.onclick = async () => { const e = emailConfirmacao(l); toast((await copiar(e[bt.dataset.copiar])) ? 'Copiado. É só colar no e-mail.' : 'Não consegui copiar: selecione e copie à mão.', 'ok'); }));
  acoes(s, l);
}
async function mostrarPdfMovel(s, blob, u) {
  const fr = $('#pdf', s), box = document.createElement('div'); box.className = 'pdf-paginas'; box.innerHTML = '<div class="pdf-carregando">Carregando o espelho…</div>';
  fr.replaceWith(box);
  try {
    const imgs = await pdfEmImagens(blob, box.clientWidth || window.innerWidth);
    s._imgs = imgs;
    box.innerHTML = imgs.map((x, i) => `<img src="${x}" alt="Página ${i + 1}">`).join('') + '<div class="pdf-dica">Toque no espelho para ampliar</div>';
    box.onclick = () => ampliarImagens(imgs, u, s._nome || 'espelho.pdf');
  } catch (e) {
    box.innerHTML = `<div class="pdf-carregando">Não deu para mostrar o espelho aqui.<br><a href="${u}" target="_blank">Abrir o PDF</a></div>`;
  }
}
// celular: espelho em tela cheia com zoom (+ / −) e arrastar
function ampliarImagens(imgs, u, nome) {
  const f = document.createElement('div'); f.className = 'pdf-cheio';
  const niveis = [100, 160, 230, 320]; let z = 0;
  f.innerHTML = `<div class="pdf-cheio-cab"><span class="zoom"><button data-z="-1" aria-label="Diminuir">−</button><button data-z="1" aria-label="Aumentar">+</button></span>
    <span><a href="${u}" download="${esc(nome)}">Baixar PDF</a><button class="fechar-cheio">Fechar</button></span></div>
    <div class="pdf-rolagem"><div class="pdf-folhas">${imgs.map((x, i) => `<img src="${x}" alt="Página ${i + 1}">`).join('')}</div></div>`;
  const folhas = $('.pdf-folhas', f);
  $$('[data-z]', f).forEach((b) => (b.onclick = () => { z = Math.max(0, Math.min(niveis.length - 1, z + Number(b.dataset.z))); folhas.style.width = niveis[z] + '%'; }));
  const sair = () => { f.remove(); document.removeEventListener('keydown', esc1, true); };
  const esc1 = (e) => { if (e.key === 'Escape') { e.stopPropagation(); sair(); } };
  document.addEventListener('keydown', esc1, true);
  $('.fechar-cheio', f).onclick = sair;
  document.body.appendChild(f);
}
// espelho em tela cheia, para ler com calma
function ampliarPdf(ver, u, nome) {
  const f = document.createElement('div'); f.className = 'pdf-cheio';
  f.innerHTML = `<div class="pdf-cheio-cab"><b>${esc(nome)}</b><span><a href="${u}" download="${esc(nome)}">Baixar PDF</a><button class="fechar-cheio">Fechar</button></span></div><iframe title="Espelho" src="${ver}"></iframe>`;
  const sair = () => { f.remove(); document.removeEventListener('keydown', esc1, true); };
  const esc1 = (e) => { if (e.key === 'Escape') { e.stopPropagation(); sair(); } };
  document.addEventListener('keydown', esc1, true);
  $('.fechar-cheio', f).onclick = sair;
  document.body.appendChild(f);
}
const ehMovel = () => matchMedia('(max-width: 900px), (pointer: coarse)').matches;
// No celular o navegador não mostra PDF dentro da página (iPhone corta, Android nem abre).
// Então o espelho vira imagens nítidas, uma por página, desenhadas com o pdf.js.
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let pdfjsPromessa = null;
function carregarPdfjs() {
  if (!pdfjsPromessa) pdfjsPromessa = new Promise((ok, erro) => {
    const sc = document.createElement('script'); sc.src = PDFJS + 'pdf.min.js';
    sc.onload = () => { try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); } catch (e) { erro(e); } };
    sc.onerror = () => { pdfjsPromessa = null; erro(new Error('sem pdf.js')); };
    document.head.appendChild(sc);
  });
  return pdfjsPromessa;
}
async function pdfEmImagens(blob, largura) {
  const lib = await carregarPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const urls = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n);
    const v0 = pg.getViewport({ scale: 1 });
    const esc_ = Math.min(4, Math.max(2, (largura * (window.devicePixelRatio || 1) * 1.6) / v0.width)); // nítido mesmo ampliando
    const v = pg.getViewport({ scale: esc_ });
    const c = document.createElement('canvas'); c.width = Math.floor(v.width); c.height = Math.floor(v.height);
    await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
    urls.push(await new Promise((ok) => c.toBlob((b) => ok(URL.createObjectURL(b)), 'image/png')));
  }
  return urls;
}
// texto pronto do e-mail pedindo a confirmação do pedido no Sankhya (copiar e colar)
function emailConfirmacao(l) {
  const h = new Date().getHours();
  return { assunto: 'Confirmação de pedido',
    corpo: `${h < 12 ? 'Bom dia!' : 'Boa tarde!'}\n\nPor favor, confirmar o pedido:\n\nPA: ${l.codparc || ''} ${l.nomeparc || ''}\nNU: ${l.nunota || ''}\n\nAguardo retorno.\n\nAtt.;` };
}
function emailConfirmacaoHTML(l) {
  const e = emailConfirmacao(l);
  return `<div class="bloco email-conf"><h4>E-mail de confirmação</h4>
    <div class="email-linha"><span>Assunto</span><b>${esc(e.assunto)}</b><button class="link" data-copiar="assunto">Copiar</button></div>
    <pre class="email-corpo">${esc(e.corpo)}</pre>
    <button class="btn peq" data-copiar="corpo">Copiar texto do e-mail</button></div>`;
}
async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch {
    const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return ok;
  }
}
function tabelaItens(l, editavel) {
  return `<table class="itens"><thead><tr><th>Produto</th><th class="r">Qtd</th><th>Vol.</th><th class="r">Preço</th><th class="r">Total</th>${editavel ? '<th></th>' : ''}</tr></thead><tbody>
    ${(l.itens || []).map((i, k) => `<tr data-k="${k}"><td class="prod"><span class="cod">${esc(i.codprod)}</span> ${esc(i.descr)}${(i.avisos || []).map((a) => `<div style="color:var(--laranja);font-size:12.5px">${esc(a.replace('[sk] ', ''))}</div>`).join('')}</td>
      <td class="r">${editavel ? `<input type="number" min="0" step="1" value="${Number(i.qtd)}" data-q="${k}">` : `<span class="num">${Number(i.qtd)}</span>`}</td>
      <td class="vol">${esc(i.codvol || '')}</td><td class="r num pr">${i.preco != null ? brl(i.preco) : '<span style="color:var(--sub)">sistema</span>'}</td>
      <td class="r num tot">${brl(Number(i.preco || 0) * Number(i.qtd || 0))}</td>${editavel ? `<td><button class="rm" data-rm="${k}" title="Remover">×</button></td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td colspan="4" style="text-align:right;color:var(--sub);font-size:13px;padding-top:.6rem">Total estimado</td><td class="r num" style="font-weight:600;padding-top:.6rem">${brl(total(l))}</td>${editavel ? '<td></td>' : ''}</tr></tfoot></table>`;
}
function ligarEdicao(s, l) {
  const rem = new Set();
  $$('[data-rm]', s).forEach((b) => (b.onclick = () => { const k = b.dataset.rm; rem.has(k) ? rem.delete(k) : rem.add(k); b.closest('tr').classList.toggle('removido', rem.has(k)); marcar(); }));
  $$('[data-q]', s).forEach((i) => (i.oninput = marcar));
  let vf = null;
  $$('#vf button', s).forEach((b) => (b.onclick = () => { $$('#vf button', s).forEach((x) => x.classList.toggle('on', x === b)); vf = Number(b.dataset.v); $('#vf-outro', s).value = ''; marcar(); }));
  const vo = $('#vf-outro', s); if (vo) vo.oninput = () => { $$('#vf button', s).forEach((x) => x.classList.remove('on')); vf = Number(vo.value) || null; marcar(); };
  // tipo de negociação (bonificação/orçamento)
  if ((l.tipneg_opcoes || []).length) {
    $('#tn-area', s).innerHTML = `<select id="tn" style="border:1px solid var(--line);border-radius:10px;padding:.3rem .5rem">${l.tipneg_opcoes.map(([c, n]) => `<option value="${esc(c)}" ${Number(c) === Number(l.tipneg) ? 'selected' : ''}>${esc(c)} - ${esc(n)}</option>`).join('')}</select>`;
    $('#tn', s).onchange = marcar;
  }
  function mudancas() {
    const m = {};
    const itens = l.itens.map((i, k) => ({ codprod: i.codprod, qtd: rem.has(String(k)) ? 0 : Number(($(`[data-q="${k}"]`, s) || {}).value ?? i.qtd) }));
    if (itens.some((x, k) => x.qtd !== Number(l.itens[k].qtd))) m.itens = itens;
    if (vf && vf !== Number(l.itens[0].preco_fixo || l.itens[0].preco)) m.valor_folder = vf;
    const tn = $('#tn', s); if (tn && Number(tn.value) !== Number(l.tipneg)) m.tipneg = { cod: Number(tn.value), nome: (l.tipneg_opcoes.find(([c]) => Number(c) === Number(tn.value)) || [])[1] || '' };
    return m;
  }
  function marcar() { const b = $('#salvar', s); if (b) b.disabled = !Object.keys(mudancas()).length; }
  s._mudancas = mudancas;
  const inc = $('#inc-ok', s);
  if (inc) inc.onclick = async () => {
    const cod = $('#inc-cod', s).value.trim(); if (!/^\d+$/.test(cod)) return toast('Digite só o código numérico do produto.', 'erro');
    await refazer(l, { ...mudancas(), incluir: { codprod: Number(cod), qtd: Number($('#inc-qtd', s).value) || 1 } });
  };
}
async function refazer(l, m) {
  if (!(await precisaSankhya(() => refazer(l, m)))) return false;
  const s = $('.sheet'); s && s.classList.add('carregando');
  try { const r = await chamarPonte('refazer', { id: l.id, ...m }); toast('Prévia refeita' + (r.resumo ? ': ' + r.resumo : '.'), 'ok'); await carregar(true); abrir(l.id); return true; }
  catch (e) { toast(e.message, 'erro'); s && s.classList.remove('carregando'); return false; }
}
function acoes(s, l) {
  const a = $('#acoes', s);
  if (!podeMexer()) { a.innerHTML = '<span class="esp">Diretoria: somente visualização.</span><button class="btn sec fechar">Fechar</button>'; $$('.fechar', a).forEach((b) => (b.onclick = fecharJanela)); return; }
  if (['previa', 'reprovado'].includes(l.status)) {
    a.innerHTML = `<span class="esp"><input id="motivo" placeholder="Motivo para reprovar" style="border:1px solid var(--line);border-radius:999px;padding:.5rem .9rem;min-width:220px"><button class="btn verm peq" id="reprovar">${l.status === 'reprovado' ? 'Reprovar de novo' : 'Reprovar'}</button></span>
      <button class="btn sec" id="salvar" disabled>Salvar alterações</button><button class="btn verde" id="aprovar" title="Confere no site de solicitações se já foi aprovada (diretoria ou equipe)">Já foi aprovada?</button>`;
    $('#salvar', s).onclick = async () => { await refazer(l, s._mudancas()); };
    $('#reprovar', s).onclick = async () => {
      const motivo = $('#motivo', s).value.trim(); if (!motivo) { $('#motivo', s).focus(); return toast('Escreva o motivo da reprovação.', 'erro'); }
      try { await api(`lancamentos/${encodeURIComponent(l.id)}/reprovar`, { metodo: 'POST', corpo: { motivo } }); toast('Foi para Pendências.'); fecharJanela(); carregar(); } catch (e) { toast(e.message, 'erro'); }
    };
    $('#aprovar', s).onclick = async () => {
      const m = s._mudancas ? s._mudancas() : {};
      if (Object.keys(m).length && !(await refazer(l, m))) return;
      try { await api(`lancamentos/${encodeURIComponent(l.id)}/aprovar`, { metodo: 'POST' }); toast('Aprovada no site: foi para Prontos para lançar.', 'ok'); fecharJanela(); carregar(); } catch (e) { toast(e.message, 'erro'); }
    };
    return;
  }
  if (['aprovado', 'erro'].includes(l.status)) {
    a.innerHTML = `<span class="esp">Aprovado no site${l.aprovado_por ? ' por ' + esc(l.aprovado_por) : ''} ${l.diretoria_em ? '· ' + dataBR(l.diretoria_em) : ''}</span>
      <button class="btn sec" id="voltar">Voltar para aguardando</button>
      ${l.status === 'aprovado' ? `<label class="check"><input type="checkbox" id="conferi">Conferi</label><button class="btn ${simular ? 'sec' : ''}" id="lancar" disabled>${simular ? 'Simular lançamento' : 'Lançar no Sankhya'}</button>` : ''}`;
    $('#voltar', s).onclick = async () => { try { await api(`lancamentos/${encodeURIComponent(l.id)}/voltar`, { metodo: 'POST' }); fecharJanela(); carregar(); } catch (e) { toast(e.message, 'erro'); } };
    const c = $('#conferi', s), b = $('#lancar', s);
    if (c) c.onchange = () => (b.disabled = !c.checked);
    if (b) b.onclick = () => lancar(l, b);
    return;
  }
  if (l.status === 'lancado') {
    const anexar = ['cx', 'retira', 'peca'].includes(l.parte) && !l.anexado_site;
    a.innerHTML = `<span class="esp">${['cx', 'retira', 'peca'].includes(l.parte) ? (l.anexado_site ? 'Espelho anexado no site de solicitações.' : 'Espelho ainda não anexado no site de solicitações.') : 'Folder: marque a parte Folder como separada no site quando montar as caixas.'}</span>
      ${anexar ? '<button class="btn" id="anexar">Anexar no site</button>' : ''}<button class="btn sec fechar">Fechar</button>`;
    $$('.fechar', a).forEach((x) => (x.onclick = fecharJanela));
    const ax = $('#anexar', s);
    if (ax) ax.onclick = async () => { ax.disabled = true; try { await chamarPonte('anexar', { id: l.id }); toast('Espelho anexado.', 'ok'); fecharJanela(); carregar(); } catch (e) { toast(e.message, 'erro'); ax.disabled = false; } };
    return;
  }
  a.innerHTML = `<span class="esp">${esc(ROT[l.status] || l.status)}</span><button class="btn sec fechar">Fechar</button>`;
  $$('.fechar', a).forEach((x) => (x.onclick = fecharJanela));
}
async function lancar(l, b) {
  const txt = b.textContent; b.disabled = true; b.textContent = 'Ligando a ponte…';
  if (!(await precisaSankhya(() => lancar(l, b)))) { b.disabled = false; b.textContent = txt; return; }
  b.textContent = simular ? 'Simulando…' : 'Lançando no Sankhya…';
  try {
    const r = await chamarPonte('lancar', { id: l.id, simular });
    if (r.simulado) { toast('Simulação (nada foi gravado): ' + r.texto); b.disabled = false; b.textContent = txt; return; }
    toast(`Lançado! Nro. Único ${r.nunota}` + (r.anexado_site ? ' · espelho anexado no site.' : ''), 'ok');
    fecharJanela(); await carregar(); irSecao('lancado');
  } catch (e) { toast(e.message, 'erro'); b.disabled = false; b.textContent = txt; carregar(true); }
}

// ------------------------------------------------------------------ dentro do app Painel Start (login único)
const EM_APP = (() => { try { return window.top !== window.self; } catch { return true; } })();
const origemAppOk = (o) => /^https:\/\/[a-z0-9-]+\.institucional-a91\.workers\.dev$/.test(o || '') || /^http:\/\/localhost(:\d+)?$/.test(o || '');
const origemDoApp = () => { try { return (location.ancestorOrigins && location.ancestorOrigins[0]) || (document.referrer ? new URL(document.referrer).origin : ''); } catch { return ''; } };
function avisarApp(msg) { const o = origemDoApp(); if (EM_APP && origemAppOk(o)) window.parent.postMessage(msg, o); }
window.addEventListener('message', async (e) => {
  if (!EM_APP || !origemAppOk(e.origin) || !e.data || typeof e.data !== 'object') return;
  if (e.data.tipo === 'painel:login') {
    try {
      const r = await api('login', { metodo: 'POST', corpo: { login: e.data.usuario, senha: e.data.senha } });
      token = r.token; eu = r.usuario; guardar('ped_token', token); guardar('ped_eu', eu);
      avisarApp({ tipo: 'painel:login-ok', site: 'pedidos', ok: true, nome: eu.nome });
      iniciar();
    } catch (er) { avisarApp({ tipo: 'painel:login-ok', site: 'pedidos', ok: false, erro: er.message }); }
  }
  if (e.data.tipo === 'painel:sair') { token = null; eu = null; guardar('ped_token', null); guardar('ped_eu', null); telaLogin(); }
});
if (EM_APP) setTimeout(() => avisarApp({ tipo: 'painel:site-pronto', site: 'pedidos' }), 0);

// ------------------------------------------------------------------ início
async function iniciar() {
  if (!token) return telaLogin();
  esqueleto(); desenharNav(); desenhar();
  await Promise.all([carregar(), verPonte()]);
  clearInterval(timer);
  timer = setInterval(() => { if (!$('.fundo')) carregar(true); verPonte(); }, 60000);
}
iniciar();
