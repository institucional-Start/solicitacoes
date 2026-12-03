// Painel da equipe Institucional e do acesso Visão Geral (diretores) — estilo Lumora com cores Start
let token = ler('tok_painel');
let eu = ler('tok_painel_user');
let abaAtual = 'solicitacoes';
let todas = [];
let filtroSt = null, filtroQ = '', soMeus = false, filtroReg = '';
let timerAtualiza;
const app = $('#app');

const papel = () => (eu ? eu.papel : '');
const ehEquipe = () => ['equipe', 'admin'].includes(papel());
// Visão Geral: acesso só de acompanhamento (senha única do Spini e do Neidson). A equipe também pode trocar para esse modo.
const ehVisao = () => papel() === 'visao';
const emVisao = () => ehVisao() || (ehEquipe() && sessionStorage.getItem('modo_visao') === '1');
const quemAgora = () => (ehVisao() ? eu.quem || '' : eu ? eu.nome : '');
// separação e cópias para o Sankhya: só para a equipe Institucional
const veOperacional = () => ['equipe', 'admin'].includes(papel()) && !emVisao();
const chamar = (c, o = {}) => api(c, { ...o, token });
const normN = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

function sair() { guardar('tok_painel', null); guardar('tok_painel_user', null); token = null; eu = null; clearInterval(timerAtualiza); location.replace('/'); }
function tratarErro(e) { if (e.status === 401 && token) { toast('Sessão expirada. Entre de novo.', 'erro'); sair(); } else toast(e.message, 'erro'); }

function ITENS() {
  const pend = todas.filter((s) => s.status === 'aguardando_aprovacao').length;
  if (emVisao()) return [
    { id: 'solicitacoes', rot: 'Início' }, { id: '__todos', rot: 'Todos os pedidos' },
    ...(ehVisao() ? [{ id: '__quem', rot: 'Trocar quem está acessando', soMenu: true }] : [{ id: '__sairvisao', rot: 'Voltar para a equipe' }]),
    { id: '__trocar', rot: 'Trocar de usuário', soMenu: true },
    { id: '__sair', rot: 'Sair' },
  ];
  return [
    { id: 'solicitacoes', rot: 'Solicitações', cont: pend || '' },
    ...(ehEquipe() ? [{ id: '__lancar', rot: 'Lançar para técnico' }, { id: 'tecnicos', rot: 'Técnicos' }] : []),
    ...(papel() === 'admin' ? [{ id: 'usuarios', rot: 'Usuários' }] : []),
    { id: '__exportar', rot: 'Exportar' },
    { id: '__senha', rot: 'Minha senha', soMenu: true },
    { id: '__trocar', rot: 'Trocar de usuário', soMenu: true },
    { id: '__sair', rot: 'Sair' },
  ];
}
function ir(id) {
  if (id === '__inicio') id = 'solicitacoes';
  if (id === '__lancar') return (location.href = '/index.html?equipe=1');
  if (id === '__exportar') return exportar();
  if (id === '__senha') return trocarSenha();
  if (id === '__sair') return sair();
  if (id === '__visao') { sessionStorage.setItem('modo_visao', '1'); filtroVG = 'andamento'; window.scrollTo(0, 0); return irPara('solicitacoes'); }
  if (id === '__sairvisao') { sessionStorage.removeItem('modo_visao'); window.scrollTo(0, 0); return irPara('solicitacoes'); }
  if (id === '__quem') return telaQuem();
  if (id === '__trocar') return trocarUsuario();
  if (id === '__todos') { filtroVG = 'todos'; if (abaAtual !== 'solicitacoes' || !$('#vg-grade')) { irPara('solicitacoes'); setTimeout(() => irParaGrade(), 300); } else { desenharGradeVG(); irParaGrade(); } return; }
  irPara(id);
}
// leva até os pedidos: no celular direto para o primeiro pedido (os filtros ocupam a tela toda); no computador mostra filtros + lista
function irParaLista() {
  const alvo = window.innerWidth < 768 ? $('#lista') : $('#sec-lista');
  if (!alvo) return;
  const cabH = ($('.cab') || $('header') || { offsetHeight: 70 }).offsetHeight || 70;
  window.scrollTo({ top: alvo.getBoundingClientRect().top + window.scrollY - cabH - 12, behavior: 'smooth' });
}
function irPara(aba) {
  abaAtual = aba; clearInterval(timerAtualiza);
  if (aba === 'solicitacoes') telaSolicitacoes();
  if (aba === 'tecnicos') telaTecnicos();
  if (aba === 'usuarios') telaUsuarios();
}
const ROT_PAPEL = { admin: 'Administrador', equipe: 'Equipe Institucional', visao: 'Visão Geral' };
function acoesUsuario() {
  const trocar = { id: '__trocar', rot: '⇄ Trocar de usuário' };
  if (ehVisao()) return [{ id: '__quem', rot: 'Trocar quem está acessando' }, trocar, { id: '__sair', rot: 'Sair' }];
  if (emVisao()) return [{ id: '__sairvisao', rot: '← Voltar para a equipe' }, trocar, { id: '__sair', rot: 'Sair' }];
  return [{ id: '__visao', rot: '👁 Modo Visão Geral', sub: 'Ver como os diretores e comentar ou travar com o seu nome', destaque: true }, { id: '__senha', rot: 'Trocar minha senha' }, trocar, { id: '__sair', rot: 'Sair' }];
}
// trocar de acesso sem sair: janelinha de login (equipe/administrador ou a senha da Visão Geral)
function trocarUsuario() {
  const c = abrirModal('Trocar de usuário', `<form id="f-troca">
    <div class="tabs-login"><button type="button" class="on" data-ab="equipe">Equipe Institucional</button><button type="button" data-ab="visao">Visão Geral</button></div>
    <div id="tr-login-campo"><label>Login</label><input type="text" id="tr-login" autocapitalize="none" autocomplete="username" placeholder="seu.login" required></div>
    <label>Senha</label><div class="campo-senha"><input type="password" id="tr-senha" autocomplete="current-password" placeholder="Digite a senha" required><button type="button" class="mostrar">Mostrar</button></div>
    <p class="sub" style="margin-top:.6rem">Você sai de <b>${esc(nomeCurto(quemAgora() || eu.nome))}</b> e entra no outro acesso na hora.</p>
    <div class="acoes">${pilula('Entrar', { tipo: 'submit', id: 'tr-ok' })}</div></form>`, { peq: true, sobr: 'Acesso' });
  ligarMostrarSenha(c);
  let vg = false;
  $$('[data-ab]', c).forEach((b) => (b.onclick = () => {
    vg = b.dataset.ab === 'visao';
    $$('[data-ab]', c).forEach((x) => x.classList.toggle('on', x === b));
    $('#tr-login-campo', c).classList.toggle('oculto', vg); $('#tr-login', c).required = !vg;
    (vg ? $('#tr-senha', c) : $('#tr-login', c)).focus();
  }));
  setTimeout(() => $('#tr-login', c).focus(), 50);
  $('#f-troca', c).onsubmit = async (e) => {
    e.preventDefault();
    const b = $('#tr-ok', c); b.disabled = true;
    try {
      const r = vg ? await api('login/visao', { metodo: 'POST', corpo: { senha: $('#tr-senha', c).value } })
        : await api('login/painel', { metodo: 'POST', corpo: { login: $('#tr-login', c).value, senha: $('#tr-senha', c).value } });
      token = r.token; eu = r.usuario; guardar('tok_painel', token); guardar('tok_painel_user', eu);
      sessionStorage.removeItem('modo_visao'); cacheDet.clear(); filtroSt = null; soMeus = false; filtroVG = 'andamento';
      clearInterval(timerAtualiza); fecharModal(); window.scrollTo(0, 0);
      toast(vg ? 'Entrou na Visão Geral.' : `Agora você está como ${nomeCurto(eu.nome)}.`, 'ok');
      irPara('solicitacoes');
    } catch (er) { toast(er.message, 'erro'); b.disabled = false; }
  };
}
const cab = (fixo) => cabecalhoHTML({ titulo: 'Amostras', sub: emVisao() ? 'Visão Geral' : ROT_PAPEL[papel()] || 'Painel', itens: ITENS(), ativo: abaAtual, fixo,
  usuario: eu && { nome: quemAgora() || eu.nome, papel: ehVisao() ? 'Visão Geral' : emVisao() ? 'Modo Visão Geral' : ROT_PAPEL[eu.papel] || '', acoes: acoesUsuario() } });
function ligar() {
  ligarCabecalho(app, ITENS(), ir);
  $$('.rodape [data-m]', app).forEach((b) => (b.onclick = () => ir(b.dataset.m)));
  revelar(app); contar(app);
}
const rodape = () => rodapeHTML({
  titulo: linhas(['Chegou pedido novo?', 'Aprove, lance e envie.'], 0, 100),
  botao: ehEquipe() ? pilula('Lançar para técnico', { id: 'rod-lancar', cls: 'clara', seta: 'diag' }) : pilula('Ver pendentes', { id: 'rod-pend', cls: 'clara', seta: 'diag' }),
  colunas: [
    { t: 'Painel', l: [{ id: 'solicitacoes', rot: 'Solicitações' }, ...(ehEquipe() ? [{ id: 'tecnicos', rot: 'Técnicos' }] : [])] },
    { t: 'Ferramentas', l: [{ id: '__exportar', rot: 'Exportar planilha' }, ...(ehEquipe() ? [{ id: '__lancar', rot: 'Lançar para técnico' }] : [])] },
    { t: 'Conta', l: [{ id: '__senha', rot: 'Minha senha' }, { id: '__sair', rot: 'Sair' }] },
  ],
});
function ligarRodape() {
  const a = $('#rod-lancar'); if (a) a.onclick = () => ir('__lancar');
  const b = $('#rod-pend'); if (b) b.onclick = () => { filtroSt = 'aguardando_aprovacao'; desenharLista(); irParaLista(); };
}

