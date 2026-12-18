// Funções e componentes compartilhados (tela do técnico e painel) — estilo "Lumora" com cores Start
const STATUS = {
  aguardando_lancamento: 'Aguardando lançamento',
  aguardando_aprovacao: 'Aguardando aprovação',
  aprovado: 'Aprovado',
  confirmado: 'Confirmado no sistema',
  carregamento: 'Aguardando carregamento',
  concluido: 'Entregue',
  recusado: 'Recusado',
  cancelado: 'Cancelado',
};
// etapas de cada parte do pedido (CIF e Folder andam separadas; a aprovação é uma só)
const ETAPAS = ['pedido', 'lancado', 'aprovado', 'confirmado', 'carregamento', 'entregue'];
const FLUXO_ROT = ['Pedido', 'Lançado/Separado', 'Aprovado', 'Confirmado no sistema', 'Aguardando carregamento', 'Entregue'];
const ROT_ETAPA = Object.fromEntries(ETAPAS.map((e, i) => [e, FLUXO_ROT[i]]));
const ROT_PARTE = { cif: 'CX', folder: 'Folder' };
const partesDe = (s) => ['cif', 'folder'].filter((k) => s && s['st_' + k]);
const FINALIDADE = { teste: 'Teste', prospeccao: 'Prospecção', demonstracao: 'Demonstração', reposicao: 'Reposição de teste', manutencao: 'Manutenção', brinde: 'Brinde' };
const FINALIDADE_PECA = { pecas: 'Instalação/troca', manutencao: 'Manutenção' }; // "Para quê?" das peças
// brinde: a ocasião, quantas pessoas recebem e o tamanho da empresa são obrigatórios
const BRINDE_OCASIAO = { visita: 'Visita ao cliente', treinamento: 'Treinamento', evento: 'Evento Start', workshop: 'Workshop', feira: 'Feira' };
const BRINDE_PORTE = { ate20: 'Até 20 funcionários', '20a100': '20 a 100 funcionários', mais100: 'Mais de 100 funcionários' };
const REGRAS_PADRAO = { ferramenta: 180, camiseta: 180, epi: 60, amostra: 30, peca: 30, brinde_por_pessoa: 1 };
// unidades de um item (caixa 4X5L conta 4)
function unidadesItem(it) {
  const q = Number(it.qtd) || 0;
  if (it.unidade !== 'CX') return q;
  const m = String(it.descricao || '').toUpperCase().match(/\b(\d+)\s*X\s*\d/);
  return q * (m ? parseInt(m[1], 10) : 1);
}
// mesmo item para o aviso de "pedido repetido" (igual à regra do servidor)
const nnRep = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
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
  if (cat === 'amostra' || cat === 'peca') k += '|' + (String(c.cod_cliente || '').trim() ? 'k' + String(c.cod_cliente).trim() : 'n' + nnRep(c.nome_cliente));
  return k;
}
const fmtNum = (n) => String(Math.round(Number(n) * 10) / 10).replace('.', ',');
// aviso de brinde acima do público: { un, pessoas, acima, texto }
function contaBrinde(un, pessoas, porPessoa) {
  pessoas = parseInt(pessoas, 10) || 0;
  return { un, pessoas, acima: porPessoa > 0 && pessoas > 0 && un > pessoas * porPessoa };
}
// "pedido repetido": as vezes anteriores, guardadas no item quando o pedido foi feito
const repetidoHTML = (i) => Array.isArray(i.repetido) && i.repetido.length ? `<div class="rep-it">⚠ Pedido repetido: já pediu em ${i.repetido.map((r) => `${fmtData(r.em)} (#${r.id})`).join(', ')}</div>${i.motivo_rep ? `<div class="rep-mot"><b>Por que pediu de novo:</b> ${esc(i.motivo_rep)}</div>` : ''}` : '';
// rótulos internos dos outros tipos de pedido (não aparecem como escolha para o técnico)
const FINALIDADE_TIPO = { pecas: 'Instalação/troca', divulgacao: 'Divulgação', uso_proprio: 'Uso próprio' };
const ROT_FIN = (f) => FINALIDADE[f] || FINALIDADE_TIPO[f] || f || '';
// tipos de pedido: escolhidos no início da solicitação, um tipo por pedido
const TIPOS = {
  amostra: { rot: 'Amostras', sub: 'Produtos para teste no cliente', cats: ['amostra'], cliente: true },
  peca: { rot: 'Peças', sub: 'Dosadores, bombas e kits de reparo para o cliente', cats: ['peca'], cliente: true },
  divulgacao: { rot: 'Banners e adesivos', sub: 'Material de divulgação para o cliente', cats: ['banner', 'adesivo'], cliente: true },
  material: { rot: "EPI's e camisetas", sub: 'Para você usar no dia a dia', cats: ['camiseta', 'epi'], cliente: false },
  ferramenta: { rot: 'Ferramentas', sub: 'Parafusadeira, chaves e outras para o seu trabalho', cats: ['ferramenta'], cliente: false },
};
const ROT_TIPO = (t) => (TIPOS[t] ? TIPOS[t].rot : t === 'misto' ? 'Vários tipos' : 'Amostras');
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

// ---------- aplicativo no celular e notificações ----------
// O site vira "instalável" (ícone na tela do celular) e recebe avisos. Tudo sem loja de aplicativos.
const APP = { prompt: null };
// aberto dentro do app Painel Start (num quadro): quem cuida de instalar e das notificações é o app
const EM_APP = (() => { try { return window.top !== window.self; } catch { return true; } })();
// endereços do app Painel Start (Cloudflare da empresa) que podem conversar com este site
const origemAppOk = (o) => /^https:\/\/[a-z0-9-]+\.institucional-a91\.workers\.dev$/.test(o || '') || /^http:\/\/localhost(:\d+)?$/.test(o || '');
const origemDoApp = () => { try { return (location.ancestorOrigins && location.ancestorOrigins[0]) || (document.referrer ? new URL(document.referrer).origin : ''); } catch { return ''; } };
let ponteApp = null;
function avisarApp(msg) { const o = origemDoApp(); if (EM_APP && origemAppOk(o)) window.parent.postMessage(msg, o); }
// depois do login: conta ao app quem está usando e a chave pública das notificações (o token não sai daqui)
function ligarApp(chamarFn, nome) {
  if (!EM_APP) return;
  ponteApp = chamarFn;
  avisarApp({ tipo: 'painel:quem', nome: nome || null }); // o app confere se é a mesma pessoa do login do Painel
  chamarFn('push/chave').then((r) => avisarApp({ tipo: 'start:pronto', chave: r.chave, nome })).catch(() => {});
}
// o app manda a inscrição do celular; este site a registra para a pessoa logada
window.addEventListener('message', async (e) => {
  if (!EM_APP || !origemAppOk(e.origin) || !e.data || e.data.tipo !== 'start:inscrever' || !ponteApp) return;
  try {
    await ponteApp('push/inscrever', { metodo: 'POST', corpo: { sub: e.data.sub, aparelho: ('App Painel Start · ' + navigator.userAgent).slice(0, 120) } });
    try { localStorage.setItem('app_push_ep', e.data.sub.endpoint); } catch {}
    if (e.data.teste) await ponteApp('push/teste', { metodo: 'POST', corpo: {} });
    avisarApp({ tipo: 'start:inscrito', ok: true, teste: !!e.data.teste });
  } catch (er) { avisarApp({ tipo: 'start:inscrito', ok: false, erro: er.message }); }
});
// login único do app Painel Start: o app manda usuário e senha, este site faz o login e abre a tela certa
window.addEventListener('message', async (e) => {
  if (!EM_APP || !origemAppOk(e.origin) || !e.data || typeof e.data !== 'object') return;
  const d = e.data;
  if (d.tipo === 'painel:login') {
    try {
      const r = await api('login/app', { metodo: 'POST', corpo: { usuario: d.usuario, senha: d.senha } });
      const painel = r.tipo === 'painel';
      try {
        localStorage.removeItem(painel ? 'tok_tec' : 'tok_painel'); localStorage.removeItem(painel ? 'tok_tec_user' : 'tok_painel_user');
        localStorage.setItem(painel ? 'tok_painel' : 'tok_tec', JSON.stringify(r.token)); localStorage.setItem(painel ? 'tok_painel_user' : 'tok_tec_user', JSON.stringify(r.usuario));
      } catch {}
      avisarApp({ tipo: 'painel:login-ok', site: 'solicitacoes', ok: true, nome: r.usuario.quem || r.usuario.nome, entrada: painel ? 'painel' : 'tecnico', perfil: painel ? r.usuario.papel : 'tecnico', so_sol: !!r.so_solicitacoes });
      location.replace(painel ? '/painel.html' : '/');
    } catch (er) { avisarApp({ tipo: 'painel:login-ok', site: 'solicitacoes', ok: false, erro: er.message }); }
  }
  if (d.tipo === 'painel:sair') {
    let tk = null; try { tk = JSON.parse(localStorage.getItem('tok_tec')) || JSON.parse(localStorage.getItem('tok_painel')); } catch {}
    if (tk) await desligarAppPush((c, o = {}) => api(c, { ...o, token: tk }));
    ['tok_tec', 'tok_tec_user', 'tok_painel', 'tok_painel_user'].forEach((k) => { try { localStorage.removeItem(k); } catch {} });
    location.replace(location.pathname.startsWith('/painel') ? '/painel.html' : '/');
  }
});
// a pessoa tocou em Sair aqui dentro do app: o app tira ela dos 3 sistemas também
function avisarAppSaiu() { avisarApp({ tipo: 'painel:usuario-saiu', site: 'solicitacoes' }); }
// ao sair da conta dentro do app, este celular para de receber os avisos dessa pessoa
async function desligarAppPush(chamarFn) {
  let ep = null; try { ep = localStorage.getItem('app_push_ep'); } catch {}
  if (!EM_APP || !ep || !chamarFn) return;
  try { await chamarFn('push/sair', { metodo: 'POST', corpo: { endpoint: ep } }); localStorage.removeItem('app_push_ep'); } catch {}
  avisarApp({ tipo: 'start:saiu' });
}
// conta ao app que esta página está pronta para receber o login único
if (EM_APP) setTimeout(() => avisarApp({ tipo: 'painel:site-pronto', site: 'solicitacoes' }), 0);
// página abriu sem ninguém logado (ex.: depois de Sair): avisa o app, que tira o login do Painel também
if (EM_APP) setTimeout(() => {
  const chave = location.pathname.startsWith('/painel') || new URLSearchParams(location.search).has('equipe') ? 'tok_painel' : 'tok_tec';
  let tem = false; try { tem = !!JSON.parse(localStorage.getItem(chave)); } catch {}
  if (!tem) avisarApp({ tipo: 'painel:quem', nome: null });
}, 0);
(function iniciarApp() {
  if (EM_APP) return; // dentro do app Painel Start: sem manifesto nem service worker próprios
  const painel = location.pathname.startsWith('/painel');
  const add = (tag, at) => { const e = document.createElement(tag); Object.entries(at).forEach(([k, v]) => e.setAttribute(k, v)); document.head.appendChild(e); };
  if (!document.querySelector('link[rel="manifest"]')) add('link', { rel: 'manifest', href: painel ? '/painel.webmanifest' : '/manifest.webmanifest' });
  add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-title', content: painel ? 'Painel Start' : 'Start' });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); APP.prompt = e; document.dispatchEvent(new Event('app-mudou')); });
  window.addEventListener('appinstalled', () => { APP.prompt = null; document.dispatchEvent(new Event('app-mudou')); });
})();
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ehCelular = () => ehIOS() || /android|mobile/i.test(navigator.userAgent);
const appInstalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const chaveBytes = (b) => Uint8Array.from(atob(b.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b.length + 3) % 4)), (c) => c.charCodeAt(0));
async function estadoPush() {
  if (!pushSuportado()) return ehIOS() && !appInstalado() ? 'instalar' : 'sem';
  if (Notification.permission === 'denied') return 'negado';
  try { const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription(); return s && Notification.permission === 'granted' ? 'ativo' : 'inativo'; } catch { return 'inativo'; }
}
// pede a permissão, inscreve o aparelho e manda um aviso de teste; "chamarFn(caminho, opcoes)" é o api() com o token do acesso
async function ativarPush(chamarFn) {
  if (!pushSuportado()) throw new Error(ehIOS() && !appInstalado() ? 'No iPhone, primeiro adicione o site à Tela de Início (veja "Como instalar") e abra pelo ícone.' : 'Este navegador não aceita notificações. No Android, use o Chrome.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('As notificações não foram permitidas. Dá para liberar nas configurações do navegador, em Notificações.');
  const reg = await navigator.serviceWorker.ready;
  const { chave } = await chamarFn('push/chave');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(chave) });
  await chamarFn('push/inscrever', { metodo: 'POST', corpo: { sub: sub.toJSON(), aparelho: navigator.userAgent.slice(0, 120) } });
  await chamarFn('push/teste', { metodo: 'POST', corpo: {} });
}
function comoInstalar() {
  const ios = ehIOS();
  abrirModal('Instalar no celular', ios ? `<ol class="passos-app">
      <li>Abra este site no <b>Safari</b>.</li><li>Toque no botão <b>Compartilhar</b> (o quadrado com a seta para cima, embaixo da tela).</li>
      <li>Role e toque em <b>"Adicionar à Tela de Início"</b>, depois em <b>Adicionar</b>.</li><li>Abra o site pelo <b>ícone da Start</b> e toque em <b>"Ativar notificações"</b>.</li></ol>
      <p class="sub">No iPhone, as notificações só funcionam com o site aberto pelo ícone da tela de início (iOS 16.4 ou mais novo).</p>`
    : `<ol class="passos-app"><li>Abra este site no <b>Chrome</b>.</li><li>Toque nos <b>três pontinhos</b> no canto de cima.</li>
      <li>Toque em <b>"Instalar app"</b> (ou "Adicionar à tela inicial").</li><li>Pronto: o ícone da Start aparece na tela do celular.</li></ol>`, { peq: true, sobr: 'Aplicativo' });
}
// cartão "Instale o app e ative as notificações" (some quando os dois estiverem feitos)
async function montarCartaoApp(box, chamarFn) {
  if (!box || EM_APP) return; // dentro do app Painel Start as notificações são ativadas pelo próprio app
  const desenhar = async () => {
    const est = await estadoPush(), inst = appInstalado();
    if (est === 'ativo' && (inst || !ehCelular())) { box.innerHTML = ''; return; }
    const pInst = !inst && ehCelular(), pNot = est !== 'ativo';
    box.innerHTML = `<div class="cartao-app"><span class="ic">${ICONE_SINO}</span><div class="tx"><b>${pInst ? 'Instale o app e ative os avisos' : 'Ative as notificações'}</b>
      <small>${est === 'negado' ? 'As notificações estão bloqueadas neste aparelho. Libere nas configurações do navegador, em Notificações.' : est === 'sem' ? 'Este navegador não aceita notificações. No Android, use o Chrome.' : 'Receba no celular quando seu pedido for aprovado, quando sair para entrega e o lembrete do adiantamento.'}</small>
      <div class="bts">${pInst ? `<button type="button" class="pilula clara peq" id="app-inst">${APP.prompt ? 'Instalar app' : 'Como instalar'}</button>` : ''}
      ${pNot && ['inativo', 'instalar'].includes(est) ? `<button type="button" class="pilula escura peq" id="app-not">Ativar notificações</button>` : ''}</div></div></div>`;
    const bi = $('#app-inst', box);
    if (bi) bi.onclick = async () => { if (APP.prompt) { APP.prompt.prompt(); await APP.prompt.userChoice.catch(() => {}); APP.prompt = null; desenhar(); } else comoInstalar(); };
    const bn = $('#app-not', box);
    if (bn) bn.onclick = async () => {
      bn.disabled = true;
      try { await ativarPush(chamarFn); toast('Notificações ativadas. Chegou um aviso de teste.', 'ok'); } catch (e) { toast(e.message, 'erro'); }
      desenhar();
    };
  };
  document.addEventListener('app-mudou', desenhar);
  desenhar();
}
const ICONE_SINO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>';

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
// uma linha de etapas para cada parte (CIF / Folder); recebe a solicitação
// botoes: { cif: '<button…>', folder: '<button…>' } — com algum botão, as linhas ficam no cartão "Próximo passo · sua vez"
function passosHTML(s, botoes = null) {
  if (!s || typeof s !== 'object' || s.status === 'recusado' || s.status === 'cancelado') return '';
  const ps = partesDe(s);
  if (!ps.length) return '';
  const linha = (k) => { const at = ETAPAS.indexOf(s['st_' + k]);
    return `<div class="passos-parte"><span class="rot-parte ${k}">${ROT_PARTE[k]}</span>
      <div class="passos-col"><div class="passos">${FLUXO_ROT.map((r, i) => `<div class="passo ${i < at || s['st_' + k] === 'entregue' ? 'ok' : i === at ? 'atual' : ''}">${r}</div>`).join('')}</div>
      <div class="etapa-txt">Etapa ${at + 1} de ${FLUXO_ROT.length} · <b>${FLUXO_ROT[at]}</b></div></div>${botoes && botoes[k] ? botoes[k] : ''}</div>`; };
  const linhas = ps.map(linha).join('');
  const comVez = botoes && ps.some((k) => botoes[k]);
  return linhaArte(s) + (comVez ? `<div class="prox-wrap"><div class="t"><span class="pulso"></span>Próximo passo · sua vez</div><div class="sub2">Clique no botão ao lado da parte para avançar a etapa.</div>${linhas}</div>` : linhas) + (aguardandoFob(s) ? `<div class="aviso-fob"><b>Aguardando FOB:</b> um item do Folder não tem na sala. Assim que a caixa chegar, a equipe separa e envia.</div>` : '');
}
// adesivo: arte e gráfica antes de virar Folder (o diretor aprova o modelo no WhatsApp e o orçamento por e-mail; a equipe marca no site)
const ETAPAS_ARTE = ['modelo', 'aprov_modelo', 'orcamento', 'grafica', 'sala'];
const ROT_ARTE = ['Modelo', 'Aprovação do modelo', 'Orçamento da gráfica', 'Na gráfica', 'Na sala'];
const TXT_ARTE = { modelo: 'A equipe vai anexar o modelo do adesivo', aprov_modelo: 'Modelo aguardando a aprovação do diretor', orcamento: 'Modelo aprovado · aguardando o orçamento da gráfica', grafica: 'Em produção na gráfica', sala: 'O adesivo está na sala e segue como Folder' };
const dataBr = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
function linhaArte(s) {
  if (!s.arte) return '';
  const at = ETAPAS_ARTE.indexOf(s.arte), fim = s.arte === 'sala';
  return `<div class="passos-parte"><span class="rot-parte arte">Arte</span>
    <div class="passos-col"><div class="passos">${ROT_ARTE.map((r, i) => `<div class="passo ${i < at || fim ? 'ok' : i === at ? 'atual' : ''}">${r}</div>`).join('')}</div>
    <div class="etapa-txt">Etapa ${at + 1} de ${ROT_ARTE.length} · <b>${ROT_ARTE[at]}</b></div></div></div>`
    + (s.arte === 'grafica' ? `<div class="aviso-fob"><b>Em produção na gráfica.</b> Previsão de chegada na sala: <b>${dataBr(s.arte_prev)}</b>. Depois a equipe envia como Folder.</div>` : '');
}
// algum item do Folder ainda espera a caixa FOB chegar na sala
const aguardandoFob = (s) => !!(s && !['recusado', 'cancelado'].includes(s.status) && (s.n_fob > 0 || (Array.isArray(s.clientes) ? s.clientes : []).some((c) => (c.itens || []).some((i) => ['aguardando_fob', 'fob_pedido'].includes(i.estoque)))));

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
  f.className = 'fundo-modal'; f.id = 'modal'; f.setAttribute('data-lenis-prevent', ''); f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true');
  f.innerHTML = `<div class="modal ${peq ? 'peq' : ''}"><button class="fechar" aria-label="Fechar">${ICONES.x}</button>
    <div class="modal-cab">${sobr ? `<span class="sobr">${sobr}</span>` : ''}<h2>${titulo}</h2></div><div class="modal-corpo">${html}</div></div>`;
  f.addEventListener('click', (e) => { if (e.target === f || e.target.closest('.fechar')) fecharModal(); });
  document.body.appendChild(f);
  travarRolagem();
  return $('.modal-corpo', f);
}
// se a janela desse pedido já está aberta, troca só o conteúdo (sem animar de novo e sem perder a rolagem)
function colocarNoModal(id, titulo, html, sobr) {
  const m = $('#modal');
  if (m && +m.dataset.sol === +id) {
    const caixa = $('.modal', m), rol = caixa.scrollTop, rolF = m.scrollTop;
    $('.modal-cab', m).innerHTML = `${sobr ? `<span class="sobr">${sobr}</span>` : ''}<h2>${titulo}</h2>`;
    const c = $('.modal-corpo', m);
    // arquivo já escolhido (ex.: novo espelho) não se perde quando a janela atualiza
    const escolhidos = $$('input[type=file][id]', c).filter((i) => i.files && i.files.length).map((i) => [i.id, i.files]);
    c.innerHTML = html;
    for (const [idI, fs] of escolhidos) { const n = $('#' + idI, c); if (n) try { n.files = fs; } catch {} }
    caixa.scrollTop = rol; m.scrollTop = rolF;
    return c;
  }
  const c = abrirModal(titulo, html, { sobr });
  $('#modal').dataset.sol = id;
  return c;
}
const ESQUELETO = '<div class="esqueleto-det"><span></span><span></span><span class="curta"></span></div><div class="esqueleto-det"><span></span><span class="curta"></span></div>';
// confirmação dentro do site (no lugar dos avisos do navegador). Abre por cima de qualquer janela.
// confirmar('texto') -> true/false;  pedirNaTela({ titulo, texto, rotulo, longo }) -> texto digitado ou null
function pedirNaTela({ titulo = 'Confirmar', texto = '', rotulo = '', longo = false, obrigatorio = true, valor = '', ok = 'Confirmar', perigo = false } = {}) {
  return new Promise((resolver) => {
    const ant = $('#confirma'); if (ant) ant.remove();
    const f = document.createElement('div');
    f.id = 'confirma'; f.className = 'fundo-confirma'; f.setAttribute('data-lenis-prevent', ''); f.setAttribute('role', 'alertdialog'); f.setAttribute('aria-modal', 'true');
    f.innerHTML = `<form class="caixa-confirma">
      <h3>${titulo}</h3>${texto ? `<p>${texto}</p>` : ''}
      ${rotulo ? `<label>${rotulo}</label>${longo ? `<textarea id="cf-v">${esc(valor)}</textarea>` : `<input type="text" id="cf-v" value="${esc(valor)}">`}` : ''}
      <div class="cf-acoes"><button type="button" class="pilula contorno peq" id="cf-n">Cancelar</button><button type="submit" class="pilula ${perigo ? 'vermelha' : 'escura'} peq" id="cf-s">${ok}</button></div></form>`;
    document.body.appendChild(f);
    const fim = (v) => { f.remove(); document.removeEventListener('keydown', esc_); resolver(v); };
    const esc_ = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fim(rotulo ? null : false); } };
    document.addEventListener('keydown', esc_, true);
    $('#cf-n', f).onclick = () => fim(rotulo ? null : false);
    f.addEventListener('click', (e) => { if (e.target === f) fim(rotulo ? null : false); });
    $('form', f).onsubmit = (e) => {
      e.preventDefault();
      if (!rotulo) return fim(true);
      const v = $('#cf-v', f).value.trim();
      if (obrigatorio && !v) { $('#cf-v', f).classList.add('erro'); $('#cf-v', f).focus(); return; }
      fim(v);
    };
    setTimeout(() => (rotulo ? $('#cf-v', f) : $('#cf-s', f)).focus(), 30);
  });
}
// lista de escolha com busca (no lugar da lista padrão do navegador): cantos arredondados, altura menor e filtro ao digitar.
// Usa o <select> original por baixo (valor e evento "change" continuam funcionando).
function escolhaComBusca(sel, { busca = 'Digite para buscar…' } = {}) {
  if (!sel) return;
  if (sel._escolha) sel._escolha.remove();
  sel.classList.add('oculto');
  const caixa = document.createElement('div'); caixa.className = 'escolha'; sel._escolha = caixa;
  caixa.innerHTML = `<button type="button" class="escolha-btn"><span class="escolha-txt"></span><span class="escolha-seta">${ICONES.baixo}</span></button>
    <div class="escolha-painel oculto" data-lenis-prevent><input type="search" class="escolha-busca" placeholder="${busca}" autocomplete="off"><ul class="escolha-lista" data-lenis-prevent></ul></div>`;
  sel.after(caixa);
  const btn = $('.escolha-btn', caixa), painel = $('.escolha-painel', caixa), inp = $('.escolha-busca', caixa), ul = $('.escolha-lista', caixa);
  const opcoes = () => [...sel.options];
  const nrm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const mostrarAtual = () => { const o = sel.options[sel.selectedIndex]; $('.escolha-txt', caixa).textContent = o ? o.textContent : ''; caixa.classList.toggle('sem-valor', !sel.value); };
  let marcado = 0;
  const desenhar = () => {
    const termos = nrm(inp.value).split(/\s+/).filter(Boolean);
    const lista = opcoes().filter((o) => o.value && termos.every((t) => nrm(o.textContent).includes(t)));
    marcado = Math.min(marcado, Math.max(0, lista.length - 1));
    ul.innerHTML = lista.map((o, i) => `<li data-v="${esc(o.value)}" class="${o.value === sel.value ? 'sel' : ''} ${i === marcado ? 'marc' : ''}">${esc(o.textContent)}</li>`).join('') || '<li class="nada">Nenhum nome encontrado</li>';
  };
  const abrir = () => { painel.classList.remove('oculto'); caixa.classList.add('aberta'); inp.value = ''; marcado = 0; desenhar(); inp.focus(); const s_ = $('li.sel', ul); if (s_) s_.scrollIntoView({ block: 'nearest' }); };
  const fechar = () => { painel.classList.add('oculto'); caixa.classList.remove('aberta'); };
  const escolher = (v) => { sel.value = v; mostrarAtual(); fechar(); sel.dispatchEvent(new Event('change', { bubbles: true })); btn.focus(); };
  btn.onclick = () => (painel.classList.contains('oculto') ? abrir() : fechar());
  inp.oninput = () => { marcado = 0; desenhar(); };
  inp.onkeydown = (e) => {
    const lis = $$('li[data-v]', ul);
    if (e.key === 'ArrowDown') { e.preventDefault(); marcado = Math.min(marcado + 1, lis.length - 1); desenhar(); $('li.marc', ul)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcado = Math.max(marcado - 1, 0); desenhar(); $('li.marc', ul)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (lis[marcado]) escolher(lis[marcado].dataset.v); }
    else if (e.key === 'Escape') { e.stopPropagation(); fechar(); btn.focus(); }
  };
  ul.onmousedown = (e) => { const li = e.target.closest('li[data-v]'); if (li) { e.preventDefault(); escolher(li.dataset.v); } };
  document.addEventListener('mousedown', (e) => { if (!caixa.contains(e.target)) fechar(); });
  document.addEventListener('touchstart', (e) => { if (!caixa.contains(e.target)) fechar(); }, { passive: true });
  mostrarAtual();
  return { atualizar: mostrarAtual };
}
// botão "Ver" do PDF anexado; se a limpeza automática já tirou o arquivo, mostra só o aviso (o pedido continua com os dados)
const verPdfHTML = (x) => x.removido_em
  ? `<span class="pdf-removido" title="Removido para economizar espaço no banco">PDF removido em ${esc(String(x.removido_em).slice(8, 10) + '/' + String(x.removido_em).slice(5, 7))}</span>`
  : `<button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver</button>`;
