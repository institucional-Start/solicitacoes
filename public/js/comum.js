// Funções e componentes compartilhados (tela do técnico e painel) — estilo "Lumora" com cores Start
const STATUS = {
  aguardando_aprovacao: 'Aguardando aprovação',
  aprovado: 'Aprovado',
  em_lancamento: 'Em lançamento',
  lancado: 'Lançado no Sankhya',
  separado: 'Separado',
  faturado: 'Faturado',
  concluido: 'Enviado',
  recusado: 'Recusado',
  cancelado: 'Cancelado',
};
const FLUXO = ['aguardando_aprovacao', 'aprovado', 'lancado', 'separado', 'faturado', 'concluido'];
const FLUXO_ROT = ['Pedido', 'Aprovado', 'Lançado', 'Separado', 'Faturado', 'Enviado'];
const FINALIDADE = { teste: 'Teste', prospeccao: 'Prospecção', demonstracao: 'Demonstração', reposicao: 'Reposição de teste' };
const LOGO = '/img/logo-start.png';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function guardar(chave, valor) { try { valor == null ? localStorage.removeItem(chave) : localStorage.setItem(chave, JSON.stringify(valor)); } catch {} }
function ler(chave) { try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; } }

async function api(caminho, { metodo = 'GET', corpo, token } = {}) {
  const r = await fetch('/api/' + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  let dados = null;
  try { dados = await r.json(); } catch {}
  if (!r.ok) { const e = new Error((dados && dados.erro) || 'Falha de conexão. Tente de novo.'); e.status = r.status; throw e; }
  return dados;
}

// ---------- ícones (traço, 1em, currentColor) ----------
const SVG = (d, extra = '') => `<svg class="i ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONES = {
  seta: SVG('<path d="M5 12h14M13 6l6 6-6 6"/>', 'i-dir'),
  voltar: SVG('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  diag: SVG('<path d="M7 17 17 7M8 7h9v9"/>', 'i-diag'),
  menu: SVG('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  x: SVG('<path d="M4 4l16 16M20 4 4 20"/>'),
  mais: SVG('<path d="M12 5v14M5 12h14"/>'),
  ponto: `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>`,
  check: SVG('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  baixo: SVG('<path d="M12 5v14M6 13l6 6 6-6"/>'),
};
const iniciais = (nome) => String(nome || '').trim().split(/\s+/).filter((p) => p.length > 2).map((p) => p[0]).slice(0, 2).join('').toUpperCase() || '?';

// ---------- toast ----------
let toastTimer;
function toast(msg, tipo = '') {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.className = tipo; t.textContent = msg; t.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.style.opacity = 0), tipo === 'erro' ? 5000 : 2600);
}

// ---------- datas (o banco guarda UTC) ----------
function dt(s) { return s ? new Date(s.replace(' ', 'T') + (s.length > 10 ? 'Z' : 'T12:00:00')) : null; }
function fmtData(s) { const d = dt(s); return d ? d.toLocaleDateString('pt-BR') : '—'; }
function fmtDataHora(s) { const d = dt(s); return d ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'; }
function diasAte(s) { if (!s) return null; const d = dt(s); const h = new Date(); h.setHours(12, 0, 0, 0); return Math.round((d - h) / 864e5); }
function tempoDesde(s) {
  const m = Math.round((Date.now() - dt(s)) / 6e4);
  if (m < 60) return `há ${Math.max(m, 1)} min`;
  if (m < 1440) return `há ${Math.round(m / 60)} h`;
  return `há ${Math.round(m / 1440)} d`;
}
function hojeISO(dias = 0) { const d = new Date(); d.setDate(d.getDate() + dias); return d.toLocaleDateString('sv-SE'); }
const badge = (st) => `<span class="st st-${st}">${esc(STATUS[st] || st)}</span>`;
const fmtQtd = (q) => (Number(q) % 1 ? String(q).replace('.', ',') : String(Number(q)));
function passosHTML(st) {
  if (st === 'recusado' || st === 'cancelado') return '';
  const atual = st === 'em_lancamento' ? 1 : FLUXO.indexOf(st);
  return `<div class="passos">${FLUXO_ROT.map((r, i) => `<div class="passo ${i < atual || st === 'concluido' ? 'ok' : i === atual ? 'atual' : ''}">${r}</div>`).join('')}</div>`;
}

// ---------- pílulas e linhas animadas ----------
function pilula(rotulo, { cls = 'escura', id = '', seta = 'seta', tipo = 'button', attrs = '' } = {}) {
  const ic = seta === 'diag' ? ICONES.diag : seta === 'mais' ? ICONES.mais : ICONES.seta;
  return `<button type="${tipo}" class="pilula ${cls} ${seta ? 'seta' : ''}" ${id ? `id="${id}"` : ''} ${attrs}><span>${rotulo}</span>${seta ? `<span class="bola">${ic}</span>` : ''}</button>`;
}
const linhas = (arr, atraso = 0, passo = 120) => arr.map((t, i) => `<span class="ln"><span style="--d:${atraso + i * passo}ms">${t}</span></span>`).join('');

// ---------- trava de rolagem (loader, menu, modal) ----------
let lenis = null;
function travarRolagem() { if (lenis) lenis.stop(); document.documentElement.style.overflow = 'hidden'; }
function liberarRolagem() { if ($('#modal') || ($('#menu-cheio') && $('#menu-cheio').classList.contains('aberto'))) return; if (lenis) lenis.start(); document.documentElement.style.overflow = ''; }
function rolarPara(el) { if (!el) return; const y = el.getBoundingClientRect().top + window.scrollY - 70; if (lenis) lenis.scrollTo(y); else window.scrollTo({ top: y, behavior: 'smooth' }); }

// ---------- modal (estilo "RequestModal") ----------
function abrirModal(titulo, html, { peq = false, sobr = '' } = {}) {
  fecharModal(true);
  const f = document.createElement('div');
  f.className = 'fundo-modal'; f.id = 'modal'; f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true');
  f.innerHTML = `<div class="modal ${peq ? 'peq' : ''}"><button class="fechar" aria-label="Fechar">${ICONES.x}</button>
    <div class="modal-cab">${sobr ? `<span class="sobr">${sobr}</span>` : ''}<h2>${titulo}</h2></div><div class="modal-corpo">${html}</div></div>`;
  f.addEventListener('click', (e) => { if (e.target === f || e.target.closest('.fechar')) fecharModal(); });
  document.body.appendChild(f);
  travarRolagem();
  return $('.modal-corpo', f);
}
function fecharModal(trocando) { const m = $('#modal'); if (m) m.remove(); if (!trocando) liberarRolagem(); }
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#modal')) fecharModal(); else fecharMenu();
});

async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); toast('Copiado!', 'ok'); }
  catch { const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('Copiado!', 'ok'); }
}
function ligarMostrarSenha(raiz = document) {
  $$('.mostrar', raiz).forEach((b) => (b.onclick = () => { const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Mostrar' : 'Ocultar'; }));
}

// ---------- tela de abertura (contador 000 → 100 com o logo Start) ----------
function iniciarAbertura(pronto) {
  const jaAbriu = sessionStorage.getItem('abertura_vista');
  if (jaAbriu || matchMedia('(prefers-reduced-motion: reduce)').matches) { pronto(); return; }
  const l = document.createElement('div');
  l.id = 'loader';
  l.innerHTML = `<div class="centro"><img src="${LOGO}" alt="Start"><p>Amostras e peças para seus testes, sem complicação.</p></div>
    <div class="prog"><div class="trilho"><div class="enche"></div></div><div class="rot"><span>Carregando</span><span class="tab">000</span></div></div>`;
  document.body.appendChild(l);
  travarRolagem();
  const t0 = performance.now(), DUR = 1300;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  (function passo(agora) {
    const t = Math.min((agora - t0) / DUR, 1);
    const p = Math.round(ease(t) * 100);
    $('.enche', l).style.width = p + '%';
    $('.tab', l).textContent = String(p).padStart(3, '0');
    if (t < 1) return requestAnimationFrame(passo);
    l.classList.add('sai');
    setTimeout(() => { l.remove(); sessionStorage.setItem('abertura_vista', '1'); document.documentElement.style.overflow = ''; if (lenis) lenis.start(); pronto(); }, 800);
  })(t0);
}

// ---------- grade adaptativa acima de 1920px ----------
function gradeAdaptativa() {
  const w = innerWidth, base = 1920, coef = 0.6666;
  const tam = 16 - (16 * (((base - w) / base) * 100 * coef)) / 100;
  if (tam > 16) document.documentElement.style.fontSize = tam + 'px'; else document.documentElement.style.removeProperty('font-size');
}
gradeAdaptativa(); addEventListener('resize', gradeAdaptativa);

// ---------- rolagem suave (Lenis), com fallback se a CDN não carregar ----------
import('https://unpkg.com/lenis@1.3.23/dist/lenis.mjs').then((m) => {
  lenis = new m.default({ smoothWheel: true });
  if (document.documentElement.style.overflow === 'hidden') lenis.stop();
  const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
}).catch(() => {});

// ---------- relógio ----------
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function atualizarRelogio() {
  const d = new Date();
  const hora = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const data = `${d.getDate()} de ${MESES[d.getMonth()]}, ${d.getFullYear()}`;
  $$('.hora').forEach((e) => (e.textContent = hora));
  $$('.data').forEach((e) => (e.textContent = data));
}
setInterval(atualizarRelogio, 1000);

// ---------- revelações ao rolar ----------
const obsRevelar = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
  es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); obsRevelar.unobserve(e.target); } });
}, { threshold: 0.12 }) : null;
function revelar(raiz = document) {
  $$('[data-r]:not(.in), .rev:not(.in)', raiz).forEach((el) => (obsRevelar ? obsRevelar.observe(el) : el.classList.add('in')));
}

// ---------- números que contam conforme a rolagem ----------
function contar(raiz = document) {
  const els = $$('[data-contar]', raiz);
  if (!els.length) return;
  const atualizar = () => {
    els.forEach((el) => {
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect(), vh = innerHeight;
      const ini = vh, fim = vh / 2 - r.height / 2; // "top bottom" → "center center"
      const p = Math.max(0, Math.min(1, (ini - r.top) / (ini - fim)));
      el.textContent = Math.round(p * Number(el.dataset.contar)) + (el.dataset.suf || '');
    });
  };
  atualizar();
  let ult = 0;
  addEventListener('scroll', () => { const a = Date.now(); if (a - ult > 30) { ult = a; atualizar(); } }, { passive: true });
  setTimeout(atualizar, 900);
}

// ---------- brilho que segue o cursor no hero (substitui a foto) ----------
function iniciarBrilho(hero) {
  if (!hero || matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(hover: none)').matches) return;
  const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true');
  hero.prepend(cv);
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2), RAIO = 150, DECAI = 0.016;
  let W, H, cor, pincel, r, pontos = [], ultimo = null, ocioso = 999;
  function medir() {
    const b = hero.getBoundingClientRect();
    W = cv.width = Math.round(b.width * dpr); H = cv.height = Math.round(b.height * dpr);
    r = RAIO * dpr;
    cor = document.createElement('canvas'); cor.width = W; cor.height = H;
    const c = cor.getContext('2d'); const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(47,102,208,.95)'); g.addColorStop(0.55, 'rgba(29,79,174,.9)'); g.addColorStop(1, 'rgba(245,197,24,.95)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    pincel = document.createElement('canvas'); pincel.width = pincel.height = Math.ceil(r * 2);
  }
  medir();
  if ('ResizeObserver' in window) new ResizeObserver(medir).observe(hero);
  addEventListener('pointermove', (e) => {
    const b = cv.getBoundingClientRect();
    const x = (e.clientX - b.left) * dpr, y = (e.clientY - b.top) * dpr;
    if (x < -r || y < -r || x > W + r || y > H + r) { ultimo = null; return; }
    if (ultimo) {
      const dx = x - ultimo.x, dy = y - ultimo.y, dist = Math.hypot(dx, dy);
      const n = Math.min(Math.ceil(dist / Math.max(r * 0.3, 1)), 60);
      for (let i = 1; i <= n; i++) pontos.push({ x: ultimo.x + (dx * i) / n, y: ultimo.y + (dy * i) / n });
    } else pontos.push({ x, y });
    ultimo = { x, y };
  }, { passive: true });
  function carimbo(x, y) {
    const p = pincel.getContext('2d'), d = pincel.width, c = d / 2;
    p.globalCompositeOperation = 'source-over'; p.clearRect(0, 0, d, d);
    const g = p.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.55, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    p.fillStyle = g; p.fillRect(0, 0, d, d);
    p.globalCompositeOperation = 'source-in'; p.drawImage(cor, x - c, y - c, d, d, 0, 0, d, d);
    ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(pincel, x - c, y - c);
  }
  (function tick() {
    requestAnimationFrame(tick);
    const desenhando = pontos.length > 0;
    if (desenhando) ocioso = 0; else if (++ocioso > 120) return;
    const fade = desenhando ? DECAI : Math.min(DECAI + ocioso * 0.004, 0.5);
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = `rgba(0,0,0,${fade})`; ctx.fillRect(0, 0, W, H);
    if (desenhando) { pontos.forEach((p) => carimbo(p.x, p.y)); pontos = []; }
    if (ocioso === 120) ctx.clearRect(0, 0, W, H);
  })();
}

// ---------- cabeçalho + menu em tela cheia ----------
// itens: [{id, rot, cont}] — onIr(id) é chamado ao clicar
let _menuItens = [], _menuIr = () => {};
function cabecalhoHTML({ titulo, sub, itens, ativo, fixo = false, botaoExtra = '' }) {
  return `<header class="cab ${fixo ? 'fixo' : ''}" data-r style="--y:-14px;--d:150ms"><div class="shell in-cab">
    <button class="marca" data-ir="__inicio" aria-label="Início"><img src="${LOGO}" alt="Start"><span>${esc(titulo)}<small>${esc(sub)}</small></span></button>
    <nav class="nav-cab">${itens.filter((i) => !i.soMenu).map((i) => `<button data-m="${i.id}" data-ir="${i.id}" ${i.id === ativo ? 'aria-current="page"' : ''}>${esc(i.rot)}${i.cont ? `<span class="cont">${i.cont}</span>` : ''}</button>`).join('')}</nav>
    <div class="dir-cab">
      <div class="chip-vidro"><span class="r">Horário</span><b class="hora tab">--:--</b><span class="sep">•</span><b class="data">—</b></div>
      ${botaoExtra}
      <button class="btn-vidro" id="hamb" aria-label="Menu">${ICONES.menu}<span class="txt">Menu</span></button>
    </div></div></header>`;
}
function ligarCabecalho(raiz, itens, onIr) {
  _menuItens = itens; _menuIr = onIr;
  $$('[data-ir]', raiz).forEach((b) => (b.onclick = () => onIr(b.dataset.ir)));
  $('#hamb', raiz).onclick = abrirMenu;
  atualizarRelogio();
}
function abrirMenu() {
  let m = $('#menu-cheio');
  if (!m) { m = document.createElement('div'); m.id = 'menu-cheio'; document.body.appendChild(m); }
  m.innerHTML = `<div class="shell topo-m"><img src="${LOGO}" alt="Start"><button class="fechar-m" id="fechar-menu">${ICONES.x} Fechar</button></div>
    <nav class="shell">${_menuItens.map((i, n) => `<button data-m="${i.id}" style="transition-delay:${n * 45 + 80}ms"><span class="ix">0${n + 1}</span><span class="lb">${esc(i.rot)}</span>${i.cont ? `<span class="cont">${i.cont}</span>` : ''}</button>`).join('')}</nav>
    <div class="shell rodape-m"><span>Horário — <span class="hora tab"></span> · <span class="data"></span></span><span>Start Química — Comercial Institucional</span></div>`;
  $('#fechar-menu', m).onclick = fecharMenu;
  $$('nav button', m).forEach((b) => (b.onclick = () => { fecharMenu(); setTimeout(() => _menuIr(b.dataset.m), 150); }));
  atualizarRelogio();
  requestAnimationFrame(() => m.classList.add('aberto'));
  travarRolagem();
}
function fecharMenu() { const m = $('#menu-cheio'); if (m && m.classList.contains('aberto')) { m.classList.remove('aberto'); liberarRolagem(); } }

function rodapeHTML({ titulo, botao, colunas }) {
  return `<footer class="rodape"><div class="shell in-r">
    <div class="cta"><h2 class="rev">${titulo}</h2>${botao}</div>
    <div class="cols"><div><img src="${LOGO}" alt="Start"><p>Solicitação e acompanhamento de amostras e peças para técnicos, GMs e RCAs da Start Química.</p></div>
      ${colunas.map((c) => `<div><h4>${c.t}</h4><ul>${c.l.map((l) => `<li><button data-m="${l.id}">${esc(l.rot)}</button></li>`).join('')}</ul></div>`).join('')}</div>
    <div class="legal"><span>© ${new Date().getFullYear()} Start Química — Comercial Institucional.</span><span>Uso interno</span></div>
  </div><div class="marca-dagua">START</div></footer>`;
}

// Texto pronto para colar no WhatsApp
function textoWhatsApp(s) {
  const l = [];
  l.push(`*Solicitação de ${s.tipo === 'peca' ? 'peças' : 'amostras'} #${s.id}*`);
  l.push(`Téc. ${s.tecnico_nome}${s.tecnico_cod ? ' - ' + s.tecnico_cod : ''}`);
  if (s.data_necessaria) l.push(`Precisa receber até: ${fmtData(s.data_necessaria)}`);
  for (const c of s.clientes) {
    l.push('');
    l.push(`*${c.nome_cliente}*${c.cod_cliente ? ' - Cód. ' + c.cod_cliente : ' (sem cadastro' + (c.cidade ? ', ' + c.cidade : '') + ')'}`);
    l.push(`${FINALIDADE[c.finalidade] || c.finalidade} em ${fmtData(c.data_teste)}${c.motivo ? ' — ' + c.motivo : ''}`);
    for (const i of c.itens) l.push(`• ${fmtQtd(i.qtd)} ${i.unidade === 'CX' ? 'CX' : 'UN'} - ${i.cod_produto ? i.cod_produto + ' ' : ''}${i.descricao}`);
  }
  if (s.observacao) { l.push(''); l.push(`Obs.: ${s.observacao}`); }
  l.push(''); l.push(`Status: ${STATUS[s.status]}`);
  return l.join('\n');
}
function blocoCliente(c) {
  return `<div class="bloco-cli"><div class="cab-cli"><b>${esc(c.nome_cliente)}</b>
    <span>${c.cod_cliente ? 'Cód. ' + esc(c.cod_cliente) : 'Sem cadastro'}${c.cidade ? ' · ' + esc(c.cidade) : ''}</span>
    <span>${FINALIDADE[c.finalidade] || ''} em <b style="font-size:.8rem">${fmtData(c.data_teste)}</b></span></div>
    ${c.motivo ? `<div style="padding:.6rem 1rem 0" class="sub">Motivo: ${esc(c.motivo)}</div>` : ''}
    <table><tbody>${c.itens.map((i) => `<tr><td class="mono" style="width:4.5rem">${i.cod_produto || '—'}</td><td>${esc(i.descricao)}${i.fora_catalogo ? ' <span class="st st-aguardando_aprovacao">fora do catálogo</span>' : ''}</td><td class="num" style="white-space:nowrap"><b>${fmtQtd(i.qtd)} ${i.unidade}</b></td></tr>`).join('')}</tbody></table></div>`;
}
function historicoHTML(h) {
  return `<ul class="hist">${h.map((x) => `<li><b style="font-weight:500">${esc(x.acao)}</b>${x.detalhe ? ' — ' + esc(x.detalhe) : ''}<br><span class="q">${esc(x.quem)} · ${fmtDataHora(x.quando)}</span></li>`).join('')}</ul>`;
}