// ---------------- login / configuração ----------------
function telaAcesso(titulo, intro, form) {
  app.innerHTML = `
  <section class="hero" id="hero">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    <header class="cab"><div class="shell in-cab">
      <span class="marca"><img src="${LOGO}" alt="Start"><span>Amostras<small>Painel da equipe Institucional e diretoria</small></span></span>
      <div class="dir-cab"><div class="chip-vidro"><span class="r">Horário</span><b class="hora tab">--:--</b><span class="sep">•</span><b class="data">—</b></div></div>
    </div></header>
    <div class="shell conteudo">
      <div class="esq">
        <span class="sobr" data-r style="--d:200ms">Painel de amostras</span>
        <h1 class="titulo-hero rev">${linhas(['Aprovar, lançar,', 'separar e', '<em>enviar.</em>'], 250)}</h1>
        <p class="texto-hero" data-r style="--d:650ms">O técnico faz o pedido pelo celular, com cliente, data e motivo do teste. A diretoria aprova, a equipe Institucional lança no Sankhya, separa e fatura. Cada etapa fica registrada, e o técnico acompanha tudo em tempo real.</p>
      </div>
      <div class="dir"><form class="cartao-login" id="f-login" data-r style="--y:16px;--s:.96;--d:400ms">
        <span class="sobr">Equipe e diretoria</span><h2>${titulo}</h2><p class="intro">${intro}</p>${form}
        <div class="rodape-l"><a class="link-sub" href="/" style="padding:0">Sou técnico — fazer uma solicitação</a><span>Problemas para acessar? Fale com o administrador.</span></div>
      </form></div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Equipe Institucional</span><span class="selo-start">START</span><span>Start Química</span></div>
  </section>`;
  ligarMostrarSenha(app); atualizarRelogio(); revelar(app); iniciarBrilho($('#hero'));
}
function telaSetup() {
  telaAcesso('Configuração inicial', 'Primeiro acesso: crie o usuário administrador. Depois você cadastra a equipe e a diretoria.',
    `<label>Seu nome</label><input type="text" id="s-nome" required>
    <label>Login</label><input type="text" id="s-login" autocapitalize="none" required placeholder="ex.: gabriel">
    <label>Senha (mín. 6)</label><div class="campo-senha"><input type="password" id="s-senha" required minlength="6"><button type="button" class="mostrar">Mostrar</button></div>
    ${pilula('Criar administrador', { tipo: 'submit', cls: 'escura cheia btn' })}`);
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('setup', { metodo: 'POST', corpo: { nome: $('#s-nome').value, login: $('#s-login').value, senha: $('#s-senha').value } });
      toast('Administrador criado! Faça login.', 'ok'); telaLogin($('#s-login').value);
    } catch (er) { toast(er.message, 'erro'); }
  };
}
function telaLogin(login = '') {
  clearInterval(timerAtualiza);
  // a tela de entrada é uma só: técnico em cima, equipe e diretoria embaixo (página inicial)
  if (!login) { location.replace('/'); return; }
  telaAcesso('Bem-vindo!', 'Entre com seu login e sua senha para acessar o painel.',
    `<label>Login</label><input type="text" id="l-login" autocapitalize="none" autocomplete="username" value="${esc(login)}" placeholder="seu.login" required>
    <label>Senha</label><div class="campo-senha"><input type="password" id="l-senha" autocomplete="current-password" placeholder="Digite sua senha" required><button type="button" class="mostrar">Mostrar</button></div>
    ${pilula('Entrar no painel', { tipo: 'submit', cls: 'escura cheia btn' })}`);
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('login/painel', { metodo: 'POST', corpo: { login: $('#l-login').value, senha: $('#l-senha').value } });
      token = r.token; eu = r.usuario; guardar('tok_painel', token); guardar('tok_painel_user', eu);
      filtroSt = null; irPara('solicitacoes');
    } catch (er) { toast(er.message, 'erro'); }
  };
}
function trocarSenha() {
  const c = abrirModal('Trocar minha senha', `<form id="f-s"><label>Senha atual</label><input type="password" id="sa" required>
    <label>Nova senha (mín. 6)</label><input type="password" id="sn" required minlength="6">
    <div class="acoes">${pilula('Salvar', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Segurança' });
  $('#f-s', c).onsubmit = async (e) => {
    e.preventDefault();
    try { await chamar('minha-senha', { metodo: 'POST', corpo: { atual: $('#sa').value, nova: $('#sn').value } }); fecharModal(); toast('Senha alterada!', 'ok'); }
    catch (er) { tratarErro(er); }
  };
}
function pedirTexto(titulo, rotulo, { obrigatorio = true, longo = false, valor = '' } = {}) {
  return pedirNaTela({ titulo, rotulo, obrigatorio, longo, valor });
}

// ---------------- solicitações ----------------
const EM_ANDAMENTO = ['aguardando_lancamento', 'aguardando_aprovacao', 'aprovado', 'confirmado', 'carregamento'];
const temParte = (s, et) => partesDe(s).some((k) => s['st_' + k] === et);
const GRUPOS = [
  ['aguardando_lancamento', 'Para lançar / separar', (s) => s.status === 'aguardando_lancamento'],
  ['aguardando_aprovacao', 'Aguardando aprovação', (s) => s.status === 'aguardando_aprovacao'],
  ['p_confirmar', 'Para confirmar no sistema', (s) => EM_ANDAMENTO.includes(s.status) && temParte(s, 'aprovado')],
  ['p_carregar', 'Para liberar carregamento', (s) => EM_ANDAMENTO.includes(s.status) && temParte(s, 'confirmado')],
  ['carregamento', 'Aguardando entrega', (s) => EM_ANDAMENTO.includes(s.status) && temParte(s, 'carregamento')],
  ['ativos', 'Todas em andamento', (s) => EM_ANDAMENTO.includes(s.status)],
  ['concluido', 'Entregues', (s) => s.status === 'concluido'],
  ['encerradas', 'Recusadas / canceladas', (s) => ['recusado', 'cancelado'].includes(s.status)],
  ['todas', 'Todas', () => true],
];
async function telaSolicitacoes() {
  if (emVisao()) return telaVisao();
  if (!filtroSt) filtroSt = 'ativos';
  try { todas = await chamar('solicitacoes'); } catch (e) { return tratarErro(e); }
  const primeiro = (eu.nome || '').split(' ')[0];
  const semDono = todas.filter((s) => s.status === 'aguardando_lancamento').length;
  const andamento = todas.filter((s) => EM_ANDAMENTO.includes(s.status)).length;
  // título: o que precisa da pessoa agora; quando não há nada, mostra o que segue em andamento (não parece que acabou tudo)
  const foco = semDono ? [semDono, semDono === 1 ? 'pedido para' : 'pedidos para', 'lançar ou separar.'] : ['Nada', 'para lançar agora.', `${andamento} em andamento.`];
  app.innerHTML = `
  <section class="hero hero-eq" id="hero">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    ${cab(false)}
    <div class="shell conteudo-eq">
      <div class="eq-topo">
        <div><span class="sobr" data-r style="--d:200ms">Painel · ${esc(ROT_PAPEL[papel()] || '')}</span>
          <h1 class="titulo-hero eq rev">${linhas([`Olá, ${esc(primeiro)}. ${foco[0]} ${foco[1]} <em>${foco[2]}</em>`], 250)}</h1></div>
      </div>
      <div class="eq-nums" id="eq-nums" data-r style="--y:12px;--d:350ms"></div>
      <div class="eq-cartoes" data-r style="--y:16px;--d:450ms">
        <div class="eq-cartao" id="resumo"></div>
        <div class="eq-cartao avisos" id="avisos-box"><div class="rh-cab"><span>Avisos da Visão Geral</span></div><ul class="rh-lista"><li class="vazio">Carregando…</li></ul></div>
      </div>
    </div>
  </section>

  <section class="shell secao cola" style="padding-top:2rem"><div class="painel-num" data-r style="--y:40px;--s:.99">
    <span class="sobr claro">Em números</span>
    <h2 class="rev">${linhas(['Cada pedido no seu lugar,', 'do pedido ao envio.'], 120)}</h2>
    <ul class="nums" id="nums"></ul>
  </div></section>

  <section class="shell secao" id="sec-lista" style="padding-top:2rem">
    <div class="cab-secao"><div><span class="sobr" data-r>Solicitações</span><h2 class="h2 rev">${linhas(['Pedidos dos técnicos'], 120)}</h2></div>
      <div style="display:flex;gap:.75rem;align-items:center;flex-wrap:wrap">
        <label class="check" style="margin:0"><input type="checkbox" id="meus" ${soMeus ? 'checked' : ''}> Só os que eu assumi</label>
        <select id="f-reg" style="width:15rem;border-radius:9999px"><option value="">Todas as regiões</option></select>
        <input type="search" id="busca" placeholder="Buscar nº, técnico, cliente, orçamento, NF…" value="${esc(filtroQ)}" style="width:22rem;max-width:100%;border-radius:9999px">
      </div></div>
    <div class="chips" id="filtros" style="margin-bottom:1.5rem"></div>
    <ul class="linhas" id="lista"></ul>
  </section>
  ${rodape()}`;
  ligar(); ligarRodape(); iniciarBrilho($('#hero'));
  $('#busca').oninput = (e) => { filtroQ = e.target.value; desenharLista(); };
  $('#meus').onchange = (e) => { soMeus = e.target.checked; desenharLista(); };
  const regs = [...new Set(todas.map((x) => x.regiao).filter(Boolean))].sort();
  $('#f-reg').innerHTML = '<option value="">Todas as regiões</option>' + regs.map((r) => `<option ${r === filtroReg ? 'selected' : ''}>${esc(r)}</option>`).join('');
  $('#f-reg').onchange = (e) => { filtroReg = e.target.value; desenharLista(); };
  desenharNums(); desenharLista(); desenharResumo(); carregarAvisos();
  timerAtualiza = setInterval(() => { if (!$('#modal') && abaAtual === 'solicitacoes') { atualizarLista(true); carregarAvisos(); } }, 60000);
}
// topo da equipe: faixa de contadores + "Para assumir" (lado a lado com os avisos da Visão Geral)
function desenharResumo() {
  const box = $('#resumo'); if (!box) return;
  const k = (f) => todas.filter(f).length;
  const cont = [
    ['aguardando_lancamento', 'Para lançar / separar', k((s) => s.status === 'aguardando_lancamento')],
    ['aguardando_aprovacao', 'Aguardando aprovação', k((s) => s.status === 'aguardando_aprovacao')],
    ['p_confirmar', 'Confirmar ou liberar', k((s) => EM_ANDAMENTO.includes(s.status) && (temParte(s, 'aprovado') || temParte(s, 'confirmado')))],
    ['carregamento', 'Aguardando entrega', k((s) => EM_ANDAMENTO.includes(s.status) && temParte(s, 'carregamento'))],
  ];
  const quente = ['aguardando_lancamento', 'p_confirmar'];
  const nums = $('#eq-nums');
  if (nums) {
    nums.innerHTML = `<button type="button" class="tile-lancar" id="h-lancar"><span class="lk"><b>Lançar para técnico</b><span class="bola">${ICONES.seta}</span></span><small>Fazer um pedido em nome do técnico</small></button>` + cont.map(([f, r, n]) => `<button type="button" class="rh-n ${n && quente.includes(f) ? 'quente' : ''}" data-rf="${f}"><b class="tab">${n}</b><span>${r}</span></button>`).join('');
    $$('[data-rf]', nums).forEach((b) => (b.onclick = () => { filtroSt = b.dataset.rf; desenharLista(); irParaLista(); }));
    $('#h-lancar', nums).onclick = () => ir('__lancar');
  }
  const precisa = (s) => s.status === 'aguardando_lancamento' || temParte(s, 'pedido') || temParte(s, 'aprovado') || temParte(s, 'confirmado');
  const semDono = todas.filter((s) => EM_ANDAMENTO.includes(s.status) && !s.responsavel_id && precisa(s));
  const meus = todas.filter((s) => EM_ANDAMENTO.includes(s.status) && s.responsavel_id === eu.id && precisa(s));
  let lista = [...semDono, ...meus], vazio = '';
  const titulo = semDono.length ? 'Para assumir' : meus.length ? 'Com você agora' : 'Em andamento';
  if (!lista.length) { lista = todas.filter((s) => EM_ANDAMENTO.includes(s.status)); vazio = 'Nenhum pedido em andamento.'; }
  const mostrar = lista.slice(0, 4);
  const botao = (s) => {
    if (s.trava) return '<span class="tag-trava">🔒 Travado</span>';
    if (!s.responsavel_id && EM_ANDAMENTO.includes(s.status)) return `<button class="pilula escura peq" data-rh-ac="assumir" data-id="${s.id}">Assumir</button>`;
    return badge(s.status);
  };
  box.innerHTML = `
    <div class="rh-cab"><span>${titulo}</span>${lista.length > 4 ? `<button type="button" class="link-sub" data-rf="ativos">ver todos (${lista.length})</button>` : `<span>${lista.length || ''}</span>`}</div>
    <ul class="rh-lista">${mostrar.map((s) => `<li data-id="${s.id}">
      <span class="idx tab">#${s.id}</span>
      <span class="rh-t"><b>${esc(s.tecnico_nome.split(' ').slice(0, 2).join(' '))}</b><small>${esc(ROT_TIPO(s.tipo))} · ${partesDe(s).map((p) => ROT_PARTE[p] + ': ' + ROT_ETAPA[s['st_' + p]]).join(' · ')}</small></span>
      ${botao(s)}
    </li>`).join('') || `<li class="vazio">${vazio || 'Nada por aqui.'}</li>`}</ul>`;
  $$('[data-rf]', box).forEach((b) => (b.onclick = () => { filtroSt = b.dataset.rf; desenharLista(); irParaLista(); }));
  $$('[data-rh-ac]', box).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); acao(+b.dataset.id, b.dataset.rhAc); }));
  $$('.rh-lista li[data-id]', box).forEach((li) => (li.onclick = () => abrirDetalhe(+li.dataset.id)));
}
// ---------- avisos da Visão Geral (comentários e travas) ----------
let avisos = [];
const ICO_AVISO = { trava: '🔒', comentario: '💬', destrava: '🔓' };
function textoAviso(a) {
  const t = (a.tecnico_nome || '').split(' ').slice(0, 2).join(' ');
  if (a.tipo === 'trava') return `<b>#${a.solicitacao_id} ${esc(t)} travado</b> — ${esc(a.texto || '')}`;
  if (a.tipo === 'destrava') return `<b>#${a.solicitacao_id} ${esc(t)} destravado</b>${a.texto ? ' — ' + esc(a.texto) : ''}`;
  return `<b>#${a.solicitacao_id} ${esc(t)}</b> — ${esc(a.texto || '')}`;
}
async function carregarAvisos() {
  const box = $('#avisos-box'); if (!box) return;
  try { avisos = await chamar('avisos'); } catch { return; }
  const novos = avisos.filter((a) => !a.lido_em).length;
  const mostrar = avisos.slice(0, 5);
  box.innerHTML = `<div class="rh-cab"><span>Avisos da Visão Geral</span>${novos ? `<span class="novos">${novos} ${novos === 1 ? 'novo' : 'novos'}</span>` : ''}</div>
    <ul class="rh-lista av-lista">${mostrar.map((a) => `<li data-id="${a.solicitacao_id}" class="${a.lido_em ? 'lido' : ''}">
      <span class="av-ic ${a.tipo}">${ICO_AVISO[a.tipo] || '💬'}</span>
      <span class="rh-t"><span class="av-tx">${textoAviso(a)}</span><small>${esc(a.quem)} · ${fmtDataHora(a.criado_em)}${a.lido_em ? ' · lido' : ''}</small></span>
      <span class="av-bts"><button class="pilula ${a.lido_em ? 'contorno' : 'escura'} peq" data-av-abrir>Abrir</button>
        ${a.tipo === 'trava' && a.travado ? '<span class="av-trav" title="Destrave o pedido para poder marcar como tratado">🔒 travado</span>' : `<button class="pilula clara peq" data-av-tratar="${a.id}" title="Marcar como tratado">✓ Tratado</button>`}</span></li>`).join('') || '<li class="vazio">Nenhum aviso pendente da Visão Geral. 👍</li>'}</ul>
    ${avisos.length > 5 ? `<div class="av-mais">+ ${avisos.length - 5} ${avisos.length - 5 === 1 ? 'aviso' : 'avisos'} pendente${avisos.length - 5 === 1 ? '' : 's'}</div>` : ''}`;
  $$('li[data-id]', box).forEach((li) => (li.onclick = (e) => { if (!e.target.closest('[data-av-tratar]')) abrirDetalhe(+li.dataset.id); }));
  $$('[data-av-tratar]', box).forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation(); b.disabled = true;
    try { await chamar(`avisos/${b.dataset.avTratar}/tratar`, { metodo: 'POST', corpo: {} }); toast('Aviso marcado como tratado. Continua registrado no pedido.', 'ok'); cacheDet.clear(); carregarAvisos(); }
    catch (er) { tratarErro(er); b.disabled = false; }
  }));
}

