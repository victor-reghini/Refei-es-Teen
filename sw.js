/**
 * sw.js
 * Service Worker: permite abrir o app sem internet.
 *
 * Guarda só os arquivos do app e as bibliotecas. Os dados ficam por conta do Firestore,
 * e as fotos ainda não enviadas, por conta do SyncService.
 */

const CACHE = 'refeicoes-teen-v1';

// Tempo máximo esperando uma rede ruim antes de usar a cópia guardada
const NETWORK_TIMEOUT_MS = 4000;

// Bibliotecas com a versão no endereço: nunca mudam, então a cópia guardada sempre serve
const LIBRARY_HOSTS = ['www.gstatic.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

/**
 * Guarda a página e tudo o que ela carrega, lendo os endereços do próprio HTML.
 * Assim não há uma segunda lista de arquivos para manter em dia.
 */
async function precache() {
  const cache = await caches.open(CACHE);
  const page = await fetch('./', { cache: 'no-cache' });
  if (!page.ok) throw new Error(`Página indisponível: ${page.status}`);
  const html = await page.clone().text();
  await cache.put('./', page);

  const urls = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"[^>]*>/g)]
    .map(([, url]) => url)
    // Sem as fontes o app funciona; elas entram no cache quando forem usadas
    .filter(url => !url.includes('//fonts.'));
  await cache.addAll(urls);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
  } else if (LIBRARY_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request));
  }
  // Demais endereços (Firestore, Storage, login, IA) seguem direto para a rede
});

/**
 * Arquivos do app: a versão mais nova quando há rede, a cópia guardada quando não há
 */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const key = request.mode === 'navigate' ? './' : request;

  const network = fetch(request).then(async response => {
    if (response.ok) await cache.put(key, response.clone());
    return response;
  });
  const timeout = new Promise((resolve, reject) => setTimeout(reject, NETWORK_TIMEOUT_MS));

  try {
    return await Promise.race([network, timeout]);
  } catch (err) {
    // ignoreSearch: serve a cópia mesmo que só o ?v= tenha mudado
    const cached = await cache.match(key, { ignoreSearch: true });
    return cached || network;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request.url);
  if (cached) return cached;

  // cors: permite saber se a resposta deu certo antes de guardar
  const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
  if (response.ok) (await caches.open(CACHE)).put(request.url, response.clone());
  return response;
}
