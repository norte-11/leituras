// Telas e navegação do app.

import { CONFIG } from './config.js';
import { api, DEMO } from './backend.js';
import { TIPOS, avaliar, serie, rateio, mesLocal } from './calculo.js';
import * as fila from './fila.js';

/* ------------------------------------------------------------------ */
/* utilidades                                                          */
/* ------------------------------------------------------------------ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n, d = 3) => (n === null || n === undefined || isNaN(n)) ? '—' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d });
const dataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const data = (iso) => new Date(iso).toLocaleDateString('pt-BR');
const un = (m) => TIPOS[m?.tipo || 'agua'].unidade;
const mesAtual = () => mesLocal(new Date().toISOString());
const nomeMes = (mes) => { const [y, m] = mes.split('-'); const s = new Date(+y, +m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
function parseNum(s) {
  s = String(s ?? '').trim().replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return s === '' ? NaN : Number(s);
}
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

function toast(msg, tipo = 'info') {
  const t = document.createElement('div');
  t.className = 'toast toast--' + tipo; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 3800);
}

function modal({ titulo, corpo, acoes = '<button class="btn" data-fechar>Fechar</button>', aoAbrir }) {
  const w = document.createElement('div');
  w.className = 'modal';
  w.innerHTML = `<div class="modal__box" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <h2>${esc(titulo)}</h2><div class="modal__corpo">${corpo}</div><div class="modal__acoes">${acoes}</div></div>`;
  const fechar = () => { w.remove(); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') fechar(); };
  w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-fechar]')) fechar(); });
  document.addEventListener('keydown', esc_);
  $('#modais').appendChild(w);
  if (aoAbrir) aoAbrir(w, fechar);
  return fechar;
}
function confirmar(titulo, texto, rotulo = 'Confirmar') {
  return new Promise((ok) => {
    modal({
      titulo, corpo: `<p>${esc(texto)}</p>`,
      acoes: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn--perigo" id="sim">${esc(rotulo)}</button>`,
      aoAbrir: (w, fechar) => { $('#sim', w).onclick = () => { fechar(); ok(true); }; w.addEventListener('click', (e) => { if (e.target.closest('[data-fechar]') || e.target === w) ok(false); }); },
    });
  });
}

/** Reduz a foto (celulares geram 4–12 MB) para ~200 KB, mantendo os dígitos legíveis. */
async function comprimir(file, max = 1400, q = 0.72) {
  let fonte;
  try { fonte = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    fonte = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); });
  }
  const w = fonte.width, h = fonte.height, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
}

/* ------------------------------------------------------------------ */
/* estado e cache local                                                */
/* ------------------------------------------------------------------ */

const S = { perfil: null, medidores: [], leituras: [], pendentes: [] };
const CK = 'leituras-cache-v1';
const isAdmin = () => S.perfil?.papel === 'admin';

function salvarCache() {
  // guarda só as 8 últimas leituras de cada medidor: é o que a validação em campo precisa
  const porMed = {};
  for (const l of S.leituras) (porMed[l.medidor] = porMed[l.medidor] || []).push(l);
  const enxuto = Object.values(porMed).flatMap((ls) => ls.slice(-8)).map(({ foto, ...r }) => r);
  try { localStorage.setItem(CK, JSON.stringify({ perfil: S.perfil, medidores: S.medidores, leituras: enxuto, em: Date.now() })); } catch { /* sem espaço: segue sem cache */ }
}
function lerCache() {
  try { return JSON.parse(localStorage.getItem(CK)) || null; } catch { return null; }
}

async function carregarMedidores() {
  try { S.medidores = await api.medidores(); salvarCache(); }
  catch (e) { const c = lerCache(); if (c) S.medidores = c.medidores; else throw e; }
}
async function carregarLeituras(medidor = null) {
  try {
    const ls = await api.leituras(medidor ? { medidor } : {});
    if (medidor) S.leituras = S.leituras.filter((l) => l.medidor !== medidor).concat(ls);
    else S.leituras = ls;
    salvarCache();
  } catch (e) {
    const c = lerCache(); if (c && !S.leituras.length) S.leituras = c.leituras;
    if (!medidor) throw e;
  }
}
/** Leituras conhecidas + as que estão na fila deste aparelho (ainda não enviadas). */
function historicoDe(codigo) {
  const fila_ = S.pendentes.filter((p) => p.leitura.medidor === codigo).map((p) => p.leitura);
  const ids = new Set(S.leituras.map((l) => l.client_id));
  return S.leituras.filter((l) => l.medidor === codigo).concat(fila_.filter((l) => !ids.has(l.client_id)));
}
const medidorPor = (codigo) => S.medidores.find((m) => m.codigo.toLowerCase() === String(codigo).toLowerCase());

/* ------------------------------------------------------------------ */
/* casca: topo, navegação, pendências                                   */
/* ------------------------------------------------------------------ */

const view = () => $('#view');

function pintarTopo(rota) {
  $('#marca-nome').textContent = CONFIG.NOME_EMPRESA;
  const nav = $('#nav');
  if (!S.perfil) { nav.innerHTML = ''; $('#usuario').hidden = true; return; }
  const itens = isAdmin()
    ? [['painel', 'Painel'], ['medidores', 'Medidores'], ['etiquetas', 'Etiquetas'], ['inicio', 'Campo']]
    : [['inicio', 'Medidores']];
  nav.innerHTML = itens.map(([r, t]) => `<a href="#/${r}" class="${rota === r ? 'ativo' : ''}">${t}</a>`).join('');
  $('#usuario').hidden = false;
  $('#usuario-nome').textContent = S.perfil.nome;
}
function pintarPendencias(n) {
  const c = $('#pend');
  c.hidden = !n;
  c.textContent = `${n} leitura${n === 1 ? '' : 's'} aguardando envio`;
}

