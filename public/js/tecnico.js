// Tela do técnico (celular/notebook): login, nova solicitação e acompanhamento.
// Com ?equipe=1 a equipe usa a mesma tela para lançar um pedido em nome de um técnico.
const MODO_EQUIPE = new URLSearchParams(location.search).has('equipe');
const CH_TOKEN = MODO_EQUIPE ? 'tok_painel' : 'tok_tec';
const CH_RASCUNHO = MODO_EQUIPE ? 'rascunho_equipe' : 'rascunho_tec';
let token = ler(CH_TOKEN);
let eu = ler(CH_TOKEN + '_user');
let PRODUTOS = [], LINHAS = [];
let CARTEIRAS = null;      // carteira de clientes por técnico (planilha Monitorados)
let form = null;
let tecnicos = [];
let clientesRecentes = [];
let minhas = [];
const app = $('#app');

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

async function carregarProdutos() {
  if (PRODUTOS.length) return;
  try {
    PRODUTOS = await (await fetch('/data/produtos.json')).json();
    PRODUTOS.forEach((p) => (p.n = norm(p.c + ' ' + p.d)));
    LINHAS = [...new Set(PRODUTOS.flatMap((p) => p.l))].sort();
  } catch { toast('Não consegui carregar a lista de produtos.', 'erro'); }
}
async function carregarCarteiras() {
  if (CARTEIRAS) return;
  try { CARTEIRAS = (await (await fetch('/data/tecnicos_spini.json')).json()).carteiras; } catch { CARTEIRAS = {}; }
}
function carteiraDe(nome) {
  if (!CARTEIRAS || !nome) return [];
  const n = norm(nome);
  const k = Object.keys(CARTEIRAS).find((x) => x === n || x.startsWith(n) || n.startsWith(x));
  return k ? CARTEIRAS[k] : [];
}
const nomeTecnicoAtual = () => (MODO_EQUIPE ? (tecnicos.find((t) => t.id == form?.tecnico_id) || {}).nome : eu?.nome);

