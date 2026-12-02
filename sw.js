const CACHE = 'cs-nails-v3';
const SHELL = [
  './',
  './index.html',
  './gestor.html',
  './cs.png',
  './cs1.png',
  './Logo%20Carla%20Souza%20(1).png',
  './manifest.webmanifest',
  './manifest-gestor.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.hostname.includes('firebase') || (u.hostname.includes('googleapis.com') && u.pathname.includes('identitytoolkit'))) return;

  // HTML: rede primeiro, cache como reserva offline
  if (r.mode === 'navigate') {
    e.respondWith(
      fetch(r)
        .then(x => {
          caches.open(CACHE).then(c => c.put(r, x.clone()));
          return x;
        })
        .catch(() => caches.match(r).then(h => h || caches.match('./index.html')))
    );
    return;
  }

  // Demais: cache e atualiza em segundo plano
  e.respondWith(
    caches.match(r).then(hit => {
      const net = fetch(r)
        .then(x => {
          if (x.ok || x.type === 'opaque') caches.open(CACHE).then(c => c.put(r, x.clone()));
          return x;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
