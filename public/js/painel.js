// Painel da equipe Institucional e da diretoria (senha única do Spini e do Neidson) — estilo Lumora com cores Start
let token = ler('tok_painel');
let eu = ler('tok_painel_user');
let abaAtual = 'solicitacoes';
let todas = [];
let filtroSt = null, filtroQ = '', soMeus = false, filtroReg = '';
let timerAtualiza;
const app = $('#app');

const papel = () => (eu ? eu.papel : '');
const ehEquipe = () => ['equipe', 'admin'].includes(papel());
const ehAdmin = () => papel() === 'admin';
// Diretoria: entra com a senha única, diz quem é (Spini ou Neidson), aprova/recusa e comenta
const ehDiretor = () => papel() === 'diretor';
const ehSup = () => papel() === 'supervisor'; // supervisor dos técnicos: confere adiantamentos, vê e comenta os pedidos
const ehVisao = () => ehDiretor() || ehSup(); // telas "de acompanhamento" (cartões, sem lançar nada)
const ehNeidson = () => ehDiretor() && eu.quem === 'Neidson';
const abaInicial = () => (ehSup() ? 'adiant' : 'solicitacoes');
const quemAgora = () => (ehDiretor() ? eu.quem || '' : eu ? eu.nome : '');
// separação e cópias para o Sankhya: só para a equipe Institucional
const veOperacional = () => ['equipe', 'admin'].includes(papel());
const chamar = (c, o = {}) => api(c, { ...o, token });
const normN = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

async function sair(manual) { if (manual) avisarAppSaiu(); await desligarAppPush(token ? chamar : null); guardar('tok_painel', null); guardar('tok_painel_user', null); token = null; eu = null; clearInterval(timerAtualiza); location.replace('/'); }
function tratarErro(e) { if (e.status === 401 && token) { toast('Sessão expirada. Entre de novo.', 'erro'); sair(); } else toast(e.message, 'erro'); }

