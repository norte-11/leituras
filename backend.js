// Acesso aos dados. Duas implementações com a mesma interface:
//  - Supabase (produção): banco Postgres + login + fotos no Storage
//  - Demonstração: tudo no localStorage deste navegador

import { CONFIG } from './config.js';

export const DEMO = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;

const COLS = 'id,client_id,medidor,valor,lido_em,ocorrencia,alerta,obs,foto,autor';

/* ------------------------------------------------------------------ */
/* Supabase                                                            */
/* ------------------------------------------------------------------ */

let sb = null;
function client() {
  if (!sb) {
    if (!window.supabase) throw new Error('Biblioteca do Supabase não carregou. Verifique a internet.');
    sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return sb;
}

function traduz(msg = '') {
  if (/Invalid login/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(msg)) return 'E-mail ainda não confirmado. Peça à administração para confirmar seu usuário.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sem conexão com o servidor.';
  if (/foreign key/i.test(msg)) return 'Este medidor já tem leituras. Desative-o em vez de excluir.';
  if (/row-level security|permission/i.test(msg)) return 'Seu usuário não tem permissão para isso.';
  return msg || 'Erro inesperado.';
}
const chk = ({ data, error }) => { if (error) throw new Error(traduz(error.message)); return data; };

const supabaseBackend = {
  async sessao() {
    const { data } = await client().auth.getSession();
    return data.session;
  },
  async entrar(email, senha) {
    chk(await client().auth.signInWithPassword({ email: email.trim(), password: senha }));
  },
  async sair() { await client().auth.signOut(); },
  async perfil() {
    const s = await this.sessao();
    if (!s) return null;
    const p = chk(await client().from('perfis').select('id,nome,papel').eq('id', s.user.id).maybeSingle());
    return { id: s.user.id, nome: (p && p.nome) || s.user.email, papel: (p && p.papel) || 'tecnico', email: s.user.email };
  },
  async medidores() {
    return chk(await client().from('medidores').select('*').order('loja'));
  },
  async salvarMedidores(lista) {
    chk(await client().from('medidores').upsert(lista, { onConflict: 'codigo' }));
  },
  async excluirMedidor(codigo) {
    chk(await client().from('medidores').delete().eq('codigo', codigo));
  },
  /** Todas as leituras (paginando de 1000 em 1000, limite do servidor). */
  async leituras({ medidor = null, desde = null } = {}) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      let q = client().from('leituras').select(COLS).order('lido_em', { ascending: true }).range(i, i + 999);
      if (medidor) q = q.eq('medidor', medidor);
      if (desde) q = q.gte('lido_em', desde);
      const page = chk(await q);
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  },
  /** Envio idempotente: o client_id único impede leitura duplicada em reenvios. */
  async enviarLeitura(l, foto) {
    let path = null;
    if (foto) {
      path = `${l.medidor}/${l.client_id}.jpg`;
      const { error } = await client().storage.from('fotos').upload(path, foto, { contentType: 'image/jpeg', upsert: false });
      if (error && !/exists|Duplicate/i.test(error.message)) throw new Error(traduz(error.message));
    }
    chk(await client().from('leituras').upsert({ ...l, foto: path }, { onConflict: 'client_id', ignoreDuplicates: true }));
  },
  async atualizarLeitura(id, patch) {
    chk(await client().from('leituras').update(patch).eq('id', id));
  },
  async excluirLeitura(id) {
    chk(await client().from('leituras').delete().eq('id', id));
  },
  async fotoUrl(path) {
    if (!path) return null;
    const d = chk(await client().storage.from('fotos').createSignedUrl(path, 3600));
    return d && d.signedUrl;
  },
  async nomes(ids) {
    if (!ids.length) return {};
    const rows = chk(await client().from('perfis').select('id,nome').in('id', ids));
    return Object.fromEntries(rows.map((r) => [r.id, r.nome]));
  },
};

/* ------------------------------------------------------------------ */
/* Demonstração (localStorage)                                          */
/* ------------------------------------------------------------------ */

const KEY = 'leituras-demo-v1';
const DEMO_USER = { id: 'demo', nome: 'Você (demonstração)', papel: 'admin', email: 'demo@exemplo' };

