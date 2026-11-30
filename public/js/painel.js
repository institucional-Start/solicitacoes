// Painel da equipe de amostras e da diretoria (Spini / Neidson) — estilo Lumora com cores Start
let token = ler('tok_painel');
let eu = ler('tok_painel_user');
let abaAtual = 'solicitacoes';
let todas = [];
let filtroSt = null, filtroQ = '', soMeus = false;
let timerAtualiza;
const app = $('#app');

const papel = () => (eu ? eu.papel : '');
const ehEquipe = () => ['equipe', 'admin'].includes(papel());
const ehDiretor = () => ['diretor', 'admin'].includes(papel());
const chamar = (c, o = {}) => api(c, { ...o, token });
const normN = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

function sair() { guardar('tok_painel', null); guardar('tok_painel_user', null); token = null; eu = null; clearInterval(timerAtualiza); telaLogin(); }
function tratarErro(e) { if (e.status === 401 && token) { toast('Sessão expirada. Entre de novo.', 'erro'); sair(); } else toast(e.message, 'erro'); }

function ITENS() {
  const pend = todas.filter((s) => s.status === 'aguardando_aprovacao').length;
  return [
    { id: 'solicitacoes', rot: 'Solicitações', cont: pend || '' },
    ...(ehEquipe() ? [{ id: '__lancar', rot: 'Lançar para técnico' }, { id: 'tecnicos', rot: 'Técnicos' }] : []),
    ...(papel() === 'admin' ? [{ id: 'usuarios', rot: 'Usuários' }] : []),
    { id: '__exportar', rot: 'Exportar' },
    { id: '__senha', rot: 'Minha senha', soMenu: true },
    { id: '__sair', rot: 'Sair' },
  ];
}
function ir(id) {
  if (id === '__inicio') id = 'solicitacoes';
  if (id === '__lancar') return (location.href = '/index.html?equipe=1');
  if (id === '__exportar') return exportar();
  if (id === '__senha') return trocarSenha();
  if (id === '__sair') return sair();
  irPara(id);
}
function irPara(aba) {
  abaAtual = aba; clearInterval(timerAtualiza);
  if (aba === 'solicitacoes') telaSolicitacoes();
  if (aba === 'tecnicos') telaTecnicos();
  if (aba === 'usuarios') telaUsuarios();
}
const cab = (fixo) => cabecalhoHTML({ titulo: 'Amostras', sub: { admin: 'Administrador', equipe: 'Equipe de amostras', diretor: 'Diretoria' }[papel()] || 'Painel', itens: ITENS(), ativo: abaAtual, fixo });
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
  const b = $('#rod-pend'); if (b) b.onclick = () => { filtroSt = 'aguardando_aprovacao'; desenharLista(); rolarPara($('#sec-lista')); };
}

