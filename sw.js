/* Tiene l'app sul dispositivo, così si apre subito e anche senza rete. I libri e Google Drive non passano mai da qui.
   VERSIONE ed ELENCO li scrive versione.mjs: va lanciato prima di ogni pubblicazione. */
const VERSIONE = '4c93dd24f442';
const ELENCO = ["./","app.js","config.js","drive.js","font/hanken-latin-ext.woff2","font/hanken-latin.woff2","font/literata-latin-corsivo.woff2","font/literata-latin-ext.woff2","font/literata-latin.woff2","fumetti.js","icone/apple-touch-icon.png","icone/icona-192.png","icone/icona-512.png","icone/icona-piena-512.png","icone/icona.svg","importa.js","kobo.js","lib/jszip.min.js","lib/pdf-lib.min.js","lib/pdf.min.js","lib/pdf.worker.min.js","lib/purify.min.js","lib/qrcode.js","lib/unrar.js","lib/unrar.wasm","libreria.js","manifest.webmanifest","motore.js","ponte.gs","rar.js","regole.js","stile.css"];

self.addEventListener('install', e => e.waitUntil(caches.open('officina-' + VERSIONE).then(c => c.addAll(ELENCO.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('officina-') && k !== 'officina-' + VERSIONE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'attiva') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open('officina-' + VERSIONE);
    return (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