/* ------------------------------------------------------------------ */
/* rotas                                                               */
/* ------------------------------------------------------------------ */

function rotaAtual() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return { nome: p[0] || '', params: p.slice(1) };
}
async function rotear() {
  const { nome, params } = rotaAtual();
  if (!S.perfil) { telaLogin(); return; }
  let r = nome;
  if (r === 'm' || r === 'medidor') r = 'leitura';
  if (!r) r = isAdmin() ? 'painel' : 'inicio';
  if (['painel', 'medidores', 'etiquetas'].includes(r) && !isAdmin()) r = 'inicio';
  pintarTopo(r === 'leitura' ? '' : r);
  view().innerHTML = '<div class="carregando"><span class="spin"></span></div>';
  window.scrollTo(0, 0);
  try {
    if (r === 'leitura') await telaLeitura(params[0] || '');
    else if (r === 'painel') await telaPainel();
    else if (r === 'medidores') await telaMedidores();
    else if (r === 'etiquetas') await telaEtiquetas();
    else await telaInicio();
  } catch (e) {
    console.error(e);
    view().innerHTML = `<div class="vazio"><b>Não foi possível abrir esta tela</b><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`;
  }
}

/* ---------------- login ---------------- */

function telaLogin() {
  pintarTopo('');
  view().innerHTML = `<section class="estreito">
    <div class="cartao login">
      <h1>Entrar</h1>
      <p class="mudo">Use o e-mail e a senha que a administração cadastrou para você. Você só precisa entrar uma vez neste celular.</p>
      <form id="f-login">
        <label for="email">E-mail</label><input id="email" type="email" autocomplete="username" required>
        <label for="senha">Senha</label><input id="senha" type="password" autocomplete="current-password" required>
        <button class="btn btn--pri btn--largo">Entrar</button>
        <p id="erro-login" class="alerta alerta--erro" hidden></p>
      </form>
    </div></section>`;
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter || $('#f-login button'); b.disabled = true; b.textContent = 'Entrando…';
    try {
      await api.entrar($('#email').value, $('#senha').value);
      await iniciarSessao();
    } catch (er) {
      const p = $('#erro-login'); p.hidden = false; p.textContent = er.message;
      b.disabled = false; b.textContent = 'Entrar';
    }
  };
}

/* ---------------- início do técnico ---------------- */

async function telaInicio() {
  await carregarMedidores();
  carregarLeituras().catch(() => {}).then(() => desenharLista());
  const mes = mesAtual();
  view().innerHTML = `<section class="faixa">
    <p class="chapeu">Olá, ${esc(S.perfil.nome.split(' ')[0])}</p>
    <h1>Aponte a câmera do celular para o QR code do medidor</h1>
    <p class="mudo">O formulário abre com a loja já identificada. Se a etiqueta estiver danificada, escolha o medidor abaixo.</p>
    </section>
    <section class="faixa faixa--sem-topo">
      <div class="linha-entre"><h2>Medidores · ${esc(nomeMes(mes))}</h2><span class="mudo" id="resumo-lista"></span></div>
      <input id="busca" type="search" placeholder="Buscar loja ou código" aria-label="Buscar loja ou código">
      <div id="lista" class="lista"></div>
    </section>`;
  $('#busca').oninput = desenharLista;
  desenharLista();

  function desenharLista() {
    const el = $('#lista'); if (!el) return;
    const q = ($('#busca').value || '').toLowerCase().trim();
    const ativos = S.medidores.filter((m) => m.ativo !== false);
    const status = (m) => historicoDe(m.codigo).some((l) => mesLocal(l.lido_em) === mes);
    const lista = ativos.filter((m) => !q || (m.loja + ' ' + m.codigo + ' ' + (m.local || '')).toLowerCase().includes(q))
      .sort((a, b) => status(a) - status(b) || a.loja.localeCompare(b.loja, 'pt-BR'));
    const feitos = ativos.filter(status).length;
    $('#resumo-lista').textContent = `${feitos} de ${ativos.length} lidos`;
    el.innerHTML = lista.length ? lista.map((m) => {
      const ok = status(m);
      return `<a class="item" href="#/m/${encodeURIComponent(m.codigo)}">
        <span class="item__ico item__ico--${esc(m.tipo || 'agua')}" aria-hidden="true"></span>
        <span class="item__txt"><b>${esc(m.loja)}</b><small>${esc(m.codigo)}${m.local ? ' · ' + esc(m.local) : ''}</small></span>
        <span class="selo ${ok ? 'selo--ok' : 'selo--pend'}">${ok ? 'Lido' : 'Pendente'}</span></a>`;
    }).join('') : '<p class="mudo">Nenhum medidor encontrado.</p>';
  }
}

/* ---------------- formulário de leitura (o que o QR abre) ---------------- */

