// Caches the app shell so Finite opens instantly, and what you've already seen so it reads offline.
const CACHE = 'finite-shell-v33'; // bump when the app shell changes
const SHELL = ['/', '/index.html', '/app.js', '/editor.js', '/import.js', '/qr.js', '/style.css', '/theme-apple.css', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Offline: what you've already seen (your delivery, profiles, posts, photos) stays readable without a
// connection. It lives only on this device and is wiped when you log out. Nothing new is ever fetched ahead.
const DATA = 'finite-data';
const READABLE = /^\/api\/(feed|me|friends|today|instead|letters|circles|users\/[^/]+|posts\/\d+(\/comments)?|me\/(keeps|archive))$/;
self.addEventListener('message', (e) => { if (e.data?.type === 'logout') caches.delete(DATA); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (READABLE.test(url.pathname)) {
    e.respondWith(caches.open(DATA).then(async (c) => {
      try {
        const r = await fetch(e.request);
        if (r.ok) c.put(e.request, r.clone());
        return r;
      } catch {
        const hit = await c.match(e.request);
        if (!hit) return Response.error();
        const h = new Headers(hit.headers); h.set('x-finite-offline', '1');
        return new Response(await hit.blob(), { status: hit.status, headers: h });
      }
    }));
    return;
  }
  if (url.pathname.startsWith('/photos/') || url.pathname.startsWith('/igimg/')) {
    // Photo ids never change, so a saved copy is always right.
    e.respondWith(caches.open(DATA).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/photos/') || url.pathname.startsWith('/og/') || url.pathname.startsWith('/i/') || url.pathname === '/share'
    || url.pathname.startsWith('/site') || url.pathname.startsWith('/download/')) return; // the website and downloads aren't the app
  // Network first, so a new version shows up on the next open; the saved copy is only for offline.
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const key = e.request.mode === 'navigate' ? '/' : e.request;
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) c.put(key, r.clone());
      return r;
    } catch {
      return (await c.match(key)) || Response.error();
    }
  }));
});