// ================= Visão Geral (Spini, Neidson e a equipe no modo Visão Geral) =================
let filtroVG = 'andamento', buscaVG = '';
// cada pedido em 5 passos simples para quem só acompanha
const PASSOS_VG = ['Pedido feito', 'Lançado', 'Aprovado', 'Em carregamento', 'Entregue'];
function passoVG(s) {
  if (s.status === 'concluido') return 5;
  if (s.status === 'carregamento' || temParte(s, 'carregamento')) return 4;
  if (['aprovado', 'confirmado'].includes(s.status)) return 3;
  if (s.status === 'aguardando_aprovacao') return 2;
  return 1;
}
function etapaVG(s) {
  if (s.status === 'recusado') return 'Recusado';
  if (s.status === 'cancelado') return 'Cancelado';
  if (s.arte && s.arte !== 'sala' && EM_ANDAMENTO.includes(s.status)) return 'Adesivo · ' + ROT_ARTE[ETAPAS_ARTE.indexOf(s.arte)];
  return { 1: 'Pedido feito · aguardando lançamento', 2: 'Lançado · aguardando aprovação', 3: 'Aprovado · confirmando no sistema', 4: 'Em carregamento', 5: 'Entregue' }[passoVG(s)];
}
const fbDe = (s) => (s.fb_resumo ? s.fb_resumo.split(',').map((x) => { const [r, n] = x.split('|'); return { r, n: +n }; }) : []);
const GRUPOS_VG = [
  ['andamento', 'Em andamento', (s) => EM_ANDAMENTO.includes(s.status)],
  ['travados', 'Travados', (s) => !!s.trava],
  ['comentados', 'Com comentário', (s) => s.n_coment > 0],
  ['entregues', 'Entregues', (s) => s.status === 'concluido'],
  ['todos', 'Todos', () => true],
];
function saudacao() { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }
function irParaGrade() { const g = $('#vg-sec'); if (g) rolarPara(g); }
async function telaVisao() {
  if (ehVisao() && !eu.quem) return telaQuem();
  try { todas = await chamar('solicitacoes'); } catch (e) { return tratarErro(e); }
  const and = todas.filter((s) => EM_ANDAMENTO.includes(s.status)).length, trav = todas.filter((s) => s.trava).length;
  const nome = (quemAgora() || '').split(' ')[0];
  app.innerHTML = `
  ${ehVisao() ? '' : `<div class="faixa-modo">👁 <span>Você está no <b>modo Visão Geral</b> como <b>${esc(nomeCurto(eu.nome))}</b> · comentários e travas saem com o seu nome</span><button class="pilula clara peq" id="sair-modo">← Voltar para a equipe</button></div>`}
  <section class="hero hero-eq vg" id="hero">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    ${cab(false)}
    <div class="shell conteudo-eq">
      <span class="sobr" data-r style="--d:200ms">Visão Geral · acompanhamento</span>
      <h1 class="titulo-hero eq rev">${linhas([`${saudacao()}, ${esc(nome)}.`, `<em>${and} ${and === 1 ? 'pedido' : 'pedidos'} em andamento</em>${trav ? `, ${trav} ${trav === 1 ? 'travado' : 'travados'}.` : '.'}`], 250)}</h1>
      <div class="vg-nums" id="vg-nums" data-r style="--y:12px;--d:400ms"></div>
    </div>
  </section>
  <section class="shell secao" id="vg-sec" style="padding-top:2rem">
    <div class="cab-secao vg-cab"><div><span class="sobr" data-r>Solicitações</span><h2 class="h2 rev">${linhas(['Pedidos dos técnicos'], 120)}</h2>
      <p class="sub" style="margin-top:.5rem">Os mais novos primeiro. Toque em um pedido para ver tudo, comentar ou travar.</p></div>
      <input type="search" id="vg-busca" placeholder="Buscar técnico, cliente ou nº…" value="${esc(buscaVG)}" class="vg-busca"></div>
    <div class="chips" id="vg-filtros" style="margin-bottom:1.25rem"></div>
    <div class="vg-grade" id="vg-grade"></div>
  </section>`;
  ligar();
  const sm = $('#sair-modo'); if (sm) sm.onclick = () => ir('__sairvisao');
  $('#vg-busca').oninput = (e) => { buscaVG = e.target.value; desenharGradeVG(); };
  desenharNumsVG(); desenharGradeVG();
  timerAtualiza = setInterval(() => { if (!$('#modal') && abaAtual === 'solicitacoes' && emVisao()) atualizarVisao(); }, 60000);
}
async function atualizarVisao() { try { todas = await chamar('solicitacoes'); desenharNumsVG(); desenharGradeVG(); } catch (e) { /* tenta de novo depois */ } }
function desenharNumsVG() {
  const box = $('#vg-nums'); if (!box) return;
  const k = (f) => todas.filter(f).length, sem = Date.now() - 7 * 864e5;
  const n = [
    ['andamento', 'Aguardando lançamento', k((s) => s.status === 'aguardando_lancamento'), ''],
    ['andamento', 'Aguardando aprovação da equipe', k((s) => s.status === 'aguardando_aprovacao'), ''],
    ['andamento', 'Aprovados, a caminho', k((s) => ['aprovado', 'confirmado', 'carregamento'].includes(s.status)), ''],
    ['entregues', 'Entregues nos últimos 7 dias', k((s) => s.status === 'concluido' && dt(s.atualizado_em) > sem), ''],
    ['travados', 'Travados', k((s) => !!s.trava), 'alerta'],
  ];
  box.innerHTML = n.map(([f, r, v, c]) => `<button type="button" class="vg-n ${c && v ? c : ''}" data-f="${f}"><b class="tab">${v}</b><span>${r}</span></button>`).join('');
  $$('[data-f]', box).forEach((b) => (b.onclick = () => { filtroVG = b.dataset.f; desenharGradeVG(); irParaGrade(); }));
}
function desenharGradeVG() {
  const box = $('#vg-grade'); if (!box) return;
  const nq = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = nq(buscaVG.replace('#', '').trim());
  const base = q ? todas.filter((s) => nq([s.id, s.tecnico_nome, s.clientes, s.tecnico_cod].join(' ')).includes(q)) : todas;
  $('#vg-filtros').innerHTML = GRUPOS_VG.map(([k, r, f]) => `<button class="chip ${filtroVG === k ? 'ativo' : ''}" data-k="${k}">${r}<span class="n">${base.filter(f).length}</span></button>`).join('');
  $$('#vg-filtros .chip').forEach((b) => (b.onclick = () => { filtroVG = b.dataset.k; desenharGradeVG(); }));
  const lista = base.filter((GRUPOS_VG.find((g) => g[0] === filtroVG) || GRUPOS_VG[0])[2]);
  box.innerHTML = lista.length ? lista.slice(0, 120).map(cardVG).join('') : '<div class="vazio vg-vazio">Nada por aqui neste filtro.</div>';
  $$('.vg-card', box).forEach((el) => {
    el.onclick = (e) => { if (!e.target.closest('button')) abrirDetalhe(+el.dataset.id); };
    el.addEventListener('pointerdown', () => preCarregar(el.dataset.id), { once: true });
  });
  $$('[data-vg]', box).forEach((b) => (b.onclick = () => avisoVG(+b.dataset.id, b.dataset.vg)));
}
function cardVG(s) {
  const n = passoVG(s), ativo = EM_ANDAMENTO.includes(s.status);
  const its = (s.itens_resumo || '').split('¦').filter(Boolean).map((x) => { const [q, u, d] = x.split('|'); return `${fmtQtd(q)}${u === 'CX' ? ' CX' : '×'} ${esc(nomeLimpo(d))}`; });
  const fins = (s.finalidades || '').split(',').filter(Boolean).map(ROT_FIN).join(', ');
  const fb = fbDe(s);
  const ult = s.ult_coment ? s.ult_coment.split('¦') : null;
  const t = s.trava;
  return `<article class="vg-card ${t ? 'trav' : ''}" data-id="${s.id}" tabindex="0">
    <div class="l1"><span class="tab">#${s.id}</span><span class="tag-tipo t-${esc(s.tipo || 'amostra')}">${ROT_TIPO(s.tipo)}</span><span class="qd">${tempoDesde(s.criado_em)}</span></div>
    <div><h3>${esc(s.tecnico_nome)}</h3><div class="gm">${[s.papel === 'GM' ? 'GM' : '', s.regiao].filter(Boolean).map(esc).join(' · ')}</div></div>
    <div class="cli">${s.tipo === 'material' || s.tipo === 'ferramenta' ? 'Para o próprio técnico' : `<b>${esc(s.clientes || '')}</b>${fins ? ' · ' + esc(fins) : ''}`}</div>
    <div class="its">${its.join('<br>')}${s.n_itens > its.length ? `<small>+ ${s.n_itens - its.length} ${s.n_itens - its.length === 1 ? 'item' : 'itens'}</small>` : ''}</div>
    ${t ? `<div class="faixa-tr"><b>🔒 Travado por ${esc(t.quem)}</b>${esc(t.motivo)}</div>` : ''}
    ${!t && ult ? `<div class="coment"><b>💬 ${esc(ult[1])}:</b> ${esc(ult[0])}${s.n_coment > 1 ? ` <small>(+${s.n_coment - 1})</small>` : ''}</div>` : ''}
    ${['recusado', 'cancelado'].includes(s.status) ? '' : `<div class="bar">${PASSOS_VG.map((_, i) => `<i class="${i < n ? 'f' : ''}"></i>`).join('')}</div>`}
    <div class="etp"><span>${esc(etapaVG(s))}${s.status === 'concluido' && s.tipo === 'amostra' ? (fb.length ? ` · <b class="fb-${fb[0].r}">${fb[0].r === 'aprovado' ? '✓ Teste aprovado' : '✕ Não aprovado'} ${'★'.repeat(fb[0].n)}</b>` : s.fb_faltam ? ' · aguardando feedback' : '') : ''}</span><span>${['recusado', 'cancelado'].includes(s.status) ? '' : n + '/5'}</span></div>
    <div class="rod"><span class="q">Ver detalhes →</span>
      <button class="pilula contorno peq" data-vg="comentario" data-id="${s.id}">💬 Comentar</button>
      ${t ? `<button class="pilula contorno peq" data-vg="destrava" data-id="${s.id}">🔓 Destravar</button>` : ativo ? `<button class="pilula contorno peq" data-vg="trava" data-id="${s.id}">🔒 Travar</button>` : ''}</div>
  </article>`;
}
// comentar, travar ou destravar (pela Visão Geral ou pela equipe)
async function avisoVG(id, tipo) {
  const quem = esc(nomeCurto(quemAgora()));
  let texto = '';
  if (tipo === 'comentario') { texto = await pedirNaTela({ titulo: `💬 Comentar · #${id}`, texto: `Só a equipe Institucional vê. O técnico não vê. Sai com o nome de <b>${quem}</b>.`, rotulo: 'Comentário', longo: true, ok: 'Comentar' }); if (texto == null) return; }
  if (tipo === 'trava') { texto = await pedirNaTela({ titulo: `🔒 Travar andamento · #${id}`, texto: 'A equipe não vai conseguir avançar as etapas deste pedido até alguém destravar. Explique o motivo:', rotulo: 'Motivo da trava', longo: true, ok: '🔒 Travar pedido', perigo: true }); if (texto == null) return; }
  if (tipo === 'destrava') { texto = await pedirNaTela({ titulo: `🔓 Destravar · #${id}`, texto: 'As etapas voltam a andar normalmente.', rotulo: 'Observação (opcional)', longo: true, obrigatorio: false, ok: 'Destravar' }); if (texto == null) return; }
  try {
    await chamar(`solicitacoes/${id}/aviso`, { metodo: 'POST', corpo: { tipo, texto, modo: emVisao() ? 'visao' : '' } });
    cacheDet.delete(id);
    toast({ comentario: 'Comentário enviado para a equipe.', trava: 'Pedido travado.', destrava: 'Pedido destravado.' }[tipo], 'ok');
    if (emVisao()) await atualizarVisao(); else { await atualizarLista(true); carregarAvisos(); }
    if ($('#modal') && +$('#modal').dataset.sol === id) abrirDetalhe(id);
  } catch (e) { if (e.status === 409 && ehVisao() && !eu.quem) return telaQuem(); tratarErro(e); }
}
// acesso Visão Geral: quem está usando a senha única (o nome vai nos comentários e travas)
function telaQuem() {
  clearInterval(timerAtualiza); fecharModal();
  const atual = eu.quem || '';
  app.innerHTML = `${cab(true)}
  <div class="shell tela-quem">
    <span class="sobr borda" data-r>Visão Geral</span>
    <h1 class="h2 rev" style="margin-top:1rem">${linhas(['Quem está', 'acessando?'], 100)}</h1>
    <p class="sub" data-r style="--d:250ms;margin:.75rem 0 1.5rem">Seu nome vai aparecer nos comentários e travas que você fizer.</p>
    <div class="quem-lista">${['Spini', 'Neidson'].map((q, i) => `<button type="button" class="quem-op ${q === atual ? 'ativo' : ''}" data-q="${q}" data-r style="--y:12px;--d:${300 + i * 80}ms"><span class="av">${q[0]}</span><span class="tx"><b>${q}</b><small>Diretor</small></span><span class="ok">${ICONES.check}</span></button>`).join('')}</div>
    <p class="sub" style="margin-top:1.25rem;text-align:center">Dá para trocar depois no menu do seu nome.</p>
  </div>`;
  ligar();
  $$('[data-q]').forEach((b) => (b.onclick = async () => {
    try {
      const r = await chamar('visao/quem', { metodo: 'POST', corpo: { quem: b.dataset.q } });
      token = r.token; eu = r.usuario; guardar('tok_painel', token); guardar('tok_painel_user', eu);
      toast(`Olá, ${b.dataset.q}!`, 'ok'); irPara('solicitacoes');
    } catch (e) { tratarErro(e); }
  }));
}
function desenharNums() {
  const mes = new Date().toISOString().slice(0, 7);
  const k = (f) => todas.filter(f).length;
  $('#nums').innerHTML = [
    ['aguardando_aprovacao', 'Aguardando aprovação', k((s) => s.status === 'aguardando_aprovacao'), 'amarelo'],
    ['ativos', 'Em andamento', k((s) => EM_ANDAMENTO.includes(s.status)), ''],
    ['carregamento', 'Aguardando entrega', k((s) => EM_ANDAMENTO.includes(s.status) && temParte(s, 'carregamento')), ''],
    ['concluido', 'Entregues no mês', k((s) => s.status === 'concluido' && (s.atualizado_em || '').startsWith(mes)), ''],
  ].map(([f, r, v, c], i) => `<li class="clica" data-f="${f}" data-r style="--y:20px;--d:${i * 90}ms"><div class="n tab ${c}" data-contar="${v}">0</div><div class="r">${r}</div></li>`).join('');
  $$('#nums li').forEach((el) => (el.onclick = () => { filtroSt = el.dataset.f; desenharLista(); irParaLista(); }));
  revelar($('#nums')); contar($('#nums'));
}
async function atualizarLista(silencioso) {
  try { todas = await chamar('solicitacoes'); desenharLista(); desenharNums(); if ($('#resumo')) desenharResumo(); }
  catch (e) { if (!silencioso) tratarErro(e); }
}
function desenharLista() {
  const nq = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = nq(filtroQ.replace('#', '').trim());
  let base = todas;
  if (soMeus) base = base.filter((s) => s.responsavel_id === eu.id);
  if (filtroReg) base = base.filter((s) => s.regiao === filtroReg);
  if (q) base = base.filter((s) => nq([s.id, s.tecnico_cod, s.tecnico_nome, s.clientes, s.num_orcamento, s.num_nota, s.responsavel_nome, s.regiao].join(' ')).includes(q));
  if (!GRUPOS.some((g) => g[0] === filtroSt)) filtroSt = 'ativos';
  $('#filtros').innerHTML = GRUPOS.map(([k, r, f]) => `<button class="chip ${filtroSt === k ? 'ativo' : ''}" data-k="${k}">${r}<span class="n">${base.filter(f).length}</span></button>`).join('');
  $$('#filtros .chip').forEach((b) => (b.onclick = () => { filtroSt = b.dataset.k; desenharLista(); }));
  if (!GRUPOS.some((g) => g[0] === filtroSt)) filtroSt = 'ativos';
  const lista = base.filter(GRUPOS.find((g) => g[0] === filtroSt)[2]);
  $('#lista').innerHTML = lista.length ? lista.map(linhaPainel).join('') : '<li class="vazio">Nada por aqui neste filtro.</li>';
  $$('#lista .item-sol').forEach((el) => {
    el.onclick = (e) => { if (!e.target.closest('button')) abrirDetalhe(el.dataset.id); };
    el.addEventListener('pointerenter', () => preCarregar(el.dataset.id), { once: true }); // passa o mouse: já vai buscando
    el.addEventListener('pointerdown', () => preCarregar(el.dataset.id), { once: true });
  });
  $$('#lista [data-rapido]').forEach((b) => (b.onclick = () => acao(+b.dataset.id, b.dataset.rapido)));
  $$('#lista [data-ver]').forEach((b) => (b.onclick = () => abrirDetalhe(+b.dataset.ver)));
  revelar($('#lista'));
}
function linhaPainel(s, i) {
  const d = diasAte(s.primeira_data_teste);
  const ativo = ['aguardando_lancamento', 'aguardando_aprovacao', 'aprovado'].includes(s.status);
  const prazo = s.tipo === 'material' || s.tipo === 'ferramenta' || !s.primeira_data_teste ? '' : `<span class="${ativo && d <= 3 ? 'urgente' : ''}">${{ peca: 'Instalação', divulgacao: 'Para' }[s.tipo] || 'Teste'} <b class="${ativo && d <= 3 ? 'urgente' : ''}">${fmtData(s.primeira_data_teste)}${ativo && d >= 0 && d <= 7 ? ` · ${d === 0 ? 'hoje' : d === 1 ? 'amanhã' : 'em ' + d + ' dias'}` : ''}</b></span>`;
  const travado = s.trava ? `<span class="tag-etapa travado">🔒 Travado por ${esc(s.trava.quem)}</span>` : '';
  const etapas = travado + (EM_ANDAMENTO.includes(s.status) ? partesDe(s).map((p) => `<span class="tag-etapa ${p}">${ROT_PARTE[p]} · ${ROT_ETAPA[s['st_' + p]]}</span>`).join('') : '');
  return `<li data-r style="--y:24px;--d:${Math.min(i, 8) * 70}ms"><div class="item-sol" data-id="${s.id}">
    <span class="idx tab">#${s.id}</span>
    <div class="corpo"><div class="tit">${esc(s.tecnico_nome)} ${s.tecnico_cod ? `<span class="sub tab">${s.tecnico_cod}</span>` : ""}${s.papel === 'GM' ? ' <span class="st st-aprovado">GM</span>' : ''}</div>
      <div class="meta"><span class="so-cel">#${s.id}</span><span>${esc(s.clientes || '')}</span>${s.regiao ? `<span>Região <b>${esc(s.regiao)}</b></span>` : ''}</div>
      <div class="meta"><span class="tag-tipo t-${esc(s.tipo || 'amostra')}">${ROT_TIPO(s.tipo)}</span>${s.retira_local ? '<span class="tag-envio retira">Retira na empresa</span>' : ''}${!s.retira_local && s.n_cx ? `<span class="tag-envio cif">CX · ${s.n_cx} ite${s.n_cx == 1 ? 'm' : 'ns'}</span>` : ''}${s.n_coment ? `<span class="tag-envio coment">💬 ${s.n_coment} ${s.n_coment == 1 ? 'comentário' : 'comentários'}</span>` : ''}${aguardandoFob(s) ? '<span class="tag-envio fob">Aguardando FOB</span>' : ''}${s.arte && s.arte !== 'sala' && EM_ANDAMENTO.includes(s.status) ? `<span class="tag-envio arte">Adesivo · ${ROT_ARTE[ETAPAS_ARTE.indexOf(s.arte)]}</span>` : ''}${!s.retira_local && s.n_un ? `<span class="tag-envio folder">Folder · ${s.folder_caixas != null ? s.folder_caixas + ' cx' : s.n_un + ' ite' + (s.n_un == 1 ? 'm' : 'ns')}</span>` : ''}</div>
      <div class="meta"><span>Itens <b>${s.n_itens}</b></span>${prazo}<span>Pedido <b>${tempoDesde(s.criado_em)}</b></span>${s.responsavel_nome ? `<span>Responsável <b>${esc(s.responsavel_nome)}</b></span>` : ''}</div>
      ${etapas ? `<div class="meta">${etapas}</div>` : ''}</div>
    <div class="lado">${badge(s.status)}
      ${ehEquipe() && !s.responsavel_id && EM_ANDAMENTO.includes(s.status) ? `<div class="rapidos"><button class="pilula escura peq" data-rapido="assumir" data-id="${s.id}">Assumir</button></div>` : ''}
    </div>
    <span class="bola-seta">${ICONES.diag}</span>
  </div></li>`;
}

const BOTOES = { aprovar: ['Aprovar pedido', 'verde'], recusar: ['Recusar', 'vermelha'], assumir: ['Assumir o pedido', 'escura'],
  cancelar: ['Cancelar pedido', 'contorno'], reabrir: ['Reabrir', 'contorno'], comentar: ['Comentar', 'clara'], excluir: ['Excluir solicitação', 'vermelha'] };