async function telaLeitura(codigo) {
  if (!S.medidores.length) await carregarMedidores();
  let m = medidorPor(codigo);
  if (!m) { await carregarMedidores().catch(() => {}); m = medidorPor(codigo); }
  if (!m) {
    view().innerHTML = `<div class="vazio"><b>Medidor não encontrado</b><p>O código <b>${esc(codigo)}</b> não está cadastrado${navigator.onLine ? '' : ' neste celular (sem internet agora)'}. Avise a administração.</p><a class="btn" href="#/inicio">Ver lista de medidores</a></div>`;
    return;
  }
  const u = un(m);
  view().innerHTML = `<section class="estreito leitura">
    <p class="chapeu">${esc(TIPOS[m.tipo || 'agua'].nome)} · ${esc(m.codigo)}</p>
    <h1>${esc(m.loja)}</h1>
    ${m.local ? `<p class="mudo">${esc(m.local)}</p>` : ''}
    ${m.ativo === false ? '<p class="alerta alerta--aviso">Este medidor está desativado. Confirme com a administração antes de registrar.</p>' : ''}
    <div class="mostrador" aria-hidden="true"><div id="rolos" class="rolos"></div><small>${esc(u)}</small></div>
    <form id="f-leit" novalidate>
      <div id="ultima" class="info"></div>
      <label for="valor">Leitura atual (${esc(u)})</label>
      <input id="valor" class="valor" inputmode="decimal" autocomplete="off" placeholder="Digite os números do visor">
      <div id="aval"></div>
      <div id="ocorr" hidden>
        <p class="rot">O que aconteceu?</p>
        <label class="opcao"><input type="radio" name="oc" value="erro"> Digitei errado — vou corrigir</label>
        <label class="opcao"><input type="radio" name="oc" value="virada"> O relógio virou (passou do número máximo)</label>
        <label class="opcao"><input type="radio" name="oc" value="troca"> O ${m.tipo === 'energia' ? 'medidor' : 'hidrômetro'} foi trocado</label>
      </div>
      <label class="opcao" id="conf-w" hidden><input type="checkbox" id="conf"> Conferi o visor e a leitura está correta</label>
      <p class="rot">Foto do visor${CONFIG.FOTO_OBRIGATORIA ? '' : ' (opcional)'}</p>
      <label class="foto" for="foto"><input id="foto" type="file" accept="image/*" capture="environment">
        <span id="foto-txt">Tirar foto do medidor</span><img id="foto-prev" alt="" hidden></label>
      <label for="obs">Observação <span class="mudo" id="obs-req">(opcional)</span></label>
      <textarea id="obs" rows="2" maxlength="300" placeholder="Ex.: visor embaçado, loja fechada…"></textarea>
      <button class="btn btn--pri btn--largo" id="enviar" disabled>Enviar leitura</button>
      <p class="mudo pequeno" id="motivo"></p>
    </form></section>`;

  let foto = null;
  const hist = () => historicoDe(m.codigo);
  const refs = { valor: $('#valor'), conf: $('#conf'), obs: $('#obs') };

  function rolos(v) {
    const ok = isFinite(v) && v >= 0;
    const dig = Math.max(4, Number(m.digitos) || 6);
    const ip = ok ? String(Math.floor(v)).padStart(dig, '0') : '-'.repeat(dig);
    const dp = ok ? String(Math.round((v % 1) * 100)).padStart(2, '0').slice(0, 2) : '--';
    $('#rolos').innerHTML = [...ip].map((c) => `<b>${esc(c)}</b>`).join('') + '<i></i>' + [...dp].map((c) => `<b class="v">${esc(c)}</b>`).join('');
  }

  function avaliarTela() {
    const h = hist();
    const v = parseNum(refs.valor.value);
    rolos(v);
    const oc = ($('input[name=oc]:checked') || {}).value || 'normal';
    const ocUsada = oc === 'virada' || oc === 'troca' ? oc : 'normal';
    const base = avaliar({ medidor: m, historico: h, valor: isFinite(v) ? v : 0, ocorrencia: 'normal', limitePct: CONFIG.ALERTA_PCT });
    $('#ultima').innerHTML = base.anteriorData && h.length
      ? `Última leitura: <b>${num(base.anterior)} ${esc(u)}</b> em ${esc(data(base.anteriorData))}`
      : `Leitura inicial cadastrada: <b>${num(base.anterior)} ${esc(u)}</b>`;
    let msgs = [], precisaConf = false, precisaObs = false, bloqueia = !isFinite(v) || v < 0;
    const r = isFinite(v) ? avaliar({ medidor: m, historico: h, valor: v, ocorrencia: ocUsada, limitePct: CONFIG.ALERTA_PCT }) : null;
    const menor = isFinite(v) && v < base.anterior;
    $('#ocorr').hidden = !menor;
    if (!menor) $$('input[name=oc]').forEach((x) => { x.checked = false; });
    if (menor) {
      if (oc === 'normal' || oc === 'erro') { bloqueia = true; msgs.push(['erro', `A leitura é <b>menor</b> que a anterior (${num(base.anterior)}). Confira os números. Se não foi erro de digitação, diga o que aconteceu.`]); }
      if (oc === 'troca') { precisaObs = true; msgs.push(['aviso', 'Hidrômetro trocado: esta leitura vira a nova base. Anote na observação o número do medidor antigo e a leitura final dele, se souber.']); }
      if (oc === 'virada' && r) msgs.push(['info', `Consumo considerando a virada: <b>${num(r.consumo)} ${esc(u)}</b>.`]);
    } else if (r) {
      msgs.push(['info', `Consumo desde a última leitura: <b>${num(r.consumo)} ${esc(u)}</b>${r.porDia != null ? ` · ${num(r.porDia, 2)} ${esc(u)}/dia` : ''}`]);
      if (r.nivel === 'aviso') { precisaConf = true; msgs.push(['aviso', `${esc(r.msg)} Média: ${num(r.media, 2)} ${esc(u)}/dia. Confira se não sobrou ou faltou um dígito.`]); }
    }
    $('#aval').innerHTML = msgs.map(([t, h_]) => `<p class="alerta alerta--${t}">${h_}</p>`).join('');
    $('#conf-w').hidden = !precisaConf; if (!precisaConf) refs.conf.checked = false;
    $('#obs-req').textContent = precisaObs ? '(obrigatória)' : '(opcional)';
    const faltas = [];
    if (!isFinite(v)) faltas.push('a leitura');
    if (precisaConf && !refs.conf.checked) faltas.push('a confirmação');
    if (precisaObs && refs.obs.value.trim().length < 3) faltas.push('a observação');
    if (CONFIG.FOTO_OBRIGATORIA && !foto) faltas.push('a foto');
    const pode = !bloqueia && !faltas.length;
    $('#enviar').disabled = !pode;
    $('#motivo').textContent = pode || bloqueia && isFinite(v) ? '' : 'Falta ' + faltas.join(', ').replace(/, ([^,]*)$/, ' e $1') + '.';
    return { v, r, ocUsada, precisaConf };
  }

  refs.valor.addEventListener('input', avaliarTela);
  refs.conf.addEventListener('change', avaliarTela);
  refs.obs.addEventListener('input', avaliarTela);
  $$('input[name=oc]').forEach((x) => x.addEventListener('change', () => { if (x.value === 'erro') { refs.valor.focus(); refs.valor.select(); } avaliarTela(); }));
  $('#foto').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#foto-txt').textContent = 'Processando foto…';
    try {
      foto = await comprimir(f);
      const img = $('#foto-prev'); img.src = URL.createObjectURL(foto); img.hidden = false;
      $('#foto-txt').textContent = 'Trocar foto';
    } catch { foto = null; $('#foto-txt').textContent = 'Não foi possível usar essa foto. Tente de novo.'; }
    avaliarTela();
  });

  $('#f-leit').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { v, r, ocUsada } = avaliarTela();
    if ($('#enviar').disabled) return;
    $('#enviar').disabled = true; $('#enviar').textContent = 'Salvando…';
    const leitura = {
      client_id: uuid(), medidor: m.codigo, valor: v, lido_em: new Date().toISOString(),
      ocorrencia: ocUsada, obs: refs.obs.value.trim(),
      alerta: ocUsada === 'troca' ? 'medidor trocado' : ocUsada === 'virada' ? 'virada do relógio' : (r && r.nivel === 'aviso' ? r.msg : ''),
    };
    try {
      await fila.adicionar({ client_id: leitura.client_id, leitura, foto });
      S.pendentes = await fila.listar();
      await fila.enviarPendentes();
      S.pendentes = await fila.listar();
      const ficou = S.pendentes.some((p) => p.client_id === leitura.client_id);
      if (!ficou) S.leituras.push({ ...leitura, id: leitura.client_id, autor: S.perfil.id });
      salvarCache();
      telaSucesso(m, leitura, r, ficou);
    } catch (er) {
      toast('Não foi possível salvar: ' + er.message, 'erro');
      $('#enviar').disabled = false; $('#enviar').textContent = 'Enviar leitura';
    }
  });

  avaliarTela();
  if (navigator.onLine) carregarLeituras(m.codigo).then(() => { if ($('#f-leit')) avaliarTela(); });
}

