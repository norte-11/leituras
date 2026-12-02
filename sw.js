// Guarda a "casca" do app para abrir mesmo sem internet. Dados não passam por aqui.
const VERSAO = 'leituras-v1';
const ARQS = ['./', './index.html', './app.css', './app.js', './backend.js', './calculo.js', './fila.js', './config.js', './manifest.webmanifest', './icone.svg', './icone-192.png'];
const CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then(async (c) => { await c.addAll(ARQS); await Promise.allSettled(CDN.map((u) => c.add(u))); }));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const local = u.origin === location.origin;
  if (!local && !CDN.includes(u.href) && !u.host.includes('fonts.')) return; // Supabase: sempre rede
  // rede primeiro (pega atualizações); sem rede, usa a cópia guardada
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const cp = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
});