function seed() {
  const lojas = [
    ['SNS0TL10', 'Choperia Brahma', 'Corredor técnico 1', 1520, 2.1],
    ['SNS0TL11', 'Farmácia Central', 'Corredor técnico 1', 310, 0.25],
    ['SNS0TL12', 'Restaurante Sabor Caseiro', 'Praça de alimentação', 4210, 3.4],
    ['SNS0TL13', 'Loja de Roupas Estilo', 'Corredor técnico 2', 95, 0.12],
    ['SNS0TL14', 'Lanchonete Ponto Doce', 'Praça de alimentação', 2280, 1.6],
    ['SNS0TL15', 'Academia Movimento', 'Subsolo', 860, 1.1],
  ];
  const medidores = lojas.map(([codigo, loja, local, ini]) => ({
    codigo, loja, local, tipo: 'agua', leitura_inicial: ini, digitos: 6, ativo: true, criado_em: '2026-08-25T12:00:00Z',
  }));
  const leituras = [];
  const datas = ['2026-09-28', '2026-10-28', '2026-11-27'];
  lojas.forEach(([codigo, , , ini, porDia], i) => {
    let v = ini;
    datas.forEach((d, k) => {
      if (i === 5 && k === 2) return; // academia ficou pendente em novembro
      const dias = k === 0 ? 34 : 30;
      v = +(v + porDia * dias * (0.85 + ((i * 7 + k * 3) % 5) / 10)).toFixed(2);
      leituras.push({
        id: `ex-${codigo}-${k}`, client_id: `ex-${codigo}-${k}`, medidor: codigo, valor: v,
        lido_em: `${d}T1${(i % 6) + 2}:15:00Z`, ocorrencia: 'normal', alerta: '', obs: '', foto: null, autor: 'demo',
      });
    });
  });
  return { medidores, leituras, fotos: {} };
}

let memoria = null; // usado quando o navegador não deixa gravar no localStorage
function ler() {
  if (memoria) return memoria;
  try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && j.medidores) return j; } catch { /* reinicia */ }
  const s = seed(); gravar(s); return s;
}
function gravar(d) {
  if (memoria) { memoria = d; return; }
  try { localStorage.setItem(KEY, JSON.stringify(d)); }
  catch { memoria = d; } // sem armazenamento: segue em memória até fechar a página
}
const blobParaDataUrl = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });

const demoBackend = {
  async sessao() { return { user: DEMO_USER }; },
  async entrar() {}, async sair() {},
  async perfil() { return DEMO_USER; },
  async medidores() { return ler().medidores.slice().sort((a, b) => a.loja.localeCompare(b.loja, 'pt-BR')); },
  async salvarMedidores(lista) {
    const d = ler();
    for (const m of lista) {
      const i = d.medidores.findIndex((x) => x.codigo === m.codigo);
      if (i >= 0) d.medidores[i] = { ...d.medidores[i], ...m };
      else d.medidores.push({ tipo: 'agua', digitos: 6, ativo: true, leitura_inicial: 0, local: '', criado_em: new Date().toISOString(), ...m });
    }
    gravar(d);
  },
  async excluirMedidor(codigo) {
    const d = ler();
    if (d.leituras.some((l) => l.medidor === codigo)) throw new Error('Este medidor já tem leituras. Desative-o em vez de excluir.');
    d.medidores = d.medidores.filter((m) => m.codigo !== codigo); gravar(d);
  },
  async leituras({ medidor = null } = {}) {
    return ler().leituras.filter((l) => !medidor || l.medidor === medidor).sort((a, b) => a.lido_em.localeCompare(b.lido_em));
  },
  async enviarLeitura(l, foto) {
    const d = ler();
    if (d.leituras.some((x) => x.client_id === l.client_id)) return;
    let fotoId = null;
    if (foto) { fotoId = l.client_id; d.fotos[fotoId] = await blobParaDataUrl(foto); }
    d.leituras.push({ ...l, id: l.client_id, foto: fotoId, autor: 'demo' }); gravar(d);
  },
  async atualizarLeitura(id, patch) {
    const d = ler(); const l = d.leituras.find((x) => x.id === id); if (l) Object.assign(l, patch); gravar(d);
  },
  async excluirLeitura(id) {
    const d = ler(); const l = d.leituras.find((x) => x.id === id);
    if (l && l.foto) delete d.fotos[l.foto];
    d.leituras = d.leituras.filter((x) => x.id !== id); gravar(d);
  },
  async fotoUrl(id) { return id ? ler().fotos[id] || null : null; },
  async nomes(ids) { return Object.fromEntries(ids.map((i) => [i, i === 'demo' ? 'Demonstração' : 'Técnico'])); },
  reiniciar() { memoria = null; try { localStorage.removeItem(KEY); } catch { /* sem armazenamento */ } },
};

export const api = DEMO ? demoBackend : supabaseBackend;