function telaSucesso(m, l, r, naFila) {
  view().innerHTML = `<section class="estreito"><div class="cartao sucesso">
    <svg width="68" height="68" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${naFila ? 'var(--aviso)' : 'var(--ok)'}"/><path d="M7 12.5l3.2 3.2L17.5 8" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <h1>${naFila ? 'Leitura guardada no celular' : 'Leitura enviada'}</h1>
    <p class="grande">${esc(m.loja)}<br><b>${num(l.valor)} ${esc(un(m))}</b></p>
    ${r && r.consumo != null ? `<p class="mudo">Consumo desde a anterior: ${num(r.consumo)} ${esc(un(m))}</p>` : ''}
    ${naFila ? '<p class="alerta alerta--aviso">Sem conexão agora. Ela será enviada sozinha quando o celular tiver internet — não precisa fazer nada.</p>' : ''}
    <a class="btn btn--pri btn--largo" href="#/inicio">Próximo medidor</a>
  </div></section>`;
}

/* ---------------- painel da administração ---------------- */

let filtroPainel = { mes: mesAtual(), tipo: 'agua' };

async function telaPainel() {
  await Promise.all([carregarMedidores(), carregarLeituras()]);
  const { mes, tipo } = filtroPainel;
  const u = TIPOS[tipo].unidade;
  const R = rateio(S.medidores, S.leituras, mes, tipo);
  const ativos = S.medidores.filter((m) => m.ativo !== false && (m.tipo || 'agua') === tipo);
  const leitMes = R.porMedidor.flatMap((p) => p.leituras.map((l) => ({ ...l, m: p.medidor }))).sort((a, b) => b.lido_em.localeCompare(a.lido_em));
  const alertas = leitMes.filter((l) => l.alerta || l.consumo === null);
  const max = Math.max(...R.linhas.map((l) => l.consumo), 1e-9);

  view().innerHTML = `<section class="faixa">
    <div class="linha-entre topo-painel">
      <div><p class="chapeu">Rateio de ${esc(TIPOS[tipo].nome.toLowerCase())}</p><h1>${esc(nomeMes(mes))}</h1></div>
      <div class="filtros">
        <div><label for="f-mes">Mês</label><input type="month" id="f-mes" value="${esc(mes)}"></div>
        <div><label for="f-tipo">Tipo</label><select id="f-tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${k === tipo ? 'selected' : ''}>${t.nome}</option>`).join('')}</select></div>
        <button class="btn btn--pri" id="exportar">Exportar Excel</button>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi kpi--destaque"><small>Consumo total</small><b>${num(R.total, 2)} <span>${esc(u)}</span></b></div>
      <div class="kpi"><small>Medidores lidos</small><b>${R.porMedidor.length} <span>de ${ativos.length}</span></b></div>
      <div class="kpi ${R.pendentes.length ? 'kpi--aviso' : ''}"><small>Pendentes</small><b>${R.pendentes.length}</b></div>
      <div class="kpi ${alertas.length ? 'kpi--aviso' : ''}"><small>Leituras com alerta</small><b>${alertas.length}</b></div>
    </div></section>

    <section class="faixa faixa--sem-topo grade-painel">
      <div class="cartao">
        <h2>Rateio por loja</h2>
        ${R.linhas.length ? `<div class="barras">${R.linhas.map((l) => `<div class="barra">
          <span class="barra__nome">${esc(l.loja)}</span>
          <span class="barra__trilho"><span style="width:${(l.consumo / max * 100).toFixed(1)}%"></span></span>
          <span class="barra__val">${num(l.consumo, 2)} ${esc(u)}</span><span class="barra__pct">${num(l.pct * 100, 1)}%</span></div>`).join('')}</div>`
          : '<p class="mudo">Nenhuma leitura neste mês.</p>'}
        ${R.inconsistentes.length ? `<p class="alerta alerta--erro">${R.inconsistentes.length} leitura(s) menor(es) que a anterior sem justificativa ficaram fora do cálculo. Corrija na lista abaixo.</p>` : ''}
        <p class="mudo pequeno">O consumo de cada leitura (atual − anterior) conta no mês em que ela foi feita.</p>
      </div>
      <div class="cartao">
        <h2>Pendentes no mês</h2>
        ${R.pendentes.length ? `<ul class="pend">${R.pendentes.map((m) => `<li><b>${esc(m.loja)}</b><small>${esc(m.codigo)}${m.local ? ' · ' + esc(m.local) : ''}</small></li>`).join('')}</ul>
          <button class="btn btn--sm" id="copiar-pend">Copiar lista</button>` : '<p class="mudo">Todos os medidores ativos foram lidos.</p>'}
      </div>
    </section>

    <section class="faixa faixa--sem-topo">
      <h2>Leituras do mês</h2>
      ${leitMes.length ? `<div class="tabela-w"><table class="tabela empilha"><thead><tr>
        <th>Data</th><th>Loja</th><th>Medidor</th><th class="n">Anterior</th><th class="n">Atual</th><th class="n">Consumo</th><th>Responsável</th><th>Alerta / obs.</th><th></th></tr></thead>
        <tbody>${leitMes.map((l) => `<tr class="${l.consumo === null ? 'linha-erro' : ''}">
          <td>${esc(dataHora(l.lido_em))}</td><td>${esc(l.m.loja)}</td><td>${esc(l.medidor)}</td>
          <td class="n">${num(l.anterior)}</td><td class="n">${num(l.valor)}</td><td class="n">${l.consumo === null ? '<span class="selo selo--erro">inconsistente</span>' : num(l.consumo)}</td>
          <td data-autor="${esc(l.autor || '')}">—</td>
          <td>${l.alerta ? `<span class="selo selo--aviso">${esc(l.alerta)}</span> ` : ''}${esc(l.obs || '')}</td>
          <td class="acoes">${l.foto ? `<button class="btn btn--sm" data-foto="${esc(l.id)}">Foto</button>` : ''}<button class="btn btn--sm" data-edit="${esc(l.id)}">Editar</button></td></tr>`).join('')}</tbody></table></div>`
        : '<p class="mudo">Nenhuma leitura neste mês.</p>'}
    </section>`;

  $('#f-mes').onchange = (e) => { filtroPainel.mes = e.target.value || mesAtual(); telaPainel(); };
  $('#f-tipo').onchange = (e) => { filtroPainel.tipo = e.target.value; telaPainel(); };
  $('#exportar').onclick = () => exportarExcel(R, mes, tipo, leitMes);
  const cp = $('#copiar-pend');
  if (cp) cp.onclick = async () => {
    const t = `Pendentes de leitura – ${nomeMes(mes)}:\n` + R.pendentes.map((m) => `• ${m.loja} (${m.codigo})${m.local ? ' – ' + m.local : ''}`).join('\n');
    try { await navigator.clipboard.writeText(t); toast('Lista copiada. Cole no WhatsApp da equipe.', 'ok'); } catch { toast('Não foi possível copiar.', 'erro'); }
  };
  $$('[data-foto]').forEach((b) => b.onclick = () => verFoto(leitMes.find((l) => l.id === b.dataset.foto)));
  $$('[data-edit]').forEach((b) => b.onclick = () => editarLeitura(leitMes.find((l) => l.id === b.dataset.edit)));
  const ids = [...new Set(leitMes.map((l) => l.autor).filter(Boolean))];
  api.nomes(ids).then((n) => $$('[data-autor]').forEach((td) => { td.textContent = n[td.dataset.autor] || (td.dataset.autor ? 'Usuário' : '—'); })).catch(() => {});
}

async function verFoto(l) {
  const url = await api.fotoUrl(l.foto).catch(() => null);
  modal({
    titulo: `${l.m.loja} · ${dataHora(l.lido_em)}`,
    corpo: url ? `<img src="${esc(url)}" alt="Foto do visor do medidor" class="foto-grande"><p>Registrado: <b>${num(l.valor)} ${esc(un(l.m))}</b></p>` : '<p>Foto indisponível.</p>',
  });
}

function editarLeitura(l) {
  modal({
    titulo: `Editar leitura — ${l.m.loja}`,
    corpo: `<p class="mudo">${esc(dataHora(l.lido_em))} · anterior ${num(l.anterior)} ${esc(un(l.m))}</p>
      <label for="e-valor">Leitura (${esc(un(l.m))})</label><input id="e-valor" inputmode="decimal" value="${esc(String(l.valor).replace('.', ','))}">
      <label for="e-oc">Ocorrência</label><select id="e-oc">
        <option value="normal">Normal</option><option value="virada">Virada do relógio</option><option value="troca">Medidor trocado (nova base)</option></select>
      <label for="e-obs">Observação</label><textarea id="e-obs" rows="2">${esc(l.obs || '')}</textarea>`,
    acoes: `<button class="btn btn--perigo-txt" id="e-del">Excluir</button><span class="espaco"></span><button class="btn" data-fechar>Cancelar</button><button class="btn btn--pri" id="e-salvar">Salvar</button>`,
    aoAbrir: (w, fechar) => {
      $('#e-oc', w).value = l.ocorrencia || 'normal';
      $('#e-salvar', w).onclick = async () => {
        const v = parseNum($('#e-valor', w).value);
        if (!isFinite(v) || v < 0) { toast('Leitura inválida.', 'erro'); return; }
        const oc = $('#e-oc', w).value;
        const alerta = oc === 'troca' ? 'medidor trocado' : oc === 'virada' ? 'virada do relógio' : (l.alerta && !/trocado|virada/.test(l.alerta) ? l.alerta : '');
        try { await api.atualizarLeitura(l.id, { valor: v, ocorrencia: oc, obs: $('#e-obs', w).value.trim(), alerta: alerta ? alerta + (/\(editada\)/.test(alerta) ? '' : ' (editada)') : 'editada pela administração' }); fechar(); toast('Leitura atualizada.', 'ok'); telaPainel(); }
        catch (e) { toast(e.message, 'erro'); }
      };
      $('#e-del', w).onclick = async () => {
        fechar();
        if (!(await confirmar('Excluir leitura?', `${l.m.loja}: ${num(l.valor)} em ${dataHora(l.lido_em)}. Isso não pode ser desfeito.`, 'Excluir'))) return;
        try { await api.excluirLeitura(l.id); toast('Leitura excluída.', 'ok'); telaPainel(); } catch (e) { toast(e.message, 'erro'); }
      };
    },
  });
}

function exportarExcel(R, mes, tipo, leitMes) {
  const u = TIPOS[tipo].unidade;
  const rat = [['Mês', 'Loja', 'Medidor(es)', `Leitura inicial (${u})`, `Leitura final (${u})`, `Consumo (${u})`, '% do rateio']];
  for (const l of R.linhas) {
    const ms = l.medidores;
    rat.push([mes, l.loja, ms.map((p) => p.medidor.codigo).join(', '),
      ms.length === 1 ? ms[0].inicio : '', ms.length === 1 ? ms[0].fim : '', l.consumo, +(l.pct * 100).toFixed(2)]);
  }
  rat.push([mes, 'TOTAL', '', '', '', R.total, R.total ? 100 : 0]);
  const det = [['Data', 'Loja', 'Medidor', `Anterior (${u})`, `Atual (${u})`, `Consumo (${u})`, 'Ocorrência', 'Alerta', 'Observação']];
  for (const l of leitMes.slice().reverse()) det.push([dataHora(l.lido_em), l.m.loja, l.medidor, l.anterior, Number(l.valor), l.consumo, l.ocorrencia || 'normal', l.alerta || '', l.obs || '']);
  const pend = [['Loja', 'Medidor', 'Local'], ...R.pendentes.map((m) => [m.loja, m.codigo, m.local || ''])];
  const nome = `rateio-${tipo}-${mes}`;
  if (window.XLSX) {
    const wb = XLSX.utils.book_new();
    const add = (aoa, n, larg) => { const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = larg.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, n); };
    add(rat, 'Rateio', [9, 32, 22, 16, 16, 14, 12]);
    add(det, 'Leituras', [16, 32, 14, 14, 14, 14, 12, 30, 40]);
    add(pend, 'Pendentes', [32, 14, 24]);
    if (window.claude && window.claude.use) { // dentro do Claude: download pela permissão da página
      window.claude.use('downloads').then((dl) => {
        if (!dl) { toast('Download indisponível nesta visualização.', 'erro'); return; }
        return dl.save({ filename: nome + '.xlsx', data: new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' })) });
      }).catch((e) => { if (e && e.code !== 'declined') toast('Não foi possível baixar.', 'erro'); });
      return;
    }
    XLSX.writeFile(wb, nome + '.xlsx');
  } else {
    const csv = rat.map((r) => r.map((c) => typeof c === 'number' ? String(c).replace('.', ',') : `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = nome + '.csv'; a.click();
  }
  toast('Planilha gerada.', 'ok');
}