// visualizador de PDF em tela cheia, dentro do site (espelho do orçamento)
const _pdfCache = {};
async function urlDoPdf(id, token) {
  if (_pdfCache[id]) return _pdfCache[id];
  const r = await fetch('/api/anexos/' + id, { headers: { authorization: 'Bearer ' + token } });
  if (!r.ok) throw Object.assign(new Error('Não consegui abrir o PDF.'), { status: r.status });
  return (_pdfCache[id] = URL.createObjectURL(await r.blob()));
}
async function abrirVisorPdf(id, nome, token) {
  const ant = $('#visor-pdf'); if (ant) ant.remove();
  const f = document.createElement('div');
  f.id = 'visor-pdf'; f.className = 'visor-cheio'; f.setAttribute('data-lenis-prevent', ''); f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true');
  f.innerHTML = `<div class="visor-barra"><span class="visor-nome">${esc(nome || 'Espelho do orçamento')}</span>
    <div class="visor-acoes"><a class="pilula clara peq oculto" id="vp-nova" target="_blank" rel="noopener">Abrir em outra aba</a><button class="pilula escura peq" id="vp-fechar">Fechar</button></div></div>
    <div class="visor-corpo"><p class="sub" style="color:#fff">Abrindo o PDF…</p></div>`;
  document.body.appendChild(f); travarRolagem();
  const fechar = () => { f.remove(); document.removeEventListener('keydown', tecla, true); if (!$('#modal')) liberarRolagem(); };
  const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } };
  document.addEventListener('keydown', tecla, true);
  $('#vp-fechar', f).onclick = fechar;
  try {
    const url = await urlDoPdf(id, token);
    $('.visor-corpo', f).innerHTML = `<iframe src="${url}#view=FitH&zoom=page-width" title="${esc(nome || 'Espelho')}"></iframe>`;
    const a = $('#vp-nova', f); a.href = url; a.classList.remove('oculto');
  } catch (e) { fechar(); toast(e.message, 'erro'); }
}
const confirmar = (texto, opcoes = {}) => pedirNaTela({ titulo: opcoes.titulo || 'Confirmar', texto, ok: opcoes.ok || 'Confirmar', perigo: !!opcoes.perigo });
function fecharModal(trocando) { const m = $('#modal'); if (m) m.remove(); if (!trocando) liberarRolagem(); }
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#confirma') || $('#visor-pdf')) return;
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

