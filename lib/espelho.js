// Leitura do espelho do orçamento gerado pelo Sankhya (PDF de texto, JasperReports/iText).
// Tira do PDF: orçamento, emissão, frete, parceiro e, por item, código, produto, volume, quantidade, preço unitário e total.
// Se algo não bater (soma dos totais diferente do SUB TOTAL, linha incompleta, formato desconhecido), devolve ok: false
// e o painel mostra só o PDF, para o diretor nunca ver um número errado sem aviso.

// bytes → texto (latin1), sem depender do TextDecoder (no Cloudflare ele só garante utf-8)
const dec = { decode: (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; } };

async function inflar(bytes) {
  const ds = new DecompressionStream('deflate');
  const w = ds.writable.getWriter();
  w.write(bytes); w.close();
  const partes = []; const r = ds.readable.getReader();
  for (;;) { const { value, done } = await r.read(); if (done) break; partes.push(value); }
  const n = partes.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n);
  let o = 0; for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
}

// localiza os "stream ... endstream" do arquivo e devolve o conteúdo de cada um (descomprimido quando der)
async function fluxos(bytes) {
  const txt = dec.decode(bytes), res = [];
  const re = /stream\r?\n/g; let m;
  while ((m = re.exec(txt))) {
    const ini = m.index + m[0].length, fim = txt.indexOf('endstream', ini);
    if (fim < 0) break;
    let corpo = bytes.subarray(ini, fim);
    while (corpo.length && (corpo[corpo.length - 1] === 10 || corpo[corpo.length - 1] === 13)) corpo = corpo.subarray(0, corpo.length - 1);
    const dic = txt.slice(Math.max(0, m.index - 300), m.index);
    try { res.push(dec.decode(/FlateDecode/.test(dic.slice(dic.lastIndexOf('<<'))) ? await inflar(corpo) : corpo)); } catch { /* imagem ou fluxo que não é texto */ }
    re.lastIndex = fim + 9;
  }
  return res;
}

// texto literal do PDF: (abc \( \) \\ \123)
function lerLiteral(s, i) {
  let out = '', nivel = 1;
  for (i++; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const n = s[++i];
      if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i]; out += String.fromCharCode(parseInt(o, 8)); }
      else out += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[n] ?? n;
    } else if (c === '(') { nivel++; out += c; }
    else if (c === ')') { if (--nivel === 0) return [out, i]; out += c; }
    else out += c;
  }
  return [out, i];
}

// pedaços de texto com a posição (x, y) de cada um
function pedacos(cont) {
  const res = []; let x = 0, y = 0, num = [];
  for (let i = 0; i < cont.length; i++) {
    const c = cont[i];
    if (c === '(') { const [t, j] = lerLiteral(cont, i); i = j; num = []; res.push({ x, y, t }); continue; }
    if (c === '[') { // [(a) 12 (b)] TJ
      let t = '', j = i + 1;
      while (j < cont.length && cont[j] !== ']') { if (cont[j] === '(') { const [p, k] = lerLiteral(cont, j); t += p; j = k; } j++; }
      i = j; num = []; res.push({ x, y, t }); continue;
    }
    if (/[\s]/.test(c)) continue;
    let j = i; while (j < cont.length && !/[\s()[\]<>/]/.test(cont[j])) j++;
    const tok = cont.slice(i, j) || c; i = Math.max(i, j - 1);
    if (/^-?[\d.]+$/.test(tok)) { num.push(parseFloat(tok)); continue; }
    if (tok === 'Tm' && num.length >= 6) { x = num[num.length - 2]; y = num[num.length - 1]; }
    else if (tok === 'Td' && num.length >= 2) { x += num[num.length - 2]; y += num[num.length - 1]; }
    num = [];
  }
  return res.filter((p) => p.t.trim()).map((p) => ({ ...p, t: p.t.replace(/\s+/g, ' ').trim() }));
}

const reais = (s) => { const m = /R\$\s*([\d.]+,\d{2})/.exec(s || ''); return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : null; };
const perto = (lista, x) => lista.reduce((m, p) => (!m || Math.abs(p.x - x) < Math.abs(m.x - x) ? p : m), null);
export const limparNome = (s) => s.replace(/\s*-?\s*NCM\s*:?\s*[\d.]*\s*$/i, '').replace(/\s*-\s*$/, '').replace(/\s+/g, ' ').trim();