function ITENS() {
  const pend = todas.filter((s) => s.status === 'aguardando_aprovacao').length;
  if (ehSup()) return [
    { id: 'adiant', rot: 'Adiantamentos', cont: contAdiant.conferir || '' }, { id: 'historico', rot: 'Histórico dos técnicos' }, { id: 'solicitacoes', rot: 'Pedidos' },
    ...(eu.t === 'sup' ? [{ id: '__tec', rot: 'Minha área de técnico' }] : [{ id: '__senha', rot: 'Minha senha', soMenu: true }, ...(EM_APP ? [] : [{ id: '__trocar', rot: 'Trocar de usuário', soMenu: true }])]), { id: '__sair', rot: 'Sair', soMenu: eu.t === 'sup' },
  ];
  if (ehDiretor()) return [
    { id: 'solicitacoes', rot: 'Início' }, { id: '__todos', rot: 'Todos os pedidos' }, { id: 'adiant', rot: 'Adiantamentos', cont: ehNeidson() ? (contAdiant.aprovar || 0) + (contAdiant.comp_aprovar || 0) || '' : '' }, { id: 'historico', rot: 'Histórico dos técnicos' }, { id: '__exportar', rot: 'Exportar planilha', soMenu: true },
    ...(EM_APP ? [] : [{ id: '__trocar', rot: 'Trocar de usuário', soMenu: true }]),
    { id: '__sair', rot: 'Sair' },
  ];
  // administrador: Técnicos, Usuários e Exportar ficam dentro de Administração (menu de cima mais limpo)
  if (ehAdmin()) return [
    { id: 'solicitacoes', rot: 'Solicitações', cont: pend || '' }, { id: '__lancar', rot: 'Lançar para técnico' }, { id: 'estoque', rot: 'Estoque da Sala' },
    { id: 'adiant', rot: 'Adiantamentos' }, { id: 'historico', rot: 'Histórico' }, { id: 'admin', rot: 'Administração', cont: contAdmin.logins_pend || '' },
    { id: '__senha', rot: 'Minha senha', soMenu: true }, { id: '__sair', rot: 'Sair', soMenu: true },
  ];
  return [
    { id: 'solicitacoes', rot: 'Solicitações', cont: pend || '' },
    ...(ehEquipe() ? [{ id: '__lancar', rot: 'Lançar para técnico' }, { id: 'estoque', rot: 'Estoque da Sala' }, { id: 'tecnicos', rot: 'Técnicos' }] : []),
    { id: 'adiant', rot: 'Adiantamentos' },
    { id: 'historico', rot: 'Histórico' },
    ...(papel() === 'admin' ? [{ id: 'usuarios', rot: 'Usuários' }] : []),
    { id: '__exportar', rot: 'Exportar' },
    { id: '__senha', rot: 'Minha senha', soMenu: true },
    ...(EM_APP ? [] : [{ id: '__trocar', rot: 'Trocar de usuário', soMenu: true }]),
    { id: '__sair', rot: 'Sair' },
  ];
}
function ir(id) {
  if (id === '__inicio' && eu && eu.t === 'sup') return (location.href = '/'); // supervisor: a logo leva para a tela inicial dele (área de técnico)
  if (id === '__inicio') id = abaInicial();
  if (id === '__lancar') return (location.href = '/index.html?equipe=1');
  if (id === '__exportar') return exportar();
  if (id === '__senha') return trocarSenha();
  if (id === '__sair') return sair(true);
  if (id === '__tec') return (location.href = '/'); // supervisor volta para a área de técnico dele
  if (id === '__trocar') return EM_APP ? null : trocarUsuario(); // no app Painel.Start: trocar de conta é pelo Sair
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
async function irPara(aba) {
  abaAtual = aba; clearInterval(timerAtualiza);
  await carregarContAdiant();
  if (aba === 'solicitacoes') telaSolicitacoes();
  if (aba === 'tecnicos') telaTecnicos();
  if (aba === 'usuarios') telaUsuarios();
  if (aba === 'estoque') telaEstoque();
  if (aba === 'historico') telaHistorico();
  if (aba === 'adiant') telaAdiantPainel();
  if (aba === 'admin') return irPara(ehAdmin() ? ABAS_ADM[0][0] : abaInicial());
  if (aba === 'adm-logins') telaAdmLogins();
  if (aba === 'adm-avisos') telaAdmAvisos();
  if (aba === 'adm-planilhas') telaAdmPlanilhas();
  if (aba === 'adm-clientes') telaAdmClientes();
  if (aba === 'adm-banco') telaAdmBanco();
}
const ROT_PAPEL = { admin: 'Administrador', equipe: 'Equipe Institucional', diretor: 'Diretoria', supervisor: 'Supervisor dos técnicos' };
function acoesUsuario() {
  const trocar = { id: '__trocar', rot: '⇄ Trocar de usuário' };
  if (ehDiretor()) return [...(EM_APP ? [] : [trocar]), { id: '__sair', rot: 'Sair' }];
  if (eu && eu.t === 'sup') return [{ id: '__tec', rot: 'Voltar para a minha área de técnico' }, { id: '__sair', rot: 'Sair do painel' }];
  return [{ id: '__senha', rot: 'Trocar minha senha' }, ...(EM_APP ? [] : [trocar]), { id: '__sair', rot: 'Sair' }];
}
// trocar de acesso sem sair: janelinha de login (equipe, administrador ou diretoria com o login do Monitorados)
function trocarUsuario() {
  const c = abrirModal('Trocar de usuário', `<form id="f-troca">
    <div id="tr-login-campo"><label>Login</label><input type="text" id="tr-login" autocapitalize="none" autocomplete="username" placeholder="seu.login" required></div>
    <label>Senha</label><div class="campo-senha"><input type="password" id="tr-senha" autocomplete="current-password" placeholder="Digite a senha" required><button type="button" class="mostrar">Mostrar</button></div>
    <p class="sub" style="margin-top:.6rem">Diretoria: login e senha do Monitorados. Você sai de <b>${esc(nomeCurto(quemAgora() || eu.nome))}</b> e entra no outro acesso na hora.</p>
    <div class="acoes">${pilula('Entrar', { tipo: 'submit', id: 'tr-ok' })}</div></form>`, { peq: true, sobr: 'Acesso' });
  ligarMostrarSenha(c);
  setTimeout(() => $('#tr-login', c).focus(), 50);
  $('#f-troca', c).onsubmit = async (e) => {
    e.preventDefault();
    const b = $('#tr-ok', c); b.disabled = true;
    try {
      const r = await api('login/painel', { metodo: 'POST', corpo: { login: $('#tr-login', c).value, senha: $('#tr-senha', c).value } });
      token = r.token; eu = r.usuario; guardar('tok_painel', token); guardar('tok_painel_user', eu);
      cacheDet.clear(); filtroSt = null; soMeus = false; filtroVG = '';
      clearInterval(timerAtualiza); fecharModal(); window.scrollTo(0, 0);
      toast(`Agora você está como ${nomeCurto(eu.nome)}.`, 'ok');
      irPara(abaInicial());
    } catch (er) { toast(er.message, 'erro'); b.disabled = false; }
  };
}
const cab = (fixo) => cabecalhoHTML({ titulo: 'Solicitações', sub: ROT_PAPEL[papel()] || 'Painel', itens: ITENS(), ativo: emAdm() ? 'admin' : abaAtual, fixo,
  usuario: eu && { nome: quemAgora() || eu.nome, papel: ehDiretor() ? 'Diretoria' : ROT_PAPEL[eu.papel] || '', acoes: acoesUsuario() } });
function ligar() {
  ligarCabecalho(app, ITENS(), ir);
  $$('.rodape [data-m]', app).forEach((b) => (b.onclick = () => ir(b.dataset.m)));
  revelar(app); contar(app);
}
const rodape = () => ehSup() ? rodapeHTML({
  titulo: linhas(['Adiantamentos da semana', 'conferidos e registrados.'], 0, 100),
  botao: pilula('Ver adiantamentos', { id: 'rod-ad', cls: 'clara', seta: 'diag' }),
  colunas: [{ t: 'Painel', l: [{ id: 'adiant', rot: 'Adiantamentos' }, { id: 'historico', rot: 'Histórico dos técnicos' }, { id: 'solicitacoes', rot: 'Pedidos' }] }, { t: 'Conta', l: eu && eu.t === 'sup' ? [{ id: '__tec', rot: 'Minha área de técnico' }, { id: '__sair', rot: 'Sair do painel' }] : [{ id: '__senha', rot: 'Minha senha' }, { id: '__sair', rot: 'Sair' }] }],
}) : rodapeHTML({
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
  const ra = $('#rod-ad'); if (ra) ra.onclick = () => ir('adiant');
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
      filtroSt = null; irPara(abaInicial());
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
  if (ehVisao()) return telaVisao();
  if (!filtroSt) filtroSt = 'ativos';
  try { todas = await chamar('solicitacoes'); } catch (e) { return tratarErro(e); }
  carregarRegras();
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
        <div class="eq-cartao avisos" id="avisos-box"><div class="rh-cab"><span>Comentários da diretoria</span></div><ul class="rh-lista"><li class="vazio">Carregando…</li></ul></div>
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
        <button type="button" class="pilula contorno peq" data-exportar>Baixar planilha de todos os pedidos</button>
        <label class="check" style="margin:0"><input type="checkbox" id="meus" ${soMeus ? 'checked' : ''}> Só os que eu assumi</label>
        <select id="f-reg" style="width:15rem;border-radius:9999px"><option value="">Todas as regiões</option></select>
        <input type="search" id="busca" placeholder="Buscar nº, técnico, cliente, orçamento, NF…" value="${esc(filtroQ)}" style="width:22rem;max-width:100%;border-radius:9999px">
      </div></div>
    <div class="chips" id="filtros" style="margin-bottom:1.5rem"></div>
    <ul class="linhas" id="lista"></ul>
  </section>
  ${rodape()}`;
  ligar(); ligarRodape(); iniciarBrilho($('#hero'));
  $$('[data-exportar]').forEach((b) => (b.onclick = exportar));
  $('#busca').oninput = (e) => { filtroQ = e.target.value; desenharLista(); };
  $('#meus').onchange = (e) => { soMeus = e.target.checked; desenharLista(); };
  const regs = [...new Set(todas.map((x) => x.regiao).filter(Boolean))].sort();
  $('#f-reg').innerHTML = '<option value="">Todas as regiões</option>' + regs.map((r) => `<option ${r === filtroReg ? 'selected' : ''}>${esc(r)}</option>`).join('');
  $('#f-reg').onchange = (e) => { filtroReg = e.target.value; desenharLista(); };
  desenharNums(); desenharLista(); desenharResumo(); carregarAvisos();
  timerAtualiza = setInterval(() => { if (!$('#modal') && abaAtual === 'solicitacoes') { atualizarLista(true); carregarAvisos(); } }, 60000);
}
// topo da equipe: faixa de contadores + "Para assumir" (lado a lado com os comentários da diretoria)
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
// ---------- comentários da diretoria (cartão da equipe) ----------
let avisos = [];
const ICO_AVISO = { trava: '🔒', comentario: '💬', destrava: '🔓' }; // trava/destrava: registros antigos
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
  box.innerHTML = `<div class="rh-cab"><span>Comentários da diretoria</span>${novos ? `<span class="novos">${novos} ${novos === 1 ? 'novo' : 'novos'}</span>` : ''}</div>
    <ul class="rh-lista av-lista">${mostrar.map((a) => `<li data-id="${a.solicitacao_id}" class="${a.lido_em ? 'lido' : ''}">
      <span class="av-ic ${a.tipo}">${ICO_AVISO[a.tipo] || '💬'}</span>
      <span class="rh-t"><span class="av-tx">${textoAviso(a)}</span><small>${esc(a.quem)} · ${fmtDataHora(a.criado_em)}${a.lido_em ? ' · lido' : ''}</small></span>
      <span class="av-bts"><button class="pilula ${a.lido_em ? 'contorno' : 'escura'} peq" data-av-abrir>Abrir</button>
        <button class="pilula clara peq" data-av-tratar="${a.id}" title="Marcar como tratado">✓ Tratado</button></span></li>`).join('') || '<li class="vazio">Nenhum comentário pendente da diretoria. 👍</li>'}</ul>
    ${avisos.length > 5 ? `<div class="av-mais">+ ${avisos.length - 5} ${avisos.length - 5 === 1 ? 'aviso' : 'avisos'} pendente${avisos.length - 5 === 1 ? '' : 's'}</div>` : ''}`;
  $$('li[data-id]', box).forEach((li) => (li.onclick = (e) => { if (!e.target.closest('[data-av-tratar]')) abrirDetalhe(+li.dataset.id); }));
  $$('[data-av-tratar]', box).forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation(); b.disabled = true;
    try { await chamar(`avisos/${b.dataset.avTratar}/tratar`, { metodo: 'POST', corpo: {} }); toast('Aviso marcado como tratado. Continua registrado no pedido.', 'ok'); cacheDet.clear(); carregarAvisos(); }
    catch (er) { tratarErro(er); b.disabled = false; }
  }));
}

// ================= Diretoria (Spini e Neidson, senha única) =================
let filtroVG = '', buscaVG = '';
// cada pedido em 5 passos simples para quem acompanha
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
  if (s.status === 'aguardando_aprovacao') return s.arte === 'aprov_modelo' ? 'Modelo do adesivo para a sua aprovação' : 'Aguardando a sua aprovação';
  if (s.arte && s.arte !== 'sala' && EM_ANDAMENTO.includes(s.status)) return 'Adesivo · ' + ROT_ARTE[ETAPAS_ARTE.indexOf(s.arte)];
  return { 1: 'Pedido feito · aguardando lançamento', 3: 'Aprovado · confirmando no sistema', 4: 'Em carregamento', 5: 'Entregue' }[passoVG(s)];
}
const fbDe = (s) => (s.fb_resumo ? s.fb_resumo.split(',').map((x) => { const [r, n] = x.split('|'); return { r, n: +n }; }) : []);
const GRUPOS_VG = [
  ['aprovar', 'Para aprovar', (s) => s.status === 'aguardando_aprovacao'],
  ['andamento', 'Em andamento', (s) => EM_ANDAMENTO.includes(s.status)],
  ['comentados', 'Com comentário', (s) => s.n_coment > 0],
  ['entregues', 'Entregues', (s) => s.status === 'concluido'],
  ['todos', 'Todos', () => true],
];
function saudacao() { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }
function irParaGrade() { const g = $('#vg-sec'); if (g) rolarPara(g); }
async function telaVisao() {
  if (ehDiretor() && !eu.quem) return sair();
  try { todas = await chamar('solicitacoes'); } catch (e) { return tratarErro(e); }
  carregarRegras();
  const and = todas.filter((s) => EM_ANDAMENTO.includes(s.status)).length, apr = todas.filter((s) => s.status === 'aguardando_aprovacao').length;
  if (!filtroVG) filtroVG = apr ? 'aprovar' : 'andamento';
  const nome = (quemAgora() || '').split(' ')[0];
  app.innerHTML = `
  <section class="hero hero-eq vg" id="hero">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    ${cab(false)}
    <div class="shell conteudo-eq">
      <span class="sobr" data-r style="--d:200ms">${ehSup() ? 'Supervisor · acompanhamento dos pedidos' : 'Diretoria · aprovação e acompanhamento'}</span>
      <h1 class="titulo-hero eq rev">${linhas(ehSup() ? [`${saudacao()}, ${esc(nome)}.`, `<em>${and} ${and === 1 ? 'pedido' : 'pedidos'} em andamento.</em>`] : [`${saudacao()}, ${esc(nome)}.`, tituloDiretoria(apr)], 250)}</h1>
      ${ehDiretor() ? portasDiretoriaHTML(apr, and) + '<div id="cartao-app" style="max-width:56rem"></div>' : ''}
      <div class="vg-nums" id="vg-nums" data-r style="--y:12px;--d:400ms"></div>
    </div>
  </section>
  <section class="shell secao" id="vg-sec" style="padding-top:2rem">
    <div class="cab-secao vg-cab"><div><span class="sobr" data-r>Solicitações</span><h2 class="h2 rev">${linhas(['Pedidos dos técnicos'], 120)}</h2>
      <p class="sub" style="margin-top:.5rem">${ehSup() ? 'Os mais novos primeiro. Toque em um pedido para ver tudo ou comentar (quem aprova é a diretoria).' : 'Os mais novos primeiro. Toque em um pedido para ver tudo, aprovar ou comentar.'}</p></div>
      <div style="display:flex;gap:.75rem;align-items:center;flex-wrap:wrap">${ehDiretor() ? '<button type="button" class="pilula contorno peq" data-exportar>Baixar planilha de todos os pedidos</button>' : ''}
      <input type="search" id="vg-busca" placeholder="Buscar técnico, cliente ou nº…" value="${esc(buscaVG)}" class="vg-busca"></div></div>
    <div class="chips" id="vg-filtros" style="margin-bottom:1.25rem"></div>
    <div class="vg-grade" id="vg-grade"></div>
  </section>`;
  ligar();
  if ($('#porta-am')) $('#porta-am').onclick = () => { filtroVG = apr ? 'aprovar' : 'andamento'; desenharGradeVG(); irParaGrade(); };
  if ($('#porta-ad')) $('#porta-ad').onclick = () => irPara('adiant');
  if (ehDiretor() && eu.quem) montarCartaoApp($('#cartao-app'), chamar);
  $$('[data-exportar]').forEach((b) => (b.onclick = exportar));
  $('#vg-busca').oninput = (e) => { buscaVG = e.target.value; desenharGradeVG(); };
  desenharNumsVG(); desenharGradeVG();
  timerAtualiza = setInterval(() => { if (!$('#modal') && abaAtual === 'solicitacoes' && ehVisao()) atualizarVisao(); }, 60000);
}
// diretoria: o que espera o diretor, separado entre amostras e adiantamentos
function tituloDiretoria(apr) {
  const ad = ehNeidson() ? contAdiant.aprovar || 0 : 0, cp = ehNeidson() ? contAdiant.comp_aprovar || 0 : 0;
  const p = [apr ? `${apr} ${apr === 1 ? 'pedido' : 'pedidos'}` : '', ad ? `${ad} ${ad === 1 ? 'adiantamento' : 'adiantamentos'}` : '', cp ? `${cp} ${cp === 1 ? 'complemento' : 'complementos'}` : ''].filter(Boolean);
  const j = p.length > 1 ? p.slice(0, -1).join(', ') + ' e ' + p[p.length - 1] : p[0];
  return p.length ? `<em>${j} ${apr + ad + cp === 1 ? 'espera' : 'esperam'} você.</em>` : 'Nada para aprovar agora.';
}
function portasDiretoriaHTML(apr, and) {
  const c = contAdiant, ad = c.aprovar || 0, cp = c.comp_aprovar || 0;
  return `<div class="portas-dir" data-r style="--y:12px;--d:350ms">
    <button class="pdir am ${apr ? 'quente' : ''}" id="porta-am"><span class="topo"><span class="ic">${ICONE_AMOSTRA}</span><span class="rot">Solicitações de amostras e materiais</span></span>
      <span class="num"><b class="tab">${apr}</b><span>${apr === 1 ? 'pedido esperando' : 'pedidos esperando'} ${ehNeidson() || eu.quem ? 'sua aprovação' : 'aprovação'}</span></span>
      <span class="rod">${and} em andamento<span class="seta">${ICONES.seta}</span></span></button>
    <button class="pdir ad ${ehNeidson() && (ad || cp) ? 'quente' : ''}" id="porta-ad"><span class="topo"><span class="ic">${ICONE_DINHEIRO}</span><span class="rot">Adiantamentos Onfly</span></span>
      <span class="num"><b class="tab">${ad}</b><span>${ehNeidson() ? (ad === 1 ? 'adiantamento esperando sua aprovação' : 'adiantamentos esperando sua aprovação') : (ad === 1 ? 'adiantamento esperando o Neidson' : 'adiantamentos esperando o Neidson')}</span></span>
      ${cp ? `<span class="pdir-comp">+ ${cp} ${cp === 1 ? 'complemento' : 'complementos'} ${ehNeidson() ? 'para aprovar' : 'esperando o Neidson'} · ${reais(c.comp_valor)}</span>` : ''}
      <span class="rod">${ad ? `${reais(c.valor_aprovar)} para aprovar · ` : ''}semana de ${diaMes(c.semana || '')}: ${c.aprovados || 0} aprovados${c.faltam ? ` · ${c.faltam} sem resposta` : ''}<span class="seta">${ICONES.seta}</span></span></button>
  </div>`;
}
const ICONE_AMOSTRA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 3h6M10 3v4.5L5.5 17a2.5 2.5 0 0 0 2.2 3.7h8.6a2.5 2.5 0 0 0 2.2-3.7L14 7.5V3"/><path d="M7.5 14h9"/></svg>';
const ICONE_DINHEIRO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>';
async function atualizarVisao() { try { todas = await chamar('solicitacoes'); desenharNumsVG(); desenharGradeVG(); } catch (e) { /* tenta de novo depois */ } }
function desenharNumsVG() {
  const box = $('#vg-nums'); if (!box) return;
  const k = (f) => todas.filter(f).length, sem = Date.now() - 7 * 864e5;
  const n = [
    ['aprovar', ehSup() ? 'Esperando a diretoria' : 'Esperando sua aprovação', k((s) => s.status === 'aguardando_aprovacao'), ehSup() ? '' : 'destaque'],
    ['andamento', 'Aguardando lançamento', k((s) => s.status === 'aguardando_lancamento'), ''],
    ['andamento', 'Aprovados, a caminho', k((s) => ['aprovado', 'confirmado', 'carregamento'].includes(s.status)), ''],
    ['entregues', 'Entregues nos últimos 7 dias', k((s) => s.status === 'concluido' && dt(s.atualizado_em) > sem), ''],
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
  const lista = base.filter((GRUPOS_VG.find((g) => g[0] === filtroVG) || GRUPOS_VG[1])[2]);
  box.innerHTML = lista.length ? lista.slice(0, 120).map(cardVG).join('') : `<div class="vazio vg-vazio">${filtroVG === 'aprovar' ? 'Nenhum pedido esperando a sua aprovação. 👍' : 'Nada por aqui neste filtro.'}</div>`;
  $$('.vg-card', box).forEach((el) => {
    el.onclick = (e) => { if (!e.target.closest('[data-vg]')) abrirDetalhe(+el.dataset.id); };
    el.addEventListener('pointerdown', () => preCarregar(el.dataset.id), { once: true });
  });
  $$('[data-vg]', box).forEach((b) => (b.onclick = () => comentarVG(+b.dataset.id)));
}
function cardVG(s) {
  const n = passoVG(s), apr = s.status === 'aguardando_aprovacao' && ehDiretor();
  const its = (s.itens_resumo || '').split('¦').filter(Boolean).map((x) => { const [q, u, d] = x.split('|'); return `${fmtQtd(q)}${u === 'CX' ? ' CX' : '×'} ${esc(nomeLimpo(d))}`; });
  const fins = (s.finalidades || '').split(',').filter(Boolean).map(ROT_FIN).join(', ');
  const fb = fbDe(s);
  const ult = s.ult_coment ? s.ult_coment.split('¦') : null;
  return `<article class="vg-card ${apr ? 'aprovar' : ''}" data-id="${s.id}" tabindex="0">
    <div class="l1"><span class="tab">#${s.id}</span><span class="tag-tipo t-${esc(s.tipo || 'amostra')}">${ROT_TIPO(s.tipo)}</span><span class="qd">${tempoDesde(s.criado_em)}</span></div>
    <div><h3>${esc(s.tecnico_nome)}</h3><div class="gm">${[s.papel === 'GM' ? 'GM' : '', s.regiao].filter(Boolean).map(esc).join(' · ')}</div></div>
    <div class="cli">${s.tipo === 'material' || s.tipo === 'ferramenta' ? 'Para o próprio técnico' : `<b>${esc(s.clientes || '')}</b>${fins ? ' · ' + esc(fins) : ''}`}</div>
    <div class="its">${its.join('<br>')}${s.n_itens > its.length ? `<small>+ ${s.n_itens - its.length} ${s.n_itens - its.length === 1 ? 'item' : 'itens'}</small>` : ''}</div>
    ${s.contestacao ? '<div class="faixa-cont">⚠ O técnico contestou o espelho</div>' : ''}
    ${alertasHTML(s)}
    ${ult ? `<div class="coment"><b>💬 ${esc(ult[1])}:</b> ${esc(ult[0])}${s.n_coment > 1 ? ` <small>(+${s.n_coment - 1})</small>` : ''}</div>` : ''}
    ${['recusado', 'cancelado'].includes(s.status) ? '' : `<div class="bar">${PASSOS_VG.map((_, i) => `<i class="${i < n ? 'f' : ''}"></i>`).join('')}</div>`}
    <div class="etp"><span>${esc(etapaVG(s))}${s.status === 'concluido' && s.tipo === 'amostra' ? (fb.length ? ` · <b class="fb-${fb[0].r}">${fb[0].r === 'aprovado' ? '✓ Teste aprovado' : '✕ Não aprovado'} ${'★'.repeat(fb[0].n)}</b>` : s.fb_faltam ? ' · aguardando feedback' : '') : ''}</span><span>${['recusado', 'cancelado'].includes(s.status) ? '' : n + '/5'}</span></div>
    <div class="rod">${apr ? '<span class="pilula verde peq bt-aprovar">Analisar e aprovar →</span>' : '<span class="q">Ver detalhes →</span>'}
      <button class="pilula contorno peq" data-vg="comentario" data-id="${s.id}">💬 Comentar</button></div>
  </article>`;
}
// comentário do diretor para a equipe (o técnico não vê)
async function comentarVG(id) {
  const texto = await pedirNaTela({ titulo: `💬 Comentar · #${id}`, texto: `Só a equipe Institucional vê. O técnico não vê. Sai com o nome de <b>${esc(nomeCurto(quemAgora()))}</b>.`, rotulo: 'Comentário', longo: true, ok: 'Comentar' });
  if (texto == null) return;
  try {
    await chamar(`solicitacoes/${id}/aviso`, { metodo: 'POST', corpo: { tipo: 'comentario', texto } });
    cacheDet.delete(id); toast('Comentário enviado para a equipe.', 'ok'); await atualizarVisao();
    if ($('#modal') && +$('#modal').dataset.sol === id) abrirDetalhe(id);
  } catch (e) { if (e.status === 409 && !eu.quem) return sair(); tratarErro(e); }
}
// diretoria: quem está usando a senha única (o nome vai nas aprovações e comentários)
function telaQuem() {
  clearInterval(timerAtualiza); fecharModal();
  const atual = eu.quem || '';
  app.innerHTML = `${cab(true)}
  <div class="shell tela-quem">
    <span class="sobr borda" data-r>Diretoria</span>
    <h1 class="h2 rev" style="margin-top:1rem">${linhas(['Quem está', 'acessando?'], 100)}</h1>
    <p class="sub" data-r style="--d:250ms;margin:.75rem 0 1.5rem">Seu nome vai aparecer nas aprovações, recusas e comentários que você fizer.</p>
    <div class="quem-lista">${['Spini', 'Neidson'].map((q, i) => `<button type="button" class="quem-op ${q === atual ? 'ativo' : ''}" data-q="${q}" data-r style="--y:12px;--d:${300 + i * 80}ms"><span class="av">${q[0]}</span><span class="tx"><b>${q}</b><small>Diretor</small></span><span class="ok">${ICONES.check}</span></button>`).join('')}</div>
    <p class="sub" style="margin-top:1.25rem;text-align:center">Dá para trocar depois no menu do seu nome.</p>
  </div>`;
  ligar();
  $$('[data-q]').forEach((b) => (b.onclick = async () => {
    try {
      const r = await chamar('visao/quem', { metodo: 'POST', corpo: { quem: b.dataset.q } });
      token = r.token; eu = r.usuario; guardar('tok_painel', token); guardar('tok_painel_user', eu);
      cacheDet.clear(); filtroVG = '';
      toast(`Olá, ${b.dataset.q}!`, 'ok'); ligarApp(chamar, b.dataset.q); irPara('solicitacoes');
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
  const contestado = s.contestacao ? '<span class="tag-etapa contestado">Espelho contestado</span>' : '';
  const etapas = contestado + (EM_ANDAMENTO.includes(s.status) ? partesDe(s).map((p) => `<span class="tag-etapa ${p}">${ROT_PARTE[p]} · ${ROT_ETAPA[s['st_' + p]]}</span>`).join('') : '');
  return `<li data-r style="--y:24px;--d:${Math.min(i, 8) * 70}ms"><div class="item-sol" data-id="${s.id}">
    <span class="idx tab">#${s.id}</span>
    <div class="corpo"><div class="tit">${esc(s.tecnico_nome)} ${s.tecnico_cod ? `<span class="sub tab">${s.tecnico_cod}</span>` : ""}${s.papel === 'GM' ? ' <span class="st st-aprovado">GM</span>' : ''}${s.lancado_por && /^GM /.test(s.lancado_por) ? ` <span class="tag-lanc">lançado por ${esc(s.lancado_por)}</span>` : ''}</div>
      <div class="meta"><span class="so-cel">#${s.id}</span><span>${esc(s.clientes || '')}</span>${s.regiao ? `<span>Região <b>${esc(s.regiao)}</b></span>` : ''}</div>
      <div class="meta"><span class="tag-tipo t-${esc(s.tipo || 'amostra')}">${ROT_TIPO(s.tipo)}</span>${s.retira_local ? '<span class="tag-envio retira">Retira na empresa</span>' : ''}${!s.retira_local && s.n_cx ? `<span class="tag-envio cif">CX · ${s.n_cx} ite${s.n_cx == 1 ? 'm' : 'ns'}</span>` : ''}${s.imprimir && !['recusado', 'cancelado'].includes(s.status) ? `<span class="tag-envio impr">🖨 Imprimir espelho${(() => { try { const q = (typeof s.imprimir === 'string' ? JSON.parse(s.imprimir) : s.imprimir).quem; return q ? ' · ' + esc(nomeCurto(q)) : ''; } catch { return ''; } })()}</span>` : ''}${s.n_coment ? `<span class="tag-envio coment">💬 ${s.n_coment} ${s.n_coment == 1 ? 'comentário' : 'comentários'}</span>` : ''}${aguardandoFob(s) ? '<span class="tag-envio fob">Aguardando FOB</span>' : ''}${alertasHTML(s)}${s.arte && s.arte !== 'sala' && EM_ANDAMENTO.includes(s.status) ? `<span class="tag-envio arte">Adesivo · ${ROT_ARTE[ETAPAS_ARTE.indexOf(s.arte)]}</span>` : ''}${!s.retira_local && s.n_un ? `<span class="tag-envio folder">Folder · ${s.folder_caixas != null ? s.folder_caixas + ' cx' : s.n_un + ' ite' + (s.n_un == 1 ? 'm' : 'ns')}</span>` : ''}</div>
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
// próximo passo de cada parte (CX / Folder); a CX fica lançada sozinha quando o espelho é anexado
const PROX = {
  pedido: { folder: ['lancar', 'Marcar Folder como separado'] },
  aprovado: { cif: ['confirmar', 'Confirmado no sistema'], folder: ['confirmar', 'Confirmado no sistema'] },
  confirmado: { cif: ['carregar', 'Liberar para carregamento'], folder: ['carregar', 'Liberar para carregamento'] },
};
// diretor pediu o espelho impresso: faixa simples para a equipe imprimir e marcar como deixado na mesa
function avisoImpressaoHTML(s) {
  if (!s.imprimir || ['recusado', 'cancelado'].includes(s.status)) return '';
  const quem = s.imprimir.quem ? nomeCurto(s.imprimir.quem) : 'O diretor';
  const esp = (s.anexos || []).find((x) => x.tipo === 'espelho');
  return `<div class="aviso-impr"><span><span class="ic">🖨</span><b>${esc(quem)} aprovou e pediu o espelho impresso na mesa dele.</b></span>
    ${ehEquipe() ? `<span class="bts">${esp ? `<button class="pilula escura peq" data-imprimir="${esp.id}">Imprimir agora</button>` : ''}<button class="pilula clara peq" data-a="impresso">Já deixei na mesa</button></span>` : ''}</div>`;
}
async function imprimirPdf(id) {
  try {
    const url = await urlDoPdf(id, token);
    const ant = $('#frame-impr'); if (ant) ant.remove();
    const f = document.createElement('iframe');
    f.id = 'frame-impr'; f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    f.src = url;
    f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { window.open(url, '_blank'); } };
    document.body.appendChild(f);
  } catch (e) { tratarErro(e); }
}
// botões do próximo passo de cada parte, para a equipe, ao lado da barra de progresso
function botoesProxPasso(s) {
  if (!veOperacional() || !EM_ANDAMENTO.includes(s.status)) return null;
  const b = {};
  for (const p of partesDe(s)) {
    const et = s['st_' + p], prox = PROX[et] && PROX[et][p];
    if (!prox || (p === 'folder' && et === 'pedido' && s.arte && s.arte !== 'sala')) continue;
    b[p] = `<button class="bt-lado" data-parte="${p}" data-pa="${prox[0]}">${prox[1]}<span class="bola">${ICONES.seta}</span></button>`;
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
    if (p === 'cif' && et === 'pedido') corpo += op ? `<p class="sub">Clique em <b>Gerar espelho (Sankhya)</b> acima: o espelho sai com os dados do Sankhya e o pedido vai para a aprovação da diretoria.</p>` : `<p class="sub">A equipe ainda vai gerar o espelho do orçamento.</p>`;
    const esperaArte = p === 'folder' && et === 'pedido' && s.arte && s.arte !== 'sala';
    if (esperaArte) corpo += `<p class="sub">O adesivo ainda passa pela arte e pela gráfica. Quando chegar na sala, o Folder segue daqui.</p>`;
    else if (p === 'folder' && et === 'pedido') corpo += op ? `<p class="sub">Separe os itens na sala, defina as caixas e o PLT abaixo e marque como separado${s.aprovado_em ? '. O pedido já está aprovado: ao separar, o Folder segue direto para a confirmação' : ''}.</p>` : `<p class="sub">A equipe ainda vai separar o Folder${s.aprovado_em ? '' : ps.length > 1 ? ' (não impede a aprovação: ele é separado depois)' : ''}.</p>`;
    if (et === 'lancado') corpo += `<p class="sub">Pronto. Aguardando a aprovação da diretoria.</p>`;
    if (et === 'carregamento') corpo += `<p class="sub">Aguardando o técnico confirmar a entrega.</p>`;
    const ent = s['entrega_' + p];
    if (et === 'entregue' && ent) corpo += `<div class="${ent.completo ? 'ok-entrega' : 'aviso'}">${ent.completo ? '<b>Entregue completo.</b>' : '<b>Entrega com problema.</b>'}
      ${ent.faltou ? `<br>Faltou: ${esc(ent.faltou)}` : ''}${ent.errado ? `<br>Erro da equipe: ${esc(ent.errado)}` : ''}${ent.obs ? `<br>${esc(ent.obs)}` : ''}<br><span class="sub">${esc(ent.quem || '')} · ${fmtDataHora(ent.quando)}</span></div>`;
    let btn = ''; // o botão do próximo passo fica ao lado da barra de progresso, no topo do pedido
    if (op && prox && EM_ANDAMENTO.includes(s.status) && !esperaArte) corpo += `<p class="sub">Próximo passo: <b>${prox[1]}</b> (botão no topo do pedido).</p>`;
    return `<div class="parte-bloco"><div class="parte-cab"><span class="rot-parte ${p}">${ROT_PARTE[p]}</span><b>${ROT_ETAPA[et]}</b></div>${corpo}${btn ? `<div class="acoes" style="margin-top:.5rem">${btn}</div>` : ''}</div>`;
  };
  return `<span class="rot-campo" style="margin-top:1.5rem">Andamento por parte</span><div class="partes-grade">${ps.map(bloco).join('')}</div>`;
}
// ---------- resumo do espelho: valores lidos do PDF do Sankhya + conferência com o que o técnico pediu ----------
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtdTxt = (cx, un, volUn) => [cx ? `${fmtQtd(cx)} cx` : '', un ? `${fmtQtd(un)} ${(volUn || 'un').toLowerCase()}` : ''].filter(Boolean).join(' + ') || '0';
// unidades por caixa do catálogo (ex.: 4X5L -> 4): 1 cx pedida = 4 BB no espelho não é diferença
const PACK = new Map();
fetch('/data/produtos.json').then((r) => r.json()).then((ps) => ps.forEach((p) => { const n = Number(p.e && p.e.n); if (p.e && p.e.tipo === 'multi' && n > 1) PACK.set(String(p.c), n); })).catch(() => {});
function divergencias(s, l) {
  const ped = new Map(), esp = new Map();
  for (const i of (s.clientes || []).flatMap((c) => c.itens)) {
    if (!i.cod_produto) continue;
    const o = ped.get(i.cod_produto) || { cod: i.cod_produto, nome: i.descricao, cx: 0, un: 0, cif: false };
    if (i.unidade === 'CX') o.cx += Number(i.qtd); else o.un += Number(i.qtd);
    if (i.envio === 'CIF') o.cif = true;
    ped.set(i.cod_produto, o);
  }
  for (const e of l.itens) {
    const o = esp.get(e.cod) || { cod: e.cod, nome: e.nome, cx: 0, un: 0, volUn: '' };
    if (e.vol === 'CX') o.cx += e.qtd; else { o.un += e.qtd; o.volUn = e.vol; }
    esp.set(e.cod, o);
  }
  const extras = [...esp.values()].filter((e) => !ped.has(e.cod));
  const faltam = [...ped.values()].filter((p) => p.cif && !esp.has(p.cod)); // o Folder nem sempre entra no espelho
  const qtd = [...esp.values()].filter((e) => ped.has(e.cod)).map((e) => ({ e, p: ped.get(e.cod) })).filter(({ e, p }) => { if (e.cx === p.cx && e.un === p.un) return false; const n = PACK.get(String(e.cod)); return !(n && e.cx === 0 && Math.abs(e.un - (p.cx * n + p.un)) < 1e-9); });
  return { extras, faltam, qtd, total: extras.length + faltam.length + qtd.length };
}
// itens que o técnico pediu e que não entram no espelho do Sankhya: sem código, ou com código mas que saem da sala (Folder)
function foraDoEspelho(s, l) {
  const noEsp = new Set(l.itens.map((e) => String(e.cod)));
  return (s.clientes || []).flatMap((c) => c.itens).filter((i) => !i.cod_produto || (!noEsp.has(String(i.cod_produto)) && i.envio !== 'CIF'));
}
// frete do espelho em destaque: FOB vem para a empresa e depois segue; CIF vai direto para a pessoa
const FRETE_TXT = { FOB: 'A mercadoria vem para a nossa empresa e depois segue para o técnico.', CIF: 'Envio direto para a pessoa, saindo da fábrica.' };
function freteHTML(f) {
  if (!FRETE_TXT[f]) return '';
  return `<div class="frete-faixa ${f.toLowerCase()}"><span class="selo">${f}</span><span><b>Frete ${f}</b><small>${FRETE_TXT[f]}</small></span></div>`;
}
function resumoEspelhoHTML(s, x) {
  const l = x.leitura;
  if (!l) return '';
  if (!l.ok) return `<div class="aviso" style="margin-top:.75rem">Não consegui ler os valores deste PDF automaticamente. Abra o PDF para conferir.</div>`;
  const d = divergencias(s, l);
  const av = d.total ? `<div class="diverge"><b>Atenção: ${d.total === 1 ? '1 diferença' : d.total + ' diferenças'} entre o espelho e o que o técnico pediu</b><ul>
      ${d.extras.length ? `<li>${d.extras.length === 1 ? 'No espelho, mas o técnico não pediu' : d.extras.length + ' itens no espelho que o técnico não pediu'}: ${d.extras.map((e) => `<b>${esc(e.nome)}</b>`).join(', ')}</li>` : ''}
      ${d.faltam.length ? `<li>Pedido, mas não está no espelho: ${d.faltam.map((p) => `<b>${esc(nomeLimpo(p.nome))}</b>`).join(', ')}</li>` : ''}
      ${d.qtd.map(({ e, p }) => `<li><b>${esc(e.nome)}</b>: pedido ${qtdTxt(p.cx, p.un)}, espelho ${qtdTxt(e.cx, e.un, e.volUn)}</li>`).join('')}</ul></div>`
    : `<div class="confere">${foraDoEspelho(s, l).length ? 'Os itens deste espelho conferem com o pedido do técnico.' : 'Confere com o pedido do técnico: mesmos itens e quantidades.'}</div>`;
  const fe = foraDoEspelho(s, l);
  const foraHTML = fe.length ? `<div class="fora-esp"><b>+ ${fe.length === 1 ? '1 item do pedido não está' : fe.length + ' itens do pedido não estão'} neste espelho</b>
      <small>Não têm código no Sankhya ou saem da sala (Folder). Também fazem parte do pedido e são aprovados junto.</small>
      <ul>${fe.map((i) => `<li><span>${tagCat(i.categoria)}${esc(nomeLimpo(i.descricao, i.categoria))}</span><b>${fmtQtd(i.qtd)} ${esc(rotUnidade(i))}</b></li>`).join('')}</ul></div>` : '';
  return `<div class="res-esp">
    <div class="cab-r"><div><b>Resumo do espelho</b><small>${[l.orcamento && 'Orçamento ' + esc(l.orcamento), l.emissao && 'emitido ' + esc(l.emissao)].filter(Boolean).join(' · ')}</small></div>
      ${x.removido_em ? verPdfHTML(x) : `<button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver PDF original</button>`}</div>
    ${freteHTML(l.frete)}
    ${av}
    ${foraHTML}
    <div class="tab-rol"><table><thead><tr><th>Cód.</th><th>Produto</th><th class="c">Vol.</th><th class="num">Qtd</th><th class="num">Preço unit.</th><th class="num">Total</th></tr></thead>
    <tbody>${l.itens.map((it) => `<tr><td class="mono o-cod">${it.cod}</td><td class="o-nome">${esc(it.nome)}<div class="cel-info">Cód. ${it.cod} · <span class="nw">${fmtQtd(it.qtd)} ${esc(it.vol)} × ${brl(it.unit)}</span></div></td><td class="c o-vol">${esc(it.vol)}</td><td class="num o-qtd">${fmtQtd(it.qtd)}</td><td class="num o-unit">${brl(it.unit)}</td><td class="num o-tot"><b>${brl(it.total)}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr><td class="o-cod"></td><td colspan="4" class="o-nome"><b>Total do orçamento</b></td><td class="num o-tot"><b>${brl(l.subtotal)}</b></td></tr></tfoot></table></div>
    <div class="lido">Valores lidos automaticamente do PDF anexado por ${esc(x.enviado_por || '')} · ${fmtDataHora(x.criado_em)}</div></div>`;
}
// nota fiscal (DANFE) que o robô do Sankhya anexa quando o pedido é faturado
function notaFiscalHTML(s) {
  const lista = (s.anexos || []).filter((x) => x.tipo === 'nota_fiscal');
  if (!lista.length) return '';
  return `<span class="rot-campo" style="margin-top:1.5rem">Nota fiscal</span>
    <div class="espelho-box">${lista.map((x) => `<div class="esp-item"><span class="esp-ic">NF</span><span class="esp-nm"><b>${esc(x.nome)}</b><small>${esc(x.enviado_por || '')} · ${fmtDataHora(x.criado_em)}</small></span>
      <button class="pilula clara peq" data-ver-esp="${x.id}" data-nome="${esc(x.nome)}">Ver</button>${ehEquipe() ? `<button class="link-sub" data-rem-esp="${x.id}">Remover</button>` : ''}</div>`).join('')}</div>`;
}
function espelhoHTML(s) {
  if (!s.st_cif) return '';
  const lista = (s.anexos || []).filter((x) => x.tipo === 'espelho');
  const podeAnexar = ehEquipe() && EM_ANDAMENTO.includes(s.status);
  return `<span class="rot-campo" style="margin-top:1.5rem">Espelho do orçamento (CX)</span>
    ${lista.length ? resumoEspelhoHTML(s, lista[0]) : ''}
    <div class="espelho-box">
      ${lista.length ? lista.map((x, i) => `<div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(x.nome)}</b><small>${esc(x.enviado_por || '')} · ${fmtDataHora(x.criado_em)}${i === 0 && lista.length > 1 ? ' · mais recente' : ''}</small></span>
        ${verPdfHTML(x)}${podeAnexar ? `<button class="link-sub" data-rem-esp="${x.id}">Remover</button>` : ''}</div>`).join('')
        : `<p class="sub" style="margin:0">${podeAnexar ? 'Nenhum espelho anexado ainda.' : 'A equipe ainda não anexou o espelho.'}</p>`}
      ${podeAnexar ? `<div class="esp-envio"><button class="pilula escura peq" id="esp-gerar">${lista.length ? 'Gerar espelho de novo (Sankhya)' : 'Gerar espelho (Sankhya)'}</button><button class="pilula clara peq" id="esp-ajustar" title="Abre esse pedido no site de Pedidos: mude quantidades, inclua ou tire itens; a prévia nova volta para cá sozinha">Ajustar itens</button><small class="sub" id="esp-gerar-txt">Puxa os dados do Sankhya pelo seu computador e anexa aqui.</small></div>
        <details style="margin-top:.6rem"><summary class="sub" style="cursor:pointer">Anexar um PDF à mão</summary><div class="esp-envio"><input type="file" accept="application/pdf,.pdf" id="esp-arq"><button class="pilula clara peq" id="esp-env">Anexar espelho</button></div></details>` : ''}
    </div>`;
}
// adesivo: modelo em PDF (o técnico também vê), aprovação do modelo pela diretoria, orçamento aprovado por e-mail (a equipe marca), gráfica
function arteHTML(s) {
  if (!s.arte) return '';
  const lista = (s.anexos || []).filter((x) => x.tipo === 'modelo');
  const vivo = EM_ANDAMENTO.includes(s.status);
  const podeAnexar = veOperacional() && vivo && ['modelo', 'aprov_modelo'].includes(s.arte);
  const bt = [];
  if (veOperacional() && vivo) {
    if (['modelo', 'aprov_modelo'].includes(s.arte)) bt.push('<button class="pilula clara peq" data-a="ja_tem">Já tem na sala</button>');
    if (s.arte === 'orcamento') bt.push('<button class="pilula escura peq" data-a="orcamento_ok">Diretor aprovou o orçamento</button>', '<button class="pilula contorno peq" data-a="orcamento_recusado">Diretor recusou pelo preço</button>');
    if (s.arte === 'grafica') bt.push('<button class="pilula escura peq" data-a="chegou">Chegou na sala</button>');
  }
  const dica = { modelo: veOperacional() ? 'Anexe o modelo do adesivo em PDF: ao anexar, ele vai para a aprovação da diretoria.' : 'A equipe ainda vai anexar o modelo.',
    aprov_modelo: ehDiretor() ? 'O modelo está esperando a sua aprovação (barra embaixo).' : 'Aguardando a diretoria aprovar o modelo.', orcamento: 'Modelo aprovado. O orçamento da gráfica vai por e-mail para o diretor: quando ele responder, marque aqui.',
    grafica: `Na gráfica · previsão de chegada ${dataBr(s.arte_prev)}.`, sala: 'O adesivo está na sala e segue como Folder.' }[s.arte];
  return `<span class="rot-campo" style="margin-top:1.5rem">Adesivo · arte e gráfica</span>
    <div class="espelho-box">
      <p class="sub" style="margin:0 0 .5rem">${dica}</p>
      ${lista.length ? lista.map((x, i) => `<div class="esp-item"><span class="esp-ic">PDF</span><span class="esp-nm"><b>${esc(x.nome)}</b><small>Modelo · ${esc(x.enviado_por || '')} · ${fmtDataHora(x.criado_em)}${i === 0 && lista.length > 1 ? ' · mais recente' : ''}</small></span>
        ${verPdfHTML(x)}${podeAnexar ? `<button class="link-sub" data-rem-mod="${x.id}">Remover</button>` : ''}</div>`).join('') : ''}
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
      toast('Modelo anexado. Foi para a aprovação da diretoria.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id);
    } catch (e) { tratarErro(e); modEnv.disabled = false; modEnv.textContent = 'Anexar modelo'; }
  };
  $$('[data-pa]', c).forEach((b) => (b.onclick = () => acao(s.id, b.dataset.pa, b.dataset.parte)));
  $$('[data-imprimir]', c).forEach((b) => (b.onclick = () => imprimirPdf(+b.dataset.imprimir)));
  $$('[data-ver-esp]', c).forEach((b) => (b.onclick = () => abrirVisorPdf(+b.dataset.verEsp, b.dataset.nome, token)));
  $$('[data-rem-esp]', c).forEach((b) => (b.onclick = async () => {
    if (!(await confirmar('Remover este espelho do pedido?', { titulo: 'Remover espelho', ok: 'Remover', perigo: true }))) return;
    try { await chamar('anexos/' + b.dataset.remEsp, { metodo: 'DELETE' }); toast('Espelho removido. Anexe o novo espelho.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id); } catch (e) { tratarErro(e); }
  }));
  // Gerar espelho: a ponte do computador da equipe (localhost) puxa os dados do Sankhya e anexa aqui
  const ger = $('#esp-gerar', c);
  if (ger) ger.onclick = async () => {
    if (/iphone|ipad|ipod|android|mobile/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
      return toast('Não é possível realizar essa ação por esse dispositivo. Gere o espelho pelo computador da empresa.', 'erro');
    const txt = $('#esp-gerar-txt', c), antes = (s.anexos || []).filter((x) => x.tipo === 'espelho').length;
    const w = window.open(`http://localhost:8765/ponte/gerar-espelho?sol=${s.id}&t=${encodeURIComponent(token)}`, 'gerar_espelho', 'width=520,height=380');
    if (!w) return toast('O navegador bloqueou a janela. Permita pop-ups deste site e clique de novo.', 'erro');
    ger.disabled = true; ger.textContent = 'Gerando espelho…'; if (txt) txt.textContent = 'Puxando os dados do Sankhya…';
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        cacheDet.delete(s.id);
        const d = await chamar(`solicitacoes/${s.id}`);
        if ((d.anexos || []).filter((x) => x.tipo === 'espelho').length > antes) { toast('Espelho gerado e anexado.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id); return; }
      } catch {}
    }
    ger.disabled = false; ger.textContent = 'Gerar espelho (Sankhya)'; if (txt) txt.textContent = 'Não apareceu: veja a mensagem na janelinha que abriu.';
  };
  const aj = $('#esp-ajustar', c);
  if (aj) aj.onclick = () => window.open(`https://equipeinstitucional.pages.dev/?sol=${s.id}`, 'pedidos-start');
  const env = $('#esp-env', c);
  if (env) env.onclick = async () => {
    const arq = $('#esp-arq', c).files[0];
    if (!arq) return toast('Escolha o PDF do espelho.', 'erro');
    if (arq.size > 1900000) return toast('O PDF passa de 1,9 MB. Gere o espelho de novo ou reduza o arquivo.', 'erro');
    env.disabled = true; env.textContent = 'Enviando…';
    try {
      const r = await fetch(`/api/solicitacoes/${s.id}/espelho`, { method: 'POST', body: arq, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/pdf', 'x-nome': encodeURIComponent(arq.name) } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.erro || 'Não consegui enviar o PDF.'), { status: r.status });
      toast(s.st_cif === 'pedido' ? 'Espelho anexado. A parte CX foi lançada e o pedido foi para a diretoria.' : 'Espelho anexado.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id);
    } catch (e) { tratarErro(e); env.disabled = false; env.textContent = 'Anexar espelho'; }
  };
}
// diretoria: aprovar/recusar sempre à vista, numa barra fixa no rodapé da janela do pedido
function barraAprovacaoHTML(s) {
  if (!(ehDiretor() || papel() === 'admin') || s.status !== 'aguardando_aprovacao') return ''; // diretoria e administradores aprovam
  if (s.arte === 'aprov_modelo') return `<div class="barra-aprova"><div class="tx"><b>Modelo do adesivo para a sua aprovação</b><small>Confira o PDF do modelo. Se pedir ajuste, a equipe corrige e manda de novo.</small></div>
    <div class="bts"><button class="no" data-a="recusar_modelo">Pedir ajuste</button><button class="ok" data-a="aprovar">✓ Aprovar modelo</button></div></div>`;
  const esp = (s.anexos || []).find((x) => x.tipo === 'espelho'), l = esp && esp.leitura && esp.leitura.ok ? esp.leitura : null;
  const d = l ? divergencias(s, l) : null;
  const info = !s.st_cif ? 'Pedido só de Folder (sem espelho).'
    : l ? `Total do orçamento: ${brl(l.subtotal)} · ${l.itens.length} ${l.itens.length === 1 ? 'item' : 'itens'}${(() => { const n = foraDoEspelho(s, l).length; return n ? ` · <span class="fora-n">+ ${n} ${n === 1 ? 'item fora' : 'itens fora'} do espelho (Folder)</span>` : ''; })()}${d.total ? ` · <span class="alerta">${d.total === 1 ? '1 diferença' : d.total + ' diferenças'} com o pedido</span>` : ''}`
    : 'Confira os valores no espelho do orçamento.';
  const fr = l && FRETE_TXT[l.frete] ? `<span class="chip-frete ${l.frete.toLowerCase()}">FRETE ${l.frete}</span> ` : '';
  return `<div class="barra-aprova"><div class="tx"><b>${ehDiretor() ? 'Aguardando a sua aprovação' : 'Aguardando aprovação · você pode aprovar como administrador'}</b><small>${fr}${info}${s.st_cif && s.st_folder === 'pedido' ? ' · o Folder é separado depois' : ''}</small></div>
    <div class="bts"><button class="no" data-a="recusar">Recusar</button><button class="ok" data-a="aprovar">✓ Aprovar pedido</button></div></div>`;
}
// equipe: aprovar ou recusar no lugar da diretoria (situação especial, com motivo; fica registrado e o diretor é avisado)
function aprovaEquipeHTML(s) {
  if (papel() !== 'equipe' || s.status !== 'aguardando_aprovacao') return '';
  const dir = s.diretor ? esc(s.diretor.charAt(0).toUpperCase() + s.diretor.slice(1)) : 'a diretoria';
  if (s.arte === 'aprov_modelo') return `<div class="eq-aprova"><div class="tx"><b>Situação especial: a diretoria não pode responder?</b>
    <small>A equipe pode aprovar o modelo do adesivo ou pedir ajuste no lugar da diretoria, só em caso específico. Fica registrado quem decidiu e o motivo, e ${s.diretor ? 'o diretor ' + dir : 'a diretoria'} recebe um aviso.</small></div>
    <div class="bts"><button type="button" class="pilula contorno peq no" data-a="ajuste_eq">Pedir ajuste</button><button type="button" class="pilula contorno peq" data-a="aprovar_eq">Aprovar modelo no lugar da diretoria</button></div></div>`;
  return `<div class="eq-aprova"><div class="tx"><b>Situação especial: a diretoria não pode responder?</b>
    <small>A equipe pode aprovar ou recusar no lugar da diretoria, só em caso específico. Fica registrado quem decidiu e o motivo, e ${s.diretor ? 'o diretor ' + dir : 'a diretoria'} recebe um aviso.</small></div>
    <div class="bts"><button type="button" class="pilula contorno peq no" data-a="recusar_eq">Recusar</button><button type="button" class="pilula contorno peq" data-a="aprovar_eq">Aprovar no lugar da diretoria</button></div></div>`;
}
// uma linha do registro de avisos do pedido (com quem tratou, quando a equipe marcou)
const msgAvisoHTML = (a) => `<div class="msg ${a.tipo}"><small>${ICO_AVISO[a.tipo] || '💬'} ${esc(a.quem)}${a.tipo === 'trava' ? ' travou' : a.tipo === 'destrava' ? ' destravou' : ''} · ${fmtDataHora(a.criado_em)}</small>${a.texto ? (a.tipo === 'trava' ? '<b>Motivo:</b> ' : '') + esc(a.texto) : ''}${a.tratado_em ? `<span class="trat">✓ Tratado por ${esc(a.tratado_por || '')} · ${fmtDataHora(a.tratado_em)}</span>` : ''}</div>`;
// comentários dos diretores (a equipe vê no pedido; o técnico não)
function avisosPedidoHTML(s, titulo = 'Comentários da diretoria') {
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
  if (nome === 'aprovar_eq' || nome === 'recusar_eq' || nome === 'ajuste_eq') { // equipe no lugar da diretoria: o motivo é obrigatório
    const apr = nome === 'aprovar_eq', aj = nome === 'ajuste_eq', sd = cacheDet.get(+id) || {}, mod = sd.arte === 'aprov_modelo';
    const dir = sd.diretor ? sd.diretor.charAt(0).toUpperCase() + sd.diretor.slice(1) : '';
    const oque = mod ? (apr ? 'o modelo do adesivo será aprovado' : 'será pedido ajuste no modelo do adesivo') : (apr ? 'será aprovado' : 'será recusado');
    const obs = await pedirNaTela({ titulo: aj ? 'Pedir ajuste no lugar da diretoria' : mod ? 'Aprovar modelo no lugar da diretoria' : apr ? 'Aprovar no lugar da diretoria' : 'Recusar no lugar da diretoria',
      texto: `No pedido <b>#${id}</b>${dir ? ` (diretor: ${esc(dir)})` : ''}, ${oque} em seu nome, <b>${esc(eu.nome)}</b>. Fica registrado no histórico e ${dir ? esc(dir) + ' recebe' : 'a diretoria recebe'} um aviso.`,
      rotulo: aj ? 'O que precisa mudar no modelo? (obrigatório)' : apr ? 'Por que a equipe está aprovando? (obrigatório)' : 'Motivo da recusa (o técnico vai ver)', longo: true, ok: aj ? 'Pedir ajuste' : apr ? 'Aprovar' : 'Recusar', perigo: !apr && !aj });
    if (obs == null) return;
    if (!String(obs).trim()) { toast('Escreva o motivo.', 'erro'); return; }
    try {
      await chamar(`solicitacoes/${id}/acao`, { metodo: 'POST', corpo: { acao: aj ? 'recusar_modelo' : apr ? 'aprovar' : 'recusar', obs } });
      toast(aj ? 'Ajuste pedido no lugar da diretoria. Voltou para o modelo.' : mod ? 'Modelo aprovado no lugar da diretoria. Segue para o orçamento da gráfica.' : apr ? 'Pedido aprovado no lugar da diretoria.' : 'Pedido recusado no lugar da diretoria.', 'ok');
      await atualizarLista(true); if (doDetalhe) abrirDetalhe(id);
    } catch (e) { tratarErro(e); }
    return;
  }
  const corpo = { acao: nome, parte };
  if (nome === 'recusar') { corpo.obs = await pedirTexto('Recusar solicitação #' + id, 'Motivo da recusa (o técnico vai ver)', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'comentar') { corpo.obs = await pedirTexto('Comentário', 'Escreva o comentário', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'cancelar') { corpo.obs = await pedirTexto('Cancelar solicitação #' + id, 'Motivo do cancelamento', { longo: true }); if (corpo.obs == null) return; }
  const sx = todas.find((x) => x.id === +id) || cacheDet.get(+id) || {};
  const ehModelo = sx.arte === 'aprov_modelo';
  if (nome === 'aprovar') {
    // com espelho anexado, o diretor pode pedir o espelho impresso na mesa dele (caixinha desmarcada por padrão)
    const det = cacheDet.get(+id) || sx;
    const temEsp = !ehModelo && det.podeImprimir && (det.anexos || []).some((x) => x.tipo === 'espelho'); // só o Spini tem essa opção
    let imprimir = false;
    const marca = (e) => { if (e.target && e.target.id === 'chk-impr') imprimir = e.target.checked; };
    document.addEventListener('change', marca, true);
    const ok = await confirmar((ehModelo ? `Aprovar o modelo do adesivo da solicitação #${id}? Ele segue para o orçamento da gráfica.` : `Aprovar a solicitação #${id}? As partes seguem para a equipe confirmar no sistema.`)
      + (temEsp ? `<label class="chk-impr"><input type="checkbox" id="chk-impr"><span><b>Imprimir o espelho e deixar na minha mesa</b><small>A equipe recebe o aviso para imprimir.</small></span></label>` : ''),
      { titulo: ehModelo ? 'Aprovar modelo' : 'Aprovar pedido', ok: 'Aprovar' });
    document.removeEventListener('change', marca, true);
    if (!ok) return;
    if (imprimir) corpo.imprimir = true;
  }
  if (nome === 'recusar_modelo') { corpo.obs = await pedirTexto('Ajuste no modelo #' + id, 'O que precisa mudar no modelo?', { longo: true }); if (corpo.obs == null) return; }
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
    toast({ resolver_contestacao: 'Contestação marcada como resolvida.', aprovar: ehModelo ? 'Modelo aprovado. Segue para o orçamento da gráfica.' : corpo.imprimir ? 'Pedido aprovado. A equipe vai imprimir o espelho.' : 'Pedido aprovado!', recusar: 'Recusado.', assumir: 'Agora é com você!', lancar: parte === 'cif' ? 'CX marcada como lançada.' : 'Folder marcado como separado.', confirmar: 'Confirmado no sistema.', carregar: 'Liberado para carregamento.', cancelar: 'Cancelado.', reabrir: 'Reaberto.', comentar: 'Comentário salvo.', impresso: 'Pronto. O aviso de impressão saiu.', recusar_modelo: 'Ajuste pedido. Voltou para a equipe.', orcamento_ok: 'Na gráfica: previsão em 7 dias.', orcamento_recusado: 'Voltou para o modelo.', chegou: 'Chegou na sala. Segue como Folder.', ja_tem: 'Segue como Folder.' }[nome] || 'Feito.', 'ok');
    if (ehDiretor()) { // diretor: aprovou ou recusou, fecha o pedido e volta para os cartões (título e números atualizados)
      if (doDetalhe && !['aprovar', 'recusar', 'recusar_modelo'].includes(nome)) { await atualizarVisao(); abrirDetalhe(id); return; }
      fecharModal(); clearInterval(timerAtualiza); filtroVG = ''; await telaVisao();
      return;
    }
    await atualizarLista(true);
    if (doDetalhe) abrirDetalhe(id); else fecharModal();
  } catch (e) { tratarErro(e); }
}
// ---------- detalhe do pedido: abre na hora e completa sem piscar ----------
// cache dos detalhes já abertos; cliques repetidos não abrem várias janelas; atualização troca só o conteúdo
const cacheDet = new Map();
let detPedido = 0;
async function buscarDetalhe(id) {
  const s = await chamar('solicitacoes/' + id);
  cacheDet.set(+id, s);
  if (!ehVisao() && (s.avisos || []).some((a) => !a.lido_em)) setTimeout(carregarAvisos, 300); // abriu: os avisos desse pedido contam como lidos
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
  if (ehVisao()) return desenharDetalheVisao(s);
  const t = s.tecnico || {};
  const c = colocarNoModal(s.id, `Solicitação #${s.id}`, `
      <div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center">${badge(s.status)}<span class="sub">Criada ${fmtDataHora(s.criado_em)} · atualizada ${tempoDesde(s.atualizado_em)}</span></div>
      ${avisoImpressaoHTML(s)}
      ${passosHTML(s, botoesProxPasso(s))}
      ${s.status === 'recusado' ? `<div class="aviso" style="margin-top:1rem"><b>Motivo da recusa:</b> ${esc(s.motivo_recusa)}</div>` : ''}
      ${s.contestacao ? `<div class="aviso contestado" style="margin-top:1.25rem"><b>O técnico contestou o espelho:</b> ${esc(s.contestacao.texto)}<br><span class="sub">${esc(s.contestacao.quem || '')} · ${fmtDataHora(s.contestacao.quando)}</span>
        ${ehEquipe() ? '<div class="acoes" style="margin-top:.5rem"><button class="pilula clara peq" data-a="resolver_contestacao">Marcar como resolvida</button><span class="sub" style="align-self:center">ou anexe um espelho corrigido</span></div>' : ''}</div>` : ''}
      ${avisosPedidoHTML(s)}
      <div class="grade">
        <div class="campo"><div class="rot">Técnico</div><div class="val">${esc(s.tecnico_nome)}${s.tecnico_cod ? " · " + s.tecnico_cod : " · sem código"}${s.lancado_por ? `<br><span class="tag-lanc">Lançado por ${esc(s.lancado_por)}</span>` : ''}<br><button type="button" class="link-sub" data-hist style="padding:0">Ver histórico do técnico →</button></div></div>
        ${t.gm ? `<div class="campo"><div class="rot">GM</div><div class="val">${esc(t.gm)}</div></div>` : ''}
        ${t.telefone ? `<div class="campo"><div class="rot">Telefone</div><div class="val">${esc(t.telefone)}</div></div>` : ''}
        <div class="campo"><div class="rot">Aprovação</div><div class="val">${s.aprovado_por ? esc(s.aprovado_por) + ' · ' + fmtDataHora(s.aprovado_em) : 'Aguardando a diretoria'}</div></div>
        <div class="campo"><div class="rot">Responsável pelo envio</div><div class="val">${esc(s.responsavel_nome || 'Ninguém assumiu')}</div></div>
        ${s.data_necessaria ? `<div class="campo"><div class="rot">Receber até</div><div class="val">${fmtData(s.data_necessaria)}</div></div>` : ''}
      </div>
      ${s.clientes.map(blocoCliente).join('')}
      ${feedbackPainelHTML(s)}
      ${s.observacao ? `<p class="sub" style="margin-top:.75rem"><b>Observação do técnico:</b> ${esc(s.observacao)}</p>` : ''}
      ${espelhoHTML(s)}${notaFiscalHTML(s)}
      ${arteHTML(s)}
      ${andamentoHTML(s)}
      ${veOperacional() ? estoqueSalaHTML(s) : ''}
      ${veOperacional() ? separacaoHTML(s) : ''}
      ${ehEquipe() && s.responsavel_id && s.responsavel_id !== eu.id && EM_ANDAMENTO.includes(s.status) ? `<div class="aviso" style="margin-top:1.25rem">Este pedido está com <b>${esc(s.responsavel_nome)}</b>. Se ${esc(s.responsavel_nome.split(' ')[0])} não puder continuar, clique em <b>Assumir no lugar</b>: o pedido passa para você nas mesmas etapas e fica registrado no histórico.</div>` : ''}
      ${aprovaEquipeHTML(s)}
      <div class="acoes" id="botoes">${acoesPossiveis(s).map((a) => `<button class="pilula ${BOTOES[a][1]} peq" data-a="${a}">${a === 'assumir' && s.responsavel_id && s.responsavel_id !== eu.id ? `Assumir no lugar de ${esc(s.responsavel_nome.split(' ')[0])}` : BOTOES[a][0]}</button>`).join('')}</div>
      <span class="rot-campo" style="margin-top:1.5rem">Histórico</span>
      ${historicoHTML(s.historico)}
      ${barraAprovacaoHTML(s)}`, ROT_TIPO(s.tipo));
  $$('[data-a]', c).forEach((b) => (b.onclick = () => acao(s.id, b.dataset.a)));
  ligarHist(s, c);
  ligarAndamento(s, c);
  ligarSeparacao(s, c);
  ligarEstoqueSala(s, c);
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
// diretoria: detalhes, espelho e aprovação à esquerda; comentários à direita (no celular, um embaixo do outro)
function desenharDetalheVisao(s) {
  const t = s.tecnico || {}, n = passoVG(s);
  const c = colocarNoModal(s.id, esc(s.tecnico_nome), `
    <div class="vg-det">
      <div class="vg-esq">
        <div class="sub" style="margin-bottom:.75rem">#${s.id} · ${ROT_TIPO(s.tipo)} · feito ${fmtDataHora(s.criado_em)}${t.gm ? ' · GM ' + esc(t.gm) : ''} · <button type="button" class="link-sub" data-hist style="padding:0">Ver histórico do técnico →</button></div>
        <div class="bloco-vg"><h4>Andamento</h4>${['recusado', 'cancelado'].includes(s.status) ? `<p><b>${STATUS[s.status]}</b>${s.motivo_recusa ? ' — ' + esc(s.motivo_recusa) : ''}</p>` : `<div class="bar">${PASSOS_VG.map((_, i) => `<i class="${i < n ? 'f' : ''}"></i>`).join('')}</div>
          <div class="etp"><span>${esc(etapaVG(s))}</span><span>${n}/5</span></div>`}
          ${s.aprovado_por ? `<p class="sub" style="margin-top:.4rem">Aprovado por ${esc(s.aprovado_por)} · ${fmtDataHora(s.aprovado_em)}</p>` : ''}
          ${s.responsavel_nome ? `<p class="sub">Com ${esc(s.responsavel_nome)} na equipe</p>` : ''}</div>
        ${s.contestacao ? `<div class="aviso contestado"><b>O técnico contestou o espelho:</b> ${esc(s.contestacao.texto)}<br><span class="sub">${esc(s.contestacao.quem || '')} · ${fmtDataHora(s.contestacao.quando)}</span></div>` : ''}
        ${espelhoHTML(s)}${notaFiscalHTML(s)}
        ${arteHTML(s)}
        ${s.clientes.map(blocoCliente).join('')}
        ${feedbackPainelHTML(s)}
        ${s.observacao ? `<div class="bloco-vg"><h4>Observação do técnico</h4><p>${esc(s.observacao)}</p></div>` : ''}
        <details class="hist-vg"><summary>Histórico do pedido</summary>${historicoHTML(s.historico)}</details>
      </div>
      <div class="vg-dir">
        <h3>Comentários para a equipe</h3>
        <p class="sub">Só a equipe Institucional vê. O técnico não vê.</p>
        ${(s.avisos || []).map(msgAvisoHTML).join('') || '<p class="sub vazio-c">Nenhum comentário ainda.</p>'}
        <textarea id="vg-txt" rows="3" placeholder="Escreva um comentário para a equipe…"></textarea>
        <button class="pilula escura cheia peq" id="vg-com">💬 Comentar como ${esc(nomeCurto(quemAgora()))}</button>
      </div>
    </div>
    ${barraAprovacaoHTML(s)}`, ROT_TIPO(s.tipo));
  $('.modal', $('#modal')).classList.add('largo');
  $$('[data-a]', c).forEach((b) => (b.onclick = () => acao(s.id, b.dataset.a)));
  ligarHist(s, c);
  ligarAndamento(s, c);
  $('#vg-com', c).onclick = async (e) => {
    const texto = $('#vg-txt', c).value.trim();
    if (!texto) { $('#vg-txt', c).focus(); return toast('Escreva o comentário.', 'erro'); }
    const b = e.currentTarget; b.disabled = true;
    try { await chamar(`solicitacoes/${s.id}/aviso`, { metodo: 'POST', corpo: { tipo: 'comentario', texto } }); cacheDet.delete(s.id); toast('Comentário enviado para a equipe.', 'ok'); await atualizarVisao(); abrirDetalhe(s.id); }
    catch (er) { tratarErro(er); b.disabled = false; }
  };
}
// ================= adiantamento Onfly =================
let contAdmin = {};
let contAdiant = {}, semAdiant = '', filtroAd = '', dadosAd = null;
// depois de conferir/aprovar, o número do menu "Adiantamentos" acompanha
async function atualizarContMenu() {
  await carregarContAdiant();
  const n = ehSup() ? contAdiant.conferir : ehNeidson() ? (contAdiant.aprovar || 0) + (contAdiant.comp_aprovar || 0) : 0;
  $$('[data-m="adiant"]').forEach((b) => { let c = $('.cont', b); if (!n) { if (c) c.remove(); return; } if (!c) { c = document.createElement('span'); c.className = 'cont'; b.appendChild(c); } c.textContent = n; });
}
// números do menu (o que falta conferir/aprovar): carregados antes de desenhar a tela
function carregarContAdiant() {
  if (!(ehSup() || ehDiretor() || ehEquipe())) return Promise.resolve();
  if (ehAdmin()) chamar('admin/resumo').then((c) => { contAdmin = c; }).catch(() => {});
  return chamar('adiant/contagem').then((c) => { contAdiant = c; }).catch(() => {});
}
const FILTROS_AD = [['', 'Todos'], ['falta', 'Faltam responder'], ['aguardando', 'Aguardando aprovação'], ['devolvido', 'Devolvidos'], ['aprovado', 'Aprovados'], ['recusado', 'Recusados'], ['nao_precisa', 'Não vão precisar'], ['comp', 'Com complemento']];
async function telaAdiantPainel(semana) {
  if (ehDiretor() && !eu.quem) return sair();
  if (semana) semAdiant = semana;
  const sub = ehSup() || ehNeidson() ? 'No topo ficam os pedidos pendentes de aprovação. Você e ' + (ehSup() ? 'o Neidson' : 'o supervisor') + ' podem decidir: quem ver primeiro aprova, ajusta, devolve ou recusa.' + (ehSup() ? ' O adiantamento de supervisor só o Neidson decide.' : '')
    : ehDiretor() ? 'Acompanhamento dos adiantamentos da semana. Quem aprova é o supervisor ou o Neidson.'
    : 'Os técnicos pedem só pelo site. Aqui vocês acompanham quem falta, copiam a mensagem de cobrança e marcam férias ou atestado.';
  paginaInterna('Adiantamento Onfly', 'Adiantamentos', sub, `<div class="ad-topo-d"><div class="ad-sem" id="ad-sem"></div>
      <button type="button" class="ad-xlsx" id="ad-xlsx"><span class="ic">XLS</span><span><b>Baixar planilha da semana</b><small>quem pediu, valores e quem falta</small></span></button></div>`,
    `<div id="ad-pend"></div>${d0ap() ? '<h2 class="ad-sec-tit">Acompanhamento da semana</h2>' : ''}<div class="ad-kp" id="ad-kp"></div><div class="chips" id="ad-filtros" style="margin:1.25rem 0 1rem"></div>
    <input type="search" id="ad-busca" placeholder="Buscar técnico ou cidade…" style="border-radius:9999px;max-width:24rem;margin-bottom:1rem">
    <div id="ad-lista"><p class="sub">Carregando…</p></div><div id="ad-graf" class="graf-bloco"></div>`);
  $('#ad-busca').oninput = desenharAdiant;
  $('#ad-xlsx').onclick = () => baixarPlanilhaAdiant(semAdiant);
  graficoSemanas($('#ad-graf'));
  if (!filtroAd && ehNeidson() && !contAdiant.aprovar && contAdiant.comp_aprovar) filtroAd = 'comp'; // os pendentes de aprovação ficam no bloco de cima
  await recarregarAdiant();
}
// planilha da semana (Excel): quem ainda não pediu aparece primeiro
async function baixarPlanilhaAdiant(semana) {
  try {
    const r = await fetch('/api/adiant/planilha' + (semana ? '?semana=' + semana : ''), { headers: { authorization: 'Bearer ' + token } });
    if (!r.ok) throw Object.assign(new Error('Não foi possível baixar a planilha.'), { status: r.status });
    const nome = (/filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '') || [])[1] || 'adiantamentos_semana.xlsx';
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (e) { tratarErro(e); }
}
// veio da notificação de quarta: abre os adiantamentos com o botão da planilha à mão (um toque baixa)
function oferecerPlanilhaAdiant() {
  const c = abrirModal('Planilha da semana', `<p class="sub">Adiantamentos da semana de <b>${esc(diaMes(semAdiant || ''))}</b>: o pedido de cada técnico, o andamento e quem ainda não pediu (aparecem primeiro).</p>
    <div class="acoes">${pilula('Baixar planilha', { id: 'op-xlsx', cls: 'escura', seta: 'baixo' })}</div>`, { peq: true, sobr: 'Adiantamento Onfly' });
  $('#op-xlsx', c).onclick = () => { baixarPlanilhaAdiant(semAdiant); fecharModal(); };
}
async function recarregarAdiant() {
  try { dadosAd = await chamar('adiant/semana' + (semAdiant ? '?semana=' + semAdiant : '')); semAdiant = dadosAd.semana; desenharAdiant(); atualizarContMenu(); }
  catch (e) { tratarErro(e); }
}
const d0ap = () => ehSup() || ehNeidson();
// quem decide: o supervisor ou o Neidson (quem ver primeiro). O adiantamento de supervisor só o Neidson decide.
function podeDecidir(l) {
  const d = dadosAd, a = l && l.adiant;
  if (!d || !d.pode.aprovar || !a || !['enviado', 'conferido'].includes(a.status)) return false;
  return !(ehSup() && (l.tecnico.eh_supervisor || l.tecnico.id === d.pode.eu_tec));
}
function desenharAdiant() {
  const d = dadosAd; if (!d || !$('#ad-lista')) return;
  // enviado (e o antigo "conferido") = aguardando aprovação: o supervisor ou o Neidson decide, quem ver primeiro
  const L = d.linhas, st = (l) => { const x = l.adiant ? l.adiant.status : 'falta'; return x === 'enviado' || x === 'conferido' ? 'aguardando' : x; };
  const cps = (l) => (l.adiant && l.adiant.comps) || [], cpPend = (l) => cps(l).filter((c) => c.status === 'enviado').length;
  const bate = (l, k) => (k === 'comp' ? cps(l).length > 0 : st(l) === k);
  const n = (k) => L.filter((l) => bate(l, k)).length;
  const soma = (f) => L.filter(f).reduce((a, l) => a + (l.adiant.valor_final || 0), 0);
  // semana: anterior / atual / próxima
  $('#ad-sem').innerHTML = `<button class="chip" data-s="${somaDiasISO(d.semana, -7)}">← ${diaMes(somaDiasISO(d.semana, -7))}</button><span class="chip ativo">Semana de ${diaMes(d.semana)}</span>${d.semana < d.alvo ? `<button class="chip" data-s="${somaDiasISO(d.semana, 7)}">${diaMes(somaDiasISO(d.semana, 7))} →</button>` : ''}`;
  $$('#ad-sem [data-s]').forEach((b) => (b.onclick = () => { semAdiant = b.dataset.s; recarregarAdiant(); }));
  const prazoTxt = d.semana === d.alvo ? (d.hoje > d.prazo ? `prazo foi quarta ${diaMes(d.prazo)}` : d.hoje === d.prazo ? 'prazo é hoje' : `prazo: quarta ${diaMes(d.prazo)}`) : `segunda ${diaMes(d.semana)} a sexta ${diaMes(somaDiasISO(d.semana, 4))}`;
  $('#ad-kp').innerHTML = [
    ['falta', 'Faltam responder', n('falta'), n('falta') && d.semana === d.alvo ? 'am' : ''],
    ['aguardando', 'Aguardando aprovação', n('aguardando'), d.pode.aprovar && n('aguardando') ? 'dest' : ''],
    ['devolvido', 'Devolvidos', n('devolvido'), ''],
    ['aprovado', 'Aprovados', n('aprovado'), 'vd'],
    ['nao_precisa', 'Não vão precisar', n('nao_precisa'), ''],
  ].map(([f, r, v, c]) => `<button type="button" class="ad-k ${c} ${filtroAd === f ? 'ativo' : ''}" data-f="${f}"><span>${r}</span><b>${v}</b></button>`).join('')
    + (`<button type="button" class="ad-k ${ehNeidson() && L.some(cpPend) ? 'dest' : ''} ${filtroAd === 'comp' ? 'ativo' : ''}" data-f="comp"><span>Complementos${L.some(cpPend) ? (ehNeidson() ? ' · para aprovar' : ' · com o Neidson') : ''}</span><b>${L.reduce((t, l) => t + cps(l).length, 0)}</b></button>`)
    + `<div class="ad-k tot"><span>Total aprovado · ${esc(prazoTxt)}</span><b>${reais(soma((l) => st(l) === 'aprovado'))}</b><small>Pedido em análise: ${reais(soma((l) => ['aguardando', 'devolvido'].includes(st(l))))}${L.some((l) => compsAprovados(cps(l))) ? ` · complementos aprovados: ${reais(L.reduce((t, l) => t + compsAprovados(cps(l)), 0))}` : ''}</small></div>`
    + (() => { const out = (d.comp_pendentes || []).filter((x) => x.semana !== d.semana); return out.length ? `<div class="ad-comp-out">Complementos esperando o Neidson em outras semanas: ${out.map((x) => `<button class="chip" data-s="${x.semana}">${x.n} na semana de ${diaMes(x.semana)}</button>`).join(' ')}</div>` : ''; })();
  $$('#ad-kp [data-s]').forEach((b) => (b.onclick = () => { semAdiant = b.dataset.s; filtroAd = 'comp'; recarregarAdiant(); }));
  $$('#ad-kp [data-f]').forEach((b) => (b.onclick = () => { filtroAd = filtroAd === b.dataset.f ? '' : b.dataset.f; desenharAdiant(); }));
  $('#ad-filtros').innerHTML = FILTROS_AD.map(([f, r]) => `<button class="chip ${filtroAd === f ? 'ativo' : ''}" data-f="${f}">${r}${f ? ` <span class="n">${n(f)}</span>` : ''}</button>`).join('');
  $$('#ad-filtros [data-f]').forEach((b) => (b.onclick = () => { filtroAd = b.dataset.f; desenharAdiant(); }));
  const q = norm($('#ad-busca').value);
  const lista = L.filter((l) => (!filtroAd || bate(l, filtroAd)) && (!q || norm([l.tecnico.nome, l.tecnico.cidade, ...((l.adiant && l.adiant.cidades) || [])].join(' ')).includes(q)));
  const ordem = { aguardando: 0, devolvido: 2, falta: 3, aprovado: 4, recusado: 5, nao_precisa: 6 };
  lista.sort((a, b) => ordem[st(a)] - ordem[st(b)] || a.tecnico.nome.localeCompare(b.tecnico.nome));
  const dif = (l) => { const a = l.adiant; if (!a || a.status === 'nao_precisa' || l.anterior == null) return ''; const v = a.valor_final, p = l.anterior; if (!p) return ''; const x = Math.round(((v - p) / p) * 100); return x ? `<span class="ad-dif ${x > 0 ? 'mais' : 'menos'}">${x > 0 ? '+' : ''}${x}%</span>` : '<span class="ad-dif">=</span>'; };
  const acoes = (l) => {
    const a = l.adiant;
    if (podeDecidir(l)) return '<span class="sub">no topo, em Pendentes</span>';
    if (d.pode.aprovar && st(l) === 'aguardando') return '<span class="sub">O Neidson aprova (adiantamento de supervisor)</span>';
    if (d.pode.marcar && (!a || a.status === 'devolvido') && d.semana >= d.alvo) return `${!a ? `<button class="pilula clara peq" data-cob="${l.tecnico.id}">Copiar cobrança</button>` : ''}<button class="pilula contorno peq" data-nao="${l.tecnico.id}">Férias/atestado</button>`;
    return '';
  };
  $('#ad-lista').innerHTML = lista.length ? `<div class="ad-l ad-th"><span>Técnico</span><span>Cidades</span><span class="n">RDV</span><span class="n">Comb.</span><span class="n">Total</span><span class="n">Sem. passada</span><span>Situação</span><span></span></div>`
    + lista.map((l) => { const a = l.adiant, t = l.tecnico, tem = a && a.status !== 'nao_precisa';
      return `<div class="ad-l ${a ? '' : 'falta'}" data-abre="${t.id}" role="button" tabindex="0">
        <span class="t"><b>${esc(t.nome)}</b>${t.eh_supervisor ? ' <span class="st-ad s-conf">Supervisor</span>' : ''}<small>${esc([t.cidade, t.regiao].filter(Boolean).join(' · '))}</small></span>
        <span class="c">${a && a.cidades.length ? esc(a.cidades.join(', ')) : '<span class="sub">—</span>'}${tem && a.rota && a.rota.alterada ? ' <span class="tag-rota-alt" title="O técnico mudou a ordem sugerida">rota alterada</span>' : ''}</span>
        <span class="n">${tem ? reaisCurto((a.alim || 0) + (a.hotel || 0) + (a.outros || 0)) + (a.outros ? ' <span class="sub" title="Inclui Outros">*</span>' : '') : ''}</span>
        <span class="n">${tem ? reaisCurto(a.comb) : ''}${tem && a.comb_calc != null && Math.abs(a.comb - a.comb_calc) >= 1 ? `<small class="ad-aj" title="Sugerido pela rota: ${reais(a.comb_calc)}">sug. ${reaisCurto(a.comb_calc)}</small>` : ''}</span>
        <span class="n"><b>${tem ? reaisCurto(a.total) : ''}</b>${tem && ajustado(a) ? `<small class="ad-aj">→ ${reaisCurto(a.valor_final)}</small>` : ''}</span>
        <span class="n">${l.anterior != null ? reaisCurto(l.anterior) : '<span class="sub">—</span>'} ${dif(l)}</span>
        <span class="s">${stAdHTML(a)}${cps(l).length ? `<span class="tag-comp ${cpPend(l) ? 'pend' : ''}">${cpPend(l) ? `${cpPend(l)} complemento para aprovar` : `+ ${cps(l).length === 1 ? 'complemento' : cps(l).length + ' complementos'}`}</span>` : ''}</span>
        <span class="a">${acoes(l)}</span></div>`; }).join('')
    : '<p class="sub" style="padding:1rem 0">Nenhum técnico nesta situação.</p>';
  // no topo: os pedidos pendentes de aprovação (o que esta pessoa pode decidir), cada um com os botões
  const pend = L.filter(podeDecidir).sort((x, y) => String(x.adiant.enviado_em || '').localeCompare(String(y.adiant.enviado_em || ''))), vApr = soma(podeDecidir);
  const boxP = $('#ad-pend');
  if (boxP) boxP.innerHTML = !d.pode.aprovar ? '' : !pend.length ? '<div class="ad-pend vazio"><b>Nada pendente de aprovação</b><span>Quando um técnico enviar, o pedido aparece aqui.</span></div>'
    : `<section class="ad-pend"><div class="ad-pend-cab"><h2>Pendentes de aprovação <span class="cont">${pend.length}</span></h2>
        <div class="ad-pend-tot"><span>Total ${reais(vApr)}</span>${pend.length > 1 ? '<button class="pilula amarela peq" id="ad-lote">✓ Aprovar todos</button>' : ''}</div></div>
      ${pend.map((l) => { const a = l.adiant, t = l.tecnico, rdv = (a.alim || 0) + (a.hotel || 0) + (a.outros || 0);
        return `<article class="ad-pc" data-pc="${t.id}">
          <div class="t"><b>${esc(t.nome)}</b><small>${esc([t.cidade, a.enviado_em ? 'enviado ' + fmtDataHora(a.enviado_em) : ''].filter(Boolean).join(' · '))}${a.fora_prazo ? ' · <span class="tag-rota-alt">fora do prazo</span>' : ''}</small></div>
          <div class="m"><div class="c">${esc((a.cidades || []).join(', ')) || '—'}${a.rota && a.rota.alterada ? ' <span class="tag-rota-alt">rota alterada</span>' : ''}</div>
            <div class="v"><div><span>RDV</span><b>${reaisCurto(rdv)}</b></div><div><span>Combustível</span><b>${reaisCurto(a.comb)}</b>${a.comb_calc != null ? `<small>sug. ${reaisCurto(a.comb_calc)}</small>` : ''}</div>
              <div><span>Sem. passada</span><b>${l.anterior != null ? reaisCurto(l.anterior) : '—'}</b></div><div class="tot"><span>Total</span><b>${reais(a.total)}</b></div></div></div>
          <div class="b"><button class="pilula verde peq" data-pa="aprovar" data-id="${a.id}">✓ Aprovar</button><button class="pilula contorno peq" data-pf="aj" data-t="${t.id}">Ajustar</button><button class="pilula contorno peq" data-pf="devolver" data-t="${t.id}">Devolver</button><button class="pilula contorno peq" data-pf="recusar" data-t="${t.id}">Recusar</button></div>
        </article>`; }).join('')}</section>`;
  $$('#ad-pend [data-pc]').forEach((el) => (el.onclick = (e) => { if (!e.target.closest('button')) abrirAdiant(+el.dataset.pc); }));
  $$('#ad-pend [data-pf]').forEach((b) => (b.onclick = () => abrirAdiant(+b.dataset.t, b.dataset.pf)));
  $$('#ad-pend [data-pa]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await chamar(`adiant/${b.dataset.id}/acao`, { metodo: 'POST', corpo: { acao: 'aprovar' } }); toast('Aprovado.', 'ok'); recarregarAdiant(); }
    catch (er) { b.disabled = false; tratarErro(er); }
  }));
  const lote = $('#ad-lote');
  if (lote) lote.onclick = async () => {
    if (!(await confirmar(`Aprovar os <b>${pend.length}</b> pedidos como estão (${reais(vApr)})?`, { titulo: 'Aprovar todos', ok: 'Aprovar todos' }))) return;
    try { const r = await chamar('adiant/lote', { metodo: 'POST', corpo: { acao: 'aprovar', semana: d.semana } }); toast(`${r.n} aprovados.`, 'ok'); recarregarAdiant(); } catch (e) { tratarErro(e); }
  };
  $$('#ad-lista [data-abre]').forEach((el) => (el.onclick = (e) => { e.stopPropagation(); abrirAdiant(+el.dataset.abre, el.dataset.foco); }));
  $$('#ad-lista [data-ac]').forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation(); b.disabled = true;
    try { await chamar(`adiant/${b.dataset.id}/acao`, { metodo: 'POST', corpo: { acao: b.dataset.ac } }); toast('Aprovado.', 'ok'); recarregarAdiant(); }
    catch (er) { b.disabled = false; tratarErro(er); }
  }));
  $$('#ad-lista [data-cob]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const t = L.find((l) => l.tecnico.id === +b.dataset.cob).tecnico, nome = t.nome.split(' ')[0];
    copiar(`Olá, ${nome.charAt(0) + nome.slice(1).toLowerCase()}! O seu adiantamento da semana de ${diaMes(d.semana)} ainda não foi enviado.\nEntre no site e preencha em "Adiantamento Onfly": ${location.origin}\nPrazo: quarta, ${diaMes(d.prazo)}.`);
  }));
  $$('#ad-lista [data-nao]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); marcarNaoPrecisa(L.find((l) => l.tecnico.id === +b.dataset.nao).tecnico); }));
}
function marcarNaoPrecisa(t) {
  const c = abrirModal('Não vai precisar', `<p class="sub">${esc(t.nome)} · semana de ${diaMes(dadosAd.semana)}. Use quando o técnico avisou por fora que não vai precisar do adiantamento.</p>
    <label>Motivo</label><div class="chips" id="np-m">${Object.entries(NAO_AD).map(([k, v]) => `<button type="button" class="chip" data-m="${k}">${v}</button>`).join('')}</div>
    ${periodoNaoHTML('np')}
    <label>Observação <span class="sub" id="np-obr">(opcional)</span></label><input type="text" id="np-t" maxlength="200" placeholder="Ex.: avisou pelo WhatsApp">
    <div class="acoes">${pilula('Salvar', { id: 'np-ok', cls: 'escura' })}</div>`, { peq: true, sobr: 'Adiantamento Onfly' });
  let mot = '';
  const per = ligarPeriodoNao(c, 'np', dadosAd.semana, () => mot);
  $$('#np-m [data-m]', c).forEach((b) => (b.onclick = () => { mot = b.dataset.m; $$('#np-m .chip', c).forEach((x) => x.classList.toggle('ativo', x === b)); $('#np-obr', c).textContent = mot === 'outro' ? '*' : '(opcional)'; per.atualizar(); }));
  $('#np-ok', c).onclick = async () => {
    const pv = MOT_PERIODO_AD.includes(mot) ? per.valores() : {};
    try {
      const r = await chamar('adiant/nao-precisa', { metodo: 'POST', corpo: { tecnico_id: t.id, semana: dadosAd.semana, motivo: mot, texto: $('#np-t', c).value, ...pv } });
      toast(r.marcadas && r.marcadas.length > 1 ? `Marcado em ${r.marcadas.length} semanas.` + (r.puladas && r.puladas.length ? ` ${r.puladas.length} já tinha(m) pedido e ficou(aram) como estava(m).` : '') : 'Marcado.', 'ok'); fecharModal(); recarregarAdiant(); }
    catch (e) { tratarErro(e); }
  };
}
// detalhe de um técnico na semana: valores abertos, histórico e as ações de quem pode agir
function abrirAdiant(tid, foco) {
  const l = dadosAd.linhas.find((x) => x.tecnico.id === tid); if (!l) return;
  const a = l.adiant, t = l.tecnico, d = dadosAd;
  const pode = podeDecidir(l);
  const c = abrirModal(esc(t.nome), `
    <div class="sub" style="margin-bottom:.75rem">${[`Semana de ${diaMes(d.semana)}`, ...[t.cidade, t.regiao].filter(Boolean)].map(esc).join(' · ')} · <button type="button" class="link-sub" id="ad-hist" style="padding:0">Ver histórico do técnico →</button></div>
    <div style="margin-bottom:.9rem">${stAdHTML(a)}</div>
    ${!a ? '<p class="sub">Ainda não respondeu.</p>' : ''}
    ${a && a.status === 'devolvido' ? `<div class="aviso"><b>Devolvido para corrigir:</b> ${esc(a.dev_obs || '')}</div>` : ''}
    ${a && a.status === 'recusado' ? `<div class="aviso contestado"><b>Recusado:</b> ${esc(a.dir_obs || '')}</div>` : ''}
    ${a && a.cidades.length ? `<span class="rot-campo">Cidades</span><div class="chips">${a.cidades.map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : ''}
    ${a && a.obs ? `<p class="sub" style="margin-top:.75rem"><b>Observação do técnico:</b> ${esc(a.obs)}</p>` : ''}
    ${a && a.rota ? `<span class="rot-campo">Rota do combustível</span>${rotaResumoHTML(a.rota)}<div class="mapa-rota" id="ad-mapa"></div>` : ''}
    ${a && a.status !== 'nao_precisa' ? `<span class="rot-campo">Valores</span>${rdvHTML(a)}` : ''}
    ${a && a.comps && a.comps.length ? `<span class="rot-campo">Complementos <small class="sub">(só o Neidson aprova)</small></span>${compsHTML(a.comps, { acoes: d.pode.aprovar, excluir: papel() === 'admin' })}` : ''}
    <div class="ad-cmp"><div><span>Semana passada</span><b>${l.anterior != null ? reais(l.anterior) : '—'}</b></div><div><span>Média das últimas 4 aprovadas</span><b>${l.media4 != null ? reais(l.media4) : '—'}</b></div></div>
    ${pode ? `<div class="ad-acao">
      <div class="tabs-mini" id="ad-modo"><button type="button" data-m="ok" class="ativo">✓ Aprovar</button><button type="button" data-m="aj">Ajustar valor</button><button type="button" data-m="dev">Devolver</button><button type="button" data-m="rec">Recusar</button></div>
      <div id="ad-campos"></div>
      <div class="acoes">${pilula('Confirmar', { id: 'ad-ok', cls: 'escura' })}</div></div>` : ''}
    ${a && a.hist && a.hist.length ? `<span class="rot-campo" style="margin-top:1.25rem">Histórico</span>${histAdHTML(a.hist)}` : ''}
    ${a && papel() === 'admin' ? '<div class="acoes" style="margin-top:1.5rem;justify-content:flex-end"><button class="pilula vermelha peq" id="ad-exc">Excluir este adiantamento</button></div>' : ''}`, { sobr: 'Adiantamento Onfly' });
  $('#ad-hist', c).onclick = () => abrirHistTec(t.id);
  if (a && a.rota) desenharMapa($('#ad-mapa', c), a.rota);
  $$('[data-cac]', c).forEach((b) => (b.onclick = () => decidirComplemento(a.comps.find((x) => x.id === +b.dataset.cid), b.dataset.cac, t)));
  $$('[data-cexc]', c).forEach((b) => (b.onclick = async () => {
    const cp = a.comps.find((x) => x.id === +b.dataset.cexc);
    if (!(await confirmar(`Excluir o complemento de ${reais(cp.total)} de <b>${esc(t.nome)}</b>? Não dá para desfazer.`, { titulo: 'Excluir complemento', ok: 'Excluir', perigo: true }))) return;
    try { await chamar('complemento/' + cp.id, { metodo: 'DELETE' }); toast('Complemento excluído.', 'ok'); fecharModal(); recarregarAdiant(); } catch (e) { tratarErro(e); }
  }));
  const exc = $('#ad-exc', c);
  if (exc) exc.onclick = async () => {
    if (!(await confirmar(`Excluir de vez o adiantamento de <b>${esc(t.nome)}</b> da semana de ${diaMes(d.semana)}${a.status !== 'nao_precisa' ? ` (${reais(a.valor_final)})` : ''}? Some também o histórico dele e não dá para desfazer. O técnico volta a aparecer como "falta responder".`, { titulo: 'Excluir adiantamento', ok: 'Excluir', perigo: true }))) return;
    try { await chamar('adiant/' + a.id, { metodo: 'DELETE' }); toast('Adiantamento excluído.', 'ok'); fecharModal(); recarregarAdiant(); } catch (e) { tratarErro(e); }
  };
  if (!pode) return;
  let modo = 'ok';
  const campos = () => {
    const v = a.valor_final;
    $('#ad-campos', c).innerHTML = modo === 'aj' ? `<div class="linha"><div style="flex:0 0 11rem"><label>Novo valor total</label><input type="text" id="ad-v" inputmode="decimal" value="${String(v).replace('.', ',')}"></div><div><label>Motivo do ajuste *</label><input type="text" id="ad-o" maxlength="300" placeholder="Ex.: combustível alinhado com a rota"></div></div>`
      : modo === 'dev' ? '<label>O que o técnico precisa corrigir? *</label><textarea id="ad-o" rows="3" maxlength="300" placeholder="Ex.: as cidades estão na região errada, confira a agenda"></textarea>'
      : modo === 'rec' ? '<label>Motivo da recusa *</label><textarea id="ad-o" rows="3" maxlength="300"></textarea>'
      : `<p class="sub" style="margin-top:.75rem">Aprova ${reais(v)}.</p>`;
    $('#ad-ok span', c).textContent = { ok: 'Aprovar', aj: 'Aprovar com ajuste', dev: 'Devolver para o técnico', rec: 'Recusar' }[modo];
    const f = $('#ad-v', c) || $('#ad-o', c); if (f) f.focus();
  };
  $$('#ad-modo button', c).forEach((b) => (b.onclick = () => { modo = b.dataset.m; $$('#ad-modo button', c).forEach((x) => x.classList.toggle('ativo', x === b)); campos(); }));
  const fm = { devolver: 'dev', recusar: 'rec', aj: 'aj' }[foco];
  if (fm) { $(`#ad-modo [data-m="${fm}"]`, c).click(); setTimeout(() => { const ac = $('.ad-acao', c); if (ac) ac.scrollIntoView({ block: 'center' }); }, 80); } else campos();
  $('#ad-ok', c).onclick = async (e) => {
    const acao = { ok: 'aprovar', aj: 'aprovar', dev: 'devolver', rec: 'recusar' }[modo];
    const corpo = { acao, obs: $('#ad-o', c) ? $('#ad-o', c).value : '' };
    if (modo === 'aj') { const v = lerReais($('#ad-v', c).value); if (!(v > 0)) return toast('Informe o novo valor.', 'erro'); corpo.valor = v; }
    const b = e.currentTarget; b.disabled = true;
    try { await chamar(`adiant/${a.id}/acao`, { metodo: 'POST', corpo }); toast({ devolver: 'Devolvido para o técnico.', aprovar: modo === 'aj' ? 'Aprovado com ajuste.' : 'Aprovado.', recusar: 'Recusado.' }[acao], 'ok'); fecharModal(); recarregarAdiant(); }
    catch (er) { b.disabled = false; tratarErro(er); }
  };
}
// Neidson decide um complemento: aprovar direto, ou ajustar/recusar com motivo
async function decidirComplemento(cp, acao, t) {
  if (!cp) return;
  if (acao === 'aprovar') {
    if (!(await confirmar(`Aprovar o complemento de <b>${reais(cp.total)}</b> para ${esc(t.nome)}?<br><span class="sub">${esc(cp.motivo)}</span>`, { titulo: 'Aprovar complemento', ok: 'Aprovar' }))) return;
    try { await chamar(`complemento/${cp.id}/acao`, { metodo: 'POST', corpo: { acao } }); toast('Complemento aprovado.', 'ok'); fecharModal(); recarregarAdiant(); } catch (e) { tratarErro(e); }
    return;
  }
  const c = abrirModal(acao === 'ajustar' ? 'Ajustar complemento' : 'Recusar complemento', `<p class="sub">${esc(t.nome)} pediu <b>${reais(cp.total)}</b>: ${esc(cp.motivo)}</p>
    ${acao === 'ajustar' ? `<label>Novo valor</label><input type="text" id="cc-v" inputmode="decimal" value="${String(cp.total).replace('.', ',')}">` : ''}
    <label>${acao === 'ajustar' ? 'Motivo do ajuste' : 'Motivo da recusa'} *</label><textarea id="cc-o" rows="3" maxlength="300"></textarea>
    <div class="acoes">${pilula(acao === 'ajustar' ? 'Aprovar com ajuste' : 'Recusar', { id: 'cc-ok', cls: acao === 'ajustar' ? 'escura' : 'vermelha' })}</div>`, { peq: true, sobr: 'Complemento' });
  $('#cc-ok', c).onclick = async (e) => {
    const corpo = { acao, obs: $('#cc-o', c).value };
    if (acao === 'ajustar') { corpo.valor = lerReais($('#cc-v', c).value); if (!(corpo.valor > 0)) return toast('Informe o novo valor.', 'erro'); }
    if (!corpo.obs.trim()) return toast('Conte o motivo.', 'erro');
    const b = e.currentTarget; b.disabled = true;
    try { await chamar(`complemento/${cp.id}/acao`, { metodo: 'POST', corpo }); toast(acao === 'ajustar' ? 'Complemento aprovado com ajuste.' : 'Complemento recusado.', 'ok'); fecharModal(); recarregarAdiant(); }
    catch (er) { b.disabled = false; tratarErro(er); }
  };
}
// ---------- avisos: pedido repetido e brinde acima do público ----------
function carregarRegras() { chamar('config/regras').then((r) => { REGRAS = r; }).catch(() => {}); }
function alertasHTML(s) {
  const b = s.b_pessoas ? `${s.n_brinde_acima ? '⚠ Brinde acima do público' : 'Brinde'} · ${s.b_un} un. p/ ${s.b_pessoas} pessoas` : '';
  return `${s.n_rep ? `<span class="tag-envio rep">⚠ Pedido repetido${s.n_rep > 1 ? ' · ' + s.n_rep + ' itens' : ''}</span>` : ''}${b ? `<span class="tag-envio brinde ${s.n_brinde_acima ? 'acima' : ''}">${b}</span>` : ''}`;
}
function ligarHist(s, c) { const b = $('[data-hist]', c); if (b) b.onclick = () => abrirHistTec(s.tecnico_id); }
function abrirHistTec(tid) {
  const corpo = abrirModal('Histórico do técnico', '<div id="hist-tec"></div>', { sobr: 'Histórico' });
  $('.modal', $('#modal')).classList.add('largo');
  montarHistTec($('#hist-tec', corpo), (dias) => chamar(`historico-tecnico?tecnico=${tid}&dias=${dias}`), (id) => abrirDetalhe(id));
}
let histTid = '';
async function telaHistorico() {
  paginaInterna('Acompanhamento', 'Histórico dos técnicos', 'Tudo o que cada técnico pediu, comparado com a média dos outros. Pedido repetido e brinde acima do público aparecem em destaque.', '',
    `<div id="rm-box" class="graf-bloco"></div>
    <h3 class="ht-tit2">Histórico de um técnico</h3>
    <div style="max-width:26rem;margin-bottom:1.25rem"><select id="ht-tec"><option value="">Escolha o técnico…</option></select></div>
    <div id="ht-box"><p class="sub">Escolha um técnico para ver o histórico.</p></div>`);
  let lista = [];
  try { lista = await chamar('tecnicos-login'); } catch (e) { /* segue com quem já pediu */ }
  const mapa = new Map(lista.map((t) => [t.id, t.nome]));
  (todas || []).forEach((x) => { if (x.tecnico_id && !mapa.has(x.tecnico_id)) mapa.set(x.tecnico_id, x.tecnico_nome); });
  const sel = $('#ht-tec');
  sel.innerHTML += [...mapa].sort((a, b) => String(a[1]).localeCompare(String(b[1]))).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  const abrir = () => { histTid = sel.value; if (!histTid) return; montarHistTec($('#ht-box'), (dias) => chamar(`historico-tecnico?tecnico=${histTid}&dias=${dias}`), (id) => abrirDetalhe(id)); };
  sel.onchange = abrir;
  if (histTid && mapa.has(+histTid)) { sel.value = histTid; abrir(); }
  escolhaComBusca(sel, { busca: 'Digite o nome do técnico…' });
  resumoMes($('#rm-box'), (id) => { sel.value = String(id); sel.dispatchEvent(new Event('change')); const v = sel.parentElement.querySelector('input'); if (v) v.value = mapa.get(id) || ''; $('#ht-box').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
}
// ---------- gráficos ----------
const NOME_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesTxt = (m) => `${NOME_MES[+m.slice(5, 7) - 1]} de ${m.slice(0, 4)}`;
const somaMes = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const milCurto = (v) => (v >= 1000 ? 'R$ ' + (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: v >= 10000 ? 0 : 1 }) + ' mil' : 'R$ ' + Math.round(v));
// 1) Adiantamento aprovado por semana, com a linha do mês anterior (4 semanas antes)
async function graficoSemanas(box) {
  if (!box) return;
  let d; try { d = await chamar('adiant/grafico?semanas=8'); } catch (e) { box.innerHTML = ''; return; }
  const S = d.semanas, max = Math.max(1, ...S.map((x) => Math.max(x.valor, x.antes)));
  const cel = box.clientWidth < 560, W = cel ? 360 : 640, H = cel ? 220 : 230, rotV = (v) => (cel ? milCurto(v).replace('R$ ', '').replace(' mil', 'k') : milCurto(v)), pe = 34, pt = 26, ch = H - pe - pt, bw = W / S.length, y = (v) => pt + ch - (v / max) * ch;
  const pts = S.map((x, i) => `${(i + 0.5) * bw},${y(x.antes)}`).join(' ');
  const tot = S.reduce((a, x) => a + x.valor, 0), totA = S.reduce((a, x) => a + x.antes, 0), dif = totA ? Math.round(((tot - totA) / totA) * 100) : null;
  box.innerHTML = `<div class="graf-topo"><div><h3>Adiantamento aprovado por semana</h3><p class="sub">Últimas ${S.length} semanas${d.com_comp ? ', com os complementos aprovados' : ''}. A linha tracejada é o valor de 4 semanas antes, para comparar com o mês anterior.</p></div>
      <div class="graf-res"><b>${reais(tot)}</b><small>${dif == null ? 'nas últimas 8 semanas' : `${dif > 0 ? '+' : ''}${dif}% em relação às 8 semanas anteriores`}</small></div></div>
    <svg class="graf-sv" viewBox="0 0 ${W} ${H}" role="img" aria-label="Adiantamento aprovado por semana">
      ${[0.5, 1].map((f) => `<line x1="0" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}" class="g-grade"/>`).join('')}
      <line x1="0" x2="${W}" y1="${pt + ch}" y2="${pt + ch}" class="g-base"/>
      ${S.map((x, i) => { const h = Math.max(x.valor ? 2 : 0, (x.valor / max) * ch), at = x.semana === d.atual;
        return `<g><title>Semana de ${diaMes(x.semana)}: ${reais(x.valor)}${x.comp ? ` (complementos: ${reais(x.comp)})` : ''} (${x.qtd} ${x.qtd === 1 ? 'técnico' : 'técnicos'}) · 4 semanas antes (${diaMes(x.semana_antes)}): ${reais(x.antes)}</title>
          <rect x="${i * bw + bw * 0.2}" y="${pt + ch - h}" width="${bw * 0.6}" height="${h}" rx="5" class="g-bar ${at ? 'at' : ''}"/>
          ${x.comp ? `<rect x="${i * bw + bw * 0.2}" y="${pt + ch - h}" width="${bw * 0.6}" height="${Math.max(3, (x.comp / max) * ch)}" rx="5" class="g-bar comp"/>` : ''}
          <text x="${(i + 0.5) * bw}" y="${H - 12}" class="g-rot ${at ? 'at' : ''}">${diaMes(x.semana)}</text></g>`; }).join('')}
      <polyline points="${pts}" class="g-lin"/>${S.map((x, i) => `<circle cx="${(i + 0.5) * bw}" cy="${y(x.antes)}" r="3.5" class="g-pt"/>`).join('')}
      ${S.map((x, i) => (x.valor ? `<text x="${(i + 0.5) * bw}" y="${pt + ch - Math.max(2, (x.valor / max) * ch) - 6}" class="g-val">${rotV(x.valor)}</text>` : '')).join('')}
    </svg>
    <div class="graf-leg"><span><i class="q"></i>Aprovado na semana</span>${S.some((x) => x.comp) ? '<span><i class="q comp"></i>Complementos</span>' : ''}<span><i class="l"></i>4 semanas antes</span>${S[S.length - 1].valor ? '<span><i class="q at"></i>Semana que está sendo pedida</span>' : ''}</div>`;
}
// 2) Técnicos em relação à média da equipe + relatório do mês
const METRICAS_RM = [['adiant_total', 'Adiantamento (R$)'], ['amostra', 'Amostras'], ['ferramenta', 'Ferramentas'], ['brinde', 'Brindes']];
let rmMes = '', rmMet = 'adiant_total';
async function resumoMes(box, abrirTec) {
  if (!box) return;
  box.innerHTML = '<p class="sub">Carregando o resumo do mês…</p>';
  let d; try { d = await chamar('equipe/resumo' + (rmMes ? '?mes=' + rmMes : '')); } catch (e) { box.innerHTML = ''; return; }
  rmMes = d.mes;
  const ehR = (k) => ['adiant', 'comp', 'adiant_total'].includes(k);
  const fmt = (k, v) => (ehR(k) ? reais(v) : String(v).replace('.', ','));
  const curto = (k, v) => (ehR(k) ? milCurto(v) : String(v).replace('.', ','));
  const desenhar = () => {
    const k = rmMet, L = [...d.linhas].sort((a, b) => b[k] - a[k] || a.nome.localeCompare(b.nome)), med = d.media[k], max = Math.max(1, med, ...L.map((l) => l[k]));
    const acima = L.filter((l) => l[k] > med).length;
    box.innerHTML = `<div class="graf-topo"><div><h3>Técnicos em relação à média da equipe</h3><p class="sub">Quanto cada técnico usou no mês. A linha amarela é a média da equipe (${L.length} técnicos). Toque no nome para ver o histórico.</p></div>
        <div class="rm-mes"><button class="chip" data-m="-1" ${d.mes <= d.primeiro_mes ? 'disabled' : ''}>←</button><span class="chip ativo">${mesTxt(d.mes)}</span><button class="chip" data-m="1" ${d.mes >= d.mes_atual ? 'disabled' : ''}>→</button></div></div>
      <div class="chips rm-met">${METRICAS_RM.map(([m, r]) => `<button class="chip ${m === k ? 'ativo' : ''}" data-k="${m}">${r}</button>`).join('')}</div>
      <div class="rm-res"><span>Média da equipe <b>${curto(k, med)}</b></span><span>Total do mês <b>${curto(k, d.total[k])}</b></span><span>Acima da média <b>${acima}</b></span></div>
      ${d.total[k] ? `<div class="rm-barras" style="--med:${(med / max).toFixed(4)}">${L.map((l) => `<button type="button" class="rm-l" data-t="${l.id}" title="${esc(l.nome)}: ${fmt(k, l[k])}">
          <span class="rm-n">${esc(l.nome)}</span><span class="rm-trilho"><i class="${l[k] > med ? 'acima' : ''}" style="width:${(l[k] / max) * 100}%"></i></span><span class="rm-v">${curto(k, l[k])}</span></button>`).join('')}
        <span class="rm-med" aria-hidden="true"><em>média ${curto(k, med)}</em></span></div>` : `<p class="sub" style="padding:1rem 0">Nada de ${METRICAS_RM.find((x) => x[0] === k)[1].toLowerCase()} em ${mesTxt(d.mes)}.</p>`}
      <details class="rm-rel"><summary>Relatório do mês por técnico</summary>
        <p class="sub">Adiantamento em R$ (semanas aprovadas que começam no mês)${d.com_comp ? ', complementos aprovados à parte' : ''}. Os pedidos aparecem em quantidade, sem preço. Pedidos recusados e cancelados não contam.</p>
        <div class="rm-tab"><table><thead><tr><th>Técnico</th><th>Adiantamento</th>${d.com_comp ? '<th>Complemento</th><th>Total</th>' : ''}<th>Semanas</th><th>Pedidos</th><th>Amostras</th><th>Ferramentas</th><th>Brindes</th><th>Peças</th><th>EPI e camisetas</th><th>Banners e adesivos</th></tr></thead>
        <tbody>${[...d.linhas].sort((a, b) => a.nome.localeCompare(b.nome)).map((l) => `<tr><td>${esc(l.nome)}</td><td>${reais(l.adiant)}</td>${d.com_comp ? `<td>${reais(l.comp)}${l.comp_n > 1 ? ` <small class="sub">(${l.comp_n})</small>` : ''}</td><td><b>${reais(l.adiant_total)}</b></td>` : ''}${['semanas', 'pedidos', 'amostra', 'ferramenta', 'brinde', 'peca', 'material', 'divulgacao'].map((c) => `<td>${fmt(c, l[c])}</td>`).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td>${reais(d.total.adiant)}</td>${d.com_comp ? `<td>${reais(d.total.comp)}</td><td>${reais(d.total.adiant_total)}</td>` : ''}${['semanas', 'pedidos', 'amostra', 'ferramenta', 'brinde', 'peca', 'material', 'divulgacao'].map((c) => `<td>${fmt(c, d.total[c])}</td>`).join('')}</tr>
        <tr class="med"><td>Média por técnico</td><td>${reais(d.media.adiant)}</td>${d.com_comp ? `<td>${reais(d.media.comp)}</td><td>${reais(d.media.adiant_total)}</td>` : ''}${['semanas', 'pedidos', 'amostra', 'ferramenta', 'brinde', 'peca', 'material', 'divulgacao'].map((c) => `<td>${fmt(c, d.media[c])}</td>`).join('')}</tr></tfoot></table></div>
        <div class="acoes"><button class="pilula contorno peq" id="rm-csv">Baixar planilha (CSV)</button></div></details>`;
    $$('[data-m]', box).forEach((b) => (b.onclick = () => { rmMes = somaMes(d.mes, +b.dataset.m); resumoMes(box, abrirTec); }));
    $$('[data-k]', box).forEach((b) => (b.onclick = () => { rmMet = b.dataset.k; desenhar(); }));
    $$('[data-t]', box).forEach((b) => (b.onclick = () => abrirTec(+b.dataset.t)));
    $('#rm-csv', box).onclick = () => {
      const cab = ['Técnico', 'Adiantamento (R$)', ...(d.com_comp ? ['Complemento (R$)', 'Total adiantamento + complemento (R$)'] : []), 'Semanas', 'Pedidos', 'Amostras', 'Ferramentas', 'Brindes', 'Peças', 'EPI e camisetas', 'Banners e adesivos'];
      const num = (v) => String(v).replace('.', ',');
      const lin = [...d.linhas].sort((a, b) => a.nome.localeCompare(b.nome)).map((l) => [l.nome, num(l.adiant.toFixed(2)), ...(d.com_comp ? [num(l.comp.toFixed(2)), num(l.adiant_total.toFixed(2))] : []), ...['semanas', 'pedidos', 'amostra', 'ferramenta', 'brinde', 'peca', 'material', 'divulgacao'].map((c) => num(l[c]))]);
      const csv = '﻿' + [cab, ...lin].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `relatorio_tecnicos_${d.mes}.csv` }); document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    };
  };
  desenhar();
}
// notificações no celular: o administrador liga/desliga cada tipo de aviso
async function desenharCfgPush() {
  const box = $('#cfg-push'); if (!box) return;
  try {
    const c = await chamar('config/push');
    box.innerHTML = `<div class="topo-b"><h3>Notificações no celular</h3></div>
      <p class="sub">Avisos que chegam no celular de quem ativou as notificações no site. Hoje: <b>${c.aparelhos}</b> ${c.aparelhos === 1 ? 'aparelho' : 'aparelhos'} de <b>${c.pessoas}</b> ${c.pessoas === 1 ? 'pessoa' : 'pessoas'}. Desmarque para parar de enviar aquele tipo.</p>
      <div class="lista-push">${Object.entries(c.tipos).map(([k, r]) => `<label class="check"><input type="checkbox" data-pt="${k}" ${c.ligados[k] ? 'checked' : ''}> ${esc(r)}</label>`).join('')}</div>
      <div class="acoes">${pilula('Salvar', { id: 'pt-ok', cls: 'escura peq' })}<button class="pilula contorno peq" id="pt-meu">Ativar neste aparelho</button></div>`;
    $('#pt-ok', box).onclick = async () => {
      const ligados = Object.fromEntries($$('[data-pt]', box).map((i) => [i.dataset.pt, i.checked]));
      try { await chamar('config/push', { metodo: 'POST', corpo: { ligados } }); toast('Notificações salvas.', 'ok'); } catch (e) { tratarErro(e); }
    };
    $('#pt-meu', box).onclick = async () => { try { await ativarPush(chamar); toast('Ativado. Chegou um aviso de teste.', 'ok'); desenharCfgPush(); } catch (e) { toast(e.message, 'erro'); } };
  } catch (e) { box.innerHTML = '<p class="sub">Não consegui carregar as notificações.</p>'; }
}
// regras dos avisos (só administrador)
async function desenharCfgRegras() {
  const box = $('#cfg-regras'); if (!box) return;
  try {
    const r = await chamar('config/regras');
    const campo = (k, rot, suf) => `<div style="flex:0 0 11rem"><label>${rot}</label><div class="linha" style="gap:.4rem;align-items:center;flex-wrap:nowrap"><input type="number" min="0" step="${k === 'brinde_por_pessoa' ? '0.5' : '1'}" id="rg-${k}" value="${r[k]}" style="max-width:6rem"><span class="sub">${suf}</span></div></div>`;
    box.innerHTML = `<div class="topo-b"><h3>Avisos de pedido repetido e brinde</h3></div>
      <p class="sub">Quando o técnico pede de novo o mesmo item dentro do prazo, ele vê um aviso e o pedido chega com o selo <b>Pedido repetido</b>. Nada é bloqueado. Coloque <b>0</b> para desligar uma categoria. Amostra e peça contam no mesmo cliente.</p>
      <form id="f-rg"><div class="linha">${campo('ferramenta', 'Ferramenta', 'dias')}${campo('camiseta', 'Camiseta', 'dias')}${campo('epi', "EPI", 'dias')}${campo('amostra', 'Amostra', 'dias')}${campo('peca', 'Peça', 'dias')}</div>
      <div class="linha">${campo('brinde_por_pessoa', 'Brinde: aviso acima de', 'por pessoa')}</div>
      <div class="acoes">${pilula('Salvar regras', { tipo: 'submit', cls: 'escura peq' })}</div></form>`;
    $('#f-rg', box).onsubmit = async (e) => {
      e.preventDefault();
      const corpo = Object.fromEntries(Object.keys(r).map((k) => [k, $('#rg-' + k, box).value]));
      try { const x = await chamar('config/regras', { metodo: 'POST', corpo }); REGRAS = x.regras; toast('Regras dos avisos salvas.', 'ok'); desenharCfgRegras(); } catch (er) { tratarErro(er); }
    };
  } catch (e) { box.innerHTML = '<p class="sub">Não consegui carregar as regras dos avisos.</p>'; }
}
async function exportar() {
  try {
    const r = await fetch('/api/exportar', { headers: { authorization: 'Bearer ' + token } });
    if (!r.ok) throw Object.assign(new Error('Não foi possível exportar.'), { status: r.status });
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `solicitacoes_${hojeISO()}.xlsx` });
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
  if (emAdm()) {
    app.innerHTML = `${cab(true)}
  <section class="shell secao" style="padding-top:3rem">
    <span class="sobr borda" data-r>Só administradores</span><h1 class="h2 rev" style="margin-top:1rem">${linhas(['Administração'], 100)}</h1>
    <nav class="adm-abas" data-r style="--d:200ms">${ABAS_ADM.map(([id, rot]) => `<button data-adm="${id}" ${id === abaAtual ? 'aria-current="page"' : ''}>${esc(rot)}${id === 'adm-logins' && contAdmin.logins_pend ? `<span class="cont">${contAdmin.logins_pend}</span>` : ''}</button>`).join('')}</nav>
    <div class="cab-secao adm-sub"><div><h2 class="adm-tit">${esc(titulo)}</h2>${sub ? `<p class="sub" style="margin-top:.4rem;max-width:52rem">${sub}</p>` : ''}</div>
      <div class="acoes" style="margin-top:0">${extra}</div></div>
    ${corpo}
  </section>${rodape()}`;
    ligar(); ligarRodape(); $$('[data-adm]', app).forEach((b) => (b.onclick = () => irPara(b.dataset.adm)));
    const at = $('.adm-abas [aria-current]', app); if (at) at.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return window.scrollTo(0, 0);
  }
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
    `${pilula('Aplicar lista de senhas', { id: 'aplicar-senhas', cls: 'escura' })}<button class="pilula contorno" id="base-cli">Base de clientes</button><button class="pilula contorno" id="importar">Importar lista</button><button class="pilula contorno" id="add">${ICONES.mais} Adicionar um</button>`,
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
  $('#add').onclick = () => editarTecnico(null);
  $('#bt').oninput = desenharTecnicos;
  $('#f-reg-tec').onchange = (e) => { filtroRegTec = e.target.value; desenharTecnicos(); };
  try {
    tecs = await chamar('tecnicos');
    if (!equipePlan) equipePlan = (await (await fetch('/data/tecnicos_spini.json')).json()).equipe || [];
    desenharTecnicos();
  } catch (e) { tratarErro(e); }
}
async function recarregarTecnicos() { if (abaAtual === 'adm-logins') return telaAdmLogins(); tecs = await chamar('tecnicos'); desenharTecnicos(); }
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
    ${!novo ? `<div style="max-width:22rem"><label>Usuário de login do app <span class="sub">(Painel Start)</span></label><input type="text" id="t-us" value="${esc(t.usuario || '')}" placeholder="Ex.: charliton.gomes" autocapitalize="none" spellcheck="false">
      <p class="sub" style="font-size:.82rem;margin-top:.3rem">Com Monitorados: o mesmo usuário do Monitorados (normalmente liga sozinho no primeiro login). Sem Monitorados: crie um, por exemplo <b>nome.sobrenome</b>. O técnico entra no app com esse usuário e a senha das Solicitações.</p></div>` : ''}
    ${!novo && papel() === 'admin' ? `<label class="check"><input type="checkbox" id="t-sup" ${t.eh_supervisor ? 'checked' : ''}> <span><b>Supervisor dos técnicos</b> · com o mesmo login de técnico, abre o painel do supervisor (confere os adiantamentos da equipe). O adiantamento dele vai direto para o Neidson.</span></label>` : ''}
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
      } else { await chamar('tecnicos/' + t.id, { metodo: 'POST', corpo: { ...d, ativo: $('#t-at').checked, ...($('#t-sup') ? { eh_supervisor: $('#t-sup').checked } : {}), ...($('#t-us') ? { usuario: $('#t-us').value } : {}) } }); fecharModal(); toast('Salvo!', 'ok'); }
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

// ---------- Administração (só administradores): abas com tudo o que só o administrador faz ----------
const ABAS_ADM = [['tecnicos', 'Técnicos e GMs'], ['usuarios', 'Usuários'], ['adm-logins', 'Logins do app'], ['adm-avisos', 'Avisos'], ['adm-planilhas', 'Planilhas e relatórios'], ['adm-clientes', 'Base de clientes'], ['adm-banco', 'Banco de dados']];
const emAdm = () => ehAdmin() && ABAS_ADM.some((a) => a[0] === abaAtual);
const tamTxt = (b) => (b == null ? '—' : !b ? '0 KB' : b >= 1024 * 1024 ? (b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const chaveLigaHTML = (id, ligado) => `<button type="button" class="chave-liga ${ligado ? 'on' : ''}" id="${id}" role="switch" aria-checked="${ligado}"><span></span></button>`;

// situação de cada técnico no login pelo app Painel Start
function situacaoLogin(t) {
  if (!t.ativo) return ['inativo', 'Inativo (não entra)', 'cz'];
  if (!t.usuario && t.papel === 'GM') return ['gm', 'GM: entra pelas Solicitações', 'cz'];
  if (!t.usuario) return ['pend', 'Falta o usuário de login', 'am'];
  if (t.app_via === 'mon') return ['ok', 'Entra nos 3 sistemas', 'ok'];
  if (t.app_via === 'sol') return ['sol', 'Só nas Solicitações', 'az'];
  return ['nunca', 'Ainda não entrou pelo app', 'cz'];
}
let filtroLog = '';
async function telaAdmLogins() {
  paginaInterna('', 'Conferir logins do app', 'Quem consegue entrar pelo Painel Start e o que falta em cada cadastro. Quem tem Monitorados fica ligado sozinho no primeiro login; quem não tem precisa do "Usuário de login do app" preenchido e da senha das Solicitações.', '',
    `<div class="adm-nums" id="lg-nums"></div><div class="chips" id="lg-filtros" style="margin:1.25rem 0 1rem"></div>
    <div class="cartao-tab tabela-wrap"><table><thead><tr><th>Técnico</th><th>Usuário de login</th><th>Senha Solicitações</th><th>Último login pelo app</th><th>Situação</th><th></th></tr></thead><tbody id="lg-tb"><tr><td colspan="6" class="sub">Carregando…</td></tr></tbody></table></div>`);
  try { tecs = await chamar('tecnicos'); } catch (e) { return tratarErro(e); }
  const L = tecs.map((t) => ({ t, s: situacaoLogin(t) }));
  const n = (k) => L.filter((x) => x.s[0] === k).length;
  contAdmin.logins_pend = n('pend');
  $('#lg-nums').innerHTML = [['ok', 'Entram nos 3 sistemas'], ['sol', 'Só nas Solicitações'], ['pend', 'Falta o usuário de login'], ['nunca', 'Ainda não entraram']]
    .map(([k, r]) => `<div class="${k === 'pend' && n(k) ? 'am' : ''}"><b>${n(k)}</b><span>${r}</span></div>`).join('');
  const FL = [['', 'Ativos'], ['pend', 'Com pendência'], ['sol', 'Só Solicitações'], ['nunca', 'Nunca entraram'], ['inativo', 'Inativos']];
  const desenhar = () => {
    $('#lg-filtros').innerHTML = FL.map(([k, r]) => `<button class="chip ${filtroLog === k ? 'ativo' : ''}" data-f="${k}">${r} <span class="n">${k ? n(k) : L.filter((x) => x.t.ativo).length}</span></button>`).join('');
    $$('#lg-filtros [data-f]').forEach((b) => (b.onclick = () => { filtroLog = b.dataset.f; desenhar(); }));
    const lista = L.filter((x) => (filtroLog ? x.s[0] === filtroLog : x.t.ativo)).sort((a, b) => (a.s[0] === 'pend' ? -1 : 0) - (b.s[0] === 'pend' ? -1 : 0) || a.t.nome.localeCompare(b.t.nome));
    $('#lg-tb').innerHTML = lista.map(({ t, s }) => `<tr><td><b>${esc(t.nome)}</b><div class="sub">${[t.papel || 'Técnico', t.cod].filter(Boolean).map(esc).join(' · ')}</div></td>
      <td>${t.usuario ? `<span class="mono">${esc(t.usuario)}</span>` : '<span class="sub">—</span>'}</td>
      <td>${t.tem_pin ? '<span class="ok-tx">✓ tem</span>' : '<span class="sub">sem senha</span>'}</td>
      <td>${t.app_login_em ? fmtDataHora(t.app_login_em) : '<span class="sub">nunca</span>'}</td>
      <td><span class="st-lg ${s[2]}">${s[1]}</span></td>
      <td class="num"><button class="pilula contorno peq" data-ed="${t.id}">${s[0] === 'pend' ? 'Preencher' : 'Editar'}</button></td></tr>`).join('') || '<tr><td colspan="6" class="sub">Ninguém neste filtro.</td></tr>';
    $$('#lg-tb [data-ed]').forEach((b) => (b.onclick = () => editarTecnico(tecs.find((t) => t.id === +b.dataset.ed))));
  };
  desenhar();
}

function telaAdmAvisos() {
  paginaInterna('', 'Avisos', 'E-mails e notificações que o site manda, e as regras de aviso de pedido repetido e brinde.', '',
    `<div class="bloco" id="cfg-email"><div class="topo-b"><h3>Avisos por e-mail</h3></div><p class="sub">Carregando…</p></div>
    <div class="bloco" id="cfg-push"><div class="topo-b"><h3>Notificações no celular</h3></div><p class="sub">Carregando…</p></div>
    <div class="bloco" id="cfg-regras"><div class="topo-b"><h3>Avisos de pedido repetido e brinde</h3></div><p class="sub">Carregando…</p></div>`);
  desenharCfgEmail(); desenharCfgRegras(); desenharCfgPush();
}

function telaAdmPlanilhas() {
  const hoje = new Date(Date.now() - 3 * 3600e3), dow = (hoje.getUTCDay() + 6) % 7;
  const seg = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate() - dow)).toISOString().slice(0, 10);
  const semanas = Array.from({ length: 10 }, (_, i) => somaDiasISO(seg, 7 - i * 7)); // próxima semana e as 9 anteriores
  paginaInterna('', 'Planilhas e relatórios', 'Arquivos para baixar e mandar para quem precisar.', '',
    `<div class="adm-lista">
      <div class="adm-lin"><div class="tx"><b>Planilha de todos os pedidos</b><p>Excel (.xlsx), um item por linha, com situação, técnico, cliente e produto.</p></div>${pilula('Baixar planilha', { id: 'pl-xlsx', cls: 'escura' })}</div>
      <div class="adm-lin"><div class="tx"><b>Adiantamentos da semana (PDF)</b><p>Resumo da semana para a diretoria: valores pedidos e aprovados de cada técnico, com a logo da Start. Abre pronto para salvar em PDF.</p></div>
        <select id="pl-sem" style="width:auto;border-radius:9999px">${semanas.map((x, i) => `<option value="${x}" ${i === 0 ? 'selected' : ''}>Semana de ${diaMes(x)} a ${diaMes(somaDiasISO(x, 4))}</option>`).join('')}</select>
        ${pilula('Gerar PDF', { id: 'pl-pdf', cls: 'escura' })}</div>
    </div>`);
  $('#pl-xlsx').onclick = exportar;
  $('#pl-pdf').onclick = () => pdfAdiantamentos($('#pl-sem').value);
}
// relatório semanal dos adiantamentos: abre uma página pronta para imprimir / "Salvar como PDF"
async function pdfAdiantamentos(semana) {
  const jan = window.open('', '_blank');
  if (!jan) return toast('O navegador bloqueou a janela. Libere os pop-ups deste site e tente de novo.', 'erro');
  jan.document.write('<p style="font-family:Arial;padding:2rem">Montando o relatório…</p>');
  let d; try { d = await chamar('adiant/semana?semana=' + semana); } catch (e) { jan.close(); return tratarErro(e); }
  const real = (v) => (v == null ? '—' : brl(v)), num = (v) => Number(v || 0);
  const linhas = d.linhas.slice().sort((a, b) => a.tecnico.nome.localeCompare(b.tecnico.nome));
  const st = (l) => (l.adiant ? l.adiant.status : 'falta');
  const conta = (k) => linhas.filter((l) => st(l) === k).length;
  const comAd = linhas.filter((l) => l.adiant && l.adiant.status !== 'nao_precisa');
  const aprov = comAd.filter((l) => l.adiant.status === 'aprovado');
  const soma = (ls, f) => ls.reduce((t, l) => t + num(f(l.adiant)), 0);
  const compAprov = (a) => (a.comps || []).filter((c) => c.status === 'aprovado').reduce((t, c) => t + num(c.dir_valor != null ? c.dir_valor : c.total), 0);
  const totAprov = aprov.reduce((t, l) => t + num(l.adiant.valor_final) + compAprov(l.adiant), 0);
  const cor = { aprovado: 'vd', recusado: 'vm', devolvido: 'vm', enviado: 'am', conferido: 'am', falta: 'cz', nao_precisa: 'cz' };
  const rotSt = (l) => { const a = l.adiant, k = st(l); if (k === 'aprovado' && a.total != null && Math.abs(num(a.valor_final) - num(a.total)) > 0.005) return 'Aprovado com ajuste'; return (ST_AD[k] || [k])[0]; };
  const corpo = linhas.map((l, i) => {
    const a = l.adiant, k = st(l), z = i % 2 ? ' class="z"' : '';
    const nome = `<td class="b">${esc(l.tecnico.nome)}</td>`;
    if (!a || k === 'nao_precisa') return `<tr${z}>${nome}<td>—</td><td colspan="8" class="cz">${k === 'nao_precisa' ? 'Não vai precisar nesta semana' + (a.nao_motivo ? ' · ' + esc(({ ferias: 'Férias', atestado: 'Atestado', folga: 'Folga', outro: 'Outro' })[a.nao_motivo] || a.nao_motivo) : '') + (a.nao_txt ? ' — ' + esc(a.nao_txt) : '') : 'Ainda não respondeu'}</td><td class="${cor[k]}">${esc(rotSt(l))}</td></tr>`;
    const comp = compAprov(a);
    return `<tr${z}>${nome}<td>${esc(['aprovado', 'recusado'].includes(k) && a.dir_por ? nomeCurto(a.dir_por).split(' ')[0] : '—')}</td>
      <td>${esc((a.cidades || []).join(', ')) || '—'}${a.rota && a.rota.alterada ? `<div class="alt">Rota alterada${a.rota.ordem_just ? ': ' + esc(a.rota.ordem_just) : ''}</div>` : ''}</td>
      <td class="r">${a.rota && a.rota.km ? Math.round(a.rota.km).toLocaleString('pt-BR') : '—'}</td><td class="r">${real(a.comb)}</td><td class="r">${real(a.alim)}</td><td class="r">${real(a.hotel)}</td><td class="r">${real(a.outros)}</td>
      <td class="r">${real(a.total)}</td><td class="r b">${k === 'aprovado' ? real(num(a.valor_final) + comp) : '—'}${comp ? `<div class="cz" style="font-weight:400">inclui complemento ${brl(comp)}</div>` : ''}</td><td class="${cor[k] || ''}">${esc(rotSt(l))}</td></tr>`;
  }).join('');
  const km = comAd.reduce((t, l) => t + num(l.adiant.rota && l.adiant.rota.km), 0);
  const agora = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ini = diaMes(semana), fim = diaMes(somaDiasISO(semana, 4)) + '/' + semana.slice(0, 4);
  jan.document.open();
  jan.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Adiantamentos Onfly - semana ${ini.replace('/', '-')} a ${fim.replace(/\//g, '-')}</title><style>
  @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{margin:0;font-family:Calibri,Arial,sans-serif;color:#0b1633;font-size:12px}
  .top{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #0b1633;padding-bottom:10px}.top h1{margin:0;font-size:21px}.top .s{color:#6b7690;font-size:12px;margin-top:3px}.top img{height:46px}
  .nums{display:flex;gap:8px;margin:14px 0}.n{flex:1;border:1px solid #dfe3ea;border-radius:9px;padding:8px 10px}.n b{font-size:17px;display:block}.n span{font-size:11px;color:#6b7690}
  table{width:100%;border-collapse:collapse}th{background:#0b1633;color:#fff;text-align:left;padding:6px 7px;font-size:11.5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}td{border:1px solid #dfe3ea;padding:5px 7px;vertical-align:top}
  tr.z td{background:#f4f6fa;-webkit-print-color-adjust:exact;print-color-adjust:exact}tr{page-break-inside:avoid}thead{display:table-header-group}.r{text-align:right;white-space:nowrap}.b{font-weight:700}
  .vd{color:#17803d}.am{color:#9a6b00}.vm{color:#b3261e}.cz{color:#6b7690}.alt{color:#b3261e;font-size:10.5px;font-weight:700}
  .tot td{font-weight:700;background:#fff7e0;border-top:2px solid #0b1633;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .rod{margin-top:10px;font-size:10.5px;color:#6b7690}@media screen{body{max-width:1240px;margin:24px auto;padding:0 24px 80px}}.barra{position:fixed;bottom:18px;right:18px;font-family:Arial}.barra button{font-size:14px;padding:10px 18px;border-radius:99px;border:0;background:#0b1633;box-shadow:0 6px 20px rgba(0,0,0,.25);color:#fff;cursor:pointer}
  @media print{.barra{display:none}}</style></head><body>
  <div class="barra"><button onclick="print()">Salvar em PDF / imprimir</button></div>
  <div class="top"><div><h1>Adiantamentos Onfly · semana de ${ini} a ${fim}</h1><div class="s">Resumo para a diretoria · gerado em ${agora}</div></div><img src="${location.origin}/img/logo-start.png" alt="Start Química"></div>
  <div class="nums"><div class="n"><b>${linhas.length}</b><span>técnicos na semana</span></div><div class="n"><b class="vd">${conta('aprovado')}</b><span>aprovados</span></div>
    <div class="n"><b class="am">${conta('enviado') + conta('conferido')}</b><span>esperando aprovação</span></div><div class="n"><b>${conta('nao_precisa')}</b><span>não vão precisar</span></div>
    <div class="n"><b>${conta('falta')}</b><span>ainda não responderam</span></div><div class="n"><b>${brl(totAprov)}</b><span>total aprovado</span></div><div class="n"><b>${brl(soma(aprov, (a) => a.comb))}</b><span>combustível aprovado (pedido)</span></div></div>
  <table><thead><tr><th>Técnico</th><th>Aprovado por</th><th>Cidades da semana</th><th class="r">Km</th><th class="r">Combustível</th><th class="r">Alimentação</th><th class="r">Hotel</th><th class="r">Outros</th><th class="r">Pedido</th><th class="r">Aprovado</th><th>Situação</th></tr></thead>
  <tbody>${corpo}<tr class="tot"><td colspan="3">Total da semana (${comAd.length} com pedido)</td><td class="r">${Math.round(km).toLocaleString('pt-BR')}</td><td class="r">${brl(soma(comAd, (a) => a.comb))}</td><td class="r">${brl(soma(comAd, (a) => a.alim))}</td><td class="r">${brl(soma(comAd, (a) => a.hotel))}</td><td class="r">${brl(soma(comAd, (a) => a.outros))}</td><td class="r">${brl(soma(comAd, (a) => a.total))}</td><td class="r">${brl(totAprov)}</td><td></td></tr></tbody></table>
  <div class="rod">Combustível sugerido = km ÷ ${d.km_por_litro || 9} km/L × preço do litro + 15%. "Aprovado" é o valor final (com ajuste do supervisor ou do Neidson, quando houve) mais os complementos aprovados.</div>
  <script>document.querySelector('img').addEventListener('load',()=>setTimeout(()=>print(),300));<\/script></body></html>`);
  jan.document.close();
}

async function telaAdmClientes() {
  paginaInterna('', 'Base de clientes', 'Quando o técnico digita o código ou o nome do cliente, o site sugere a partir desta base. Atualize com a planilha de parceiros exportada do Sankhya.',
    pilula('Atualizar base', { id: 'cl-atu', cls: 'escura' }), '<div class="adm-nums" id="cl-nums"><div><b>…</b><span>Carregando</span></div></div>');
  $('#cl-atu').onclick = baseClientes;
  try {
    const c = await chamar('clientes/info');
    $('#cl-nums').innerHTML = `<div><b>${Number(c.qtd || 0).toLocaleString('pt-BR')}</b><span>clientes na base</span></div><div><b>${c.em ? fmtDataHora(c.em) : '—'}</b><span>última atualização</span></div><div><b>${Number(c.extra || 0).toLocaleString('pt-BR')}</b><span>clientes novos cadastrados pelos técnicos</span></div>`;
  } catch (e) { tratarErro(e); }
}

async function telaAdmBanco() {
  paginaInterna('', 'Banco de dados', 'Espaço usado no banco do site (plano grátis do Cloudflare: até 500 MB por banco) e a limpeza automática dos PDFs.', '', '<div class="adm-g" id="bd"><p class="sub">Carregando…</p></div>');
  let d; try { d = await chamar('admin/banco'); } catch (e) { return tratarErro(e); }
  const usado = d.tamanho, pct = (b) => (usado ? Math.max(0.6, (b / d.limite) * 100) : 0);
  const outros = usado ? Math.max(0, usado - d.pdfs.bytes) : null;
  const u = d.limpeza.ultima;
  $('#bd').innerHTML = `<div class="bloco adm-box"><span class="sobr">Espaço usado</span>
      <div class="adm-big">${usado ? tamTxt(usado) : '—'} <small>de 500 MB</small></div>
      <div class="adm-barra">${usado ? `<i style="width:${pct(d.pdfs.bytes)}%;background:var(--amarelo)"></i><i style="width:${pct(outros)}%;background:#7fa2e8"></i>` : ''}</div>
      <div class="adm-leg"><span style="--c:var(--amarelo)">PDFs de espelho e modelo: ${tamTxt(d.pdfs.bytes)}</span><span style="--c:#7fa2e8">Pedidos e cadastros: ${tamTxt(outros)}</span>${usado ? `<span style="--c:#e3e2df">Livre: ${tamTxt(d.limite - usado)} (${Math.round((1 - usado / d.limite) * 100)}%)</span>` : ''}</div>
      <div class="adm-tab"><div><span>Pedidos guardados</span><b>${d.pedidos.toLocaleString('pt-BR')}</b></div><div><span>PDFs guardados</span><b>${d.pdfs.n.toLocaleString('pt-BR')}</b></div>
        <div><span>PDFs já removidos pela limpeza</span><b>${d.removidos.n.toLocaleString('pt-BR')} · ${tamTxt(d.removidos.bytes)}</b></div><div><span>Técnicos e GMs cadastrados</span><b>${d.tecnicos.toLocaleString('pt-BR')}</b></div></div>
      ${usado ? '' : '<p class="sub" style="margin-top:.75rem">O tamanho total aparece quando o site está no Cloudflare.</p>'}</div>
    <div class="bloco adm-box"><span class="sobr">Limpeza dos PDFs</span>
      <div class="adm-tab"><div><span>Limpeza automática</span>${chaveLigaHTML('bd-lig', d.limpeza.ativo)}</div>
        <div><span>Apaga o PDF de pedidos encerrados há mais de</span><b>${d.limpeza.dias} dias</b></div>
        <div><span>Última limpeza</span><b>${u ? `${fmtDataHora(u.quando)} · ${u.n} PDF${u.n === 1 ? '' : 's'} · ${tamTxt(u.bytes)}` : 'ainda não rodou'}</b></div>
        <div><span>Prontos para sair agora</span><b>${d.limpeza.prontos.n} PDF${d.limpeza.prontos.n === 1 ? '' : 's'} · ${tamTxt(d.limpeza.prontos.b)}</b></div>
        <div><span>Quando roda</span><b>${d.limpeza.ativo ? 'uma vez por dia, sozinha' : 'desligada'}</b></div></div>
      <p class="sub" style="margin-top:.9rem">Encerrado = entregue, recusado ou cancelado. O pedido continua com itens, datas, histórico e os números lidos do espelho; só o arquivo do PDF sai. O espaço liberado é reaproveitado pelos próximos PDFs.</p>
      <div class="acoes">${d.limpeza.prontos.n ? pilula('Limpar agora', { id: 'bd-agora', cls: 'contorno' }) : ''}</div></div>
    <div class="bloco adm-box adm-backup"><div><span class="sobr">Backup</span><h3 class="adm-tit" style="font-size:1.2rem;margin-top:.5rem">Baixar backup do banco</h3>
      <p class="sub" style="margin-top:.3rem">Um Excel com uma aba por tabela: pedidos, itens, histórico, técnicos, usuários, adiantamentos, estoque e clientes. Não leva senhas nem o arquivo dos PDFs. Guarde num lugar seguro, porque tem dados dos clientes. Sugestão: baixar toda semana.</p></div>
      ${pilula('Baixar backup', { id: 'bd-backup', cls: 'escura' })}</div>`;
  $('#bd-lig').onclick = async () => {
    const novo = !d.limpeza.ativo;
    if (!(await confirmar(novo ? 'Ligar a limpeza automática? Uma vez por dia, o PDF dos pedidos encerrados há mais de 12 dias é apagado. O pedido continua.' : 'Desligar a limpeza automática? Os PDFs ficam guardados até ligar de novo, e o banco vai crescendo.', { titulo: novo ? 'Ligar limpeza' : 'Desligar limpeza', ok: novo ? 'Ligar' : 'Desligar' }))) return;
    try { await chamar('admin/limpeza', { metodo: 'POST', corpo: { ativo: novo } }); toast(novo ? 'Limpeza ligada.' : 'Limpeza desligada.', 'ok'); telaAdmBanco(); } catch (e) { tratarErro(e); }
  };
  $('#bd-backup').onclick = async () => {
    const b = $('#bd-backup'); b.disabled = true; toast('Montando o backup…');
    try {
      const r = await fetch('/api/admin/backup', { headers: { authorization: 'Bearer ' + token } });
      if (!r.ok) throw Object.assign(new Error('Não foi possível gerar o backup.'), { status: r.status });
      const nome = (/filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '') || [])[1] || 'backup_solicitacoes.xlsx';
      const url = URL.createObjectURL(await r.blob()), a = Object.assign(document.createElement('a'), { href: url, download: nome });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Backup baixado.', 'ok');
    } catch (e) { tratarErro(e); }
    b.disabled = false;
  };
  const ag = $('#bd-agora');
  if (ag) ag.onclick = async () => {
    if (!(await confirmar(`Apagar agora o PDF de <b>${d.limpeza.prontos.n}</b> pedido(s) encerrado(s) há mais de 12 dias (${tamTxt(d.limpeza.prontos.b)})? Os pedidos continuam, mas esses PDFs não poderão mais ser abertos. Não dá para desfazer.`, { titulo: 'Limpar PDFs agora', ok: 'Apagar os PDFs', perigo: true }))) return;
    try { const r = await chamar('admin/limpeza/agora', { metodo: 'POST' }); toast(`${r.n} PDF(s) removido(s).`, 'ok'); telaAdmBanco(); } catch (e) { tratarErro(e); }
  };
}

async function telaUsuarios() {
  paginaInterna('Acessos', 'Usuários', 'Equipe Institucional e administradores. A diretoria (Spini e Neidson) entra com o próprio login e senha do Monitorados.', '',
    `<div class="bloco"><div class="topo-b"><h3>Novo usuário</h3></div>
    <form id="f-u"><div class="linha"><div><label>Nome</label><input type="text" id="u-nome" required placeholder="Ex.: José Nelson"></div>
      <div><label>Login</label><input type="text" id="u-login" required autocapitalize="none" placeholder="ex.: jose.nelson"></div></div>
    <div class="linha"><div><label>Papel</label><select id="u-papel"><option value="equipe">Equipe Institucional</option><option value="admin">Administrador</option></select></div>

      <div><label>Senha inicial (mín. 6)</label><div class="campo-senha"><input type="password" id="u-senha" required minlength="6" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false"><button type="button" class="mostrar">Mostrar</button></div></div></div>
    <div class="acoes">${pilula('Criar usuário', { tipo: 'submit' })}</div></form></div>
    <div class="cartao-tab tabela-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Papel</th><th></th></tr></thead><tbody id="tu"></tbody></table></div>`);
  // supervisor: escolhe o login de técnico dele (o adiantamento dele vai direto para o Neidson)
  $('#u-papel').addEventListener('change', async () => {
    const sel = $('#u-papel'), box = $('#u-tec-box');
    if (sel.value !== 'supervisor') { if (box) box.remove(); return; }
    if (box) return;
    let lista = []; try { lista = await chamar('tecnicos-login'); } catch (e) { /* segue sem a lista */ }
    sel.closest('.linha').insertAdjacentHTML('afterend', `<div id="u-tec-box"><label>Login de técnico do supervisor (opcional)</label><select id="u-tec"><option value="">Ele não pede adiantamento</option>${lista.filter((t) => t.papel !== 'GM').map((t) => `<option value="${t.id}">${esc(t.nome)}</option>`).join('')}</select>
      <p class="sub" style="margin-top:.35rem">O adiantamento que ele pedir pelo login de técnico vai direto para o Neidson, sem passar pela conferência.</p></div>`);
  });
  ligarMostrarSenha($('#f-u'));
  $('#f-u').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await chamar('usuarios', { metodo: 'POST', corpo: { nome: $('#u-nome').value, login: $('#u-login').value, papel: $('#u-papel').value, senha: $('#u-senha').value, tecnico_id: $('#u-tec') ? $('#u-tec').value : '' } });
      toast('Usuário criado!', 'ok'); telaUsuarios();
    } catch (er) { tratarErro(er); }
  };
  try {
    const us = await chamar('usuarios');
    const souSupremo = !!(us.find((u) => u.id === eu.id) || {}).supremo;
    if (!souSupremo) { const op = $('#u-papel option[value="admin"]'); if (op) op.remove(); } // só o administrador principal cria administradores
    const apagado = (u) => (u.ativo ? '' : ' style="opacity:.5"');
    const NOMES_PAPEL = { admin: 'Administrador', equipe: 'Equipe Institucional', supervisor: 'Supervisor dos técnicos', visao: 'Visão Geral (antigo)', diretor: 'Diretor (login antigo)' };
    // quem pode trocar o cargo: ninguém mexe no principal nem no próprio; cargo de adm (dar ou tirar) só o principal
    const cargoHTML = (u) => {
      const rot = NOMES_PAPEL[u.papel] + (u.supremo ? ' · principal' : '');
      const vinc = u.tecnicos_supervisor && u.tecnicos_supervisor.length ? `<div class="sub" style="font-size:.75rem">Técnico: ${u.tecnicos_supervisor.map((t) => esc(t.nome)).join(', ')}</div>` : '';
      if (u.supremo || u.id === eu.id || (u.papel === 'admin' && !souSupremo) || u.papel === 'diretor' || u.papel === 'visao') return `<span${apagado(u)}>${rot}${u.ativo ? '' : ' · inativo'}</span>`;
      const ops = souSupremo ? ['equipe', 'admin'] : ['equipe'];
      return `<select class="sel-cargo" data-cargo="${u.id}" data-nome="${esc(u.nome)}" data-atual="${u.papel}" aria-label="Cargo de ${esc(u.nome)}">${ops.map((k) => `<option value="${k}" ${k === u.papel ? 'selected' : ''}>${NOMES_PAPEL[k]}</option>`).join('')}</select>${u.ativo ? '' : ' <span class="sub">· inativo</span>'}${vinc}`;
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
  try { eu = (await chamar('me')).usuario; if (eu.t !== 'usr' && eu.t !== 'sup') throw Object.assign(new Error(''), { status: 401 }); guardar('tok_painel_user', eu); }
  catch { return sair(); }
  if (!(eu.papel === 'diretor' && !eu.quem)) ligarApp(chamar, eu.quem || eu.nome);
  const irQ = new URLSearchParams(location.search).get('ir'); // tocou numa notificação
  const baixarQ = new URLSearchParams(location.search).get('baixar');
  if (irQ) history.replaceState(null, '', '/painel.html');
  await irPara(irQ === 'adiant' ? 'adiant' : abaInicial());
  if (irQ === 'adiant' && baixarQ === 'planilha') setTimeout(oferecerPlanilhaAdiant, 600);
  const idQ = +new URLSearchParams(location.search).get('id') || 0; // aviso de pedido: abre o pedido
  if (irQ === 'pedido' && idQ) setTimeout(() => abrirDetalhe(idQ), 400);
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
// senha única da diretoria (aba fixa no login): os administradores definem e trocam
async function desenharCfgVisao() {
  const box = $('#cfg-visao'); if (!box) return;
  try {
    const c = await chamar('config/visao');
    box.innerHTML = `<div class="topo-b"><h3>Senha da diretoria</h3></div>
      <p class="sub">Uma senha só para o Spini e o Neidson entrarem pela aba <b>Diretoria</b> da tela de entrada. Depois de entrar, eles escolhem quem está acessando, e as aprovações saem com o nome escolhido.</p>
      <p class="sub" style="margin-top:.4rem">${c.definida ? `Senha definida em ${fmtDataHora(c.em)}. Ao trocar, quem estiver dentro com a senha antiga sai.` : '<b class="urgente">Ainda sem senha: os diretores não conseguem entrar.</b>'}</p>
      <form id="f-vg" class="linha" style="align-items:flex-end;margin-top:.6rem"><div><label>${c.definida ? 'Nova senha' : 'Senha'} (mín. 6)</label><div class="campo-senha"><input type="password" id="vg-senha" minlength="6" required autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false"><button type="button" class="mostrar">Mostrar</button></div></div>
        <div style="flex:0 0 auto">${pilula(c.definida ? 'Trocar senha' : 'Definir senha', { tipo: 'submit', cls: 'escura peq' })}</div></form>`;
    ligarMostrarSenha(box);
    $('#f-vg', box).onsubmit = async (e) => {
      e.preventDefault();
      if (c.definida && !(await confirmar('Trocar a senha da diretoria? O Spini e o Neidson vão precisar da senha nova para entrar.', { titulo: 'Trocar senha da diretoria', ok: 'Trocar' }))) return;
      try { await chamar('config/visao', { metodo: 'POST', corpo: { senha: $('#vg-senha', box).value } }); toast('Senha da diretoria salva.', 'ok'); desenharCfgVisao(); } catch (er) { tratarErro(er); }
    };
  } catch (e) { box.innerHTML = '<p class="sub">Não consegui carregar a senha da diretoria.</p>'; }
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

// ================= estoque da sala =================
const norm = (x) => String(x == null ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const CAT_EST = { amostra: 'Amostras', peca: 'Peças', banner: 'Banners', adesivo: 'Adesivos', camiseta: 'Camisetas' };
const ROT_MOV = { entrada: 'Entrada', reserva: 'Reserva', liberacao: 'Liberação', baixa: 'Baixa', ajuste: 'Ajuste' };
const nomeEst = (e) => `${esc(e.nome)}${e.embalagem && !String(e.nome).toUpperCase().includes(String(e.embalagem).toUpperCase()) ? ` <span class="sub">· ${esc(e.embalagem)}</span>` : ''}`;
const dispDe = (e) => Math.max(0, e.qtd_sala - e.reservado);
const abaixoMin = (e) => e.ativo && e.minimo != null && dispDe(e) < e.minimo;
const SINAL = { entrada: '+', liberacao: '+', baixa: '−', reserva: '' };
function qtdMov(m) {
  if (m.tipo === 'ajuste') return `${m.qtd > 0 ? '+' : '−'}${Math.abs(m.qtd)}`;
  return `${SINAL[m.tipo] || ''}${m.qtd}`;
}
let estoque = [], filtroEst = '', buscaEst = '';
async function telaEstoque() {
  paginaInterna('Sala', 'Estoque da Sala', 'Amostras, peças, banners, adesivos e camisetas que saem no Folder. Pedido aprovado reserva, "Liberar para carregamento" dá baixa e recusado ou cancelado devolve. <b>Disponível = na sala − reservado.</b>',
    `${pilula('Registrar entrada', { id: 'est-entrada', cls: 'escura' })}<button class="pilula contorno" id="est-ajuste">Ajuste de inventário</button><button class="pilula contorno" id="est-kit">Retirar kit</button><button class="pilula contorno" id="est-importar">Importar planilha</button><button class="pilula contorno" id="est-novo">${ICONES.mais} Novo item</button>`,
    `<div class="est-resumo" id="est-resumo"></div>
    <div class="chips" id="est-filtros" style="margin:1.5rem 0 1rem"></div>
    <input type="search" id="est-busca" placeholder="Buscar por nome, código ou tamanho…" style="border-radius:9999px;max-width:28rem;margin-bottom:1rem" value="${esc(buscaEst)}">
    <div class="cartao-tab est-tab"><table><thead><tr><th>Item</th><th>Tipo</th><th class="num">Na sala</th><th class="num">Reservado</th><th class="num">Disponível</th><th>Última movimentação</th></tr></thead><tbody id="est-tb"><tr><td colspan="6" class="sub">Carregando…</td></tr></tbody></table></div>`);
  { const cb = $('.cab.fixo'), tb = $('.est-tab'); if (cb && tb) tb.style.setProperty('--topo-fixo', cb.offsetHeight + 'px'); } // colunas presas logo abaixo do menu
  $('#est-entrada').onclick = () => formMovEstoque('entrada');
  $('#est-ajuste').onclick = () => formMovEstoque('ajuste');
  $('#est-kit').onclick = formRetirarKit;
  $('#est-importar').onclick = importarEstoque;
  $('#est-novo').onclick = () => editarItemEstoque(null);
  $('#est-busca').oninput = (e) => { buscaEst = e.target.value; desenharEstoque(); };
  medirCabecalho();
  await recarregarEstoque();
}
// altura do topo fixo do site: a linha de títulos das tabelas gruda logo abaixo dele
function medirCabecalho() {
  const c = $('.cab.fixo');
  document.documentElement.style.setProperty('--cab-h', (c ? c.getBoundingClientRect().height : 0) + 'px');
}
window.addEventListener('resize', () => { if (abaAtual === 'estoque') medirCabecalho(); });
async function recarregarEstoque() {
  try { estoque = await chamar('estoque'); if ($('#est-tb')) desenharEstoque(); } catch (e) { tratarErro(e); }
}
function desenharEstoque() {
  const ativos = estoque.filter((e) => e.ativo);
  const grupos = [['', 'Todos', () => true], ...Object.entries(CAT_EST).map(([k, r]) => [k, r, (e) => e.categoria === k]), ['__min', 'Abaixo do mínimo', abaixoMin], ['__inat', 'Inativos', (e) => !e.ativo]];
  const base = (k) => (k === '__inat' ? estoque : ativos);
  $('#est-filtros').innerHTML = grupos.filter(([k, , f]) => !k || k.startsWith('__') ? (k === '' || base(k).some(f)) : true)
    .map(([k, r, f]) => `<button class="chip ${filtroEst === k ? 'ativo' : ''} ${k === '__min' ? 'chip-min' : ''}" data-k="${k}">${r}<span class="n">${base(k).filter(f).length}</span></button>`).join('');
  $$('#est-filtros .chip').forEach((b) => (b.onclick = () => { filtroEst = b.dataset.k; desenharEstoque(); }));
  const tot = (f) => ativos.reduce((a, e) => a + f(e), 0);
  const nMin = ativos.filter(abaixoMin).length, semDisp = ativos.filter((e) => !dispDe(e)).length;
  $('#est-resumo').innerHTML = `
    <div class="est-num"><span class="r">Na sala</span><b class="tab">${tot((e) => e.qtd_sala)}</b><span class="s">unidades em ${ativos.length} itens</span></div>
    <div class="est-num"><span class="r">Reservado</span><b class="tab">${tot((e) => e.reservado)}</b><span class="s">para pedidos aprovados</span></div>
    <div class="est-num"><span class="r">Disponível</span><b class="tab">${tot(dispDe)}</b><span class="s">${semDisp} ite${semDisp === 1 ? 'm' : 'ns'} zerado${semDisp === 1 ? '' : 's'}</span></div>
    <div class="est-num ${nMin ? 'alerta' : ''}"><span class="r">Abaixo do mínimo</span><b class="tab">${nMin}</b><span class="s">${nMin ? 'hora de repor' : 'tudo em dia'}</span></div>`;
  const g = grupos.find(([k]) => k === filtroEst) || grupos[0];
  const q = norm(buscaEst);
  const l = base(filtroEst).filter(g[2]).filter((e) => !q || norm([e.nome, e.embalagem, e.cod_produto].join(' ')).includes(q));
  $('#est-tb').innerHTML = l.length ? l.map((e) => {
    const d = dispDe(e), [ut, uo, us, uq] = (e.ult || '').split('¦');
    return `<tr data-est="${e.id}" class="${e.ativo ? '' : 'inativo'}">
      <td class="c-nome"><b>${nomeEst(e)}</b>${e.cod_produto ? `<div class="sub mono">Cód. ${e.cod_produto}</div>` : ''}${e.ativo ? '' : ' <span class="st st-cancelado">inativo</span>'}</td>
      <td class="c-tipo"><span class="tag-cat c-${e.categoria}">${CAT_ITEM[e.categoria]}</span></td>
      <td class="num c-n" data-rot="Na sala">${e.qtd_sala}</td>
      <td class="num c-n" data-rot="Reservado">${e.reservado || '<span class="sub">0</span>'}</td>
      <td class="num c-n c-disp" data-rot="Disponível"><span class="disp ${!d ? 'zero' : abaixoMin(e) ? 'baixo' : ''}">${d}</span>${abaixoMin(e) ? `<div class="min">mín. ${e.minimo}</div>` : ''}</td>
      <td class="c-ult">${ut ? `<span class="mov-tag m-${ut}">${ROT_MOV[ut]}</span> <span class="sub">${tempoDesde(uq)}${us ? ' · #' + us : ''}</span>` : '<span class="sub">—</span>'}</td></tr>`;
  }).join('') : `<tr><td colspan="6" class="sub" style="padding:1.5rem">${estoque.length ? 'Nada encontrado com esse filtro.' : 'Nenhum item ainda. Use "Importar planilha" para carregar a contagem da sala ou "Novo item".'}</td></tr>`;
  $$('[data-est]').forEach((tr) => (tr.onclick = () => abrirItemEstoque(+tr.dataset.est)));
}
// janela do item: números, reservas, quem espera FOB e o histórico
async function abrirItemEstoque(id) {
  try {
    const e = await chamar('estoque/' + id), d = dispDe(e);
    const c = abrirModal(e.nome + (e.embalagem && !e.nome.includes(String(e.embalagem).toUpperCase()) ? ' · ' + e.embalagem : ''), `
      <div class="est-cab"><span class="tag-cat c-${e.categoria}">${CAT_ITEM[e.categoria]}</span>${e.cod_produto ? `<span class="sub mono">Cód. ${e.cod_produto}</span>` : ''}${e.un_caixa ? `<span class="sub">Caixa FOB: ${e.un_caixa} un.</span>` : ''}${e.minimo != null ? `<span class="sub">Mínimo: ${e.minimo}</span>` : ''}${e.ativo ? '' : '<span class="st st-cancelado">inativo</span>'}</div>
      <div class="est-nums3"><div><span>Na sala</span><b class="tab">${e.qtd_sala}</b></div><div><span>Reservado</span><b class="tab">${e.reservado}</b></div><div class="${!d ? 'zero' : abaixoMin(e) ? 'baixo' : 'ok'}"><span>Disponível</span><b class="tab">${d}</b></div></div>
      <div class="acoes" style="margin-top:1rem">${pilula('Registrar entrada', { id: 'ie-ent', cls: 'escura peq' })}<button class="pilula contorno peq" id="ie-aj">Ajuste de inventário</button><button class="pilula clara peq" id="ie-ed">Editar item</button></div>
      ${e.reservas.length ? `<span class="rot-campo" style="margin-top:1.5rem">Reservado para</span><div class="est-peds">${e.reservas.map((r) => `<button class="est-ped" data-ped="${r.solicitacao_id}"><span class="tab">#${r.solicitacao_id}</span><span class="nm">${esc(r.tecnico_nome)}</span><b>${r.qtd} un.</b></button>`).join('')}</div>` : ''}
      ${e.aguardando.length ? `<span class="rot-campo" style="margin-top:1.5rem">Aguardando FOB</span><div class="est-peds">${e.aguardando.map((r) => `<button class="est-ped fob" data-ped="${r.solicitacao_id}"><span class="tab">#${r.solicitacao_id}</span><span class="nm">${esc(r.tecnico_nome)}</span><span class="tag-envio fob">${r.estoque === 'fob_pedido' ? 'FOB pedido' : 'Aguardando FOB'}</span><b>${r.qtd} un.</b></button>`).join('')}</div>` : ''}
      <span class="rot-campo" style="margin-top:1.5rem">Histórico</span>
      ${e.movs.length ? `<ul class="est-hist">${e.movs.map((m) => `<li><span class="mov-tag m-${m.tipo}">${ROT_MOV[m.tipo]}</span>
        <div class="corpo"><div><b class="tab q">${qtdMov(m)}</b>${m.tipo === 'reserva' || m.tipo === 'liberacao' ? '' : ` <span class="sub">→ ${m.saldo} na sala</span>`}${m.solicitacao_id ? ` · <button class="link-sub" data-ped="${m.solicitacao_id}">pedido #${m.solicitacao_id}</button>` : ''}${m.origem ? ` · ${esc(m.origem)}` : ''}</div>
        ${m.obs ? `<div class="obs">${esc(m.obs)}</div>` : ''}<div class="q2">${esc(m.quem || '')} · ${fmtDataHora(m.criado_em)}</div></div></li>`).join('')}</ul>` : '<p class="sub">Nenhuma movimentação ainda.</p>'}`, { sobr: 'Estoque da Sala' });
    $('#ie-ent', c).onclick = () => formMovEstoque('entrada', e.id);
    $('#ie-aj', c).onclick = () => formMovEstoque('ajuste', e.id);
    $('#ie-ed', c).onclick = () => editarItemEstoque(e);
    $$('[data-ped]', c).forEach((b) => (b.onclick = () => abrirDetalhe(+b.dataset.ped)));
  } catch (er) { tratarErro(er); }
}
// entrada (FOB, sobra de CX, outro) e ajuste de inventário
// catálogo do site (amostras e peças), para dar entrada num produto que ainda não está no estoque
let CATALOGO_EST = null;
async function catalogoEstoque() {
  if (CATALOGO_EST) return CATALOGO_EST;
  try {
    const [pr, pc] = await Promise.all([fetch('/data/produtos.json').then((r) => r.json()), fetch('/data/pecas.json').then((r) => r.json())]);
    CATALOGO_EST = [...pr.map((p) => ({ categoria: 'amostra', c: p.c, d: p.d })), ...pc.filter((p) => !p.sc).map((p) => ({ categoria: 'peca', c: p.c, d: p.d }))];
  } catch { CATALOGO_EST = []; }
  return CATALOGO_EST;
}
const nomeOpcaoEst = (e) => `${e.nome}${e.embalagem && !e.nome.includes(String(e.embalagem).toUpperCase()) ? ' · ' + e.embalagem : ''}${e.cod_produto ? ' · ' + e.cod_produto : ''}`;
// unidades por caixa: o padrão do item ou o número da embalagem no nome (6X500ML = 6)
const unCaixaDe = (nome, padrao) => padrao || (Number((String(nome).toUpperCase().match(/(\d+)\s*X\s*\d/) || [])[1]) || '');
async function formMovEstoque(tipo, itemId = null) {
  if (!estoque.length) { try { estoque = await chamar('estoque'); } catch (e) { return tratarErro(e); } }
  return tipo === 'entrada' ? formEntrada(itemId) : formAjuste(itemId);
}
// entrada de um ou vários itens, em caixas fechadas ou unidades soltas
async function formEntrada(itemId) {
  const cat = await catalogoEstoque();
  const noEstoque = new Set(estoque.filter((e) => e.ativo).map((e) => e.chave)); // item inativo volta a aparecer pelo catálogo e é reativado na entrada
  const opts = [...estoque.filter((e) => e.ativo).map((e) => `<option value="i:${e.id}">${esc(nomeOpcaoEst(e))} (${CAT_ITEM[e.categoria]})</option>`),
    ...cat.filter((p) => !noEstoque.has('p:' + p.c)).map((p) => `<option value="p:${p.categoria}:${p.c}">${esc(p.d)} · ${p.c} (${CAT_ITEM[p.categoria]} · novo no estoque)</option>`)].join('');
  const c = abrirModal('Registrar entrada', `<form id="f-ent">
    <p class="sub" style="margin-top:0">O que chegou na sala. Pode registrar vários itens de uma vez, em caixas fechadas ou em unidades. Produtos que ainda não estão no estoque aparecem como "novo no estoque" e são cadastrados na hora.</p>
    <span class="rot-campo" style="margin-top:.5rem">Origem</span><div class="chips" id="m-origem">${['FOB', 'Reprocesso', 'Sobra de CX', 'Outro'].map((o, i) => `<button type="button" class="chip ${i ? '' : 'ativo'}" data-o="${o}">${o}</button>`).join('')}</div>
    <div id="ent-linhas" class="ent-linhas"></div>
    <button type="button" class="pilula contorno peq" id="ent-mais" style="margin-top:.75rem">${ICONES.mais} Adicionar item</button>
    <label>Observação (opcional)</label><input type="text" id="m-obs" maxlength="300" placeholder="Ex.: caixas FOB que chegaram hoje">
    <div class="ent-total" id="ent-total"></div>
    <div class="acoes">${pilula('Registrar entrada', { tipo: 'submit', cls: 'escura' })}</div></form>`, { sobr: 'Estoque da Sala' });
  let origem = 'FOB', n = 0;
  $$('#m-origem .chip', c).forEach((b) => (b.onclick = () => { origem = b.dataset.o; $$('#m-origem .chip', c).forEach((x) => x.classList.toggle('ativo', x === b)); }));
  const achar = (v) => {
    if (!v) return null;
    if (v.startsWith('i:')) { const e = estoque.find((x) => x.id == v.slice(2)); return e && { nome: e.nome, un: e.un_caixa, e }; }
    const [, categoria, cod] = v.split(':'); const p = cat.find((x) => x.c == cod && x.categoria === categoria);
    return p && { nome: p.d, un: null, novo: { categoria, cod_produto: p.c, nome: p.d } };
  };
  const total = () => {
    let it = 0, un = 0;
    $$('.ent-linha', c).forEach((l) => { const q = qtdLinha(l); if (q) { it++; un += q; } });
    $('#ent-total', c).innerHTML = it ? `Total: <b>${it} ite${it === 1 ? 'm' : 'ns'}</b> · <b>${un} unidades</b> entrando na sala` : '';
  };
  const qtdLinha = (l) => (l.dataset.modo === 'cx' ? (parseInt($('.l-cx', l).value, 10) || 0) * (parseInt($('.l-unc', l).value, 10) || 0) : parseInt($('.l-un', l).value, 10) || 0);
  const linha = (pre) => {
    const id = ++n, l = document.createElement('div');
    l.className = 'ent-linha'; l.dataset.modo = 'cx';
    l.innerHTML = `<div class="l-topo"><select class="l-item"><option value="">Escolha o item</option>${opts}</select><button type="button" class="l-rem" title="Tirar esta linha">✕</button></div>
      <div class="l-info sub"></div>
      <div class="l-baixo"><div class="tabs-mini"><button type="button" class="ativo" data-m="cx">Caixas</button><button type="button" data-m="un">Unidades</button></div>
        <div class="l-cx-w"><input type="number" class="l-cx" min="1" max="999" inputmode="numeric" data-num="int" placeholder="Caixas"><span class="x">×</span><input type="number" class="l-unc" min="1" max="999" inputmode="numeric" data-num="int" placeholder="un./cx"><span class="l-res"></span></div>
        <div class="l-un-w oculto"><input type="number" class="l-un" min="1" max="99999" inputmode="numeric" data-num="int" placeholder="Unidades"></div></div>`;
    $('#ent-linhas', c).appendChild(l);
    const sel = $('.l-item', l);
    if (pre) sel.value = pre;
    const atualizar = () => {
      const a = achar(sel.value), e = a && a.e;
      $('.l-info', l).innerHTML = a ? (e ? `Hoje: <b>${e.qtd_sala}</b> na sala · ${e.reservado} reservado` : 'Novo no estoque: será cadastrado com esta entrada') : '';
      if (a && !$('.l-unc', l).value) $('.l-unc', l).value = unCaixaDe(a.nome, a.un);
      const q = qtdLinha(l);
      $('.l-res', l).innerHTML = l.dataset.modo === 'cx' && q ? `= <b>${q} un.</b>` : '';
      total();
    };
    sel.onchange = () => { $('.l-unc', l).value = ''; atualizar(); if (sel.value) (l.dataset.modo === 'cx' ? $('.l-cx', l) : $('.l-un', l)).focus(); };
    $$('input', l).forEach((x) => (x.oninput = atualizar));
    $$('.tabs-mini button', l).forEach((b) => (b.onclick = () => {
      l.dataset.modo = b.dataset.m; $$('.tabs-mini button', l).forEach((x) => x.classList.toggle('ativo', x === b));
      $('.l-cx-w', l).classList.toggle('oculto', b.dataset.m !== 'cx'); $('.l-un-w', l).classList.toggle('oculto', b.dataset.m === 'cx'); atualizar();
    }));
    $('.l-rem', l).onclick = () => { if ($$('.ent-linha', c).length > 1) { l.remove(); total(); } else toast('Precisa de pelo menos um item.', 'erro'); };
    escolhaComBusca(sel, { busca: 'Digite o nome ou o código…' });
    atualizar();
    return l;
  };
  linha(itemId ? 'i:' + itemId : '');
  $('#ent-mais', c).onclick = () => { const l = linha(''); $('.escolha-btn', l).click(); };
  $('#f-ent', c).onsubmit = async (ev) => {
    ev.preventDefault();
    const linhas = [];
    for (const l of $$('.ent-linha', c)) {
      const a = achar($('.l-item', l).value);
      if (!a) return toast('Escolha o item de todas as linhas (ou tire a linha vazia).', 'erro');
      const base = a.e ? { item_id: a.e.id } : a.novo;
      if (l.dataset.modo === 'cx') linhas.push({ ...base, caixas: $('.l-cx', l).value, un_caixa: $('.l-unc', l).value, salvar_un_caixa: !a.un });
      else linhas.push({ ...base, qtd: $('.l-un', l).value });
    }
    const b = $('#f-ent button[type=submit]', c); if (b.disabled) return; b.disabled = true;
    try {
      const r = await chamar('estoque/entrada-lote', { metodo: 'POST', corpo: { origem, obs: $('#m-obs', c).value, linhas } });
      toast(`Entrada registrada: ${r.itens} ite${r.itens === 1 ? 'm' : 'ns'}, ${r.unidades} unidades.`, 'ok'); fecharModal(); await recarregarEstoque();
    } catch (e) { tratarErro(e); b.disabled = false; }
  };
}
// ajuste de inventário de vários itens de uma vez: um tipo para todos ("Retirei unidades" ou "Contei a sala") e um motivo só
function formAjuste(itemId) {
  const ativos = estoque.filter((e) => e.ativo);
  const opts = ativos.map((e) => `<option value="${e.id}">${esc(nomeOpcaoEst(e))} (${CAT_ITEM[e.categoria]})</option>`).join('');
  const c = abrirModal('Ajuste de inventário', `<form id="f-mov">
    <div class="tabs-mini grande" id="aj-modo"><button type="button" class="ativo" data-m="retirada">Retirei unidades</button><button type="button" data-m="contagem">Contei a sala</button></div>
    <p class="sub" id="aj-exp" style="margin-top:.75rem"></p>
    <div id="aj-linhas" class="ent-linhas"></div>
    <button type="button" class="pilula contorno peq" id="aj-mais" style="margin-top:.75rem">${ICONES.mais} Adicionar item</button>
    <label><span id="aj-mot">Motivo da retirada</span> <span class="obrig">*</span><small class="sub"> (vale para todos os itens)</small></label><input type="text" id="m-obs" maxlength="300" required>
    <div class="ent-total" id="aj-total"></div>
    <div class="acoes">${pilula('Salvar ajuste', { tipo: 'submit', cls: 'escura' })}</div></form>`, { sobr: 'Estoque da Sala' });
  let modo = 'retirada';
  const TXT = {
    retirada: ['Use quando saiu algo da sala fora de um pedido do site (uso da equipe, demonstração, produto danificado). Para cada item, informe só quantas unidades saíram: o site desconta.', 'Quantas saíram', 'Motivo da retirada', 'Ex.: itens para demonstração na reunião', 1],
    contagem: ['Use quando a contagem da sala não bate com o site. Para cada item, informe o total que tem de verdade: o site registra a diferença no histórico.', 'Contado na sala', 'Motivo do ajuste', 'Ex.: contagem mensal da sala', 0],
  };
  const itemDe = (l) => estoque.find((x) => x.id == $('.l-item', l).value);
  const prevLinha = (l) => {
    const e = itemDe(l), q = $('.l-q', l), v = parseInt(q.value, 10);
    $('.l-info', l).innerHTML = e ? `Hoje: <b>${e.qtd_sala}</b> na sala · ${e.reservado} reservado · <b>${dispDe(e)}</b> disponível` : '';
    $('.l-res', l).innerHTML = e && v >= 0 && q.value !== '' ? (modo === 'retirada' ? `fica <b>${Math.max(0, e.qtd_sala - v)}</b>` : `diferença <b>${v - e.qtd_sala > 0 ? '+' : ''}${v - e.qtd_sala}</b>`) : '';
  };
  const total = () => {
    const ls = $$('.aj-linha', c).filter((l) => itemDe(l) && $('.l-q', l).value !== '');
    $('#aj-total', c).innerHTML = ls.length ? `<b>${ls.length} ite${ls.length === 1 ? 'm' : 'ns'}</b> no ajuste` : '';
  };
  const linha = (pre) => {
    const l = document.createElement('div');
    l.className = 'ent-linha aj-linha';
    l.innerHTML = `<div class="l-topo"><select class="l-item"><option value="">Escolha o item</option>${opts}</select><button type="button" class="l-rem" title="Tirar esta linha">✕</button></div>
      <div class="l-info sub"></div>
      <div class="l-baixo"><span class="aj-rot sub">${TXT[modo][1]}</span><input type="number" class="l-q" min="${TXT[modo][4]}" max="99999" inputmode="numeric" data-num="int" placeholder="Qtd."><span class="l-res"></span></div>`;
    $('#aj-linhas', c).appendChild(l);
    const sel = $('.l-item', l);
    if (pre) sel.value = String(pre);
    sel.onchange = () => { prevLinha(l); total(); if (sel.value) $('.l-q', l).focus(); };
    $('.l-q', l).oninput = () => { prevLinha(l); total(); };
    $('.l-rem', l).onclick = () => { if ($$('.aj-linha', c).length > 1) { l.remove(); total(); } else toast('Precisa de pelo menos um item.', 'erro'); };
    escolhaComBusca(sel, { busca: 'Digite o nome, código ou tamanho…' });
    prevLinha(l);
    return l;
  };
  const trocar = (m) => {
    modo = m; const [exp, rot, mot, ph, min] = TXT[m];
    $$('#aj-modo button', c).forEach((x) => x.classList.toggle('ativo', x.dataset.m === m));
    $('#aj-exp', c).textContent = exp; $('#aj-mot', c).textContent = mot; $('#m-obs', c).placeholder = ph;
    $$('.aj-linha', c).forEach((l) => { $('.aj-rot', l).textContent = rot; $('.l-q', l).min = min; prevLinha(l); });
  };
  $$('#aj-modo button', c).forEach((b) => (b.onclick = () => trocar(b.dataset.m)));
  const l0 = linha(itemId || '');
  trocar('retirada');
  if (itemId) $('.l-q', l0).focus();
  $('#aj-mais', c).onclick = () => { const l = linha(''); $('.escolha-btn', l).click(); };
  $('#f-mov', c).onsubmit = async (ev) => {
    ev.preventDefault();
    const linhas = [];
    for (const l of $$('.aj-linha', c)) {
      if (!$('.l-item', l).value) return toast('Escolha o item de todas as linhas (ou tire a linha vazia).', 'erro');
      if ($('.l-q', l).value === '') { $('.l-q', l).focus(); return toast(modo === 'retirada' ? 'Informe quantas unidades saíram de cada item.' : 'Informe a quantidade contada de cada item.', 'erro'); }
      linhas.push({ item_id: +$('.l-item', l).value, qtd: $('.l-q', l).value });
    }
    if (!$('#m-obs', c).value.trim()) { $('#m-obs', c).focus(); return toast(modo === 'retirada' ? 'Conte o motivo da retirada.' : 'Conte o motivo do ajuste.', 'erro'); }
    const b = $('#f-mov button[type=submit]', c); if (b.disabled) return; b.disabled = true;
    try {
      const r = await chamar('estoque/ajuste-lote', { metodo: 'POST', corpo: { modo, obs: $('#m-obs', c).value, linhas } });
      toast(`${modo === 'retirada' ? 'Retirada registrada' : 'Ajuste salvo'}: ${r.itens} ite${r.itens === 1 ? 'm' : 'ns'}.`, 'ok'); fecharModal(); await recarregarEstoque();
    } catch (e) { tratarErro(e); b.disabled = false; }
  };
}
// retirada do kit inteiro: 1 unidade de cada item por kit, de uma vez
function formRetirarKit() {
  const kit = KITS.find((k) => k.id === 'indy');
  const c = abrirModal('Retirar kit', `<form id="f-kit">
    <p class="sub">Use quando saiu o kit inteiro da sala fora de um pedido do site. O site desconta <b>1 unidade de cada item</b> por kit.</p>
    <label>Kit</label><div class="chips"><button type="button" class="chip ativo">${esc(kit.nome)} · ${kit.itens.length} itens</button></div>
    <label>Quantos kits saíram</label><input type="number" id="k-n" min="1" max="999" value="1" inputmode="numeric" data-num="int" required style="max-width:9rem">
    <div id="k-prev" style="margin-top:.75rem"></div>
    <label>Motivo da retirada <span class="obrig">*</span></label><input type="text" id="k-obs" maxlength="250" required placeholder="Ex.: 2 kits para o evento da Indy Studio">
    <div class="acoes">${pilula('Retirar', { tipo: 'submit', cls: 'escura', id: 'k-ok' })}</div></form>`, { peq: true, sobr: 'Estoque da Sala' });
  const inp = $('#k-n', c);
  const prev = () => {
    const n = Math.max(0, parseInt(inp.value, 10) || 0);
    let falta = 0;
    $('#k-prev', c).innerHTML = `<div class="kit-prev">${kit.itens.map((cod) => {
      const e = estoque.find((x) => x.chave === 'p:' + cod && x.ativo), d = e ? dispDe(e) : 0, ok = e && d >= n;
      if (!ok) falta++;
      return `<div class="${ok ? '' : 'falta'}"><span>${esc(KIT_INDY_NOMES[cod] || cod)} <small class="sub">${cod}</small></span><span>${!e ? 'não está no estoque' : `${d} disp. → <b>${Math.max(0, e.qtd_sala - n)}</b> na sala`}</span></div>`;
    }).join('')}</div>${falta ? `<p class="urgente" style="font-size:.82rem;margin-top:.4rem">${falta} ${falta === 1 ? 'item não tem' : 'itens não têm'} estoque suficiente para ${n} ${n === 1 ? 'kit' : 'kits'}.</p>` : ''}`;
    $('#k-ok span', c).textContent = n ? `Retirar ${n} ${n === 1 ? 'kit' : 'kits'}` : 'Retirar';
  };
  inp.oninput = prev; prev(); inp.focus();
  $('#f-kit', c).onsubmit = async (ev) => {
    ev.preventDefault();
    const n = parseInt(inp.value, 10);
    try {
      await chamar('estoque/retirar-kit', { metodo: 'POST', corpo: { kit: 'indy', kits: n, obs: $('#k-obs', c).value } });
      toast(`${n} ${n === 1 ? 'kit retirado' : 'kits retirados'} da sala.`, 'ok'); fecharModal(); await recarregarEstoque();
    } catch (e) { tratarErro(e); }
  };
}
function editarItemEstoque(e) {
  const novo = !e;
  const c = abrirModal(novo ? 'Novo item do estoque' : 'Editar item', `<form id="f-ie">
    ${novo ? `<span class="rot-campo" style="margin-top:0">Tipo</span><div class="chips" id="ie-cat">${Object.entries(CAT_EST).map(([k, r]) => `<button type="button" class="chip" data-c="${k}">${CAT_ITEM[k]}</button>`).join('')}</div>` : ''}
    <label>Nome</label><input type="text" id="ie-nome" maxlength="150" required value="${esc(e ? e.nome : '')}" placeholder="Ex.: Banner Linha Profissional">
    <div class="linha"><div><label>Embalagem / tamanho</label><input type="text" id="ie-emb" maxlength="40" value="${esc(e && e.embalagem || '')}" placeholder="Ex.: 80x120, 5L, Tam G"></div>
      ${novo ? '<div id="ie-cod-w"><label>Código Sankhya</label><input type="text" id="ie-cod" inputmode="numeric" data-num="int" placeholder="Amostras e peças"></div>' : ''}</div>
    <div class="linha"><div><label>Unidades por caixa FOB</label><input type="number" id="ie-unc" min="1" max="999" inputmode="numeric" data-num="int" value="${e && e.un_caixa != null ? e.un_caixa : ''}" placeholder="5L = 4 · 2L = 6 · 1L = 12"></div>
      <div><label>Estoque mínimo (opcional)</label><input type="number" id="ie-min" min="0" max="99999" inputmode="numeric" data-num="int" value="${e && e.minimo != null ? e.minimo : ''}" placeholder="Avisa quando ficar abaixo"></div></div>
    ${novo ? '<p class="ajuda">A quantidade entra depois, em "Registrar entrada". Amostras e peças com código ligam sozinhas aos pedidos dos técnicos.</p>' : `<label class="check" style="margin-top:1rem"><input type="checkbox" id="ie-ativo" ${e.ativo ? 'checked' : ''}> Ativo (aparece para os técnicos e na lista)</label>`}
    <div class="acoes">${pilula(novo ? 'Cadastrar item' : 'Salvar', { tipo: 'submit', cls: 'escura' })}${novo ? '' : '<button type="button" class="pilula vermelha peq" id="ie-excluir">Excluir item</button>'}</div></form>`, { peq: true, sobr: 'Estoque da Sala' });
  const bx = $('#ie-excluir', c);
  if (bx) bx.onclick = async () => { // item cadastrado errado: apaga de vez (o servidor não deixa se estiver reservado para um pedido)
    if (!(await confirmar(`Excluir <b>${esc(e.nome)}</b> do estoque? O item e todo o histórico de entradas e saídas dele são apagados e não dá para desfazer.${e.qtd_sala ? ` Ele ainda tem <b>${e.qtd_sala}</b> na sala.` : ''} Se só não quer mais usar, desmarque "Ativo".`, { titulo: 'Excluir item', ok: 'Excluir', perigo: true }))) return;
    try { await chamar('estoque/itens/' + e.id, { metodo: 'DELETE' }); fecharModal(); toast('Item excluído.', 'ok'); await recarregarEstoque(); } catch (er) { tratarErro(er); }
  };
  let cat = '';
  $$('#ie-cat .chip', c).forEach((b) => (b.onclick = () => { cat = b.dataset.c; $$('#ie-cat .chip', c).forEach((x) => x.classList.toggle('ativo', x === b)); }));
  $('#f-ie', c).onsubmit = async (ev) => {
    ev.preventDefault();
    if (novo && !cat) return toast('Escolha o tipo do item.', 'erro');
    const corpo = { categoria: cat, nome: $('#ie-nome', c).value, embalagem: $('#ie-emb', c).value, un_caixa: $('#ie-unc', c).value, minimo: $('#ie-min', c).value };
    if (novo) corpo.cod_produto = $('#ie-cod', c).value; else corpo.ativo = $('#ie-ativo', c).checked;
    try {
      const r = await chamar('estoque/itens' + (novo ? '' : '/' + e.id), { metodo: 'POST', corpo });
      toast(novo ? 'Item cadastrado.' : 'Item salvo.', 'ok'); await recarregarEstoque();
      if (novo) fecharModal(); else abrirItemEstoque(r.id);
    } catch (er) { tratarErro(er); }
  };
}
// planilha da contagem da sala: arquivo .xlsx ou colar do Excel
const COLS_EST = [['tipo', /^tipo/], ['item', /^(item|produto|descri|nome)/], ['embalagem', /^(embal|tamanho|emb)/], ['cod', /(codigo|cod\b|sankhya)/], ['qtd', /^(quant|qtd)/], ['un_caixa', /(caixa|un.*cx|por cx)/], ['minimo', /(minimo|min\b)/]];
function linhasEstoque(rows) {
  if (!rows.length) return [];
  const cab = rows[0].map((x) => norm(x));
  const temCab = cab.some((x) => /^tipo/.test(x)) && cab.some((x) => /^(item|produto|nome)/.test(x));
  const idx = temCab ? Object.fromEntries(COLS_EST.map(([k, re]) => [k, cab.findIndex((x) => re.test(x))])) : { tipo: 0, item: 1, embalagem: 2, cod: 3, qtd: 4, un_caixa: 5, minimo: 6 };
  if (temCab && idx.un_caixa === idx.qtd) idx.un_caixa = cab.findIndex((x, i) => i !== idx.qtd && /caixa/.test(x));
  return rows.slice(temCab ? 1 : 0).map((r) => Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, i >= 0 && r[i] != null ? String(r[i]).trim() : ''])))
    .filter((l) => l.tipo || l.item);
}
function importarEstoque() {
  let linhas = [];
  const c = abrirModal('Importar planilha', `
    <p class="sub" style="margin-top:0">Envie o arquivo da contagem da sala (.xlsx) ou copie as colunas do Excel e cole abaixo, nesta ordem:</p>
    <div class="grade" style="font-size:.82rem"><b style="font-weight:500">Tipo · Item · Embalagem/Tamanho · Código Sankhya · Quantidade na sala · Unidades por caixa FOB · Estoque mínimo</b></div>
    <p class="ajuda">Tipo: Amostra, Peça, Banner, Adesivo ou Camiseta. Quem já existe é atualizado e a quantidade vira a da planilha (fica no histórico como ajuste). Colunas vazias não apagam o que já está no site.</p>
    <label>Arquivo (.xlsx)</label><input type="file" id="ei-arq" accept=".xlsx,.xls,.csv">
    <label>ou cole aqui</label><textarea id="ei-txt" style="min-height:9rem" placeholder="Amostra	SH QUALIFOOD	5L	2001	3	4	2"></textarea>
    <div id="ei-prev"></div>
    <div class="acoes">${pilula('Importar', { id: 'ei-ok', cls: 'escura' })}</div>`, { sobr: 'Estoque da Sala' });
  const prev = () => {
    $('#ei-prev', c).innerHTML = linhas.length ? `<div class="cartao-tab tabela-wrap" style="margin-top:1rem;max-height:16rem;overflow:auto"><table><thead><tr><th>Tipo</th><th>Item</th><th>Emb.</th><th>Cód.</th><th class="num">Qtd</th><th class="num">Cx</th><th class="num">Mín.</th></tr></thead><tbody>
      ${linhas.slice(0, 60).map((l) => `<tr><td>${esc(l.tipo)}</td><td>${esc(l.item)}</td><td>${esc(l.embalagem)}</td><td class="mono">${esc(l.cod)}</td><td class="num">${esc(l.qtd)}</td><td class="num">${esc(l.un_caixa)}</td><td class="num">${esc(l.minimo)}</td></tr>`).join('')}</tbody></table></div>
      <p class="ajuda">${linhas.length} linha${linhas.length === 1 ? '' : 's'} reconhecida${linhas.length === 1 ? '' : 's'}${linhas.length > 60 ? ' (mostrando 60)' : ''}.</p>` : '';
  };
  $('#ei-txt', c).oninput = (e) => { linhas = linhasEstoque(e.target.value.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(/\t|;/))); prev(); };
  $('#ei-arq', c).onchange = async (e) => {
    const arq = e.target.files[0]; if (!arq) return;
    try {
      const X = await carregarSheetJS(), wb = X.read(await arq.arrayBuffer(), { type: 'array' });
      linhas = linhasEstoque(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })); prev();
      if (!linhas.length) toast('Não reconheci nenhuma linha na planilha.', 'erro');
    } catch (er) { toast(er.message, 'erro'); }
  };
  $('#ei-ok', c).onclick = async () => {
    if (!linhas.length) return toast('Envie o arquivo ou cole as linhas da planilha.', 'erro');
    const b = $('#ei-ok', c); if (b.disabled) return; b.disabled = true;
    try {
      const r = await chamar('estoque/importar', { metodo: 'POST', corpo: { linhas } });
      await recarregarEstoque();
      if (r.erros.length) { colocarNoModal('ei', 'Importação concluída', `<p>${r.novos} novos e ${r.atualizados} atualizados.</p><div class="aviso" style="margin-top:1rem"><b>${r.erros.length} linha(s) ficaram de fora:</b><br>${r.erros.slice(0, 30).map(esc).join('<br>')}</div>`, 'Estoque da Sala'); }
      else { fecharModal(); toast(`${r.novos} novos e ${r.atualizados} atualizados.`, 'ok'); }
    } catch (er) { tratarErro(er); b.disabled = false; }
  };
}
// no pedido: cada item do Folder mostra se está reservado da sala ou esperando a caixa FOB
function estoqueSalaHTML(s) {
  const its = (s.clientes || []).flatMap((c) => c.itens).filter((i) => i.estoque_chave && i.envio === 'FOLDER');
  if (!its.length || ['recusado', 'cancelado'].includes(s.status)) return '';
  const ativo = EM_ANDAMENTO.includes(s.status);
  const linha = (i) => {
    const e = i.est || {}, q = Number(i.qtd), res = e.reservado || 0, falta = q - res - (e.baixado || 0);
    let tag, acoes = '', det = '';
    if (e.baixado >= q) tag = '<span class="est-st baixado">Saiu da sala</span>';
    else if (i.estoque === 'sala') tag = '<span class="est-st sala">Reservado da sala</span>';
    else if (i.estoque === 'aguardando_fob' || i.estoque === 'fob_pedido') {
      tag = i.estoque === 'fob_pedido' ? '<span class="est-st fob-p">FOB pedido</span>' : '<span class="est-st fob">Aguardando FOB</span>';
      det = `${res ? `${res} reservado da sala · ` : ''}falta${falta === 1 ? '' : 'm'} <b>${falta}</b>${e.un_caixa ? ` · caixa FOB com ${e.un_caixa} un.` : ''}`;
      if (ativo) acoes = `<button class="pilula contorno peq" data-fobr="${i.id}">Pegou do reprocesso</button>${i.estoque === 'aguardando_fob' ? `<button class="pilula clara peq" data-fobp="${i.id}">FOB pedido</button>` : ''}<button class="pilula escura peq" data-fobc="${i.id}">Chegou a caixa FOB</button>`;
    } else { // ainda não aprovado
      const d = e.disponivel ?? 0;
      tag = d >= q ? '<span class="est-st prev-ok">Tem na sala</span>' : d > 0 ? '<span class="est-st prev-parc">Tem parte na sala</span>' : '<span class="est-st prev-sem">Sem estoque na sala</span>';
      det = `${d} disponível agora · reserva quando o diretor aprovar`;
    }
    return `<div class="est-linha"><div class="nm"><b>${esc(nomeLimpo(i.descricao, i.categoria))}</b><span class="sub">${fmtQtd(q)} ${esc(rotUnidade(i))}${det ? ' · ' + det : ''}</span></div><div class="lado">${tag}${acoes ? `<div class="bts">${acoes}</div>` : ''}</div></div>`;
  };
  return `<span class="rot-campo" style="margin-top:1.5rem">Estoque da sala</span><div class="est-bloco">${its.map(linha).join('')}</div>`;
}
function ligarEstoqueSala(s, c) {
  const item = (id) => (s.clientes || []).flatMap((x) => x.itens).find((i) => i.id == id);
  $$('[data-fobp]', c).forEach((b) => (b.onclick = async () => {
    try { await chamar(`solicitacoes/${s.id}/fob`, { metodo: 'POST', corpo: { acao: 'pedido', sol_item_id: +b.dataset.fobp } }); toast('Marcado: caixa FOB pedida.', 'ok'); await atualizarLista(true); abrirDetalhe(s.id); } catch (e) { tratarErro(e); }
  }));
  // achou no setor de reprocesso: entra na sala e reserva para o pedido (o que passar fica disponível)
  $$('[data-fobr]', c).forEach((b) => (b.onclick = () => {
    const i = item(b.dataset.fobr), e = i.est || {}, falta = Math.max(1, Number(i.qtd) - (e.reservado || 0) - (e.baixado || 0));
    const m = abrirModal('Pegou do reprocesso', `<form id="f-fobr">
      <p class="sub" style="margin-top:0"><b>${esc(nomeLimpo(i.descricao, i.categoria))}</b></p>
      <p class="sub">O que você pegou no reprocesso entra no estoque da sala e fica reservado para este pedido. Se pegou a mais, a sobra fica disponível para os próximos.</p>
      <label>Unidades que pegou do reprocesso</label><input type="number" id="fr-q" min="1" max="9999" inputmode="numeric" data-num="int" required value="${falta}">
      <p class="ajuda">Este pedido precisa de ${falta} un. Se pegar menos, o resto continua aguardando FOB.</p>
      <div class="acoes">${pilula('Dar entrada e reservar', { tipo: 'submit', cls: 'escura' })}</div></form>`, { peq: true, sobr: `Pedido #${s.id}` });
    $('#fr-q', m).focus();
    $('#f-fobr', m).onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await chamar(`solicitacoes/${s.id}/fob`, { metodo: 'POST', corpo: { acao: 'reprocesso', sol_item_id: i.id, qtd: $('#fr-q', m).value } });
        toast(r.completo ? 'Entrada do reprocesso feita. Item reservado para este pedido.' : 'Entrada feita. Ainda falta para completar: continua aguardando FOB.', 'ok');
        await atualizarLista(true); abrirDetalhe(s.id);
      } catch (er) { tratarErro(er); }
    };
  }));
  $$('[data-fobc]', c).forEach((b) => (b.onclick = async () => {
    const i = item(b.dataset.fobc), e = i.est || {};
    const m = abrirModal('Chegou a caixa FOB', `<form id="f-fobc">
      <p class="sub" style="margin-top:0"><b>${esc(nomeLimpo(i.descricao, i.categoria))}</b></p>
      <p class="sub">A caixa inteira entra no estoque da sala. O que este pedido precisa fica reservado e o resto fica disponível para os próximos.</p>
      <label>Unidades que vieram na caixa</label><input type="number" id="fc-q" min="1" max="9999" inputmode="numeric" data-num="int" required value="${e.un_caixa || ''}" placeholder="Quantas unidades">
      ${e.un_caixa ? `<p class="ajuda">Padrão deste item: ${e.un_caixa} un. por caixa.</p>` : `<label class="check" style="margin-top:.75rem"><input type="checkbox" id="fc-salvar" checked> Guardar como o padrão de caixa deste item</label>`}
      <div class="acoes">${pilula('Dar entrada e reservar', { tipo: 'submit', cls: 'escura' })}</div></form>`, { peq: true, sobr: `Pedido #${s.id}` });
    $('#fc-q', m).focus();
    $('#f-fobc', m).onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await chamar(`solicitacoes/${s.id}/fob`, { metodo: 'POST', corpo: { acao: 'chegou', sol_item_id: i.id, qtd_caixa: $('#fc-q', m).value, salvar_un_caixa: !!($('#fc-salvar', m) || {}).checked } });
        toast(r.completo ? 'Caixa no estoque. Item reservado para este pedido.' : 'Caixa no estoque. Ainda falta para completar o pedido.', 'ok');
        await atualizarLista(true); abrirDetalhe(s.id);
      } catch (er) { tratarErro(er); }
    };
  }));
}