/* ---------------- medidores ---------------- */

async function telaMedidores() {
  await Promise.all([carregarMedidores(), carregarLeituras().catch(() => {})]);
  view().innerHTML = `<section class="faixa">
    <div class="linha-entre"><div><p class="chapeu">Cadastro</p><h1>Medidores</h1></div>
      <div class="filtros"><button class="btn" id="importar">Importar lista</button><button class="btn btn--pri" id="novo">Novo medidor</button></div></div>
    <input id="busca" type="search" placeholder="Buscar loja, código ou local" aria-label="Buscar medidor">
    <div id="tab"></div></section>`;
  const desenhar = () => {
    const q = $('#busca').value.toLowerCase().trim();
    const ls = S.medidores.filter((m) => !q || (m.loja + ' ' + m.codigo + ' ' + (m.local || '')).toLowerCase().includes(q));
    $('#tab').innerHTML = ls.length ? `<div class="tabela-w"><table class="tabela empilha"><thead><tr><th>Código</th><th>Loja</th><th>Local</th><th>Tipo</th><th class="n">Última leitura</th><th>Situação</th><th></th></tr></thead><tbody>
      ${ls.map((m) => { const s = serie(m, S.leituras); const u_ = s[s.length - 1]; return `<tr>
        <td><b>${esc(m.codigo)}</b></td><td>${esc(m.loja)}</td><td>${esc(m.local || '')}</td><td>${esc(TIPOS[m.tipo || 'agua'].nome)}</td>
        <td class="n">${u_ ? `${num(u_.valor)} ${esc(un(m))} <small class="mudo">${esc(data(u_.lido_em))}</small>` : '—'}</td>
        <td>${m.ativo === false ? '<span class="selo">Inativo</span>' : '<span class="selo selo--ok">Ativo</span>'}</td>
        <td class="acoes"><a class="btn btn--sm" href="#/m/${encodeURIComponent(m.codigo)}">Ler</a><button class="btn btn--sm" data-ed="${esc(m.codigo)}">Editar</button></td></tr>`; }).join('')}
      </tbody></table></div>` : `<div class="vazio"><b>${S.medidores.length ? 'Nada encontrado' : 'Nenhum medidor cadastrado'}</b><p>Cadastre um a um ou importe a lista de uma planilha.</p></div>`;
    $$('[data-ed]').forEach((b) => b.onclick = () => formMedidor(medidorPor(b.dataset.ed)));
  };
  $('#busca').oninput = desenhar;
  $('#novo').onclick = () => formMedidor(null);
  $('#importar').onclick = importarMedidores;
  desenhar();
}

