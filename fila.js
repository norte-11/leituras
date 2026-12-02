// Fila de envio offline (IndexedDB). A leitura é gravada aqui primeiro e
// enviada quando houver internet — nada se perde em corredor sem sinal.

import { api } from './backend.js';

const DBN = 'leituras-fila', ST = 'fila';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((ok, no) => {
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'client_id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  return dbp;
}
// Fallback em memória quando o navegador bloqueia o IndexedDB (ex.: janela anônima ou pré-visualização)
const mem = new Map();
const memTx = (mode, fn) => {
  let res;
  const s = { put: (it) => { mem.set(it.client_id, it); }, delete: (id) => { mem.delete(id); }, getAll: () => { res = [...mem.values()]; } };
  fn(s); return Promise.resolve(res);
};
async function tx(mode, fn) {
  let d;
  try { d = await db(); } catch { return memTx(mode, fn); }
  return new Promise((ok, no) => {
    const t = d.transaction(ST, mode); const s = t.objectStore(ST);
    const out = fn(s);
    t.oncomplete = () => ok(out && 'result' in out ? out.result : undefined);
    t.onerror = () => no(t.error);
  });
}

export const adicionar = (item) => tx('readwrite', (s) => s.put(item));
export const remover = (id) => tx('readwrite', (s) => s.delete(id));
export const listar = () => tx('readonly', (s) => s.getAll());

let rodando = null;
const ouvintes = new Set();
export const aoMudar = (fn) => { ouvintes.add(fn); return () => ouvintes.delete(fn); };
async function avisar() { const n = (await listar()).length; ouvintes.forEach((f) => f(n)); }

/** Envia tudo o que estiver na fila, em ordem. Retorna quantos foram enviados. */
export function enviarPendentes() {
  if (rodando) return rodando;
  rodando = (async () => {
    let enviados = 0;
    try {
      if (!navigator.onLine) return 0;
      const itens = (await listar()).sort((a, b) => a.leitura.lido_em.localeCompare(b.leitura.lido_em));
      for (const it of itens) {
        try {
          await api.enviarLeitura(it.leitura, it.foto || null);
          await remover(it.client_id); enviados++;
        } catch (e) {
          it.erro = e.message; await adicionar(it);
          if (/conexão|fetch/i.test(e.message)) break;
        }
      }
      return enviados;
    } finally { rodando = null; avisar(); }
  })();
  return rodando;
}

export function iniciarEnvioAutomatico() {
  window.addEventListener('online', enviarPendentes);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) enviarPendentes(); });
  setInterval(enviarPendentes, 60000);
  avisar();
}
