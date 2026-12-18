// Tela do técnico (celular/notebook): login, nova solicitação e acompanhamento.
// Com ?equipe=1 a equipe usa a mesma tela para lançar um pedido em nome de um técnico.
const MODO_EQUIPE = new URLSearchParams(location.search).has('equipe');
const CH_TOKEN = MODO_EQUIPE ? 'tok_painel' : 'tok_tec';
// rascunho guardado por técnico: quem entra no mesmo aparelho não vê o rascunho de outra pessoa
const chRasc = () => (MODO_EQUIPE ? 'rascunho_equipe' : 'rascunho_tec_' + ((eu && eu.id) || 0));
try { localStorage.removeItem('rascunho_tec'); } catch {} // rascunho antigo, que era compartilhado
let token = ler(CH_TOKEN);
let eu = ler(CH_TOKEN + '_user');
let PRODUTOS = [], LINHAS = [], PECAS = [], FORNECEDORES = [];
let CARTEIRAS = null;      // carteira de clientes por técnico (planilha Monitorados)
let form = null;
let tecnicos = [];
let clientesRecentes = [];
let minhas = [];
const app = $('#app');

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// ---------- busca inteligente de produtos/peças ----------
// 1) começo de palavra (vai achando enquanto digita)  2) abreviação do catálogo (HIG = HIGIENIZADOR, DESINF. = DESINFETANTE)
// 3) sinônimos do ramo (CLORO ~ HIPOCLORITO, SANITIZANTE ~ DESINFETANTE)  4) erro de digitação (Damerau-Levenshtein)
// Todas as palavras digitadas precisam bater; os melhores resultados vêm primeiro.
const GRUPOS_BUSCA = [
  ['HIG', 'HIGIENIZADOR', 'HIGIENIZANTE', 'HIGIENICO', 'HIGIENICA', 'HIGIENE', 'HIGIENIZACAO', 'HIGIENIZAR'],
  ['DESINF', 'DESINFETANTE', 'DESINFECCAO', 'DESINFETAR', 'SANITIZANTE', 'SANITIZACAO', 'BACTERICIDA'],
  ['DET', 'DETERGENTE', 'DETERG'],
  ['DESENG', 'DESENGRAXANTE', 'DESENGORDURANTE', 'DESENCRUSTANTE'],
  ['SAB', 'SABONETE', 'SABAO'],
  ['LAV', 'LAVANDERIA', 'LAVAGEM', 'LAVAR', 'LAVA'],
  ['LIQ', 'LIQUIDO', 'LIQUIDA'],
  ['DISP', 'DISPENSER', 'DISPENSADOR', 'SUPORTE'],
  ['RESERV', 'RESERVATORIO', 'REFIL'],
  ['AMAC', 'AMACIANTE'],
  ['TOA', 'TOALHA'],
  ['ALC', 'ALCOOL', 'ALCOOLICO', 'ASSEPTGEL', 'ANTISSEPTICO'],
  ['CL', 'CLORO', 'CLORADO', 'HIPOCLORITO', 'ALVEJANTE', 'AGUA SANITARIA'],
  ['ODOR', 'ODORIZADOR', 'AROMATIZANTE', 'AROMA', 'PERFUMADO', 'FRAGRANCIA'],
  ['LIMP', 'LIMPADOR', 'LIMPEZA', 'LIMPA', 'MULTIUSO', 'MULTI USO'],
  ['AUTO', 'AUTOMOTIVO', 'CARRO', 'VEICULO', 'VEICULAR'],
  ['PISO', 'PISOS', 'CHAO', 'CERA', 'ACABAMENTO'],
  ['MAOS', 'MAO', 'ANTISSEPTICO', 'ASSEPTGEL'],
  ['COMPAC', 'COMPACTO'], ['EMBA', 'EMBALAGEM'], ['PO', 'POS'], ['SEC', 'SECANTE', 'SECAGEM'],
];
const MAPA_BUSCA = (() => { const m = new Map(); GRUPOS_BUSCA.forEach((g, i) => g.forEach((w) => w.split(' ').forEach((x) => m.set(x, (m.get(x) || new Set()).add(i))))); return m; })();
function distDL(a, b, max) { // Damerau-Levenshtein com teto (para cedo se passar do teto)
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let menor = 99;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      menor = Math.min(menor, d[i][j]);
    }
    if (menor > max) return max + 1;
  }
  return d[a.length][b.length];
}
function indiceBusca(texto) { // palavras do item + abreviações (palavras que terminam com "." ou são chave do dicionário)
  const bruto = norm(texto);
  const pal = bruto.split(/[^A-Z0-9]+/).filter(Boolean);
  const abrev = new Set((bruto.match(/[A-Z]{2,}(?=[.\/])/g) || []).concat(pal.filter((w) => MAPA_BUSCA.has(w) && w.length <= 6)));
  const grupos = new Set(); pal.forEach((w) => (MAPA_BUSCA.get(w) || []).forEach((g) => grupos.add(g)));
  return { pal, abrev, grupos };
}
function notaTermo(t, ix) {
  let best = 0;
  for (const w of ix.pal) {
    if (w === t) return 10;
    if (w.startsWith(t)) best = Math.max(best, t.length >= 2 ? 8 : 5);
    else if (ix.abrev.has(w) && w.length >= 2 && t.startsWith(w)) best = Math.max(best, 7);   // "HIGIENIZA" -> "HIG"
    else if (t.length >= 3 && w.includes(t)) best = Math.max(best, 3);                         // no meio da palavra: "GEL" -> ASSEPTGEL
  }
  if (best < 7 && t.length >= 3) { // sinônimos / abreviação do dicionário
    for (const [w, gs] of MAPA_BUSCA) if (w.length >= 2 && (w.startsWith(t) || (t.startsWith(w) && w.length >= 3)))
      for (const g of gs) if (ix.grupos.has(g)) { best = Math.max(best, 6); break; }
  }
  if (!best && t.length >= 4) { // erro de digitação: 1 letra (até 7 letras), 2 letras (8 ou mais)
    const max = t.length >= 8 ? 2 : 1;
    for (const w of ix.pal) if (w.length >= 3) {
      if (distDL(t, w, max) <= max) { best = 7; break; }                       // palavra inteira com erro: "DETERGEMTE"
      if (distDL(t, w.slice(0, t.length), max) <= max) best = Math.max(best, 4); // começo da palavra com erro
    }
  } else if (best && best < 7 && t.length >= 5) { // achou só por abreviação: se tiver a palavra inteira com erro, ela vem antes
    const max = t.length >= 8 ? 2 : 1;
    for (const w of ix.pal) if (w.length >= 5 && distDL(t, w, max) <= max) { best = 7; break; }
  }
  return best;
}
// lista: itens; txt: (item) -> texto pesquisável; cod: (item) -> código. Devolve em ordem de relevância.
function buscaInteligente(lista, termos, txt, cod) {
  if (!termos.length) return lista;
  const out = [];
  for (const it of lista) {
    if (!it._ix) it._ix = indiceBusca(txt(it));
    let soma = 0, ok = true;
    for (const t of termos) {
      let n = /^\d+$/.test(t) && String(cod(it) || '').startsWith(t) ? 12 : notaTermo(t, it._ix);
      if (!n) { ok = false; break; }
      soma += n;
    }
    const p0 = it._ix.pal[0] || '';   // bônus: o item COMEÇA com a palavra (ou com a abreviação dela)
    if (ok) out.push([soma + (p0.startsWith(termos[0]) || (it._ix.abrev.has(p0) && termos[0].startsWith(p0)) ? 2 : 0), it]);
  }
  return out.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

async function carregarProdutos() {
  if (PRODUTOS.length) return;
  try {
    PRODUTOS = await (await fetch('/data/produtos.json')).json();
    PRODUTOS.forEach((p) => (p.n = norm(p.c + ' ' + p.d)));
    LINHAS = [...new Set(PRODUTOS.flatMap((p) => p.l))].sort();
    PECAS = await (await fetch('/data/pecas.json')).json();
    PECAS.forEach((p) => (p.n = norm((p.sc ? '' : p.c) + ' ' + p.d + ' ' + p.f))); // sc = peça sem código no Sankhya (entra só com o nome)
    FORNECEDORES = [...new Set(PECAS.map((p) => p.f))];
  } catch { toast('Não consegui carregar a lista de produtos.', 'erro'); }
}
async function carregarCarteiras() {
  if (CARTEIRAS) return;
  try { CARTEIRAS = await api('carteira', { token }); } catch { CARTEIRAS = {}; }
}
function carteiraDe(nome) {
  if (!CARTEIRAS || !nome) return [];
  const n = norm(nome);
  const k = Object.keys(CARTEIRAS).find((x) => x === n || x.startsWith(n) || n.startsWith(x));
  return k ? CARTEIRAS[k] : [];
}
// GM lançando no código de outro técnico: a carteira de clientes e os avisos passam a ser os do técnico escolhido
let TECS_GM = [];
const gmParaOutro = () => !MODO_EQUIPE && ehGM() && !!form && +form.para_tecnico_id > 0;
const nomeTecnicoAtual = () => (MODO_EQUIPE ? (tecnicos.find((t) => t.id == form?.tecnico_id) || {}).nome : gmParaOutro() ? (TECS_GM.find((t) => t.id == form.para_tecnico_id) || {}).nome : eu?.nome);

async function sair(manual) {
  if (manual) avisarAppSaiu();
  if (token && !MODO_EQUIPE) await desligarAppPush((c, o = {}) => api(c, { ...o, token }));
  guardar(CH_TOKEN, null); guardar(CH_TOKEN + '_user', null); token = null; eu = null;
  if (MODO_EQUIPE) location.href = '/painel.html'; else telaLogin();
}
function tratarErro(e) {
  if (e.status === 401 && token) { toast('Sua sessão expirou. Entre de novo.', 'erro'); sair(); return; }
  toast(e.message, 'erro');
}

// itens do menu / cabeçalho
const ITENS = () => MODO_EQUIPE
  ? [{ id: 'nova', rot: 'Nova solicitação' }, { id: 'painel', rot: 'Voltar ao painel' }, { id: 'sair', rot: 'Sair', soMenu: true }]
  : [{ id: 'inicio', rot: 'Início' }, { id: 'nova', rot: 'Nova solicitação' }, { id: 'lista', rot: 'Minhas solicitações' }, ...(ehGM() ? [] : [{ id: 'adiant', rot: 'Adiantamento Onfly' }]), { id: 'pin', rot: 'Trocar senha', soMenu: true }, { id: 'sair', rot: 'Sair', soMenu: true }];
const ehGM = () => !!(eu && eu.papel === 'GM'); // GM não pede adiantamento
function ir(id) {
  if (id === '__inicio' || id === 'inicio') return MODO_EQUIPE ? novaSolicitacao(false) : telaInicio();
  if (id === 'nova') return novaSolicitacao(!!ler(chRasc()));
  if (id === 'lista') { if ($('#minhas')) return rolarPara($('#minhas')); telaInicio().then(() => rolarPara($('#minhas'))); return; }
  if (id === 'pin') return trocarPin();
  if (id === 'historico') return meuHistorico();
  if (id === 'adiant') return telaAdiantTec();
  if (id === 'painel') return (location.href = '/painel.html');
  if (id === 'sair') return sair(true);
}
function montarCab(ativo, fixo) {
  const usuario = !eu || !token ? null : MODO_EQUIPE
    ? { nome: eu.nome, papel: { admin: 'Administrador', equipe: 'Equipe Institucional', diretor: 'Diretoria' }[eu.papel] || '', acoes: [{ id: 'painel', rot: 'Voltar ao painel' }, { id: 'sair', rot: 'Sair' }] }
    : { nome: eu.nome, papel: eu.papel === 'GM' ? 'GM' : 'Técnico', acoes: [{ id: 'historico', rot: 'Meu histórico' }, { id: 'pin', rot: 'Trocar minha senha' }, { id: 'sair', rot: 'Sair' }] };
  return cabecalhoHTML({ titulo: 'Solicitações', sub: MODO_EQUIPE ? 'Lançamento pela equipe Institucional' : 'Área do técnico', itens: ITENS(), ativo, fixo, usuario });
}
function finalizar(ativo) {
  ligarCabecalho(app, ITENS(), ir);
  $$('.rodape [data-m]', app).forEach((b) => (b.onclick = () => ir(b.dataset.m)));
  revelar(app); contar(app);
  window.scrollTo(0, 0);
}

// ---------------- login ----------------
function telaLogin() {
  if (MODO_EQUIPE) { location.href = '/painel.html'; return; }
  app.innerHTML = `
  <section class="hero" id="hero">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    <header class="cab"><div class="shell in-cab">
      <span class="marca"><img src="${LOGO}" alt="Start"><span>Amostras<small>Área do técnico</small></span></span>
      <div class="dir-cab"><div class="chip-vidro"><span class="r">Horário</span><b class="hora tab">--:--</b><span class="sep">•</span><b class="data">—</b></div>
</div>
    </div></header>
    <div class="shell conteudo">
      <div class="esq">
        <span class="sobr" data-r style="--d:200ms">Start Química · Comercial Institucional</span>
        <h1 class="titulo-hero rev">${linhas(['Amostras para', 'seus testes,', '<em>sem complicação</em>'], 250)}</h1>
        <p class="texto-hero" data-r style="--d:650ms">Peça amostras e peças para testes e prospecções nos seus clientes e acompanhe a aprovação, o lançamento e o envio, tudo pelo celular.</p>
      </div>
      <div class="dir">
        <form class="cartao-login" id="f-login" data-r style="--y:16px;--s:.96;--d:400ms">
          <span class="sobr">Acesso do técnico</span>
          <h2>Bem-vindo!</h2>
          <p class="intro">Escolha o seu nome na lista e digite a mesma senha que você já usa no painel de monitorados.</p>
          <label for="tec-login">Seu nome</label>
          <select id="tec-login" required><option value="">Carregando a lista…</option></select>
          <label for="pin">Senha</label>
          <div class="campo-senha"><input id="pin" type="password" autocomplete="current-password" placeholder="Digite sua senha" autocapitalize="none" autocorrect="off" spellcheck="false" required><button type="button" class="mostrar">Mostrar</button></div>
          ${pilula('Entrar', { tipo: 'submit', cls: 'escura cheia btn' })}
          <div class="rodape-l"><span>Seu nome não aparece ou esqueceu a senha? Fale com a equipe Institucional.</span></div>
        </form>
        <div class="acesso-equipe" id="acesso-equipe" data-r style="--y:12px;--d:600ms">
          <button type="button" class="acesso-painel" id="abrir-equipe" aria-expanded="false"><span><small>Não é técnico?</small><b>Equipe Institucional e diretoria</b></span><span class="bola">${ICONES.diag}</span></button>
          <form class="cartao-login equipe oculto" id="f-equipe">
            <span class="sobr" id="eq-sobr">Equipe Institucional e diretoria</span>
            <h2 id="eq-tit">Bem-vindo!</h2>
            <p class="intro" id="eq-intro">Entre com seu login e sua senha para acessar o painel. Diretoria: o mesmo login e senha do Monitorados.</p>
            <div id="eq-login-campo"><label for="l-login">Login</label><input type="text" id="l-login" autocapitalize="none" autocomplete="username" placeholder="seu.login" required></div>
            <label for="l-senha">Senha</label><div class="campo-senha"><input type="password" id="l-senha" autocomplete="current-password" placeholder="Digite sua senha" required><button type="button" class="mostrar">Mostrar</button></div>
            ${pilula('Entrar no painel', { tipo: 'submit', cls: 'escura cheia btn', id: 'eq-entrar' })}
            <div class="rodape-l"><button type="button" class="link-sub" id="voltar-tec" style="padding:0">Sou técnico: voltar para o acesso do técnico</button></div>
          </form>
        </div>
      </div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Equipe Institucional</span><span class="selo-start">START</span><span>Start Química</span></div>
  </section>`;
  ligarMostrarSenha(app); atualizarRelogio(); revelar(app); iniciarBrilho($('#hero'));
  // troca de bloco: ou aparece o acesso do técnico, ou o da equipe — nunca os dois
  const mostrarEquipe = (sim) => {
    $('#f-login').classList.toggle('oculto', sim); $('#abrir-equipe').classList.toggle('oculto', sim);
    $('#f-equipe').classList.toggle('oculto', !sim);
    const box = $('#acesso-equipe'); box.classList.add('in'); box.classList.toggle('so-equipe', sim);
    const sub = $('.cab .marca small'); if (sub) sub.textContent = sim ? 'Equipe e diretoria' : 'Área do técnico';
    if (sim) setTimeout(() => $('#l-login').focus(), 100); else $('#tec-login').focus();
    if (innerWidth < 1024) rolarPara(sim ? $('#f-equipe') : $('#f-login'));
  };
  $('#abrir-equipe').onclick = () => mostrarEquipe(true);
  $('#voltar-tec').onclick = () => mostrarEquipe(false);
  if (location.hash) history.replaceState(null, '', '/');
  $('#f-equipe').onsubmit = async (e) => {
    e.preventDefault();
    const b = $('button[type=submit]', e.target); b.disabled = true;
    try {
      // equipe e diretoria no mesmo formulário (diretoria: login e senha do Monitorados)
      const r = await api('login/painel', { metodo: 'POST', corpo: { login: $('#l-login').value, senha: $('#l-senha').value } });
      guardar('tok_painel', r.token); guardar('tok_painel_user', r.usuario); location.href = '/painel.html';
    } catch (er) { toast(er.message, 'erro'); b.disabled = false; }
  };
  api('tecnicos-login').then((lista) => {
    const sel = $('#tec-login');
    sel.innerHTML = lista.length
      ? '<option value="">Selecione o seu nome</option>' + lista.map((t) => `<option value="${t.id}">${esc(t.nome)}${t.papel === "GM" ? " (GM)" : ""}</option>`).join('')
      : '<option value="">Nenhum técnico liberado ainda</option>';
    const ultimo = ler('ultimo_tec'); if (ultimo && lista.some((t) => t.id == ultimo)) sel.value = ultimo;
    escolhaComBusca(sel, { busca: 'Digite seu nome…' });
    sel.addEventListener('change', () => $('#pin').focus());
  }).catch(() => { $('#tec-login').innerHTML = '<option value="">Não consegui carregar a lista</option>'; });
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('#tec-login').value;
    if (!id) { toast('Selecione o seu nome na lista.', 'erro'); return; }
    const b = $('button[type=submit]', e.target); b.disabled = true;
    try {
      const r = await api('login/tecnico', { metodo: 'POST', corpo: { id, senha: $('#pin').value } });
      token = r.token; eu = r.usuario;
      guardar(CH_TOKEN, token); guardar(CH_TOKEN + '_user', eu); guardar('ultimo_tec', id);
      telaInicio();
    } catch (err) { toast(err.message, 'erro'); b.disabled = false; }
  };
}