function formMedidor(m) {
  const novo = !m; m = m || { codigo: '', loja: '', local: '', tipo: 'agua', digitos: 6, leitura_inicial: 0, ativo: true };
  modal({
    titulo: novo ? 'Novo medidor' : `Editar ${m.codigo}`,
    corpo: `<div class="form-grade">
      <div><label for="m-cod">Código (o mesmo da etiqueta)</label><input id="m-cod" value="${esc(m.codigo)}" ${novo ? '' : 'disabled'} placeholder="SNS0TL10" maxlength="40"></div>
      <div><label for="m-loja">Loja</label><input id="m-loja" value="${esc(m.loja)}" placeholder="Choperia Brahma"></div>
      <div><label for="m-local">Local do medidor</label><input id="m-local" value="${esc(m.local || '')}" placeholder="Corredor técnico 1"></div>
      <div><label for="m-tipo">Tipo</label><select id="m-tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}">${t.nome}</option>`).join('')}</select></div>
      <div><label for="m-dig">Dígitos inteiros do visor</label><input id="m-dig" inputmode="numeric" value="${esc(m.digitos || 6)}"></div>
      <div><label for="m-ini">Leitura inicial</label><input id="m-ini" inputmode="decimal" value="${esc(String(m.leitura_inicial ?? 0).replace('.', ','))}"></div>
    </div>
    <label class="opcao"><input type="checkbox" id="m-ativo" ${m.ativo !== false ? 'checked' : ''}> Ativo (entra na lista de pendentes)</label>
    <p class="mudo pequeno">A leitura inicial é a base do primeiro consumo. Use a última leitura conhecida antes de começar a usar o sistema.</p>`,
    acoes: `${novo ? '' : '<button class="btn btn--perigo-txt" id="m-del">Excluir</button>'}<span class="espaco"></span><button class="btn" data-fechar>Cancelar</button><button class="btn btn--pri" id="m-ok">Salvar</button>`,
    aoAbrir: (w, fechar) => {
      $('#m-tipo', w).value = m.tipo || 'agua';
      $('#m-ok', w).onclick = async () => {
        const codigo = $('#m-cod', w).value.trim().toUpperCase().replace(/\s+/g, '');
        const reg = {
          codigo, loja: $('#m-loja', w).value.trim(), local: $('#m-local', w).value.trim(), tipo: $('#m-tipo', w).value,
          digitos: parseInt($('#m-dig', w).value, 10) || 6, leitura_inicial: parseNum($('#m-ini', w).value || '0'), ativo: $('#m-ativo', w).checked,
        };
        if (!/^[A-Z0-9._-]{2,40}$/.test(codigo)) return toast('Código: use só letras, números, ponto, hífen ou _.', 'erro');
        if (!reg.loja) return toast('Informe a loja.', 'erro');
        if (!isFinite(reg.leitura_inicial) || reg.leitura_inicial < 0) return toast('Leitura inicial inválida.', 'erro');
        if (novo && medidorPor(codigo)) return toast('Já existe um medidor com esse código.', 'erro');
        try { await api.salvarMedidores([reg]); fechar(); toast('Medidor salvo.', 'ok'); telaMedidores(); } catch (e) { toast(e.message, 'erro'); }
      };
      const d = $('#m-del', w);
      if (d) d.onclick = async () => {
        fechar();
        if (!(await confirmar('Excluir medidor?', `${m.loja} (${m.codigo}). Se ele já tiver leituras, desative em vez de excluir.`, 'Excluir'))) return;
        try { await api.excluirMedidor(m.codigo); toast('Medidor excluído.', 'ok'); telaMedidores(); } catch (e) { toast(e.message, 'erro'); }
      };
    },
  });
}

function importarMedidores() {
  modal({
    titulo: 'Importar medidores',
    corpo: `<p>Copie as colunas da sua planilha e cole abaixo, <b>uma linha por medidor</b>, nesta ordem:</p>
      <p><code>Código · Loja · Local · Leitura inicial · Tipo (água/energia)</code></p>
      <p class="mudo pequeno">Só código e loja são obrigatórios. Pode colar direto do Excel (separado por tabulação) ou usar ponto e vírgula. Códigos que já existem são atualizados.</p>
      <textarea id="imp" rows="9" placeholder="SNS0TL10	Choperia Brahma	Corredor técnico 1	1520	água"></textarea>
      <p id="imp-prev" class="mudo pequeno"></p>`,
    acoes: '<button class="btn" data-fechar>Cancelar</button><button class="btn btn--pri" id="imp-ok" disabled>Importar</button>',
    aoAbrir: (w, fechar) => {
      let regs = [];
      $('#imp', w).oninput = (e) => {
        regs = []; const erros = [];
        e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
          const c = l.split(/\t|;/).map((x) => x.trim());
          if (/^c[óo]digo$/i.test(c[0])) return;
          const codigo = (c[0] || '').toUpperCase().replace(/\s+/g, '');
          if (!/^[A-Z0-9._-]{2,40}$/.test(codigo) || !c[1]) { erros.push(i + 1); return; }
          const ini = parseNum(c[3] || '0');
          regs.push({ codigo, loja: c[1], local: c[2] || '', leitura_inicial: isFinite(ini) ? ini : 0, tipo: /energ|luz|kwh/i.test(c[4] || '') ? 'energia' : 'agua', ativo: true, digitos: 6 });
        });
        $('#imp-prev', w).textContent = `${regs.length} medidor(es) prontos${erros.length ? ` · linhas ignoradas: ${erros.join(', ')}` : ''}`;
        $('#imp-ok', w).disabled = !regs.length;
      };
      $('#imp-ok', w).onclick = async () => {
        try {
          // preserva digitos/ativo de quem já existe
          const lista = regs.map((r) => { const e = medidorPor(r.codigo); return e ? { ...e, ...r, digitos: e.digitos, ativo: e.ativo } : r; });
          await api.salvarMedidores(lista); fechar(); toast(`${lista.length} medidor(es) importados.`, 'ok'); telaMedidores();
        } catch (e) { toast(e.message, 'erro'); }
      };
    },
  });
}

/* ---------------- etiquetas com QR ---------------- */

function qrSvg(texto) {
  if (typeof window.qrcode !== 'function') return '<p class="mudo">Gerador de QR não carregou (sem internet?).</p>';
  const q = window.qrcode(0, 'M'); q.addData(texto); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}
const linkMedidor = (codigo) => location.href.split('#')[0] + '#/m/' + encodeURIComponent(codigo);

async function telaEtiquetas() {
  await carregarMedidores();
  view().innerHTML = `<section class="faixa nao-imprime">
    <div class="linha-entre"><div><p class="chapeu">Impressão</p><h1>Etiquetas com QR code</h1></div>
      <div class="filtros"><button class="btn btn--pri" id="imprimir">Imprimir</button></div></div>
    <div class="filtros filtros--esq">
      <div><label for="et-busca">Filtrar</label><input id="et-busca" type="search" placeholder="Loja ou código"></div>
      <div><label for="et-tipo">Tipo</label><select id="et-tipo"><option value="">Todos</option>${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}">${t.nome}</option>`).join('')}</select></div>
    </div>
    <p class="mudo pequeno">Cada QR abre <code>${esc(location.href.split('#')[0])}#/m/CÓDIGO</code>. Imprima em papel adesivo e proteja com fita ou plástico, como nas etiquetas atuais.</p>
    ${DEMO ? '<p class="alerta alerta--aviso">Modo demonstração: estes QR apontam para o endereço atual. Gere as etiquetas definitivas depois de publicar o app.</p>' : ''}
    </section><section class="etiquetas" id="etq"></section>`;
  const desenhar = () => {
    const q = $('#et-busca').value.toLowerCase(), t = $('#et-tipo').value;
    const ls = S.medidores.filter((m) => m.ativo !== false && (!t || (m.tipo || 'agua') === t) && (!q || (m.loja + ' ' + m.codigo).toLowerCase().includes(q)));
    $('#etq').innerHTML = ls.map((m) => `<div class="etq"><div class="etq__qr">${qrSvg(linkMedidor(m.codigo))}</div>
      <b>${esc(m.loja.toUpperCase())}</b><span class="etq__cod">${esc(m.codigo)}</span><small>${esc(TIPOS[m.tipo || 'agua'].nome)}</small></div>`).join('')
      || '<p class="mudo">Nenhum medidor para imprimir.</p>';
  };
  $('#et-busca').oninput = desenhar; $('#et-tipo').onchange = desenhar;
  $('#imprimir').onclick = () => {
    if (window.claude && window.claude.use) { toast('A impressão funciona na versão publicada do app (GitHub Pages).', 'info'); return; }
    window.print();
  };
  desenhar();
}

/* ------------------------------------------------------------------ */
/* inicialização                                                       */
/* ------------------------------------------------------------------ */

async function iniciarSessao() {
  try {
    const s = await api.sessao();
    if (!s) { S.perfil = null; rotear(); return; }
    try { S.perfil = await api.perfil(); }
    catch (e) { const c = lerCache(); if (c && c.perfil && c.perfil.id === s.user.id) S.perfil = c.perfil; else throw e; }
  } catch (e) {
    const c = lerCache();
    if (!navigator.onLine && c && c.perfil) S.perfil = c.perfil; // sem internet, mas já logado antes
    else { S.perfil = null; console.error(e); }
  }
  const c = lerCache();
  if (c) { S.medidores = c.medidores || []; S.leituras = c.leituras || []; }
  S.pendentes = await fila.listar().catch(() => []);
  rotear();
  fila.enviarPendentes();
}

async function iniciar() {
  // rótulos das colunas nas tabelas empilhadas do celular
  new MutationObserver(() => {
    for (const c of $$('.empilha td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; }
  }).observe(document.body, { childList: true, subtree: true });
  $('#marca-nome').textContent = CONFIG.NOME_EMPRESA;
  document.title = CONFIG.NOME_EMPRESA;
  if (DEMO) {
    $('#demo').hidden = false;
    $('#demo-reset').onclick = async () => {
      if (!(await confirmar('Reiniciar demonstração?', 'Apaga tudo o que você testou e volta aos dados de exemplo.', 'Reiniciar'))) return;
      api.reiniciar(); try { localStorage.removeItem(CK); } catch { /* */ } location.hash = '#/painel'; location.reload();
    };
  }
  $('#sair').onclick = async () => {
    const n = (await fila.listar()).length;
    if (n && !(await confirmar('Sair mesmo assim?', `Há ${n} leitura(s) ainda não enviada(s) neste celular. Elas serão enviadas quando você entrar de novo.`, 'Sair'))) return;
    await api.sair(); S.perfil = null; try { localStorage.removeItem(CK); } catch { /* */ } location.hash = ''; rotear();
  };
  fila.aoMudar((n) => { pintarPendencias(n); fila.listar().then((p) => { S.pendentes = p; }); });
  fila.iniciarEnvioAutomatico();
  window.addEventListener('hashchange', rotear);
  window.addEventListener('online', () => toast('Conexão de volta. Enviando leituras guardadas…', 'info'));
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  await iniciarSessao();
}

iniciar();