// ---------------- login / configuração ----------------
function telaAcesso(titulo, intro, form) {
  app.innerHTML = `
  <section class="hero" id="hero">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    <div class="marca-dagua" data-r style="--y:20px;--d:300ms">START</div>
    <header class="cab"><div class="shell in-cab">
      <span class="marca"><img src="${LOGO}" alt="Start"><span>Amostras<small>Painel da equipe e diretoria</small></span></span>
      <div class="dir-cab"><div class="chip-vidro"><span class="r">Horário</span><b class="hora tab">--:--</b><span class="sep">•</span><b class="data">—</b></div></div>
    </div></header>
    <div class="shell conteudo">
      <div class="esq">
        <span class="sobr" data-r style="--d:200ms">Painel de amostras</span>
        <h1 class="titulo-hero rev">${linhas(['Aprovar, lançar,', 'separar e', '<em>enviar.</em>'], 250)}</h1>
        <p class="texto-hero" data-r style="--d:650ms">Os pedidos de amostras e peças dos técnicos chegam aqui. A diretoria aprova e a equipe acompanha cada etapa até o envio, sem se perder no Trello.</p>
      </div>
      <div class="dir"><form class="cartao-login" id="f-login" data-r style="--y:16px;--s:.96;--d:400ms">
        <span class="sobr">Equipe e diretoria</span><h2>${titulo}</h2><p class="intro">${intro}</p>${form}
        <div class="rodape-l"><a class="link-sub" href="/" style="padding:0">Sou técnico — fazer uma solicitação</a><span>Problemas para acessar? Fale com o administrador.</span></div>
      </form></div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Pedido → Aprovação → Envio</span><span class="meio">Spini e Neidson aprovam</span><span>Start Química</span></div>
  </section>`;
  ligarMostrarSenha(app); atualizarRelogio(); revelar(app); iniciarBrilho($('#hero'));
}
function telaSetup() {
  telaAcesso('Configuração inicial', 'Primeiro acesso: crie o usuário administrador. Depois você cadastra a equipe, o Spini e o Neidson.',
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
  return new Promise((ok) => {
    const c = abrirModal(titulo, `<form id="f-p"><label>${rotulo}</label>
      ${longo ? `<textarea id="p-v">${esc(valor)}</textarea>` : `<input type="text" id="p-v" value="${esc(valor)}">`}
      <div class="acoes" style="justify-content:space-between"><button type="button" class="link-sub" id="p-c">Cancelar</button>${pilula('Confirmar', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Confirmação' });
    $('#p-v', c).focus();
    $('#p-c', c).onclick = () => { fecharModal(); ok(null); };
    $('.fechar').addEventListener('click', () => ok(null));
    $('#f-p', c).onsubmit = (e) => {
      e.preventDefault(); const v = $('#p-v').value.trim();
      if (obrigatorio && !v) { toast('Preencha o campo.', 'erro'); return; }
      fecharModal(); ok(v);
    };
  });
}

// ---------------- solicitações ----------------
const GRUPOS = [
  ['aguardando_aprovacao', 'Aguardando aprovação', (s) => s.status === 'aguardando_aprovacao'],
  ['aprovado', 'Aprovadas (sem dono)', (s) => s.status === 'aprovado'],
  ['em_lancamento', 'Em lançamento', (s) => s.status === 'em_lancamento'],
  ['lancado', 'Lançadas', (s) => s.status === 'lancado'],
  ['separado', 'Separadas', (s) => s.status === 'separado'],
  ['faturado', 'Faturadas', (s) => s.status === 'faturado'],
  ['ativos', 'Todas em andamento', (s) => !['concluido', 'recusado', 'cancelado'].includes(s.status)],
  ['concluido', 'Enviadas', (s) => s.status === 'concluido'],
  ['encerradas', 'Recusadas / canceladas', (s) => ['recusado', 'cancelado'].includes(s.status)],
  ['todas', 'Todas', () => true],
];
async function telaSolicitacoes() {
  if (!filtroSt) filtroSt = papel() === 'diretor' ? 'aguardando_aprovacao' : 'ativos';
  try { todas = await chamar('solicitacoes'); } catch (e) { return tratarErro(e); }
  const primeiro = (eu.nome || '').split(' ')[0];
  const pend = todas.filter((s) => s.status === 'aguardando_aprovacao').length;
  const semDono = todas.filter((s) => s.status === 'aprovado').length;
  const fat = todas.filter((s) => s.status === 'faturado').length;
  const foco = papel() === 'diretor' ? [pend, pend === 1 ? 'pedido esperando' : 'pedidos esperando', 'sua aprovação.'] : [semDono, semDono === 1 ? 'pedido aprovado' : 'pedidos aprovados', 'sem dono.'];
  const DICAS = [
    { cap: 'Aguardando aprovação', tt: `${pend} pedido${pend === 1 ? '' : 's'}`, f: 'aguardando_aprovacao' },
    { cap: 'Aprovados sem dono', tt: `${semDono} para assumir`, f: 'aprovado' },
    { cap: 'Faturados', tt: `${fat} para enviar`, f: 'faturado' },
  ];
  app.innerHTML = `
  <section class="hero" id="hero" style="--alt-hero:82lvh">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    <div class="marca-dagua" data-r style="--y:20px;--d:300ms">START</div>
    ${cab(false)}
    <div class="shell conteudo">
      <div class="esq">
        <span class="sobr" data-r style="--d:200ms">Painel · ${esc({ admin: 'Administrador', equipe: 'Equipe de amostras', diretor: 'Diretoria' }[papel()])}</span>
        <h1 class="titulo-hero rev">${linhas([`Olá, ${esc(primeiro)}.`, `${foco[0]} ${foco[1]}`, `<em>${foco[2]}</em>`], 250)}</h1>
        <div class="acoes" data-r style="--d:750ms;margin-top:0">
          ${papel() === 'diretor' ? pilula('Ver pendentes', { id: 'h-pend' }) : pilula('Lançar para técnico', { id: 'h-lancar' })}
          <button class="pilula contorno" id="exportar">Exportar (Excel)</button>
        </div>
      </div>
      <div class="dir">
        <div class="cartao-hero" data-r style="--y:16px;--s:.96;--d:400ms">
          <div class="linha-c" id="carrossel">
            <div class="tile"><img src="${LOGO}" alt=""></div>
            <div class="painel"><div class="slot">${DICAS.map((d, i) => `<div class="item ${i ? 'antes' : ''}" data-f="${d.f}"><div class="cap">${d.cap}</div><div class="tt">${d.tt}</div></div>`).join('')}</div>
              <div class="rod"><div class="pontos">${DICAS.map((_, i) => `<span class="${i ? '' : 'at'}"></span>`).join('')}</div>
                <div class="setas"><button type="button" data-p="-1" aria-label="Anterior">${ICONES.voltar}</button><button type="button" data-p="1" aria-label="Próxima">${ICONES.seta}</button></div></div></div>
          </div>
        </div>
        <div class="grade-linhas" data-r style="--d:550ms"><div class="r">Fluxo do pedido</div>
          <ul>${FLUXO_ROT.map((l) => `<li>${ICONES.ponto}${l}</li>`).join('')}</ul></div>
      </div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Atualiza a cada minuto</span><span class="meio">${todas.length} solicitações registradas</span><span style="display:inline-flex;gap:.5rem;align-items:center">Role para ver ${ICONES.baixo}</span></div>
  </section>

  <section class="shell secao cola" style="padding-top:2rem"><div class="painel-num" data-r style="--y:40px;--s:.99">
    <span class="sobr claro">Em números</span>
    <h2 class="rev">${linhas(['Cada pedido no seu lugar,', 'do pedido ao envio.'], 120)}</h2>
    <ul class="nums" id="nums"></ul>
  </div></section>

  <section class="shell secao" id="sec-lista" style="padding-top:2rem">
    <div class="cab-secao"><div><span class="sobr" data-r>Solicitações</span><h2 class="h2 rev">${linhas(['Pedidos dos técnicos'], 120)}</h2></div>
      <div style="display:flex;gap:.75rem;align-items:center;flex-wrap:wrap">
        ${ehEquipe() ? `<label class="check" style="margin:0"><input type="checkbox" id="meus" ${soMeus ? 'checked' : ''}> Só os que eu assumi</label>` : ''}
        <input type="search" id="busca" placeholder="Buscar nº, técnico, cliente, orçamento, NF…" value="${esc(filtroQ)}" style="width:22rem;max-width:100%;border-radius:9999px">
      </div></div>
    <div class="chips" id="filtros" style="margin-bottom:1.5rem"></div>
    <ul class="linhas" id="lista"></ul>
  </section>
  ${rodape()}`;
  ligar(); ligarRodape(); iniciarBrilho($('#hero'));
  const hl = $('#h-lancar'); if (hl) hl.onclick = () => ir('__lancar');
  const hp = $('#h-pend'); if (hp) hp.onclick = () => { filtroSt = 'aguardando_aprovacao'; desenharLista(); rolarPara($('#sec-lista')); };
  $('#exportar').onclick = exportar;
  $('#busca').oninput = (e) => { filtroQ = e.target.value; desenharLista(); };
  const m = $('#meus'); if (m) m.onchange = (e) => { soMeus = e.target.checked; desenharLista(); };
  let ci = 0; const its = $$('#carrossel .item'), pts = $$('#carrossel .pontos span');
  $('#carrossel').onclick = (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) { filtroSt = its[ci].dataset.f; desenharLista(); rolarPara($('#sec-lista')); return; }
    const ant = ci; ci = (ci + Number(b.dataset.p) + its.length) % its.length;
    its.forEach((el, k) => { el.classList.remove('fora', 'antes'); if (k === ant) el.classList.add('fora'); else if (k !== ci) el.classList.add('antes'); });
    pts.forEach((el, k) => el.classList.toggle('at', k === ci));
  };
  desenharNums(); desenharLista();
  timerAtualiza = setInterval(() => { if (!$('#modal') && abaAtual === 'solicitacoes') atualizarLista(true); }, 60000);
}
function desenharNums() {
  const mes = new Date().toISOString().slice(0, 7);
  const k = (f) => todas.filter(f).length;
  $('#nums').innerHTML = [
    ['aguardando_aprovacao', 'Aguardando aprovação', k((s) => s.status === 'aguardando_aprovacao'), 'amarelo'],
    ['ativos', 'Em andamento', k((s) => ['aprovado', 'em_lancamento', 'lancado', 'separado'].includes(s.status)), ''],
    ['faturado', 'Faturadas (a enviar)', k((s) => s.status === 'faturado'), ''],
    ['concluido', 'Enviadas no mês', k((s) => s.status === 'concluido' && (s.atualizado_em || '').startsWith(mes)), ''],
  ].map(([f, r, v, c], i) => `<li class="clica" data-f="${f}" data-r style="--y:20px;--d:${i * 90}ms"><div class="n tab ${c}" data-contar="${v}">0</div><div class="r">${r}</div></li>`).join('');
  $$('#nums li').forEach((el) => (el.onclick = () => { filtroSt = el.dataset.f; desenharLista(); rolarPara($('#sec-lista')); }));
  revelar($('#nums')); contar($('#nums'));
}
async function atualizarLista(silencioso) {
  try { todas = await chamar('solicitacoes'); desenharLista(); desenharNums(); }
  catch (e) { if (!silencioso) tratarErro(e); }
}
function desenharLista() {
  const nq = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = nq(filtroQ.replace('#', '').trim());
  let base = todas;
  if (soMeus) base = base.filter((s) => s.responsavel_id === eu.id);
  if (q) base = base.filter((s) => nq([s.id, s.tecnico_cod, s.tecnico_nome, s.clientes, s.num_orcamento, s.num_nota, s.responsavel_nome].join(' ')).includes(q));
  $('#filtros').innerHTML = GRUPOS.map(([k, r, f]) => `<button class="chip ${filtroSt === k ? 'ativo' : ''}" data-k="${k}">${r}<span class="n">${base.filter(f).length}</span></button>`).join('');
  $$('#filtros .chip').forEach((b) => (b.onclick = () => { filtroSt = b.dataset.k; desenharLista(); }));
  const lista = base.filter(GRUPOS.find((g) => g[0] === filtroSt)[2]);
  $('#lista').innerHTML = lista.length ? lista.map(linhaPainel).join('') : '<li class="vazio">Nada por aqui neste filtro.</li>';
  $$('#lista .item-sol').forEach((el) => (el.onclick = (e) => { if (!e.target.closest('button')) abrirDetalhe(el.dataset.id); }));
  $$('#lista [data-rapido]').forEach((b) => (b.onclick = () => acao(+b.dataset.id, b.dataset.rapido)));
  revelar($('#lista'));
}
function linhaPainel(s, i) {
  const d = diasAte(s.primeira_data_teste);
  const ativo = !['concluido', 'recusado', 'cancelado', 'faturado'].includes(s.status);
  const prazo = `<span class="${ativo && d <= 3 ? 'urgente' : ''}">Teste <b class="${ativo && d <= 3 ? 'urgente' : ''}">${fmtData(s.primeira_data_teste)}${ativo && d >= 0 && d <= 7 ? ` · ${d === 0 ? 'hoje' : d === 1 ? 'amanhã' : 'em ' + d + ' dias'}` : ''}</b></span>`;
  const podeAprovar = ehDiretor() && s.status === 'aguardando_aprovacao' && (!s.diretor || !eu.diretor_de || s.diretor === eu.diretor_de);
  return `<li data-r style="--y:24px;--d:${Math.min(i, 8) * 70}ms"><div class="item-sol" data-id="${s.id}">
    <span class="idx tab">#${s.id}</span>
    <div class="corpo"><div class="tit">${esc(s.tecnico_nome)} <span class="sub tab">${s.tecnico_cod}</span></div>
      <div class="meta"><span>${esc(s.clientes || '')}</span></div>
      <div class="meta"><span>Itens <b>${s.n_itens}</b></span>${prazo}<span>Pedido <b>${tempoDesde(s.criado_em)}</b></span>${s.diretor ? `<span>Aprova <b>${esc(s.diretor)}</b></span>` : ''}${s.responsavel_nome ? `<span>Responsável <b>${esc(s.responsavel_nome)}</b></span>` : ''}${s.num_orcamento ? `<span>Orç. <b>${esc(s.num_orcamento)}</b></span>` : ''}</div></div>
    <div class="lado">${badge(s.status)}
      ${podeAprovar ? `<div class="rapidos"><button class="pilula verde peq" data-rapido="aprovar" data-id="${s.id}">Aprovar</button><button class="pilula vermelha peq" data-rapido="recusar" data-id="${s.id}">Recusar</button></div>` : ''}
      ${ehEquipe() && s.status === 'aprovado' ? `<div class="rapidos"><button class="pilula escura peq" data-rapido="assumir" data-id="${s.id}">Assumir</button></div>` : ''}
    </div>
    <span class="bola-seta">${ICONES.diag}</span>
  </div></li>`;
}

const BOTOES = { aprovar: ['Aprovar', 'verde'], recusar: ['Recusar', 'vermelha'], assumir: ['Assumir o envio', 'escura'],
  lancar: ['Lançado no Sankhya', 'escura'], separar: ['Marcar separado', 'escura'], faturar: ['Faturado', 'verde'],
  concluir: ['Enviado / concluído', 'verde'], cancelar: ['Cancelar', 'contorno'], reabrir: ['Reabrir', 'contorno'], comentar: ['Comentar', 'clara'] };
function acoesPossiveis(s) {
  const st = s.status, a = [];
  if (ehDiretor() && st === 'aguardando_aprovacao' && (!s.diretor || !eu.diretor_de || s.diretor === eu.diretor_de)) a.push('aprovar', 'recusar');
  if (ehEquipe()) {
    if (['aprovado', 'em_lancamento', 'lancado', 'separado', 'faturado'].includes(st) && s.responsavel_id !== eu.id) a.push('assumir');
    if (['aprovado', 'em_lancamento'].includes(st)) a.push('lancar');
    if (st === 'lancado') a.push('separar', 'faturar');
    if (st === 'separado') a.push('faturar');
    if (st === 'faturado') a.push('concluir');
    if (!['concluido', 'recusado', 'cancelado'].includes(st)) a.push('cancelar');
  }
  if (papel() === 'admin' && ['recusado', 'cancelado', 'concluido'].includes(st)) a.push('reabrir');
  a.push('comentar');
  return a;
}
async function acao(id, nome) {
  const doDetalhe = !!$('#modal');
  const corpo = { acao: nome };
  if (nome === 'recusar') { corpo.obs = await pedirTexto('Recusar solicitação #' + id, 'Motivo da recusa (o técnico vai ver)', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'lancar') { corpo.num_orcamento = await pedirTexto('Lançado no Sankhya', 'Nº do orçamento / pedido'); if (corpo.num_orcamento == null) return; }
  if (nome === 'faturar') { corpo.num_nota = await pedirTexto('Faturado', 'Nº da nota fiscal'); if (corpo.num_nota == null) return; }
  if (nome === 'comentar') { corpo.obs = await pedirTexto('Comentário', 'Escreva o comentário', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'cancelar') { corpo.obs = await pedirTexto('Cancelar solicitação #' + id, 'Motivo do cancelamento', { longo: true }); if (corpo.obs == null) return; }
  if (nome === 'aprovar' && !confirm(`Aprovar a solicitação #${id}?`)) return;
  try {
    await chamar(`solicitacoes/${id}/acao`, { metodo: 'POST', corpo });
    toast({ aprovar: 'Aprovada!', recusar: 'Recusada.', assumir: 'Agora é com você!', lancar: 'Marcada como lançada.', separar: 'Marcada como separada.', faturar: 'Faturada!', concluir: 'Concluída!', cancelar: 'Cancelada.', reabrir: 'Reaberta.', comentar: 'Comentário salvo.' }[nome], 'ok');
    await atualizarLista(true);
    if (doDetalhe) abrirDetalhe(id); else fecharModal();
  } catch (e) { tratarErro(e); }
}
async function abrirDetalhe(id) {
  try {
    const s = await chamar('solicitacoes/' + id);
    const t = s.tecnico || {};
    const c = abrirModal(`Solicitação #${s.id}`, `
      <div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center">${badge(s.status)}<span class="sub">Criada ${fmtDataHora(s.criado_em)} · atualizada ${tempoDesde(s.atualizado_em)}</span></div>
      ${passosHTML(s.status)}
      ${s.status === 'recusado' ? `<div class="aviso" style="margin-top:1rem"><b>Motivo da recusa:</b> ${esc(s.motivo_recusa)}</div>` : ''}
      <div class="grade">
        <div class="campo"><div class="rot">Técnico</div><div class="val">${s.tecnico_cod} - ${esc(s.tecnico_nome)}</div></div>
        ${t.gm ? `<div class="campo"><div class="rot">GM</div><div class="val">${esc(t.gm)}</div></div>` : ''}
        ${t.telefone ? `<div class="campo"><div class="rot">Telefone</div><div class="val">${esc(t.telefone)}</div></div>` : ''}
        <div class="campo"><div class="rot">Aprovação</div><div class="val">${s.aprovado_por ? esc(s.aprovado_por) + ' · ' + fmtDataHora(s.aprovado_em) : 'Pendente' + (s.diretor ? ' (' + esc(s.diretor) + ')' : '')}</div></div>
        <div class="campo"><div class="rot">Responsável pelo envio</div><div class="val">${esc(s.responsavel_nome || 'Ninguém assumiu')}</div></div>
        ${s.num_orcamento ? `<div class="campo"><div class="rot">Orçamento Sankhya</div><div class="val">${esc(s.num_orcamento)}</div></div>` : ''}
        ${s.num_nota ? `<div class="campo"><div class="rot">Nota fiscal</div><div class="val">${esc(s.num_nota)}</div></div>` : ''}
        ${s.data_necessaria ? `<div class="campo"><div class="rot">Receber até</div><div class="val">${fmtData(s.data_necessaria)}</div></div>` : ''}
      </div>
      ${s.clientes.map(blocoCliente).join('')}
      ${s.observacao ? `<p class="sub" style="margin-top:.75rem"><b>Observação do técnico:</b> ${esc(s.observacao)}</p>` : ''}
      <div class="acoes" id="botoes">${acoesPossiveis(s).map((a) => `<button class="pilula ${BOTOES[a][1]} peq" data-a="${a}">${BOTOES[a][0]}</button>`).join('')}</div>
      <div class="acoes" style="margin-top:.75rem"><button class="link-sub" id="cp-zap">Copiar texto para o WhatsApp</button><button class="link-sub" id="cp-cod">Copiar códigos e quantidades</button></div>
      <span class="rot-campo" style="margin-top:1.5rem">Histórico</span>
      ${historicoHTML(s.historico)}`, { sobr: s.tipo === 'peca' ? 'Peças' : 'Amostras' });
    $$('#botoes [data-a]', c).forEach((b) => (b.onclick = () => acao(s.id, b.dataset.a)));
    $('#cp-zap', c).onclick = () => copiar(textoWhatsApp(s));
    $('#cp-cod', c).onclick = () => copiar(s.clientes.map((cl) => `${cl.cod_cliente || 'SEM CAD.'} ${cl.nome_cliente}\n` + cl.itens.map((i) => `${i.cod_produto || ''}\t${fmtQtd(i.qtd)}\t${i.unidade}\t${i.descricao}`).join('\n')).join('\n\n'));
  } catch (e) { tratarErro(e); }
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

let tecs = [], planilha = null;
async function telaTecnicos() {
  paginaInterna('Cadastro', 'Técnicos', 'Código, PIN de acesso e quem aprova cada técnico. Quem não tiver PIN não consegue entrar no site.',
    `${pilula('Importar lista', { id: 'importar', cls: 'escura' })}<button class="pilula contorno" id="add">${ICONES.mais} Adicionar um</button>`,
    `<input type="search" id="bt" placeholder="Buscar técnico por nome, código ou GM…" style="margin-bottom:1rem;border-radius:9999px;max-width:28rem">
    <div class="cartao-tab tabela-wrap"><table><thead><tr><th>Cód.</th><th>Nome</th><th>GM</th><th>Aprova</th><th>Telefone</th><th class="num">Pedidos</th><th></th></tr></thead><tbody id="tb"><tr><td colspan="7" class="sub">Carregando…</td></tr></tbody></table></div>
    <div id="pendentes"></div>`);
  $('#importar').onclick = importarTecnicos;
  $('#add').onclick = () => editarTecnico(null);
  $('#bt').oninput = desenharTecnicos;
  try {
    tecs = await chamar('tecnicos');
    if (!planilha) planilha = (await (await fetch('/data/tecnicos_spini.json')).json()).tecnicos;
    desenharTecnicos();
  } catch (e) { tratarErro(e); }
}
function desenharTecnicos() {
  const q = ($('#bt').value || '').toLowerCase();
  const l = tecs.filter((t) => !q || [t.cod, t.nome, t.gm].join(' ').toLowerCase().includes(q));
  $('#tb').innerHTML = l.length ? l.map((t) => `<tr style="${t.ativo ? '' : 'opacity:.5'}">
    <td class="mono">${t.cod}</td><td><b>${esc(t.nome)}</b>${t.ativo ? '' : ' <span class="st st-cancelado">inativo</span>'}</td><td>${esc(t.gm || '')}</td><td>${esc(t.diretor || 'Spini ou Neidson')}</td><td>${esc(t.telefone || '')}</td>
    <td class="num">${t.n_solicitacoes}</td>
    <td style="white-space:nowrap;text-align:right"><button class="pilula clara peq" data-ed="${t.cod}">Editar</button> <button class="pilula contorno peq" data-pin="${t.cod}">Novo PIN</button></td></tr>`).join('')
    : `<tr><td colspan="7" class="sub" style="padding:1.5rem">${tecs.length ? 'Nenhum técnico encontrado.' : 'Nenhum técnico ativo ainda. Use a lista da planilha abaixo ou "Importar lista".'}</td></tr>`;
  $$('[data-ed]').forEach((b) => (b.onclick = () => editarTecnico(tecs.find((t) => t.cod == b.dataset.ed))));
  $$('[data-pin]').forEach((b) => (b.onclick = () => novoPin(tecs.find((t) => t.cod == b.dataset.pin))));
  // técnicos da planilha "Monitorados – Spini" que ainda não têm código cadastrado
  const cad = new Set(tecs.map((t) => normN(t.nome)));
  const falta = (planilha || []).filter((n) => !cad.has(normN(n)));
  $('#pendentes').innerHTML = falta.length ? `<div class="pendentes">
    <span class="sobr">Planilha Monitorados – Spini</span>
    <h3 style="margin-top:.5rem">${falta.length} técnico${falta.length === 1 ? '' : 's'} esperando o código</h3>
    <p class="sub" style="margin-top:.3rem">Digite o código de parceiro do Sankhya e clique na seta: o técnico é ativado e o PIN aparece para enviar pelo WhatsApp.</p>
    <div class="pend-lista">${falta.map((n) => `<div class="pend"><span title="${esc(n)}">${esc(n)}</span><input type="tel" inputmode="numeric" placeholder="Código" data-nome="${esc(n)}"><button aria-label="Ativar ${esc(n)}" data-ativar>${ICONES.seta}</button></div>`).join('')}</div>
  </div>` : '';
  $$('[data-ativar]').forEach((b) => (b.onclick = async () => {
    const inp = b.previousElementSibling, cod = inp.value.trim();
    if (!/^\d+$/.test(cod)) { toast('Digite o código numérico do técnico.', 'erro'); inp.focus(); return; }
    try {
      const r = await chamar('tecnicos/importar', { metodo: 'POST', corpo: { linhas: [{ cod, nome: inp.dataset.nome, diretor: 'Spini' }] } });
      tecs = await chamar('tecnicos'); desenharTecnicos();
      if (r.novos.length) mostrarPins(r.novos); else toast('Esse código já existia — nome atualizado.', 'ok');
    } catch (e) { tratarErro(e); }
  }));
}
const msgAcesso = (t, pin) => `Olá, ${t.nome.split(' ')[0]}! Agora os pedidos de amostras são feitos pelo site:\n${location.origin}\n\nSeu código: ${t.cod}\nSeu PIN: ${pin}\n\nDá para trocar o PIN depois de entrar.`;
async function novoPin(t) {
  if (!confirm(`Gerar um novo PIN para ${t.nome}? O PIN antigo deixa de funcionar.`)) return;
  try {
    const r = await chamar(`tecnicos/${t.cod}/pin`, { metodo: 'POST' });
    const c = abrirModal('Novo PIN gerado', `<p class="sub">${esc(t.nome)} · ${t.cod}</p><div class="pin-mostra tab">${r.pin}</div>
      <div class="aviso">Anote ou envie agora: por segurança, o PIN não aparece de novo.</div>
      <div class="acoes">${pilula('Copiar mensagem para WhatsApp', { id: 'cp' })}</div>`, { peq: true, sobr: 'Acesso do técnico' });
    $('#cp', c).onclick = () => copiar(msgAcesso(t, r.pin));
  } catch (e) { tratarErro(e); }
}
function editarTecnico(t) {
  const novo = !t; t = t || { cod: '', nome: '', gm: '', diretor: 'Spini', telefone: '', ativo: 1 };
  const c = abrirModal(novo ? 'Adicionar técnico' : 'Editar técnico', `<form id="f-t">
    <div class="linha"><div style="flex:0 0 8rem"><label>Código</label><input type="tel" id="t-cod" value="${t.cod}" ${novo ? 'required' : 'disabled'}></div>
    <div><label>Nome</label><input type="text" id="t-nome" value="${esc(t.nome)}" required></div></div>
    <div class="linha"><div><label>GM</label><input type="text" id="t-gm" value="${esc(t.gm || '')}"></div>
    <div><label>Quem aprova</label><select id="t-dir"><option value="">Spini ou Neidson</option><option ${t.diretor === 'Spini' ? 'selected' : ''}>Spini</option><option ${t.diretor === 'Neidson' ? 'selected' : ''}>Neidson</option></select></div></div>
    <label>Telefone</label><input type="tel" id="t-tel" value="${esc(t.telefone || '')}">
    ${novo ? '' : `<label class="check"><input type="checkbox" id="t-at" ${t.ativo ? 'checked' : ''}> Ativo (pode entrar e pedir)</label>`}
    <div class="acoes">${pilula('Salvar', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Técnico' });
  $('#f-t', c).onsubmit = async (e) => {
    e.preventDefault();
    const d = { cod: $('#t-cod').value, nome: $('#t-nome').value, gm: $('#t-gm').value, diretor: $('#t-dir').value, telefone: $('#t-tel').value };
    try {
      if (novo) {
        const r = await chamar('tecnicos/importar', { metodo: 'POST', corpo: { linhas: [d] } });
        if (r.novos.length) mostrarPins(r.novos); else { fecharModal(); toast('Técnico já existia — dados atualizados.', 'ok'); }
      } else { await chamar('tecnicos/' + t.cod, { metodo: 'POST', corpo: { ...d, ativo: $('#t-at').checked } }); fecharModal(); toast('Salvo!', 'ok'); }
      tecs = await chamar('tecnicos'); desenharTecnicos();
    } catch (er) { tratarErro(er); }
  };
}
function importarTecnicos() {
  const c = abrirModal('Importar lista de técnicos', `
    <p class="sub">Copie as colunas da planilha (Excel) e cole abaixo, nesta ordem:</p>
    <div class="grade" style="font-size:.85rem"><b style="font-weight:500">Código · Nome · GM · Quem aprova (Spini/Neidson) · Telefone</b></div>
    <p class="ajuda">Só Código e Nome são obrigatórios. Pode ter linha de cabeçalho. Quem já existe é atualizado e mantém o PIN.</p>
    <textarea id="imp" style="min-height:12rem;margin-top:.75rem" placeholder="19386	GABRIEL VINICIUS MIZAEL DE OLIVEIRA	SS-FERNANDO DF	Spini"></textarea>
    <div class="ajuda" id="prev"></div>
    <div class="acoes">${pilula('Importar', { id: 'ir' })}</div>`, { sobr: 'Planilha' });
  const parse = () => $('#imp', c).value.split(/\r?\n/).map((l) => l.split(/\t|;/).map((x) => x.trim()))
    .filter((p) => /^\d+$/.test(p[0]) && p[1]).map((p) => ({ cod: p[0], nome: p[1], gm: p[2] || '', diretor: p[3] || '', telefone: p[4] || '' }));
  $('#imp', c).oninput = () => { const l = parse(); $('#prev', c).textContent = l.length ? `${l.length} técnico(s) reconhecido(s). Primeiro: ${l[0].cod} - ${l[0].nome}` : ''; };
  $('#ir', c).onclick = async () => {
    const linhasImp = parse();
    if (!linhasImp.length) { toast('Não reconheci nenhuma linha. A primeira coluna precisa ser o código.', 'erro'); return; }
    try {
      const r = await chamar('tecnicos/importar', { metodo: 'POST', corpo: { linhas: linhasImp } });
      tecs = await chamar('tecnicos'); desenharTecnicos();
      if (r.novos.length) mostrarPins(r.novos, r.atualizados); else { fecharModal(); toast(`${r.atualizados} técnico(s) atualizado(s).`, 'ok'); }
    } catch (e) { tratarErro(e); }
  };
}
function mostrarPins(novos, atualizados = 0) {
  const c = abrirModal('PINs gerados', `
    <div class="aviso">Anote ou envie agora: por segurança os PINs não aparecem de novo. Se perder, é só gerar um novo PIN.</div>
    ${atualizados ? `<p class="sub" style="margin-top:.75rem">${atualizados} técnico(s) já existiam e foram atualizados (PIN mantido).</p>` : ''}
    <div class="cartao-tab tabela-wrap" style="margin-top:1rem"><table><thead><tr><th>Cód.</th><th>Nome</th><th>PIN</th><th></th></tr></thead><tbody>
    ${novos.map((n, i) => `<tr><td class="mono">${n.cod}</td><td>${esc(n.nome)}</td><td class="tab"><b>${n.pin}</b></td><td><button class="link-sub" data-i="${i}">Mensagem</button></td></tr>`).join('')}
    </tbody></table></div>
    <div class="acoes">${pilula('Copiar lista completa', { id: 'cp-todos' })}</div>`, { sobr: 'Acesso dos técnicos' });
  $('#cp-todos', c).onclick = () => copiar('Código\tNome\tPIN\n' + novos.map((n) => `${n.cod}\t${n.nome}\t${n.pin}`).join('\n'));
  $$('[data-i]', c).forEach((b) => (b.onclick = () => { const n = novos[+b.dataset.i]; copiar(msgAcesso(n, n.pin)); }));
}

async function telaUsuarios() {
  paginaInterna('Acessos', 'Usuários', 'Equipe de amostras, diretoria (Spini e Neidson) e administradores do painel.', '',
    `<div class="bloco"><div class="topo-b"><h3>Novo usuário</h3></div>
    <form id="f-u"><div class="linha"><div><label>Nome</label><input type="text" id="u-nome" required placeholder="Ex.: José Nelson"></div>
      <div><label>Login</label><input type="text" id="u-login" required autocapitalize="none" placeholder="ex.: jose.nelson"></div></div>
    <div class="linha"><div><label>Papel</label><select id="u-papel"><option value="equipe">Equipe de amostras</option><option value="diretor">Diretor (aprova)</option><option value="admin">Administrador</option></select></div>
      <div id="u-dir-box" class="oculto"><label>Diretor</label><select id="u-dir"><option>Spini</option><option>Neidson</option></select></div>
      <div><label>Senha inicial (mín. 6)</label><input type="text" id="u-senha" required minlength="6"></div></div>
    <div class="acoes">${pilula('Criar usuário', { tipo: 'submit' })}</div></form></div>
    <div class="cartao-tab tabela-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Papel</th><th></th></tr></thead><tbody id="tu"></tbody></table></div>`);
  $('#u-papel').onchange = (e) => $('#u-dir-box').classList.toggle('oculto', e.target.value !== 'diretor');
  $('#f-u').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await chamar('usuarios', { metodo: 'POST', corpo: { nome: $('#u-nome').value, login: $('#u-login').value, papel: $('#u-papel').value, diretor_de: $('#u-dir').value, senha: $('#u-senha').value } });
      toast('Usuário criado!', 'ok'); telaUsuarios();
    } catch (er) { tratarErro(er); }
  };
  try {
    const us = await chamar('usuarios');
    $('#tu').innerHTML = us.map((u) => `<tr style="${u.ativo ? '' : 'opacity:.5'}"><td><b>${esc(u.nome)}</b></td><td class="mono">${esc(u.login)}</td>
      <td>${{ admin: 'Administrador', equipe: 'Equipe', diretor: 'Diretor' + (u.diretor_de ? ' (' + esc(u.diretor_de) + ')' : '') }[u.papel]}${u.ativo ? '' : ' · inativo'}</td>
      <td style="white-space:nowrap;text-align:right"><button class="pilula clara peq" data-senha="${u.id}">Nova senha</button> <button class="pilula contorno peq" data-at="${u.id}" data-v="${u.ativo ? 0 : 1}">${u.ativo ? 'Desativar' : 'Ativar'}</button></td></tr>`).join('');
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
