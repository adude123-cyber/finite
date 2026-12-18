// Caches only the app shell so Finite opens instantly. Never caches API data or photos.
const CACHE = 'finite-shell-v3'; // bump when the app shell changes
const SHELL = ['/', '/index.html', '/app.js', '/editor.js', '/import.js', '/style.css', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/photos/') || url.pathname.startsWith('/og/') || url.pathname.startsWith('/i/') || url.pathname === '/share'
    || url.pathname.startsWith('/site') || url.pathname.startsWith('/download/')) return; // the website and downloads aren't the app
  // Stale-while-revalidate for the shell.
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const key = e.request.mode === 'navigate' ? '/' : e.request;
    const hit = await c.match(key);
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