function acoesPossiveis(s) {
  const st = s.status, a = [];
  const ativo = EM_ANDAMENTO.includes(st);
  if (ehEquipe() && ativo && s.responsavel_id !== eu.id) a.push('assumir');
  if (ehEquipe() && ativo) a.push('cancelar');
  if (papel() === 'admin' && ['recusado', 'cancelado', 'concluido'].includes(st)) a.push('reabrir');
  a.push('comentar');
  if (papel() === 'admin') a.push('excluir'); // só o administrador apaga de vez
  return a;
}
// próximo passo de cada parte (CX / Folder). A CX é lançada no Sankhya e o espelho vai pelo WhatsApp para o diretor
const PROX = {
  pedido: { cif: ['lancar', 'Marcar CX como lançada'], folder: ['lancar', 'Marcar Folder como separado'] },
  aprovado: { cif: ['confirmar', 'Confirmado no sistema'], folder: ['confirmar', 'Confirmado no sistema'] },
  confirmado: { cif: ['carregar', 'Liberar para carregamento'], folder: ['carregar', 'Liberar para carregamento'] },
};
// botões do próximo passo de cada parte, para a equipe, ao lado da barra de progresso
function botoesProxPasso(s) {
  if (!veOperacional() || !EM_ANDAMENTO.includes(s.status)) return null;
  const b = {};
  for (const p of partesDe(s)) {
    const et = s['st_' + p], prox = PROX[et] && PROX[et][p];
    if (!prox || (p === 'folder' && et === 'pedido' && s.arte && s.arte !== 'sala')) continue;
    b[p] = s.trava ? `<button class="bt-lado travado" disabled title="Pedido travado pela Visão Geral">🔒 ${prox[1]}</button>`
      : `<button class="bt-lado" data-parte="${p}" data-pa="${prox[0]}">${prox[1]}<span class="bola">${ICONES.seta}</span></button>`;
  }
  return Object.keys(b).length ? b : null;
}
function andamentoHTML(s) {
  const ps = partesDe(s);
  if (!ps.length || ['recusado', 'cancelado'].includes(s.status)) return '';
  const bloco = (p) => {
    const et = s['st_' + p], prox = PROX[et] && PROX[et][p];
    let corpo = '';
    const op = veOperacional();
    if (p === 'cif' && et === 'pedido') corpo += op ? `<p class="sub">Lance a parte CX no Sankhya, mande o espelho no grupo de amostras do WhatsApp para o diretor e marque a CX como lançada (botão no topo do pedido).</p>` : `<p class="sub">A equipe ainda vai lançar a parte CX no Sankhya.</p>`;
    const esperaArte = p === 'folder' && et === 'pedido' && s.arte && s.arte !== 'sala';
    if (esperaArte) corpo += `<p class="sub">O adesivo ainda passa pela arte e pela gráfica. Quando chegar na sala, o Folder segue daqui.</p>`;
    else if (p === 'folder' && et === 'pedido') corpo += op ? `<p class="sub">Separe os itens na sala, defina as caixas e o PLT abaixo e marque como separado${s.aprovado_em ? '. O pedido já está aprovado: ao separar, o Folder segue direto para a confirmação' : ''}.</p>` : `<p class="sub">A equipe ainda vai separar o Folder${s.aprovado_em ? '' : ps.length > 1 ? ' (não impede a aprovação: ele é separado depois)' : ''}.</p>`;
    if (et === 'lancado') corpo += `<p class="sub">Pronto. Aguardando a resposta do diretor no WhatsApp${op ? ': quando ele responder, aprove ou recuse na barra embaixo' : ''}.</p>`;
    if (et === 'carregamento') corpo += `<p class="sub">Aguardando o técnico confirmar a entrega.</p>`;
    const ent = s['entrega_' + p];
    if (et === 'entregue' && ent) corpo += `<div class="${ent.completo ? 'ok-entrega' : 'aviso'}">${ent.completo ? '<b>Entregue completo.</b>' : '<b>Entrega com problema.</b>'}
      ${ent.faltou ? `<br>Faltou: ${esc(ent.faltou)}` : ''}${ent.errado ? `<br>Erro da equipe: ${esc(ent.errado)}` : ''}${ent.obs ? `<br>${esc(ent.obs)}` : ''}<br><span class="sub">${esc(ent.quem || '')} · ${fmtDataHora(ent.quando)}</span></div>`;
    let btn = ''; // o botão do próximo passo fica ao lado da barra de progresso, no topo do pedido
    if (op && prox && EM_ANDAMENTO.includes(s.status) && !esperaArte) corpo += `<p class="sub">Próximo passo: <b>${prox[1]}</b> (botão no topo do pedido).</p>`;
    if (p === 'folder' && et === 'pedido' && op && EM_ANDAMENTO.includes(s.status) && !esperaArte) {
      const fob = aguardandoFob(s) ? (typeof s.fob === 'string' ? JSON.parse(s.fob) : s.fob) : null;
      if (fob) corpo += `<p class="sub">Aguardando FOB desde ${fmtDataHora(fob.quando)} (${esc(fob.quem || '')}). O aviso sai sozinho quando o Folder for marcado como separado.</p>`;
      btn += fob ? ` <button class="pilula clara peq" data-fob="0">Tirar aviso de FOB</button>` : ` <button class="pilula clara peq" data-fob="1">Sem estoque na sala: pedido FOB feito</button>`;
    }
    return `<div class="parte-bloco"><div class="parte-cab"><span class="rot-parte ${p}">${ROT_PARTE[p]}</span><b>${ROT_ETAPA[et]}</b></div>${corpo}${btn ? `<div class="acoes" style="margin-top:.5rem">${btn}</div>` : ''}</div>`;
  };
  return `<span class="rot-campo" style="margin-top:1.5rem">Andamento por parte</span><div class="partes-grade">${ps.map(bloco).join('')}</div>`;
}
// espelhos anexados antes da mudança (agora o espelho vai pelo WhatsApp): só para consulta
function espelhoHTML(s) {
  const lista = (s.anexos || []).filter((x) => x.tipo === 'espelho');
  if (!lista.length) return '';
  return `<span class="rot-campo" style="margin-top:1.5rem">Espelho anexado (antes da mudança)</span>
    <div class="espelho-box">${lista.map((x) => `<div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(x.nome)}</b><small>${esc(x.enviado_por || '')} · ${fmtDataHora(x.criado_em)}</small></span>
      <button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver</button></div>`).join('')}</div>`;
}
// adesivo: modelo em PDF (o técnico também vê); o diretor aprova o modelo no WhatsApp e o orçamento por e-mail; a equipe marca aqui
function arteHTML(s) {
  if (!s.arte) return '';
  const lista = (s.anexos || []).filter((x) => x.tipo === 'modelo');
  const vivo = EM_ANDAMENTO.includes(s.status);
  const podeAnexar = veOperacional() && vivo && ['modelo', 'aprov_modelo'].includes(s.arte) && !s.trava;
  const bt = [];
  if (veOperacional() && vivo && !s.trava) {
    if (['modelo', 'aprov_modelo'].includes(s.arte)) bt.push('<button class="pilula clara peq" data-a="ja_tem">Já tem na sala</button>');
    if (s.arte === 'orcamento') bt.push('<button class="pilula escura peq" data-a="orcamento_ok">Diretor aprovou o orçamento</button>', '<button class="pilula contorno peq" data-a="orcamento_recusado">Diretor recusou pelo preço</button>');
    if (s.arte === 'grafica') bt.push('<button class="pilula escura peq" data-a="chegou">Chegou na sala</button>');
  }
  const dica = { modelo: veOperacional() ? 'Anexe o modelo do adesivo em PDF e mande no grupo de WhatsApp para o diretor aprovar.' : 'A equipe ainda vai anexar o modelo.',
    aprov_modelo: veOperacional() ? 'Aguardando o diretor aprovar o modelo no WhatsApp: quando ele responder, marque na barra embaixo.' : 'Aguardando o diretor aprovar o modelo.', orcamento: 'Modelo aprovado. O orçamento da gráfica vai por e-mail para o diretor: quando ele responder, marque aqui.',
    grafica: `Na gráfica · previsão de chegada ${dataBr(s.arte_prev)}.`, sala: 'O adesivo está na sala e segue como Folder.' }[s.arte];
  return `<span class="rot-campo" style="margin-top:1.5rem">Adesivo · arte e gráfica</span>
    <div class="espelho-box">
      <p class="sub" style="margin:0 0 .5rem">${dica}</p>
      ${lista.length ? lista.map((x, i) => `<div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(x.nome)}</b><small>Modelo · ${esc(x.enviado_por || '')} · ${fmtDataHora(x.criado_em)}${i === 0 && lista.length > 1 ? ' · mais recente' : ''}</small></span>
        <button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver</button>${podeAnexar ? `<button class="link-sub" data-rem-mod="${x.id}">Remover</button>` : ''}</div>`).join('') : ''}
      ${podeAnexar ? `<div class="esp-envio"><input type="file" accept="application/pdf,.pdf" id="mod-arq"><button class="pilula escura peq" id="mod-env">${lista.length ? 'Anexar novo modelo' : 'Anexar modelo'}</button></div>` : ''}
      ${bt.length ? `<div class="acoes" style="margin-top:.6rem">${bt.join('')}</div>` : ''}
    </div>`;
}
function ligarAndamento(s, c) {
  $$('[data-rem-mod]', c).forEach((b) => (b.onclick = async () => {
    if (!(await confirmar('Remover este modelo do pedido?', { titulo: 'Remover modelo', ok: 'Remover', perigo: true }))) return;
    try { await chamar('anexos/' + b.dataset.remMod, { metodo: 'DELETE' }); toast('Modelo removido.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id); } catch (e) { tratarErro(e); }
  }));
  const modEnv = $('#mod-env', c);
  if (modEnv) modEnv.onclick = async () => {
    const arq = $('#mod-arq', c).files[0];
    if (!arq) return toast('Escolha o PDF do modelo.', 'erro');
    if (arq.size > 1900000) return toast('O PDF passa de 1,9 MB. Reduza o arquivo.', 'erro');
    modEnv.disabled = true; modEnv.textContent = 'Enviando…';
    try {
      const r = await fetch(`/api/solicitacoes/${s.id}/modelo`, { method: 'POST', body: arq, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/pdf', 'x-nome': encodeURIComponent(arq.name) } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.erro || 'Não consegui enviar o PDF.'), { status: r.status });
      toast('Modelo anexado. Mande no WhatsApp para o diretor aprovar.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id);
    } catch (e) { tratarErro(e); modEnv.disabled = false; modEnv.textContent = 'Anexar modelo'; }
  };
  $$('[data-pa]', c).forEach((b) => (b.onclick = () => acao(s.id, b.dataset.pa, b.dataset.parte)));
  $$('[data-fob]', c).forEach((b) => (b.onclick = async () => {
    try { await chamar(`solicitacoes/${s.id}/acao`, { metodo: 'POST', corpo: { acao: 'fob', ligar: b.dataset.fob === '1' } });
      toast(b.dataset.fob === '1' ? 'Aviso de FOB ligado. O técnico já vê.' : 'Aviso de FOB retirado.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id); } catch (e) { tratarErro(e); }
  }));
  $$('[data-ver-esp]', c).forEach((b) => (b.onclick = () => abrirVisorPdf(+b.dataset.verEsp, b.dataset.nome, token)));
}
// equipe: aprovar/recusar sempre à vista, numa barra fixa no rodapé da janela do pedido (depois de ver a resposta do diretor no WhatsApp)
function barraAprovacaoHTML(s) {
  if (!veOperacional() || s.status !== 'aguardando_aprovacao') return '';
  const dis = s.trava ? 'disabled' : '';
  const trava = s.trava ? `<small class="trv">🔒 Travado pela Visão Geral (${esc(s.trava.quem)}): destrave para continuar.</small>` : '';
  if (s.arte === 'aprov_modelo') return `<div class="barra-aprova"><div class="tx"><b>O diretor aprovou o modelo do adesivo?</b>${trava || '<small>Confira a resposta no grupo de amostras do WhatsApp e marque aqui.</small>'}</div>
    <div class="bts"><button class="no" data-a="recusar_modelo" ${dis}>Pedir ajuste</button><button class="ok" data-a="aprovar" ${dis}>✓ Modelo aprovado</button></div></div>`;
  return `<div class="barra-aprova"><div class="tx"><b>Aguardando a aprovação do diretor</b>${trava || `<small>Confira a resposta no grupo de amostras do WhatsApp e marque aqui${s.st_cif && s.st_folder === 'pedido' ? ' · o Folder é separado depois' : ''}.</small>`}</div>
    <div class="bts"><button class="no" data-a="recusar" ${dis}>Recusar</button><button class="ok" data-a="aprovar" ${dis}>✓ Aprovar pedido</button></div></div>`;
}
// pedido travado: faixa no topo, fácil de entender, com o motivo e quem travou
function faixaTravaHTML(s) {
  if (!s.trava) return '';
  return `<div class="banner-trava"><span class="ic">🔒</span><div class="tx"><b>Pedido travado pela Visão Geral</b><p>Motivo: ${esc(s.trava.motivo)}</p>
    <small>${esc(s.trava.quem)} travou ${fmtDataHora(s.trava.quando)} · as etapas ficam paradas até destravar</small></div>
    <button class="pilula peq bt-destravar" data-vg="destrava" data-id="${s.id}">🔓 Destravar</button></div>`;
}
// uma linha do registro de avisos do pedido (com quem tratou, quando a equipe marcou)
const msgAvisoHTML = (a) => `<div class="msg ${a.tipo}"><small>${ICO_AVISO[a.tipo] || '💬'} ${esc(a.quem)}${a.tipo === 'trava' ? ' travou' : a.tipo === 'destrava' ? ' destravou' : ''} · ${fmtDataHora(a.criado_em)}</small>${a.texto ? (a.tipo === 'trava' ? '<b>Motivo:</b> ' : '') + esc(a.texto) : ''}${a.tratado_em ? `<span class="trat">✓ Tratado por ${esc(a.tratado_por || '')} · ${fmtDataHora(a.tratado_em)}</span>` : ''}</div>`;
// comentários, travas e destravas da Visão Geral (a equipe vê no pedido; o técnico não)
function avisosPedidoHTML(s, titulo = 'Comentários da Visão Geral') {
  const avs = s.avisos || [];
  if (!avs.length) return '';
  return `<span class="rot-campo" style="margin-top:1.5rem">${titulo}</span><div class="av-pedido">${avs.map(msgAvisoHTML).join('')}</div>`;
}
async function excluirSolicitacao(id) {
  if (!(await confirmar(`Excluir a solicitação <b>#${id}</b> de vez? Somem os itens, os clientes, o histórico e o espelho anexado. Não dá para desfazer.<br><br>Se for só para parar o pedido e guardar o registro, use <b>Cancelar pedido</b>.`, { titulo: 'Excluir solicitação', ok: 'Excluir de vez', perigo: true }))) return;
  try {
    await chamar('solicitacoes/' + id, { metodo: 'DELETE' });
    toast(`Solicitação #${id} excluída.`, 'ok'); fecharModal(); await atualizarLista(true);
  } catch (e) { tratarErro(e); }
}
async function acao(id, nome, parte) {
  if (nome === 'excluir') return excluirSolicitacao(id);
  const doDetalhe = !!$('#modal');
  const corpo = { acao: nome, parte };
  if (nome === 'recusar') { corpo.obs = await pedirTexto('Recusar solicitação #' + id, 'Motivo da recusa, como o diretor respondeu (o técnico vai ver)', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'comentar') { corpo.obs = await pedirTexto('Comentário', 'Escreva o comentário', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'cancelar') { corpo.obs = await pedirTexto('Cancelar solicitação #' + id, 'Motivo do cancelamento', { longo: true }); if (corpo.obs == null) return; }
  const sx = todas.find((x) => x.id === +id) || cacheDet.get(+id) || {};
  const ehModelo = sx.arte === 'aprov_modelo';
  if (nome === 'aprovar' && !(await confirmar(ehModelo ? `O diretor aprovou o modelo do adesivo do pedido #${id} no WhatsApp? Ele segue para o orçamento da gráfica.` : `O diretor aprovou o pedido #${id} no WhatsApp? As partes seguem para confirmar no sistema.`, { titulo: ehModelo ? 'Modelo aprovado' : 'Aprovar pedido', ok: 'Sim, aprovou' }))) return;
  if (nome === 'recusar_modelo') { corpo.obs = await pedirTexto('Ajuste no modelo #' + id, 'O que o diretor pediu para mudar no modelo?', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'orcamento_recusado') { corpo.obs = await pedirTexto('Orçamento recusado #' + id, 'Motivo (opcional). O pedido volta para o modelo.', { longo: true, obrigatorio: false }); if (corpo.obs == null) return; }
  if (nome === 'orcamento_ok' && !(await confirmar(`O diretor aprovou o orçamento da gráfica do pedido #${id}? O adesivo vai para produção, com previsão de chegada em 7 dias.`, { titulo: 'Orçamento aprovado', ok: 'Sim, aprovou' }))) return;
  if (nome === 'chegou' && !(await confirmar(`O adesivo do pedido #${id} chegou na sala? Ele passa a seguir como Folder.`, { titulo: 'Chegou na sala', ok: 'Chegou' }))) return;
  if (nome === 'ja_tem' && !(await confirmar(`O adesivo do pedido #${id} já tem na sala? Pula o modelo e a gráfica e segue como Folder normal.`, { titulo: 'Já tem na sala', ok: 'Já tem' }))) return;
  if (nome === 'assumir') {
    const s = todas.find((x) => x.id === id);
    if (s && s.responsavel_id && s.responsavel_id !== eu.id && !(await confirmar(`O pedido #${id} está com ${esc(s.responsavel_nome)}. Assumir no lugar e continuar daqui?`, { titulo: 'Assumir pedido', ok: 'Assumir' }))) return;
  }
  try {
    await chamar(`solicitacoes/${id}/acao`, { metodo: 'POST', corpo });
    toast({ resolver_contestacao: 'Contestação marcada como resolvida.', aprovar: ehModelo ? 'Modelo aprovado. Segue para o orçamento da gráfica.' : 'Pedido aprovado!', recusar: 'Recusado.', assumir: 'Agora é com você!', lancar: parte === 'cif' ? 'CX marcada como lançada.' : 'Folder marcado como separado.', confirmar: 'Confirmado no sistema.', carregar: 'Liberado para carregamento.', cancelar: 'Cancelado.', reabrir: 'Reaberto.', comentar: 'Comentário salvo.', recusar_modelo: 'Ajuste registrado. Corrija o modelo e anexe de novo.', orcamento_ok: 'Na gráfica: previsão em 7 dias.', orcamento_recusado: 'Voltou para o modelo.', chegou: 'Chegou na sala. Segue como Folder.', ja_tem: 'Segue como Folder.' }[nome] || 'Feito.', 'ok');
    await atualizarLista(true);
    if (doDetalhe) abrirDetalhe(id); else fecharModal();
  } catch (e) { tratarErro(e); }
}
// ---------- detalhe do pedido: abre na hora e completa sem piscar ----------
// cache dos detalhes já abertos; cliques repetidos não abrem várias janelas; atualização troca só o conteúdo
const cacheDet = new Map();
let detPedido = 0;
async function buscarDetalhe(id) {
  const s = await chamar('solicitacoes/' + id + (emVisao() ? '?modo=visao' : ''));
  cacheDet.set(+id, s);
  if (!emVisao() && (s.avisos || []).some((a) => !a.lido_em)) setTimeout(carregarAvisos, 300); // abriu: os avisos desse pedido contam como lidos
  return s;
}
function cacheValido(id) { // só usa o cache se o pedido não mudou desde então
  const c = cacheDet.get(+id), l = todas.find((x) => x.id === +id);
  return c && (!l || l.atualizado_em === c.atualizado_em) ? c : null;
}
function preCarregar(id) { if (!cacheValido(id)) buscarDetalhe(id).catch(() => {}); }
function esqueletoDetalhe(id) {
  const l = todas.find((x) => x.id === +id) || {};
  return `<div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center">${l.status ? badge(l.status) : ''}<span class="sub">${l.tecnico_nome ? esc(l.tecnico_nome) : ''}</span></div>
    <div class="esqueleto-det"><span></span><span></span><span class="curta"></span></div><div class="esqueleto-det"><span></span><span class="curta"></span></div>`;
}
async function abrirDetalhe(id) {
  id = +id; const meu = ++detPedido;
  const m = $('#modal'), jaAberto = m && +m.dataset.sol === id;
  const c0 = cacheValido(id);
  if (!jaAberto) {
    if (c0) desenharDetalhe(c0);
    else { const l = todas.find((x) => x.id === id); abrirModal(`Solicitação #${id}`, esqueletoDetalhe(id), { sobr: l ? ROT_TIPO(l.tipo) : '' }); $('#modal').dataset.sol = id; }
  }
  try {
    const s = await buscarDetalhe(id);
    const agora = $('#modal');
    if (meu !== detPedido || !agora || +agora.dataset.sol !== id) return; // outro pedido foi aberto ou a janela fechou
    if (!jaAberto && c0 && JSON.stringify(c0) === JSON.stringify(s) && !agora.querySelector('.esqueleto-det')) return; // nada mudou
    desenharDetalhe(s);
  } catch (e) { if (meu === detPedido && $('#modal .esqueleto-det')) fecharModal(); tratarErro(e); }
}
function desenharDetalhe(s) {
  if (emVisao()) return desenharDetalheVisao(s);
  const t = s.tecnico || {};
  const c = colocarNoModal(s.id, `Solicitação #${s.id}`, `
      <div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center">${badge(s.status)}<span class="sub">Criada ${fmtDataHora(s.criado_em)} · atualizada ${tempoDesde(s.atualizado_em)}</span></div>
      ${faixaTravaHTML(s)}
      ${passosHTML(s, botoesProxPasso(s))}
      ${s.status === 'recusado' ? `<div class="aviso" style="margin-top:1rem"><b>Motivo da recusa:</b> ${esc(s.motivo_recusa)}</div>` : ''}
      ${avisosPedidoHTML(s)}
      <div class="grade">
        <div class="campo"><div class="rot">Técnico</div><div class="val">${esc(s.tecnico_nome)}${s.tecnico_cod ? " · " + s.tecnico_cod : " · sem código"}</div></div>
        ${t.gm ? `<div class="campo"><div class="rot">GM</div><div class="val">${esc(t.gm)}</div></div>` : ''}
        ${t.telefone ? `<div class="campo"><div class="rot">Telefone</div><div class="val">${esc(t.telefone)}</div></div>` : ''}
        <div class="campo"><div class="rot">Aprovação</div><div class="val">${s.aprovado_por ? esc(s.aprovado_por) + ' · ' + fmtDataHora(s.aprovado_em) : 'Aguardando aprovação'}</div></div>
        <div class="campo"><div class="rot">Responsável pelo envio</div><div class="val">${esc(s.responsavel_nome || 'Ninguém assumiu')}</div></div>
        ${s.data_necessaria ? `<div class="campo"><div class="rot">Receber até</div><div class="val">${fmtData(s.data_necessaria)}</div></div>` : ''}
      </div>
      ${s.clientes.map(blocoCliente).join('')}
      ${feedbackPainelHTML(s)}
      ${s.observacao ? `<p class="sub" style="margin-top:.75rem"><b>Observação do técnico:</b> ${esc(s.observacao)}</p>` : ''}
      ${espelhoHTML(s)}
      ${arteHTML(s)}
      ${andamentoHTML(s)}
      ${veOperacional() ? separacaoHTML(s) : ''}
      ${ehEquipe() && s.responsavel_id && s.responsavel_id !== eu.id && EM_ANDAMENTO.includes(s.status) ? `<div class="aviso" style="margin-top:1.25rem">Este pedido está com <b>${esc(s.responsavel_nome)}</b>. Se ${esc(s.responsavel_nome.split(' ')[0])} não puder continuar, clique em <b>Assumir no lugar</b>: o pedido passa para você nas mesmas etapas e fica registrado no histórico.</div>` : ''}
      <div class="acoes" id="botoes">${acoesPossiveis(s).map((a) => `<button class="pilula ${BOTOES[a][1]} peq" data-a="${a}">${a === 'assumir' && s.responsavel_id && s.responsavel_id !== eu.id ? `Assumir no lugar de ${esc(s.responsavel_nome.split(' ')[0])}` : BOTOES[a][0]}</button>`).join('')}</div>
      <span class="rot-campo" style="margin-top:1.5rem">Histórico</span>
      ${historicoHTML(s.historico)}
      ${barraAprovacaoHTML(s)}`, ROT_TIPO(s.tipo));
  $$('[data-a]', c).forEach((b) => (b.onclick = () => acao(s.id, b.dataset.a)));
  $$('[data-vg]', c).forEach((b) => (b.onclick = () => avisoVG(s.id, b.dataset.vg)));
  ligarAndamento(s, c);
  ligarSeparacao(s, c);
}
// feedback do teste que o técnico mandou depois da entrega
function feedbackPainelHTML(s) {
  const cls = (s.clientes || []).filter((c) => c.feedback);
  const falta = s.tipo === 'amostra' && (s.st_cif === 'entregue' || s.st_folder === 'entregue') && (s.clientes || []).some((c) => !c.feedback && ['teste', 'prospeccao', 'demonstracao', 'reposicao'].includes(c.finalidade));
  if (!cls.length && !falta) return '';
  return `<span class="rot-campo" style="margin-top:1.5rem">Feedback do teste</span>
    ${cls.map((c) => `<div class="fb-painel"><div><b>${esc(c.nome_cliente)}</b> <span class="fb-res ${c.feedback.resultado}">${c.feedback.resultado === 'aprovado' ? '✓ Aprovado' : '✕ Não aprovado'}</span> <span class="fb-est">${'★'.repeat(c.feedback.nota)}<span class="apag">${'★'.repeat(5 - c.feedback.nota)}</span></span></div>
      ${c.feedback.comentario ? `<p class="sub" style="margin:.3rem 0 0">${esc(c.feedback.comentario)}</p>` : ''}<small class="sub">${esc(c.feedback.quem || '')} · ${fmtDataHora(c.feedback.quando)}</small></div>`).join('')}
    ${falta ? '<p class="sub">Aguardando o técnico contar como foi o teste.</p>' : ''}`;
}
// Visão Geral: detalhes à esquerda; comentários e trava à direita (no celular, um embaixo do outro)
function desenharDetalheVisao(s) {
  const t = s.tecnico || {}, ativo = EM_ANDAMENTO.includes(s.status), n = passoVG(s);
  const c = colocarNoModal(s.id, esc(s.tecnico_nome), `
    <div class="vg-det">
      <div class="vg-esq">
        <div class="sub" style="margin-bottom:.75rem">#${s.id} · ${ROT_TIPO(s.tipo)} · feito ${fmtDataHora(s.criado_em)}${t.gm ? ' · GM ' + esc(t.gm) : ''}</div>
        ${s.trava ? `<div class="faixa-tr grande"><b>🔒 Travado por ${esc(s.trava.quem)}</b>${esc(s.trava.motivo)}<small>${fmtDataHora(s.trava.quando)} · a equipe não avança as etapas até destravar</small></div>` : ''}
        <div class="bloco-vg"><h4>Andamento</h4>${['recusado', 'cancelado'].includes(s.status) ? `<p><b>${STATUS[s.status]}</b>${s.motivo_recusa ? ' — ' + esc(s.motivo_recusa) : ''}</p>` : `<div class="bar">${PASSOS_VG.map((_, i) => `<i class="${i < n ? 'f' : ''}"></i>`).join('')}</div>
          <div class="etp"><span>${esc(etapaVG(s))}</span><span>${n}/5</span></div>`}
          ${s.aprovado_por ? `<p class="sub" style="margin-top:.4rem">Aprovado · ${esc(s.aprovado_por)} · ${fmtDataHora(s.aprovado_em)}</p>` : ''}
          ${s.responsavel_nome ? `<p class="sub">Com ${esc(s.responsavel_nome)} na equipe</p>` : ''}</div>
        ${s.clientes.map(blocoCliente).join('')}
        ${feedbackPainelHTML(s)}
        ${s.observacao ? `<div class="bloco-vg"><h4>Observação do técnico</h4><p>${esc(s.observacao)}</p></div>` : ''}
        ${(s.anexos || []).filter((x) => x.tipo === 'modelo').slice(0, 1).map((x) => `<div class="bloco-vg"><h4>Modelo do adesivo</h4><div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(x.nome)}</b></span><button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver</button></div></div>`).join('')}
        <details class="hist-vg"><summary>Histórico do pedido</summary>${historicoHTML(s.historico)}</details>
      </div>
      <div class="vg-dir">
        <h3>Comentários e trava</h3>
        <p class="sub">Só a equipe Institucional vê. O técnico não vê.</p>
        ${(s.avisos || []).map(msgAvisoHTML).join('') || '<p class="sub vazio-c">Nenhum comentário ainda.</p>'}
        <textarea id="vg-txt" rows="3" placeholder="Escreva um comentário para a equipe…"></textarea>
        <button class="pilula escura cheia peq" id="vg-com">💬 Comentar como ${esc(nomeCurto(quemAgora()))}</button>
        <div class="vg-trava">${s.trava ? `<p class="sub">Este pedido está <b class="verm">travado</b>. A equipe não consegue avançar as etapas até destravar.</p><button class="pilula contorno cheia peq" data-vg="destrava">🔓 Destravar</button>`
          : ativo ? `<p class="sub">Precisa segurar o pedido? A trava impede a equipe de avançar as etapas até alguém destravar.</p><button class="pilula contorno cheia peq trava" data-vg="trava">🔒 Travar andamento</button>` : ''}</div>
      </div>
    </div>`, ROT_TIPO(s.tipo));
  $('.modal', $('#modal')).classList.add('largo');
  $$('[data-vg]', c).forEach((b) => (b.onclick = () => avisoVG(s.id, b.dataset.vg)));
  $$('[data-ver-esp]', c).forEach((b) => (b.onclick = () => abrirVisorPdf(+b.dataset.verEsp, b.dataset.nome, token)));
  $('#vg-com', c).onclick = async (e) => {
    const texto = $('#vg-txt', c).value.trim();
    if (!texto) { $('#vg-txt', c).focus(); return toast('Escreva o comentário.', 'erro'); }
    const b = e.currentTarget; b.disabled = true;
    try { await chamar(`solicitacoes/${s.id}/aviso`, { metodo: 'POST', corpo: { tipo: 'comentario', texto, modo: 'visao' } }); cacheDet.delete(s.id); toast('Comentário enviado para a equipe.', 'ok'); await atualizarVisao(); abrirDetalhe(s.id); }
    catch (er) { tratarErro(er); b.disabled = false; }
  };
}
async function exportar() {
  try {
    const r = await fetch('/api/exportar', { headers: { authorization: 'Bearer ' + token } });
    if (!r.ok) throw Object.assign(new Error('Não foi possível exportar.'), { status: r.status });
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `solicitacoes_amostras_${hojeISO()}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  } catch (e) { tratarErro(e); }
}

// ---------------- separação para o Sankhya (CIF x Folder) ----------------
const volumeDe = (desc) => { // "SELADOR MASTER 4X5L" -> "5L"; "LAT PAST 20KG" -> "20KG"
  const m = [...String(desc).toUpperCase().matchAll(/(?:\d+\s*X\s*)?(\d+(?:[.,]\d+)?)\s*(ML|LT|L|KG|G)\b/g)].pop();
  return m ? m[1].replace(',', '.') + (m[2] === 'LT' ? 'L' : m[2]) : '';
};
const litros = (desc) => { const v = volumeDe(desc); return v.endsWith('ML') ? parseFloat(v) / 1000 : v.endsWith('L') ? parseFloat(v) : 0; };
const envioDe = (i) => i.envio || ((i.categoria || 'amostra') === 'amostra' && (i.unidade === 'CX' || /\b(CX|CAIXA)\b/i.test(i.descricao) || litros(i.descricao) >= 10 || /\d\s*KG\b/i.test(i.descricao)) ? 'CIF' : 'FOLDER');
function calcularFolder(s) {
  const itens = s.clientes.flatMap((c) => c.itens.map((i) => ({ ...i, cliente: c.nome_cliente })));
  const cif = itens.filter((i) => envioDe(i) === 'CIF');
  const folder = itens.filter((i) => envioDe(i) === 'FOLDER');
  const b5 = (i) => (i.categoria || 'amostra') === 'amostra' && volumeDe(i.descricao) === '5L';
  const bombonas = folder.filter(b5).reduce((a, i) => a + Number(i.qtd), 0);
  const outros = folder.filter((i) => !b5(i));
  const sugestao = folder.length ? Math.max(1, Math.ceil(bombonas / 4)) : 0;
  const ehCx = (i) => i.unidade === 'CX' || /\b(CX|CAIXA)\b/i.test(i.descricao);
  return { cif, caixasF: cif.filter(ehCx), grandes: cif.filter((i) => !ehCx(i)), folder, bombonas, outros, sugestao, caixas: s.folder_caixas != null ? s.folder_caixas : sugestao };
}
// botão que copia só um código (parceiro, item, PLT) para colar no Sankhya
const ICO_COPIA = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const btCopia = (v) => (v || v === 0 ? `<button class="cp" data-copiar="${esc(String(v))}" title="Copiar ${esc(String(v))}">${esc(String(v))}${ICO_COPIA}</button>` : '—');
// parceiro no Sankhya: o técnico/pessoa que pediu; em peça é o cliente (bonificação FOB, verba e saldo flex dele), um por cliente
function parceiroHTML(s) {
  const t = s.tecnico || {};
  if (s.tipo === 'peca') return (s.clientes || []).map((c) => `<div class="sep-parc fob"><div><div class="rot">Parceiro (cliente) · bonificação FOB</div><div class="det">${esc(c.nome_cliente || '')} · usa a verba e o saldo flex do cliente</div></div>${c.cod_cliente ? btCopia(c.cod_cliente) : '<span class="sub">cliente sem cadastro</span>'}</div>`).join('');
  return `<div class="sep-parc"><div><div class="rot">Parceiro (técnico)</div><div class="det">${esc(s.tecnico_nome || '')}</div></div>${t.cod ? btCopia(t.cod) : '<span class="urgente">sem código Sankhya</span>'}</div>`;
}
function separacaoHTML(s) {
  const t = s.tecnico || {}, f = calcularFolder(s);
  const linhaIt = (i) => linhaItem(i, `<div class="sub">${esc(i.cliente)}</div>`);
  const linhaCod = (i) => linhaIt(i).replace(/^<tr><td class="mono" style="width:4.5rem">[^<]*<\/td>/, `<tr><td style="width:6rem">${btCopia(i.cod_produto)}</td>`); // código copiável
  const falta = [!t.cod && 'código Sankhya', !t.plt_cod && 'PLT'].filter(Boolean);
  if (t.retira_local) {
    const todos = [...f.cif, ...f.folder];
    return `<span class="rot-campo" style="margin-top:1.5rem">Separação para o Sankhya</span>
    <div class="sep-bloco"><div class="sep-cab"><span class="tag-envio retira">Retira na empresa</span><b>${esc(s.tecnico_nome)} busca os itens aqui</b><span class="sub">não precisa de envio, PLT nem etiqueta</span></div>
      ${parceiroHTML(s)}<table><tbody>${todos.map(linhaCod).join('')}</tbody></table></div>`;
  }
  return `<span class="rot-campo" style="margin-top:1.5rem">Separação para o Sankhya</span>
  <div class="separacao${f.cif.length && f.folder.length ? '' : ' uma'}">
    ${f.cif.length ? `<div class="sep-bloco">
      <div class="sep-cab"><span class="tag-envio cif">CX</span><b>Itens em caixa ou maiores que 10L</b></div>
      ${parceiroHTML(s)}
      ${f.caixasF.length ? `<span class="sep-sub">Caixas fechadas</span><table><tbody>${f.caixasF.map(linhaCod).join('')}</tbody></table>` : ''}
      ${f.grandes.length ? `<span class="sep-sub">Bombonas de 10L ou mais (unidade)</span><table><tbody>${f.grandes.map(linhaCod).join('')}</tbody></table>` : ''}
      <div class="dica-cp">Clique no código para copiar.</div>
    </div>` : ''}
    ${f.folder.length ? `<div class="sep-bloco">
      <div class="sep-cab"><span class="tag-envio folder">Folder</span><b>Itens avulsos</b><span class="sub">separados e montados na sala</span></div>
      ${parceiroHTML(s)}
      <table><tbody>${f.folder.map(linhaIt).join('')}</tbody></table>
        <div class="grade" style="margin:.75rem 0">
          <div class="campo"><div class="rot">Bombonas de 5L</div><div class="val">${fmtQtd(f.bombonas)} → sugestão ${f.sugestao} caixa${f.sugestao === 1 ? '' : 's'}</div></div>
          ${f.outros.length ? `<div class="campo"><div class="rot">Outros itens</div><div class="val">${f.outros.length} ite${f.outros.length === 1 ? 'm' : 'ns'} (peças, materiais etc.) — confira o espaço</div></div>` : ''}
          <div class="campo"><div class="rot">Palete (PLT)</div><div class="val">${t.plt_cod ? `${btCopia(t.plt_cod)}<div class="plt-nome">${esc(t.plt_nome || '')}</div>` : '<span class="urgente">sem PLT cadastrado</span>'}</div></div>
          ${t.carga_dias || t.carga_horario ? `<div class="campo"><div class="rot">Fechamento de carga</div><div class="val">${esc(t.carga_dias || '')}${t.carga_horario ? ' · ' + esc(t.carga_horario) : ''}</div></div>` : ''}
        </div>
        ${falta.length ? `<div class="aviso" style="margin-bottom:.75rem">Falta cadastrar ${falta.join(' e ')} de ${esc(s.tecnico_nome)} (Painel → Técnicos → Editar).</div>` : ''}
        <div class="linha" style="align-items:flex-end">
          <div style="flex:0 0 9rem"><label for="f-cx">Caixas (volumes)</label><input type="number" min="0" max="99" inputmode="numeric" data-num="int" id="f-cx" value="${f.caixas}" ${ehEquipe() ? '' : 'disabled'}></div>
          <div class="acoes" style="margin-top:0;flex:3">
            ${ehEquipe() ? '<button class="pilula clara peq" id="f-salvar">Salvar caixas</button>' : ''}
            <button class="pilula escura peq seta" id="etiqueta" ${t.plt_cod ? '' : 'disabled'}><span>Imprimir etiqueta</span><span class="bola">${ICONES.diag}</span></button>
          </div>
        </div>
    </div>` : ''}
  </div>`;
}
function ligarSeparacao(s, raiz) {
  const t = s.tecnico || {}, f = calcularFolder(s);
  const cx = () => Math.max(0, parseInt($('#f-cx', raiz)?.value, 10) || 0);
  $$('[data-copiar]', raiz).forEach((b) => (b.onclick = async () => {
    await copiar(b.dataset.copiar);
    b.classList.add('ok'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('ok'), 1500);
  }));
  const b3 = $('#f-salvar', raiz); if (b3) b3.onclick = async () => {
    try { await chamar(`solicitacoes/${s.id}/folder`, { metodo: 'POST', corpo: { caixas: cx() } }); toast('Caixas salvas.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id); }
    catch (e) { tratarErro(e); }
  };
  const b4 = $('#etiqueta', raiz); if (b4) b4.onclick = () => imprimirEtiqueta(s, t, cx());
}
function imprimirEtiqueta(s, t, caixas) {
  if (!caixas) return toast('Informe quantas caixas deram.', 'erro');
  const w = window.open('', '_blank');
  if (!w) return toast('O navegador bloqueou a janela. Libere pop-ups para este site.', 'erro');
  const L = (r, v) => `<p><b>${r}:</b> ${esc(v ?? '')}</p>`;
  const pag = (n) => `<section>${L('COD PARCEIRO', t.cod || '—')}${L('NOME DO PARCEIRO', s.tecnico_nome)}${L('CÓD PALETE', t.plt_cod)}${L('NOME PALETE', t.plt_nome)}
    <p>QNTD VOL: ${caixas}</p>${L('CIDADE', t.cidade || '')}${L('RAMAL', '6191 INSTITUCIONAL')}<small>Solicitação #${s.id} · caixa ${n} de ${caixas}</small></section>`;
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiqueta #${s.id}</title><style>
    @page{size:A4 landscape;margin:12mm} body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#000}
    section{min-height:calc(100vh - 2px);display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;page-break-after:always;padding:0 4vw;box-sizing:border-box}
    section:last-child{page-break-after:auto} p{font-size:50px;margin:8px 0;line-height:1.18} b{font-weight:700} small{margin-top:28px;font-size:16px;color:#666}
    .barra{position:fixed;top:10px;right:10px} .barra button{font-size:15px;padding:8px 16px;cursor:pointer} @media print{.barra{display:none}}
  </style></head><body><div class="barra"><button onclick="print()">Imprimir</button></div>${Array.from({ length: caixas }, (_, i) => pag(i + 1)).join('')}
  <script>setTimeout(()=>print(),400)<\/script></body></html>`);
  w.document.close();
}

// ---------------- páginas internas (técnicos / usuários) ----------------
function paginaInterna(sobr, titulo, sub, extra, corpo) {
  app.innerHTML = `${cab(true)}
  <section class="shell secao" style="padding-top:3rem">
    <div class="cab-secao"><div><span class="sobr borda" data-r>${sobr}</span><h1 class="h2 rev">${linhas([titulo], 100)}</h1><p class="sub" data-r style="--d:250ms;margin-top:.75rem;max-width:40rem">${sub}</p></div>
      <div class="acoes" data-r style="--d:300ms;margin-top:0">${extra}</div></div>
    ${corpo}
  </section>${rodape()}`;
  ligar(); ligarRodape(); window.scrollTo(0, 0);
}

let tecs = [], equipePlan = null, filtroRegTec = '';
async function telaTecnicos() {
  paginaInterna('Cadastro', 'Técnicos e GMs', 'Quem aparece aqui com senha entra no site escolhendo o nome na lista. O código Sankhya, a região e o PLT são usados na separação dos envios (CX e Folder) e na etiqueta da caixa.',
    `${pilula('Aplicar lista de senhas', { id: 'aplicar-senhas', cls: 'escura' })}<button class="pilula contorno" id="base-cli">Base de clientes</button><button class="pilula contorno" id="estoque-cam">Estoque de camisetas</button><button class="pilula contorno" id="importar">Importar lista</button><button class="pilula contorno" id="add">${ICONES.mais} Adicionar um</button>`,
    `<div id="aviso-equipe"></div>
    <div style="display:flex;gap:.75rem;flex-wrap:wrap;margin-bottom:1rem">
      <input type="search" id="bt" placeholder="Buscar por nome, código, cidade ou região…" style="border-radius:9999px;max-width:28rem">
      <select id="f-reg-tec" style="width:16rem;border-radius:9999px"><option value="">Todas as regiões</option></select>
    </div>
    <div class="cartao-tab tabela-wrap"><table><thead><tr><th>Nome</th><th>Cód.</th><th>Região · PLT</th><th>Cidade</th><th class="num">Pedidos</th><th></th></tr></thead><tbody id="tb"><tr><td colspan="6" class="sub">Carregando…</td></tr></tbody></table></div>
    <div id="pendentes"></div>`);
  $('#importar').onclick = importarTecnicos;
  $('#aplicar-senhas').onclick = aplicarListaSenhas;
  $('#base-cli').onclick = baseClientes;
  $('#estoque-cam').onclick = estoqueCamisetas;
  $('#add').onclick = () => editarTecnico(null);
  $('#bt').oninput = desenharTecnicos;
  $('#f-reg-tec').onchange = (e) => { filtroRegTec = e.target.value; desenharTecnicos(); };
  try {
    tecs = await chamar('tecnicos');
    if (!equipePlan) equipePlan = (await (await fetch('/data/tecnicos_spini.json')).json()).equipe || [];
    desenharTecnicos();
  } catch (e) { tratarErro(e); }
}
async function recarregarTecnicos() { tecs = await chamar('tecnicos'); desenharTecnicos(); }
function desenharTecnicos() {
  // aviso: pessoas da planilha PLT (equipe Spini) ainda não cadastradas ou sem código/PLT
  const porNome = new Map(tecs.map((t) => [normN(t.nome), t]));
  const pendPlan = (equipePlan || []).filter((p) => { const t = porNome.get(normN(p.nome)); if (p.ativo === false) return !!(t && t.ativo); return !t || (p.cod && t.cod !== p.cod) || (p.plt_cod && t.plt_cod !== p.plt_cod) || (p.papel && t.papel !== p.papel) || (p.retira_local && !t.retira_local); });
  $('#aviso-equipe').innerHTML = pendPlan.length ? `<div class="pendentes" style="margin:0 0 1.5rem">
    <span class="sobr">Planilha de códigos PLT — equipe Spini</span>
    <h3 style="margin-top:.5rem">${pendPlan.length} pessoa${pendPlan.length === 1 ? '' : 's'} para carregar ou atualizar</h3>
    <p class="sub" style="margin-top:.3rem">Cadastra técnicos e GMs com código Sankhya, cidade, região, PLT e fechamento de carga. Quem já existe é atualizado e mantém a senha. Os novos entram sem senha (vocês definem logo abaixo).</p>
    <div class="acoes">${pilula('Carregar cadastro da planilha', { id: 'carregar-equipe' })}</div></div>` : '';
  const ce = $('#carregar-equipe');
  if (ce) ce.onclick = async () => {
    if (ce.disabled) return;
    ce.disabled = true; $('span', ce).textContent = 'Carregando… aguarde';
    try {
      const r = await chamar('tecnicos/importar', { metodo: 'POST', corpo: { linhas: pendPlan.map((p) => ({ ...p, sem_senha: true })) } });
      toast(`${r.novos.length} cadastrados e ${r.atualizados} atualizados.${r.erros.length ? ' ' + r.erros.length + ' com erro.' : ''}`, r.erros.length ? 'erro' : 'ok');
      if (r.erros.length) console.warn(r.erros);
      await recarregarTecnicos();
    } catch (e) { tratarErro(e); await recarregarTecnicos().catch(() => {}); }
    finally { ce.disabled = false; }
  };
  // filtro de região
  const regs = [...new Set(tecs.map((t) => t.regiao).filter(Boolean))].sort();
  $('#f-reg-tec').innerHTML = '<option value="">Todas as regiões</option>' + regs.map((r) => `<option ${r === filtroRegTec ? 'selected' : ''}>${esc(r)}</option>`).join('');
  const q = ($('#bt').value || '').toLowerCase();
  const l = tecs.filter((t) => (!filtroRegTec || t.regiao === filtroRegTec) && (!q || [t.cod, t.nome, t.gm, t.cidade, t.regiao, t.plt_cod].join(' ').toLowerCase().includes(q)));
  $('#tb').innerHTML = l.length ? l.map((t) => `<tr style="${t.ativo ? '' : 'opacity:.5'}">
    <td><b>${esc(t.nome)}</b> ${t.papel === 'GM' ? '<span class="st st-aprovado">GM</span>' : ''}${t.ativo ? '' : ' <span class="st st-cancelado">inativo</span>'}${t.tem_pin ? '' : ' <span class="st st-aguardando_aprovacao">sem senha</span>'}${t.retira_local ? ' <span class="tag-envio retira">retira na empresa</span>' : ''}</td>
    <td class="mono">${t.cod || '<span class="st st-cancelado">sem código</span>'}</td>
    <td>${t.regiao ? esc(t.regiao) : '—'}${t.plt_cod ? `<div class="sub">PLT ${t.plt_cod}</div>` : ''}</td>
    <td>${esc(t.cidade || '')}</td>
    <td class="num">${t.n_solicitacoes}</td>
    <td style="white-space:nowrap;text-align:right"><button class="pilula clara peq" data-ed="${t.id}">Editar</button> <button class="pilula contorno peq" data-pin="${t.id}">Senha</button>${papel() === 'admin' ? ` <button class="pilula vermelha peq" data-exc-tec="${t.id}">Excluir</button>` : ''}</td></tr>`).join('')
    : `<tr><td colspan="6" class="sub" style="padding:1.5rem">${tecs.length ? 'Ninguém encontrado com esse filtro.' : 'Ninguém cadastrado ainda. Use "Carregar cadastro da planilha" acima.'}</td></tr>`;
  $$('[data-ed]').forEach((b) => (b.onclick = () => editarTecnico(tecs.find((t) => t.id == b.dataset.ed))));
  $$('[data-pin]').forEach((b) => (b.onclick = () => definirSenha(tecs.find((t) => t.id == b.dataset.pin))));
  $$('[data-exc-tec]').forEach((b) => (b.onclick = async () => {
    const t = tecs.find((x) => x.id == b.dataset.excTec); if (!t) return;
    const n = Number(t.n_solicitacoes) || 0;
    if (!(await confirmar(`Excluir <b>${esc(t.nome)}</b>${t.papel === 'GM' ? ' (GM)' : ''} de vez? O cadastro e a senha são apagados do banco e o nome sai da lista de login. Não dá para desfazer.${n ? `<br><br>Os ${n} pedido(s) dele continuam no painel, com o nome no histórico.` : ''}<br><br>Se for só para tirar o acesso por um tempo, use <b>Editar</b> e desmarque "Ativo".`, { titulo: 'Excluir técnico', ok: 'Excluir de vez', perigo: true }))) return;
    try { await chamar('tecnicos/' + t.id, { metodo: 'DELETE' }); toast(`${t.nome.split(' ')[0]} excluído.`, 'ok'); await recarregarTecnicos(); } catch (e) { tratarErro(e); }
  }));
  // quem ainda não tem senha: digita a senha ali mesmo
  const semSenha = tecs.filter((t) => t.ativo && !t.tem_pin);
  $('#pendentes').innerHTML = semSenha.length ? `<div class="pendentes">
    <span class="sobr">Acesso ao site</span>
    <h3 style="margin-top:.5rem">${semSenha.length} sem senha</h3>
    <p class="sub" style="margin-top:.3rem">Digite a senha de cada pessoa (a mesma do painel de monitorados) e clique na seta ou aperte Enter: o nome passa a aparecer na lista da tela de login.</p>
    <div class="pend-lista">${semSenha.map((t) => `<div class="pend"><span title="${esc(t.nome)}">${esc(t.nome)}${t.papel === 'GM' ? ' · GM' : ''}</span><input type="text" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Senha" data-id="${t.id}"><button aria-label="Salvar senha de ${esc(t.nome)}" data-ativar>${ICONES.seta}</button></div>`).join('')}</div>
  </div>` : '';
  $$('.pend input').forEach((inp) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.nextElementSibling.click(); }));
  $$('[data-ativar]').forEach((b) => (b.onclick = async () => {
    const inp = b.previousElementSibling, pin = inp.value.trim();
    if (pin.length < 4) { toast('A senha precisa ter pelo menos 4 caracteres.', 'erro'); inp.focus(); return; }
    try {
      await chamar(`tecnicos/${inp.dataset.id}/pin`, { metodo: 'POST', corpo: { pin } });
      const t = tecs.find((x) => x.id == inp.dataset.id);
      toast(`${t.nome.split(' ')[0]}: senha salva.`, 'ok');
      await recarregarTecnicos();
      const prox = $('.pend input'); if (prox) prox.focus();
    } catch (e) { tratarErro(e); }
  }));
  const ta = $('#todos-aleatorio');
  if (ta) ta.onclick = async () => {
    if (!(await confirmar(`Gerar senhas aleatórias para as ${semSenha.length} pessoas sem senha? Elas aparecem na próxima tela para vocês anotarem.`))) return;
    try {
      const novos = [];
      for (const t of semSenha) { const r = await chamar(`tecnicos/${t.id}/pin`, { metodo: 'POST', corpo: {} }); novos.push({ ...t, pin: r.pin }); }
      await recarregarTecnicos(); mostrarPins(novos);
    } catch (e) { tratarErro(e); }
  };
}
const msgAcesso = (t, pin) => `Olá, ${t.nome.split(' ')[0]}! Agora os pedidos de amostras são feitos pelo site:\n${location.origin}\n\nNa tela de entrada, escolha o seu nome na lista e digite a senha: ${pin}\n\nDá para trocar a senha depois de entrar.`;
function definirSenha(t) {
  const c = abrirModal('Senha do técnico', `<p class="sub">${esc(t.nome)}</p>
    <form id="f-sen"><label>Nova senha</label><input type="text" id="s-pin" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="A mesma do painel de monitorados">
    <div class="acoes" style="justify-content:space-between"><button type="button" class="link-sub" id="s-aleat">Gerar uma aleatória</button>${pilula('Salvar senha', { tipo: 'submit' })}</div></form>
    <div id="s-ok"></div>`, { peq: true, sobr: 'Acesso do técnico' });
  const salvar = async (pin) => {
    try {
      const r = await chamar(`tecnicos/${t.id}/pin`, { metodo: 'POST', corpo: pin ? { pin } : {} });
      $('#s-ok', c).innerHTML = `<div class="pin-mostra tab">${r.pin}</div><div class="aviso">Senha salva. Envie para o técnico.</div><div class="acoes">${pilula('Copiar mensagem para WhatsApp', { id: 'cp' })}</div>`;
      $('#cp', c).onclick = () => copiar(msgAcesso(t, r.pin));
      $('#f-sen', c).classList.add('oculto');
      recarregarTecnicos();
    } catch (e) { tratarErro(e); }
  };
  $('#s-pin', c).focus();
  $('#f-sen', c).onsubmit = (e) => { e.preventDefault(); const p = $('#s-pin').value.trim(); if (p.length < 4) return toast('A senha precisa ter pelo menos 4 caracteres.', 'erro'); salvar(p); };
  $('#s-aleat', c).onclick = () => salvar(null);
}
function editarTecnico(t) {
  const novo = !t; t = t || { id: 0, cod: '', nome: '', gm: '', diretor: '', telefone: '', ativo: 1, papel: 'Técnico' };
  const c = abrirModal(novo ? 'Adicionar pessoa' : 'Editar cadastro', `<form id="f-t">
    <label>Nome</label><input type="text" id="t-nome" value="${esc(t.nome)}" required>
    <div class="linha"><div style="flex:0 0 10rem"><label>Cód. Sankhya (opcional)</label><input type="tel" inputmode="numeric" data-num="int" id="t-cod" value="${t.cod || ''}" placeholder="Ex.: 19386"></div>
      ${novo ? '<div style="flex:0 0 12rem"><label>Senha</label><input type="text" id="t-pin" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Senha"></div>' : ''}</div>
    <div class="linha"><div><label>GM</label><input type="text" id="t-gm" value="${esc(t.gm || '')}"></div>
</div>
    <div class="linha"><div><label>Papel</label><select id="t-papel"><option ${t.papel !== 'GM' ? 'selected' : ''}>Técnico</option><option ${t.papel === 'GM' ? 'selected' : ''}>GM</option></select></div>
      <div><label>Telefone</label><input type="tel" data-num="tel" id="t-tel" value="${esc(t.telefone || '')}"></div></div>
    <div class="linha"><div><label>Cidade</label><input type="text" id="t-cid" value="${esc(t.cidade || '')}" placeholder="Ex.: GOIANIA - GO"></div>
      <div><label>Região</label><input type="text" id="t-reg" value="${esc(t.regiao || '')}" placeholder="Ex.: YGO-GOIANIA-LC"></div></div>
    <div class="linha"><div style="flex:0 0 8rem"><label>Cód. PLT</label><input type="tel" inputmode="numeric" data-num="int" id="t-plt" value="${t.plt_cod || ''}"></div>
      <div><label>Nome do PLT</label><input type="text" id="t-pltn" value="${esc(t.plt_nome || '')}" placeholder="PLT MATERIAL PDV - …"></div></div>
    <div class="linha"><div><label>Fechamento de carga (dias)</label><input type="text" id="t-dias" value="${esc(t.carga_dias || '')}" placeholder="Ex.: SEG - QUA - SEX"></div>
      <div style="flex:0 0 8rem"><label>Horário</label><input type="text" inputmode="numeric" data-num="hora" id="t-hora" value="${esc(t.carga_horario || '')}" placeholder="12:00"></div></div>
    <label class="check"><input type="checkbox" id="t-ret" ${t.retira_local ? 'checked' : ''}> Retira os itens na empresa (não precisa de envio, PLT nem etiqueta)</label>
    ${novo ? '<p class="ajuda">Se deixar a senha em branco, o sistema gera uma aleatória.</p>' : `<label class="check"><input type="checkbox" id="t-at" ${t.ativo ? 'checked' : ''}> Ativo (aparece na lista de login e pode pedir)</label>`}
    <div class="acoes">${pilula('Salvar', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Técnico' });
  $('#f-t', c).onsubmit = async (e) => {
    e.preventDefault();
    const d = { cod: $('#t-cod').value.trim(), nome: $('#t-nome').value, gm: $('#t-gm').value, diretor: '', telefone: $('#t-tel').value,
      papel: $('#t-papel').value, cidade: $('#t-cid').value, regiao: $('#t-reg').value, plt_cod: $('#t-plt').value, plt_nome: $('#t-pltn').value, carga_dias: $('#t-dias').value, carga_horario: $('#t-hora').value, retira_local: $('#t-ret').checked };
    if (d.cod && !/^\d+$/.test(d.cod)) return toast('O código precisa ser só números.', 'erro');
    try {
      if (novo) {
        const pin = $('#t-pin').value.trim();
        if (pin && pin.length < 4) return toast('A senha precisa ter pelo menos 4 caracteres.', 'erro');
        const r = await chamar('tecnicos/importar', { metodo: 'POST', corpo: { linhas: [{ ...d, pin: pin || undefined }] } });
        if (r.erros && r.erros.length) return toast(r.erros[0], 'erro');
        if (r.novos.length) mostrarPins(r.novos); else { fecharModal(); toast('Técnico já existia — dados atualizados.', 'ok'); }
      } else { await chamar('tecnicos/' + t.id, { metodo: 'POST', corpo: { ...d, ativo: $('#t-at').checked } }); fecharModal(); toast('Salvo!', 'ok'); }
      await recarregarTecnicos();
    } catch (er) { tratarErro(er); }
  };
}
function importarTecnicos() {
  const c = abrirModal('Importar lista de técnicos', `
    <p class="sub">Copie as colunas da planilha (Excel) e cole abaixo, nesta ordem:</p>
    <div class="grade" style="font-size:.85rem"><b style="font-weight:500">Nome · Senha · Cód. Sankhya · GM · Telefone</b></div>
    <p class="ajuda">Só o Nome é obrigatório. Sem senha, o sistema gera uma. Quem já existe (mesmo nome ou mesmo código) é atualizado. Use esta tela também para colar os códigos quando chegarem.</p>
    <textarea id="imp" style="min-height:12rem;margin-top:.75rem" placeholder="GABRIEL VINICIUS MIZAEL DE OLIVEIRA	1234	19386	SS-FERNANDO DF	(64) 99999-0000"></textarea>
    <div class="ajuda" id="prev"></div>
    <div class="acoes">${pilula('Importar', { id: 'ir' })}</div>`, { sobr: 'Planilha' });
  const parse = () => $('#imp', c).value.split(/\r?\n/).map((l) => l.split(/\t|;/).map((x) => x.trim()))
    .filter((p) => p[0] && /[A-Za-zÀ-ú]{3}/.test(p[0]) && !/^nome$/i.test(p[0]))
    .map((p) => ({ nome: p[0], pin: p[1] || undefined, cod: p[2] || '', gm: p[3] || '', telefone: p[4] || '' }));
  $('#imp', c).oninput = () => { const l = parse(); $('#prev', c).textContent = l.length ? `${l.length} técnico(s) reconhecido(s). Primeiro: ${l[0].nome}` : ''; };
  $('#ir', c).onclick = async () => {
    const linhasImp = parse();
    if (!linhasImp.length) { toast('Não reconheci nenhuma linha. A primeira coluna precisa ser o nome.', 'erro'); return; }
    try {
      const r = await chamar('tecnicos/importar', { metodo: 'POST', corpo: { linhas: linhasImp } });
      await recarregarTecnicos();
      if (r.erros && r.erros.length) toast(r.erros.length + ' linha(s) com erro: ' + r.erros[0], 'erro');
      if (r.novos.length) mostrarPins(r.novos, r.atualizados); else { fecharModal(); toast(`${r.atualizados} técnico(s) atualizado(s).`, 'ok'); }
    } catch (e) { tratarErro(e); }
  };
}
function mostrarPins(novos, atualizados = 0) {
  const c = abrirModal('Técnicos cadastrados', `
    <div class="aviso">Anote ou envie agora: por segurança as senhas não aparecem de novo. Se perder, é só definir outra em "Senha".</div>
    ${atualizados ? `<p class="sub" style="margin-top:.75rem">${atualizados} técnico(s) já existiam e foram atualizados.</p>` : ''}
    <div class="cartao-tab tabela-wrap" style="margin-top:1rem"><table><thead><tr><th>Nome</th><th>Senha</th><th></th></tr></thead><tbody>
    ${novos.map((n, i) => `<tr><td>${esc(n.nome)}</td><td class="tab"><b>${n.pin}</b></td><td><button class="link-sub" data-i="${i}">Mensagem</button></td></tr>`).join('')}
    </tbody></table></div>
    <div class="acoes">${pilula('Copiar lista completa', { id: 'cp-todos' })}</div>`, { sobr: 'Acesso dos técnicos' });
  $('#cp-todos', c).onclick = () => copiar('Nome\tSenha\n' + novos.map((n) => `${n.nome}\t${n.pin}`).join('\n'));
  $$('[data-i]', c).forEach((b) => (b.onclick = () => { const n = novos[+b.dataset.i]; copiar(msgAcesso(n, n.pin)); }));
}

async function telaUsuarios() {
  paginaInterna('Acessos', 'Usuários', 'Equipe Institucional, administradores e a senha da Visão Geral (acesso de acompanhamento do Spini e do Neidson).', '',
    `<div class="bloco" id="cfg-visao"><div class="topo-b"><h3>Senha da Visão Geral</h3></div><p class="sub">Carregando…</p></div>
    <div class="bloco" id="cfg-email"><div class="topo-b"><h3>Avisos por e-mail</h3></div><p class="sub">Carregando…</p></div>
    <div class="bloco"><div class="topo-b"><h3>Novo usuário</h3></div>
    <form id="f-u"><div class="linha"><div><label>Nome</label><input type="text" id="u-nome" required placeholder="Ex.: José Nelson"></div>
      <div><label>Login</label><input type="text" id="u-login" required autocapitalize="none" placeholder="ex.: jose.nelson"></div></div>
    <div class="linha"><div><label>Papel</label><select id="u-papel"><option value="equipe">Equipe Institucional</option><option value="admin">Administrador</option></select></div>

      <div><label>Senha inicial (mín. 6)</label><div class="campo-senha"><input type="password" id="u-senha" required minlength="6" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false"><button type="button" class="mostrar">Mostrar</button></div></div></div>
    <div class="acoes">${pilula('Criar usuário', { tipo: 'submit' })}</div></form></div>
    <div class="cartao-tab tabela-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Papel</th><th></th></tr></thead><tbody id="tu"></tbody></table></div>`);
  desenharCfgEmail(); desenharCfgVisao();
  ligarMostrarSenha($('#f-u'));
  $('#f-u').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await chamar('usuarios', { metodo: 'POST', corpo: { nome: $('#u-nome').value, login: $('#u-login').value, papel: $('#u-papel').value, senha: $('#u-senha').value } });
      toast('Usuário criado!', 'ok'); telaUsuarios();
    } catch (er) { tratarErro(er); }
  };
  try {
    const us = await chamar('usuarios');
    const souSupremo = !!(us.find((u) => u.id === eu.id) || {}).supremo;
    if (!souSupremo) { const op = $('#u-papel option[value="admin"]'); if (op) op.remove(); } // só o administrador principal cria administradores
    const apagado = (u) => (u.ativo ? '' : ' style="opacity:.5"');
    const NOMES_PAPEL = { admin: 'Administrador', equipe: 'Equipe Institucional', visao: 'Visão Geral', diretor: 'Diretor (cargo antigo)' };
    // quem pode trocar o cargo: ninguém mexe no principal nem no próprio; cargo de adm (dar ou tirar) só o principal
    const cargoHTML = (u) => {
      const rot = NOMES_PAPEL[u.papel] + (u.supremo ? ' · principal' : '');
      if (u.supremo || u.id === eu.id || (u.papel === 'admin' && !souSupremo) || u.papel === 'diretor' || u.papel === 'visao') return `<span${apagado(u)}>${rot}${u.ativo ? '' : ' · inativo'}</span>`;
      const ops = souSupremo ? ['equipe', 'admin'] : ['equipe'];
      return `<select class="sel-cargo" data-cargo="${u.id}" data-nome="${esc(u.nome)}" data-atual="${u.papel}" aria-label="Cargo de ${esc(u.nome)}">${ops.map((k) => `<option value="${k}" ${k === u.papel ? 'selected' : ''}>${NOMES_PAPEL[k]}</option>`).join('')}</select>${u.ativo ? '' : ' <span class="sub">· inativo</span>'}`;
    };
    const mexe = (u) => !u.supremo || souSupremo; // a conta do principal só ele mexe
    $('#tu').innerHTML = us.map((u) => `<tr><td${apagado(u)}><b>${esc(u.nome)}</b></td><td class="mono"${apagado(u)}>${esc(u.login)}</td>
      <td>${cargoHTML(u)}</td>
      <td style="white-space:nowrap;text-align:right">${mexe(u) ? `<button class="pilula clara peq" data-senha="${u.id}">Nova senha</button> <button class="pilula contorno peq" data-at="${u.id}" data-v="${u.ativo ? 0 : 1}">${u.ativo ? 'Desativar' : 'Ativar'}</button>` : ''}${u.id !== eu.id && !u.supremo ? ` <button class="pilula vermelha peq" data-exc="${u.id}" data-nome="${esc(u.nome)}">Excluir</button>` : ''}</td></tr>`).join('');
    $$('[data-cargo]').forEach((sel) => (sel.onchange = async () => {
      const novo = sel.value, atual = sel.dataset.atual;
      if (!(await confirmar(`Trocar o cargo de <b>${esc(sel.dataset.nome)}</b> de <b>${NOMES_PAPEL[atual]}</b> para <b>${NOMES_PAPEL[novo]}</b>? Vale na hora, mesmo com o site aberto.`, { titulo: 'Trocar cargo', ok: 'Trocar' }))) { sel.value = atual; return; }
      try { await chamar('usuarios/' + sel.dataset.cargo, { metodo: 'POST', corpo: { papel: novo } }); toast('Cargo alterado.', 'ok'); telaUsuarios(); } catch (e) { sel.value = atual; tratarErro(e); }
    }));
    $$('[data-exc]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmar(`Excluir <b>${esc(b.dataset.nome)}</b> de vez? O acesso é apagado do banco e não dá para desfazer. O nome continua no histórico dos pedidos antigos.`, { titulo: 'Excluir usuário', ok: 'Excluir', perigo: true }))) return;
      try { await chamar('usuarios/' + b.dataset.exc, { metodo: 'DELETE' }); toast('Usuário excluído.', 'ok'); telaUsuarios(); } catch (e) { tratarErro(e); }
    }));
    $$('[data-senha]').forEach((b) => (b.onclick = async () => {
      const s = await pedirTexto('Nova senha', 'Nova senha (mín. 6 caracteres)'); if (!s) return;
      try { await chamar('usuarios/' + b.dataset.senha, { metodo: 'POST', corpo: { senha: s } }); toast('Senha alterada.', 'ok'); } catch (e) { tratarErro(e); }
    }));
    $$('[data-at]').forEach((b) => (b.onclick = async () => {
      try { await chamar('usuarios/' + b.dataset.at, { metodo: 'POST', corpo: { ativo: b.dataset.v === '1' } }); telaUsuarios(); } catch (e) { tratarErro(e); }
    }));
  } catch (e) { tratarErro(e); }
}

// ---------------- iniciar ----------------
iniciarAbertura(async () => {
  try { const st = await api('status'); if (st.precisaSetup) return telaSetup(); }
  catch (e) { app.innerHTML = `<div class="shell secao"><h2 class="h2">Não consegui falar com o servidor</h2><p class="sub">${esc(e.message)}</p></div>`; return; }
  if (!token) return telaLogin();
  try { eu = (await chamar('me')).usuario; if (eu.t !== 'usr') throw Object.assign(new Error(''), { status: 401 }); guardar('tok_painel_user', eu); }
  catch { return sair(); }
  irPara('solicitacoes');
});


// ---------- aplicar a lista de senhas (as mesmas que eles já usam no painel de monitorados) ----------
// aceita o texto do arquivo de credenciais: NOME  usuario  senha (colunas separadas por 2+ espaços ou TAB)
function lerListaSenhas(texto) {
  const out = [];
  for (const linha of String(texto).split(/\r?\n/)) {
    const p = linha.trim().split(/\t+|\s{2,}/).map((x) => x.trim()).filter(Boolean);
    if (p.length < 3 || /^[-=]+$/.test(p[0]) || /^TECNICO$/i.test(p[0]) || p[1].startsWith('--')) continue;
    const senha = p[p.length - 1].replace(/^\((.*)\)$/, '$1');
    out.push({ nome: p[0].replace(/\s*\(.*\)\s*$/, ''), usuario: p[1], senha });
  }
  return out;
}
function casarNome(nome) {
  const n = normN(nome), pal = n.split(' ');
  const tecs = window.tecsAtivos || [];
  const ex = tecs.find((t) => normN(t.nome) === n); if (ex) return { t: ex, certo: true };
  // mesmo começo (ex.: "ESTEVAO VIANA" -> "ESTEVAO VIANA FARIA") ou primeiro + último nome iguais
  const cands = tecs.filter((t) => { const m = normN(t.nome), mp = m.split(' ');
    return m.startsWith(n + ' ') || n.startsWith(m + ' ') || (mp[0] === pal[0] && mp.includes(pal[pal.length - 1]) && pal.length > 1); });
  if (cands.length === 1) return { t: cands[0], certo: false };
  // grafia parecida (SOUSA x SOUZA)
  const sem = (x) => normN(x).replace(/Z/g, 'S');
  const c2 = tecs.filter((t) => sem(t.nome) === sem(nome));
  return c2.length === 1 ? { t: c2[0], certo: false } : { t: null, certo: false };
}
function aplicarListaSenhas() {
  const c = abrirModal('Aplicar lista de senhas', `
    <p class="sub">Cole aqui o conteúdo do arquivo de credenciais (nome, usuário e senha em cada linha). Cada pessoa passa a entrar no site com a <b>mesma senha</b> que já usa no painel de monitorados. O site guarda só a senha protegida, nunca o texto.</p>
    <textarea id="ls-txt" style="min-height:12rem;margin-top:.75rem;font-family:ui-monospace,monospace;font-size:.8rem" placeholder="CAUA HENRIQUE OLIVEIRA DE SOUSA     caua.sousa     ********"></textarea>
    <div class="acoes">${pilula('Conferir nomes', { id: 'ls-conf', cls: 'escura' })}</div>
    <div id="ls-prev"></div>`, { sobr: 'Técnicos e GMs' });
  $('#ls-conf', c).onclick = () => {
    const lista = lerListaSenhas($('#ls-txt', c).value);
    if (!lista.length) return toast('Não encontrei nenhuma linha com nome, usuário e senha.', 'erro');
    const opcoes = (sel) => `<option value="">Ignorar (não mexer)</option><option value="novo">+ Cadastrar como novo técnico</option>` +
      tecs.filter((t) => t.ativo).map((t) => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.nome)}${t.papel === 'GM' ? ' (GM)' : ''}</option>`).join('');
    window.tecsAtivos = tecs.filter((t) => t.ativo); // quem saiu da empresa (inativo) nunca recebe senha automaticamente
    const linhas = lista.map((l) => ({ ...l, ...casarNome(l.nome) }));
    const usados = new Set(linhas.filter((l) => l.t).map((l) => l.t.id));
    const fora = tecs.filter((t) => t.ativo && t.tem_pin && !usados.has(t.id));
    $('#ls-prev', c).innerHTML = `
      <span class="rot-campo" style="margin-top:1.5rem">Confira quem recebe cada senha</span>
      <p class="sub">Verde: nome igual ao cadastro. Amarelo: nome parecido, confira. Vermelho: não achei, escolha a pessoa, cadastre como novo ou deixe "Ignorar".</p>
      <div class="cartao-tab tabela-wrap" style="margin-top:.6rem"><table><thead><tr><th>Na lista</th><th>Pessoa no cadastro</th></tr></thead><tbody>
      ${linhas.map((l, i) => `<tr class="ls-${l.t ? (l.certo ? 'ok' : 'conf') : 'nao'}"><td><b>${esc(l.nome)}</b><div class="sub">${esc(l.usuario)}</div></td>
        <td><select data-ls="${i}">${opcoes(l.t ? l.t.id : null)}</select></td></tr>`).join('')}
      </tbody></table></div>
      ${fora.length ? `<label class="check" style="margin-top:1rem"><input type="checkbox" id="ls-apagar"> Apagar a senha de quem não está na lista (${fora.length}: ${esc(fora.map((t) => t.nome.split(' ').slice(0, 2).join(' ')).join(', '))}). Essas pessoas somem da tela de login até receberem uma senha.</label>` : ''}
      <div class="acoes">${pilula('Aplicar senhas', { id: 'ls-ok', cls: 'escura', seta: 'diag' })}</div>`;
    $('#ls-ok', c).onclick = async (e) => {
      const b = e.currentTarget; if (b.disabled) return;
      const sel = $$('[data-ls]', c).map((s) => ({ l: linhas[+s.dataset.ls], v: s.value }));
      const dup = sel.filter((x) => x.v && x.v !== 'novo').map((x) => x.v).filter((v, i, a) => a.indexOf(v) !== i);
      if (dup.length) return toast('A mesma pessoa foi escolhida para duas linhas: ' + tecs.find((t) => t.id == dup[0]).nome, 'erro');
      const corpo = { linhas: sel.filter((x) => x.v && x.v !== 'novo').map((x) => ({ id: +x.v, senha: x.l.senha })),
        novos: sel.filter((x) => x.v === 'novo').map((x) => ({ nome: x.l.nome, senha: x.l.senha })), apagarOutros: !!($('#ls-apagar', c) || {}).checked };
      if (!corpo.linhas.length && !corpo.novos.length) return toast('Nenhuma linha escolhida.', 'erro');
      if (!(await confirmar(`Definir ${corpo.linhas.length + corpo.novos.length} senhas${corpo.apagarOutros ? ' e apagar a senha de quem não está na lista' : ''}?`, { titulo: 'Aplicar senhas', ok: 'Aplicar' }))) return;
      b.disabled = true;
      try {
        const r = await chamar('tecnicos/senhas', { metodo: 'POST', corpo });
        fecharModal(); toast(`${r.definidas} senhas definidas${r.criados ? `, ${r.criados} cadastrados` : ''}${r.apagados ? `, ${r.apagados} apagadas` : ''}.`, 'ok');
        await recarregarTecnicos();
      } catch (er) { tratarErro(er); b.disabled = false; }
    };
  };
}


// ---------- base de clientes (sugestões no pedido do técnico) ----------
// aceita a planilha de parceiros do Sankhya (.xlsx) ou o arquivo .json já preparado; entram só os que compraram de 2026 em diante
const ANO_MIN_CLIENTES = 2026;
function carregarSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, falhou) => {
    const sc = document.createElement('script'); sc.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    sc.onload = () => ok(window.XLSX); sc.onerror = () => falhou(new Error('Não consegui abrir a planilha neste computador. Use o arquivo .json.')); document.head.appendChild(sc);
  });
}
async function lerArquivoClientes(arq) {
  if (/\.json$/i.test(arq.name)) {
    const l = JSON.parse(await arq.text());
    if (!Array.isArray(l)) throw new Error('Arquivo .json inválido.');
    return l.filter((x) => x && x[0] && x[1]).map((x) => [parseInt(x[0], 10), String(x[1]).trim().toUpperCase()]).filter((x) => x[0]);
  }
  const XLSX = await carregarSheetJS();
  const wb = XLSX.read(await arq.arrayBuffer(), { type: 'array', cellDates: true });
  const linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null });
  if (!linhas.length || !('Cód. Parceiro' in linhas[0]) || !('Razão social' in linhas[0])) throw new Error('A planilha precisa ter as colunas "Cód. Parceiro" e "Razão social".');
  const temData = 'Data Ult. Venda' in linhas[0];
  const ano = (d) => (d instanceof Date ? d.getFullYear() : parseInt(String(d || '').slice(-4), 10) || 0);
  return linhas.filter((r) => r['Cód. Parceiro'] && r['Razão social'] && (!temData || ano(r['Data Ult. Venda']) >= ANO_MIN_CLIENTES))
    .map((r) => [parseInt(r['Cód. Parceiro'], 10), String(r['Razão social']).replace(/\s+/g, ' ').trim().toUpperCase()]).filter((x) => x[0]);
}
// estoque das camisetas da sala: a equipe vê e corrige; cada pedido desconta, cancelado/recusado/excluído devolve
async function estoqueCamisetas() {
  try {
    const mods = (await chamar('estoque-camisetas')).filter((m) => m.estoque);
    const c = abrirModal('Estoque de camisetas', `<p class="sub" style="margin-top:0">Quantidade na sala. Cada pedido desconta sozinho; pedido cancelado, recusado ou excluído devolve. A polo Start/Qualifood azul vai direto pelo sistema e não tem estoque aqui.</p>
      ${mods.map((m) => `<span class="rot-campo" style="margin-top:1.25rem">${esc(m.nome)}</span>
        <div class="est-grade">${m.tams.map((t) => `<label class="est-cel"><span>${t}</span><input type="number" min="0" max="9999" inputmode="numeric" data-num="int" value="${m.qtd[t]}" data-mod="${m.modelo}" data-tam="${t}" data-orig="${m.qtd[t]}"></label>`).join('')}</div>`).join('')}
      <div class="acoes" style="margin-top:1.25rem">${pilula('Salvar estoque', { id: 'est-salvar', cls: 'escura' })}</div>`, { sobr: 'Sala' });
    $('#est-salvar', c).onclick = async () => {
      const mud = $$('input[data-mod]', c).filter((i) => i.value !== i.dataset.orig);
      if (!mud.length) return toast('Nada mudou.', 'ok');
      try {
        for (const i of mud) await chamar('estoque-camisetas', { metodo: 'POST', corpo: { modelo: i.dataset.mod, tamanho: i.dataset.tam, qtd: parseInt(i.value, 10) || 0 } });
        toast('Estoque salvo.', 'ok'); fecharModal();
      } catch (e) { tratarErro(e); }
    };
  } catch (e) { tratarErro(e); }
}
async function baseClientes() {
  const c = abrirModal('Base de clientes', `
    <p class="sub">Quando o técnico digita o código ou o nome do cliente, o site sugere a partir desta base. Para atualizar, envie a planilha de parceiros exportada do Sankhya: entram só os clientes com última venda a partir de ${ANO_MIN_CLIENTES} (código e razão social). Clientes novos que os técnicos digitam nos pedidos entram sozinhos.</p>
    <div class="grade" id="bc-info" style="margin:1rem 0"><div class="campo"><div class="rot">Carregando…</div></div></div>
    <label>Arquivo (.xlsx do Sankhya ou .json)</label><input type="file" id="bc-arq" accept=".xlsx,.json">
    <div class="acoes">${pilula('Atualizar base', { id: 'bc-ok', cls: 'escura' })}</div>
    <div id="bc-prog" class="sub"></div>`, { peq: true, sobr: 'Clientes' });
  const info = async () => {
    try {
      const r = await chamar('clientes/info');
      $('#bc-info', c).innerHTML = `<div class="campo"><div class="rot">Clientes na base</div><div class="val">${r.qtd.toLocaleString('pt-BR')}</div></div>
        <div class="campo"><div class="rot">Atualizada em</div><div class="val">${r.em ? fmtDataHora(r.em) : 'nunca'}</div></div>
        <div class="campo"><div class="rot">Novos digitados nos pedidos</div><div class="val">${r.extra}</div></div>`;
    } catch (e) { tratarErro(e); }
  };
  info();
  $('#bc-ok', c).onclick = async (e) => {
    const b = e.currentTarget, arq = $('#bc-arq', c).files[0];
    if (!arq) return toast('Escolha o arquivo.', 'erro');
    if (b.disabled) return; b.disabled = true;
    const prog = (t) => ($('#bc-prog', c).textContent = t);
    try {
      prog('Lendo o arquivo…');
      const lista = await lerArquivoClientes(arq);
      if (lista.length < 100) throw new Error(`Só encontrei ${lista.length} clientes. Confira o arquivo.`);
      const vistos = new Map(); lista.forEach(([cod, nome]) => vistos.set(cod, nome));
      const tudo = [...vistos].sort((a, b) => a[1].localeCompare(b[1]));
      if (!(await confirmar(`Substituir a base por ${tudo.length.toLocaleString('pt-BR')} clientes?`, { titulo: 'Atualizar base', ok: 'Substituir' }))) { prog(''); b.disabled = false; return; }
      const extra = (await chamar('clientes?so=extra')).extra || [];
      const naBase = extra.filter(([cod]) => vistos.has(parseInt(cod, 10))).map(([cod]) => cod);
      const tam = 8000, total = Math.ceil(tudo.length / tam);
      for (let i = 0; i < total; i++) {
        prog(`Enviando parte ${i + 1} de ${total}…`);
        await chamar('clientes/base', { metodo: 'POST', corpo: { parte: i, total, qtd: tudo.length, dados: JSON.stringify(tudo.slice(i * tam, (i + 1) * tam)), cods_extra_na_base: i === total - 1 ? naBase : [] } });
      }
      prog(''); toast(`Base atualizada: ${tudo.length.toLocaleString('pt-BR')} clientes.`, 'ok'); info();
    } catch (er) { prog(''); toast(er.message, 'erro'); }
    b.disabled = false;
  };
}


// liga/desliga os avisos por e-mail (só administrador). Começa desligado, para os testes não irem para o e-mail.
// senha única da Visão Geral (aba fixa no login): os administradores definem e trocam
async function desenharCfgVisao() {
  const box = $('#cfg-visao'); if (!box) return;
  try {
    const c = await chamar('config/visao');
    box.innerHTML = `<div class="topo-b"><h3>Senha da Visão Geral</h3></div>
      <p class="sub">Uma senha só para o Spini e o Neidson entrarem pela aba <b>Visão Geral</b> da tela de entrada. Depois de entrar, eles escolhem quem está acessando.</p>
      <p class="sub" style="margin-top:.4rem">${c.definida ? `Senha definida em ${fmtDataHora(c.em)}. Ao trocar, quem estiver dentro com a senha antiga sai.` : '<b class="urgente">Ainda sem senha: ninguém consegue entrar na Visão Geral.</b>'}</p>
      <form id="f-vg" class="linha" style="align-items:flex-end;margin-top:.6rem"><div><label>${c.definida ? 'Nova senha' : 'Senha'} (mín. 6)</label><div class="campo-senha"><input type="password" id="vg-senha" minlength="6" required autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false"><button type="button" class="mostrar">Mostrar</button></div></div>
        <div style="flex:0 0 auto">${pilula(c.definida ? 'Trocar senha' : 'Definir senha', { tipo: 'submit', cls: 'escura peq' })}</div></form>`;
    ligarMostrarSenha(box);
    $('#f-vg', box).onsubmit = async (e) => {
      e.preventDefault();
      if (c.definida && !(await confirmar('Trocar a senha da Visão Geral? O Spini e o Neidson vão precisar da senha nova para entrar.', { titulo: 'Trocar senha da Visão Geral', ok: 'Trocar' }))) return;
      try { await chamar('config/visao', { metodo: 'POST', corpo: { senha: $('#vg-senha', box).value } }); toast('Senha da Visão Geral salva.', 'ok'); desenharCfgVisao(); } catch (er) { tratarErro(er); }
    };
  } catch (e) { box.innerHTML = '<p class="sub">Não consegui carregar a senha da Visão Geral.</p>'; }
}
async function desenharCfgEmail() {
  const box = $('#cfg-email'); if (!box) return;
  try {
    const c = await chamar('config/email');
    box.innerHTML = `<div class="topo-b"><h3>Avisos por e-mail</h3></div>
      <p class="sub">Solicitação nova e entrega com problema vão para <b>${esc(c.para)}</b>.</p>
      ${c.chave ? '' : '<div class="aviso" style="margin:.75rem 0">A chave do Resend ainda não foi colocada no Cloudflare (RESEND_API_KEY). Sem ela, nenhum e-mail sai, mesmo ligado.</div>'}
      <div class="cfg-linha">
        <button type="button" class="chave ${c.ativo ? 'ligada' : ''}" id="cfg-chave" role="switch" aria-checked="${c.ativo}"><span></span></button>
        <div><b>${c.ativo ? 'Avisos ligados' : 'Avisos desligados'}</b><div class="sub">${c.ativo ? 'Cada novidade manda um e-mail.' : 'Nenhum e-mail é enviado (bom para a fase de testes).'}</div></div>
      </div>
      <div class="acoes"><button class="pilula clara peq" id="cfg-teste" ${c.chave ? '' : 'disabled'}>Mandar um e-mail de teste</button></div>`;
    $('#cfg-chave', box).onclick = async () => {
      const novo = !c.ativo;
      if (!(await confirmar(novo ? 'Ligar os avisos por e-mail? Cada solicitação nova e cada mudança importante vai mandar e-mail.' : 'Desligar os avisos por e-mail? Nenhum e-mail será enviado até ligar de novo.', { titulo: novo ? 'Ligar avisos' : 'Desligar avisos', ok: novo ? 'Ligar' : 'Desligar' }))) return;
      try { await chamar('config/email', { metodo: 'POST', corpo: { ativo: novo } }); toast(novo ? 'Avisos por e-mail ligados.' : 'Avisos por e-mail desligados.', 'ok'); desenharCfgEmail(); } catch (e) { tratarErro(e); }
    };
    $('#cfg-teste', box).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Enviando…';
      try { await chamar('config/email/teste', { metodo: 'POST', corpo: {} }); toast('E-mail de teste enviado. Confira a caixa de entrada (e o spam).', 'ok'); }
      catch (er) { tratarErro(er); }
      b.disabled = false; b.textContent = 'Mandar um e-mail de teste';
    };
  } catch (e) { box.innerHTML = '<p class="sub">Não consegui carregar a configuração de e-mail.</p>'; }
}