// rolagem: a normal do navegador (a rolagem suave da Lenis saltava para cima ao rolar rápido sobre tabelas e listas)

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

// efeito que seguia o cursor foi removido (a pedido); a função fica vazia para não quebrar as chamadas
function iniciarBrilho() {}

// ---------- cabeçalho + menu em tela cheia ----------
// itens: [{id, rot, cont}] — onIr(id) é chamado ao clicar
let _menuItens = [], _menuIr = () => {};
// nome curto e iniciais de quem está logado (ex.: "GABRIEL VINICIUS DE OLIVEIRA" → "Gabriel Oliveira", "GO")
const PREP_NOME = ['da', 'de', 'do', 'das', 'dos', 'e'];
function nomeCurto(nome) {
  const ps = String(nome || '').trim().toLowerCase().split(/\s+/).filter((p) => p && !PREP_NOME.includes(p));
  if (!ps.length) return '';
  const cap = (p) => p.charAt(0).toUpperCase() + p.slice(1);
  return ps.length === 1 ? cap(ps[0]) : `${cap(ps[0])} ${cap(ps[ps.length - 1])}`;
}
const iniciaisUsuario = (nome) => nomeCurto(nome).split(' ').map((p) => p.charAt(0)).join('').slice(0, 2).toUpperCase();
function chipUsuarioHTML(u) {
  if (!u || !u.nome) return '';
  return `<div class="chip-user-wrap"><button class="chip-user" id="chip-user" aria-haspopup="true" aria-expanded="false" aria-label="Conta de ${esc(nomeCurto(u.nome))}">
    <span class="av">${esc(iniciaisUsuario(u.nome))}</span><span class="tx"><b>${esc(nomeCurto(u.nome))}</b><small>${esc(u.papel || '')}</small></span></button>
    <div class="menu-user" id="menu-user" hidden><div class="mu-cab"><b>${esc(nomeCurto(u.nome))}</b><small>${esc(u.papel || '')}</small></div>
      ${(u.acoes || []).map((a) => `<button data-mu="${a.id}" class="${a.destaque ? 'mu-dest' : ''}">${esc(a.rot)}${a.sub ? `<small>${esc(a.sub)}</small>` : ''}</button>`).join('')}</div></div>`;
}
function cabecalhoHTML({ titulo, sub, itens, ativo, fixo = false, botaoExtra = '', usuario = null }) {
  return `<header class="cab ${fixo ? 'fixo' : ''}" data-r style="--y:-14px;--d:150ms"><div class="shell in-cab">
    <button class="marca" data-ir="__inicio" aria-label="Início"><img src="${LOGO}" alt="Start"><span>${esc(titulo)}<small>${esc(sub)}</small></span></button>
    <nav class="nav-cab">${itens.filter((i) => !i.soMenu).map((i) => `<button data-m="${i.id}" data-ir="${i.id}" ${i.id === ativo ? 'aria-current="page"' : ''}>${esc(i.rot)}${i.cont ? `<span class="cont">${i.cont}</span>` : ''}</button>`).join('')}</nav>
    <div class="dir-cab">
      ${chipUsuarioHTML(usuario)}
      <div class="chip-vidro"><span class="r">Horário</span><b class="hora tab">--:--</b><span class="sep">•</span><b class="data">—</b></div>
      ${botaoExtra}
      <button class="btn-vidro" id="hamb" aria-label="Menu">${ICONES.menu}<span class="txt">Menu</span></button>
    </div></div></header>`;
}
function ligarCabecalho(raiz, itens, onIr) {
  _menuItens = itens; _menuIr = onIr;
  $$('[data-ir]', raiz).forEach((b) => (b.onclick = () => onIr(b.dataset.ir)));
  $('#hamb', raiz).onclick = abrirMenu;
  const chip = $('#chip-user', raiz), mu = $('#menu-user', raiz);
  if (chip && mu) {
    const fechar = () => { mu.hidden = true; chip.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', fora, true); document.removeEventListener('keydown', esc_); };
    const fora = (e) => { if (!e.target.closest('.chip-user-wrap')) fechar(); };
    const esc_ = (e) => { if (e.key === 'Escape') fechar(); };
    chip.onclick = () => { if (!mu.hidden) return fechar(); mu.hidden = false; chip.setAttribute('aria-expanded', 'true'); document.addEventListener('click', fora, true); document.addEventListener('keydown', esc_); };
    $$('[data-mu]', mu).forEach((b) => (b.onclick = () => { fechar(); onIr(b.dataset.mu); }));
  }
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
    <div class="legal"><span>© ${new Date().getFullYear()} Start Química · Equipe Institucional</span><span class="selo-start">START</span><span>Uso interno</span></div>
  </div></footer>`;
}

// ---------- categorias e nomes de itens ----------
const CATEGORIAS = { amostra: 'Amostras', peca: 'Peças', epi: "EPI's", banner: 'Banners', adesivo: 'Adesivos', camiseta: 'Camisetas', ferramenta: 'Ferramentas' };
// camisetas do estoque (código por tamanho)
const CAMISETAS = [{ t: 'P', c: 34359, d: 'CAMISETA POLO START/QUALIFOOD AZUL TAM 7 (P)' }, { t: 'M', c: 24646, d: 'CAMISETA POLO START/QUALIFOOD AZUL TAM 8 (M)' },
  { t: 'G', c: 24647, d: 'CAMISETA POLO START/QUALIFOOD AZUL TAM 9 (G)' }, { t: 'XG', c: 24648, d: 'CAMISETA POLO START/QUALIFOOD AZUL TAM 10 (XG)' }];
// modelos de camiseta: polo azul vai pelo sistema; Indy e social saem do estoque da sala (tamanhos de cada uma)
// Kit Indy Studio: 1 unidade de cada (o técnico pode tirar algum depois de adicionar)
const KIT_INDY = [82498, 84764, 82454, 82085, 82083, 82120, 82455, 82499, 82457, 82456];
// kits da aba "Kits" (amostras): o Indy entra item por item; o Bianco já é um kit cadastrado no Sankhya
const KITS = [
  { id: 'indy', nome: 'Kit Indy Studio', sub: '10 produtos · 1 unidade de cada', itens: KIT_INDY },
  { id: 'bianco', nome: 'Kit Bianco Powermint', sub: 'Enxaguante bucal 500ml + creme dental 70g', produto: { c: 75429, d: 'KIT BIANCO POWERMINT ENXAG. BUCAL 500ML + CR. DENTAL 70G 8X1' } },
];
const KIT_INDY_NOMES = { 82498: 'No Bac', 84764: 'Shamol', 82454: 'York', 82085: 'Graphon', 82083: 'Shift', 82120: 'Bravo', 82455: 'Renew', 82499: 'Bolt', 82457: 'Diamond', 82456: 'Splend' };
const MODELOS_CAM = { polo_indy: ['M', 'G', 'GG'], social_start: ['P', 'G', 'GG', 'EGG'] };
const PECAS_CIF = [34326, 34327, 38436]; // geradores de espuma grandes: vão CIF, não saem da sala
const NOMES_CAMISETA = { polo_start: 'Camiseta polo Start/Qualifood azul', polo_indy: 'Camiseta polo Indy Studio', social_start: 'Camiseta social Start' };
const nomeCamiseta = (it) => NOMES_CAMISETA[it.modelo] || NOMES_CAMISETA.polo_start;
const CAT_ITEM = { amostra: 'Amostra', peca: 'Peça', epi: 'EPI', banner: 'Banner', adesivo: 'Adesivo', camiseta: 'Camiseta', ferramenta: 'Ferramenta' };
const TAMANHOS = ['P', 'M', 'G', 'XG'];
// embalagem a partir do nome: "SH 5000 4X5L" -> {n:4, vol:'5L'}; "ACIDO 20L" -> {vol:'20L'}
function embDe(desc) {
  const d = String(desc || '').toUpperCase();
  const m = d.match(/\b(\d+)\s*X\s*(\d+(?:[.,]\d+)?)\s*(ML|LT|L|KG|G|M)\b/);
  if (m) return { tipo: 'multi', n: +m[1], vol: m[2] + (m[3] === 'LT' ? 'L' : m[3]) };
  const v = [...d.matchAll(/(\d+(?:[.,]\d+)?)\s*(ML|LT|L|KG|G)\b/g)].pop();
  const vol = v ? v[1] + (v[2] === 'LT' ? 'L' : v[2]) : '';
  if (vol === '5L') return { tipo: 'multi', n: 4, vol }; // bombona de 5L sem o "4X" no nome também fecha caixa com 4
  return { tipo: 'single', vol };
}
const litrosDe = (vol) => { const m = String(vol || '').match(/^([\d.,]+)(ML|L)$/); return !m ? 0 : parseFloat(m[1].replace(',', '.')) / (m[2] === 'ML' ? 1000 : 1); };
// a informação de caixa sai do título: ela é escolhida no botão Unidade / Caixa
function nomeLimpo(desc, cat) {
  if (cat && cat !== 'amostra') return String(desc || '');
  return String(desc || '').toUpperCase()
    .replace(/\b\d+\s*X\s*\d+(?:[.,]\d+)?\s*(ML|LT|L|KG|G|M)\b/g, ' ')
    .replace(/\b(CX|CAIXA)\b/g, ' ')
    .replace(/\(\s*\)/g, ' ').replace(/\s+-\s*$/, '').replace(/^\s*-\s+/, '').replace(/\s{2,}/g, ' ').trim();
}
// produto vendido em KG vai por sistema (CIF); a linha Aquapool em unidade sai da sala
const kgCif = (desc) => /\d\s*KG\b/i.test(String(desc || '')) && !/\bAQUAPOOL\b/i.test(String(desc || ''));
const soCaixa = (desc) => /\b(CX|CAIXA)\b/i.test(String(desc || '')); // produto vendido só em caixa
// item de 10L ou mais não tem caixa (não existe 4x10L, 2x20L...)
const semCaixa = (desc) => { const e = embDe(desc); return e.tipo === 'single' && litrosDe(e.vol) >= 10; };
function rotUnidade(i, qtd) {
  const cat = i.categoria || 'amostra';
  if (cat === 'camiseta') return 'un. · Tam. ' + (i.tamanho || '?');
  if (cat === 'peca' || cat === 'epi' || cat === 'banner' || cat === 'adesivo') return 'un.';
  if (cat !== 'amostra') return 'un.';
  const e = embDe(i.descricao);
  if (i.unidade === 'CX') return e.tipo === 'multi' ? `cx ${e.n}x${e.vol}` : 'cx';
  return e.vol ? 'un. ' + e.vol : 'un.';
}
// unidades que completam caixa viram caixa (CIF); o resto fica avulso (Folder) — igual ao servidor
const porCaixa = (desc) => { const e = embDe(desc); return e.tipo === 'multi' ? e.n : 0; };
function dividirEmCaixas(itens) {
  const out = [];
  for (const it of itens) {
    const n = porCaixa(it.descricao), q = Number(it.qtd);
    if ((it.categoria || 'amostra') === 'amostra' && it.unidade === 'UN' && n >= 2 && q >= n && Number.isInteger(q)) {
      const cx = Math.floor(q / n), resto = q % n;
      out.push({ ...it, qtd: cx, unidade: 'CX' }); if (resto) out.push({ ...it, qtd: resto, unidade: 'UN' });
    } else out.push(it);
  }
  const mapa = new Map(), final = [];
  for (const it of out) {
    const k = it.cod_produto && (it.categoria || 'amostra') === 'amostra' ? `${it.cod_produto}|${it.unidade}` : null;
    if (k && mapa.has(k)) mapa.get(k).qtd = Number(mapa.get(k).qtd) + Number(it.qtd);
    else { const novo = { ...it }; if (k) mapa.set(k, novo); final.push(novo); }
  }
  return final;
}
function textoConversao(it) {
  const n = porCaixa(it.descricao), q = Number(it.qtd);
  if ((it.categoria || 'amostra') !== 'amostra' || it.unidade !== 'UN' || n < 2) return '';
  if (q < n) return `${n} unidades = 1 caixa (CX). Com ${q}, ${q > 1 ? 'vão avulsas' : 'vai avulsa'} (Folder).`;
  const cx = Math.floor(q / n), resto = q % n;
  return `${q} unidades = <b>${cx} caixa${cx > 1 ? 's' : ''}</b> (CX)${resto ? ` + <b>${resto} avulsa${resto > 1 ? 's' : ''}</b> (Folder)` : ''}`;
}
const tagCat = (cat) => cat && cat !== 'amostra' ? `<span class="tag-cat c-${cat}">${CAT_ITEM[cat] || cat}</span>` : '';

// Texto pronto para colar no WhatsApp
function textoWhatsApp(s) {
  const l = [];
  l.push(`*Solicitação de ${ROT_TIPO(s.tipo).toLowerCase()} #${s.id}*`);
  l.push(`Téc. ${s.tecnico_nome}${s.tecnico_cod ? ' - ' + s.tecnico_cod : ''}`);
  if (s.data_necessaria) l.push(`Precisa receber até: ${fmtData(s.data_necessaria)}`);
  for (const c of s.clientes) {
    l.push('');
    if (c.finalidade === 'uso_proprio') l.push('*Para uso do próprio técnico*');
    else {
      l.push(`*${c.nome_cliente}*${c.cod_cliente ? ' - Cód. ' + c.cod_cliente : ' (sem cadastro' + (c.cidade ? ', ' + c.cidade : '') + ')'}`);
      l.push(`${ROT_FIN(c.finalidade)}${c.data_teste ? ' em ' + fmtData(c.data_teste) : ''}${c.motivo ? ' — ' + c.motivo : ''}`);
      if (c.finalidade === 'brinde' && c.brinde_ocasiao) l.push(`Brinde: ${BRINDE_OCASIAO[c.brinde_ocasiao] || c.brinde_ocasiao} · ${c.brinde_pessoas} pessoas · ${BRINDE_PORTE[c.brinde_porte] || ''}`);
    }
    for (const i of c.itens) l.push(`• ${fmtQtd(i.qtd)} ${rotUnidade(i)} - ${i.cod_produto ? i.cod_produto + ' ' : ''}${nomeLimpo(i.descricao, i.categoria)}${i.categoria && i.categoria !== 'amostra' ? ' (' + CAT_ITEM[i.categoria] + (i.fornecedor ? ' ' + i.fornecedor : '') + ')' : ''}`);
  }
  if (s.observacao) { l.push(''); l.push(`Obs.: ${s.observacao}`); }
  l.push(''); l.push(`Status: ${STATUS[s.status]}`);
  return l.join('\n');
}
// resumo do brinde no pedido (ocasião, pessoas, empresa, itens e quanto dá por pessoa)
function brindeHTML(c, porPessoa = REGRAS_PADRAO.brinde_por_pessoa) {
  if (c.finalidade !== 'brinde' || !c.brinde_ocasiao) return '';
  const un = c.brinde_un != null ? Number(c.brinde_un) : c.itens.reduce((a, i) => a + unidadesItem(i), 0);
  const b = contaBrinde(un, c.brinde_pessoas, porPessoa);
  return `<div class="brinde-res">
    <div>Ocasião<b>${esc(BRINDE_OCASIAO[c.brinde_ocasiao] || c.brinde_ocasiao)}</b></div><div>Pessoas<b>${b.pessoas}</b></div><div>Empresa<b>${esc(BRINDE_PORTE[c.brinde_porte] || '—')}</b></div>
    <div class="${b.acima ? 'alerta' : ''}">Itens pedidos<b>${b.un} un.</b></div><div class="${b.acima ? 'alerta' : ''}">Por pessoa<b>${b.pessoas ? fmtNum(b.un / b.pessoas) : '—'}</b></div></div>
    ${b.acima ? `<div class="rep-it" style="margin:.4rem 1rem 0">⚠ Brinde acima do público: mais de ${fmtNum(porPessoa)} ${porPessoa == 1 ? 'item' : 'itens'} por pessoa.</div>` : ''}`;
}
function blocoCliente(c) {
  if (c.finalidade === 'uso_proprio') return `<div class="bloco-cli"><div class="cab-cli"><b>Para uso do próprio técnico</b><span>${c.itens.some((i) => i.categoria === 'ferramenta') ? 'Ferramentas' : "EPI's e camisetas"}</span></div>
    <table><tbody>${c.itens.map((i) => linhaItem(i, repetidoHTML(i))).join('')}</tbody></table></div>`;
  return `<div class="bloco-cli"><div class="cab-cli"><b>${esc(c.nome_cliente)}</b>
    <span>${c.cod_cliente ? 'Cód. ' + esc(c.cod_cliente) : 'Sem cadastro'}${c.cidade ? ' · ' + esc(c.cidade) : ''}${c.cnpj ? ' · CNPJ ' + esc(c.cnpj) : ''}${c.contato ? ' · ' + esc(c.contato) : ''}${c.telefone ? ' · ' + esc(c.telefone) : ''}</span>
    <span>${ROT_FIN(c.finalidade)}${c.data_teste ? ` em <b style="font-size:.8rem">${fmtData(c.data_teste)}</b>` : ''}</span></div>
    ${c.motivo ? `<div style="padding:.6rem 1rem 0" class="sub ${c.finalidade === 'brinde' ? 'mot-brinde' : ''}">${c.finalidade === 'brinde' ? '<b>Para que é o brinde:</b>' : 'Motivo:'} ${esc(c.motivo)}</div>` : ''}
    ${brindeHTML(c, typeof REGRAS !== 'undefined' && REGRAS ? REGRAS.brinde_por_pessoa : REGRAS_PADRAO.brinde_por_pessoa)}
    <table><tbody>${c.itens.map((i) => linhaItem(i, repetidoHTML(i))).join('')}</tbody></table></div>`;
}
function linhaItem(i, extra = '') {
  return `<tr><td class="mono li-cod" style="width:4.5rem">${i.cod_produto || '—'}</td><td class="li-nome">${tagCat(i.categoria)}${esc(nomeLimpo(i.descricao, i.categoria))}${i.cod_produto ? `<div class="cel-info">Cód. ${i.cod_produto}</div>` : ''}${i.fornecedor ? ` <span class="sub">· ${esc(i.fornecedor)}</span>` : ''}${i.detalhe ? `<div class="sub">${esc(i.detalhe)}</div>` : ''}${i.fora_catalogo && ['amostra', 'peca'].includes(i.categoria || 'amostra') ? ' <span class="st st-aguardando_aprovacao">fora do catálogo</span>' : ''}${extra}</td><td class="num li-qtd" style="white-space:nowrap"><b>${fmtQtd(i.qtd)} ${esc(rotUnidade(i))}</b></td></tr>`;
}
// ---------- adiantamento Onfly (técnico e painel) ----------
const ST_AD = { enviado: ['Aguardando aprovação', 's-env'], devolvido: ['Devolvido para corrigir', 's-dev'], conferido: ['Aguardando aprovação', 's-env'],
  aprovado: ['Aprovado', 's-apr'], recusado: ['Recusado', 's-rec'], nao_precisa: ['Não vai precisar', 's-nao'], falta: ['Falta responder', 's-falta'] };
const NAO_AD = { ferias: 'Férias', atestado: 'Atestado', folga: 'Folga', outro: 'Outro' };
const diaMes = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '');
const somaDiasISO = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const reais = (n) => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reaisCurto = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
// "1.200,50" / "1200.5" / "150" -> número (NaN se não for número)
function lerReais(v) {
  const t = String(v ?? '').replace(/[^\d,.-]/g, '');
  if (!t) return 0;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /\.\d{3}$/.test(t) ? t.replace(/\./g, '') : t);
  return Number.isFinite(n) ? n : NaN;
}
const ajustado = (a) => a && a.status !== 'nao_precisa' && a.valor_final != null && Math.abs(a.valor_final - a.total) > 0.004;
function stAdHTML(a, fora) {
  const [r, c] = ST_AD[a ? a.status : 'falta'];
  const aj = a && a.status === 'aprovado' && ajustado(a) ? ' com ajuste' : a && a.status === 'conferido' && a.sup_valor != null ? ' · ajustado' : '';
  return `<span class="st-ad ${c}">${r}${aj}</span>${a && a.status === 'nao_precisa' ? ` <span class="sub">${esc(NAO_AD[a.nao_motivo] || '')}${a.nao_txt ? ' — ' + esc(a.nao_txt) : ''}</span>` : ''}${a && a.fora_prazo ? ' <span class="st-ad s-fora">Fora do prazo</span>' : ''}`;
}
const KM_L = 9; // média de consumo usada na estimativa do combustível
const cliTxt = (c) => (c ? (c.cod ? `${c.cod} · ` : '') + c.nome + (c.cod ? '' : ' (sem cadastro)') : '');
// ---------- mapa da rota (Leaflet + OpenStreetMap, carregado só quando precisa) ----------
let leafletCarregando = null;
function carregarLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletCarregando) return leafletCarregando;
  leafletCarregando = new Promise((ok, erro) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'; js.onload = ok; js.onerror = () => { leafletCarregando = null; erro(new Error('Não consegui carregar o mapa.')); }; document.head.appendChild(js);
  });
  return leafletCarregando;
}
async function desenharMapa(el, rota) {
  if (!el || !rota || !rota.linha || !rota.linha.length) return;
  try { await carregarLeaflet(); } catch (e) { el.innerHTML = '<p class="sub" style="padding:1rem">Não consegui carregar o mapa agora.</p>'; return; }
  if (el._mapa) el._mapa.remove();
  const mapa = L.map(el, { scrollWheelZoom: false, attributionControl: true });
  el._mapa = mapa;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(mapa);
  const linha = L.polyline(rota.linha, { color: '#0b1633', weight: 4, opacity: .85 }).addTo(mapa);
  (rota.pontos || []).forEach((p, i) => {
    if (!isFinite(p.lat)) return;
    const ic = L.divIcon({ className: 'mapa-pin' + (i ? '' : ' casa'), html: i ? String(i) : '⌂', iconSize: [26, 26], iconAnchor: [13, 13] });
    L.marker([p.lat, p.lng], { icon: ic, title: p.nome }).addTo(mapa).bindTooltip((i ? `${i}. ` : 'Partida e volta: ') + p.nome);
  });
  mapa.fitBounds(linha.getBounds(), { padding: [24, 24] });
  setTimeout(() => mapa.invalidateSize(), 200);
}
const tempoTxt = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min} min`);
function rotaResumoHTML(r, { semAviso = false } = {}) {
  if (!r) return '';
  const alt = !semAviso && r.alterada && r.sugerida ? `<div class="rota-alt-aviso"><b>⚠ Rota alterada pelo técnico</b>${r.ordem_just ? ` — ${esc(r.ordem_just)}` : ''}
    <small>Sugerida pelo site: ${esc(r.sugerida.ordem.join(' → '))}${r.sugerida.km ? ` (~${String(r.sugerida.km).replace('.', ',')} km)` : ''}</small></div>` : '';
  return `${alt}<div class="rota-res"><div class="km"><b>${String(r.km).replace('.', ',')} km</b><small>ida e volta · ~${tempoTxt(r.minutos || 0)} de estrada</small></div>
    <ol class="rota-seq"><li class="casa">${esc(r.partida || 'Partida')}</li>${(r.ordem || []).map((c) => `<li>${esc(c)}</li>`).join('')}<li class="casa">volta para a partida</li></ol></div>`;
}
// complementos do adiantamento (pedido extra depois de aprovado; só o Neidson aprova)
const ST_COMP = { enviado: ['Com o Neidson', 's-conf'], aprovado: ['Aprovado', 's-apr'], recusado: ['Recusado', 's-rec'] };
function compsHTML(comps, { acoes = false, excluir = false } = {}) {
  if (!comps || !comps.length) return '';
  return `<div class="ad-comps">${comps.map((c) => `<div class="ad-comp" data-cid="${c.id}">
      <div class="cp-cab"><b>Complemento</b><span class="sub">${esc(diaMes(String(c.criado_em).slice(0, 10)))}</span><span class="st-ad ${ST_COMP[c.status][1]}">${c.status === 'aprovado' && c.dir_valor != null ? 'Aprovado com ajuste' : ST_COMP[c.status][0]}</span></div>
      <div class="vals"><span>RDV <b>${reais(c.rdv)}</b></span><span>Combustível <b>${reais(c.comb)}</b></span><span>Total <b>${reais(c.total)}</b></span></div>
      ${c.cliente ? `<p class="mot"><b>Cliente:</b> ${esc(cliTxt(c.cliente))}</p>` : ''}<p class="mot"><b>Motivo:</b> ${esc(c.motivo)}</p>
      ${c.dir_obs ? `<p class="mot ${c.status === 'recusado' ? 'rec' : 'aj'}"><b>${c.status === 'recusado' ? 'Motivo da recusa' : `Ajuste do Neidson: ${reais(c.dir_valor)}`}:</b> ${esc(c.dir_obs)}</p>` : ''}
      ${acoes && c.status === 'enviado' ? `<div class="acoes"><button class="pilula verde peq" data-cac="aprovar" data-cid="${c.id}">✓ Aprovar ${reais(c.total)}</button><button class="pilula clara peq" data-cac="ajustar" data-cid="${c.id}">Ajustar</button><button class="pilula contorno peq" data-cac="recusar" data-cid="${c.id}">Recusar</button></div>` : ''}
      ${excluir ? `<button class="link-sub ad-cexc" data-cexc="${c.id}">Excluir complemento</button>` : ''}</div>`).join('')}</div>`;
}
const compsAprovados = (comps) => (comps || []).filter((c) => c.status === 'aprovado').reduce((t, c) => t + (c.valor_final || 0), 0);
function rdvHTML(a) {
  if (!a || a.status === 'nao_precisa' || a.total == null) return '';
  return `<div class="ad-rdv"><div><span>Alimentação</span><b>${reais(a.alim)}</b></div><div><span>Hotel</span><b>${reais(a.hotel)}</b></div>
    <div><span>Outros</span><b>${reais(a.outros)}</b></div>${a.outros_just || a.outros_cli ? `<div class="just">${a.outros_cli ? `<span>Cliente de "Outros"</span>${esc(cliTxt(a.outros_cli))}<br>` : ''}<span>Motivo de "Outros"</span>${esc(a.outros_just || '')}</div>` : ''}
    <div class="sub-t"><span>RDV</span><b>${reais((a.alim || 0) + (a.hotel || 0) + (a.outros || 0))}</b></div><div><span>Combustível</span><b>${reais(a.comb)}</b></div>
    ${a.comb_calc != null ? `<div class="calc"><span>${a.rota && a.rota.margem ? 'Sugerido' : 'Estimado'} pela rota: ${String(a.rota && a.rota.km || '').replace('.', ',')} km ÷ ${KM_L} km/L × ${reais(a.preco_litro)}/L${a.rota && a.rota.margem ? ` + ${Math.round(a.rota.margem * 100)}%` : ''}</span><b>${reais(a.comb_calc)}</b></div>` : ''}
    ${a.comb_just ? `<div class="just"><span>${a.comb_calc != null ? 'Por que o combustível é diferente do sugerido' : 'Como chegou no valor do combustível'}</span>${esc(a.comb_just)}</div>` : ''}
    ${a.rota && a.rota.alterada ? `<div class="just"><span>Rota alterada pelo técnico</span>${esc(a.rota.ordem_just || '')}</div>` : ''}
    <div class="tot"><span>Total pedido</span><b>${reais(a.total)}</b></div>
    ${a.sup_valor != null ? `<div class="aj"><span>Ajuste do supervisor${a.sup_obs ? ' — ' + esc(a.sup_obs) : ''}</span><b>${reais(a.sup_valor)}</b></div>` : ''}
    ${a.dir_valor != null ? `<div class="aj"><span>Ajuste do Neidson${a.dir_obs ? ' — ' + esc(a.dir_obs) : ''}</span><b>${reais(a.dir_valor)}</b></div>` : ''}
    ${a.status === 'aprovado' ? `<div class="fin"><span>Valor aprovado</span><b>${reais(a.valor_final)}</b></div>` : ''}</div>`;
}
const histAdHTML = (h) => (h && h.length ? `<ul class="hist">${h.map((x) => `<li><b style="font-weight:500">${esc(x.acao)}</b>${x.detalhe ? ' — ' + esc(x.detalhe) : ''}<br><span class="q">${esc(x.quem)} · ${fmtDataHora(x.quando)}</span></li>`).join('')}</ul>` : '');

// ---------- histórico do técnico (painel, diretoria e o próprio técnico) ----------
let REGRAS = null; // regras dos avisos, carregadas do servidor
const GRUPOS_HIST = [['ferramenta', 'Ferramentas'], ['epi', "EPI's"], ['camiseta', 'Camisetas'], ['brinde', 'Brindes'], ['amostra', 'Amostras'], ['peca', 'Peças'], ['divulgacao', 'Banners e adesivos']];
const PERIODOS_HIST = [[30, 'Últimos 30 dias'], [90, 'Últimos 3 meses'], [365, 'Últimos 12 meses'], [0, 'Tudo']];
function nomeItemHist(x) { return x.categoria === 'camiseta' ? `${nomeCamiseta(x)} · ${x.tamanho || ''}` : nomeLimpo(x.descricao, x.categoria); }
function paraQueHist(x) {
  if (x.finalidade === 'uso_proprio') return 'Uso próprio';
  const b = x.finalidade === 'brinde' && x.brinde_ocasiao ? ` · ${BRINDE_OCASIAO[x.brinde_ocasiao] || ''} · ${x.brinde_pessoas} pessoas` : '';
  return `${ROT_FIN(x.finalidade)}${b}${x.nome_cliente ? ' · ' + x.nome_cliente : ''}`;
}
// cartão aberto: os itens do grupo juntados por item (quanto no total, em quantos pedidos e quais pedidos)
function painelGrupoHist(d, g, fora) {
  const rot = (GRUPOS_HIST.find((x) => x[0] === g) || [])[1] || '';
  const its = d.itens.filter((x) => x.grupo === g);
  const mapa = new Map();
  for (const x of its) {
    const k = nomeItemHist(x).toUpperCase();
    if (!mapa.has(k)) mapa.set(k, { nome: nomeItemHist(x), cat: x.categoria, un: rotUnidade(x), qtd: 0, ped: [], rep: false });
    const m = mapa.get(k);
    if (!fora(x)) { m.qtd += Number(x.qtd) || 0; if (x.repetido) m.rep = true; }
    m.ped.push(x);
  }
  const grupos = [...mapa.values()].sort((a, b) => b.qtd - a.qtd || b.ped.length - a.ped.length);
  const nPed = new Set(its.filter((x) => !fora(x)).map((x) => x.sid)).size;
  return `<div class="ht-exp"><div class="ht-exp-cab"><b>${esc(rot)}</b><span class="sub">${grupos.length} ${grupos.length === 1 ? 'item' : 'itens diferentes'} · ${nPed} ${nPed === 1 ? 'pedido' : 'pedidos'}</span><button type="button" class="link-sub" data-hg="${g}">Fechar</button></div>
    ${grupos.map((m) => `<div class="ht-it ${m.rep ? 'rep' : ''}">
      <div class="ht-it-cab"><span class="n">${esc(m.nome)}${m.rep ? ' <b class="urgente">⚠ repetido</b>' : ''}</span><span class="q"><b>${fmtNum(m.qtd)}</b> ${esc(m.un)} · ${m.ped.length} ${m.ped.length === 1 ? 'pedido' : 'pedidos'}</span></div>
      <div class="ht-peds">${m.ped.map((x) => `<button type="button" class="ht-ped ${fora(x) ? 'fora' : ''} ${x.repetido && !fora(x) ? 'rep' : ''}" data-hp="${x.sid}" title="${esc(paraQueHist(x))}"><b>#${x.sid}</b> ${fmtData(x.criado_em).slice(0, 5)} · ${fmtQtd(x.qtd)} ${esc(rotUnidade(x))}${x.nome_cliente && x.finalidade !== 'uso_proprio' ? ' · ' + esc(x.nome_cliente) : ''} <i>${esc(STATUS[x.status] || x.status)}</i></button>`).join('')}</div>
      ${m.ped.filter((x) => x.motivo_rep && !fora(x)).map((x) => `<div class="rep-mot">#${x.sid} pediu de novo: ${esc(x.motivo_rep)}</div>`).join('')}
    </div>`).join('')}</div>`;
}
// monta o histórico em "box": carregar(dias) busca os dados; abrirPedido(id) abre um pedido da lista
function montarHistTec(box, carregar, abrirPedido, { proprio = false } = {}) {
  const f = { dias: 365, grupo: '' };
  let d = null;
  const desenhar = () => {
    const t = d.tecnico, fora = (x) => ['recusado', 'cancelado'].includes(x.status);
    const lista = d.itens.filter((x) => !f.grupo || x.grupo === f.grupo);
    const nRep = d.itens.filter((x) => x.repetido && !fora(x)).length;
    box.innerHTML = `
      ${proprio ? '' : `<div class="ht-cab"><h3>${esc(t.nome)}</h3><span class="sub">${[t.papel === 'GM' ? 'GM' : 'Técnico', t.cod, t.cidade, t.regiao ? 'Região ' + t.regiao : ''].filter(Boolean).map(esc).join(' · ')}</span></div>`}
      <div class="chips ht-f">${PERIODOS_HIST.map(([v, r]) => `<button type="button" class="chip ${f.dias === v ? 'ativo' : ''}" data-hd="${v}">${r}</button>`).join('')}</div>
      <div class="ht-kpis">${GRUPOS_HIST.map(([g, r]) => {
        const v = d.totais[g] || 0, md = d.medias[g] || 0, alto = md > 0 && v >= 2 && v > md * 2, tem = d.itens.some((x) => x.grupo === g);
        return `<button type="button" class="ht-kpi ${alto ? 'alto' : ''} ${f.grupo === g ? 'ativo' : ''} ${tem ? 'abre' : 'vazio'}" ${tem ? `data-hg="${g}"` : 'disabled'}><span class="c">${r}</span><span class="v">${fmtNum(v)}</span><span class="m">${alto ? fmtNum(v / md) + '× a média' : 'média'} (${fmtNum(md)})</span>${tem ? `<span class="abrir">${f.grupo === g ? 'Fechar ▴' : 'Ver itens ▾'}</span>` : ''}</button>`;
      }).join('')}</div>
      ${f.grupo ? painelGrupoHist(d, f.grupo, fora) : ''}
      <p class="sub ht-nota">Quantidades somadas no período. A média é entre os ${d.n_tecnicos} técnicos que fizeram pedidos no período. Recusados e cancelados não entram nas contas.${nRep ? ` <b class="urgente">${nRep} ${nRep === 1 ? 'item repetido' : 'itens repetidos'}.</b>` : ''}${f.grupo ? ` <button type="button" class="link-sub" data-hg="">Ver tudo</button>` : ''}</p>
      ${(d.adiant || []).length && !f.grupo ? `<div class="ht-ad"><h4>Adiantamentos Onfly</h4>${d.adiant.map((x) => `<div class="ht-ad-l"><span class="d">Semana ${diaMes(x.semana)}</span><span class="c">${esc((x.cidades || []).join(', ') || '—')}</span><span class="v">${x.status === 'nao_precisa' ? '—' : reais(x.valor_final)}${compsAprovados(x.comps) ? `<small class="sub" style="display:block">+ ${reais(compsAprovados(x.comps))} compl.</small>` : ''}</span><span class="s">${stAdHTML(x)}${(x.comps || []).some((c) => c.status === 'enviado') ? '<span class="tag-comp pend">complemento pendente</span>' : ''}</span></div>`).join('')}</div>` : ''}
      <div class="ht-lista">${f.grupo ? '' : lista.length ? `<div class="ht-l ht-th"><span>Data</span><span>Pedido</span><span>Item</span><span>Qtd</span><span>Para quê</span><span>Situação</span></div>` + lista.map((x) => `
        <div class="ht-l ${x.repetido && !fora(x) ? 'rep' : ''} ${fora(x) ? 'fora' : ''}" data-hp="${x.sid}" role="button" tabindex="0">
          <span class="d">${fmtData(x.criado_em)}</span><span class="p tab">#${x.sid}</span>
          <span class="i">${tagCat(x.grupo === 'brinde' ? '' : x.categoria)}${esc(nomeItemHist(x))}${x.repetido && !fora(x) ? ' <b class="urgente">⚠ repetido</b>' : ''}${x.motivo_rep && !fora(x) ? `<small class="rep-mot">Motivo: ${esc(x.motivo_rep)}</small>` : ''}</span>
          <span class="q">${fmtQtd(x.qtd)} ${esc(rotUnidade(x))}</span><span class="f">${esc(paraQueHist(x))}</span><span class="s">${esc(STATUS[x.status] || x.status)}</span></div>`).join('')
        : '<p class="sub">Nenhum pedido neste período.</p>'}</div>`;
    $$('[data-hd]', box).forEach((b) => (b.onclick = () => { f.dias = +b.dataset.hd; buscar(); }));
    $$('[data-hg]', box).forEach((b) => (b.onclick = () => { f.grupo = f.grupo === b.dataset.hg ? '' : b.dataset.hg; desenhar(); }));
    $$('[data-hp]', box).forEach((el) => (el.onclick = () => abrirPedido(+el.dataset.hp)));
    const pg = $('.ht-exp', box); if (pg) pg.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const buscar = async () => {
    if (!d) box.innerHTML = '<p class="sub">Carregando o histórico…</p>';
    try { d = await carregar(f.dias); desenhar(); } catch (e) { box.innerHTML = `<p class="sub">Não consegui carregar o histórico: ${esc(e.message)}</p>`; }
  };
  buscar();
}
function historicoHTML(h) {
  return `<ul class="hist">${h.map((x) => `<li><b style="font-weight:500">${esc(x.acao)}</b>${x.detalhe ? ' — ' + esc(x.detalhe) : ''}<br><span class="q">${esc(x.quem)} · ${fmtDataHora(x.quando)}</span></li>`).join('')}</ul>`;
}

// ---------- campos só de números (data-num): letras não entram, nem digitando nem colando ----------
// int = só dígitos · cnpj = dígitos . / - · tel = dígitos ( ) - espaço + · hora = dígitos e :
const NUM_PERMITIDO = { int: /[0-9]/, cnpj: /[0-9./-]/, tel: /[0-9()+\- ]/, hora: /[0-9:]/ };
const filtrarNum = (tipo, v) => [...String(v)].filter((ch) => (NUM_PERMITIDO[tipo] || NUM_PERMITIDO.int).test(ch)).join('');
document.addEventListener('beforeinput', (e) => {
  const el = e.target; if (!el || !el.dataset || !el.dataset.num || e.data == null) return;
  if (filtrarNum(el.dataset.num, e.data) !== e.data) e.preventDefault();
}, true);
// CNPJ, telefone e horário: o técnico digita só os números e a pontuação entra sozinha
const MASCARA = {
  cnpj: (d) => { d = d.slice(0, 14); return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); },
  tel: (d) => { d = d.slice(0, 11); if (d.length <= 2) return d.length ? `(${d}` : '';
    const n = d.slice(2), corte = n.length > 8 ? 5 : 4; return `(${d.slice(0, 2)}) ${n.length > corte ? n.slice(0, corte) + '-' + n.slice(corte) : n}`; },
  hora: (d) => { d = d.slice(0, 4); return d.length > 2 ? d.slice(0, 2) + ':' + d.slice(2) : d; },
};
function aplicarMascara(el) {
  const f = MASCARA[el.dataset.num]; if (!f) return false;
  const pos = el.selectionStart == null ? el.value.length : el.selectionStart;
  const digAntes = el.value.slice(0, pos).replace(/\D/g, '').length; // quantos números antes do cursor
  const novo = f(el.value.replace(/\D/g, ''));
  if (novo !== el.value) {
    el.value = novo;
    let i = 0, vistos = 0; while (i < novo.length && vistos < digAntes) { if (/\d/.test(novo[i])) vistos++; i++; }
    try { el.setSelectionRange(i, i); } catch {}
  }
  return true;
}
document.addEventListener('input', (e) => {
  const el = e.target; if (!el || !el.dataset || !el.dataset.num || el.type === 'number') return;
  if (aplicarMascara(el)) return;
  const limpo = filtrarNum(el.dataset.num, el.value);
  if (limpo !== el.value) { const pos = Math.max(0, (el.selectionStart || 0) - (el.value.length - limpo.length)); el.value = limpo; try { el.setSelectionRange(pos, pos); } catch {} }
}, true);

// campo de data: clicar em qualquer parte do campo (não só no iconezinho) abre o calendário
document.addEventListener('click', (e) => {
  const el = e.target;
  if (!el || el.tagName !== 'INPUT' || !['date', 'time', 'month'].includes(el.type) || el.disabled || el.readOnly) return;
  if (el._abriu && Date.now() - el._abriu < 400) return; // um clique, uma abertura
  el._abriu = Date.now();
  try { if (typeof el.showPicker === 'function') el.showPicker(); } catch {}
});

// férias/atestado com período (adiantamento): campos De/Até e a prévia das semanas que ficam marcadas
const MOT_PERIODO_AD = ['ferias', 'atestado'];
function periodoNaoHTML(px) {
  return `<div id="${px}-per" class="ad-periodo" hidden>
    <label>Período <span class="sub">(opcional)</span></label>
    <div class="ad-per-datas"><div><span class="sub">De</span><input type="date" id="${px}-ini"></div><div><span class="sub">Até</span><input type="date" id="${px}-fim"></div></div>
    <p class="sub ad-per-res" id="${px}-res">Preencha para marcar todas as semanas de uma vez. Em branco, marca só a semana de agora.</p></div>`;
}
function semanasPeriodoAd(ini, fim, desde) {
  const soma = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const out = [];
  if (!ini || !fim || fim < ini) return out;
  for (let s = desde; s <= fim; s = soma(s, 7)) if (s >= ini && soma(s, 4) <= fim) out.push(s);
  return out;
}
function ligarPeriodoNao(c, px, desde, motAtual) {
  const per = c.querySelector(`#${px}-per`), ini = c.querySelector(`#${px}-ini`), fim = c.querySelector(`#${px}-fim`), res = c.querySelector(`#${px}-res`);
  const dm = (x) => x.slice(8, 10) + '/' + x.slice(5, 7);
  const atualizar = () => {
    per.hidden = !MOT_PERIODO_AD.includes(motAtual());
    if (!ini.value && !fim.value) { res.textContent = 'Preencha para marcar todas as semanas de uma vez. Em branco, marca só a semana de agora.'; res.classList.remove('erro-txt'); return; }
    if (!ini.value || !fim.value) { res.textContent = 'Preencha o início e o fim.'; return; }
    if (fim.value < ini.value) { res.textContent = 'O fim vem antes do início.'; res.classList.add('erro-txt'); return; }
    if ((Date.parse(fim.value) - Date.parse(ini.value)) / 864e5 + 1 > 45) { res.textContent = 'O período passa de 45 dias.'; res.classList.add('erro-txt'); return; }
    const sems = semanasPeriodoAd(ini.value, fim.value, desde);
    res.classList.toggle('erro-txt', !sems.length);
    res.innerHTML = sems.length
      ? `Vai marcar <b>${sems.length} ${sems.length === 1 ? 'semana' : 'semanas'}</b>: ${sems.map(dm).join(', ')}. Na semana em que trabalhar algum dia, o adiantamento é pedido normalmente.`
      : 'Esse período não cobre nenhuma semana inteira (segunda a sexta). Nessa semana, peça o adiantamento normalmente.';
  };
  ini.onchange = fim.onchange = ini.oninput = fim.oninput = atualizar;
  if (!fim.min) ini.addEventListener('change', () => { if (ini.value) fim.min = ini.value; });
  return { atualizar, valores: () => ({ inicio: ini.value || '', fim: fim.value || '' }) };
}