// ---------------- início ----------------
const DICAS = [
  { cap: 'Como pedir', tt: 'Um bloco para cada cliente.' },
  { cap: 'Itens de 5L', tt: 'Peça por unidade ou caixa.' },
  { cap: 'Acompanhe', tt: 'Cada etapa aparece aqui.' },
];
async function telaInicio() {
  const rasc = ler(chRasc());
  const primeiro = eu && eu.nome ? eu.nome.split(' ')[0] : '';
  const nomeBonito = primeiro.charAt(0) + primeiro.slice(1).toLowerCase();
  app.innerHTML = `
  <section class="hero" id="hero" style="--alt-hero:92lvh">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    ${montarCab('inicio')}
    <div class="shell conteudo">
      <div class="esq">
        <span class="sobr" data-r style="--d:200ms">Área do técnico${eu.cod ? ' · ' + eu.cod : ''}</span>
        ${ehGM() ? `<h1 class="titulo-hero rev">${linhas([`Olá, ${esc(nomeBonito)}.`, 'O que vamos', '<em>testar hoje?</em>'], 250)}</h1>
        <p class="texto-hero" data-r style="--d:650ms" id="resumo-txt">Carregando suas solicitações…</p>
        <div class="acoes" data-r style="--d:750ms;margin-top:0">
          ${pilula('Nova solicitação', { id: 'nova', cls: 'escura' })}
          <button class="pilula contorno" id="ver-lista">Minhas solicitações em andamento</button>
          <button class="pilula contorno" id="meu-hist-topo">Meu histórico</button>
        </div>` : `<h1 class="titulo-hero rev">${linhas([`Olá, ${esc(nomeBonito)}.`, 'O que você', '<em>precisa hoje?</em>'], 250)}</h1>
        <div id="aviso-ad"></div>
        ${avisoTanqueHTML()}
        <div class="portas" data-r style="--d:650ms">
          <button class="porta" id="nova"><span class="ic">${ICONE_TIPO.amostra}</span><span class="tx"><b>Amostras e materiais</b><small>Amostras, peças, banners, EPI, camisetas e ferramentas</small></span><span class="seta">${ICONES.seta}</span></button>
          <button class="porta ad" id="ir-adiant"><span class="ic">${ICONE_ADIANT}</span><span class="tx"><b>Adiantamento Onfly</b><small id="porta-ad-sub">RDV e combustível da semana</small></span><span class="seta">${ICONES.seta}</span></button>
        </div>
        <div class="acoes" data-r style="--d:750ms;margin-top:1rem">
          <button class="pilula contorno peq" id="ver-lista">Minhas solicitações em andamento</button>
          <button class="pilula contorno peq" id="meu-hist-topo">Meu histórico</button>
        </div>
        <div id="cartao-app"></div>`}
        ${rasc ? `<div class="aviso" data-r style="--d:850ms;max-width:30rem">Você tem uma solicitação não enviada. <button class="link-sub" id="continuar">Continuar preenchendo</button> <button class="link-sub descartar" id="descartar">Excluir</button></div>` : ''}
      </div>
      <div class="dir">
        <div class="resumo-hero" id="resumo" data-r style="--y:16px;--s:.97;--d:400ms"><div class="rh-cab"><span>Suas solicitações</span></div><ul class="rh-lista"><li class="vazio">Carregando…</li></ul></div>
      </div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Equipe Institucional</span><span class="selo-start">START</span><span style="display:inline-flex;gap:.5rem;align-items:center">Role para ver ${ICONES.baixo}</span></div>
  </section>

  <section class="shell secao cola" style="padding-top:2.5rem"><div class="painel-num" data-r style="--y:40px;--s:.99">
    <span class="sobr claro">Seus números</span>
    <h2 class="rev">${linhas(['Tudo o que você pediu,', 'em um só lugar.'], 120)}</h2>
    <ul class="nums" id="nums"></ul>
  </div></section>

  <section class="shell secao" id="minhas">
    <div class="cab-secao"><div><span class="sobr" data-r>Acompanhamento</span><h2 class="h2 rev">${linhas(['Minhas solicitações'], 120)}</h2></div>
      <div class="acoes" style="margin-top:0"><button class="pilula contorno peq" id="meu-hist">Meu histórico</button><button class="pilula contorno peq" id="trocar-pin">Trocar senha</button></div></div>
    <ul class="linhas" id="lista"><li class="vazio">Carregando…</li></ul>
  </section>

  ${rodapeHTML({ titulo: linhas(['Precisa de amostras?', 'Faça um pedido agora.'], 0, 100), botao: pilula('Nova solicitação', { id: 'nova2', cls: 'clara', seta: 'diag' }),
    colunas: [{ t: 'Pedidos', l: [{ id: 'nova', rot: 'Nova solicitação' }, { id: 'lista', rot: 'Minhas solicitações' }, { id: 'historico', rot: 'Meu histórico' }] }, { t: 'Conta', l: [{ id: 'pin', rot: 'Trocar senha' }, { id: 'sair', rot: 'Sair' }] }, { t: 'Ajuda', l: [{ id: 'inicio', rot: 'Como funciona' }] }] })}`;
  finalizar('inicio'); iniciarBrilho($('#hero'));
  $('#nova').onclick = () => novaSolicitacao(false);
  $('#nova2').onclick = () => novaSolicitacao(false);
  $('#ver-lista').onclick = () => rolarPara($('#minhas'));
  $('#trocar-pin').onclick = trocarPin;
  $('#meu-hist').onclick = meuHistorico;
  $('#meu-hist-topo').onclick = meuHistorico;
  if (!ehGM()) { $('#ir-adiant').onclick = () => telaAdiantTec(); avisoAdiantInicio(); }
  montarCartaoApp($('#cartao-app'), (c, o = {}) => api(c, { ...o, token }));
  ligarApp((c, o = {}) => api(c, { ...o, token }), eu && eu.nome);
  // tocou numa notificação: abre a tela certa
  const q = new URLSearchParams(location.search), irPara = q.get('ir');
  if (irPara) {
    history.replaceState(null, '', '/');
    if (irPara === 'adiant' && !ehGM()) return telaAdiantTec();
    if (irPara === 'pedido' && +q.get('id')) return verSolicitacao(+q.get('id'));
    if (irPara === 'supervisor') return abrirPainelSupervisor();
  }
  if (rasc) $('#continuar').onclick = () => novaSolicitacao(true);
  if (rasc) $('#descartar').onclick = descartarRascunho;
  try {
    minhas = await api('solicitacoes', { token });
    const n = (f) => minhas.filter(f).length;
    const and = n((s) => !['concluido', 'recusado', 'cancelado'].includes(s.status));
    desenharResumoTec();
    if ($('#resumo-txt')) $('#resumo-txt').textContent = and ? `Você tem ${and} solicitaç${and === 1 ? 'ão' : 'ões'} em andamento. Peça novas amostras ou acompanhe as etapas abaixo.` : 'Peça amostras e peças para seus testes e prospecções. A diretoria aprova e a equipe envia.';
    $('#nums').innerHTML = [
      [n((s) => ['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status)), 'Em preparação', 'amarelo'],
      [n((s) => ['aprovado', 'confirmado', 'carregamento'].includes(s.status)), 'Aprovadas, a caminho', ''],
      [n((s) => s.status === 'concluido'), 'Entregues', ''],
      [minhas.length, 'Solicitações no total', ''],
    ].map(([v, r, c], i) => `<li data-r style="--y:20px;--d:${i * 90}ms"><div class="n tab ${c}" data-contar="${v}">0</div><div class="r">${r}</div></li>`).join('');
    $('#lista').innerHTML = minhas.length ? minhas.map(linhaSol).join('') : '<li class="vazio">Você ainda não fez nenhuma solicitação por aqui. Toque em <b>Nova solicitação</b> para começar.</li>';
    $$('#lista .item-sol').forEach((el) => (el.onclick = () => verSolicitacao(el.dataset.id)));
    revelar(app); contar(app);
  } catch (e) { tratarErro(e); }
}
function ligarCarrossel() {
  let i = 0; const its = $$('#carrossel .item'), pts = $$('#carrossel .pontos span');
  const mover = (p) => {
    const ant = i; i = (i + p + its.length) % its.length;
    its.forEach((el, k) => { el.classList.remove('fora', 'antes'); if (k === ant) el.classList.add('fora'); else if (k !== i) el.classList.add('antes'); });
    pts.forEach((el, k) => el.classList.toggle('at', k === i));
  };
  $('#carrossel').onclick = (e) => { const b = e.target.closest('[data-p]'); mover(b ? Number(b.dataset.p) : 1); };
}
// resumo no topo: contadores e as últimas solicitações com a etapa de cada uma
function desenharResumoTec() {
  const box = $('#resumo'); if (!box) return;
  const n = (f) => minhas.filter(f).length;
  const ativas = minhas.filter((s) => !['concluido', 'recusado', 'cancelado'].includes(s.status));
  const cont = [['Em preparação', n((s) => ['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status))], ['Aprovadas, a caminho', n((s) => ['aprovado', 'confirmado', 'carregamento'].includes(s.status))], ['Entregues', n((s) => s.status === 'concluido')]];
  const confirmar_ = minhas.filter((s) => partesDe(s).some((p) => s['st_' + p] === 'carregamento') && !['recusado', 'cancelado'].includes(s.status));
  const lista = (ativas.length ? ativas : minhas).slice(0, 4);
  box.innerHTML = `
    <div class="rh-cont tres">${cont.map(([r, v]) => `<div class="rh-n"><b class="tab">${v}</b><span>${r}</span></div>`).join('')}</div>
    ${(() => { const fb = minhas.filter((s) => s.fb_faltam > 0 && s.tipo === 'amostra' && (s.st_cif === 'entregue' || s.st_folder === 'entregue')); return fb.length ? `<button type="button" class="aviso-fb" data-fb-ir="${fb[0].id}"><span>⭐</span><span><b>Como foi o teste?</b> ${fb.length === 1 ? `Conte como foi o pedido #${fb[0].id}` : `${fb.length} pedidos esperando o seu feedback`}.</span></button>` : ''; })()}
    ${confirmar_.length ? `<div class="aviso-entrega">Chegou? Confirme a entrega de <b>${confirmar_.length}</b> solicitaç${confirmar_.length === 1 ? 'ão' : 'ões'}: toque nela e diga se veio tudo certo.</div>` : ''}
    <div class="rh-cab"><span>${ativas.length ? 'Em andamento' : 'Últimas solicitações'}</span>${minhas.length > 4 ? '<button type="button" class="link-sub" id="rh-todas">ver todas</button>' : ''}</div>
    <ul class="rh-lista">${lista.map((s) => `<li data-id="${s.id}"><span class="idx tab">#${s.id}</span>
      <span class="rh-t"><b>${esc(ROT_TIPO(s.tipo))}</b><small>${s.tipo === 'material' || s.tipo === 'ferramenta' ? 'Para você' : esc((s.clientes || '').slice(0, 42))}</small></span>${badge(s.status)}</li>`).join('')
      || '<li class="vazio">Você ainda não fez nenhuma solicitação. Toque em <b>Nova solicitação</b> para começar.</li>'}</ul>`;
  $$('.rh-lista li[data-id]', box).forEach((li) => (li.onclick = () => verSolicitacao(+li.dataset.id)));
  const fbIr = $('[data-fb-ir]', box); if (fbIr) fbIr.onclick = () => verSolicitacao(+fbIr.dataset.fbIr);
  const t = $('#rh-todas', box); if (t) t.onclick = () => rolarPara($('#minhas'));
}
function linhaSol(s, k) {
  return `<li data-r style="--y:24px;--d:${Math.min(k, 8) * 80}ms"><div class="item-sol" data-id="${s.id}">
    <span class="idx tab">#${s.id}</span>
    <div class="corpo"><div class="tit">${s.tipo === 'material' ? "EPI's e camisetas para você" : s.tipo === 'ferramenta' ? 'Ferramentas para você' : esc(s.clientes || '')}</div>
      <div class="meta"><span class="so-cel">#${s.id}</span><span><b>${ROT_TIPO(s.tipo)}</b></span><span>Itens <b>${s.n_itens}</b></span>${s.tipo === 'material' || s.tipo === 'ferramenta' || !s.primeira_data_teste ? '' : `<span>Data <b>${fmtData(s.primeira_data_teste)}</b></span>`}<span>Pedido <b>${fmtData(s.criado_em)}</b></span>${s.lancado_por ? `<span class="tag-lanc">Lançado por ${esc(s.lancado_por)}</span>` : ''}</div>
      ${passosHTML(s)}${s.fb_faltam > 0 && s.tipo === 'amostra' && (s.st_cif === 'entregue' || s.st_folder === 'entregue') ? '<div class="meta"><span class="tag-fb">⭐ Conte como foi o teste</span></div>' : ''}</div>
    <div class="lado">${badge(s.status)}</div>
    <span class="bola-seta">${ICONES.diag}</span>
  </div></li>`;
}
// espelho do orçamento: o técnico confere o que a equipe lançou e pode contestar até a aprovação
// nota fiscal do pedido (o robô anexa quando o pedido é faturado)
function notaFiscalTecHTML(s) {
  const lista = (s.anexos || []).filter((x) => x.tipo === 'nota_fiscal');
  if (!lista.length) return '';
  return `<span class="rot-campo" style="margin-top:1.5rem">Nota fiscal</span>
    <div class="espelho-box">${lista.map((x) => `<div class="esp-item"><span class="esp-ic">NF</span><span class="esp-nm"><b>${esc(x.nome)}</b><small>Faturado · ${fmtDataHora(x.criado_em)}</small></span><button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver</button></div>`).join('')}</div>`;
}
function espelhoTecHTML(s) {
  const lista = (s.anexos || []).filter((x) => x.tipo === 'espelho');
  if (!s.st_cif) return '';
  const podeContestar = lista.length && ['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status);
  const ct = s.contestacao;
  return `<span class="rot-campo" style="margin-top:1.5rem">Espelho do orçamento (CX)</span>
    <div class="espelho-box">
      ${lista.length ? `<div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(lista[0].nome)}</b><small>Lançado pela equipe · ${fmtDataHora(lista[0].criado_em)}</small></span>${verPdfHTML(lista[0])}</div>`
        : '<p class="sub" style="margin:0">A equipe ainda não lançou o espelho. Quando lançar, ele aparece aqui para você conferir.</p>'}
      ${ct ? `<div class="aviso" style="margin-top:.75rem"><b>Você contestou:</b> ${esc(ct.texto)}<br><span class="sub">${fmtDataHora(ct.quando)} · a equipe foi avisada</span></div>` : ''}
      ${podeContestar ? `<div class="acoes" style="margin-top:.75rem"><button class="pilula contorno peq" id="contestar">${ct ? 'Contestar de novo' : 'Algo errado? Contestar o espelho'}</button></div>` : ''}
      <div id="esp-visor"></div>
    </div>`;
}
// adesivo: o técnico vê o modelo que foi para a aprovação
function modeloTecHTML(s) {
  if (!s.arte) return '';
  const m = (s.anexos || []).filter((x) => x.tipo === 'modelo')[0];
  return `<span class="rot-campo" style="margin-top:1.5rem">Modelo do adesivo</span>
    <div class="espelho-box">${m ? `<div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(m.nome)}</b><small>${esc(TXT_ARTE[s.arte] || '')}</small></span>${verPdfHTML(m)}</div>`
      : `<p class="sub" style="margin:0">${s.arte === 'sala' ? 'O adesivo já estava na sala.' : 'A equipe ainda vai anexar o modelo. Quando anexar, ele aparece aqui para você conferir.'}</p>`}</div>`;
}
function ligarEspelhoTec(s, raiz) {
  $$('[data-ver-esp]', raiz).forEach((v) => (v.onclick = () => abrirVisorPdf(+v.dataset.verEsp, v.dataset.nome, token)));
  const c = $('#contestar', raiz);
  if (c) c.onclick = async () => {
    const texto = await pedirNaTela({ titulo: 'Contestar o espelho', texto: 'Conte o que está diferente do que você pediu. A equipe e a diretoria veem o aviso no pedido.', rotulo: 'O que está errado?', longo: true, ok: 'Enviar' });
    if (texto == null) return;
    try { await api(`solicitacoes/${s.id}/acao`, { metodo: 'POST', token, corpo: { acao: 'contestar', obs: texto } }); toast('Contestação enviada para a equipe.', 'ok'); verSolicitacao(s.id); }
    catch (e) { tratarErro(e); }
  };
}
// o técnico confirma a entrega de cada parte (CIF / Folder) e conta se faltou algo ou veio errado
function entregaHTML(s) {
  const ps = partesDe(s); if (!ps.length || ['recusado', 'cancelado'].includes(s.status)) return '';
  const blocos = ps.map((p) => {
    const et = s['st_' + p], ent = s['entrega_' + p], rot = ps.length > 1 ? `a parte <b>${ROT_PARTE[p]}</b>` : 'o pedido';
    if (et === 'carregamento') return `<div class="entrega-box" data-ent="${p}">
      <b>${ps.length > 1 ? ROT_PARTE[p] + ': chegou?' : 'Chegou?'}</b><span class="sub">Quando receber ${rot}, confirme aqui.</span>
      <div class="acoes" style="margin-top:.6rem"><button class="pilula verde peq" data-ok>Recebi tudo certo</button><button class="pilula contorno peq" data-prob>Teve problema</button></div>
      <div class="ent-prob oculto"><label>O que faltou? (opcional)</label><input type="text" data-faltou placeholder="Ex.: 1 bombona de SH 2000">
        <label>Veio algo errado? (erro da equipe, opcional)</label><input type="text" data-errado placeholder="Ex.: veio 6x2L em vez de 4x5L">
        <label>Observação (opcional)</label><input type="text" data-obs placeholder="Ex.: caixa chegou amassada">
        <div class="acoes"><button class="pilula escura peq" data-enviar>Enviar para a equipe</button></div></div></div>`;
    if (et === 'entregue' && ent) return `<div class="${ent.completo ? 'ok-entrega' : 'aviso'}"><b>${ps.length > 1 ? ROT_PARTE[p] + ': ' : ''}${ent.completo ? 'entrega confirmada, veio tudo certo.' : 'entrega confirmada com problema.'}</b>
      ${ent.faltou ? `<br>Faltou: ${esc(ent.faltou)}` : ''}${ent.errado ? `<br>Veio errado: ${esc(ent.errado)}` : ''}${ent.obs ? `<br>${esc(ent.obs)}` : ''}</div>`;
    return '';
  }).filter(Boolean);
  return blocos.length ? `<span class="rot-campo" style="margin-top:1.5rem">Entrega</span><div class="entregas">${blocos.join('')}</div>` : '';
}
function ligarEntrega(s, raiz) {
  $$('[data-ent]', raiz).forEach((box) => {
    const parte = box.dataset.ent;
    const enviar = async (corpo) => {
      try { await api(`solicitacoes/${s.id}/acao`, { metodo: 'POST', token, corpo: { acao: 'entregar', parte, ...corpo } }); toast('Obrigado! A equipe foi avisada.', 'ok'); fecharModal(); telaInicio(); }
      catch (e) { tratarErro(e); }
    };
    $('[data-ok]', box).onclick = async () => { if (await confirmar('Confirmar que você recebeu tudo certo?', { titulo: 'Confirmar entrega', ok: 'Recebi tudo' })) enviar({ completo: true }); };
    $('[data-prob]', box).onclick = () => { $('.ent-prob', box).classList.remove('oculto'); $('[data-faltou]', box).focus(); };
    $('[data-enviar]', box).onclick = () => {
      const faltou = $('[data-faltou]', box).value.trim(), errado = $('[data-errado]', box).value.trim(), obs = $('[data-obs]', box).value.trim();
      if (!faltou && !errado && !obs) return toast('Conte o que faltou ou veio errado.', 'erro');
      enviar({ completo: false, faltou, errado, obs });
    };
  });
}
// feedback do teste: depois da entrega de amostras, o técnico conta como o produto foi no cliente (brinde não tem)
const FB_FIN = ['teste', 'prospeccao', 'demonstracao', 'reposicao'];
const podeFeedback = (s) => s.tipo === 'amostra' && (s.st_cif === 'entregue' || s.st_folder === 'entregue');
const estrelas = (n) => '★'.repeat(n) + `<span class="apag">${'★'.repeat(5 - n)}</span>`;
function feedbackHTML(s) {
  if (!podeFeedback(s)) return '';
  const cls = s.clientes.filter((c) => FB_FIN.includes(c.finalidade));
  if (!cls.length) return '';
  const falta = cls.some((c) => !c.feedback);
  return `<span class="rot-campo" style="margin-top:1.5rem">Como foi o teste?</span>
    ${falta ? '<div class="nota-fb">Seu pedido foi entregue. Conte como o produto se saiu no cliente: leva 1 minuto.</div>' : ''}
    ${cls.map((c) => c.feedback ? `<div class="fb-box feito"><div class="fb-cab"><b>${esc(c.nome_cliente)}</b><span class="fb-res ${c.feedback.resultado}">${c.feedback.resultado === 'aprovado' ? '✓ Aprovado' : '✕ Não aprovado'}</span></div>
        <div class="fb-est">${estrelas(c.feedback.nota)}</div>${c.feedback.comentario ? `<p class="sub" style="margin:.35rem 0 0">${esc(c.feedback.comentario)}</p>` : ''}
        <button type="button" class="link-sub" data-fb-edit="${c.id}" style="padding:0;margin-top:.4rem">Alterar</button></div>`
      : fbFormHTML(c)).join('')}`;
}
function fbFormHTML(c, fb = {}) {
  return `<div class="fb-box" data-fb="${c.id}"><div class="fb-cab"><b>${esc(c.nome_cliente)}</b><span class="sub">${c.itens.map((i) => esc(nomeLimpo(i.descricao))).slice(0, 2).join(', ')}</span></div>
    <span class="rot-mini">Desempenho do produto</span>
    <div class="fb-notas" role="radiogroup" aria-label="Nota de 1 a 5">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" class="${fb.nota >= n ? 'on' : ''}" aria-label="${n} de 5">★</button>`).join('')}</div>
    <span class="rot-mini">Resultado final</span>
    <div class="fb-res-esc"><button type="button" data-res="aprovado" class="${fb.resultado === 'aprovado' ? 'on' : ''}">✓ Aprovado</button><button type="button" data-res="reprovado" class="${fb.resultado === 'reprovado' ? 'on' : ''}">✕ Não aprovado</button></div>
    <label>Comentário (opcional)</label><textarea data-fb-com rows="3" placeholder="Ex.: cliente gostou, vai pedir 4 caixas no mês que vem">${esc(fb.comentario || '')}</textarea>
    <div class="acoes">${pilula('Enviar feedback', { cls: 'escura peq', attrs: 'data-fb-env' })}</div></div>`;
}
function ligarFeedback(s, raiz) {
  $$('[data-fb-edit]', raiz).forEach((b) => (b.onclick = () => {
    const c = s.clientes.find((x) => x.id === +b.dataset.fbEdit);
    const box = b.closest('.fb-box'); box.outerHTML = fbFormHTML(c, c.feedback); ligarFeedback(s, raiz);
  }));
  $$('[data-fb]', raiz).forEach((box) => {
    if (box._ligado) return; box._ligado = true;
    const c = s.clientes.find((x) => x.id === +box.dataset.fb);
    const st = { nota: (c.feedback || {}).nota || 0, resultado: (c.feedback || {}).resultado || '' };
    $$('[data-n]', box).forEach((b) => (b.onclick = () => { st.nota = +b.dataset.n; $$('[data-n]', box).forEach((x) => x.classList.toggle('on', +x.dataset.n <= st.nota)); }));
    $$('[data-res]', box).forEach((b) => (b.onclick = () => { st.resultado = b.dataset.res; $$('[data-res]', box).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('[data-fb-env]', box).onclick = async (e) => {
      if (!st.nota) return toast('Dê uma nota de 1 a 5 para o desempenho.', 'erro');
      if (!st.resultado) return toast('Diga se o produto foi aprovado ou não.', 'erro');
      const bt = e.currentTarget; bt.disabled = true;
      try { await api(`solicitacoes/${s.id}/feedback`, { metodo: 'POST', token, corpo: { cliente_id: c.id, nota: st.nota, resultado: st.resultado, comentario: $('[data-fb-com]', box).value.trim() } });
        toast('Obrigado pelo feedback!', 'ok'); verSolicitacao(s.id); if ($('#lista')) telaInicio(); }
      catch (er) { tratarErro(er); bt.disabled = false; }
    };
  });
}
// abre na hora (com esqueleto) e completa no lugar; vários toques seguidos não abrem várias janelas
let verPedido = 0;
async function verSolicitacao(id) {
  id = +id; const meu = ++verPedido;
  const m = $('#modal');
  if (!m || +m.dataset.sol !== id) { abrirModal(`Solicitação #${id}`, ESQUELETO); $('#modal').dataset.sol = id; }
  try {
    const s = await api('solicitacoes/' + id, { token });
    const ag = $('#modal'); if (meu !== verPedido || !ag || +ag.dataset.sol !== id) return;
    const corpo = colocarNoModal(s.id, `Solicitação #${s.id}`, `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">${badge(s.status)}<span class="sub">Feita em ${fmtDataHora(s.criado_em)}${s.lancado_por ? ` · lançada por <b>${esc(s.lancado_por)}</b>` : ''}</span></div>
      ${passosHTML(s)}
      ${s.status === 'recusado' ? `<div class="aviso" style="margin-top:1rem"><b>Motivo da recusa:</b> ${esc(s.motivo_recusa)}</div>` : ''}
      ${s.aprovado_por || s.responsavel_nome || s.data_necessaria ? `<div class="grade">
        ${s.aprovado_por ? `<div class="campo"><div class="rot">Aprovado por</div><div class="val">${esc(s.aprovado_por)}</div></div>` : ''}
        ${s.responsavel_nome ? `<div class="campo"><div class="rot">Quem está cuidando</div><div class="val">${esc(s.responsavel_nome)}</div></div>` : ''}
        ${s.data_necessaria ? `<div class="campo"><div class="rot">Receber até</div><div class="val">${fmtData(s.data_necessaria)}</div></div>` : ''}
      </div>` : '<div style="height:1rem"></div>'}
      ${s.clientes.map(blocoCliente).join('')}
      ${s.observacao ? `<p class="sub" style="margin-top:.75rem"><b>Observação:</b> ${esc(s.observacao)}</p>` : ''}
      ${espelhoTecHTML(s)}${notaFiscalTecHTML(s)}${modeloTecHTML(s)}
      ${entregaHTML(s)}
      ${feedbackHTML(s)}
      <span class="rot-campo" style="margin-top:1.5rem">Andamento</span>
      ${historicoHTML(s.historico)}
      <div class="acoes">
        ${pilula('Repetir este pedido', { id: 'repetir', cls: 'escura' })}
        ${['aguardando_lancamento', 'aguardando_aprovacao'].includes(s.status) ? '<button class="pilula vermelha peq" id="cancelar">Cancelar solicitação</button>' : ''}
      </div>`, ROT_TIPO(s.tipo));
    ligarEntrega(s, corpo); ligarEspelhoTec(s, corpo); ligarFeedback(s, corpo);
    const c = $('#cancelar', corpo);
    if (c) c.onclick = async () => {
      if (!(await confirmar('Cancelar esta solicitação? A equipe deixa de preparar o envio.', { titulo: 'Cancelar solicitação', ok: 'Cancelar solicitação', perigo: true }))) return;
      try { await api(`solicitacoes/${s.id}/acao`, { metodo: 'POST', token, corpo: { acao: 'cancelar' } }); fecharModal(); toast('Solicitação cancelada.', 'ok'); telaInicio(); }
      catch (e) { tratarErro(e); }
    };
    $('#repetir', corpo).onclick = async () => {
      fecharModal(); await carregarProdutos();
      novaSolicitacao(false, {
        tipo: TIPOS[s.tipo] ? s.tipo : 'amostra', data_necessaria: '', observacao: '',
        clientes: s.clientes.map((c) => ({ cod_cliente: c.cod_cliente, nome_cliente: c.nome_cliente, cidade: c.cidade, sem_cadastro: !c.cod_cliente, finalidade: c.finalidade, data_teste: '', motivo: c.motivo,
          itens: c.itens.filter((i) => (TIPOS[s.tipo] || TIPOS.amostra).cats.includes(i.categoria || 'amostra')).map((i) => ({ categoria: i.categoria || 'amostra', detalhe: i.detalhe || '', cod_produto: i.cod_produto, descricao: i.descricao, qtd: i.qtd, unidade: i.unidade, fora_catalogo: !!i.fora_catalogo, fornecedor: i.fornecedor || '', tamanho: i.tamanho || '', modelo: i.modelo || '', emb: (PRODUTOS.find((p) => p.c === i.cod_produto) || {}).e })) })),
      });
    };
  } catch (e) { if (meu === verPedido && $('#modal .esqueleto-det')) fecharModal(); tratarErro(e); }
}
// ================= adiantamento Onfly (técnico) =================
const ICONE_ADIANT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>';
const ICONE_RELOGIO = '<svg class="rel" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
let ADM = null; // dados do adiantamento do técnico (semana, pedido atual, últimas semanas, cidades salvas)
const carregarAdm = async () => (ADM = await api('adiant/meu', { token }));
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
// cartão de aviso da tela inicial: falta enviar (amarelo; no dia do prazo ou depois, vermelho) ou devolvido para corrigir
async function avisoAdiantInicio() {
  try { await carregarAdm(); } catch (e) { return; }
  const box = $('#aviso-ad'), sub = $('#porta-ad-sub'); if (!box) return;
  const M = ADM, a = M.atual, sem = diaMes(M.semana), pz = diaMes(M.prazo);
  if (sub) sub.textContent = !a ? `Semana de ${sem} · falta enviar` : a.status === 'nao_precisa' ? `Semana de ${sem} · não vai precisar` : `Semana de ${sem} · ${ST_AD[a.status][0].replace(/^\S+/, (w) => w.toLowerCase())}${a.status === 'aprovado' ? ' ' + reais(a.valor_final) : ''}`;
  let h = '';
  if (a && a.status === 'devolvido') h = `<div class="alerta-ad">${ICONE_RELOGIO}<div class="l1"><span class="pulso"></span>Devolvido para corrigir</div><h3>Seu adiantamento da semana de ${sem} voltou para corrigir</h3><p>${esc(a.dev_obs || '')}</p><button class="bt" data-ad-ir>Corrigir agora <i>${ICONES.seta}</i></button></div>`;
  else if (!a) {
    const d = diasEntre(M.hoje, M.prazo);
    h = d > 0 ? `<div class="alerta-ad am">${ICONE_RELOGIO}<div class="l1"><span class="pulso"></span>${d === 1 ? 'Falta 1 dia' : `Faltam ${d} dias`}</div><h3>Envie seu adiantamento da semana de ${sem}</h3><p>O prazo é <b>quarta, ${pz}</b>.</p><button class="bt" data-ad-ir>Preencher agora <i>${ICONES.seta}</i></button></div>`
      : `<div class="alerta-ad">${ICONE_RELOGIO}<div class="l1"><span class="pulso"></span>${d === 0 ? 'Prazo é hoje' : 'Prazo encerrado'}</div><h3>Seu adiantamento da semana de ${sem} ainda não foi enviado</h3><p>${d === 0 ? `Envie até o fim do dia de hoje, <b>quarta ${pz}</b>. Depois disso o pedido entra como <b>fora do prazo</b>.` : `O prazo era <b>quarta, ${pz}</b>. Envie o quanto antes: o pedido entra como <b>fora do prazo</b>.`}</p><button class="bt" data-ad-ir>Preencher agora <i>${ICONES.seta}</i></button></div>`;
  }
  box.innerHTML = h;
  const b = $('[data-ad-ir]', box); if (b) b.onclick = () => telaAdiantTec();
  // supervisor: a terceira porta abre o painel do supervisor com o mesmo login
  if (M.direto && !$('#ir-sup')) {
    $('.portas').insertAdjacentHTML('beforeend', `<button class="porta sup" id="ir-sup"><span class="ic">${ICONE_EQUIPE}</span><span class="tx"><b>Painel do supervisor</b><small>Aprovar os adiantamentos da equipe e acompanhar os pedidos</small></span><span class="seta">${ICONES.seta}</span></button>`);
    $('#ir-sup').onclick = abrirPainelSupervisor;
  }
}
const ICONE_EQUIPE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.6c2.3.2 4 1.7 4.5 4.4"/></svg>';
async function abrirPainelSupervisor(e) {
  const b = e && e.currentTarget; if (b) b.disabled = true;
  try {
    const r = await api('login/supervisor', { metodo: 'POST', token, corpo: {} });
    guardar('tok_painel', r.token); guardar('tok_painel_user', r.usuario);
    location.href = '/painel.html';
  } catch (er) { if (b) b.disabled = false; tratarErro(er); }
}
async function telaAdiantTec(editar) {
  if (ehGM()) return telaInicio();
  if (!editar || !ADM) {
    app.innerHTML = `${montarCab('adiant', true)}<div class="shell ad-tec"><p class="sub" style="padding:4rem 0">Carregando…</p></div>`; finalizar('adiant');
    try { await carregarAdm(); } catch (e) { return tratarErro(e); }
  }
  const M = ADM, a = M.atual;
  const podeEditar = !a || ['enviado', 'devolvido', 'nao_precisa'].includes(a.status);
  const formAberto = podeEditar && (editar || !a || a.status === 'devolvido');
  const pz = diaMes(M.prazo), d = diasEntre(M.hoje, M.prazo);
  app.innerHTML = `${montarCab('adiant', true)}
  <div class="shell ad-tec">
    <button class="link-sub" id="ad-volta" style="padding:0">← Início</button>
    <span class="sobr" style="margin-top:1.25rem">Adiantamento Onfly</span>
    <h1 class="h2" style="margin:.35rem 0 .3rem">Semana de ${diaMes(M.semana)}</h1>
    <p class="sub">Segunda ${diaMes(M.semana)} a sexta ${diaMes(somaDiasISO(M.semana, 4))} · ${!a || a.status === 'devolvido' ? (d > 0 ? `enviar até <b>quarta, ${pz}</b>` : d === 0 ? `<b class="urgente">o prazo é hoje (quarta, ${pz})</b>` : `<b class="urgente">o prazo foi quarta, ${pz}: vai como fora do prazo</b>`) : `prazo: quarta, ${pz}`}</p>
    ${avisoTanqueHTML()}
    ${compAndamentoHTML(M)}
    <div id="ad-corpo"></div>
    ${M.semanas.length ? `<span class="rot-campo" style="margin-top:2.25rem">Suas últimas semanas</span><div class="ad-sems">${M.semanas.map((x, i) => `
      <details class="ad-semana"><summary><span class="d">Semana de ${diaMes(x.semana)}</span><span class="s">${stAdHTML(x)}</span><b>${x.status === 'nao_precisa' ? '—' : reais(x.valor_final)}</b></summary>
        ${x.cidades.length ? `<p class="sub" style="margin:.5rem 0 0">${esc(x.cidades.join(', '))}</p>` : ''}${x.status !== 'nao_precisa' ? rdvHTML(x) : ''}${x.dir_obs && x.status === 'recusado' ? `<p class="sub"><b>Motivo:</b> ${esc(x.dir_obs)}</p>` : ''}${compsHTML(x.comps)}</details>`).join('')}</div>` : ''}
  </div>`;
  finalizar('adiant');
  $('#ad-volta').onclick = telaInicio;
  $('.ad-tec').addEventListener('click', (e) => { const b = e.target.closest('[data-pcomp]'); if (b) pedirComplemento([M.atual, ...M.semanas].find((x) => x && x.id === +b.dataset.pcomp)); });
  const corpo = $('#ad-corpo');
  if (formAberto) return formAdiantTec(corpo, a);
  // pedido já enviado: mostra a situação
  const st = a.status;
  const cab = { enviado: ['Enviado', 'Aguardando aprovação do supervisor ou do Neidson. Você ainda pode alterar até alguém aprovar.'], conferido: ['Enviado', 'Aguardando aprovação.'],
    aprovado: [ajustado(a) ? 'Aprovado com ajuste' : 'Aprovado', `Valor aprovado: <b>${reais(a.valor_final)}</b>.${a.dir_por ? ` Aprovado por ${esc(nomeCurto(a.dir_por))}.` : ''}${ajustado(a) && (a.dir_obs || a.sup_obs) ? `<br>Motivo do ajuste: ${esc(a.dir_obs || a.sup_obs)}` : ''}`],
    recusado: ['Recusado', `${esc(a.dir_obs || '')}${a.dir_por ? ` <span class="sub">(${esc(nomeCurto(a.dir_por))})</span>` : ''}`],
    nao_precisa: ['Você não vai precisar nesta semana', `${esc(NAO_AD[a.nao_motivo] || '')}${a.nao_txt ? ' — ' + esc(a.nao_txt) : ''}`] }[st];
  corpo.innerHTML = `<div class="ad-status ${ST_AD[st][1]}"><b>${cab[0]}</b><p>${cab[1]}</p></div>
    ${a.cidades.length ? `<span class="rot-campo">Cidades</span><div class="chips">${a.cidades.map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : ''}
    ${st !== 'nao_precisa' ? `<span class="rot-campo">Valores</span>${rdvHTML(a)}` : ''}
    ${['enviado', 'conferido', 'aprovado'].includes(st) ? '<p class="sub ad-onfly">Lembre de solicitar também na <b>Onfly</b>.</p>' : ''}
    ${st === 'aprovado' ? compsHTML(a.comps) + (a.pode_comp ? `<button class="pilula clara peq ad-pcomp" data-pcomp="${a.id}">+ Pedir complemento desta semana</button>` : '') : ''}
    <div class="acoes">${st === 'enviado' ? pilula('Alterar pedido', { id: 'ad-alt', cls: 'escura' }) + '<button class="pilula contorno" id="ad-nao">Não vou precisar nesta semana</button>' : st === 'nao_precisa' ? pilula('Vou precisar: preencher agora', { id: 'ad-alt', cls: 'escura' }) : ''}</div>`;
  const alt = $('#ad-alt'); if (alt) alt.onclick = () => telaAdiantTec(true);
  const nao = $('#ad-nao'); if (nao) nao.onclick = naoVouPrecisar;
}
// semana em andamento já aprovada: mostra os complementos e o botão de pedir mais
function compAndamentoHTML(M) {
  const x = M.semanas.find((s2) => s2.semana === somaDiasISO(M.semana, -7) && s2.status === 'aprovado');
  if (!x) return '';
  return `<div class="ad-andamento"><div class="t"><span class="sobr">Semana em andamento</span><b>Semana de ${diaMes(x.semana)}</b>
      <small>Aprovado: ${reais(x.valor_final)}${compsAprovados(x.comps) ? ` + complemento ${reais(compsAprovados(x.comps))}` : ''}</small></div>
    ${x.pode_comp ? `<button class="pilula amarela peq" data-pcomp="${x.id}">+ Pedir complemento</button>` : ''}
    ${compsHTML(x.comps)}</div>`;
}
// escolher o cliente (base de clientes do site, por código ou nome; ou cliente sem cadastro)
function campoCliente(box, ini, mudou) {
  if (!box) return;
  let sel = ini || null, semCad = !!(ini && !ini.cod), marc = 0, lista = [];
  if (!CLIENTES.lista.length) carregarClientes();
  const desenhar = () => {
    box.innerHTML = sel && sel.cod && !semCad ? `<div class="cli-esc"><span><b>${esc(sel.cod)}</b> · ${esc(sel.nome)}</span><button type="button" class="link-sub" data-troca>Trocar</button></div>`
      : `<div class="ad-busca-cid"><input type="text" data-cli maxlength="120" autocomplete="off" placeholder="${semCad ? 'Nome da empresa' : 'Digite o código ou o nome do cliente'}" value="${esc(semCad && sel ? sel.nome : '')}"><div class="ad-sug oculto" data-csug></div></div>
        <label class="check" style="margin-top:.4rem"><input type="checkbox" data-semcad ${semCad ? 'checked' : ''}> Cliente ainda não tem cadastro</label>`;
    const tr = $('[data-troca]', box); if (tr) tr.onclick = () => { sel = null; mudou(null); desenhar(); $('[data-cli]', box).focus(); };
    const sc = $('[data-semcad]', box); if (sc) sc.onchange = () => { semCad = sc.checked; sel = null; mudou(null); desenhar(); $('[data-cli]', box).focus(); };
    const i = $('[data-cli]', box), sg = $('[data-csug]', box);
    if (!i) return;
    const escolher = (k) => { const x = lista[k]; if (!x) return; sel = { cod: String(x[0]), nome: x[1] }; mudou(sel); desenhar(); };
    i.oninput = () => {
      if (semCad) { sel = i.value.trim() ? { cod: null, nome: i.value.trim() } : null; mudou(sel); return; }
      sel = null; mudou(null);
      const q = i.value.trim(); lista = q.length >= 2 ? sugerirClientes(q, /^\d+$/.test(q)) : []; marc = 0;
      sg.innerHTML = lista.map((x, k) => `<button type="button" class="${k ? '' : 'marc'}" data-ck="${k}">${esc(x[1])}<span>${esc(x[0])}</span></button>`).join('');
      sg.classList.toggle('oculto', !lista.length);
      $$('[data-ck]', sg).forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); escolher(+b.dataset.ck); }));
    };
    i.onkeydown = (e) => {
      const bs = $$('[data-ck]', sg);
      if (e.key === 'ArrowDown' && bs.length) { e.preventDefault(); marc = Math.min(marc + 1, bs.length - 1); bs.forEach((b, k) => b.classList.toggle('marc', k === marc)); }
      else if (e.key === 'ArrowUp' && bs.length) { e.preventDefault(); marc = Math.max(marc - 1, 0); bs.forEach((b, k) => b.classList.toggle('marc', k === marc)); }
      else if (e.key === 'Enter' && bs.length) { e.preventDefault(); escolher(marc); }
    };
    i.onblur = () => setTimeout(() => sg && sg.classList.add('oculto'), 150);
  };
  desenhar();
}
// pedido de complemento: só depois do adiantamento aprovado, com motivo obrigatório; vai direto para o Neidson
function pedirComplemento(a) {
  if (!a) return;
  const c = abrirModal('Pedir complemento', `<p class="sub">Semana de ${diaMes(a.semana)} · adiantamento aprovado de ${reais(a.valor_final)}. Use quando precisar de mais dinheiro nesta semana. O pedido vai direto para o <b>Neidson</b> aprovar.</p>
    <div class="ad-lin"><span>RDV</span><div class="ad-din"><i>R$</i><input type="text" inputmode="decimal" id="cp-rdv" placeholder="0,00" autocomplete="off"></div></div>
    <div class="ad-lin"><span>Combustível</span><div class="ad-din"><i>R$</i><input type="text" inputmode="decimal" id="cp-comb" placeholder="0,00" autocomplete="off"></div></div>
    <div class="ad-lin tot"><span>Total do complemento</span><b id="cp-tot">R$ 0,00</b></div>
    <label>Qual cliente vai atender? *</label><div id="cp-cli"></div>
    <label for="cp-mot">Motivo *</label><textarea id="cp-mot" rows="3" maxlength="400" placeholder="Ex.: comprar uma mangueira para a instalação do dosador; retorno a Imperatriz, a quantidade pedida não foi suficiente"></textarea>
    <div class="acoes">${pilula('Enviar para o Neidson', { id: 'cp-ok', cls: 'escura' })}</div>`, { peq: true, sobr: 'Adiantamento Onfly' });
  let cli = null; campoCliente($('#cp-cli', c), null, (x) => { cli = x; });
  const tot = () => (lerReais($('#cp-rdv', c).value) || 0) + (lerReais($('#cp-comb', c).value) || 0);
  ['#cp-rdv', '#cp-comb'].forEach((q) => ($(q, c).oninput = () => { $('#cp-tot', c).textContent = reais(tot()); }));
  $('#cp-ok', c).onclick = async (e) => {
    const bt = e.currentTarget;
    if (!(tot() > 0)) return toast('Informe o valor do RDV ou do combustível.', 'erro');
    if (!(cli && cli.nome)) { $('#cp-cli input', c).focus(); return toast('Informe qual cliente vai atender.', 'erro'); }
    if ($('#cp-mot', c).value.trim().length < 5) return toast('Conte o motivo do complemento.', 'erro');
    bt.disabled = true;
    try {
      await api(`adiant/${a.id}/complemento`, { metodo: 'POST', token, corpo: { rdv: $('#cp-rdv', c).value, comb: $('#cp-comb', c).value, motivo: $('#cp-mot', c).value, cliente: cli } });
      const c2 = abrirModal('Complemento enviado', `<div class="ad-status s-conf"><b>Enviado para o Neidson</b><p>Você recebe o aviso quando ele aprovar, ajustar ou recusar.</p></div>
        <div class="ad-onfly-forte"><b>Agora solicite também na Onfly</b><p>O complemento de ${reais(tot())} precisa ser lançado lá também.</p></div>
        <div class="acoes">${pilula('Entendi', { id: 'cp-fim', cls: 'escura' })}</div>`, { peq: true, sobr: 'Adiantamento Onfly' });
      $('#cp-fim', c2).onclick = () => { fecharModal(); telaAdiantTec(); };
    } catch (er) { bt.disabled = false; tratarErro(er); }
  };
}
// lembrete fixo para o técnico: tanque cheio toda sexta-feira
const ICONE_BOMBA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16"/><path d="M3 21h13"/><path d="M6.5 7h6v4h-6z"/><path d="M15 9h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3"/></svg>';
const avisoTanqueHTML = () => `<div class="aviso-tanque"><span class="ic">${ICONE_BOMBA}</span><span><b>Deixe o tanque cheio toda sexta-feira.</b> É o recomendado para começar a semana sem parar no caminho.</span></div>`;
function formAdiantTec(corpo, a) {
  const M = ADM;
  const ini = a && a.status !== 'nao_precisa' ? a : null;
  const F = { cids: [...(ini ? ini.cidades : [])], alim: ini ? ini.alim : '', hotel: ini ? ini.hotel : '', outros: ini ? ini.outros : '', just: ini ? ini.outros_just || '' : '', comb: ini ? ini.comb : '', obs: ini ? ini.obs || '' : '',
    cli: ini ? ini.outros_cli : null, rota: ini ? ini.rota : null, rotaCids: ini && ini.rota ? [...ini.cidades] : null, preco: ini && ini.preco_litro ? ini.preco_litro : M.ultimo_preco || '', combJust: ini ? ini.comb_just || '' : '',
    partida: ini && ini.rota && ini.rota.partida ? ini.rota.partida : M.cidade_cadastro || '', ordemEdit: null, ordemJust: ini && ini.rota ? ini.rota.ordem_just || '' : '' };
  const todas = () => { const l = [...M.cidades]; F.cids.forEach((c) => { if (!l.some((x) => x.toUpperCase() === c.toUpperCase())) l.push(c); }); return l; };
  const tem = (c) => F.cids.some((x) => x.toUpperCase() === c.toUpperCase());
  const fmt = (v) => (v === '' || v == null ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const linhaV = (k, rot, sub2 = '') => `<div class="ad-lin"><span>${rot}${sub2 ? `<small>${sub2}</small>` : ''}</span><div class="ad-din"><i>R$</i><input type="text" inputmode="decimal" data-v="${k}" value="${fmt(F[k])}" placeholder="0,00" autocomplete="off"></div></div>`;
  corpo.innerHTML = `
    ${a && a.status === 'devolvido' ? `<div class="ad-status s-dev"><b>O supervisor pediu para corrigir</b><p>${esc(a.dev_obs || '')}</p></div>` : ''}
    <div class="ad-bl"><h3><span class="n">1</span>Cidades da semana</h3><p class="sub">Toque para marcar. As cidades que você usar ficam salvas para as próximas semanas.</p>
      <div class="chips ad-cids" id="ad-cids"></div>
      <div class="ad-add"><div class="ad-busca-cid"><input type="text" id="ad-nova" maxlength="60" placeholder="Digite a cidade…" autocomplete="off"><div class="ad-sug oculto" id="ad-sug"></div></div><button type="button" class="pilula clara peq" id="ad-add">Adicionar</button></div>
      ${M.ultimas_cidades.length ? '<button type="button" class="link-sub" id="ad-rep" style="padding:0;margin-top:.6rem">↺ Repetir as cidades da semana passada</button>' : ''}</div>
    <div class="ad-bl"><h3><span class="n">2</span>RDV</h3>
      ${linhaV('alim', 'Alimentação')}${linhaV('hotel', 'Hotel')}${linhaV('outros', 'Outros', 'cliente e motivo obrigatórios')}
      <div class="ad-just ${Number(lerReais(F.outros)) > 0 ? '' : 'oculto'}" id="ad-just"><label>Para qual cliente? <span class="obrig">*</span></label><div id="ad-cli"></div>
        <label>Motivo de "Outros" <span class="obrig">*</span></label><textarea id="ad-just-t" rows="2" maxlength="300" placeholder="Ex.: mangueira para a instalação do dosador no cliente">${esc(F.just)}</textarea></div>
      <div class="ad-subt"><span>Total do RDV</span><b id="ad-rdv">R$ 0,00</b></div></div>
    <div class="ad-bl"><h3><span class="n">3</span>Combustível</h3>
      ${M.rota_ativa ? `<p class="sub">O site calcula a rota da semana (ida e volta, na menor ordem) e sugere o combustível com média de ${M.km_por_litro} km/L + ${Math.round((M.margem || 0) * 100)}% de margem.</p>
        <label>Cidade de partida <span class="obrig">*</span></label><div class="ad-busca-cid"><input type="text" id="ad-part" maxlength="80" placeholder="Digite a cidade…" autocomplete="off" value="${esc(F.partida)}"><div class="ad-sug oculto" id="ad-part-sug"></div></div>
        <p class="sub" style="font-size:.82rem;margin-top:.3rem">${M.cidade_cadastro ? `A cidade do seu cadastro é <b>${esc(M.cidade_cadastro)}</b>. Se nesta semana você sair de outra cidade, troque aqui (vale só para esta semana).` : 'Digite a cidade de onde você sai nesta semana.'}</p>
        <div class="ad-lin"><span>Preço do litro <span class="obrig">*</span><small>obrigatório para calcular a rota</small></span><div class="ad-din"><i>R$</i><input type="text" inputmode="decimal" id="ad-preco" value="${fmt(F.preco)}" placeholder="0,00" autocomplete="off"></div></div>
        <button type="button" class="pilula escura peq" id="ad-calc">Calcular rota</button>
        <div id="ad-rota"></div>` : ''}
      ${M.rota_ativa ? `<div class="ad-lin ad-sug-comb"><span>Combustível sugerido<small id="ad-sugc-d">resultado do cálculo da rota</small></span><div class="ad-din trav"><i>R$</i><output id="ad-sugc">—</output></div></div>
      ${linhaV('comb', 'Valor que vou pedir', 'pode ser o sugerido, mais ou menos')}` : linhaV('comb', 'Combustível da semana')}
      <div class="ad-just oculto" id="ad-cj"><label id="ad-cj-l">Por que o valor é diferente do estimado? <span class="obrig">*</span></label><textarea id="ad-cj-t" rows="2" maxlength="300" placeholder="Ex.: vou ficar rodando dentro de Londrina nos dias de visita">${esc(F.combJust)}</textarea></div></div>
    <label>Observação (opcional)</label><textarea id="ad-obs" rows="2" maxlength="300" placeholder="Ex.: treinamento no cliente X na quinta">${esc(F.obs)}</textarea>
    <div class="ad-tot"><span><small>Total do adiantamento</small><span id="ad-tot-d"></span></span><b id="ad-tot">R$ 0,00</b></div>
    <div class="acoes ad-bts">${pilula(a && a.status === 'devolvido' ? 'Corrigir e reenviar' : a && a.status === 'enviado' ? 'Salvar alteração' : 'Enviar para conferência', { id: 'ad-env', cls: 'escura cheia' })}
      <button type="button" class="pilula contorno cheia" id="ad-nao">Não vou precisar nesta semana</button></div>
    <p class="sub ad-onfly">Depois de enviar, solicite também na <b>Onfly</b>.</p>`;
  const desenharRotaCalc = () => { desenharRota(); somar(); };
  const cids = () => {
    const l = todas();
    if (M.rota_ativa && F.rota) setTimeout(desenharRota);
    $('#ad-cids', corpo).innerHTML = l.length ? l.map((c) => `<button type="button" class="chip ad-cid ${tem(c) ? 'sel' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('') : '<span class="sub">Escreva abaixo a primeira cidade da semana.</span>';
    $$('[data-c]', corpo).forEach((b) => (b.onclick = () => { const c = b.dataset.c; if (tem(c)) F.cids = F.cids.filter((x) => x.toUpperCase() !== c.toUpperCase()); else F.cids.push(c); cids(); }));
  };
  const somar = () => {
    const v = (k) => { const n = lerReais(F[k]); return Number.isFinite(n) ? n : 0; };
    const rdv = v('alim') + v('hotel') + v('outros'), tot = rdv + v('comb');
    $('#ad-rdv', corpo).textContent = reais(rdv); $('#ad-tot', corpo).textContent = reais(tot);
    $('#ad-tot-d', corpo).textContent = `RDV ${reais(rdv)} + combustível ${reais(v('comb'))}`;
    $('#ad-just', corpo).classList.toggle('oculto', !(v('outros') > 0));
    if (M.rota_ativa) {
      const calc = combCalc(), semRota = v('comb') > 0 && calc == null;
      const sc = $('#ad-sugc', corpo); if (sc) { sc.textContent = calc == null ? '—' : fmt(calc); $('#ad-sugc-d', corpo).textContent = calc != null ? 'resultado do cálculo da rota' : lerReais(F.preco) > 0 ? 'toque em Calcular rota' : 'informe o preço do litro e calcule a rota'; }
      $('#ad-cj', corpo).classList.toggle('oculto', !semRota);
      $('#ad-cj-l', corpo).innerHTML = 'Sem a rota calculada: como chegou no valor do combustível? <span class="obrig">*</span>';
    }
  };
  // combustível estimado: km da rota ÷ 9 km/L × preço do litro
  const rotaOk = () => F.rota && F.rotaCids && F.rotaCids.length === F.cids.length && F.cids.every((c) => F.rotaCids.some((x) => x.toUpperCase() === c.toUpperCase()));
  const combBase = () => { const p = lerReais(F.preco); return rotaOk() && p > 0 ? Math.round((F.rota.km / M.km_por_litro) * p * 100) / 100 : null; };
  const combCalc = () => { const p = lerReais(F.preco); return rotaOk() && p > 0 ? Math.round((F.rota.km / M.km_por_litro) * p * (1 + (M.margem || 0)) * 100) / 100 : null; };
  const alterada = () => !!(F.rota && F.rota.sugerida && F.rota.sugerida.ordem.join('|').toUpperCase() !== (F.rota.ordem || []).join('|').toUpperCase());
  // calcula (ou recalcula com a ordem escolhida pelo técnico); se o combustível estava no valor sugerido, acompanha o novo valor
  const calcular = async (ordem, b) => {
    if (!F.cids.length) return toast('Marque as cidades da semana primeiro.', 'erro');
    if (!String(F.partida || '').trim()) { $('#ad-part', corpo).focus(); return toast('Informe a cidade de partida.', 'erro'); }
    if (!(lerReais(F.preco) > 0)) { const pi = $('#ad-preco', corpo); pi.classList.add('erro'); pi.focus(); return toast('Informe o preço do litro antes de calcular a rota.', 'erro'); }
    const t0 = b ? b.textContent : ''; if (b) { b.disabled = true; b.textContent = 'Calculando…'; }
    try {
      const antes = combCalc();
      const r = await api('rota/calcular', { metodo: 'POST', token, corpo: { partida: F.partida, cidades: F.cids, ...(ordem ? { ordem } : {}) } });
      F.rota = r; F.rotaCids = [...F.cids]; F.ordemEdit = null;
      if (!alterada()) F.ordemJust = '';
      const calc = combCalc();
      // o sugerido mostra o valor exato; o "valor que vou pedir" já vem arredondado para cima, em real inteiro (sem centavos para o Neidson)
      const cheio = calc != null ? Math.ceil(calc - 1e-9) : null;
      if (calc != null && (!(lerReais(F.comb) > 0) || (antes != null && Math.abs(lerReais(F.comb) - antes) < 1))) { F.comb = String(cheio); $('[data-v=comb]', corpo).value = fmt(cheio); }
      desenharRota(); somar();
    } catch (er) { tratarErro(er); }
    if (b && b.isConnected) { b.disabled = false; b.textContent = t0; }
  };
  const desenharRota = () => {
    const box = $('#ad-rota', corpo); if (!box) return;
    if (!F.rota) { box.innerHTML = ''; return; }
    const calc = combCalc(), base = combBase(), p = lerReais(F.preco), oe = F.ordemEdit, n = oe ? oe.length : 0;
    const kmTxt = (k) => String(k).replace('.', ',');
    box.innerHTML = `${!rotaOk() ? '<div class="aviso">As cidades mudaram: toque em <b>Calcular rota</b> de novo.</div>' : ''}${rotaResumoHTML(F.rota, { semAviso: true })}
      <div class="rota-ordem">
        ${oe ? `<p class="sub" style="margin:.25rem 0 .5rem">Siga a rota sugerida sempre que puder. Mude a ordem só se precisar atender um cliente com urgência.</p>
          <ol class="ordem-ed">${oe.map((c, i) => `<li><span class="n">${i + 1}</span><span class="c">${esc(c)}</span><button type="button" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Subir">↑</button><button type="button" data-dn="${i}" ${i < n - 1 ? '' : 'disabled'} aria-label="Descer">↓</button></li>`).join('')}</ol>
          <div class="ordem-bts"><button type="button" class="pilula escura peq" id="ad-recalc">Recalcular com esta ordem</button><button type="button" class="link-sub" id="ad-ord-canc">Cancelar</button></div>`
        : rotaOk() && (F.rota.ordem || []).length > 1 ? `<button type="button" class="link-sub" id="ad-ord" style="padding:0">Mudar a ordem da rota (urgência de cliente)</button>${alterada() ? ' · <button type="button" class="link-sub" id="ad-ord-sug" style="padding:0">Voltar para a rota sugerida</button>' : ''}` : ''}
        ${alterada() && !oe ? `<div class="aviso rota-alt"><b>Você mudou a ordem sugerida.</b> A rota sugerida pelo site era ${esc(F.rota.sugerida.ordem.join(' → '))} (~${kmTxt(F.rota.sugerida.km)} km). O supervisor e o Neidson vão ver essa mudança.
          <label>Por que mudou a ordem? <span class="obrig">*</span></label><textarea id="ad-oj" rows="2" maxlength="300" placeholder="Ex.: urgência no cliente X em Varginha na segunda">${esc(F.ordemJust)}</textarea></div>` : ''}
      </div>
      <div class="mapa-rota" id="ad-mapa"></div>
      ${calc != null ? `<div class="rota-calc"><span>${kmTxt(F.rota.km)} km ÷ ${M.km_por_litro} km/L = ${(F.rota.km / M.km_por_litro).toFixed(1).replace('.', ',')} L × ${reais(p)} = ${reais(base)} + ${Math.round((M.margem || 0) * 100)}% de margem</span><b>${reais(calc)}</b>
        <button type="button" class="link-sub" id="ad-usar">Usar o valor sugerido</button></div>` : '<p class="sub">Informe o preço do litro para calcular o combustível sugerido.</p>'}`;
    desenharMapa($('#ad-mapa', box), F.rota);
    const u = $('#ad-usar', box); if (u) u.onclick = () => { const cheio = Math.ceil(calc - 1e-9); F.comb = String(cheio); $('[data-v=comb]', corpo).value = fmt(cheio); somar(); }; // arredondado para cima, sem centavos
    const bo = $('#ad-ord', box); if (bo) bo.onclick = () => { F.ordemEdit = [...F.rota.ordem]; desenharRota(); };
    const bs = $('#ad-ord-sug', box); if (bs) bs.onclick = (e) => calcular(null, e.currentTarget);
    const bc = $('#ad-ord-canc', box); if (bc) bc.onclick = () => { F.ordemEdit = null; desenharRota(); };
    const br = $('#ad-recalc', box); if (br) br.onclick = (e) => calcular(F.ordemEdit, e.currentTarget);
    $$('[data-up],[data-dn]', box).forEach((b) => (b.onclick = () => {
      const i = +(b.dataset.up ?? b.dataset.dn), j = b.dataset.up != null ? i - 1 : i + 1;
      [F.ordemEdit[i], F.ordemEdit[j]] = [F.ordemEdit[j], F.ordemEdit[i]]; desenharRota();
    }));
    const oj = $('#ad-oj', box); if (oj) oj.oninput = (e) => { F.ordemJust = e.target.value; e.target.classList.remove('erro'); };
  };
  const add = (valor) => { const i = $('#ad-nova', corpo), c = String(valor || i.value).trim().replace(/\s+/g, ' '); if (!c) return i.focus(); if (!tem(c)) F.cids.push(c); i.value = ''; sugCid(''); cids(); i.focus(); };
  // sugestões: municípios do IBGE (nome + estado) que começam com o que ele digitou
  let marc = 0, lista = [];
  const sugCid = (q) => {
    const box = $('#ad-sug', corpo), t = norm(q);
    lista = t.length < 2 ? [] : buscarCidades(t);
    marc = 0;
    box.classList.toggle('oculto', !lista.length);
    box.innerHTML = lista.map((c, k) => `<button type="button" class="${k === marc ? 'marc' : ''}" data-cs="${esc(c)}">${esc(c.replace(/ - ([A-Z]{2})$/, ''))}<span>${c.slice(-2)}</span></button>`).join('');
    $$('[data-cs]', box).forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); add(b.dataset.cs); }));
  };
  carregarCidadesBR();
  $('#ad-add', corpo).onclick = () => add(lista[marc]);
  $('#ad-nova', corpo).oninput = (e) => sugCid(e.target.value);
  $('#ad-nova', corpo).onblur = () => setTimeout(() => $('#ad-sug', corpo).classList.add('oculto'), 150);
  $('#ad-nova', corpo).onkeydown = (e) => {
    const bs = $$('[data-cs]', corpo);
    if (e.key === 'ArrowDown' && bs.length) { e.preventDefault(); marc = Math.min(marc + 1, bs.length - 1); bs.forEach((b, k) => b.classList.toggle('marc', k === marc)); }
    else if (e.key === 'ArrowUp' && bs.length) { e.preventDefault(); marc = Math.max(marc - 1, 0); bs.forEach((b, k) => b.classList.toggle('marc', k === marc)); }
    else if (e.key === 'Enter') { e.preventDefault(); add(lista[marc]); }
  };
  const rep = $('#ad-rep', corpo); if (rep) rep.onclick = () => { M.ultimas_cidades.forEach((c) => { if (!tem(c)) F.cids.push(c); }); cids(); toast('Cidades da semana passada marcadas.', 'ok'); };
  $$('[data-v]', corpo).forEach((i) => {
    i.oninput = () => { i.value = i.value.replace(/[^\d.,]/g, ''); F[i.dataset.v] = i.value; i.classList.remove('erro'); somar(); };
    i.onblur = () => { const n = lerReais(i.value); if (i.value && Number.isFinite(n)) i.value = fmt(n); };
  });
  $('#ad-just-t', corpo).oninput = (e) => { F.just = e.target.value; e.target.classList.remove('erro'); };
  campoCliente($('#ad-cli', corpo), F.cli, (c) => { F.cli = c; });
  if (M.rota_ativa) {
    $('#ad-cj-t', corpo).oninput = (e) => { F.combJust = e.target.value; e.target.classList.remove('erro'); };
    $('#ad-preco', corpo).oninput = (e) => { e.target.value = e.target.value.replace(/[^\d.,]/g, ''); F.preco = e.target.value; e.target.classList.remove('erro'); desenharRotaCalc(); };
    $('#ad-preco', corpo).onblur = (e) => { const n = lerReais(e.target.value); if (e.target.value && Number.isFinite(n)) e.target.value = fmt(n); };
    // cidade de partida: a do cadastro já vem preenchida; pode trocar só nesta semana (sugestões do IBGE)
    const pSug = $('#ad-part-sug', corpo), pIn = $('#ad-part', corpo);
    let pl = [];
    pIn.oninput = () => {
      F.partida = pIn.value.trim();
      const t = norm(pIn.value); pl = t.length < 2 ? [] : buscarCidades(t);
      pSug.innerHTML = pl.map((c) => `<button type="button" data-pc="${esc(c)}">${esc(c.replace(/ - ([A-Z]{2})$/, ''))}<span>${c.slice(-2)}</span></button>`).join('');
      pSug.classList.toggle('oculto', !pl.length);
      $$('[data-pc]', pSug).forEach((b) => (b.onmousedown = (ev) => { ev.preventDefault(); F.partida = b.dataset.pc; pIn.value = F.partida; pSug.classList.add('oculto'); }));
    };
    pIn.onblur = () => setTimeout(() => pSug.classList.add('oculto'), 150);
    $('#ad-calc', corpo).onclick = (e) => calcular(null, e.currentTarget);
    desenharRota();
  }
  $('#ad-obs', corpo).oninput = (e) => { F.obs = e.target.value; };
  $('#ad-nao', corpo).onclick = naoVouPrecisar;
  $('#ad-env', corpo).onclick = async (e) => {
    const n = {}; for (const k of ['alim', 'hotel', 'outros', 'comb']) { n[k] = lerReais(F[k]); if (!Number.isFinite(n[k])) { $(`[data-v=${k}]`, corpo).classList.add('erro'); return toast('Confira os valores digitados.', 'erro'); } }
    if (!F.cids.length) { $('#ad-nova', corpo).focus(); return toast('Escolha ou escreva as cidades da semana.', 'erro'); }
    if (n.outros > 0 && !(F.cli && F.cli.nome)) { $('#ad-cli input', corpo).focus(); return toast('Informe para qual cliente é o valor de "Outros".', 'erro'); }
    if (n.outros > 0 && !F.just.trim()) { const t = $('#ad-just-t', corpo); t.classList.add('erro'); t.focus(); return toast('Conte o motivo de "Outros".', 'erro'); }
    const calc = M.rota_ativa ? combCalc() : null;
    if (M.rota_ativa && F.rota && !rotaOk() && n.comb > 0) return toast('As cidades mudaram: calcule a rota de novo.', 'erro');
    if (M.rota_ativa && F.rota && n.comb > 0 && !(lerReais(F.preco) > 0)) { $('#ad-preco', corpo).focus(); return toast('Informe o preço do litro.', 'erro'); }
    if (M.rota_ativa && n.comb > 0 && calc == null && !F.combJust.trim()) { const t = $('#ad-cj-t', corpo); t.classList.add('erro'); t.focus(); return toast(calc == null ? 'Calcule a rota ou explique como chegou no valor do combustível.' : 'O combustível está diferente do estimado: conte o motivo.', 'erro'); }
    if (M.rota_ativa && F.ordemEdit) return toast('Toque em "Recalcular com esta ordem" (ou em Cancelar) antes de enviar.', 'erro');
    if (M.rota_ativa && rotaOk() && alterada() && !F.ordemJust.trim()) { const t = $('#ad-oj', corpo); if (t) { t.classList.add('erro'); t.focus(); } return toast('Você mudou a ordem da rota: conte o motivo.', 'erro'); }
    if (!(n.alim + n.hotel + n.outros + n.comb > 0)) return toast('Preencha os valores (ou toque em "Não vou precisar nesta semana").', 'erro');
    const b = e.currentTarget; b.disabled = true;
    try {
      const rotaEnv = M.rota_ativa && rotaOk() ? { km: F.rota.km, minutos: F.rota.minutos, partida: F.rota.partida, ordem: F.rota.ordem, linha: F.rota.linha, pontos: F.rota.pontos,
        sugerida: F.rota.sugerida || null, ordem_just: alterada() ? F.ordemJust : '' } : null;
      await api('adiant/meu', { metodo: 'POST', token, corpo: { cidades: F.cids, ...n, outros_just: F.just, outros_cli: n.outros > 0 ? F.cli : null, obs: F.obs,
        rota: rotaEnv, preco_litro: rotaEnv ? F.preco : '', comb_just: F.combJust } });
      toast('Adiantamento enviado! Lembre de solicitar também na Onfly.', 'ok'); telaAdiantTec();
    } catch (er) { b.disabled = false; tratarErro(er); }
  };
  cids(); somar();
}
// municípios do Brasil (nome - UF), carregados uma vez por sessão
let CIDADES_BR = null, cidadesCarregando = null;
function carregarCidadesBR() {
  if (CIDADES_BR || cidadesCarregando) return cidadesCarregando;
  cidadesCarregando = api('cidades', { token }).then((r) => { CIDADES_BR = (r.cidades || []).map((c) => [c, norm(c)]); }).catch(() => { CIDADES_BR = []; });
  return cidadesCarregando;
}
// primeiro as que começam com o texto (cidade), depois as que têm uma palavra começando com ele; no máximo 8
function buscarCidades(t) {
  if (!CIDADES_BR) return [];
  const ini = [], meio = [];
  for (const [c, n] of CIDADES_BR) {
    if (n.startsWith(t)) ini.push(c); else if (n.includes(' ' + t)) meio.push(c);
    if (ini.length >= 8) break;
  }
  return [...ini, ...meio].slice(0, 8);
}
function naoVouPrecisar() {
  const c = abrirModal('Não vou precisar nesta semana', `<p class="sub">Semana de ${diaMes(ADM.semana)}. A equipe e o supervisor ficam sabendo e param de cobrar.</p>
    <label>Por quê?</label><div class="chips" id="nv-m">${Object.entries(NAO_AD).map(([k, v]) => `<button type="button" class="chip" data-m="${k}">${v}</button>`).join('')}</div>
    ${periodoNaoHTML('nv')}
    <label>Observação <span class="sub" id="nv-obr">(opcional)</span></label><input type="text" id="nv-t" maxlength="200" placeholder="Ex.: viagem com a família">
    <div class="acoes">${pilula('Confirmar', { id: 'nv-ok', cls: 'escura' })}</div>`, { peq: true, sobr: 'Adiantamento Onfly' });
  let mot = '';
  const per = ligarPeriodoNao(c, 'nv', ADM.semana, () => mot);
  $$('#nv-m [data-m]', c).forEach((b) => (b.onclick = () => { mot = b.dataset.m; $$('#nv-m .chip', c).forEach((x) => x.classList.toggle('ativo', x === b)); $('#nv-obr', c).textContent = mot === 'outro' ? '*' : '(opcional)'; per.atualizar(); }));
  $('#nv-ok', c).onclick = async () => {
    if (!mot) return toast('Escolha o motivo.', 'erro');
    const pv = MOT_PERIODO_AD.includes(mot) ? per.valores() : {};
    try {
      const r = await api('adiant/meu/nao', { metodo: 'POST', token, corpo: { motivo: mot, texto: $('#nv-t', c).value, ...pv } }); fecharModal();
      toast(r.marcadas && r.marcadas.length > 1 ? `Pronto: ${r.marcadas.length} semanas marcadas (${NAO_AD[mot]} até ${pv.fim.split('-').reverse().join('/').slice(0, 5)}).` + (r.puladas && r.puladas.length ? ' A semana que já tinha pedido conferido ficou como estava.' : '') : 'Pronto, registrado.', 'ok'); telaAdiantTec(); }
    catch (e) { tratarErro(e); }
  };
}
// histórico do próprio técnico: tudo o que ele pediu e a comparação com a média
function meuHistorico() {
  const corpo = abrirModal('Meu histórico', '<div id="hist-tec"></div>', { sobr: 'Seus pedidos' });
  $('.modal', $('#modal')).classList.add('largo');
  montarHistTec($('#hist-tec', corpo), (dias) => api('historico-tecnico?dias=' + dias, { token }), (id) => { fecharModal(); verSolicitacao(id); }, { proprio: true });
}
// aviso de pedido repetido: o que o técnico pediu nos últimos meses e as regras de prazo
let HIST_REP = null;
function carregarRep(forcar) {
  if (MODO_EQUIPE || (HIST_REP && !forcar)) return Promise.resolve(HIST_REP);
  return api('config/regras', { token }).then(async (rg) => {
    REGRAS = rg;
    const dias = Math.max(0, ...['ferramenta', 'camiseta', 'epi', 'amostra', 'peca'].map((k) => rg[k] || 0));
    const h = dias ? await api('historico-tecnico?dias=' + dias, { token }) : { itens: [] };
    HIST_REP = { regras: rg, itens: h.itens.filter((x) => !['recusado', 'cancelado'].includes(x.status)) };
    return HIST_REP;
  }).catch(() => HIST_REP);
}
function atualizarRep() {
  if (MODO_EQUIPE) return;
  carregarRep(true).then(() => { if (!form) return; $$('#clientes .cliente').forEach((el) => { const c = form.clientes[+el.dataset.i]; if (c && c.itens.length) redesenharItens(el, c); else if (c) atualizarAvisoBrinde(el, c); }); });
}
function repetidosDe(it, c) {
  if (!HIST_REP || gmParaOutro()) return []; // o histórico carregado é o do GM, não o do técnico escolhido
  const dias = HIST_REP.regras[it.categoria || 'amostra'] || 0;
  if (!dias) return [];
  const k = chaveRep(it, c), vistos = new Set(), agora = Date.now();
  return HIST_REP.itens.filter((x) => agora - dt(x.criado_em).getTime() <= dias * 864e5 && chaveRep(x, x) === k && !vistos.has(x.sid) && vistos.add(x.sid));
}
function avisoRepHTML(it, c) {
  const r = repetidosDe(it, c);
  if (!r.length) return '';
  const ult = r[0], d = Math.max(0, Math.round((Date.now() - dt(ult.criado_em).getTime()) / 864e5));
  const qual = { ferramenta: 'esta ferramenta', camiseta: 'esta camiseta', epi: 'este EPI', peca: 'esta peça para este cliente' }[it.categoria] || 'este produto para este cliente';
  return `<div class="av-rep">⚠ <b>Você já pediu ${qual} há ${d === 0 ? 'menos de 1 dia' : d + (d === 1 ? ' dia' : ' dias')}</b> (${fmtData(ult.criado_em)} · pedido #${ult.sid}, ${esc((STATUS[ult.status] || '').toLowerCase())}).
    ${r.length > 1 ? `<div class="hist-mini">${r.slice(0, 4).map((x) => `<span>#${x.sid} · ${fmtData(x.criado_em)} · ${fmtQtd(x.qtd)} ${esc(rotUnidade(x))}</span>`).join('')}</div>` : ''}
    <label class="rot-rep">Por que está pedindo de novo? <span class="obrig">*</span></label>
    <textarea data-mrep rows="2" maxlength="300" placeholder="Ex.: a anterior quebrou, foi roubada, preciso de uma para o ajudante…">${esc(it.motivo_rep || '')}</textarea></div>`;
}
// brinde: quantos itens para quantas pessoas
function avisoBrindeHTML(c) {
  const un = c.itens.reduce((a, i) => a + unidadesItem(i), 0);
  const b = contaBrinde(un, c.brinde_pessoas, (REGRAS || REGRAS_PADRAO).brinde_por_pessoa);
  if (!b.pessoas || !un) return '';
  return b.acima ? `<div class="prop-brinde">⚠ Você está pedindo <b>${un} ${un === 1 ? 'brinde' : 'brindes'} para ${b.pessoas} ${b.pessoas === 1 ? 'pessoa' : 'pessoas'}</b>. Confira as quantidades. O pedido segue normalmente para aprovação.</div>`
    : `<div class="prop-brinde ok">${un} ${un === 1 ? 'brinde' : 'brindes'} para ${b.pessoas} ${b.pessoas === 1 ? 'pessoa' : 'pessoas'}.</div>`;
}
// pedido repetido: o motivo é obrigatório
function faltaMotivoRep() {
  if (MODO_EQUIPE) return '';
  for (const [i, c] of form.clientes.entries()) for (const [j, it] of c.itens.entries()) {
    if (!repetidosDe(it, c).length || String(it.motivo_rep || '').trim()) continue;
    const row = $(`.cliente[data-i="${i}"] .it[data-j="${j}"]`), t = row && $('[data-mrep]', row);
    if (t) { t.classList.add('erro'); t.focus(); t.scrollIntoView({ block: 'center' }); }
    return `"${nomeLimpo(it.descricao, it.categoria)}": você já pediu isso há pouco tempo. Conte por que está pedindo de novo.`;
  }
  return '';
}
function atualizarAvisoBrinde(el, c) { const a = $('[data-av-brinde]', el); if (a) a.innerHTML = avisoBrindeHTML(c); }
function trocarPin() {
  const corpo = abrirModal('Trocar senha', `
    <form id="f-pin"><label>Senha atual</label><input type="password" id="pa" autocomplete="current-password" required>
    <label>Nova senha (mínimo 4 caracteres)</label><input type="password" id="pn" autocomplete="new-password" minlength="4" required>
    <div class="acoes">${pilula('Salvar nova senha', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Segurança' });
  $('#f-pin', corpo).onsubmit = async (e) => {
    e.preventDefault();
    try { await api('tecnico/pin', { metodo: 'POST', token, corpo: { pinAtual: $('#pa').value, pinNovo: $('#pn').value } }); fecharModal(); toast('Senha alterada!', 'ok'); }
    catch (er) { tratarErro(er); }
  };
}

// ---------------- formulário ----------------
const clienteVazio = () => ({ cod_cliente: '', nome_cliente: '', cidade: '', sem_cadastro: false, finalidade: 'teste', data_teste: '', motivo: '', brinde_ocasiao: '', brinde_pessoas: '', brinde_porte: '', itens: [] });
const formVazio = (tipo, tecnico_id = '') => ({ tipo, tecnico_id, data_necessaria: '', observacao: '', clientes: [clienteVazio()] });
async function novaSolicitacao(continuar, base, tipo) {
  await Promise.all([carregarProdutos(), carregarCarteiras(), carregarClientes()]);
  const rasc = continuar && ler(chRasc());
  form = base || (rasc && TIPOS[rasc.tipo] ? rasc : null) || (tipo ? formVazio(tipo) : null);
  if (MODO_EQUIPE && !tecnicos.length) { try { tecnicos = await api('tecnicos', { token }); } catch (e) { return tratarErro(e); } }
  if (!MODO_EQUIPE) api('clientes-recentes', { token }).then((r) => { clientesRecentes = r; atualizarListasClientes(); }).catch(() => {});
  if (!MODO_EQUIPE && ehGM() && !TECS_GM.length) { try { TECS_GM = await api('tecnicos/para-gm', { token }); } catch (e) { TECS_GM = []; } }
  if (!form) return telaTipo();
  await carregarMaisPedidos();
  atualizarRep();
  desenharForm();
}
const ICONE_TIPO = {
  amostra: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 3h6M10 3v4.5L5.5 17a2.5 2.5 0 0 0 2.2 3.7h8.6a2.5 2.5 0 0 0 2.2-3.7L14 7.5V3"/><path d="M7.5 14h9"/></svg>',
  peca: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>',
  divulgacao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 4h16v11H4z"/><path d="M12 15v5M8 20h8M8 8h8M8 11h5"/></svg>',
  material: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 3 4 6l2 4 2-1v12h8V9l2 1 2-4-4-3c-.5 1.7-2.1 3-4 3S8.5 4.7 8 3Z"/></svg>',
  ferramenta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.1L3.5 17.2a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.1-5.4l-2.5 2.5-2.1-.4-.4-2.1z"/></svg>',
};
function telaTipo(tid = '') {
  app.innerHTML = `
  ${montarCab('nova', true)}
  <div class="shell" style="max-width:52rem;padding-top:2rem;padding-bottom:3rem">
    ${MODO_EQUIPE ? '' : `<button class="link-sub" id="voltar" style="display:inline-flex;gap:.4rem;align-items:center;text-decoration:none">${ICONES.voltar} Voltar ao início</button>`}
    <div style="margin:1.25rem 0 2rem">
      <span class="sobr borda" data-r>${MODO_EQUIPE ? 'Lançamento pela equipe Institucional' : 'Nova solicitação'}</span>
      <h1 class="h2 rev" style="margin-top:1rem">${linhas(['O que você', 'vai pedir?'], 100)}</h1>
      <p class="sub" data-r style="--d:300ms;margin-top:.8rem;max-width:36rem">Cada pedido é de um tipo só. Se precisar de mais de um tipo, ao enviar este você já começa o próximo.</p>
    </div>
    <div class="grade-tipos">${Object.entries(TIPOS).map(([k, t], i) => `
      <button class="cartao-tipo" data-tipo="${k}" data-r style="--y:16px;--d:${200 + i * 80}ms">
        <span class="ic">${ICONE_TIPO[k]}</span>
        <span class="tx"><b>${t.rot}</b><small>${t.sub}</small></span>
        <span class="tag-q">${t.cliente ? 'Com cliente' : 'Sem cliente'}</span>
        <span class="bola-seta">${ICONES.diag}</span>
      </button>`).join('')}</div>
  </div>`;
  finalizar('nova');
  const v = $('#voltar'); if (v) v.onclick = telaInicio;
  $$('[data-tipo]').forEach((b) => (b.onclick = async () => { form = formVazio(b.dataset.tipo, tid); salvarRascunho(); await carregarMaisPedidos(); desenharForm(); atualizarRep(); }));
}
const salvarRascunho = () => guardar(chRasc(), form);
// apaga a solicitação que o técnico começou e não vai mais enviar
async function descartarRascunho() {
  if (!(await confirmar('Excluir a solicitação que você começou? O que foi preenchido será apagado.', { titulo: 'Excluir solicitação', ok: 'Excluir', perigo: true }))) return;
  guardar(chRasc(), null); form = null; toast('Solicitação excluída.', 'ok');
  if (MODO_EQUIPE) novaSolicitacao(false); else telaInicio();
}
const TITULO_TIPO = { amostra: ['Amostras para', 'os seus testes'], peca: ['Peças para', 'o seu cliente'], divulgacao: ['Banners e adesivos', 'para o cliente'], material: ["EPI's e camisetas", 'para você'], ferramenta: ['Qual ferramenta', 'você precisa?'] };
const TEXTO_TIPO = {
  amostra: 'Preencha um bloco para cada cliente: código, data do teste, o motivo e os produtos.',
  peca: 'Preencha um bloco para cada cliente: código, data da instalação ou troca, o motivo e as peças.',
  divulgacao: 'Preencha um bloco para cada cliente: código, o motivo e os banners ou adesivos (a data é opcional). No adesivo, escreva exatamente o texto que vai nele.',
  material: 'Itens para o seu uso: escolha os EPI\'s e as camisetas. Não precisa informar cliente.',
  ferramenta: 'Escreva qual ferramenta você precisa e para quê. Vai no Folder, junto com o seu carregamento.',
};

function desenharForm() {
  app.innerHTML = `
  ${montarCab('nova', true)}
  <div class="shell" style="max-width:52rem;padding-top:2rem;padding-bottom:3rem">
    ${MODO_EQUIPE ? '' : `<button class="link-sub" id="voltar" style="display:inline-flex;gap:.4rem;align-items:center;text-decoration:none">${ICONES.voltar} Voltar ao início</button>`}
    <div style="margin:1.25rem 0 2rem">
      <span class="sobr borda" data-r>${MODO_EQUIPE ? 'Lançamento pela equipe Institucional' : 'Nova solicitação'}</span>
      <span class="tipo-atual" data-r>${ICONE_TIPO[form.tipo]}${TIPOS[form.tipo].rot}<button class="link-sub" id="trocar-tipo">Trocar</button></span>
      <h1 class="h2 rev" style="margin-top:1rem">${linhas(TITULO_TIPO[form.tipo], 100)}</h1>
      <p class="sub" data-r style="--d:300ms;margin-top:.8rem;max-width:36rem">${TEXTO_TIPO[form.tipo]}</p>
    </div>
    ${MODO_EQUIPE ? `<div class="bloco"><div class="topo-b"><h3><span class="num">${ICONES.ponto}</span>Técnico</h3></div>
      <label for="tec">Nome do técnico</label>
      <select id="tec"><option value="">Selecione o técnico</option>${tecnicos.filter((t) => t.ativo).map((t) => `<option value="${t.id}" ${t.id == form.tecnico_id ? 'selected' : ''}>${esc(t.nome)}${t.cod ? ' · ' + t.cod : ''}</option>`).join('')}</select>
      ${!tecnicos.length ? '<p class="ajuda">Nenhum técnico cadastrado ainda. Cadastre no painel, aba Técnicos.</p>' : ''}</div>` : ''}
    ${!MODO_EQUIPE && ehGM() && TECS_GM.length ? `<div class="bloco"><div class="topo-b"><h3><span class="num">${ICONES.ponto}</span>Para quem é o pedido?</h3></div>
      <label for="para-tec">Lançar no código de</label>
      <select id="para-tec"><option value="">Para mim (${esc(nomeCurto(eu.nome))})</option>${TECS_GM.map((t) => `<option value="${t.id}" ${t.id == form.para_tecnico_id ? 'selected' : ''}>${esc(t.nome)}${t.cod ? ' · ' + t.cod : ''}</option>`).join('')}</select>
      <p class="ajuda">Escolha um técnico para lançar o pedido no código dele. O pedido aparece na lista do técnico como <b>lançado por você</b> e segue a aprovação de sempre.</p></div>` : ''}
    <div id="clientes"></div>
    ${TIPOS[form.tipo].cliente ? `<button class="pilula contorno cheia" id="add-cli" style="justify-content:center;margin-bottom:1rem">${ICONES.mais} Adicionar outro cliente</button>` : ''}
    <div class="bloco"><div class="topo-b"><h3>Entrega e observações</h3></div>
      <label for="obs">Observação (opcional)</label>
      <textarea id="obs" placeholder="Ex.: entregar junto com o pedido do cliente, enviar para outro endereço…">${esc(form.observacao)}</textarea>
    </div>
    <div class="acoes" style="justify-content:space-between">
      <span class="ajuda">O rascunho fica salvo neste aparelho até você enviar. <button class="link-sub descartar" id="descartar-form">Excluir esta solicitação</button></span>
      ${pilula('Revisar e enviar', { id: 'revisar', cls: 'escura', seta: 'diag' })}
    </div>
  </div>`;
  finalizar('nova');
  const v = $('#voltar'); if (v) v.onclick = () => { salvarRascunho(); telaInicio(); };
  $('#trocar-tipo').onclick = async () => {
    const tem = form.clientes.some((c) => c.itens.length || c.nome_cliente);
    if (tem && !(await confirmar('Trocar o tipo apaga o que você preencheu neste pedido. Continuar?', { titulo: 'Trocar o tipo', ok: 'Trocar', perigo: true }))) return;
    const tid = form.tecnico_id; guardar(chRasc(), null); telaTipo(tid);
  };
  if ($('#add-cli')) $('#add-cli').onclick = () => { form.clientes.push(clienteVazio()); salvarRascunho(); desenharClientes(); rolarPara($$('.cliente').at(-1)); };
  $('#obs').oninput = (e) => { form.observacao = e.target.value; salvarRascunho(); };
  if ($('#para-tec')) {
    $('#para-tec').onchange = (e) => { form.para_tecnico_id = parseInt(e.target.value, 10) || ''; salvarRascunho(); desenharClientes(); };
    escolhaComBusca($('#para-tec'), { busca: 'Digite o nome ou o código do técnico…' });
  }
  if (MODO_EQUIPE) {
    $('#tec').onchange = (e) => { form.tecnico_id = parseInt(e.target.value, 10) || ''; salvarRascunho(); carregarMaisPedidos(); desenharClientes(); };
    escolhaComBusca($('#tec'), { busca: 'Digite o nome ou o código do técnico…' });
  }
  $('#revisar').onclick = revisar;
  $('#descartar-form').onclick = descartarRascunho;
  desenharClientes();
}

function opcoesClientes() {
  const m = new Map();
  carteiraDe(nomeTecnicoAtual()).forEach(([c, n]) => m.set(String(c), n));
  clientesRecentes.forEach((c) => c.cod_cliente && !m.has(c.cod_cliente) && m.set(c.cod_cliente, c.nome_cliente));
  return m;
}
function atualizarListasClientes() {} // as sugestões agora vêm da base de clientes (abaixo)

// ---------- base de clientes (compraram em 2026 + clientes novos digitados nos pedidos) ----------
let CLIENTES = { lista: [], mapa: new Map() };
let NOVOS = [];
let MAIS = []; // produtos e peças que o técnico mais pede
function carregarMaisPedidos() {
  const tid = MODO_EQUIPE ? form && form.tecnico_id : '';
  if (MODO_EQUIPE && !tid) { MAIS = []; return Promise.resolve(); }
  return api('mais-pedidos' + (tid ? '?tecnico=' + tid : ''), { token }).then((r) => (MAIS = r || [])).catch(() => (MAIS = []));
} // clientes sem cadastro já digitados (nome, cnpj, cidade, contato, telefone)
async function carregarClientes() {
  api('clientes-novos', { token }).then((r) => (NOVOS = r || [])).catch(() => {});
  let cache = null;
  try { cache = JSON.parse(localStorage.getItem('clientes_cache') || 'null'); } catch {}
  try {
    const { versao } = await api('clientes?so=versao', { token });
    if (!cache || cache.versao !== versao || !cache.base) {
      cache = await api('clientes', { token });
      try { localStorage.setItem('clientes_cache', JSON.stringify({ versao: cache.versao, base: cache.base, extra: cache.extra })); } catch {}
    } else {
      // os clientes novos mudam todo dia: busca de novo (é uma lista pequena)
      const r = await api('clientes?so=extra', { token }).catch(() => null); if (r) cache.extra = r.extra;
    }
  } catch { if (!cache) return; }
  const mapa = new Map();
  for (const [c, n] of [...(cache.base || []), ...(cache.extra || [])]) mapa.set(String(c), n);
  CLIENTES = { lista: [...mapa].map(([c, n]) => [c, n, norm(n)]), mapa };
}
// sugestões: carteira do técnico e clientes recentes primeiro, depois a base inteira
function sugerirClientes(q, porCodigo) {
  const pri = opcoesClientes();
  const termo = norm(q), termos = termo.split(' ').filter(Boolean);
  if (!termos.length) return [];
  const bate = (c, n) => (porCodigo ? String(c).startsWith(termo) : termos.every((t) => norm(n).includes(t)));
  const out = [], vistos = new Set();
  for (const [c, n] of pri) if (bate(c, n) && !vistos.has(c)) { out.push([c, n, true]); vistos.add(c); if (out.length >= 8) return out; }
  for (const [c, n, nn] of CLIENTES.lista) {
    if (vistos.has(c)) continue;
    if (porCodigo ? c.startsWith(termo) : termos.every((t) => nn.includes(t))) { out.push([c, n, false]); vistos.add(c); if (out.length >= 8) break; }
  }
  return out;
}
const nomeDoCliente = (cod) => opcoesClientes().get(String(cod)) || CLIENTES.mapa.get(String(cod));

function desenharClientes() {
  const box = $('#clientes');
  const temCarteira = carteiraDe(nomeTecnicoAtual()).length > 0;
  const tp = form.tipo;
  if (!TIPOS[tp].cliente) {
    box.innerHTML = `<div class="cliente bloco" data-i="0"><div class="topo-b"><h3><span class="num">${ICONES.ponto}</span>${tp === 'ferramenta' ? 'Ferramentas' : 'Itens para você'}</h3></div>
      <div class="itens-sel"></div><div class="area-add"></div></div>`;
    const el = $('.cliente', box); ligarCliente(el, form.clientes[0]); return;
  }
  if (tp === 'peca') form.clientes.forEach((c) => { if (!FINALIDADE_PECA[c.finalidade]) c.finalidade = 'pecas'; });
  const ROT_DATA = { amostra: 'Data do teste', peca: 'Data da instalação ou troca', divulgacao: 'Para quando? (opcional)' };
  const rotData = (c) => (tp === 'peca' && c.finalidade === 'manutencao' ? 'Data da manutenção' : ROT_DATA[tp]);
  const ROT_MOT = { amostra: 'Por que esse teste?', peca: 'Por que precisa da peça?', divulgacao: 'Para que vai usar?' };
  const PH_MOT = { amostra: 'Ex.: troca de fornecedor, reclamação do produto atual…', peca: 'Ex.: bomba do dosador da cozinha queimou', divulgacao: 'Ex.: inauguração da loja, sinalizar os dispensers' };
  box.innerHTML = form.clientes.map((c, i) => `
  <div class="cliente bloco" data-i="${i}">
    <div class="topo-b"><h3><span class="num">${i + 1}</span>Cliente</h3>
      ${form.clientes.length > 1 ? `<button class="remover" data-rem-cli="${i}">Remover</button>` : ''}</div>
    ${c.sem_cadastro ? '' : `<div class="linha">
      <div style="flex:0 0 9rem;min-width:8rem"><label>Cód. do cliente</label>
        <input type="tel" inputmode="numeric" data-num="int" data-f="cod_cliente" value="${esc(c.cod_cliente)}" placeholder="Ex.: 442072" autocomplete="off"></div>
      <div><label>Nome do cliente</label><input type="text" data-f="nome_cliente" value="${esc(c.nome_cliente)}" placeholder="Ex.: Tocantins Sup" autocomplete="off"></div>
    </div>
    <div class="sug-cli oculto" data-sug></div>
    <div class="dica-cli" data-dica>Digite o código ou o nome: os clientes cadastrados aparecem para escolher.</div>`}
    <label class="check"><input type="checkbox" data-f="sem_cadastro" ${c.sem_cadastro ? 'checked' : ''}> Cliente ainda não tem cadastro (prospecção)</label>
    ${c.sem_cadastro ? `<div class="novo-cli"><span class="sub">Cliente novo: o nome da empresa é obrigatório, o resto é opcional e ajuda a equipe. Os dados ficam salvos para os próximos pedidos.</span>
      <label>Nome da empresa <span class="obrig">*</span></label><input type="text" data-f="nome_cliente" value="${esc(c.nome_cliente)}" placeholder="Ex.: Padaria Pão Quente" autocomplete="off">
      <div class="sug-cli oculto" data-sug></div><div class="dica-cli" data-dica></div>
      <div class="linha"><div><label>CNPJ (opcional)</label><input type="text" inputmode="numeric" data-num="cnpj" data-f="cnpj" value="${esc(c.cnpj || '')}" placeholder="00.000.000/0000-00"></div>
        <div><label>Cidade / UF (opcional)</label><input type="text" data-f="cidade" value="${esc(c.cidade)}" placeholder="Ex.: Goiânia - GO"></div></div>
      <div class="linha"><div><label>Contato (opcional)</label><input type="text" data-f="contato" value="${esc(c.contato || '')}" placeholder="Quem atende"></div>
        <div><label>Telefone (opcional)</label><input type="tel" data-num="tel" data-f="telefone" value="${esc(c.telefone || '')}" placeholder="(34) 99999-9999"></div></div></div>` : ''}
    ${tp === 'amostra' || tp === 'peca' ? `<span class="rot-campo">Para quê?</span>
    <div class="chips" data-fin>${Object.entries(tp === 'peca' ? FINALIDADE_PECA : FINALIDADE).map(([k, v]) => `<button type="button" class="chip ${c.finalidade === k ? 'ativo' : ''}" data-v="${k}">${v}</button>`).join('')}</div>` : ''}
    ${tp === 'amostra' && c.finalidade === 'brinde' ? `<div class="dest-brinde">
      <label>Ocasião <span class="obrig">*</span></label>
      <div class="chips" data-boc>${Object.entries(BRINDE_OCASIAO).map(([k, v]) => `<button type="button" class="chip ${c.brinde_ocasiao === k ? 'ativo' : ''}" data-v="${k}">${v}</button>`).join('')}</div>
      <div class="linha"><div style="flex:0 0 14rem"><label>Quantas pessoas vão receber? <span class="obrig">*</span></label><input type="number" min="1" max="100000" inputmode="numeric" data-num="int" data-f="brinde_pessoas" value="${esc(c.brinde_pessoas || '')}" placeholder="Ex.: 15"></div></div>
      <label>Tamanho da empresa <span class="obrig">*</span></label>
      <div class="chips" data-bporte>${Object.entries(BRINDE_PORTE).map(([k, v]) => `<button type="button" class="chip ${c.brinde_porte === k ? 'ativo' : ''}" data-v="${k}">${v}</button>`).join('')}</div>
      <label>Para que é o brinde? <span class="obrig">*</span></label>
      <textarea data-f="motivo" rows="3" placeholder="Ex.: treinamento da equipe de limpeza do hotel" required>${esc(c.motivo)}</textarea>
      <div class="dica-cli">Tudo obrigatório: ajuda a diretoria a entender o tamanho do brinde.</div>
      <div data-av-brinde>${avisoBrindeHTML(c)}</div></div>
    <div class="linha"><div><label>Para quando? (opcional)</label><input type="date" data-f="data_teste" min="${hojeISO(-30)}" value="${esc(c.data_teste)}"></div></div>`
    : `<div class="linha">
      <div><label>${rotData(c)}</label><input type="date" data-f="data_teste" min="${hojeISO(-30)}" value="${esc(c.data_teste)}"></div>
      <div style="flex:2"><label>${ROT_MOT[tp]} <span class="obrig">*</span></label><input type="text" data-f="motivo" value="${esc(c.motivo)}" placeholder="${PH_MOT[tp]}" required></div>
    </div>`}
    <span class="rot-campo" style="margin-top:1.5rem">${{ amostra: 'Produtos', peca: 'Peças', divulgacao: 'Banners e adesivos' }[tp]}</span>
    <div class="itens-sel"></div>
    <div class="area-add"></div>
    ${i > 0 && form.clientes[i - 1].itens.length ? '<div class="acoes" style="margin-top:.5rem"><button type="button" class="link-sub" data-copiar>Copiar itens do cliente anterior</button></div>' : ''}
  </div>`).join('');
  atualizarListasClientes();
  $$('.cliente', box).forEach((el) => ligarCliente(el, form.clientes[+el.dataset.i]));
  $$('[data-rem-cli]', box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmar('Remover este cliente e os itens dele?', { titulo: 'Remover cliente', ok: 'Remover', perigo: true }))) return;
    form.clientes.splice(+b.dataset.remCli, 1); salvarRascunho(); desenharClientes();
  }));
}

// estoque da sala: quanto tem disponível de cada item do Folder e a lista de banners e adesivos prontos
let EST = null, estCarregando = null;
function carregarEstoque(forcar = false) {
  if (estCarregando && !forcar) return estCarregando;
  estCarregando = api('estoque/disponivel', { token }).then((r) => (EST = r)).catch(() => (EST = { disp: {}, lista: [], falhou: true }));
  return estCarregando;
}
// chave do item no estoque (igual ao servidor): só o que vai no Folder
function chaveEst(it) {
  const cat = it.categoria || 'amostra';
  if (cat === 'camiseta') return MODELOS_CAM[it.modelo] ? `cam:${it.modelo}:${it.tamanho}` : null;
  if (cat === 'banner' || cat === 'adesivo') return it.estoque_chave || null;
  if (cat === 'peca') return it.cod_produto && !PECAS_CIF.includes(Number(it.cod_produto)) ? 'p:' + it.cod_produto : null;
  if (cat === 'amostra') return it.cod_produto && qtdFolder(it) > 0 ? 'p:' + it.cod_produto : null;
  return null;
}
// quantas unidades deste item vão no Folder (amostra: só o avulso, que não fecha caixa, menor que 10L e não vendido em KG)
function qtdFolder(it) {
  const cat = it.categoria || 'amostra', q = Number(it.qtd) || 0;
  if (cat !== 'amostra') return q;
  if (it.unidade === 'CX' || soCaixa(it.descricao) || litrosDe(embDe(it.descricao).vol) >= 10 || kgCif(it.descricao)) return 0;
  const n = porCaixa(it.descricao); return n >= 2 ? q % n : q;
}
const nomePeca = (p) => (EST && EST.nomes && EST.nomes['p:' + p.c]) || p.d; // nome do estoque da sala, se a equipe renomeou
const dispSala = (ch) => (EST && EST.disp && ch in EST.disp ? EST.disp[ch] : 0);
// aviso embaixo do item: tem na sala ou vai por FOB
function salaHTML(it, c) {
  if (!EST || EST.falhou) return '';
  const ch = chaveEst(it); if (!ch) return '';
  const pedido = c ? c.itens.filter((x) => chaveEst(x) === ch).reduce((a, x) => a + qtdFolder(x), 0) : qtdFolder(it);
  const d = dispSala(ch);
  if (!d) return `<div class="sala-it sem"><span class="pt"></span><span><b>Sem estoque na sala.</b> Pode pedir: vai por FOB e pode demorar mais.</span></div>`;
  if (pedido > d) return `<div class="sala-it parcial"><span class="pt"></span><span><b>Na sala: ${d} un.</b> O que passar disso vai por FOB e pode demorar mais.</span></div>`;
  return `<div class="sala-it ok"><span class="pt"></span><span><b>Na sala: ${d} un.</b></span></div>`;
}
const tagSala = (ch) => (!EST || EST.falhou || !ch ? '' : dispSala(ch) ? `<span class="sala-tag ok">Na sala: ${dispSala(ch)}</span>` : '<span class="sala-tag sem">Sem estoque na sala</span>');
// ---------- itens ----------
function itemHTML(it, j, c) {
  const cat = it.categoria || 'amostra';
  const e = it.emb || embDe(it.descricao);
  const multi = e.tipo === 'multi';
  let seg = '';
  if (cat === 'amostra' && semCaixa(it.descricao) && it.unidade === 'CX') it.unidade = 'UN';
  // o técnico pede só em unidades (BB): o site calcula as caixas (4 BB = 1 cx; 12 em 1 cx nos menores, pelo nome do produto)
  if (cat === 'amostra' && multi && !soCaixa(it.descricao) && it.unidade === 'CX') { it.qtd = Number(it.qtd) * e.n; it.unidade = 'UN'; }
  if (cat === 'amostra' && multi && !soCaixa(it.descricao)) {
    seg = `<div class="seg"><button type="button" data-u="UN" class="ativo">Unid. ${esc(e.vol)}</button></div>`;
  } else if (cat === 'amostra') {
    const un = `<button type="button" data-u="UN" class="${it.unidade === 'UN' ? 'ativo' : ''}">${multi ? 'Unid. ' + esc(e.vol) : 'Unidade'}</button>`;
    const cx = `<button type="button" data-u="CX" class="${it.unidade === 'CX' ? 'ativo' : ''}">${multi ? 'Caixa ' + e.n + 'x' + esc(e.vol) : 'Caixa'}</button>`;
    seg = `<div class="seg">${soCaixa(it.descricao) ? cx : semCaixa(it.descricao) ? un : un + cx}</div>`;
  } else if (cat === 'camiseta') seg = `<span class="tam-it">Tamanho <b>${esc(it.tamanho)}</b></span>`;
  const nome = cat === 'camiseta' ? nomeCamiseta(it) : nomeLimpo(it.descricao, cat);
  const meta = [it.cod_produto ? 'Cód. ' + it.cod_produto : it.fora_catalogo && (cat === 'amostra' || cat === 'peca') ? 'Fora do catálogo' : '', it.fornecedor ? 'Fornecedor ' + esc(it.fornecedor) : '', it.detalhe ? esc(it.detalhe) : ''].filter(Boolean).join(' · ');
  return `<div class="it" data-j="${j}">
    <div class="desc">${TIPOS[form.tipo].cats.length > 1 ? tagCat(cat) : ''}${esc(nome)}<small>${meta}</small></div>
    <div class="ctrl">
      <div class="qtd"><button type="button" data-q="-1" aria-label="Menos">−</button><input type="number" min="1" step="1" inputmode="numeric" data-num="int" value="${fmtQtd(it.qtd)}" data-qv aria-label="Quantidade"><button type="button" data-q="1" aria-label="Mais">+</button></div>
      ${seg}
      <button type="button" class="rem" data-rem>Remover</button>
    </div><div class="conv" data-conv>${textoConversao(it)}</div><div data-sala>${salaHTML(it, c)}</div>${avisoRepHTML(it, c)}</div>`;
}
function ligarCliente(el, c) {
  $$('[data-f]', el).forEach((inp) => {
    const f = inp.dataset.f;
    const ev = inp.type === 'checkbox' || inp.type === 'date' ? 'change' : 'input';
    inp.addEventListener(ev, () => {
      c[f] = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (f === 'nome_cliente' && c.sem_cadastro) sugerirNovos(el, c, inp);
      else if (f === 'cod_cliente' || f === 'nome_cliente') mostrarSugestoes(el, c, inp, f === 'cod_cliente');
      if (f === 'cod_cliente') {
        const n = nomeDoCliente(inp.value.trim());
        if (n) { c.nome_cliente = n; $('[data-f=nome_cliente]', el).value = n; $('[data-dica]', el).textContent = '✓ Cliente encontrado.'; $('[data-sug]', el).classList.add('oculto'); }
        else avisoClienteNovo(el, c);
      }
      if (f === 'motivo') inp.classList.remove('erro');
      if (f === 'brinde_pessoas') { inp.classList.remove('erro'); atualizarAvisoBrinde(el, c); }
      salvarRascunho();
      if (f === 'sem_cadastro') { if (c.sem_cadastro) c.cod_cliente = ''; desenharClientes(); }
    });
  });
  $$('[data-f=cod_cliente], [data-f=nome_cliente]', el).forEach((inp) => inp.addEventListener('blur', () => setTimeout(() => { const s = $('[data-sug]', el); if (s) s.classList.add('oculto'); }, 200)));
  $$('[data-fin] .chip', el).forEach((b) => (b.onclick = () => {
    const mudouBrinde = (c.finalidade === 'brinde') !== (b.dataset.v === 'brinde') || form.tipo === 'peca'; // peça: muda o rótulo da data
    c.finalidade = b.dataset.v; salvarRascunho();
    if (mudouBrinde) { desenharClientes(); const m = $$('.cliente')[+el.dataset.i]; if (m && c.finalidade === 'brinde') $('[data-f=motivo]', m).focus(); return; } // brinde troca o campo do motivo
    $$('[data-fin] .chip', el).forEach((x) => x.classList.toggle('ativo', x === b));
  }));
  [['boc', 'brinde_ocasiao'], ['bporte', 'brinde_porte']].forEach(([a, campo]) => $$(`[data-${a}] .chip`, el).forEach((b) => (b.onclick = () => {
    c[campo] = b.dataset.v; salvarRascunho();
    $$(`[data-${a}] .chip`, el).forEach((x) => x.classList.toggle('ativo', x === b));
    $(`[data-${a}]`, el).classList.remove('erro');
  })));
  const cp = $('[data-copiar]', el);
  if (cp) cp.onclick = () => {
    const ant = form.clientes[+el.dataset.i - 1];
    ant.itens.forEach((it) => { if (!c.itens.find((x) => mesmoItem(x, it))) c.itens.push({ ...it }); });
    salvarRascunho(); redesenharItens(el, c);
  };
  el._pk = { aberto: !c.itens.length, cat: TIPOS[form.tipo].cats[0], filtro: '', forn: '', tam: '', modelo: '' };
  redesenharItens(el, c);
}
function mostrarSugestoes(el, c, inp, porCodigo) {
  const box = $('[data-sug]', el); if (!box) return;
  const q = inp.value.trim();
  const lista = q.length >= (porCodigo ? 2 : 3) ? sugerirClientes(q, porCodigo) : [];
  if (!lista.length) { box.classList.add('oculto'); return; }
  box.innerHTML = lista.map(([cod, nome, meu]) => `<button type="button" class="sug" data-c="${esc(cod)}"><span class="cod tab">${esc(cod)}</span><span class="nm">${esc(nome)}</span>${meu ? '<span class="meu">sua carteira</span>' : ''}</button>`).join('');
  box.classList.remove('oculto');
  $$('.sug', box).forEach((b) => (b.onmousedown = (e) => {
    e.preventDefault();
    c.cod_cliente = b.dataset.c; c.nome_cliente = nomeDoCliente(b.dataset.c) || '';
    $('[data-f=cod_cliente]', el).value = c.cod_cliente; $('[data-f=nome_cliente]', el).value = c.nome_cliente;
    $('[data-dica]', el).textContent = '✓ Cliente encontrado.'; box.classList.add('oculto'); salvarRascunho();
  }));
}
// cliente sem cadastro: sugere os que já foram digitados antes e preenche os outros dados
function sugerirNovos(el, c, inp) {
  const box = $('[data-sug]', el); if (!box) return;
  const termos = norm(inp.value).split(' ').filter(Boolean);
  const lista = inp.value.trim().length >= 3 ? NOVOS.filter((x) => termos.every((t) => norm(x.nome).includes(t))).slice(0, 6) : [];
  if (!lista.length) { box.classList.add('oculto'); return; }
  box.innerHTML = lista.map((x, i) => `<button type="button" class="sug" data-n="${i}"><span class="cod">novo</span><span class="nm">${esc(x.nome)}${x.cidade ? ` <small class="sub">· ${esc(x.cidade)}</small>` : ''}</span></button>`).join('');
  box.classList.remove('oculto');
  $$('.sug', box).forEach((b) => (b.onmousedown = (e) => {
    e.preventDefault(); const x = lista[+b.dataset.n];
    Object.assign(c, { nome_cliente: x.nome, cnpj: x.cnpj || '', cidade: x.cidade || '', contato: x.contato || '', telefone: x.telefone || '' });
    salvarRascunho(); box.classList.add('oculto'); desenharClientes();
  }));
}
function avisoClienteNovo(el, c) {
  const cod = String(c.cod_cliente || '').trim();
  $('[data-dica]', el).textContent = /^\d{3,}$/.test(cod) && CLIENTES.lista.length
    ? 'Código não encontrado na base. Confira o número e escreva o nome do cliente: ele entra na base quando você enviar o pedido.'
    : 'Digite o código ou o nome: os clientes cadastrados aparecem para escolher.';
}
const mesmoItem = (a, b) => (a.categoria || 'amostra') === (b.categoria || 'amostra') && (a.cod_produto ? a.cod_produto === b.cod_produto : a.descricao === b.descricao) && (a.tamanho || '') === (b.tamanho || '') && (a.detalhe || '') === (b.detalhe || '');
function incluirItem(el, c, novo) {
  const ja = c.itens.find((x) => mesmoItem(x, novo));
  if (ja) ja.qtd = Number(ja.qtd) + Number(novo.qtd || 1);
  else c.itens.push({ qtd: 1, unidade: 'UN', fora_catalogo: false, ...novo });
  salvarRascunho(); toast(ja ? 'Quantidade aumentada' : 'Item adicionado', 'ok');
  el._pk.aberto = false; redesenharItens(el, c);
}
function redesenharItens(el, c) {
  if (!EST) carregarEstoque().then(() => { if (el.isConnected) redesenharItens(el, c); });
  // itens do Kit Indy Studio: uma faixa antes do primeiro, com o botão para tirar o kit inteiro de uma vez
  const nKit = c.itens.filter((i) => i.kit === 'indy').length;
  let faixa = false;
  $('.itens-sel', el).innerHTML = c.itens.map((it, j) => {
    let h = '';
    if (it.kit === 'indy' && !faixa) { faixa = true; h = `<div class="kit-faixa"><div><b>Kit Indy Studio</b><span>${nKit} ite${nKit === 1 ? 'm' : 'ns'} do kit neste cliente</span></div><button type="button" class="pilula vermelha peq" data-tirar-kit="indy">Remover kit inteiro</button></div>`; }
    return h + itemHTML(it, j, c);
  }).join('');
  const tk = $('[data-tirar-kit]', el);
  if (tk) tk.onclick = async () => {
    if (!(await confirmar(`Remover os ${nKit} itens do Kit Indy Studio deste cliente?`, { titulo: 'Remover kit', ok: 'Remover kit', perigo: true }))) return;
    c.itens = c.itens.filter((i) => i.kit !== 'indy');
    salvarRascunho(); toast('Kit Indy Studio removido', 'ok'); redesenharItens(el, c);
  };
  ligarItens(el, c);
  desenharSeletor(el, c);
  atualizarAvisoBrinde(el, c);
}
function ligarItens(el, c) {
  $$('.it', el).forEach((row) => {
    const it = c.itens[+row.dataset.j];
    const inp = $('[data-qv]', row);
    const conv = () => { atualizarAvisoBrinde(el, c); const cv = $('[data-conv]', row); if (cv) cv.innerHTML = textoConversao(it); $$('.it', el).forEach((r2) => { const x = c.itens[+r2.dataset.j], sl = $('[data-sala]', r2); if (x && sl) sl.innerHTML = salaHTML(x, c); }); };
    $$('[data-q]', row).forEach((b) => (b.onclick = () => { it.qtd = Math.max(1, Number(it.qtd) + Number(b.dataset.q)); inp.value = fmtQtd(it.qtd); salvarRascunho(); conv(); }));
    inp.onchange = () => { it.qtd = Math.max(1, Math.min(999, Number(inp.value.replace(',', '.')) || 1)); inp.value = fmtQtd(it.qtd); salvarRascunho(); conv(); };
    $$('[data-u]', row).forEach((b) => (b.onclick = () => { it.unidade = b.dataset.u; $$('[data-u]', row).forEach((x) => x.classList.toggle('ativo', x === b)); salvarRascunho(); conv(); }));
    const mr = $('[data-mrep]', row);
    if (mr) mr.oninput = () => { it.motivo_rep = mr.value; mr.classList.remove('erro'); salvarRascunho(); };
    $('[data-rem]', row).onclick = () => { c.itens.splice(+row.dataset.j, 1); if (!c.itens.length) el._pk.aberto = true; salvarRascunho(); redesenharItens(el, c); };
  });
}

// seletor de itens: abas por categoria, aparece embaixo dos itens
const PLACEHOLDER = { epi: 'Ex.: Bota de segurança nº 41, luva nitrílica M, óculos', banner: 'Ex.: Banner linha Profissional 80x120 cm' };
const ROT_ADD = { amostra: ['Adicionar produto', 'Adicionar mais um produto', 'Busque pelo nome ou código'], peca: ['Adicionar peça', 'Adicionar mais uma peça', 'Escolha pelo fornecedor ou busque'],
  banner: ['Adicionar item', 'Adicionar mais um item', 'Banner ou adesivo'], material: ['Adicionar item', 'Adicionar mais um item', "EPI's ou camisetas"],
  ferramenta: ['Adicionar ferramenta', 'Adicionar outra ferramenta', 'Parafusadeira, chave de fenda, chave philips…'] };
function desenharSeletor(el, c) {
  const area = $('.area-add', el), pk = el._pk;
  if (!pk.aberto) {
    const ra = ROT_ADD[form.tipo === 'divulgacao' ? 'banner' : form.tipo];
    area.innerHTML = `<button type="button" class="btn-add-item" data-abrir><span class="mais">${ICONES.mais}</span><span><b>${c.itens.length ? ra[1] : ra[0]}</b><small>${ra[2]}</small></span></button>`;
    $('[data-abrir]', area).onclick = () => { pk.aberto = true; desenharSeletor(el, c); const b = $('.busca, .txt-livre', area); if (b) b.focus(); };
    return;
  }
  let corpo = '';
  if (pk.cat === 'amostra' && pk.kits) {
    // aba Kits: o Indy Studio entra item por item; o Bianco é um produto só (já é kit no Sankhya)
    corpo = `<div class="lista-kits">${KITS.map((k) => {
      const prods = k.itens ? k.itens.map((x) => PRODUTOS.find((p) => p.c === x)).filter(Boolean) : [k.produto];
      const ja = prods.length && prods.every((p) => c.itens.some((i) => i.cod_produto === p.c));
      return `<div class="kit-card"><div class="kit-txt"><b>${esc(k.nome)}</b><span>${esc(k.sub)}${k.produto ? ` · Cód. ${k.produto.c}` : ''}</span>
          <small>${k.itens ? prods.map((p) => esc(KIT_INDY_NOMES[p.c] || nomeLimpo(p.d).split(' ')[0])).join(' · ') : ''}${k.produto ? tagSala('p:' + k.produto.c) : ''}</small></div>
        ${ja ? '<span class="sala-tag ok kit-ja">Kit no pedido</span>' : pilula('Adicionar kit', { cls: 'escura peq', attrs: `data-kit="${k.id}"` })}</div>`;
    }).join('')}</div>`;
  } else if (pk.cat === 'amostra' || pk.cat === 'peca') {
    const chips = pk.cat === 'amostra'
      ? [['', 'Todos'], ['sala', 'Tem na sala'], ['5L', 'Só 5L'], ...LINHAS.map((l) => [l, l])].map(([v, r]) => `<button type="button" class="chip ${pk.filtro === v ? 'ativo' : ''}" data-fl="${esc(v)}">${esc(r)}</button>`).join('')
      : [['', 'Todos'], ['__sala', 'Tem na sala'], ...FORNECEDORES.map((f) => [f, f])].map(([v, r]) => `<button type="button" class="chip ${pk.forn === v ? 'ativo' : ''}" data-fo="${esc(v)}">${esc(r)}${v && v !== '__sala' ? ` <span class="n">${PECAS.filter((p) => p.f === v).length}</span>` : ''}</button>`).join('');
    corpo = `<input type="search" class="busca" placeholder="${pk.cat === 'amostra' ? 'Buscar produto por nome ou código…' : 'Buscar peça por nome ou código…'}" autocomplete="off">
      ${pk.cat === 'peca' ? '<span class="rot-mini">Fornecedor</span>' : ''}
      <div class="chips filtros" style="margin-top:.6rem">${chips}</div>
      <div class="resultados"></div>
      <button type="button" class="link-sub" data-outro style="margin-top:.6rem">Não achou? Adicionar item que não está na lista</button>`;
  } else if (pk.cat === 'camiseta') {
    // modelos: a polo azul vai direto pelo sistema; as outras saem do estoque da sala (mostra quantas tem; sem estoque ainda pode pedir, vai por FOB)
    if (!EST) { corpo = '<p class="sub" style="margin:0">Carregando as camisetas…</p>'; carregarEstoque().then(() => desenharSeletor(el, c)); }
    else {
      const mods = Object.keys(NOMES_CAMISETA).map((m) => ({ modelo: m, nome: NOMES_CAMISETA[m], tams: MODELOS_CAM[m] || CAMISETAS.map((x) => x.t), estoque: !!MODELOS_CAM[m] }));
      const mo = mods.find((x) => x.modelo === pk.modelo);
      const noCarrinho = (m, t) => c.itens.filter((i) => i.categoria === 'camiseta' && (i.modelo || 'polo_start') === m && i.tamanho === t).reduce((a, i) => a + Number(i.qtd), 0);
      const disp = (m, t) => Math.max(0, dispSala(`cam:${m.modelo}:${t}`) - noCarrinho(m.modelo, t));
      corpo = `<span class="rot-mini" style="margin-top:0">Modelo</span>
        <div class="chips">${mods.map((m) => `<button type="button" class="chip ${pk.modelo === m.modelo ? 'ativo' : ''}" data-mod="${m.modelo}">${esc(m.nome)}</button>`).join('')}</div>
        ${mo ? `<p class="sub" style="margin:.5rem 0 0">${mo.estoque ? 'Sai do estoque da sala. Sem estoque você ainda pode pedir: vai por FOB e pode demorar mais.' : 'Vai direto pelo sistema.'}</p>
          <span class="rot-mini">Tamanho</span>
          <div class="chips" data-tams>${mo.tams.map((t) => { const d = mo.estoque ? disp(mo, t) : 0; return `<button type="button" class="chip tam ${pk.tam === t ? 'ativo' : ''} ${mo.estoque && !d ? 'sem-est' : ''}" data-t="${t}">${t}${mo.estoque ? ` <span class="n">${d ? 'na sala: ' + d : 'sem estoque'}</span>` : ''}</button>`; }).join('')}</div>
          <div class="linha" style="align-items:flex-end;margin-top:.75rem"><div style="flex:0 0 7rem"><label>Quantidade</label><input type="number" min="1" max="99" value="1" inputmode="numeric" data-num="int" class="qtd-livre"></div>
            <div>${pilula('Adicionar camiseta', { cls: 'escura peq', id: 'add-livre' })}</div></div>` : '<p class="sub" style="margin:.5rem 0 0">Escolha o modelo.</p>'}`;
    }
  } else if (pk.cat === 'ferramenta') {
    corpo = `<label>Ferramenta <span class="obrig">*</span></label><input type="text" class="txt-livre" placeholder="Ex.: Parafusadeira a bateria" maxlength="120">
      <label>Para que você precisa? <span class="obrig">*</span></label><input type="text" class="txt-pq" placeholder="Ex.: instalar os dosadores nos clientes da rota" maxlength="200">
      <div class="linha" style="align-items:flex-end;margin-top:.25rem"><div style="flex:0 0 7rem"><label>Quantidade</label><input type="number" min="1" max="99" value="1" inputmode="numeric" data-num="int" class="qtd-livre"></div>
        <div>${pilula('Adicionar ferramenta', { cls: 'escura peq', id: 'add-livre' })}</div></div>`;
  } else if ((pk.cat === 'banner' || pk.cat === 'adesivo') && !pk.livre) {
    // banners e adesivos prontos da sala (lista que a equipe cadastra); o adesivo personalizado continua indo para a gráfica
    if (!EST) { corpo = '<p class="sub" style="margin:0">Carregando…</p>'; carregarEstoque().then(() => desenharSeletor(el, c)); }
    else {
      const lst = (EST.lista || []).filter((x) => x.categoria === pk.cat);
      const ja = (ch) => c.itens.filter((i) => i.estoque_chave === ch).reduce((a, i) => a + Number(i.qtd), 0);
      corpo = `<span class="rot-mini" style="margin-top:0">${pk.cat === 'banner' ? 'Banners da sala' : 'Adesivos prontos da sala'}</span>
        ${lst.length ? `<div class="lista-sala">${lst.map((x) => { const d = Math.max(0, x.disp - ja(x.chave)); return `<button type="button" class="it-sala ${pk.sel === x.chave ? 'ativo' : ''}" data-sel="${esc(x.chave)}"><span class="nm">${esc(x.nome)}${x.embalagem ? `<small>${esc(x.embalagem)}</small>` : ''}</span>${d ? `<span class="sala-tag ok">Na sala: ${d}</span>` : '<span class="sala-tag sem">Sem estoque</span>'}</button>`; }).join('')}</div>`
          : `<p class="sub" style="margin:.4rem 0 0">A equipe ainda não cadastrou ${pk.cat === 'banner' ? 'banners' : 'adesivos prontos'} na sala.</p>`}
        ${pk.sel ? `${dispSala(pk.sel) - ja(pk.sel) > 0 ? '' : '<div class="sala-it sem" style="margin-top:.6rem"><span class="pt"></span><span><b>Sem estoque na sala.</b> Pode pedir: vai por FOB e pode demorar mais.</span></div>'}
          <div class="linha" style="align-items:flex-end;margin-top:.75rem"><div style="flex:0 0 7rem"><label>Quantidade</label><input type="number" min="1" max="999" value="1" inputmode="numeric" data-num="int" class="qtd-livre"></div>
          <div>${pilula(pk.cat === 'banner' ? 'Adicionar banner' : 'Adicionar adesivo', { cls: 'escura peq', id: 'add-livre' })}</div></div>` : ''}
        <button type="button" class="link-sub" data-livre style="margin-top:.85rem">${pk.cat === 'banner' ? 'Não achou? Descrever outro banner' : 'Precisa de um adesivo personalizado? (vai para a gráfica)'}</button>`;
    }
  } else if (pk.cat === 'adesivo') {
    corpo = `<button type="button" class="link-sub" data-lista style="margin:0 0 .6rem">← Voltar para os adesivos prontos da sala</button>
      <label>O que precisa estar escrito no adesivo? <span class="obrig">*</span></label><input type="text" class="txt-livre" placeholder="Ex.: SABONETE ÁLCOOL" maxlength="120">
      <label>Onde vai colar? (opcional)</label><input type="text" class="txt-onde" placeholder="Ex.: dispenser de sabonete do banheiro" maxlength="120">
      <div class="linha" style="align-items:flex-end;margin-top:.25rem"><div style="flex:0 0 7rem"><label>Quantidade</label><input type="number" min="1" max="999" value="1" inputmode="numeric" data-num="int" class="qtd-livre"></div>
        <div>${pilula('Adicionar adesivo', { cls: 'escura peq', id: 'add-livre' })}</div></div>`;
  } else {
    corpo = `${pk.cat === 'banner' ? '<button type="button" class="link-sub" data-lista style="margin:0 0 .6rem">← Voltar para os banners da sala</button>' : ''}<label>O que você precisa?</label><input type="text" class="txt-livre" placeholder="${PLACEHOLDER[pk.cat]}" maxlength="140">
      <div class="linha" style="align-items:flex-end;margin-top:.25rem"><div style="flex:0 0 7rem"><label>Quantidade</label><input type="number" min="1" max="999" value="1" inputmode="numeric" data-num="int" class="qtd-livre"></div>
        <div>${pilula('Adicionar', { cls: 'escura peq', id: 'add-livre' })}</div></div>`;
  }
  area.innerHTML = `<div class="seletor">
    <div class="sel-topo"><b>${TIPOS[form.tipo].cats.length > 1 ? 'O que você quer adicionar?' : ROT_ADD[form.tipo === 'divulgacao' ? 'banner' : form.tipo][0]}</b>${c.itens.length ? '<button type="button" class="link-sub" data-fechar>Fechar</button>' : ''}</div>
    ${form.tipo === 'amostra' ? `<div class="abas-cat"><button type="button" class="${pk.kits ? '' : 'ativo'}" data-kits="0">Produtos</button><button type="button" class="${pk.kits ? 'ativo' : ''}" data-kits="1">Kits</button></div>` : ''}
    ${TIPOS[form.tipo].cats.length > 1 ? `<div class="abas-cat">${TIPOS[form.tipo].cats.map((k) => `<button type="button" class="${pk.cat === k ? 'ativo' : ''}" data-cat="${k}">${CATEGORIAS[k]}</button>`).join('')}</div>` : ''}
    <div class="sel-corpo">${corpo}</div></div>`;
  const f = $('[data-fechar]', area); if (f) f.onclick = () => { pk.aberto = false; desenharSeletor(el, c); };
  $$('[data-cat]', area).forEach((b) => (b.onclick = () => { pk.cat = b.dataset.cat; pk.livre = false; pk.sel = ''; if (['camiseta', 'banner', 'adesivo'].includes(pk.cat)) carregarEstoque(true).then(() => el.isConnected && desenharSeletor(el, c)); desenharSeletor(el, c); const x = $('.busca, .txt-livre', area); if (x) x.focus(); }));
  $$('[data-kits]', area).forEach((b) => (b.onclick = () => { pk.kits = b.dataset.kits === '1'; desenharSeletor(el, c); const x = $('.busca', area); if (x) x.focus(); }));
  $$('[data-kit]', area).forEach((b) => (b.onclick = () => {
    const k = KITS.find((x) => x.id === b.dataset.kit); if (!k) return;
    const prods = k.itens ? k.itens.map((x) => PRODUTOS.find((p) => p.c === x)).filter(Boolean) : [k.produto];
    let n = 0;
    prods.forEach((p) => {
      if (c.itens.some((i) => i.cod_produto === p.c)) return; // já estava no pedido: não soma
      c.itens.push({ categoria: 'amostra', cod_produto: p.c, descricao: p.d, qtd: 1, unidade: 'UN', fora_catalogo: false, ...(k.itens ? { kit: k.id } : {}) }); n++;
    });
    salvarRascunho(); toast(n ? `${k.nome} adicionado${k.itens ? ` (${n} itens)` : ''}` : 'Esse kit já estava no pedido', 'ok');
    pk.aberto = false; redesenharItens(el, c);
  }));
  if (pk.cat === 'amostra' && pk.kits) { /* aba de kits: sem busca */ }
  else if (pk.cat === 'amostra' || pk.cat === 'peca') ligarBusca(el, c, area);
  else {
    $$('[data-t]', area).forEach((b) => (b.onclick = () => { pk.tam = b.dataset.t; if (pk.cat === 'camiseta') return desenharSeletor(el, c); $$('[data-t]', area).forEach((x) => x.classList.toggle('ativo', x === b)); }));
    $$('[data-mod]', area).forEach((b) => (b.onclick = () => { pk.modelo = b.dataset.mod; pk.tam = ''; desenharSeletor(el, c); }));
    $$('[data-sel]', area).forEach((b) => (b.onclick = () => { pk.sel = b.dataset.sel; desenharSeletor(el, c); const q = $('.qtd-livre', area); if (q) q.focus(); }));
    const lv = $('[data-livre]', area); if (lv) lv.onclick = () => { pk.livre = true; pk.sel = ''; desenharSeletor(el, c); const x = $('.txt-livre', area); if (x) x.focus(); };
    const vl = $('[data-lista]', area); if (vl) vl.onclick = () => { pk.livre = false; desenharSeletor(el, c); };
    const txtIn = $('.txt-livre', area) || { value: '', focus() {}, set onkeydown(_) {} };
    const add = () => {
      if (!$('.qtd-livre', area)) return;
      const qtd = Math.max(1, Math.min(999, parseInt($('.qtd-livre', area).value, 10) || 1));
      const t = txtIn.value.trim().toUpperCase();
      if ((pk.cat === 'banner' || pk.cat === 'adesivo') && pk.sel && !pk.livre) {
        const x = (EST.lista || []).find((y) => y.chave === pk.sel); if (!x) return;
        incluirItem(el, c, { categoria: pk.cat, estoque_chave: x.chave, descricao: x.nome, detalhe: x.embalagem || '', qtd });
        pk.sel = '';
      } else if (pk.cat === 'camiseta') {
        if (!pk.modelo) return toast('Escolha o modelo da camiseta.', 'erro');
        if (!pk.tam) return toast('Escolha o tamanho da camiseta.', 'erro');
        if (MODELOS_CAM[pk.modelo]) {
          incluirItem(el, c, { categoria: 'camiseta', modelo: pk.modelo, cod_produto: null, descricao: `${NOMES_CAMISETA[pk.modelo].toUpperCase()} TAM ${pk.tam}`, tamanho: pk.tam, qtd });
        } else {
          const cm = CAMISETAS.find((x) => x.t === pk.tam);
          incluirItem(el, c, { categoria: 'camiseta', modelo: 'polo_start', cod_produto: cm.c, descricao: cm.d, tamanho: pk.tam, qtd });
        }
      } else if (pk.cat === 'ferramenta') {
        if (!t) { txtIn.focus(); return toast('Escreva qual ferramenta você precisa.', 'erro'); }
        const pq = $('.txt-pq', area).value.trim();
        if (!pq) { $('.txt-pq', area).focus(); return toast('Conte para que você precisa da ferramenta.', 'erro'); }
        incluirItem(el, c, { categoria: 'ferramenta', descricao: t, detalhe: 'Para: ' + pq, qtd, fora_catalogo: true });
      } else if (pk.cat === 'adesivo') {
        if (!t) { txtIn.focus(); return toast('Escreva o texto do adesivo.', 'erro'); }
        const onde = $('.txt-onde', area).value.trim();
        incluirItem(el, c, { categoria: 'adesivo', descricao: 'ADESIVO PERSONALIZADO', detalhe: `Escrito: "${t}"${onde ? ' · Colar em: ' + onde : ''}`, qtd, fora_catalogo: true });
      } else {
        if (!t) { txtIn.focus(); return toast('Descreva o item.', 'erro'); }
        incluirItem(el, c, { categoria: pk.cat, descricao: t, qtd, fora_catalogo: true });
      }
    };
    const btAdd = $('#add-livre', area); if (btAdd) btAdd.onclick = add;
    txtIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  }
}
function ligarBusca(el, c, area) {
  const pk = el._pk, busca = $('.busca', area), res = $('.resultados', area);
  const ehPeca = pk.cat === 'peca';
  const avulsoP = (p) => { const e = p.e || embDe(p.d); return !soCaixa(p.d) && litrosDe(e.vol) < 10 && !kgCif(p.d); }; // o que pode ir avulso no Folder
  const linhaRes = (p) => {
    if (ehPeca) return `<div class="res" data-c="${p.c}"><span class="cod">${p.sc ? 's/ cód.' : p.c}</span><div><div>${esc(nomePeca(p))}</div><div class="lin">${esc(p.f)}${PECAS_CIF.includes(p.c) || p.sc ? '' : ' ' + tagSala('p:' + p.c)}</div></div></div>`;
    const e = p.e || embDe(p.d);
    const emb = soCaixa(p.d) ? `caixa ${e.n ? e.n + 'x' : ''}${e.vol}` : e.tipo === 'multi' ? `${e.vol} · caixa ${e.n}x${e.vol}` : e.vol;
    const avulso = avulsoP(p);
    return `<div class="res" data-c="${p.c}"><span class="cod">${p.c}</span><div><div>${esc(nomeLimpo(p.d))} ${emb ? `<span class="emb">${esc(emb)}</span>` : ''}</div><div class="lin">${esc(p.l.join(' · '))}${avulso ? ' ' + tagSala('p:' + p.c) : ''}</div></div></div>`;
  };
  const mostrar = () => {
    const termos = norm(busca.value).split(/\s+/).filter(Boolean);
    let lista;
    if (ehPeca) {
      if (!termos.length && !pk.forn) { // visão inicial: as que ele mais pede + um cartão por fornecedor
        const minhas = MAIS.filter((x) => x.cat === 'peca').map((x) => PECAS.find((p) => p.c === x.c)).filter(Boolean).slice(0, 5);
        res.innerHTML = (minhas.length ? `<div class="res-cab">Você mais pede</div>${minhas.map(linhaRes).join('')}<div class="res-cab">Fornecedores</div>` : '') + `<div class="grade-forn">${FORNECEDORES.map((f) => `<button type="button" class="forn" data-ir-forn="${esc(f)}"><b>${esc(f)}</b><span>${PECAS.filter((p) => p.f === f).length} peças</span></button>`).join('')}</div>`;
        $$('[data-ir-forn]', res).forEach((b) => (b.onclick = () => { pk.forn = b.dataset.irForn; desenharSeletor(el, c); }));
        return;
      }
      const naSala = pk.forn === '__sala';
      if (naSala && !EST) { res.innerHTML = '<div class="res sub">Carregando o estoque da sala…</div>'; return; }
      lista = buscaInteligente(PECAS, termos, (p) => p.d + ' ' + p.f + (nomePeca(p) === p.d ? '' : ' ' + nomePeca(p)), (p) => (p.sc ? '' : p.c))
        .filter((p) => (naSala ? !PECAS_CIF.includes(p.c) && dispSala('p:' + p.c) > 0 : !pk.forn || p.f === pk.forn));
      if (naSala && !lista.length) { res.innerHTML = `<div class="res sub">${termos.length ? 'Nenhuma peça com esse nome tem na sala agora.' : 'A sala está sem peças disponíveis agora.'}</div>`; return; }
    } else {
      if (!termos.length && !pk.filtro) { // sem busca: mostra os produtos que o técnico mais pede (se houver)
        const meus = MAIS.filter((x) => x.cat === 'amostra').map((x) => PRODUTOS.find((p) => p.c === x.c)).filter(Boolean).slice(0, 6);
        res.innerHTML = meus.length ? `<div class="res-cab">Você mais pede</div>${meus.map(linhaRes).join('')}` : '';
        return;
      }
      lista = buscaInteligente(PRODUTOS, termos, (p) => p.d, (p) => p.c);
      if (pk.filtro === 'sala') { // só o que tem disponível na sala agora (itens que vão avulsos no Folder)
        if (!EST) { res.innerHTML = '<div class="res sub">Carregando o estoque da sala…</div>'; return; }
        lista = lista.filter((p) => avulsoP(p) && dispSala('p:' + p.c) > 0);
        if (!lista.length) { res.innerHTML = `<div class="res sub">${termos.length ? 'Nenhum produto com esse nome tem na sala agora.' : 'A sala está sem produtos disponíveis agora.'}</div>`; return; }
      } else if (pk.filtro === '5L') lista = lista.filter((p) => p.e && p.e.vol === '5L');
      else if (pk.filtro) lista = lista.filter((p) => p.l.includes(pk.filtro));
    }
    const lim = ehPeca ? 80 : 40;
    res.innerHTML = lista.slice(0, lim).map(linhaRes).join('') || `<div class="res" data-outro-busca><span>Nada encontrado. <b>Adicionar "${esc(busca.value)}" como item fora da lista</b></span></div>`;
    if (lista.length > lim) res.innerHTML += `<div class="res sub">Mostrando ${lim} de ${lista.length}. Digite mais para filtrar.</div>`;
  };
  busca.addEventListener('input', mostrar);
  if (!EST) carregarEstoque().then(() => { if (res.isConnected) mostrar(); });
  $$('[data-fl]', area).forEach((b) => (b.onclick = () => { pk.filtro = b.dataset.fl; $$('[data-fl]', area).forEach((x) => x.classList.toggle('ativo', x === b)); mostrar(); }));
  $$('[data-fo]', area).forEach((b) => (b.onclick = () => { pk.forn = b.dataset.fo; $$('[data-fo]', area).forEach((x) => x.classList.toggle('ativo', x === b)); mostrar(); }));
  res.addEventListener('click', (e) => {
    const r = e.target.closest('.res'); if (!r) return;
    if (r.hasAttribute('data-outro-busca')) { adicionarOutro(el, c, busca.value); return; }
    if (!r.dataset.c) return;
    if (ehPeca) { const p = PECAS.find((x) => x.c == r.dataset.c); incluirItem(el, c, { categoria: 'peca', cod_produto: p.sc ? null : p.c, descricao: nomePeca(p), fornecedor: p.f }); return; }
    const p = PRODUTOS.find((x) => x.c == r.dataset.c);
    incluirItem(el, c, { categoria: 'amostra', cod_produto: p.c, descricao: p.d, unidade: soCaixa(p.d) ? 'CX' : 'UN', emb: p.e });
  });
  $('[data-outro]', area).onclick = () => adicionarOutro(el, c, busca.value);
  mostrar();
}
function adicionarOutro(el, c, texto) {
  const cat = el._pk.cat;
  const corpo = abrirModal('Item fora da lista', `
    <form id="f-outro"><p class="sub">Use para ${cat === 'peca' ? 'peças' : 'produtos'} novos ou que não aparecem na busca.</p>
    <label>Código (se souber)</label><input type="tel" inputmode="numeric" data-num="int" id="o-cod">
    <label>Descrição</label><input type="text" id="o-desc" value="${esc(texto)}" required placeholder="${cat === 'peca' ? 'Ex.: Mangueira de sucção 1/4' : 'Ex.: Sabão querosene Azulim 2L'}">
    <div class="acoes">${pilula('Adicionar item', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Novo item' });
  $('#o-desc', corpo).focus();
  $('#f-outro', corpo).onsubmit = (e) => {
    e.preventDefault();
    const cod = parseInt($('#o-cod').value, 10) || null;
    const peca = cod && PECAS.find((x) => x.c === cod), p = cod && PRODUTOS.find((x) => x.c === cod);
    fecharModal();
    if (peca && cat === 'peca') return incluirItem(el, c, { categoria: 'peca', cod_produto: peca.c, descricao: peca.d, fornecedor: peca.f });
    if (p && cat === 'amostra') return incluirItem(el, c, { categoria: 'amostra', cod_produto: p.c, descricao: p.d, unidade: soCaixa(p.d) ? 'CX' : 'UN', emb: p.e });
    const d = $('#o-desc').value.trim().toUpperCase();
    incluirItem(el, c, { categoria: cat, cod_produto: cod, descricao: d, unidade: cat === 'amostra' && soCaixa(d) ? 'CX' : 'UN', fora_catalogo: true });
  };
}
function validar() {
  if (MODO_EQUIPE && !form.tecnico_id) return 'Escolha o técnico.';
  if (!TIPOS[form.tipo].cliente) return form.clientes[0].itens.length ? faltaMotivoRep() : 'Adicione pelo menos um item.';
  for (const [i, c] of form.clientes.entries()) {
    const n = `Cliente ${i + 1}: `;
    if (!c.sem_cadastro && !/^\d+$/.test(String(c.cod_cliente).trim())) return n + 'informe o código do cliente (ou marque "ainda não tem cadastro").';
    if (!c.nome_cliente.trim()) return n + 'informe o nome do cliente.';
    const brinde = form.tipo === 'amostra' && c.finalidade === 'brinde';
    if (brinde) {
      const m = $$('.cliente')[i];
      if (!BRINDE_OCASIAO[c.brinde_ocasiao]) { const x = m && $('[data-boc]', m); if (x) { x.classList.add('erro'); x.scrollIntoView({ block: 'center' }); } return n + 'escolha a ocasião do brinde.'; }
      if (!(parseInt(c.brinde_pessoas, 10) > 0)) { const x = m && $('[data-f=brinde_pessoas]', m); if (x) { x.classList.add('erro'); x.focus(); } return n + 'informe quantas pessoas vão receber o brinde.'; }
      if (!BRINDE_PORTE[c.brinde_porte]) { const x = m && $('[data-bporte]', m); if (x) { x.classList.add('erro'); x.scrollIntoView({ block: 'center' }); } return n + 'escolha o tamanho da empresa.'; }
    }
    if (!c.data_teste && form.tipo !== 'divulgacao' && !brinde) return n + (form.tipo === 'amostra' ? 'informe a data do teste.' : 'informe a data.');
    if (!String(c.motivo || '').trim()) { const m = $$('.cliente')[i] && $('[data-f=motivo]', $$('.cliente')[i]); if (m) { m.classList.add('erro'); m.focus(); } return n + (brinde ? 'conte para que é o brinde.' : form.tipo === 'amostra' ? 'conte por que esse teste vai ser feito.' : 'conte o motivo do pedido.'); }
    if (!c.itens.length) return n + 'adicione pelo menos um item.';
  }
  return faltaMotivoRep();
}
function revisar() {
  const msg = validar();
  if (msg) { toast(msg, 'erro'); return; }
  const tec = MODO_EQUIPE ? tecnicos.find((t) => t.id == form.tecnico_id) : gmParaOutro() ? TECS_GM.find((t) => t.id == form.para_tecnico_id) : null;
  const corpo = abrirModal('Confira antes de enviar', `
    <div class="grade">
      ${tec ? `<div class="campo"><div class="rot">Técnico</div><div class="val">${esc(tec.nome)}${tec.cod ? ' · ' + tec.cod : ''}</div></div>` : ''}
      <div class="campo"><div class="rot">Tipo do pedido</div><div class="val">${TIPOS[form.tipo].rot}</div></div>
    </div>
    ${TIPOS[form.tipo].cliente ? form.clientes.map((c) => blocoCliente({ ...c, itens: dividirEmCaixas(c.itens), finalidade: form.tipo === 'amostra' ? c.finalidade : form.tipo === 'peca' ? (FINALIDADE_PECA[c.finalidade] ? c.finalidade : 'pecas') : 'divulgacao', cod_cliente: c.sem_cadastro ? '' : c.cod_cliente })).join('')
      : blocoCliente({ finalidade: 'uso_proprio', itens: form.clientes[0].itens })}
    ${form.observacao ? `<p class="sub"><b>Observação:</b> ${esc(form.observacao)}</p>` : ''}
    <div class="acoes" style="justify-content:space-between"><button class="link-sub" id="editar">Voltar e corrigir</button>${pilula('Enviar solicitação', { id: 'enviar', cls: 'escura', seta: 'diag' })}</div>`, { sobr: 'Revisão' });
  $('#editar', corpo).onclick = () => fecharModal();
  $('#enviar', corpo).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; $('span', b).textContent = 'Enviando…';
    try {
      form.clientes.forEach((c) => { c.cliente_novo = !c.sem_cadastro && !!String(c.cod_cliente || '').trim() && !CLIENTES.mapa.has(String(c.cod_cliente).trim()); });
      const r = await api('solicitacoes', { metodo: 'POST', token, corpo: form });
      guardar(chRasc(), null); fecharModal(); telaOk(r.id, r.ids, gmParaOutro() && tec ? tec.nome : null);
    } catch (er) {
      tratarErro(er); b.disabled = false; $('span', b).textContent = 'Enviar solicitação';
      // o servidor achou um pedido repetido que a tela ainda não mostrava: atualiza e abre o campo do motivo
      if (/pedindo de novo/.test(er.message || '')) { fecharModal(); await carregarRep(true); desenharClientes(); setTimeout(() => faltaMotivoRep(), 300); }
    }
  };
}
function telaOk(id, ids, paraOutro) {
  const dois = Array.isArray(ids) && ids.length > 1; // banners e adesivos juntos viram dois pedidos
  app.innerHTML = `${montarCab('nova', true)}
  <div class="shell" style="max-width:34rem;padding-block:4rem;text-align:center">
    <div class="selo-ok" data-r><img src="${LOGO}" alt=""></div>
    <span class="sobr" data-r style="--d:100ms;margin-top:1.5rem">Solicitação enviada</span>
    <div class="resumo-num h2 rev" style="font-size:${dois ? '3.5rem' : '4.5rem'};margin:.5rem 0">${linhas([dois ? ids.map((x) => '#' + x).join(' e ') : `#${id}`], 150)}</div>
    <h2 class="h2" data-r style="--d:250ms;font-size:1.75rem">${dois ? 'Pedidos recebidos!' : 'Pedido recebido!'}</h2>
    ${dois ? `<p class="sub" data-r style="--d:300ms;margin:.75rem auto 0;max-width:36ch">Seu pedido virou dois: <b>#${ids[0]}</b> com os banners, que seguem direto, e <b>#${ids[1]}</b> com os adesivos, que antes passam pela aprovação do modelo e pela gráfica.</p>` : ''}
    ${paraOutro ? `<p class="aviso" data-r style="--d:320ms;margin:.9rem auto 0;max-width:36ch">Lançado no código de <b>${esc(paraOutro)}</b>. O pedido aparece na lista dele, com o seu nome como quem lançou.</p>` : ''}
    <p class="sub" data-r style="--d:350ms;margin:.75rem auto 0;max-width:34ch">A equipe vai lançar e separar os itens e, depois, a diretoria aprova. Você acompanha cada etapa aqui no site e, quando chegar, confirma a entrega. Precisa de outro tipo de item? Toque em <b>Fazer outro pedido</b>.</p>
    <div class="acoes" data-r style="--d:450ms;justify-content:center">
      ${MODO_EQUIPE ? `<a class="pilula escura seta" href="/painel.html"><span>Ir para o painel</span><span class="bola">${ICONES.seta}</span></a><button class="pilula contorno" id="outra">Lançar outra</button>`
        : pilula('Ver minhas solicitações', { id: 'inicio', cls: 'escura' }) + '<button class="pilula contorno" id="outra">Fazer outro pedido</button>'}
    </div></div>`;
  finalizar('nova');
  const b = $('#inicio'); if (b) b.onclick = telaInicio;
  const o = $('#outra'); if (o) o.onclick = () => novaSolicitacao(false);
}

// ---------------- iniciar ----------------
iniciarAbertura(async () => {
  if (!token) return telaLogin();
  try { const r = await api('me', { token }); eu = r.usuario; guardar(CH_TOKEN + '_user', eu); }
  catch (e) { if (e.status === 401) return sair(); }
  if (MODO_EQUIPE && eu.papel !== 'equipe' && eu.papel !== 'admin') { toast('Só a equipe pode lançar em nome do técnico.', 'erro'); location.href = '/painel.html'; return; }
  carregarProdutos();
  if (MODO_EQUIPE) novaSolicitacao(!!ler(chRasc())); else telaInicio();
});