function lerPagina(ps) {
  const cab = ps.find((p) => p.t === 'PRODUTO');
  if (!cab) return null;
  const col = (nome) => (ps.find((p) => p.t === nome && Math.abs(p.y - cab.y) < 2) || {}).x;
  const xUso = col('USO'), xVol = col('VOL.'), xQt = col('QT'), xUnit = col('PREÇO UNIT.'), xTot = col('TOTAL');
  if ([xUso, xVol, xQt, xUnit, xTot].some((v) => v == null)) return null;
  const sub = ps.find((p) => /^SUB TOTAL/.test(p.t));
  const yFim = sub ? sub.y + 2 : -1; // a linha do SUB TOTAL não entra no último item
  const corpo = ps.filter((p) => p.y < cab.y - 2 && p.y > yFim);
  const codigos = corpo.filter((p) => /^\d{1,7}$/.test(p.t) && p.x < cab.x - 40).sort((a, b) => b.y - a.y);
  const itens = codigos.map((c, i) => {
    const prox = codigos[i + 1], yMax = c.y + 3, yMin = prox ? prox.y + 3 : yFim;
    const faixa = corpo.filter((p) => p !== c && p.y <= yMax && p.y > yMin);
    const desc = faixa.filter((p) => p.x > c.x && p.x < xUso - 5).sort((a, b) => b.y - a.y).map((p) => p.t).join(' ');
    const vol = faixa.filter((p) => Math.abs(p.x - xVol) < 15 && /^[A-Z]{1,4}$/.test(p.t) && p.t !== 'R');
    const qt = faixa.filter((p) => Math.abs(p.x - xQt) < 20 && /^[\d.,]+$/.test(p.t));
    const din = faixa.filter((p) => /^R\$/.test(p.t));
    const unit = perto(din, xUnit), tot = perto(din, xTot);
    return {
      cod: Number(c.t), nome: limparNome(desc), vol: vol[0] ? vol[0].t : '',
      qtd: qt[0] ? Number(qt[0].t.replace(/\./g, '').replace(',', '.')) : null,
      unit: unit ? reais(unit.t) : null, total: tot && tot !== unit ? reais(tot.t) : null,
    };
  });
  const subVal = sub ? reais((perto(ps.filter((p) => Math.abs(p.y - sub.y) < 2 && /^R\$/.test(p.t)), sub.x + 90) || {}).t) : null;
  return { itens, subtotal: subVal };
}

export async function lerEspelhoSankhya(bytes) {
  try {
    const conteudos = (await fluxos(bytes)).filter((c) => /Tj|TJ/.test(c));
    const paginas = conteudos.map(pedacos);
    const todos = paginas.flat();
    const achar = (re) => (todos.find((p) => re.test(p.t)) || {}).t;
    const rotOrc = todos.find((p) => /Orçamento:/.test(p.t));
    const orcamento = rotOrc ? (todos.filter((p) => /^\d{5,}$/.test(p.t) && p.y < rotOrc.y && rotOrc.y - p.y < 20).sort((a, b) => b.y - a.y)[0] || {}).t : null;
    const emissao = (/(\d{2}\/\d{2}\/\d{4})/.exec(achar(/^\d{2}\/\d{2}\/\d{4}/) || '') || [])[1] || null;
    const frete = (/Frete:\s*(CIF|FOB)/i.exec(todos.map((p) => p.t).join(' ')) || [])[1] || null;
    const rotPar = todos.find((p) => p.t === 'Parceiro:');
    const parceiro = rotPar ? (todos.find((p) => p !== rotPar && Math.abs(p.y - rotPar.y) < 2 && p.x > rotPar.x) || {}).t || null : null;
    const lidas = paginas.map(lerPagina).filter(Boolean);
    const itens = lidas.flatMap((l) => l.itens);
    const subs = lidas.map((l) => l.subtotal).filter((v) => v != null);
    const subtotal = subs.length ? subs[subs.length - 1] : null;
    const soma = Math.round(itens.reduce((a, it) => a + (it.total || 0), 0) * 100) / 100;
    const linhasOk = itens.length > 0 && itens.every((it) => it.cod && it.nome && it.qtd > 0 && it.unit != null && it.total != null && Math.abs(it.qtd * it.unit - it.total) < 0.05);
    const ok = linhasOk && subtotal != null && Math.abs(soma - subtotal) < 0.05;
    return { ok, orcamento: orcamento || null, emissao, frete: frete ? frete.toUpperCase() : null, parceiro, itens, subtotal, soma };
  } catch (e) {
    return { ok: false, erro: String(e && e.message || e) };
  }
}