function sair() {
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
  : [{ id: 'inicio', rot: 'Início' }, { id: 'nova', rot: 'Nova solicitação' }, { id: 'lista', rot: 'Minhas solicitações' }, { id: 'pin', rot: 'Trocar senha', soMenu: true }, { id: 'sair', rot: 'Sair', soMenu: true }];
function ir(id) {
  if (id === '__inicio' || id === 'inicio') return MODO_EQUIPE ? novaSolicitacao(false) : telaInicio();
  if (id === 'nova') return novaSolicitacao(!!ler(CH_RASCUNHO));
  if (id === 'lista') { if ($('#minhas')) return rolarPara($('#minhas')); telaInicio().then(() => rolarPara($('#minhas'))); return; }
  if (id === 'pin') return trocarPin();
  if (id === 'painel') return (location.href = '/painel.html');
  if (id === 'sair') return sair();
}
function montarCab(ativo, fixo) {
  return cabecalhoHTML({ titulo: 'Amostras', sub: MODO_EQUIPE ? 'Lançamento pela equipe' : 'Área do técnico', itens: ITENS(), ativo, fixo });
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
    <div class="marca-dagua" data-r style="--y:20px;--d:300ms">START</div>
    <header class="cab"><div class="shell in-cab">
      <span class="marca"><img src="${LOGO}" alt="Start"><span>Amostras<small>Área do técnico</small></span></span>
      <div class="dir-cab"><div class="chip-vidro"><span class="r">Horário</span><b class="hora tab">--:--</b><span class="sep">•</span><b class="data">—</b></div></div>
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
          <p class="intro">Escolha o seu nome na lista e digite a senha de 4 números que a equipe de amostras te passou.</p>
          <label for="tec-login">Seu nome</label>
          <select id="tec-login" required><option value="">Carregando a lista…</option></select>
          <label for="pin">Senha (4 números)</label>
          <div class="campo-senha"><input id="pin" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password" placeholder="••••" required><button type="button" class="mostrar">Mostrar</button></div>
          ${pilula('Entrar', { tipo: 'submit', cls: 'escura cheia btn' })}
          <div class="rodape-l"><span>Seu nome não aparece ou esqueceu a senha? Fale com a equipe de amostras.</span></div>
        </form>
      </div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Pedido → Aprovação → Envio</span><span class="meio">Spini e Neidson aprovam</span><span>Start Química</span></div>
  </section>`;
  ligarMostrarSenha(app); atualizarRelogio(); revelar(app); iniciarBrilho($('#hero'));
  api('tecnicos-login').then((lista) => {
    const sel = $('#tec-login');
    sel.innerHTML = lista.length
      ? '<option value="">Selecione o seu nome</option>' + lista.map((t) => `<option value="${t.id}">${esc(t.nome)}${t.papel === "GM" ? " (GM)" : ""}</option>`).join('')
      : '<option value="">Nenhum técnico liberado ainda</option>';
    const ultimo = ler('ultimo_tec'); if (ultimo && lista.some((t) => t.id == ultimo)) { sel.value = ultimo; $('#pin').focus(); }
  }).catch(() => { $('#tec-login').innerHTML = '<option value="">Não consegui carregar a lista</option>'; });
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('#tec-login').value;
    if (!id) { toast('Selecione o seu nome na lista.', 'erro'); return; }
    const b = $('button[type=submit]', e.target); b.disabled = true;
    try {
      const r = await api('login/tecnico', { metodo: 'POST', corpo: { id, pin: $('#pin').value.trim() } });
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
  const rasc = ler(CH_RASCUNHO);
  const primeiro = eu && eu.nome ? eu.nome.split(' ')[0] : '';
  const nomeBonito = primeiro.charAt(0) + primeiro.slice(1).toLowerCase();
  app.innerHTML = `
  <section class="hero" id="hero" style="--alt-hero:92lvh">
    <div class="orbe a"></div><div class="orbe b"></div><div class="vinheta"></div>
    <div class="marca-dagua" data-r style="--y:20px;--d:300ms">START</div>
    ${montarCab('inicio')}
    <div class="shell conteudo">
      <div class="esq">
        <span class="sobr" data-r style="--d:200ms">Área do técnico${eu.cod ? ' · ' + eu.cod : ''}</span>
        <h1 class="titulo-hero rev">${linhas([`Olá, ${esc(nomeBonito)}.`, 'O que vamos', '<em>testar hoje?</em>'], 250)}</h1>
        <p class="texto-hero" data-r style="--d:650ms" id="resumo-txt">Carregando suas solicitações…</p>
        <div class="acoes" data-r style="--d:750ms;margin-top:0">
          ${pilula('Nova solicitação', { id: 'nova', cls: 'escura' })}
          <button class="pilula contorno" id="ver-lista">Minhas solicitações</button>
        </div>
        ${rasc ? `<div class="aviso" data-r style="--d:850ms;max-width:30rem">Você tem uma solicitação não enviada. <button class="link-sub" id="continuar">Continuar preenchendo</button></div>` : ''}
      </div>
      <div class="dir">
        <div class="cartao-hero" data-r style="--y:16px;--s:.96;--d:400ms">
          <div class="linha-c" id="carrossel">
            <div class="tile"><img src="${LOGO}" alt=""></div>
            <div class="painel"><div class="slot">${DICAS.map((d, i) => `<div class="item ${i ? 'antes' : ''}"><div class="cap">${d.cap}</div><div class="tt">${d.tt}</div></div>`).join('')}</div>
              <div class="rod"><div class="pontos">${DICAS.map((_, i) => `<span class="${i ? '' : 'at'}"></span>`).join('')}</div>
                <div class="setas"><button type="button" data-p="-1" aria-label="Anterior">${ICONES.voltar}</button><button type="button" data-p="1" aria-label="Próxima">${ICONES.seta}</button></div></div></div>
          </div>
        </div>
        <div class="grade-linhas" data-r style="--d:550ms"><div class="r">Linhas do catálogo</div>
          <ul>${['Profissional', 'Pós-obra', 'Qualifood', 'Qualimilk', 'Automotivo', '419 itens'].map((l) => `<li>${ICONES.ponto}${l}</li>`).join('')}</ul></div>
      </div>
    </div>
    <div class="shell barra-status" data-r style="--y:0;--d:900ms"><span>Técnico Start</span><span class="meio">Pedido → Aprovação → Envio</span><span style="display:inline-flex;gap:.5rem;align-items:center">Role para ver ${ICONES.baixo}</span></div>
  </section>

  <section class="shell secao cola" style="padding-top:2.5rem"><div class="painel-num" data-r style="--y:40px;--s:.99">
    <span class="sobr claro">Seus números</span>
    <h2 class="rev">${linhas(['Tudo o que você pediu,', 'em um só lugar.'], 120)}</h2>
    <ul class="nums" id="nums"></ul>
  </div></section>

  <section class="shell secao" id="minhas">
    <div class="cab-secao"><div><span class="sobr" data-r>Acompanhamento</span><h2 class="h2 rev">${linhas(['Minhas solicitações'], 120)}</h2></div>
      <button class="pilula contorno peq" id="trocar-pin">Trocar senha</button></div>
    <ul class="linhas" id="lista"><li class="vazio">Carregando…</li></ul>
  </section>

  ${rodapeHTML({ titulo: linhas(['Precisa de amostras?', 'Faça um pedido agora.'], 0, 100), botao: pilula('Nova solicitação', { id: 'nova2', cls: 'clara', seta: 'diag' }),
    colunas: [{ t: 'Pedidos', l: [{ id: 'nova', rot: 'Nova solicitação' }, { id: 'lista', rot: 'Minhas solicitações' }] }, { t: 'Conta', l: [{ id: 'pin', rot: 'Trocar senha' }, { id: 'sair', rot: 'Sair' }] }, { t: 'Ajuda', l: [{ id: 'inicio', rot: 'Como funciona' }] }] })}`;
  finalizar('inicio'); iniciarBrilho($('#hero'));
  $('#nova').onclick = () => novaSolicitacao(false);
  $('#nova2').onclick = () => novaSolicitacao(false);
  $('#ver-lista').onclick = () => rolarPara($('#minhas'));
  $('#trocar-pin').onclick = trocarPin;
  if (rasc) $('#continuar').onclick = () => novaSolicitacao(true);
  ligarCarrossel();
  try {
    minhas = await api('solicitacoes', { token });
    const n = (f) => minhas.filter(f).length;
    const and = n((s) => !['concluido', 'recusado', 'cancelado'].includes(s.status));
    $('#resumo-txt').textContent = and ? `Você tem ${and} solicitaç${and === 1 ? 'ão' : 'ões'} em andamento. Peça novas amostras ou acompanhe as etapas abaixo.` : 'Peça amostras e peças para seus testes e prospecções. A diretoria aprova e a equipe envia.';
    $('#nums').innerHTML = [
      [n((s) => s.status === 'aguardando_aprovacao'), 'Aguardando aprovação', 'amarelo'],
      [n((s) => ['aprovado', 'em_lancamento', 'lancado', 'separado'].includes(s.status)), 'Em separação', ''],
      [n((s) => ['faturado', 'concluido'].includes(s.status)), 'Faturadas / enviadas', ''],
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
function linhaSol(s, k) {
  return `<li data-r style="--y:24px;--d:${Math.min(k, 8) * 80}ms"><div class="item-sol" data-id="${s.id}">
    <span class="idx tab">#${s.id}</span>
    <div class="corpo"><div class="tit">${esc(s.clientes || '')}</div>
      <div class="meta"><span>Itens <b>${s.n_itens}</b></span><span>Teste <b>${fmtData(s.primeira_data_teste)}</b></span><span>Pedido <b>${fmtData(s.criado_em)}</b></span>${s.num_nota ? `<span>NF <b>${esc(s.num_nota)}</b></span>` : ''}</div>
      ${passosHTML(s.status)}</div>
    <div class="lado">${badge(s.status)}</div>
    <span class="bola-seta">${ICONES.diag}</span>
  </div></li>`;
}
async function verSolicitacao(id) {
  try {
    const s = await api('solicitacoes/' + id, { token });
    const corpo = abrirModal(`Solicitação #${s.id}`, `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">${badge(s.status)}<span class="sub">Feita em ${fmtDataHora(s.criado_em)}</span></div>
      ${passosHTML(s.status)}
      ${s.status === 'recusado' ? `<div class="aviso" style="margin-top:1rem"><b>Motivo da recusa:</b> ${esc(s.motivo_recusa)}</div>` : ''}
      ${s.aprovado_por || s.responsavel_nome || s.num_nota || s.data_necessaria ? `<div class="grade">
        ${s.aprovado_por ? `<div class="campo"><div class="rot">Aprovado por</div><div class="val">${esc(s.aprovado_por)}</div></div>` : ''}
        ${s.responsavel_nome ? `<div class="campo"><div class="rot">Quem está cuidando</div><div class="val">${esc(s.responsavel_nome)}</div></div>` : ''}
        ${s.num_nota ? `<div class="campo"><div class="rot">Nota fiscal</div><div class="val">${esc(s.num_nota)}</div></div>` : ''}
        ${s.data_necessaria ? `<div class="campo"><div class="rot">Receber até</div><div class="val">${fmtData(s.data_necessaria)}</div></div>` : ''}
      </div>` : '<div style="height:1rem"></div>'}
      ${s.clientes.map(blocoCliente).join('')}
      ${s.observacao ? `<p class="sub" style="margin-top:.75rem"><b>Observação:</b> ${esc(s.observacao)}</p>` : ''}
      <span class="rot-campo" style="margin-top:1.5rem">Andamento</span>
      ${historicoHTML(s.historico)}
      <div class="acoes">
        ${pilula('Repetir este pedido', { id: 'repetir', cls: 'escura' })}
        ${s.status === 'aguardando_aprovacao' ? '<button class="pilula vermelha peq" id="cancelar">Cancelar solicitação</button>' : ''}
      </div>`, { sobr: s.tipo === 'peca' ? 'Peças' : 'Amostras' });
    const c = $('#cancelar', corpo);
    if (c) c.onclick = async () => {
      if (!confirm('Cancelar esta solicitação?')) return;
      try { await api(`solicitacoes/${s.id}/acao`, { metodo: 'POST', token, corpo: { acao: 'cancelar' } }); fecharModal(); toast('Solicitação cancelada.', 'ok'); telaInicio(); }
      catch (e) { tratarErro(e); }
    };
    $('#repetir', corpo).onclick = async () => {
      fecharModal(); await carregarProdutos();
      novaSolicitacao(false, {
        tipo: s.tipo, data_necessaria: '', observacao: '',
        clientes: s.clientes.map((c) => ({ cod_cliente: c.cod_cliente, nome_cliente: c.nome_cliente, cidade: c.cidade, sem_cadastro: !c.cod_cliente, finalidade: c.finalidade, data_teste: '', motivo: c.motivo,
          itens: c.itens.map((i) => ({ cod_produto: i.cod_produto, descricao: i.descricao, qtd: i.qtd, unidade: i.unidade, fora_catalogo: !!i.fora_catalogo, emb: (PRODUTOS.find((p) => p.c === i.cod_produto) || {}).e })) })),
      });
    };
  } catch (e) { tratarErro(e); }
}
function trocarPin() {
  const corpo = abrirModal('Trocar senha', `
    <form id="f-pin"><label>Senha atual</label><input class="pin" type="password" inputmode="numeric" maxlength="4" id="pa" required>
    <label>Nova senha (4 números)</label><input class="pin" type="password" inputmode="numeric" maxlength="4" id="pn" required>
    <div class="acoes">${pilula('Salvar nova senha', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Segurança' });
  $('#f-pin', corpo).onsubmit = async (e) => {
    e.preventDefault();
    try { await api('tecnico/pin', { metodo: 'POST', token, corpo: { pinAtual: $('#pa').value, pinNovo: $('#pn').value } }); fecharModal(); toast('Senha alterada!', 'ok'); }
    catch (er) { tratarErro(er); }
  };
}

// ---------------- formulário ----------------
const clienteVazio = () => ({ cod_cliente: '', nome_cliente: '', cidade: '', sem_cadastro: false, finalidade: 'teste', data_teste: '', motivo: '', itens: [] });
async function novaSolicitacao(continuar, base) {
  await Promise.all([carregarProdutos(), carregarCarteiras()]);
  form = base || (continuar && ler(CH_RASCUNHO)) || { tecnico_id: '', tipo: 'amostra', data_necessaria: '', observacao: '', clientes: [clienteVazio()] };
  if (MODO_EQUIPE && !tecnicos.length) { try { tecnicos = await api('tecnicos', { token }); } catch (e) { return tratarErro(e); } }
  if (!MODO_EQUIPE) api('clientes-recentes', { token }).then((r) => { clientesRecentes = r; atualizarListasClientes(); }).catch(() => {});
  desenharForm();
}
const salvarRascunho = () => guardar(CH_RASCUNHO, form);

function desenharForm() {
  app.innerHTML = `
  ${montarCab('nova', true)}
  <div class="shell" style="max-width:52rem;padding-top:2rem;padding-bottom:3rem">
    ${MODO_EQUIPE ? '' : `<button class="link-sub" id="voltar" style="display:inline-flex;gap:.4rem;align-items:center;text-decoration:none">${ICONES.voltar} Voltar ao início</button>`}
    <div style="margin:1.25rem 0 2rem">
      <span class="sobr borda" data-r>${MODO_EQUIPE ? 'Lançamento pela equipe' : 'Nova solicitação'}</span>
      <h1 class="h2 rev" style="margin-top:1rem">${linhas(['O que você precisa', 'para os seus testes?'], 100)}</h1>
      <p class="sub" data-r style="--d:300ms;margin-top:.8rem;max-width:36rem">Preencha um bloco para cada cliente: código, data do teste e os itens. A maioria dos técnicos pede o produto em 5L (1 unidade).</p>
    </div>
    ${MODO_EQUIPE ? `<div class="bloco"><div class="topo-b"><h3><span class="num">${ICONES.ponto}</span>Técnico</h3></div>
      <label for="tec">Nome do técnico</label>
      <select id="tec"><option value="">Selecione o técnico</option>${tecnicos.filter((t) => t.ativo).map((t) => `<option value="${t.id}" ${t.id == form.tecnico_id ? 'selected' : ''}>${esc(t.nome)}${t.cod ? ' · ' + t.cod : ''}</option>`).join('')}</select>
      ${!tecnicos.length ? '<p class="ajuda">Nenhum técnico cadastrado ainda. Cadastre no painel, aba Técnicos.</p>' : ''}</div>` : ''}
    <div class="bloco"><div class="topo-b"><h3>Tipo do pedido</h3></div>
      <div class="seg" id="tipo" style="margin-top:.75rem">
        <button type="button" data-v="amostra" class="${form.tipo === 'amostra' ? 'ativo' : ''}">Amostras</button>
        <button type="button" data-v="peca" class="${form.tipo === 'peca' ? 'ativo' : ''}">Peças / materiais</button>
      </div></div>
    <div id="clientes"></div>
    <button class="pilula contorno cheia" id="add-cli" style="justify-content:center;margin-bottom:1rem">${ICONES.mais} Adicionar outro cliente</button>
    <div class="bloco"><div class="topo-b"><h3>Entrega e observações</h3></div>
      <div class="linha"><div><label for="data-nec">Precisa receber até (opcional)</label><input type="date" id="data-nec" min="${hojeISO()}" value="${esc(form.data_necessaria)}"></div></div>
      <label for="obs">Observação (opcional)</label>
      <textarea id="obs" placeholder="Ex.: entregar junto com o pedido do cliente, enviar para outro endereço…">${esc(form.observacao)}</textarea>
    </div>
    <div class="acoes" style="justify-content:space-between">
      <span class="ajuda">O rascunho fica salvo neste aparelho até você enviar.</span>
      ${pilula('Revisar e enviar', { id: 'revisar', cls: 'escura', seta: 'diag' })}
    </div>
  </div>`;
  finalizar('nova');
  const v = $('#voltar'); if (v) v.onclick = () => { salvarRascunho(); telaInicio(); };
  $$('#tipo button').forEach((b) => (b.onclick = () => { form.tipo = b.dataset.v; salvarRascunho(); $$('#tipo button').forEach((x) => x.classList.toggle('ativo', x === b)); }));
  $('#add-cli').onclick = () => { form.clientes.push(clienteVazio()); salvarRascunho(); desenharClientes(); rolarPara($$('.cliente').at(-1)); };
  $('#data-nec').onchange = (e) => { form.data_necessaria = e.target.value; salvarRascunho(); };
  $('#obs').oninput = (e) => { form.observacao = e.target.value; salvarRascunho(); };
  if (MODO_EQUIPE) $('#tec').onchange = (e) => { form.tecnico_id = parseInt(e.target.value, 10) || ''; salvarRascunho(); desenharClientes(); };
  $('#revisar').onclick = revisar;
  desenharClientes();
}

function opcoesClientes() {
  const m = new Map();
  carteiraDe(nomeTecnicoAtual()).forEach(([c, n]) => m.set(String(c), n));
  clientesRecentes.forEach((c) => c.cod_cliente && !m.has(c.cod_cliente) && m.set(c.cod_cliente, c.nome_cliente));
  return m;
}
function atualizarListasClientes() {
  const m = opcoesClientes();
  let dl1 = $('#cli-cod'), dl2 = $('#cli-nome');
  if (!dl1) { dl1 = document.createElement('datalist'); dl1.id = 'cli-cod'; document.body.appendChild(dl1); }
  if (!dl2) { dl2 = document.createElement('datalist'); dl2.id = 'cli-nome'; document.body.appendChild(dl2); }
  dl1.innerHTML = [...m].map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join('');
  dl2.innerHTML = [...m].map(([c, n]) => `<option value="${esc(n)}">${esc(c)}</option>`).join('');
}

function desenharClientes() {
  const box = $('#clientes');
  const temCarteira = carteiraDe(nomeTecnicoAtual()).length > 0;
  box.innerHTML = form.clientes.map((c, i) => `
  <div class="cliente bloco" data-i="${i}">
    <div class="topo-b"><h3><span class="num">${i + 1}</span>Cliente</h3>
      ${form.clientes.length > 1 ? `<button class="remover" data-rem-cli="${i}">Remover</button>` : ''}</div>
    <div class="linha">
      <div style="flex:0 0 9rem;min-width:8rem"><label>Cód. do cliente</label>
        <input type="tel" inputmode="numeric" data-f="cod_cliente" value="${esc(c.cod_cliente)}" ${c.sem_cadastro ? 'disabled placeholder="—"' : 'placeholder="Ex.: 442072"'} list="cli-cod"></div>
      <div><label>Nome do cliente</label><input type="text" data-f="nome_cliente" value="${esc(c.nome_cliente)}" placeholder="Ex.: Tocantins Sup" list="cli-nome"></div>
    </div>
    <div class="dica-cli" data-dica>${temCarteira && !c.sem_cadastro ? 'Digite o código ou o nome: os clientes da sua carteira aparecem para escolher.' : ''}</div>
    <label class="check"><input type="checkbox" data-f="sem_cadastro" ${c.sem_cadastro ? 'checked' : ''}> Cliente ainda não tem cadastro (prospecção)</label>
    ${c.sem_cadastro ? `<label>Cidade / UF</label><input type="text" data-f="cidade" value="${esc(c.cidade)}" placeholder="Ex.: Goiânia - GO">` : ''}
    <span class="rot-campo">Para quê?</span>
    <div class="chips" data-fin>${Object.entries(FINALIDADE).map(([k, v]) => `<button type="button" class="chip ${c.finalidade === k ? 'ativo' : ''}" data-v="${k}">${v}</button>`).join('')}</div>
    <div class="linha">
      <div><label>Data do teste</label><input type="date" data-f="data_teste" min="${hojeISO(-30)}" value="${esc(c.data_teste)}"></div>
      <div style="flex:2"><label>Por que esse teste? (opcional)</label><input type="text" data-f="motivo" value="${esc(c.motivo)}" placeholder="Ex.: troca de fornecedor, reclamação do produto atual…"></div>
    </div>
    <span class="rot-campo" style="margin-top:1.5rem">Itens</span>
    <div class="busca-prod">
      <input type="search" class="busca" placeholder="Buscar produto por nome ou código…" autocomplete="off">
      <div class="chips filtros" style="margin-top:.6rem">
        <button type="button" class="chip ativo" data-l="">Todos</button>
        <button type="button" class="chip" data-l="5L">Só 5L</button>
        ${LINHAS.map((l) => `<button type="button" class="chip" data-l="${esc(l)}">${esc(l)}</button>`).join('')}
      </div>
      <div class="resultados oculto"></div>
    </div>
    <div class="itens-sel">${c.itens.map((it, j) => itemHTML(it, j)).join('') || '<div class="ajuda">Nenhum item ainda. Busque acima.</div>'}</div>
    <div class="acoes" style="margin-top:.75rem">
      <button type="button" class="link-sub" data-outro>+ Item que não está na lista</button>
      ${i > 0 && form.clientes[i - 1].itens.length ? '<button type="button" class="link-sub" data-copiar>Copiar itens do cliente anterior</button>' : ''}
    </div>
  </div>`).join('');
  atualizarListasClientes();
  $$('.cliente', box).forEach((el) => ligarCliente(el, form.clientes[+el.dataset.i]));
  $$('[data-rem-cli]', box).forEach((b) => (b.onclick = () => {
    if (!confirm('Remover este cliente e os itens dele?')) return;
    form.clientes.splice(+b.dataset.remCli, 1); salvarRascunho(); desenharClientes();
  }));
}
const soCaixa = (desc) => /\b(CX|CAIXA)\b/i.test(String(desc || '')); // produto vendido só em caixa
function itemHTML(it, j) {
  const multi = it.emb && it.emb.tipo === 'multi';
  return `<div class="it" data-j="${j}">
    <div class="desc">${esc(it.descricao)}<small>${it.cod_produto ? 'Cód. ' + it.cod_produto : 'Fora do catálogo'}</small></div>
    <div class="ctrl">
      <div class="qtd"><button type="button" data-q="-1" aria-label="Menos">−</button><input type="number" min="1" step="1" value="${fmtQtd(it.qtd)}" data-qv aria-label="Quantidade"><button type="button" data-q="1" aria-label="Mais">+</button></div>
      <div class="seg">
        ${soCaixa(it.descricao) ? '' : `<button type="button" data-u="UN" class="${it.unidade === 'UN' ? 'ativo' : ''}">${multi ? 'Unid. ' + esc(it.emb.vol) : 'Unidade'}</button>`}
        <button type="button" data-u="CX" class="${it.unidade === 'CX' ? 'ativo' : ''}">${multi ? 'Caixa ' + it.emb.n + 'x' + esc(it.emb.vol) : 'Caixa'}</button>
      </div>
      <button type="button" class="rem" data-rem>Remover</button>
    </div></div>`;
}
function ligarCliente(el, c) {
  $$('[data-f]', el).forEach((inp) => {
    const f = inp.dataset.f;
    const ev = inp.type === 'checkbox' || inp.type === 'date' ? 'change' : 'input';
    inp.addEventListener(ev, () => {
      c[f] = inp.type === 'checkbox' ? inp.checked : inp.value;
      const m = opcoesClientes();
      if (f === 'cod_cliente' && m.has(inp.value.trim())) {
        c.nome_cliente = m.get(inp.value.trim()); $('[data-f=nome_cliente]', el).value = c.nome_cliente;
        $('[data-dica]', el).textContent = '✓ Cliente encontrado na sua carteira.';
      }
      if (f === 'nome_cliente') {
        const achado = [...m].find(([, n]) => n === inp.value);
        if (achado) { c.cod_cliente = achado[0]; $('[data-f=cod_cliente]', el).value = achado[0]; $('[data-dica]', el).textContent = '✓ Cliente encontrado na sua carteira.'; }
      }
      salvarRascunho();
      if (f === 'sem_cadastro') { if (c.sem_cadastro) c.cod_cliente = ''; desenharClientes(); }
    });
  });
  $$('[data-fin] .chip', el).forEach((b) => (b.onclick = () => { c.finalidade = b.dataset.v; salvarRascunho(); $$('[data-fin] .chip', el).forEach((x) => x.classList.toggle('ativo', x === b)); }));
  const busca = $('.busca', el), res = $('.resultados', el);
  let filtro = '';
  const mostrar = () => {
    const termos = norm(busca.value).split(/\s+/).filter(Boolean);
    if (!termos.length && !filtro) { res.classList.add('oculto'); return; }
    let lista = PRODUTOS.filter((p) => termos.every((t) => p.n.includes(t)));
    if (filtro === '5L') lista = lista.filter((p) => p.e && p.e.vol === '5L');
    else if (filtro) lista = lista.filter((p) => p.l.includes(filtro));
    res.innerHTML = lista.slice(0, 40).map((p) => `<div class="res" data-c="${p.c}"><span class="cod">${p.c}</span><div><div>${esc(p.d)}</div><div class="lin">${esc(p.l.join(' · '))}</div></div></div>`).join('')
      || `<div class="res" data-outro-busca><span>Nada encontrado. <b>Adicionar "${esc(busca.value)}" como item fora da lista</b></span></div>`;
    if (lista.length > 40) res.innerHTML += `<div class="res sub">Mostrando 40 de ${lista.length}. Digite mais para filtrar.</div>`;
    res.classList.remove('oculto');
  };
  busca.addEventListener('input', mostrar);
  busca.addEventListener('focus', () => { if (busca.value) mostrar(); });
  $$('.filtros .chip', el).forEach((b) => (b.onclick = () => { filtro = b.dataset.l; $$('.filtros .chip', el).forEach((x) => x.classList.toggle('ativo', x === b)); mostrar(); }));
  res.addEventListener('click', (e) => {
    const r = e.target.closest('.res'); if (!r) return;
    if (r.hasAttribute('data-outro-busca')) { adicionarOutro(c, busca.value); return; }
    if (!r.dataset.c) return;
    const p = PRODUTOS.find((x) => x.c == r.dataset.c);
    const ja = c.itens.find((i) => i.cod_produto === p.c);
    if (ja) ja.qtd = Number(ja.qtd) + 1;
    else c.itens.push({ cod_produto: p.c, descricao: p.d, qtd: 1, unidade: soCaixa(p.d) ? 'CX' : 'UN', fora_catalogo: false, emb: p.e });
    salvarRascunho(); toast(ja ? 'Quantidade aumentada' : 'Item adicionado', 'ok');
    busca.value = ''; res.classList.add('oculto'); redesenharItens(el, c); busca.focus();
  });
  $('[data-outro]', el).onclick = () => adicionarOutro(c, '');
  const cp = $('[data-copiar]', el);
  if (cp) cp.onclick = () => {
    const ant = form.clientes[+el.dataset.i - 1];
    ant.itens.forEach((it) => { if (!c.itens.find((x) => x.cod_produto && x.cod_produto === it.cod_produto)) c.itens.push({ ...it }); });
    salvarRascunho(); redesenharItens(el, c);
  };
  ligarItens(el, c);
}
function redesenharItens(el, c) {
  $('.itens-sel', el).innerHTML = c.itens.map((it, j) => itemHTML(it, j)).join('') || '<div class="ajuda">Nenhum item ainda. Busque acima.</div>';
  ligarItens(el, c);
}
function ligarItens(el, c) {
  $$('.it', el).forEach((row) => {
    const it = c.itens[+row.dataset.j];
    const inp = $('[data-qv]', row);
    $$('[data-q]', row).forEach((b) => (b.onclick = () => { it.qtd = Math.max(1, Number(it.qtd) + Number(b.dataset.q)); inp.value = fmtQtd(it.qtd); salvarRascunho(); }));
    inp.onchange = () => { it.qtd = Math.max(1, Math.min(999, Number(inp.value.replace(',', '.')) || 1)); inp.value = fmtQtd(it.qtd); salvarRascunho(); };
    $$('[data-u]', row).forEach((b) => (b.onclick = () => { it.unidade = b.dataset.u; $$('[data-u]', row).forEach((x) => x.classList.toggle('ativo', x === b)); salvarRascunho(); }));
    $('[data-rem]', row).onclick = () => { c.itens.splice(+row.dataset.j, 1); salvarRascunho(); redesenharItens(el, c); };
  });
}
function adicionarOutro(c, texto) {
  const corpo = abrirModal('Item fora da lista', `
    <form id="f-outro"><p class="sub">Use para produtos novos ou peças que não aparecem na busca.</p>
    <label>Código (se souber)</label><input type="tel" inputmode="numeric" id="o-cod">
    <label>Descrição</label><input type="text" id="o-desc" value="${esc(texto)}" required placeholder="Ex.: Sabão querosene Azulim 2L">
    <div class="acoes">${pilula('Adicionar item', { tipo: 'submit' })}</div></form>`, { peq: true, sobr: 'Novo item' });
  $('#o-desc', corpo).focus();
  $('#f-outro', corpo).onsubmit = (e) => {
    e.preventDefault();
    const cod = parseInt($('#o-cod').value, 10) || null;
    const p = cod && PRODUTOS.find((x) => x.c === cod);
    c.itens.push(p ? { cod_produto: p.c, descricao: p.d, qtd: 1, unidade: soCaixa(p.d) ? 'CX' : 'UN', fora_catalogo: false, emb: p.e }
      : { cod_produto: cod, descricao: $('#o-desc').value.trim().toUpperCase(), qtd: 1, unidade: 'UN', fora_catalogo: true });
    salvarRascunho(); fecharModal(); desenharClientes();
  };
}
function validar() {
  if (MODO_EQUIPE && !form.tecnico_id) return 'Escolha o técnico.';
  for (const [i, c] of form.clientes.entries()) {
    const n = `Cliente ${i + 1}: `;
    if (!c.sem_cadastro && !/^\d+$/.test(String(c.cod_cliente).trim())) return n + 'informe o código do cliente (ou marque "ainda não tem cadastro").';
    if (!c.nome_cliente.trim()) return n + 'informe o nome do cliente.';
    if (c.sem_cadastro && !c.cidade.trim()) return n + 'informe a cidade.';
    if (!c.data_teste) return n + 'informe a data do teste.';
    if (!c.itens.length) return n + 'adicione pelo menos um item.';
  }
  return '';
}
function revisar() {
  const msg = validar();
  if (msg) { toast(msg, 'erro'); return; }
  const tec = MODO_EQUIPE ? tecnicos.find((t) => t.id == form.tecnico_id) : null;
  const corpo = abrirModal('Confira antes de enviar', `
    <div class="grade">
      ${tec ? `<div class="campo"><div class="rot">Técnico</div><div class="val">${esc(tec.nome)}${tec.cod ? ' · ' + tec.cod : ''}</div></div>` : ''}
      <div class="campo"><div class="rot">Tipo</div><div class="val">${form.tipo === 'peca' ? 'Peças / materiais' : 'Amostras'}</div></div>
      ${form.data_necessaria ? `<div class="campo"><div class="rot">Receber até</div><div class="val">${fmtData(form.data_necessaria)}</div></div>` : ''}
    </div>
    ${form.clientes.map((c) => blocoCliente({ ...c, cod_cliente: c.sem_cadastro ? '' : c.cod_cliente })).join('')}
    ${form.observacao ? `<p class="sub"><b>Observação:</b> ${esc(form.observacao)}</p>` : ''}
    <div class="acoes" style="justify-content:space-between"><button class="link-sub" id="editar">Voltar e corrigir</button>${pilula('Enviar solicitação', { id: 'enviar', cls: 'escura', seta: 'diag' })}</div>`, { sobr: 'Revisão' });
  $('#editar', corpo).onclick = () => fecharModal();
  $('#enviar', corpo).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; $('span', b).textContent = 'Enviando…';
    try {
      const r = await api('solicitacoes', { metodo: 'POST', token, corpo: form });
      guardar(CH_RASCUNHO, null); fecharModal(); telaOk(r.id);
    } catch (er) { tratarErro(er); b.disabled = false; $('span', b).textContent = 'Enviar solicitação'; }
  };
}
function telaOk(id) {
  app.innerHTML = `${montarCab('nova', true)}
  <div class="shell" style="max-width:34rem;padding-block:4rem;text-align:center">
    <div class="selo-ok" data-r><img src="${LOGO}" alt=""></div>
    <span class="sobr" data-r style="--d:100ms;margin-top:1.5rem">Solicitação enviada</span>
    <div class="resumo-num h2 rev" style="font-size:4.5rem;margin:.5rem 0">${linhas([`#${id}`], 150)}</div>
    <h2 class="h2" data-r style="--d:250ms;font-size:1.75rem">Pedido recebido!</h2>
    <p class="sub" data-r style="--d:350ms;margin:.75rem auto 0;max-width:32ch">Ele foi para aprovação da diretoria. Você acompanha cada etapa (aprovado, lançado, separado, faturado) aqui no site.</p>
    <div class="acoes" data-r style="--d:450ms;justify-content:center">
      ${MODO_EQUIPE ? `<a class="pilula escura seta" href="/painel.html"><span>Ir para o painel</span><span class="bola">${ICONES.seta}</span></a><button class="pilula contorno" id="outra">Lançar outra</button>`
        : pilula('Ver minhas solicitações', { id: 'inicio', cls: 'escura' })}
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
  if (MODO_EQUIPE) novaSolicitacao(!!ler(CH_RASCUNHO)); else telaInicio();
});
