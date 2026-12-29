import * as E from './editor.js';
import { qrPath } from './qr.js';

// ---------- tiny DOM helpers (no innerHTML with user data, ever) ----------

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    else if (k in el && !k.includes('-') && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICONS = {
  home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>',
  feed: '<path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
  outside: '<circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.3 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.3-3.6-8.5s1-6.1 3.6-8.5z" stroke="currentColor" stroke-width="1.5" fill="none"/>',
  post: '<rect x="3.5" y="3.5" width="17" height="17" rx="5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  you: '<circle cx="12" cy="8.5" r="3.8" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  heart: '<path d="M12 20.3 4.6 13a4.9 4.9 0 0 1 0-6.9 4.9 4.9 0 0 1 6.9 0l.5.5.5-.5a4.9 4.9 0 0 1 6.9 0 4.9 4.9 0 0 1 0 6.9z" stroke-linejoin="round" stroke-linecap="round"/>',
  instead: '<circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  search: '<circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  settings: '<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  comment: '<path d="M4.5 18.5l1.2-3.6A7.5 7.5 0 1 1 9 18.9z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>',
  more: '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>',
  keep: '<path d="M6.5 4.5h11v15.2l-5.5-4-5.5 4z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>',
  letter: '<rect x="3.5" y="6" width="17" height="12" rx="2.2" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="m4.5 7.5 7.5 6 7.5-6" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>',
  back: '<path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name]; // constant markup only
  return s;
}

function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3000);
}

function avatar(user, size = 36) {
  const style = { width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.42}px` };
  const initial = () => h('span', { class: 'avatar', style, 'aria-hidden': 'true' }, (user?.displayName || '?').slice(0, 1).toUpperCase());
  if (!user?.avatar) return initial();
  // Photos are only served to friends; anyone else (e.g. a shared-album member) sees the initial.
  const img = h('img', { class: 'avatar', src: user.avatar, alt: '', style, loading: 'lazy' });
  img.addEventListener('error', () => img.replaceWith(initial()), { once: true });
  return img;
}

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Short, calm times for post headers: 12m, 3h, Yesterday, Mon, Dec 3. */
function ago(ts) {
  if (!ts) return '';
  const d = Date.now() - ts;
  if (d < 60_000) return 'now';
  if (d < 3600_000) return `${Math.floor(d / 60_000)}m`;
  const t = new Date(ts), n = new Date();
  if (t.toDateString() === n.toDateString()) return `${Math.floor(d / 3600_000)}h`;
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (t.toDateString() === y.toDateString()) return 'Yesterday';
  if (d < 6 * 86400_000) return t.toLocaleDateString([], { weekday: 'short' });
  return t.toLocaleDateString([], t.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
const timeFmt = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const minToTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const timeToMin = (s) => { const [a, b] = s.split(':').map(Number); return a * 60 + b; };
function when(ms) {
  const d = new Date(ms), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return `Today, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
/** Append children, skipping null/false (Element.append would print them as text). */
const put = (el, ...kids) => el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
const mins = (sec) => (sec < 60 ? 'under a minute' : `${Math.round(sec / 60)} min`);

// ---------- API ----------

async function api(method, path, body, raw) {
  const opts = { method, headers: { 'x-finite': '1' } };
  if (raw) { opts.body = raw; opts.headers['content-type'] = 'image/jpeg'; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['content-type'] = 'application/json'; }
  let res;
  try { res = await fetch(path, opts); }
  catch { setOffline(true); throw Object.assign(new Error('You’re offline. This needs a connection.'), { status: 0 }); }
  if (method === 'GET') setOffline(res.headers.get('x-finite-offline') === '1');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || 'Something went wrong.');
    e.status = res.status; e.data = data;
    if (res.status === 401 && !path.startsWith('/api/login')) { state.me = null; if (!isPublicRoute()) go('/welcome'); }
    throw e;
  }
  return data;
}

function setOffline(on) {
  let b = document.querySelector('.offline-bar');
  if (on && !b) document.body.append(h('div', { class: 'offline-bar', role: 'status' }, 'Offline · showing what you’ve already seen'));
  if (!on && b) b.remove();
}
addEventListener('online', () => { setOffline(false); });

async function uploadBlob(blob) {
  return api('POST', '/api/uploads', undefined, blob);
}

// ---------- state & router ----------

const state = { me: null };
const app = document.getElementById('app');
let cleanup = [];
const onLeave = (fn) => cleanup.push(fn);

function go(path) { if (location.hash !== '#' + path) location.hash = path; else render(); }
const route = () => location.hash.slice(1) || '/';
const isPublicRoute = () => /^\/(welcome|login|signup|join|recover|reset|privacy|terms|c\/)/.test(route()) || location.pathname.startsWith('/i/');

function tabbar() {
  const r = route();
  const tab = (href, label, ic, cls) => h('a', { href: '#' + href, class: cls, 'aria-current': (href === '/' ? r === '/' : r.startsWith(href)) ? 'page' : null }, icon(ic), label);
  return h('div', { class: 'tabbar' }, h('nav', { 'aria-label': 'Main' },
    tab('/', 'Home', 'home'), tab('/post', 'Post', 'post', 'post-btn'), tab('/you', 'You', 'you'), tab('/settings', 'Settings', 'settings')));
}

// Look: 'classic' (default) or 'apple'. Kept on this device.
const THEMES = ['classic', 'apple'];
function applyTheme(t = localStorage.getItem('finite-theme') || 'classic') {
  if (t === 'apple') document.documentElement.dataset.theme = 'apple'; else delete document.documentElement.dataset.theme;
}
applyTheme();
// The Apple look collapses large titles into the bar once you scroll.
addEventListener('scroll', () => document.documentElement.classList.toggle('scrolled', scrollY > 36), { passive: true });

function topbar(title, { back, right } = {}) {
  // Tab roots (no back button) get a large title in the Apple look; Classic hides it.
  const large = !back && title;
  const bar = h('div', { class: `topbar${large ? ' has-large' : ''}` },
    back ? h('a', { href: '#' + back, class: 'btn ghost back', 'aria-label': 'Back', style: { padding: '6px' } }, icon('back')) : h('div', { class: 'brand' }, 'Finite'),
    title ? h('div', { class: 'serif bar-title', style: { fontSize: '1.1rem', flex: 1, textAlign: back ? 'left' : 'center' } }, title) : null,
    right || h('span'));
  if (!large) return bar;
  const f = document.createDocumentFragment();
  f.append(bar, h('h1', { class: 'large-title', 'aria-hidden': 'true' }, title));
  return f;
}

async function render() {
  cleanup.forEach((fn) => { try { fn(); } catch {} });
  cleanup = [];
  window.scrollTo(0, 0);
  document.documentElement.classList.remove('scrolled');

  // Invite links and the Android share target arrive as real paths.
  if (location.pathname.startsWith('/i/')) { history.replaceState(null, '', '/#/join/' + location.pathname.split('/')[2]); }
  if (location.pathname === '/share') {
    const p = new URLSearchParams(location.search);
    history.replaceState(null, '', '/#/save?' + p.toString());
  }

  const r = route();
  const token = ++renderToken;
  // A calm placeholder if loading takes a moment, instead of a frozen screen.
  const skel = setTimeout(() => { if (token === renderToken && state.me) app.replaceChildren(skeletonView(r), tabbar()); }, 260);
  if (!state.me && !isPublicRoute()) {
    try { state.me = await api('GET', '/api/me'); }
    catch {
      const st = await api('GET', '/api/state').catch(() => ({}));
      return go(st.setupNeeded ? '/signup' : '/welcome');
    }
  }
  const [, a, b, c] = r.split(/[/?]/);
  let view;
  try {
    switch (a) {
      case '': view = await HomePage(); break;
      case 'feed': view = await HomePage(); break;
      case 'search': view = await SearchPage(); break;
      case 'ig': view = await IgProfilePage(decodeURIComponent(b)); break;
      case 'circle': view = await PeoplePage('circle'); break;
      case 'following': view = await PeoplePage('following'); break;
      case 'followers': view = await PeoplePage('followers'); break;
      case 'c': view = await ScanPage(b); break;
      case 'setup': view = await SetupPage(Number(b) || 1); break;
      case 'admin': view = await AdminPage(); break;
      case 'blocking': view = BlockingPage(); break;
      case 'welcome': view = await WelcomePage(); break;
      case 'instead': view = await InsteadPage(new URLSearchParams(r.split('?')[1] || '')); break;
      case 'login': view = LoginPage(); break;
      case 'signup': view = SignupPage(); break;
      case 'join': view = await JoinPage(b); break;
      case 'recover': view = RecoverPage(); break;
      case 'reset': view = ResetPage(b); break;
      case 'post': view = await ComposePage(new URLSearchParams(r.split('?')[1] || '')); break;
      case 'outside': view = b === 'sources' ? await SourcesPage() : await OutsidePage(); break;
      case 'save': view = await SaveSharedPage(new URLSearchParams(r.split('?')[1] || '')); break;
      case 'you': view = await YouPage(); break;
      case 'letters': view = b === 'new' ? await LetterComposePage(new URLSearchParams(r.split('?')[1] || '')) : await LettersPage(); break;
      case 'keeps': view = await GridListPage('Keeps', '/api/me/keeps', 'Keep a post from your circle with the bookmark under it. Only you see your Keeps, and nobody is told.'); break;
      case 'archive': view = await GridListPage('Archive', '/api/me/archive', 'Posts you archive are hidden from everyone but you. Unarchive one from its ⋯ menu.'); break;
      case 'tags': view = await TagsPage(); break;
      case 'year': view = await YearPage(decodeURIComponent(b || ''), new URLSearchParams(r.split('?')[1] || '')); break;
      case 'down': view = await PhoneDownPage(); break;
      case 'edit-profile': view = await EditProfilePage(); break;
      case 'blocked': view = await BlockedPage(); break;
      case 'u': view = await ProfilePage(decodeURIComponent(b), false); break;
      case 'p': view = await PostPage(b); break;
      case 'settings': view = await SettingsPage(); break;
      case 'friends': view = await PeoplePage('circle'); break;
      case 'circles': view = b ? await CircleEditPage(b) : await CirclesPage(); break;
      case 'album': view = await AlbumPage(b); break;
      case 'import': view = ImportPage(); break;
      case 'today': view = await TodaySetupPage(); break;
      case 'apps': view = await AppsPage(); break;
      case 'share-setup': view = SharePage(); break;
      case 'about': view = AboutPage(); break;
      case 'privacy': view = LegalPage('privacy'); break;
      case 'terms': view = LegalPage('terms'); break;
      default: view = h('div', { class: 'page' }, h('h1', {}, 'Not here'), h('a', { href: '#/' }, 'Back to Finite'));
    }
  } catch (e) {
    view = h('div', { class: 'page' }, h('h1', {}, 'Hmm.'), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn', href: '#/' }, 'Back home'));
  }
  clearTimeout(skel);
  if (token !== renderToken) return; // a newer navigation won
  const swap = () => app.replaceChildren(view, state.me && !isPublicRoute() && !view.dataset?.bare ? tabbar() : '');
  const dir = navDir; navDir = null;
  if (dir && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.dataset.nav = dir;
    document.startViewTransition(swap).finished.finally(() => { delete document.documentElement.dataset.nav; });
  } else swap();
  if (state.me && !isPublicRoute() && !document.querySelector('.ambience')) setAmbience(null);
  app.querySelector('h1')?.setAttribute('tabindex', '-1');
}

/** Opening a post's comments: the photo carries over and the page slides up (View Transitions where supported). */
let pendingTransition = false;
function openWithTransition(e, id) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return; // plain link
  e.preventDefault();
  const card = e.currentTarget.closest('.post');
  const photo = card?.querySelector('.slide');
  if (photo) photo.style.viewTransitionName = 'vt-photo';
  pendingTransition = true;
  location.hash = `/p/${id}/comments`;
}
// Which way are we going? Tabs cross-fade, deeper screens slide in, going back slides out.
let renderToken = 0, navDir = null;
const TAB_ROOTS = new Set(['/', '/post', '/you', '/settings', '/feed']);
const navStack = [route()];
window.addEventListener('hashchange', () => {
  const r = route();
  if (navStack.length > 1 && navStack[navStack.length - 2] === r) { navStack.pop(); navDir = 'back'; }
  else if (TAB_ROOTS.has(r.split('?')[0])) { navStack.length = 0; navStack.push(r); navDir = 'tab'; }
  else { navStack.push(r); if (navStack.length > 30) navStack.shift(); navDir = 'forward'; }
  if (pendingTransition && document.startViewTransition) {
    pendingTransition = false; navDir = null;
    document.documentElement.classList.add('vt-forward');
    const t = document.startViewTransition(() => render());
    t.finished.finally(() => document.documentElement.classList.remove('vt-forward'));
  } else render();
});

/** Grey shapes in the layout of the page that's loading. */
function skeletonView(r) {
  const bar = h('div', { class: 'topbar skel-bar' }, h('span', { class: 'skel', style: { width: '90px', height: '18px' } }), h('span'));
  const card = () => h('div', { class: 'skel-card' }, h('div', { class: 'skel-head' }, h('span', { class: 'skel round' }), h('span', { class: 'skel', style: { width: '40%' } })), h('div', { class: 'skel photo' }), h('span', { class: 'skel', style: { width: '70%', margin: '12px 16px' } }));
  const home = r === '/' || r.startsWith('/feed');
  return h('div', { class: 'skeleton', 'aria-busy': 'true', 'aria-label': 'Loading' }, bar,
    home ? h('div', { class: 'skel-row' }, [0, 1, 2, 3, 4].map(() => h('span', { class: 'skel round big' }))) : null,
    home || r.startsWith('/p/') ? [card(), card()] : h('div', { class: 'page' }, [70, 90, 60, 80, 50].map((w) => h('span', { class: 'skel line', style: { width: `${w}%` } }))));
}

// Swipe in from the left edge to go back (touch only, on screens with a back button).
(() => {
  let x0 = null, y0 = 0;
  document.addEventListener('touchstart', (e) => { const t = e.touches[0]; x0 = t.clientX < 22 && document.querySelector('.topbar .back') ? t.clientX : null; y0 = t.clientY; }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (x0 == null) return; const dx = e.touches[0].clientX - x0;
    const v = app.firstElementChild; if (v && dx > 0) { v.style.transform = `translateX(${Math.min(dx, 160) * 0.5}px)`; v.style.opacity = String(1 - Math.min(dx, 200) / 600); }
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (x0 == null) return; const t = e.changedTouches[0]; const dx = t.clientX - x0, dy = Math.abs(t.clientY - y0); x0 = null;
    const v = app.firstElementChild; if (v) { v.style.transition = 'transform .2s, opacity .2s'; v.style.transform = ''; v.style.opacity = ''; setTimeout(() => { v.style.transition = ''; }, 220); }
    if (dx > 80 && dy < 70) { buzz(6); document.querySelector('.topbar .back')?.click(); }
  });
})();

// Time here today: counted from heartbeats only while the page is visible.
setInterval(() => {
  if (!state.me || document.visibilityState !== 'visible' || isPublicRoute()) return;
  const area = route().startsWith('/outside') && !route().startsWith('/outside/sources') ? 'outside' : 'app';
  api('POST', '/api/presence', { area }).then((r) => { if (area === 'outside') document.dispatchEvent(new CustomEvent('outside-time', { detail: r })); }).catch(() => {});
}, 15000);

// ---------- welcome & accounts (no email anywhere) ----------

async function WelcomePage() {
  const st = await api('GET', '/api/state').catch(() => ({}));
  return h('div', { class: 'welcome' },
    h('div', { class: 'brand', style: { marginBottom: '24px' } }, 'Finite'),
    h('h1', {}, 'Social media,', h('br'), 'the way it was meant to be.'),
    h('div', { class: 'points' },
      h('ul', { class: 'promises' },
        h('li', {}, h('b', {}, 'Your circle'), h('span', {}, 'People you actually know, added in person.')),
        h('li', {}, h('b', {}, 'Newest first'), h('span', {}, 'Everyone you follow, in order. No algorithm, no suggestions.')),
        h('li', {}, h('b', {}, 'Once an hour'), h('span', {}, 'New posts arrive on the hour. Read, close, live.')),
        h('li', {}, h('b', {}, 'Then it ends'), h('span', {}, 'No counts, no ads, no endless feed.')))),
    st.openSignup || st.setupNeeded ? h('a', { class: 'btn primary block', href: '#/signup', style: { marginBottom: '10px' } }, 'Create an account') : null,
    h('a', { class: `btn block${st.openSignup || st.setupNeeded ? '' : ' primary'}`, href: '#/login' }, 'Log in'),
    st.openSignup ? h('p', { class: 'muted small center', style: { marginTop: '16px' } }, 'No email needed.') :
      h('p', { class: 'muted small center', style: { marginTop: '16px' } }, 'This Finite is invite-only. Ask a friend for a link.'));
}

function formPage(title, sub, fields, submitLabel, onSubmit, footer) {
  const err = h('div', { class: 'error', role: 'alert' });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, submitLabel);
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = ''; btn.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    try { await onSubmit(data); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  } }, fields, err, btn);
  return h('div', { class: 'welcome' }, h('div', { class: 'brand', style: { marginBottom: '20px' } }, 'Finite'), h('h1', {}, title), sub ? h('p', { class: 'muted' }, sub) : null, form, footer);
}

const input = (name, label, attrs = {}) => h('div', { class: 'field' }, h('label', { for: name }, label), h('input', { id: name, name, type: 'text', ...attrs }), attrs.hint ? h('div', { class: 'hint' }, attrs.hint) : null);

function LoginPage() {
  return formPage('Welcome back', null, [
    input('username', 'Username', { autocomplete: 'username', autocapitalize: 'none', required: true }),
    input('password', 'Password', { type: 'password', autocomplete: 'current-password', required: true }),
  ], 'Log in', async (d) => {
    await api('POST', '/api/login', { ...d, tz });
    state.me = null; go('/');
  }, h('p', { class: 'small center', style: { marginTop: '16px' } }, h('a', { href: '#/recover' }, 'Forgot your password?')));
}

function showRecovery(code, then) {
  app.replaceChildren(h('div', { class: 'welcome' },
    h('h1', {}, 'Save this code'),
    h('p', { class: 'muted' }, 'Finite never asks for your email. If you forget your password, this code is how you get back in. Screenshot it or put it in your password manager.'),
    h('div', { class: 'recovery', style: { margin: '18px 0' } }, code),
    h('button', { class: 'btn', onclick: () => navigator.clipboard?.writeText(code).then(() => toast('Copied')) }, 'Copy'),
    h('button', { class: 'btn primary block', style: { marginTop: '14px' }, onclick: then }, 'I saved it')));
}

function accountFields() {
  return [
    input('displayName', 'Your name', { autocomplete: 'name', required: true, maxLength: 40 }),
    input('username', 'Username', { autocomplete: 'username', autocapitalize: 'none', required: true, pattern: '[A-Za-z0-9_.]{2,24}', hint: 'Letters, numbers, dots and underscores.' }),
    input('password', 'Password', { type: 'password', autocomplete: 'new-password', required: true, minLength: 10, hint: 'At least 10 characters. No email needed, ever.' }),
  ];
}

function SignupPage() {
  const hold = sessionStorage.getItem('finite-hold');
  return formPage('Make an account', hold ? 'Then you’re in each other’s circle.' : 'A username and a password. No email, no phone number.', accountFields(), 'Create account', async (d) => {
    const r = await api('POST', '/api/signup', { ...d, tz, ...(hold ? { hold } : {}) });
    sessionStorage.removeItem('finite-hold');
    showRecovery(r.recoveryCode, () => { state.me = null; go('/setup/1'); });
  }, h('p', { class: 'hint center', style: { marginTop: '14px' } }, 'By creating an account you agree to the ', h('a', { href: '#/terms' }, 'Terms'), ' and ', h('a', { href: '#/privacy' }, 'Privacy policy'), '.'),
    h('p', { class: 'small center', style: { marginTop: '10px' } }, h('a', { href: '#/login' }, 'I already have an account')));
}

async function JoinPage(code) {
  const info = await api('GET', `/api/invite/${encodeURIComponent(code)}`);
  if (!info.valid) return h('div', { class: 'welcome' }, h('h1', {}, 'This invite has expired'), h('p', { class: 'muted' }, 'Personal invites work once and last a day. Ask for a fresh one.'), h('a', { class: 'btn', href: '#/login' }, 'I already have an account'));
  const signedIn = await api('GET', '/api/me').catch(() => null);
  if (signedIn) {
    return h('div', { class: 'welcome' }, h('div', { class: 'brand', style: { marginBottom: '20px' } }, 'Finite'),
      h('h1', {}, `${info.inviter.displayName} invited you to their circle`),
      h('p', { class: 'muted' }, `Once ${info.inviter.displayName} confirms it’s you, you’ll be in each other’s circle.`),
      h('button', { class: 'btn primary block', onclick: async () => {
        try { await api('POST', `/api/invite/${encodeURIComponent(code)}/accept`); toast(`Sent. ${info.inviter.displayName} just needs to say yes.`); state.me = null; go('/'); } catch (e) { toast(e.message); }
      } }, 'Accept'));
  }
  return formPage(`${info.inviter.displayName} invited you`, 'Finite is social media the way it was meant to be: people you know, newest first, delivered once an hour. No counts, no algorithm, and the feed ends.', accountFields(), 'Join Finite', async (d) => {
    const r = await api('POST', '/api/signup', { ...d, invite: code, tz });
    showRecovery(r.recoveryCode, () => { state.me = null; go('/setup/1'); });
  }, h('p', { class: 'small center muted', style: { marginTop: '16px' } }, 'You’ll be in ', info.inviter.displayName, '’s circle once they confirm it’s you.'));
}

function RecoverPage() {
  return formPage('Get back in', 'Use the recovery code you saved when you joined. No code? Ask whoever runs your Finite for a reset link.', [
    input('username', 'Username', { autocapitalize: 'none', required: true }),
    input('recoveryCode', 'Recovery code', { autocapitalize: 'characters', required: true, placeholder: 'XXXX-XXXX-XXXX-XXXX' }),
    input('newPassword', 'New password', { type: 'password', autocomplete: 'new-password', minLength: 10, required: true }),
  ], 'Reset password', async (d) => {
    const r = await api('POST', '/api/recover', d);
    showRecovery(r.recoveryCode, () => { state.me = null; go('/'); });
  });
}

function ResetPage(token) {
  return formPage('Choose a new password', null, [input('newPassword', 'New password', { type: 'password', autocomplete: 'new-password', minLength: 10, required: true })], 'Save', async (d) => {
    const r = await api('POST', '/api/reset', { token, newPassword: d.newPassword });
    showRecovery(r.recoveryCode, () => { state.me = null; go('/'); });
  });
}

// ---------- post card ----------

/** Photos, swipeable, with a quiet counter and dots over the picture. */
function photoCarousel(photos, altFor) {
  const ar = photos[0]?.width && photos[0]?.height ? Math.min(1.91, Math.max(0.8, photos[0].width / photos[0].height)) : 0.8;
  const slides = h('div', { class: 'slides', tabindex: 0, 'aria-label': `${photos.length} photo${photos.length > 1 ? 's' : ''}` },
    photos.map((p, i) => h('div', { class: 'slide', style: { '--ar': String(ar) } }, h('img', { src: p.url, alt: p.alt || altFor(i), loading: 'lazy', decoding: 'async', draggable: false, onload: (e) => e.target.classList.add('in') }))));
  const carousel = h('div', { class: 'carousel' }, slides);
  if (photos.length > 1) {
    const count = h('span', { class: 'count', 'aria-hidden': 'true' }, `1/${photos.length}`);
    const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, photos.map((_, i) => h('i', { class: i === 0 ? 'on' : '' })));
    slides.addEventListener('scroll', () => {
      const i = Math.round(slides.scrollLeft / slides.clientWidth);
      [...dots.children].forEach((d, j) => d.classList.toggle('on', i === j));
      count.textContent = `${i + 1}/${photos.length}`;
    }, { passive: true });
    carousel.append(count, dots);
  }
  return { carousel, slides };
}

/** A caption that stays two lines until you ask for more. */
function captionEl(name, text) {
  if (!text) return null;
  const el = h('p', { class: 'caption' }, h('b', {}, name), ' ', text);
  if (text.length > 110 || text.includes('\n')) {
    el.classList.add('clamp');
    const more = h('button', { class: 'more-link', onclick: () => { el.classList.remove('clamp'); more.remove(); } }, 'more');
    return h('div', {}, el, more);
  }
  return el;
}

function postCard(post, { label, detail } = {}) {
  const ask = post.kind === 'ask';
  const pc = post.photos.length ? photoCarousel(post.photos, (i) => post.photos[i]?.alt || `Photo ${i + 1} by ${post.author.displayName}`) : null;
  const carousel = pc ? pc.carousel : null;
  // Liking is a deliberate tap on the heart. Tapping a photo opens it full screen.
  if (pc) pc.slides.addEventListener('click', (e) => { if (e.target.tagName === 'IMG') photoViewer(post.photos, [...pc.slides.querySelectorAll('img')].indexOf(e.target), post.author.displayName); });
  let heart = null;
  if (!post.mine) {
    heart = h('button', { class: 'heart', 'aria-pressed': String(post.likedByMe), 'aria-label': 'Like', onclick: async () => {
      post.likedByMe = !post.likedByMe; heart.setAttribute('aria-pressed', String(post.likedByMe)); buzz(8);
      try { await api('POST', `/api/posts/${post.id}/like`, { liked: post.likedByMe }); } catch (e) { toast(e.message); }
    } }, icon('heart'));
  }
  const keep = post.canKeep ? h('button', { class: 'icon-btn keep-btn', 'aria-pressed': String(!!post.keptByMe), 'aria-label': post.keptByMe ? 'Kept' : 'Keep', title: 'Keep it for yourself. Nobody is told.', onclick: async () => {
    post.keptByMe = !post.keptByMe; keep.setAttribute('aria-pressed', String(post.keptByMe)); buzz(8);
    try { await api(post.keptByMe ? 'POST' : 'DELETE', `/api/keeps/${post.id}`); toast(post.keptByMe ? 'Kept. Only you can see your Keeps.' : 'Removed from Keeps.'); } catch (e) { toast(e.message); }
  } }, icon('keep')) : null;
  const time = post.imported ? post.takenAt : post.takenAt || post.createdAt;
  const sub = [label ? h('span', { class: 'tag' }, label) : null,
    ask ? h('span', { class: 'tag ask-tag' }, 'Asking the circle') : null,
    post.instead ? h('span', { class: 'tag instead' }, `Instead of scrolling: ${post.instead}`) : null,
    post.imported ? h('span', {}, 'From your archive') : null,
    post.location ? h('span', {}, post.location) : null,
    post.album ? h('span', {}, `in ${post.album}`) : null].filter(Boolean);
  const href = `#/u/${encodeURIComponent(post.author.username)}`;
  const shown = (post.tags || []).filter((t) => !t.pending), waiting = (post.tags || []).filter((t) => t.pending);
  return h('article', { class: `post${detail ? ' detail' : ''}${ask ? ' ask-post' : ''}${post.archived ? ' archived' : ''}`, 'data-id': post.id },
    h('header', {},
      h('a', { class: 'who', href }, avatar(post.author, 34),
        h('div', { class: 'who-text' },
          h('div', { class: 'name-line' }, h('span', { class: 'name' }, post.author.displayName),
            post.fromCircle ? h('span', { class: 'circle-dot', title: 'In your circle', 'aria-label': 'in your circle' }) : null,
            h('span', { class: 'time' }, ago(time))),
          sub.length ? h('div', { class: 'sub' }, sub) : null)),
      h('button', { class: 'icon-btn more', 'aria-label': 'More', onclick: () => (post.mine ? ownPostMenu(post) : postMenu(post)) }, icon('more'))),
    ask ? h('div', { class: 'ask-q' }, h('p', {}, post.caption)) : null,
    carousel,
    post.archived ? h('div', { class: 'archived-note' }, 'Archived · only you can see this') : null,
    h('div', { class: 'actions' }, heart,
      post.canComment ? h('a', { class: `icon-btn comment-btn${ask ? ' answer' : ''}`, href: `#/p/${post.id}/comments`, 'aria-label': ask ? 'Answer' : post.hasComments ? 'Comments' : 'Comment', onclick: (e) => openWithTransition(e, post.id) }, icon('comment'), ask ? h('span', {}, 'Answer') : null) : null,
      h('span', { class: 'spacer' }),
      post.mine && post.audience && post.audience !== 'followers' ? h('span', { class: 'aud' }, post.circle ? `Only ${post.circle}` : 'Circle only') : null,
      keep),
    post.mine ? h('div', { class: 'likers' }, post.likers?.length ? `Liked by ${post.likers.map((l) => l.displayName).join(', ')}` : 'No likes yet. That’s fine.') : null,
    ask ? null : captionEl(post.author.displayName, post.caption),
    shown.length || waiting.length ? h('div', { class: 'with-line' }, shown.length ? ['With ', ...shown.flatMap((t, i) => [i ? ', ' : '', h('a', { href: `#/u/${encodeURIComponent(t.username)}` }, t.displayName)])] : null,
      waiting.length ? h('span', { class: 'hint' }, `${shown.length ? ' · ' : ''}Waiting for ${waiting.map((t) => t.displayName.split(' ')[0]).join(', ')} to say yes`) : null) : null,
    post.hasComments && !detail ? h('a', { class: 'view-comments', href: `#/p/${post.id}` }, ask ? 'See answers' : 'View comments') : null);
}

/** Your own post: edit, archive, delete. */
function ownPostMenu(post) {
  sheet('Your post', [
    { label: post.kind === 'ask' ? 'Edit question' : 'Edit caption and alt text', onclick: () => editPostSheet(post) },
    { label: post.archived ? 'Unarchive' : 'Archive (hide, don’t delete)', onclick: async () => {
      await api('POST', `/api/posts/${post.id}/archive`, { archived: !post.archived });
      toast(post.archived ? 'Back on your profile.' : 'Archived. Find it in You → Archive.'); render();
    } },
    { label: 'Delete post', danger: true, onclick: async () => {
      if (!confirm('Delete this post? This can’t be undone.')) return;
      await api('DELETE', `/api/posts/${post.id}`); toast('Deleted'); go('/you');
    } },
  ]);
}

function editPostSheet(post) {
  document.querySelector('.sheet-bg')?.remove();
  const cap = h('textarea', { rows: 3, maxLength: 280, 'aria-label': post.kind === 'ask' ? 'Question' : 'Caption' }); cap.value = post.caption || '';
  const alts = post.photos.map((ph, i) => {
    const t = h('input', { type: 'text', maxLength: 300, placeholder: 'Describe this photo for people who can’t see it', 'aria-label': `Alt text for photo ${i + 1}` }); t.value = ph.alt || '';
    return { ph, t, row: h('div', { class: 'alt-row' }, h('img', { src: ph.url, alt: '' }), t) };
  });
  const close = () => bg.remove();
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
    h('div', { class: 'sheet edit-sheet', role: 'dialog', 'aria-label': 'Edit post' }, h('div', { class: 'grabber' }),
      h('h2', {}, post.kind === 'ask' ? 'Edit question' : 'Edit post'),
      h('label', { class: 'tiny' }, post.kind === 'ask' ? 'Question' : 'Caption'), cap,
      alts.length ? [h('label', { class: 'tiny' }, 'Alt text'), ...alts.map((a) => a.row)] : null,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => {
        try { await api('PATCH', `/api/posts/${post.id}`, { caption: cap.value, alts: alts.map((a) => ({ photoId: a.ph.id, alt: a.t.value })) }); close(); toast('Saved.'); render(); }
        catch (e) { toast(e.message); }
      } }, 'Save'), h('button', { class: 'btn ghost', onclick: close }, 'Cancel'))));
  document.body.append(bg); dragToClose(bg);
  cap.focus();
}

/** Full-screen photos: swipe between them, pinch or double-tap to zoom, swipe down to close. */
function photoViewer(photos, start = 0, who = '') {
  let i = Math.max(0, start), scale = 1, tx = 0, ty = 0;
  const img = h('img', { class: 'pv-img', alt: '' });
  const count = h('div', { class: 'pv-count' });
  const show = () => { img.src = photos[i].url; img.alt = photos[i].alt || `Photo by ${who}`; count.textContent = photos.length > 1 ? `${i + 1} / ${photos.length}` : ''; scale = 1; tx = ty = 0; apply(); };
  const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; };
  const close = () => { bg.classList.add('out'); setTimeout(() => bg.remove(), 220); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight' && i < photos.length - 1) { i++; show(); } if (e.key === 'ArrowLeft' && i > 0) { i--; show(); } };
  const bg = h('div', { class: 'pv', role: 'dialog', 'aria-label': 'Photo' }, img, count,
    h('button', { class: 'pv-x', 'aria-label': 'Close', onclick: close }, '×'));
  const pts = new Map(); let startDist = 0, startScale = 1, sx = 0, sy = 0, lastTap = 0;
  bg.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; startDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); startScale = scale; } else { sx = e.clientX - tx; sy = e.clientY - ty; } });
  bg.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; scale = Math.min(4, Math.max(1, startScale * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / startDist)); apply(); }
    else if (pts.size === 1) { tx = e.clientX - sx; ty = e.clientY - sy; if (scale === 1) { tx = Math.abs(tx) > Math.abs(ty) ? tx : 0; bg.style.setProperty('--pv-fade', String(1 - Math.min(0.6, Math.abs(ty) / 400))); } apply(); }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size) return;
    if (scale === 1) {
      if (ty > 110) return close();
      if (tx < -70 && i < photos.length - 1) { i++; show(); } else if (tx > 70 && i > 0) { i--; show(); } else { tx = ty = 0; apply(); }
      bg.style.setProperty('--pv-fade', '1');
    }
    const t = Date.now(); if (t - lastTap < 280 && e.target === img) { scale = scale > 1 ? 1 : 2.5; tx = ty = 0; apply(); lastTap = 0; } else lastTap = t; // zoom only; it never likes
  };
  bg.addEventListener('pointerup', up); bg.addEventListener('pointercancel', up);
  document.addEventListener('keydown', key);
  document.body.append(bg); show(); buzz(5);
}

/** Drag a sheet's top down to close it. */
function dragToClose(bg) {
  const sh = bg.querySelector('.sheet'); if (!sh) return;
  let y0 = null, dy = 0;
  sh.addEventListener('pointerdown', (e) => { if (sh.scrollTop > 0 || /INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) return; y0 = e.clientY; dy = 0; sh.style.transition = 'none'; });
  sh.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sh.style.transform = `translateY(${dy}px)`; });
  const end = () => { if (y0 == null) return; sh.style.transition = ''; if (dy > 90) { sh.style.transform = 'translateY(100%)'; setTimeout(() => bg.remove(), 200); } else sh.style.transform = ''; y0 = null; };
  sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
}
/** A tiny IndexedDB store for drafts: photos stay on this device until you share. */
const draftStore = (() => {
  const db = () => new Promise((res, rej) => { const r = indexedDB.open('finite', 1); r.onupgradeneeded = () => r.result.createObjectStore('drafts'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('drafts', mode); const r = fn(t.objectStore('drafts')); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); }); };
  return { get: (k) => run('readonly', (st) => st.get(k)), put: (k, v) => run('readwrite', (st) => st.put(v, k)).catch(() => {}), del: (k) => run('readwrite', (st) => st.delete(k)).catch(() => {}) };
})();
const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch { /* not supported */ } };

// ---------- Instagram accounts you follow (public Creator and Business accounts) ----------

function igAvatar(a, size) {
  return a?.picture ? h('img', { class: 'avatar', src: a.picture, alt: '', width: size, height: size, style: { width: `${size}px`, height: `${size}px` } })
    : h('span', { class: 'avatar', style: { width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.42}px` } }, (a?.name || a?.username || '?')[0].toUpperCase());
}

function igCard(m, { label } = {}) {
  const a = m.account || { username: m.username, name: m.username };
  const carousel = m.photos?.length ? photoCarousel(m.photos, (i) => `Photo ${i + 1} from ${a.name}`).carousel : null;
  if (carousel && m.video) { carousel.classList.add('is-video'); carousel.append(h('span', { class: 'video-tag' }, 'Video · watch it on ' + (m.platformName || 'their site'))); }
  const cap = m.caption && m.caption.length > 600 ? m.caption.slice(0, 600).trimEnd() + '…' : m.caption;
  const where = `${m.handle || a.handle || `@${a.username}`} · ${m.platformName || a.platformName || 'Instagram'}`;
  return h('article', { class: 'post ig-post' },
    h('header', {},
      h('a', { class: 'who', href: `#/ig/${encodeURIComponent(a.username)}` }, igAvatar(a, 34),
        h('div', { class: 'who-text' },
          h('div', { class: 'name-line' }, h('span', { class: 'name' }, a.name), h('span', { class: 'time' }, ago(m.date))),
          h('div', { class: 'sub' }, label ? h('span', { class: 'tag' }, label) : null, h('span', {}, where))))),
    carousel,
    carousel ? captionEl(a.name, cap) : h('p', { class: 'text-post' }, cap));
}

function igFollowButton(username, following, after) {
  const b = h('button', { class: `btn small${following ? '' : ' primary'}` }, following ? 'Following' : 'Follow');
  b.onclick = async () => {
    b.disabled = true;
    try {
      if (following) await api('DELETE', `/api/ig/follows/${encodeURIComponent(username)}`);
      else { await api('POST', '/api/ig/follows', { username }); toast('Following. Their latest post is in your next delivery.'); }
      following = !following; b.textContent = following ? 'Following' : 'Follow'; b.classList.toggle('primary', !following);
      after?.(following);
    } catch (e) { toast(e.message); } finally { b.disabled = false; }
  };
  return b;
}

async function IgProfilePage(username) {
  const page = h('div', {}, topbar(`@${username}`, { back: '/following' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  let d;
  try { d = await api('GET', `/api/ig/u/${encodeURIComponent(username)}`); }
  catch { try { const l = await api('GET', `/api/ig/lookup?username=${encodeURIComponent(username)}`); d = { account: l.account, following: l.following, posts: l.recent }; } catch (e) { put(body, h('p', { class: 'muted' }, e.message)); return page; } }
  const a = d.account;
  put(body, h('div', { class: 'profile-head' }, igAvatar(a, 76), h('div', { style: { flex: 1, minWidth: 0 } },
    h('h1', {}, a.name), h('div', { class: 'muted small' }, `${a.handle || `@${a.username}`} · on ${a.platformName || 'Instagram'}`), a.bio ? h('p', {}, a.bio) : null)),
    h('div', { class: 'row', style: { marginBottom: '6px' } }, igFollowButton(a.username, d.following)),
    h('p', { class: 'hint' }, `A public ${a.platformName || 'Instagram'} account. Their newest post comes with your next delivery. You don’t need a ${a.platformName || 'Instagram'} account for this.`));
  page.append(h('div', { class: 'feed' }, d.posts.map((m) => igCard({ ...m, account: a }))));
  if (!d.posts.length) put(body, h('p', { class: 'muted center' }, 'Nothing to show yet. Finite shows photos and words, not videos.'));
  return page;
}

// ---------- the feed ----------

/** Your circle across the top of Home. A ring means something new in this delivery. Your circle only: no suggestions, ever. */
/** The end of the feed: an open ring draws itself closed-but-not-quite, then the words fade in. */
function endRing() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('class', 'end-ring'); svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(NS, 'circle');
  c.setAttribute('cx', 32); c.setAttribute('cy', 32); c.setAttribute('r', 24); c.setAttribute('pathLength', 100);
  svg.append(c);
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.closest('.delivery-end')?.classList.add('arrived'); io.disconnect(); }
  }, { threshold: 0.6 });
  requestAnimationFrame(() => io.observe(svg));
  onLeave(() => io.disconnect());
  return svg;
}

// ---------- weather & light, gently reflected in the app ----------
function wxKind(code) {
  if (code == null) return null;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if (code >= 95) return 'storm';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code <= 1) return 'clear';
  return 'cloud';
}
function dayPhase(sun, now = Date.now()) {
  if (!sun?.sunrise || !sun?.sunset) return 'day';
  if (now < sun.sunrise - 30 * 60_000 || now > sun.sunset + 40 * 60_000) return 'night';
  if (Math.abs(now - sun.sunset) < 60 * 60_000 || Math.abs(now - sun.sunrise) < 40 * 60_000) return 'golden';
  return 'day';
}
/** A faint tint (and, unless reduced motion, slow rain or snow) at the top of every screen. */
const wxOn = () => localStorage.getItem('finite-wx-anim') === 'on' || !!localStorage.getItem('finite-wx-preview'); // off unless you turn it on

function setAmbience(t) {
  const el = document.documentElement;
  let a = null;
  if (t?.weather || t?.sun) a = { wx: wxKind(t.weather?.code), phase: dayPhase(t.sun) };
  if (a) localStorage.setItem('finite-ambience', JSON.stringify({ ...a, at: Date.now() }));
  else { try { const c = JSON.parse(localStorage.getItem('finite-ambience') || 'null'); if (c && Date.now() - c.at < 3 * 3600_000) a = c; } catch { /* none */ } }
  const preview = localStorage.getItem('finite-wx-preview'); // Settings → Look lets you try each one
  if (preview) a = { wx: preview === 'night' ? 'clear' : preview, phase: preview === 'night' ? 'night' : a?.phase === 'night' ? 'day' : a?.phase || 'day' };
  if (!wxOn()) a = null; // weather effects are off: no tint, no animation
  el.dataset.wx = a?.wx || ''; el.dataset.phase = a?.phase || '';
  let box = document.querySelector('.ambience');
  if (!box) { box = h('div', { class: 'ambience', 'aria-hidden': 'true' }); document.body.prepend(box); }
  weatherAnim.start(box, a?.wx, a?.phase);
}

/** Gentle, lifelike weather at the top of the screen. Layered for depth, moved by a slow wind, faded out before the posts. */
const weatherAnim = (() => {
  let raf = 0, canvas = null, key = '', S = null, last = 0, T = 0;
  const off = () => !wxOn() || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;
  // Smooth wind: a few slow sine waves, so gusts rise and fall instead of jittering.
  const wind = (t) => 0.55 * Math.sin(t * 0.13) + 0.3 * Math.sin(t * 0.37 + 1.7) + 0.15 * Math.sin(t * 0.91 + 4.1);

  function cloudPuffs(r) {
    // A cumulus: a flat-ish base with rounded towers on top.
    const puffs = [];
    const n = 9 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5;
      puffs.push({ dx: u * r * 2.2 + rnd(-r * .12, r * .12), dy: -Math.cos(u * Math.PI) * r * rnd(.35, .7) + rnd(0, r * .12), r: r * rnd(.38, .62) * (1 - Math.abs(u) * .5) });
    }
    return puffs;
  }

  function seed(kind, phase, W, H) {
    const area = Math.max(0.6, W / 420);
    const s = { kind, phase, W, H, layers: [], flash: 0, bolt: null, shoot: null, nextShoot: rnd(8, 25) };
    if (kind === 'rain' || kind === 'storm') {
      const heavy = kind === 'storm' ? 1.6 : 1;
      // far, mid, near: thinner, slower and fainter the further away
      s.layers = [[.35, 90], [.65, 55], [1, 26]].map(([z, n]) => Array.from({ length: Math.round(n * area * heavy) }, () => ({ x: rnd(-40, W + 40), y: rnd(-H, H), z, v: rnd(620, 820) * (.55 + z * .6), l: rnd(14, 24) * (.5 + z), o: rnd(.12, .22) + z * .2 })));
      s.mist = Array.from({ length: 3 }, (_, i) => ({ x: rnd(0, W), y: rnd(H * .1, H * .6), r: rnd(W * .4, W * .7), v: rnd(6, 14) * (i % 2 ? 1 : -1) }));
    } else if (kind === 'snow') {
      s.layers = [[.35, 70], [.65, 40], [1, 14]].map(([z, n]) => Array.from({ length: Math.round(n * area) }, () => ({ x: rnd(0, W), y: rnd(-H, H), z, r: rnd(.8, 1.6) * (.6 + z * 1.6), v: rnd(16, 26) * (.5 + z * .9), ph: rnd(0, TAU), sw: rnd(.6, 1.4), amp: rnd(6, 16) * z, o: rnd(.5, .9) })));
    } else if (kind === 'cloud') {
      // two layers: high thin clouds drift slowly, nearer fuller ones a little faster
      s.layers = [[.5, 3], [1, 3]].map(([z, n]) => Array.from({ length: n }, (_, i) => { const r = rnd(38, 60) * (.7 + z * .5); return { x: (i / n) * (W + 2 * r * 2.4) - r * 2.4 + rnd(-30, 30), y: rnd(26, H * .42) * (1.2 - z * .4), z, r, v: rnd(5, 9) * (.4 + z * .7), puffs: cloudPuffs(r) }; }));
    } else if (kind === 'fog') {
      s.layers = Array.from({ length: 7 }, (_, i) => ({ x: rnd(-W * .5, W), y: 20 + i * (H * .11) + rnd(-8, 8), w: rnd(W * .7, W * 1.3), hgt: rnd(28, 60), v: rnd(5, 12) * (i % 2 ? 1 : -.8), o: rnd(.2, .34), ph: rnd(0, TAU) }));
    } else if (kind === 'clear' && phase === 'night') {
      const tints = ['255,255,255', '255,244,232', '232,240,255', '255,236,214'];
      s.layers = Array.from({ length: Math.round(70 * area) }, () => { const big = Math.random() < .12; return { x: rnd(0, W), y: rnd(0, H * .8), r: big ? rnd(1.3, 2) : rnd(.5, 1.1), c: tints[Math.floor(rnd(0, tints.length))], ph: rnd(0, TAU), f: rnd(.8, 2.4), base: big ? .8 : rnd(.35, .7) }; });
    } else if (kind === 'clear') {
      s.rays = Array.from({ length: 14 }, (_, i) => ({ a: (i / 14) * TAU + rnd(-.12, .12), w: rnd(.035, .09), l: rnd(.7, 1.15), ph: rnd(0, TAU), f: rnd(.15, .35) }));
      s.motes = Array.from({ length: Math.round(18 * area) }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(.6, 1.6), v: rnd(3, 8), ph: rnd(0, TAU) }));
    }
    return s;
  }

  function lightningPath(W, H) {
    const pts = [[rnd(W * .2, W * .8), -10]];
    while (pts.at(-1)[1] < H * .75) { const [x, y] = pts.at(-1); pts.push([x + rnd(-28, 28), y + rnd(14, 30)]); }
    return pts;
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.05, (t - (last || t)) / 1000); last = t; T += dt;
    const cx = canvas.getContext('2d');
    const W = canvas.clientWidth, H = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!S || canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); const [k, p] = key.split('|'); S = seed(k, p, W, H); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, W, H);
    const dk = dark(), w = wind(T);

    if (S.kind === 'rain' || S.kind === 'storm') {
      // a soft, moving haze behind the rain
      for (const m of S.mist) {
        m.x += m.v * dt; if (m.x - m.r > W) m.x = -m.r; if (m.x + m.r < 0) m.x = W + m.r;
        const g = cx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r);
        const c = dk ? '150,170,200' : '120,140,165';
        g.addColorStop(0, `rgba(${c},${S.kind === 'storm' ? .14 : .08})`); g.addColorStop(1, `rgba(${c},0)`);
        cx.fillStyle = g; cx.fillRect(0, 0, W, H);
      }
      const slant = 0.16 + w * 0.12;
      cx.lineCap = 'round';
      for (const layer of S.layers) for (const p of layer) {
        p.y += p.v * dt; p.x -= p.v * slant * dt;
        if (p.y - p.l > H) { p.y = rnd(-60, -10); p.x = rnd(-40, W + 80); }
        if (p.x < -60) p.x += W + 120;
        const x2 = p.x + p.l * slant, y2 = p.y - p.l;
        const g = cx.createLinearGradient(p.x, p.y, x2, y2);
        const c = dk ? '200,220,245' : '80,115,160';
        g.addColorStop(0, `rgba(${c},${p.o})`); g.addColorStop(1, `rgba(${c},0)`);
        cx.strokeStyle = g; cx.lineWidth = .6 + p.z * .9;
        cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(x2, y2); cx.stroke();
      }
      if (S.kind === 'storm') {
        if (S.flash <= 0 && Math.random() < dt / 9) { S.flash = 1; S.flicker = Math.random() < .6; S.bolt = Math.random() < .5 ? lightningPath(W, H) : null; }
        if (S.flash > 0) {
          const k = S.flash * (S.flicker && S.flash < .55 && S.flash > .4 ? .3 : 1);
          cx.fillStyle = `rgba(${dk ? '200,210,255' : '255,255,255'},${k * (dk ? .14 : .4)})`; cx.fillRect(0, 0, W, H);
          if (S.bolt && S.flash > .5) {
            cx.strokeStyle = `rgba(255,255,255,${(S.flash - .5) * 1.4})`; cx.lineWidth = 1.6; cx.shadowColor = 'rgba(190,210,255,.9)'; cx.shadowBlur = 12;
            cx.beginPath(); S.bolt.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y))); cx.stroke(); cx.shadowBlur = 0;
          }
          S.flash -= dt * 1.9;
        }
      }
    } else if (S.kind === 'snow') {
      for (const layer of S.layers) for (const p of layer) {
        p.ph += dt * p.sw;
        p.y += p.v * dt; p.x += (Math.sin(p.ph) * p.amp * .9 + w * 18 * p.z) * dt;
        if (p.y - p.r > H) { p.y = -p.r - rnd(0, 20); p.x = rnd(-20, W + 20); }
        if (p.x > W + 20) p.x = -20; if (p.x < -20) p.x = W + 20;
        // near flakes are soft and out of focus; far ones are crisp points
        const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (1.4 + p.z));
        const c = dk ? '255,255,255' : '170,188,214';
        g.addColorStop(0, `rgba(${c},${p.o})`); g.addColorStop(.45, `rgba(${c},${p.o * .6})`); g.addColorStop(1, `rgba(${c},0)`);
        cx.fillStyle = g; cx.beginPath(); cx.arc(p.x, p.y, p.r * (1.4 + p.z), 0, TAU); cx.fill();
      }
    } else if (S.kind === 'cloud') {
      for (const layer of S.layers) for (const c of layer) {
        c.x += c.v * (1 + w * .3) * dt; if (c.x - c.r * 2.4 > W) { c.x = -c.r * 2.4; c.y = rnd(26, H * .42) * (1.2 - c.z * .4); c.puffs = cloudPuffs(c.r); }
        const base = dk ? [70, 76, 88] : [255, 255, 255], shade = dk ? [40, 44, 54] : [196, 204, 216];
        for (const p of c.puffs) {
          const x = c.x + p.dx, y = c.y + p.dy;
          // lit from above: bright tops, cooler grey undersides
          const g = cx.createRadialGradient(x, y - p.r * .35, p.r * .1, x, y, p.r);
          const a = (dk ? .3 : .55) * (.55 + c.z * .45);
          g.addColorStop(0, `rgba(${base},${a})`); g.addColorStop(.7, `rgba(${shade},${a * .7})`); g.addColorStop(1, `rgba(${shade},0)`);
          cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, p.r, 0, TAU); cx.fill();
        }
      }
    } else if (S.kind === 'fog') {
      for (const f of S.layers) {
        f.x += f.v * dt; f.ph += dt * .2;
        if (f.x > W) f.x = -f.w; if (f.x + f.w < 0) f.x = W;
        const y = f.y + Math.sin(f.ph) * 6;
        const c = dk ? '200,205,215' : '150,158,170';
        cx.save(); cx.translate(f.x + f.w / 2, y); cx.scale(f.w / 2, f.hgt / 2);
        const g = cx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(${c},${f.o})`); g.addColorStop(1, `rgba(${c},0)`);
        cx.fillStyle = g; cx.beginPath(); cx.arc(0, 0, 1, 0, TAU); cx.fill(); cx.restore();
      }
    } else if (S.kind === 'clear' && S.phase === 'night') {
      // a soft moon glow in the corner
      const mg = cx.createRadialGradient(W * .66, 30, 0, W * .66, 30, 120);
      mg.addColorStop(0, `rgba(${dk ? '220,228,255' : '150,165,215'},${dk ? .22 : .2})`); mg.addColorStop(1, 'rgba(150,165,215,0)');
      cx.fillStyle = mg; cx.fillRect(0, 0, W, H);
      cx.fillStyle = dk ? 'rgba(240,242,255,.85)' : 'rgba(120,135,190,.55)'; cx.beginPath(); cx.arc(W * .66, 30, 9, 0, TAU); cx.fill();
      cx.fillStyle = dk ? 'rgba(0,0,0,1)' : 'rgba(246,243,238,1)'; cx.globalCompositeOperation = 'destination-out'; cx.beginPath(); cx.arc(W * .66 + 4.5, 27, 8, 0, TAU); cx.fill(); cx.globalCompositeOperation = 'source-over';
      for (const s of S.layers) {
        s.ph += dt * s.f;
        const a = s.base * (.55 + .45 * Math.sin(s.ph)) * (dk ? 1 : .75);
        const col = dk ? s.c : '70,80,140';
        cx.fillStyle = `rgba(${col},${a})`; cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, TAU); cx.fill();
        if (s.r > 1.3) { cx.strokeStyle = `rgba(${col},${a * .35})`; cx.lineWidth = .6; cx.beginPath(); cx.moveTo(s.x - s.r * 3, s.y); cx.lineTo(s.x + s.r * 3, s.y); cx.moveTo(s.x, s.y - s.r * 3); cx.lineTo(s.x, s.y + s.r * 3); cx.stroke(); }
      }
      S.nextShoot -= dt;
      if (!S.shoot && S.nextShoot <= 0) { S.shoot = { x: rnd(W * .1, W * .7), y: rnd(10, H * .35), vx: rnd(260, 360), vy: rnd(60, 110), life: 1 }; S.nextShoot = rnd(25, 55); }
      if (S.shoot) {
        const m = S.shoot; m.x += m.vx * dt; m.y += m.vy * dt; m.life -= dt * 1.4;
        const g = cx.createLinearGradient(m.x, m.y, m.x - m.vx * .18, m.y - m.vy * .18);
        g.addColorStop(0, `rgba(${dk ? '255,255,255' : '80,90,150'},${Math.max(0, m.life) * .8})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        cx.strokeStyle = g; cx.lineWidth = 1.2; cx.beginPath(); cx.moveTo(m.x, m.y); cx.lineTo(m.x - m.vx * .18, m.y - m.vy * .18); cx.stroke();
        if (m.life <= 0) S.shoot = null;
      }
    } else if (S.kind === 'clear') {
      const sx = W * .84, sy = 14, golden = S.phase === 'golden';
      const warm = golden ? '255,146,72' : '255,204,110';
      const breathe = 1 + .04 * Math.sin(T * .5);
      const g = cx.createRadialGradient(sx, sy, 0, sx, sy, 220 * breathe);
      g.addColorStop(0, `rgba(${warm},${dk ? .32 : .48})`); g.addColorStop(.25, `rgba(${warm},${dk ? .14 : .2})`); g.addColorStop(1, `rgba(${warm},0)`);
      cx.fillStyle = g; cx.fillRect(0, 0, W, H);
      // god rays: uneven widths and lengths, each slowly brightening and fading
      cx.save(); cx.translate(sx, sy); cx.rotate(T * .01); cx.globalCompositeOperation = dk ? 'lighter' : 'source-over';
      for (const r of S.rays) {
        const a = (.05 + .07 * (.5 + .5 * Math.sin(T * r.f + r.ph))) * (dk ? .8 : 1);
        const len = 320 * r.l;
        const rg = cx.createLinearGradient(0, 0, Math.cos(r.a) * len, Math.sin(r.a) * len);
        rg.addColorStop(0, `rgba(${warm},${a})`); rg.addColorStop(1, `rgba(${warm},0)`);
        cx.fillStyle = rg; cx.beginPath(); cx.moveTo(0, 0);
        cx.arc(0, 0, len, r.a - r.w, r.a + r.w); cx.closePath(); cx.fill();
      }
      cx.restore();
      // a faint lens flare along the diagonal
      for (const [k, rad, al] of [[.45, 16, .07], [.7, 9, .06], [1.05, 26, .04]]) {
        const fx = sx - (sx - W * .3) * k, fy = sy + (H * .55 - sy) * k;
        const fg = cx.createRadialGradient(fx, fy, 0, fx, fy, rad);
        fg.addColorStop(0, `rgba(${warm},${al})`); fg.addColorStop(1, `rgba(${warm},0)`);
        cx.fillStyle = fg; cx.beginPath(); cx.arc(fx, fy, rad, 0, TAU); cx.fill();
      }
      // dust drifting in the light
      for (const m of S.motes) {
        m.ph += dt * .6; m.y -= m.v * dt * .3; m.x += Math.sin(m.ph) * 4 * dt;
        if (m.y < -4) { m.y = H + 4; m.x = rnd(0, W); }
        const near = Math.max(0, 1 - Math.hypot(m.x - sx, m.y - sy) / 300);
        cx.fillStyle = `rgba(${warm},${.15 + near * .45})`; cx.beginPath(); cx.arc(m.x, m.y, m.r, 0, TAU); cx.fill();
      }
    }
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; last = 0; }
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (canvas && key && !off() && !raf) raf = requestAnimationFrame(frame); });
  return {
    start(box, kind, phase) {
      const k = `${kind || ''}|${phase || ''}`;
      if (!kind || off()) { stop(); canvas?.remove(); canvas = null; key = ''; S = null; return; }
      if (k === key && canvas?.isConnected && raf) return;
      stop(); key = k; S = null;
      if (!canvas || !canvas.isConnected) { canvas = h('canvas', { class: 'wx-canvas' }); box.append(canvas); }
      raf = requestAnimationFrame(frame);
    },
    restart() { key = ''; setAmbience(null); },
  };
})();
const WX_ICONS = {
  clear: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  night: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.5 4.3 4.3 0 0 0 7 18z"/>',
  rain: '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 5.5 4.3 4.3 0 0 0 7 14z"/><path d="M9 17l-1 3M13 17l-1 3M17 17l-1 3"/>',
  snow: '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 5.5 4.3 4.3 0 0 0 7 14z"/><path d="M9 18h.01M13 19h.01M17 18h.01"/>',
  storm: '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 5.5 4.3 4.3 0 0 0 7 14z"/><path d="M12.5 15l-2 3.5h3l-2 3.5"/>',
  fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
};
function wxIcon(kind, night) {
  const k = kind === 'clear' && night ? 'night' : kind || 'cloud';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'wx-icon'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = WX_ICONS[k]; // constant markup above, never user data
  return svg;
}

/** Today, folded into one quiet line. Tap it for the full card. */
function todayLine(t) {
  if (!t || !t.show) return null;
  if (!t.setUp && !t.headlines.length) return h('a', { class: 'today-line', href: '#/today' }, wxIcon('cloud'), h('span', { class: 'tl-text' }, 'Add your weather and your day'), h('span', { class: 'chev' }, '›'));
  const w = t.weather;
  const now = Date.now();
  const ev = t.events.find((e) => !e.allDay && e.start > now) || t.events.find((e) => e.allDay);
  return h('button', { class: 'today-line', type: 'button', 'aria-label': 'Open today', onclick: () => todaySheet(t) },
    w ? wxIcon(wxKind(w.code), dayPhase(t.sun) === 'night') : null,
    w ? h('b', { class: 'tl-temp' }, `${w.temp}°`) : h('b', {}, 'Today'),
    h('span', { class: 'tl-text' }, ev ? `${ev.allDay ? 'Today' : timeFmt(ev.start)} · ${ev.title}` : w?.rainAt ? `Rain around ${timeFmt(w.rainAt)}` : w?.text || t.place || ''),
    h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
}
function todaySheet(t) {
  document.querySelector('.sheet-bg')?.remove();
  const close = () => bg.remove();
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
    h('div', { class: 'sheet today-sheet', role: 'dialog', 'aria-label': 'Today' }, h('div', { class: 'grabber', 'aria-hidden': 'true' }), TodayCard(t),
      h('button', { class: 'btn ghost block', onclick: close }, 'Close')));
  document.body.append(bg);
}
/** Wide screens: your circle as a simple list beside the feed. */
function asideCircle(friends) {
  if (!friends.length) return h('a', { class: 'card aside-empty', href: '#/circle' }, 'Your circle is the people you actually know. Add them in person →');
  return h('section', { class: 'card aside-circle' }, h('div', { class: 'today-head' }, h('b', {}, 'Your circle'), h('a', { class: 'hint', href: '#/circle', style: { marginLeft: 'auto' } }, 'See all')),
    friends.slice(0, 8).map((f) => h('a', { class: 'aside-person', href: `#/u/${encodeURIComponent(f.username)}` }, avatar(f, 32), h('span', {}, f.displayName))));
}

function circleRow(friends, items, me) {
  const firstPost = new Map();
  for (const it of items) if (it.post && it.kind !== 'memory' && !firstPost.has(it.post.author.username)) firstPost.set(it.post.author.username, it.post.id);
  const order = [...firstPost.keys()];
  const ordered = [...friends.filter((x) => firstPost.has(x.username)).sort((a, b) => order.indexOf(a.username) - order.indexOf(b.username)),
    ...friends.filter((x) => !firstPost.has(x.username))];
  const person = (u, { href, onclick, fresh, label, extra }) => h(href ? 'a' : 'button', { class: `friend${fresh ? ' fresh' : ''}`, ...(href ? { href } : { type: 'button', onclick }),
    'aria-label': fresh ? `${u.displayName}, new post` : label || u.displayName },
    h('span', { class: 'ring' }, avatar(u, 58), extra || null), h('span', { class: 'fname' }, label || u.displayName.split(' ')[0]));
  return h('nav', { class: 'friends-row', 'aria-label': 'Your circle' },
    me ? person(me.user, { href: '#/post', label: 'You', extra: me.postedToday ? null : h('span', { class: 'plus', 'aria-hidden': 'true' }, '+') }) : null,
    ordered.map((u) => firstPost.has(u.username)
      ? person(u, { fresh: true, onclick: () => document.querySelector(`.post[data-id="${firstPost.get(u.username)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) })
      : person(u, { href: `#/u/${encodeURIComponent(u.username)}` })),
    h('a', { class: 'friend', href: '#/circle' }, h('span', { class: 'ring add' }, '+'), h('span', { class: 'fname' }, friends.length ? 'Add' : 'Your circle')));
}

/** The delivery: posts newest first, each counted once it's really been on screen. */
function deliveryItems(f, list) {
  const timers = new Map();
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const el = en.target;
      if (en.isIntersecting && en.intersectionRatio >= 0.6) {
        if (timers.has(el)) continue;
        timers.set(el, setTimeout(async () => {
          io.unobserve(el);
          const { kind, id, ref } = el.dataset;
          try {
            if (kind === 'post' || kind === 'recap') await api('POST', '/api/views', { postId: Number(id) });
            else await api('POST', '/api/cards/seen', { kind, ref });
          } catch { /* best effort */ }
        }, el.dataset.kind === 'birthday' ? 300 : 1000));
      } else if (timers.has(el)) { clearTimeout(timers.get(el)); timers.delete(el); }
    }
  }, { threshold: [0, 0.6] });
  onLeave(() => io.disconnect());
  for (const it of f.items) {
    let el;
    if (it.kind === 'birthday') {
      el = h('div', { class: 'specialcard' },
        h('h2', {}, `It’s ${it.user.displayName}’s birthday 🎂`),
        h('p', { class: 'muted' }, 'A real message beats a post.'),
        h('a', { class: 'btn', href: 'sms:&body=' + encodeURIComponent('Happy birthday! 🎂') }, `Text ${it.user.displayName}`));
      el.dataset.ref = it.ref;
    } else if (it.kind === 'ig') {
      el = igCard(it.ig, { label: it.label });
      el.dataset.ref = it.ig.id;
    } else if (it.kind === 'memory') {
      el = h('div', {}, h('div', { class: 'specialcard', style: { marginBottom: '0' } }, h('h2', {}, `${it.yearsAgo} year${it.yearsAgo > 1 ? 's' : ''} ago today`), h('p', { class: 'muted' }, 'One memory a day. Just this one.')), postCard(it.post));
      el.dataset.ref = it.ref;
    } else {
      el = postCard(it.post, { label: it.kind === 'recap' ? 'From your circle this week' : it.label || null });
      el.dataset.id = it.post.id;
    }
    el.dataset.kind = it.kind;
    list.append(el);
    io.observe(el);
  }
}

/** Home: your circle, then this hour's delivery. Read as long as you like; once you leave, it waits for the next one. */
async function HomePage() {
  const [f, friends, me, t, ins] = await Promise.all([api('GET', '/api/feed'), api('GET', '/api/friends').catch(() => []), api('GET', '/api/me'),
    api('GET', '/api/today').catch(() => null), api('GET', '/api/instead').catch(() => null)]);
  state.me = me;
  setAmbience(t);
  if (f.state === 'down') return PhoneDownLock(f.downUntil);
  const page = h('div', { class: 'home-page' }, topbar(null, { right: h('div', { class: 'row', style: { gap: '4px', flexWrap: 'nowrap' } },
    f.testMode ? h('span', { class: 'pill', title: 'No deliveries: posts show right away' }, 'Test mode') : null,
    h('a', { class: 'icon-btn', href: '#/down', 'aria-label': 'Put your phone down' }, icon('moon')),
    h('a', { class: `icon-btn${me.lettersWaiting ? ' has-dot' : ''}`, href: '#/letters', 'aria-label': me.lettersWaiting ? 'Letters: a new one is here' : 'Letters' }, icon('letter')),
    h('a', { class: 'icon-btn', href: '#/search', 'aria-label': 'Search people and accounts' }, icon('search'))) }));
  const list = h('div', { class: 'feed' });
  // Wide screens: the full Today card and your circle sit beside the feed instead of above it.
  const aside = h('aside', { class: 'home-aside', 'aria-label': 'Today' }, TodayCard(t), asideCircle(friends));
  page.append(h('div', { class: 'home-grid' }, list, aside));
  if (me.lettersWaiting) list.append(h('a', { class: 'letter-notice', href: '#/letters' }, h('span', { class: 'env', 'aria-hidden': 'true' }, icon('letter')),
    h('span', {}, h('b', {}, me.lettersWaiting === 1 ? 'A letter came this morning' : `${me.lettersWaiting} letters came this morning`), h('span', { class: 'hint' }, 'Open it when you have a quiet minute'))));
  if (me.tagsWaiting) list.append(h('a', { class: 'notice', href: '#/tags' }, `You were tagged in ${me.tagsWaiting === 1 ? 'a post' : `${me.tagsWaiting} posts`}. Show on your profile?`));
  if (me.toConfirm) list.append(h('a', { class: 'notice', href: '#/circle' }, `${me.toConfirm} ${me.toConfirm === 1 ? 'person is' : 'people are'} waiting for you to confirm they’re in your circle →`));
  list.append(circleRow(friends, f.items, me));
  const line = todayLine(t);
  if (line) list.append(h('div', { class: 'today-line-slot' }, line));

  if (f.state === 'bedtime') {
    list.append(endCard('Finite is resting.', `Back at ${timeFmt(f.until)}. Sleep well. Your circle is still here if you need them.`, f));
    return page;
  }
  const posts = f.items.filter((i) => (i.post || i.ig) && i.kind !== 'memory');
  if (!posts.length && !f.testMode) {
    const n = noteOpen();
    if (n >= 3) list.append(h('section', { class: 'nudge' },
      h('b', {}, `That’s ${n} visits in the last hour.`),
      h('p', {}, `Nothing new arrives until ${f.nextDelivery ? timeFmt(f.nextDelivery) : 'the top of the hour'}. Maybe the urge is boredom, not missing out?`),
      h('a', { class: 'btn small', href: '#/instead' }, 'Find something to do instead')));
    list.append(quoteBlock(f));
    return page;
  }
  const people = new Set(posts.map((i) => i.post?.author?.username || i.ig?.username)).size;
  if (posts.length) list.append(h('header', { class: 'dhead' },
    h('span', { class: 'dhead-kicker' }, f.testMode ? 'Right now' : `${timeFmt(f.lastDelivery)} delivery`),
    h('h2', {}, `${posts.length} new post${posts.length === 1 ? '' : 's'}`),
    h('span', { class: 'hint' }, `from ${people} ${people === 1 ? 'person' : 'people'} · newest first${f.testMode ? '' : ` · next at ${timeFmt(f.nextDelivery)}`}`)));
  deliveryItems(f, list);

  // The end of this delivery.
  const done = h('button', { class: 'btn primary', onclick: async () => {
    const r = await api('POST', '/api/feed/done');
    const sm = r.summary;
    toast(sm && sm.posts ? `You saw ${sm.posts} post${sm.posts === 1 ? '' : 's'} from ${sm.people} ${sm.people === 1 ? 'person' : 'people'} in ${sm.minutes} min.` : 'See you next delivery.');
    render();
  } }, 'I’m done');
  const quote = QUOTES[Math.floor(Date.now() / 3600_000) % QUOTES.length];
  list.append(h('section', { class: 'delivery-end' },
    endRing(),
    h('p', { class: 'tiny' }, posts.length ? 'You’re all caught up' : 'Nothing new right now'),
    h('figure', { class: 'end-quote' }, h('blockquote', {}, quote.q), h('figcaption', { class: 'muted' }, '— ', quote.by, quote.src ? `, ${quote.src}` : '')),
    h('p', { class: 'muted' }, f.testMode ? 'Test mode: deliveries are off, so posts show up right away.' : `When you leave, the next delivery comes at ${f.nextDelivery ? timeFmt(f.nextDelivery) : 'the top of the hour'}. Your circle is always open.`),
    f.testMode ? null : done));
  return page;
}

/** Count visits to an empty Home in the last hour (kept on this device only). */
function noteOpen() {
  const now = Date.now();
  let opens = [];
  try { opens = JSON.parse(localStorage.getItem('finite-opens') || '[]').filter((t) => now - t < 3600_000); } catch { /* fresh */ }
  if (!opens.length || now - opens.at(-1) > 60_000) opens.push(now); // re-renders within a minute don't count
  localStorage.setItem('finite-opens', JSON.stringify(opens));
  return opens.length;
}

/** Shown when this delivery is spent or there's nothing new: a line worth reading, then go live. */
function quoteBlock(f) {
  const q = QUOTES[Math.floor(Date.now() / 3600_000) % QUOTES.length];
  const next = f.nextDelivery ? timeFmt(f.nextDelivery) : null;
  const box = h('section', { class: 'gate inline' });
  const sm = f.summary;
  const leave = () => {
    try { window.close(); } catch { /* only works for windows a script opened */ }
    box.replaceChildren(h('div', { class: 'gate-in' }, h('div', { class: 'ring', 'aria-hidden': 'true' }),
      h('p', { class: 'serif', style: { fontSize: '1.4rem' } }, 'Go well.'), next ? h('p', { class: 'muted' }, `Next delivery at ${next}.`) : null));
  };
  box.append(h('div', { class: 'gate-in' },
    h('p', { class: 'muted small' }, f.state === 'waiting' ? 'You’ve read this delivery.' : 'Nothing new since you last looked.', next ? ` The next one comes at ${next}.` : ''),
    sm && sm.posts ? h('p', { class: 'hint' }, `Last time: ${sm.posts} post${sm.posts === 1 ? '' : 's'} from ${sm.people} ${sm.people === 1 ? 'person' : 'people'} in ${sm.minutes} min.`) : null,
    h('figure', {}, h('blockquote', {}, h('h1', {}, q.q)), h('figcaption', { class: 'muted' }, '— ', q.by, q.src ? `, ${q.src}` : '')),
    h('button', { class: 'btn primary leave', onclick: leave }, 'Leave'),
    h('nav', { class: 'gate-links small', 'aria-label': 'Other things' },
      h('span', {}, 'Your circle is open above'), ' · ', h('a', { href: '#/post' }, 'Post'), ' · ', h('a', { href: '#/instead' }, 'Instead'))));
  return box;
}

/** Report or block, from the ⋯ on a post. */
function postMenu(post) {
  sheet(`${post.author.displayName}’s post`, [
    { label: 'Report this post', onclick: () => reportSheet('post', post.id) },
    { label: `Block ${post.author.displayName}`, danger: true, onclick: () => blockUser(post.author) },
  ]);
}
function sheet(title, actions) {
  document.querySelector('.sheet-bg')?.remove();
  const close = () => bg.remove();
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('div', { class: 'grabber' }),
      h('div', { class: 'tiny', style: { textAlign: 'center', marginBottom: '8px' } }, title),
      actions.map((a) => h('button', { class: `btn block${a.danger ? ' danger' : ''}`, onclick: () => { close(); a.onclick(); } }, a.label)),
      h('button', { class: 'btn ghost block', onclick: close }, 'Cancel')));
  document.body.append(bg); dragToClose(bg);
  bg.querySelector('button')?.focus();
}
function reportSheet(kind, id) {
  const send = (reason) => api('POST', '/api/reports', { kind, id, reason }).then(() => toast('Thanks. Whoever runs this Finite will look at it.')).catch((e) => toast(e.message));
  sheet('Why are you reporting this?', ['Spam', 'Hurtful or harassing', 'Nudity or sexual content', 'Violence or danger', 'Something else'].map((r) => ({ label: r, onclick: () => send(r) })));
}
async function blockUser(u) {
  if (!confirm(`Block ${u.displayName}? You won’t see each other anywhere on Finite, and they’ll leave your circle and followers. They aren’t told.`)) return;
  try { await api('POST', '/api/blocks', { userId: u.id }); toast(`${u.displayName} is blocked.`); go('/'); } catch (e) { toast(e.message); }
}

// ---------- Today card ----------

const fillAt = (text, at) => (at ? text.replace('{at}', timeFmt(at)) : text);

/** A link out of Finite: websites open in a new tab, app links (spotify:, calshow:) open the app. */
function out(url, ...kids) {
  const web = /^https?:/i.test(url);
  return h('a', { href: url, ...(web ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, ...kids);
}

/** Weather, sun, your next few things, three headlines. Same size every time, then it ends. */
function TodayCard(t, { compact = false } = {}) {
  if (!t || !t.show) return null;
  if (!t.setUp && !t.headlines.length) {
    return compact ? h('a', { class: 'card today-setup', href: '#/today' }, h('b', {}, 'Add your day here'),
      h('span', { class: 'hint' }, ' Weather, your calendar, headlines and links to the apps you’d rather open.')) : null;
  }
  const w = t.weather;
  const rows = [];
  if (w || t.sun) {
    rows.push(h('div', { class: 'today-wx' },
      w ? h('div', {}, h('span', { class: 'today-temp' }, `${w.temp}°`), ' ', h('span', {}, w.text || ''),
        t.weatherUrl ? h('span', { class: 'today-go' }, out(t.weatherUrl, 'Forecast ↗')) : null) : null,
      h('div', { class: 'hint' },
        w && w.high != null ? `H ${w.high}° · L ${w.low}°` : '',
        w?.rainAt ? ` · Rain likely around ${timeFmt(w.rainAt)}` : '',
        t.sun?.sunset && t.sun.sunset > Date.now() ? `${w ? ' · ' : ''}Sunset ${timeFmt(t.sun.sunset)}`
          : t.sun?.sunrise && t.sun.sunrise > Date.now() ? `${w ? ' · ' : ''}Sunrise ${timeFmt(t.sun.sunrise)}`
          : t.sun?.polar === 'night' ? ' · No sunrise today' : '')));
  }
  if (t.events.length || t.reminders.length || t.calendar.error) {
    rows.push(h('ul', { class: 'today-list' },
      t.events.map((e) => h('li', {}, h('span', { class: 'when' }, e.allDay ? 'All day' : timeFmt(e.start)),
        h('span', {}, e.title,
          e.joinUrl ? h('span', { class: 'today-go' }, out(e.joinUrl, 'Join ↗')) : null,
          e.mapUrl ? h('span', { class: 'today-go' }, out(e.mapUrl, 'Map ↗')) : null))),
      t.moreEvents ? h('li', { class: 'hint' }, h('span', { class: 'when' }, ''), `and ${t.moreEvents} more`) : null,
      t.reminders.map((r) => h('li', {}, h('span', { class: 'when' }, '○'), h('span', {}, r))),
      t.calendar.error ? h('li', { class: 'hint' }, t.calendar.error) : null,
      t.calendarUrl ? h('li', { class: 'hint' }, h('span', { class: 'when' }, ''), out(t.calendarUrl, 'Open your calendar ↗')) : null));
  } else if (t.calendar.connected) {
    rows.push(h('p', { class: 'hint', style: { margin: '8px 0 0' } }, 'Nothing else on your calendar today.'));
  }
  if (t.headlines.length) {
    rows.push(h('ul', { class: 'today-news' }, t.headlines.map((x) => h('li', {}, x.url ? out(x.url, x.title) : x.title, h('span', { class: 'hint' }, ` · ${x.source}`)))));
  }
  if (t.links?.length) {
    rows.push(h('nav', { class: 'today-links', 'aria-label': 'Your links' }, t.links.map((l) => out(l.url, l.label))));
  } else if (t.quickLinks?.length && !compact) {
    rows.push(h('div', { class: 'today-quick' }, h('div', { class: 'hint' }, 'Add the apps you’d rather open, one tap each:'),
      h('div', { class: 'chips' }, t.quickLinks.map((a) => h('button', { class: 'chip', onclick: async (e) => {
        const nav = e.target.closest('.today-quick');
        try {
          const cur = (await api('GET', '/api/today/settings')).links;
          await api('PUT', '/api/today/links', { items: [...cur, { label: a.name, url: a.url }] });
          e.target.replaceWith(h('span', { class: 'chip added' }, `✓ ${a.name}`));
        } catch (x) { toast(x.message); }
        if (nav && !nav.querySelector('button.chip')) render();
      } }, `+ ${a.name}`)), h('a', { class: 'chip', href: '#/today' }, 'More…'))));
  }
  return h('section', { class: 'card today', 'aria-label': 'Today' },
    h('div', { class: 'today-head' }, h('b', {}, 'Today'), h('span', { class: 'hint' }, t.place || ''),
      h('a', { class: 'hint', href: '#/today', 'aria-label': 'Today card settings', style: { marginLeft: 'auto' } }, 'Edit')),
    rows,
    t.weather ? h('div', { class: 'today-credit' }, h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Weather by Open-Meteo')) : null);
}

async function TodaySetupPage() {
  const s = await api('GET', '/api/today/settings');
  const page = h('div', {}, topbar('Today card', { back: '/settings' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  const save = async (patch, msg) => { try { const r = await api('PUT', '/api/today/settings', patch); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); render(); } catch (e) { toast(e.message); } };

  put(body, h('p', { class: 'muted' }, 'One small card at the top of each delivery: weather, your next few things, three headlines and your links. It never updates live and there’s no “more”. It also shapes the Instead ideas: rain means indoor ideas, a free evening means making a plan.'));

  // Place
  const qIn = h('input', { type: 'search', id: 'place', placeholder: 'Your town or city', autocomplete: 'off' });
  const results = h('ul', { class: 'list' });
  const find = async (e) => {
    e.preventDefault();
    try {
      const r = await api('GET', `/api/today/places?q=${encodeURIComponent(qIn.value)}`);
      results.replaceChildren(...(r.places.length ? r.places.map((p) => h('li', {}, h('span', { style: { flex: 1 } }, p.name, h('span', { class: 'hint' }, ` ${p.region}`)),
        h('button', { class: 'btn', onclick: () => save({ place: p }, `Weather for ${p.name}.`) }, 'Use'))) : [h('li', { class: 'hint' }, 'No places found.')]));
    } catch (x) { toast(x.message); }
  };
  put(body, h('h2', {}, 'Weather'),
    s.place ? h('div', { class: 'row' }, h('span', { style: { flex: 1 } }, s.place.name), h('button', { class: 'btn ghost', onclick: () => save({ place: null }, 'Weather removed.') }, 'Remove')) : null,
    h('form', { class: 'row', style: { flexWrap: 'nowrap', marginTop: '8px' }, onsubmit: find }, qIn, h('button', { class: 'btn', type: 'submit' }, 'Find')),
    h('div', { class: 'hint' }, 'Just a town name, never GPS.'), results,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Temperature unit', style: { marginTop: '10px' } },
      ['c', 'f'].map((u) => h('button', { type: 'button', 'aria-pressed': String(s.unit === u), onclick: () => save({ unit: u }) }, u === 'c' ? '°C' : '°F'))));

  // Calendar
  const link = h('input', { type: 'url', id: 'ics', placeholder: 'https://… or webcal://…', autocomplete: 'off' });
  const shortcutOut = h('div');
  const makeKey = async (name) => {
    const r = await api('POST', '/api/share-token', { name });
    shortcutOut.replaceChildren(h('div', { class: 'card stack' },
      h('div', {}, h('label', {}, 'Address'), h('div', { class: 'recovery', style: { fontSize: '.85rem', wordBreak: 'break-all' } }, r.todayEndpoint)),
      h('div', {}, h('label', {}, 'Authorization header'), h('div', { class: 'recovery', style: { fontSize: '.8rem', wordBreak: 'break-all' } }, `Bearer ${r.token}`)),
      h('p', { class: 'hint' }, 'Shown once. This key can only send today’s list and save links; it can’t read anything. Remove it any time under Settings → Devices.')));
  };
  const full = s.calendars.length >= s.maxCalendars;
  put(body, h('h2', {}, 'Calendars & to-dos'),
    h('p', { class: 'muted small' }, `Connect up to ${s.maxCalendars} calendar links (say, home, work and your to-do app). Finite shows only today, and to-dos that are due.`),
    s.calendars.length ? h('ul', { class: 'list' }, s.calendars.map((c) => h('li', {},
      h('span', { style: { flex: 1 } }, 'Connected ', h('span', { class: 'hint' }, `(${c.host})`)),
      h('button', { class: 'btn ghost danger', onclick: () => save({ removeCalendar: c.id }, 'Calendar removed.') }, 'Remove')))) : null,
    full ? h('p', { class: 'hint' }, 'That’s the most. Remove one to add another.') :
      h('form', { class: 'row', style: { flexWrap: 'nowrap' }, onsubmit: (e) => { e.preventDefault(); save({ calendarLink: link.value }, (r) => `Connected. ${r.eventsToday} thing${r.eventsToday === 1 ? '' : 's'} today${r.todosToday ? `, ${r.todosToday} to-do${r.todosToday === 1 ? '' : 's'}` : ''}.`); } },
        link, h('button', { class: 'btn', type: 'submit' }, 'Connect')),
    h('details', { class: 'how' }, h('summary', {}, 'Where to find your calendar link'),
      h('ul', { class: 'muted small' },
        h('li', {}, h('b', {}, 'Google Calendar'), ' (on a computer): Settings → your calendar → “Secret address in iCal format”.'),
        h('li', {}, h('b', {}, 'Outlook'), ': Settings → Calendar → Shared calendars → Publish a calendar → ICS link.'),
        h('li', {}, h('b', {}, 'iCloud'), ': Calendar → share icon next to a calendar → Public Calendar → copy link. Anyone with that link can see that calendar, so the Shortcut below is more private.'),
        h('li', {}, h('b', {}, 'Proton Calendar'), ': Settings → Calendars → Share via link → full view.'),
        h('li', {}, h('b', {}, 'Fastmail'), ': Settings → Calendars → Edit & share → Share with the world → iCalendar link.'),
        h('li', {}, h('b', {}, 'Yahoo Calendar'), ': the gear next to a calendar → Share → “Link to import into calendar apps”.'),
        h('li', {}, h('b', {}, 'Todoist'), ': Settings → Calendar → Calendar subscription URL (tasks with dates show as events).'),
        h('li', {}, h('b', {}, 'TickTick'), ': Settings → Calendar → Subscribe → “Subscribe to TickTick in other calendars”.'),
        h('li', {}, h('b', {}, 'Nextcloud and other CalDAV'), ': the calendar’s menu → Copy subscription link (to-dos come through too).'))),
    h('p', { class: 'hint' }, 'Finite reads them at most every 15 minutes. Links stay on the server and are never shown again, not even to you.'),
    h('h3', {}, 'Or send today’s list from your phone'),
    h('p', { class: 'muted small' }, 'Sends just today’s events and reminders. Nothing older or later ever leaves your phone.', s.shortcutLastSent ? ` Last sent ${when(s.shortcutLastSent)}.` : ''),
    h('details', { class: 'how' }, h('summary', {}, 'iPhone: Calendar and Reminders, with Shortcuts'),
      h('ol', { class: 'muted small' },
        h('li', {}, 'Shortcuts → + → “Find Calendar Events” where Start Date is today.'),
        h('li', {}, 'Add “Repeat with Each”, and inside it a “Text” action: Start Date (formatted as Time, short), a space, then Title. After the loop, “Combine Text” with New Lines.'),
        h('li', {}, 'Optional: do the same with “Find Reminders” (Due Date is today, not completed) and Title only.'),
        h('li', {}, 'Add “Get Contents of URL”: the address below, Method POST, Header Authorization = Bearer + your key, Request Body JSON with “events” = the combined text (and “reminders”).'),
        h('li', {}, 'Automation tab → Time of Day (e.g. 6:00) → run this Shortcut, so it happens every morning.'))),
    h('details', { class: 'how' }, h('summary', {}, 'Android, Zapier, IFTTT, Make, Home Assistant…'),
      h('p', { class: 'muted small' }, 'Anything that can send a web request works: Tasker or Automate on Android, a Zapier or Make zap from Google Calendar, Notion or Trello, an IFTTT applet, or Home Assistant. Send a POST to the address below with the Authorization header and a JSON body like this:'),
      h('pre', { class: 'code' }, '{\n  "events": [\n    { "title": "Climbing", "start": "2026-12-17T18:30:00-05:00", "location": "The gym" },\n    { "title": "Mum’s birthday", "allDay": true }\n  ],\n  "reminders": ["Return library book"]\n}'),
      h('p', { class: 'hint' }, 'Plain text works too: “events” as lines like “9:30 Standup”. Each send replaces today’s list.')),
    h('button', { class: 'btn', onclick: () => makeKey('Today list') }, 'Create a key'), shortcutOut);

  // Your links
  let links = s.links.map((l) => ({ ...l }));
  const linkList = h('ul', { class: 'list' });
  const linkErr = h('div', { class: 'error' });
  const saveLinks = async (next, msg) => {
    linkErr.textContent = '';
    try { links = (await api('PUT', '/api/today/links', { items: next })).links; drawLinks(); if (msg) toast(msg); }
    catch (e) { linkErr.textContent = e.message; }
  };
  const drawLinks = () => {
    linkList.replaceChildren(...links.map((l, i) => h('li', {},
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', {}, l.label), h('div', { class: 'hint', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, /^https?:/.test(l.url) ? l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : `App link · ${l.url}`)),
      h('button', { class: 'btn ghost', 'aria-label': `Move ${l.label} up`, disabled: i === 0, onclick: () => { const n = [...links]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; saveLinks(n); } }, '↑'),
      h('button', { class: 'btn ghost subtle', onclick: () => saveLinks(links.filter((_, j) => j !== i), 'Removed.') }, 'Remove'))));
    drawCatalog();
  };
  const ideas = h('div', { class: 'catalog' });
  const filter = h('input', { type: 'search', id: 'appfilter', placeholder: 'Find an app: music, Libby, chess…', autocomplete: 'off', oninput: () => drawCatalog() });
  const drawCatalog = () => {
    const f = filter.value.trim().toLowerCase();
    const groups = s.catalog.map((g) => ({ ...g, apps: g.apps.filter((a) => (!a.apple || APPLE) && !links.some((l) => l.url === a.url)
      && (!f || a.name.toLowerCase().includes(f) || g.name.toLowerCase().includes(f))) })).filter((g) => g.apps.length);
    ideas.replaceChildren(...(groups.length ? groups.map((g) => h('details', { class: 'how', open: !!f },
      h('summary', {}, g.name, h('span', { class: 'hint' }, ` ${g.apps.length}`)),
      h('div', { class: 'chips' }, g.apps.map((a) => h('button', { class: 'chip', disabled: links.length >= 8,
        onclick: () => saveLinks([...links, { label: a.name, url: a.url }], `Added ${a.name}.`) }, `+ ${a.name}`))))) :
      [h('p', { class: 'hint' }, 'Nothing by that name. Add it below with its website.')]));
  };
  const lName = h('input', { type: 'text', id: 'linkname', placeholder: 'Name (e.g. Guitar lessons)', maxLength: 40 });
  const lUrl = h('input', { type: 'text', id: 'linkurl', placeholder: 'Website or app link', autocomplete: 'off', autocapitalize: 'none', inputmode: 'url' });
  put(body, h('h2', {}, 'Your links'),
    h('p', { class: 'muted small' }, 'Up to 8 apps or websites you’d rather open: music, maps, a book, your notes, a lesson. They sit on the Today card. Finite won’t link to endless feeds like Instagram, TikTok, Facebook, X or Reddit.'),
    linkList, h('h3', {}, 'Add an app'), filter, ideas,
    h('h3', {}, 'Or any website or app link'),
    h('form', { class: 'stack', style: { marginTop: '10px' }, onsubmit: (e) => { e.preventDefault(); if (links.length >= 8) { linkErr.textContent = 'Up to 8 links.'; return; }
      saveLinks([...links, { label: lName.value, url: lUrl.value }], 'Added.').then(() => { if (!linkErr.textContent) { lName.value = ''; lUrl.value = ''; } }); } },
      lName, h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, lUrl, h('button', { class: 'btn', type: 'submit' }, 'Add'))),
    linkErr,
    h('p', { class: 'hint' }, 'App links work too, like spotify: or obsidian://, if the app is on your phone. ', h('a', { href: '#/apps' }, 'Choose your apps'), ' so ideas open them too.'));
  drawLinks();

  // Headlines & show
  const hl = h('input', { type: 'checkbox', id: 'hl', checked: s.headlines, onchange: (e) => save({ headlines: e.target.checked }) });
  const show = h('input', { type: 'checkbox', id: 'showtoday', checked: s.show, onchange: (e) => save({ show: e.target.checked }) });
  put(body, h('h2', {}, 'Headlines'),
    h('div', { class: 'row' }, hl, h('label', { for: 'hl', style: { margin: 0, fontWeight: 400 } }, 'Three headlines from your Outside sources')),
    h('p', { class: 'hint' }, h('a', { href: '#/outside/sources' }, 'Choose sources'), '. Three a day, and each one opens its article.'),
    h('h2', {}, 'Card'),
    h('div', { class: 'row' }, show, h('label', { for: 'showtoday', style: { margin: 0, fontWeight: 400 } }, 'Show the Today card')));
  return page;
}

const APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);

/** Which app you use for each kind of thing. Ideas, calendar places and “open your calendar” follow it. */
async function AppsPage() {
  const d = await api('GET', '/api/apps');
  const page = h('div', {}, topbar('Your apps', { back: '/settings' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  put(body, h('p', { class: 'muted' }, 'Pick the apps you already use. “Read a chapter” then opens your book app, “find a park nearby” opens your maps, and places on your calendar open there too. Nothing is shared with these apps; Finite only makes the links.'));
  const set = async (role, app, el) => {
    try {
      d.chosen = (await api('PUT', '/api/apps', { role, app })).chosen;
      el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.app === (d.chosen[role] || ''))));
    } catch (e) { toast(e.message); }
  };
  put(body, h('section', { class: 'card stack presets' }, h('b', {}, 'Quick setup'), h('div', { class: 'hint' }, 'One tap fills in everything below. You can change any of it after.'),
    h('div', { class: 'row' }, d.presets.map((p) => h('button', { class: 'btn', title: p.apps.join(', '), onclick: async () => {
      try { await api('POST', '/api/apps/preset', { preset: p.id }); toast(`Linked ${p.apps.slice(0, 3).join(', ')} and more.`); render(); } catch (e) { toast(e.message); }
    } }, p.name)))));
  for (const r of d.roles) {
    const row = h('div', { class: 'chips', role: 'group', 'aria-label': r.name });
    const opts = [...r.apps.filter((a) => !a.apple || APPLE || d.chosen[r.id] === a.id), { id: '', name: 'None' }];
    row.append(...opts.map((a) => h('button', { class: 'chip', 'data-app': a.id, 'aria-pressed': String((d.chosen[r.id] || '') === a.id), onclick: () => set(r.id, a.id || null, row) }, a.name)));
    put(body, h('section', { class: 'approle' }, h('h3', {}, r.name), h('div', { class: 'hint' }, r.hint), row));
  }
  put(body, h('p', { class: 'hint', style: { marginTop: '20px' } }, 'Want an app on the Today card itself? ', h('a', { href: '#/today' }, 'Add it to your links'), '.'));
  return page;
}

// Short, well-sourced lines about attention and time. One per hour.
const QUOTES = [
  { q: 'How we spend our days is, of course, how we spend our lives.', by: 'Annie Dillard', src: 'The Writing Life' },
  { q: 'Instructions for living a life: Pay attention. Be astonished. Tell about it.', by: 'Mary Oliver', src: '“Sometimes”' },
  { q: 'Tell me, what is it you plan to do with your one wild and precious life?', by: 'Mary Oliver', src: '“The Summer Day”' },
  { q: 'Almost everything will work again if you unplug it for a few minutes, including you.', by: 'Anne Lamott' },
  { q: 'My experience is what I agree to attend to.', by: 'William James', src: 'The Principles of Psychology' },
  { q: 'Attention is the rarest and purest form of generosity.', by: 'Simone Weil' },
  { q: 'It is not that we have a short time to live, but that we waste a lot of it.', by: 'Seneca', src: 'On the Shortness of Life' },
  { q: 'I went to the woods because I wished to live deliberately.', by: 'Henry David Thoreau', src: 'Walden' },
  { q: 'Rest is not idleness, and to lie sometimes on the grass under trees on a summer’s day… is by no means a waste of time.', by: 'John Lubbock', src: 'The Use of Life' },
  { q: 'The best way out is always through.', by: 'Robert Frost', src: '“A Servant to Servants”' },
  { q: 'Life is what happens to us while we are making other plans.', by: 'Allen Saunders' },
];

function endCard(title, sub, f, caughtUp) {
  const facts = h('div', { class: 'facts small' });
  if (f.timeToday >= 60) facts.append(h('div', {}, `You spent ${mins(f.timeToday)} here today.`));
  if (f.macReaches !== null && f.macReaches !== undefined) facts.append(h('div', {}, `Your Mac caught ${f.macReaches} reach${f.macReaches === 1 ? '' : 'es'} for other feeds today.`));
  return h('section', { class: 'endcard' }, h('div', {},
    h('div', { class: 'ring', 'aria-hidden': 'true' }),
    h('h1', {}, title), h('p', { class: 'muted' }, sub), facts,
    h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '22px' } },
      h('a', { class: 'btn primary', href: '#/instead' }, 'Find something to do'),
      caughtUp ? h('a', { class: 'btn ghost', href: '#/post' }, 'Share a post') : null)));
}

// ---------- composer ----------

async function ComposePage(params) {
  const albumId = params.get('album');
  const insteadId = params.get('instead');
  const insteadItem = insteadId ? (await api('GET', '/api/instead')).done.find((x) => String(x.id) === insteadId) : null;
  const me = state.me = await api('GET', '/api/me');
  const circles = await api('GET', '/api/circles');
  const album = albumId ? circles.albums.find((a) => String(a.id) === albumId) || circles.mine.find((c) => String(c.id) === albumId && c.albumTitle) : null;
  const page = h('div', {}, topbar(insteadItem ? 'Show what you did' : album ? `Add to ${album.albumTitle}` : 'New post', insteadItem || album ? { back: insteadItem ? '/instead' : `/album/${albumId}` } : {}));
  const body = h('div', { class: 'page', style: { paddingTop: '12px' } });
  page.append(body);

  if (insteadId && !insteadItem) {
    put(body, h('h1', {}, 'That one’s from another day.'), h('a', { class: 'btn', href: '#/instead' }, 'Back to Instead'));
    return page;
  }
  if (me.postedToday && !album && !insteadItem) {
    const albums = [...circles.mine.filter((c) => c.albumTitle).map((c) => ({ id: c.id, albumTitle: c.albumTitle })), ...circles.albums];
    put(body, h('h1', {}, 'That’s today’s posts.'),
      h('p', { class: 'muted' }, `Up to ${me.postsPerDay} posts a day keeps Finite small and every post intentional. Tomorrow’s are yours too.`),
      albums.length ? h('div', {}, h('h2', {}, 'Shared albums don’t count'), h('ul', { class: 'list' }, albums.map((a) => h('li', {}, h('a', { class: 'item', href: `#/post?album=${a.id}` }, a.albumTitle, h('span', { class: 'muted' }, 'Add →')))))) : null);
    return page;
  }

  const photos = []; // { bmp, file, alt, crop: { zoom, cx, cy } }
  let sel = 0;
  let aspect = '4:5';
  let asking = false; // "Ask your circle": a question, photos optional
  const plain = !album && !insteadItem;
  const friends = plain ? await api('GET', '/api/friends').catch(() => []) : [];
  const tagged = new Set();
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'hidden' });
  const canvas = h('canvas', { 'aria-label': 'Crop preview. Drag to move the photo.' });
  const stage = h('div', { class: 'editor-stage' }, canvas);
  const tray = h('div', { class: 'photo-tray' });
  const zoom = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, 'aria-label': 'Zoom' });
  const caption = h('textarea', { placeholder: 'Write a caption…', maxLength: 280, rows: 3, 'aria-label': 'Caption' });
  const count = h('div', { class: 'hint' }, '0/280');
  caption.addEventListener('input', () => { count.textContent = `${caption.value.length}/280`; refreshShare(); saveDraft(); });
  const altInput = h('input', { type: 'text', maxLength: 300, class: 'alt-input', placeholder: 'Alt text: describe this photo for people who can’t see it', 'aria-label': 'Alt text for this photo' });
  altInput.addEventListener('input', () => { if (cur()) { cur().alt = altInput.value; saveDraft(); } });
  const tagRow = friends.length ? h('div', { class: 'tag-row' }, h('span', { class: 'hint' }, 'With'),
    h('div', { class: 'tag-chips' }, friends.map((f) => h('button', { type: 'button', class: 'tag-chip', 'aria-pressed': 'false', onclick: (e) => {
      const on = !tagged.has(f.id); on ? tagged.add(f.id) : tagged.delete(f.id); e.currentTarget.setAttribute('aria-pressed', String(on)); saveDraft();
    } }, avatar(f, 22), f.displayName.split(' ')[0])))) : null;
  const refreshShare = () => { share.disabled = asking ? caption.value.trim().length < 3 : !photos.length; };
  // Who sees it: chips, not a dropdown.
  let audience = null;
  if (!album && !insteadItem) {
    const opts = [['followers', 'Followers & circle'], ['circle', 'Circle only'], ...circles.mine.map((c) => [`g${c.id}`, c.name])];
    audience = h('div', { class: 'aud-chips', role: 'radiogroup', 'aria-label': 'Who sees it' }, opts.map(([v, label], i) => h('button', { type: 'button', role: 'radio', class: 'chip', 'data-v': v, 'aria-pressed': String(i === 0), 'aria-checked': String(i === 0), 'data-v': v,
      onclick: (e) => { for (const b of audience.children) { const on = b === e.currentTarget; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); } audience.value = v; } }, label)));
    audience.value = 'followers';
  }
  const err = h('div', { class: 'error' });
  const bar = h('div', { class: 'progressbar hidden' }, h('i', { style: { width: '0%' } }));
  const share = h('button', { class: 'btn primary block', disabled: true }, album ? 'Add to album' : 'Share');
  const aspectSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Crop shape' }, Object.keys(E.ASPECTS).map((k) =>
    h('button', { type: 'button', 'aria-pressed': String(k === aspect), onclick: (e) => {
      aspect = k; [...aspectSeg.children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      for (const ph of photos) ph.crop = E.clampCrop(ph.bmp.width, ph.bmp.height, E.ASPECTS[aspect], ph.crop);
      draw();
    } }, k)));

  const startAsk = () => {
    asking = true; empty.classList.add('hidden'); editor.classList.remove('hidden'); editor.classList.add('asking');
    caption.placeholder = 'Ask your circle something: where to eat, which photo, what to read…';
    share.textContent = 'Ask your circle'; caption.focus(); refreshShare(); draw();
  };
  const empty = h('div', { class: 'compose-empty' },
    h('h1', {}, insteadItem ? insteadItem.text : album ? 'Add to the album' : 'Today’s post'),
    h('p', { class: 'muted' }, insteadItem ? 'Show your circle what you did instead of scrolling. It arrives with the next delivery and doesn’t use your daily post.' :
      album ? 'Additions arrive with the next delivery and don’t count as your daily post.' : `Up to ${me.postsPerDay} posts a day (${me.postsToday} so far), up to 10 photos each. It arrives with the next delivery.`),
    h('button', { class: 'drop-zone', type: 'button', onclick: () => fileInput.click() }, icon('post'), h('b', {}, 'Add photos'), h('span', { class: 'hint' }, 'Up to 10 · you’ll crop them next')),
    plain ? h('button', { class: 'ask-start', type: 'button', onclick: startAsk }, h('b', {}, 'Ask your circle'), h('span', { class: 'hint' }, 'A question, answered in comments. Photos optional.')) : null);
  const editor = h('div', { class: 'hidden' });

  const cur = () => photos[sel];
  function draw() {
    editor.classList.toggle('no-photos', !photos.length);
    if (!photos.length) { tray.replaceChildren(asking ? h('button', { class: 't-add', 'aria-label': 'Add photos', onclick: () => fileInput.click() }, '+') : ''); return; }
    const ph = cur();
    altInput.value = ph.alt || '';
    E.drawPreview(canvas, ph.bmp, E.ASPECTS[aspect], ph.crop);
    stage.style.aspectRatio = aspect === 'Original' ? `${ph.bmp.width} / ${ph.bmp.height}` : aspect.replace(':', ' / ');
    zoom.value = ph.crop.zoom;
    drawTray();
  }
  function drawTray() {
    tray.replaceChildren(...photos.map((ph, i) => {
      const c = h('canvas');
      E.drawPreview(c, ph.bmp, E.ASPECTS[aspect], ph.crop, 160);
      return h('div', { class: 't' + (i === sel ? ' sel' : '') },
        h('button', { class: 't-pick', 'aria-label': `Photo ${i + 1}`, 'aria-pressed': String(i === sel), onclick: () => { sel = i; draw(); } }, c),
        i === sel ? h('button', { class: 't-x', 'aria-label': 'Remove this photo', onclick: () => remove.click() }, '×') : null);
    }), photos.length < 10 ? h('button', { class: 't-add', 'aria-label': 'Add photos', onclick: () => fileInput.click() }, '+') : null);
  }
  const setCrop = (next) => { const ph = cur(); ph.crop = E.clampCrop(ph.bmp.width, ph.bmp.height, E.ASPECTS[aspect], next); E.drawPreview(canvas, ph.bmp, E.ASPECTS[aspect], ph.crop); };
  zoom.addEventListener('input', () => setCrop({ ...cur().crop, zoom: Number(zoom.value) }));
  zoom.addEventListener('change', drawTray);

  // Drag to move, pinch (or scroll) to zoom.
  const pts = new Map();
  let pinch = null;
  stage.addEventListener('pointerdown', (e) => { if (!photos.length) return; stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  stage.addEventListener('pointermove', (e) => {
    const last = pts.get(e.pointerId); if (!last) return;
    const ph = cur();
    if (pts.size === 1) {
      const r = E.cropRect(ph.bmp.width, ph.bmp.height, E.ASPECTS[aspect], ph.crop);
      const k = r.sw / canvas.getBoundingClientRect().width;
      setCrop({ ...ph.crop, cx: ph.crop.cx - ((e.clientX - last.x) * k) / ph.bmp.width, cy: ph.crop.cy - ((e.clientY - last.y) * k) / ph.bmp.height });
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) setCrop({ ...ph.crop, zoom: Math.min(4, Math.max(1, ph.crop.zoom * (d / pinch))) });
      pinch = d; zoom.value = cur().crop.zoom;
    }
  });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drawTray(); };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { if (!photos.length) return; e.preventDefault(); setCrop({ ...cur().crop, zoom: Math.min(4, Math.max(1, cur().crop.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06))) }); zoom.value = cur().crop.zoom; }, { passive: false });

  const remove = h('button', { class: 'btn ghost danger hidden', onclick: () => {
    photos.splice(sel, 1); sel = Math.max(0, sel - 1);
    if (!photos.length && !asking) { editor.classList.add('hidden'); empty.classList.remove('hidden'); } draw(); refreshShare(); saveDraft();
  } }, 'Remove photo');

  fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files].slice(0, 10 - photos.length);
    fileInput.value = '';
    const first = photos.length;
    for (const f of files) {
      try { photos.push({ bmp: await E.loadBitmap(f), file: f, alt: '', crop: { zoom: 1, cx: 0.5, cy: 0.5 } }); }
      catch { toast(`Couldn’t open ${f.name}`); }
    }
    if (photos.length) { empty.classList.add('hidden'); editor.classList.remove('hidden'); if (photos.length > first) sel = first; draw(); refreshShare(); saveDraft(); }
  });

  // Drafts: kept on this device only, so you can finish a post later.
  const DKEY = plain ? 'post' : null;
  let draftTimer = null;
  function saveDraft() {
    if (!DKEY) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      if (!photos.length && !caption.value.trim()) return draftStore.del(DKEY);
      draftStore.put(DKEY, { asking, aspect, caption: caption.value, tags: [...tagged], audience: audience?.value, at: Date.now(),
        photos: photos.map((ph) => ({ file: ph.file, alt: ph.alt, crop: ph.crop })) });
    }, 400);
  }
  if (DKEY) {
    const d = await draftStore.get(DKEY).catch(() => null);
    if (d && (d.photos?.length || d.caption)) {
      const banner = h('div', { class: 'draft-banner' }, h('div', {}, h('b', {}, 'You have a draft'), h('div', { class: 'hint' }, `${d.photos.length ? `${d.photos.length} photo${d.photos.length > 1 ? 's' : ''}` : 'A question'} from ${ago(d.at)}`)),
        h('button', { class: 'btn small primary', onclick: async () => {
          banner.remove();
          aspect = d.aspect || aspect; [...aspectSeg.children].forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === aspect)));
          for (const x of d.photos) { try { photos.push({ bmp: await E.loadBitmap(x.file), file: x.file, alt: x.alt || '', crop: x.crop }); } catch { /* skip */ } }
          caption.value = d.caption || ''; count.textContent = `${caption.value.length}/280`;
          for (const t of d.tags || []) { tagged.add(t); tagRow?.querySelectorAll('.tag-chip').forEach((b, i) => { if (friends[i]?.id === t) b.setAttribute('aria-pressed', 'true'); }); }
          if (d.audience && audience) [...audience.children].forEach((b, i) => { if (b.dataset.v === d.audience) b.click(); });
          if (d.asking) startAsk(); else if (photos.length) { empty.classList.add('hidden'); editor.classList.remove('hidden'); draw(); }
          refreshShare();
        } }, 'Continue'),
        h('button', { class: 'btn small ghost', onclick: () => { draftStore.del(DKEY); banner.remove(); } }, 'Discard'));
      put(body, banner);
    }
  }

  share.addEventListener('click', async () => {
    err.textContent = ''; share.disabled = true; bar.classList.remove('hidden');
    try {
      const uploaded = [];
      for (let i = 0; i < photos.length; i++) {
        const out = await E.render(photos[i].bmp, { aspect: E.ASPECTS[aspect], crop: photos[i].crop });
        const upl = await uploadBlob(out.blob);
        uploaded.push({ uploadId: upl.id });
        bar.firstChild.style.width = `${Math.round(((i + 1) / photos.length) * 100)}%`;
      }
      uploaded.forEach((u, i) => { u.alt = photos[i].alt || ''; });
      const av = audience?.value || 'followers';
      const r = await api('POST', '/api/posts', { kind: asking ? 'ask' : 'photo', tags: [...tagged], caption: caption.value, audience: av.startsWith('g') ? 'circle' : av, circleId: av.startsWith('g') ? Number(av.slice(1)) : null, albumCircleId: album ? Number(albumId) : null, insteadDoneId: insteadItem ? insteadItem.id : null, photos: uploaded });
      if (DKEY) { clearTimeout(draftTimer); await draftStore.del(DKEY); }
      toast(r.deliversAt ? `Shared. It arrives with the ${timeFmt(r.deliversAt)} delivery.` : 'Shared.');
      go(insteadItem ? '/instead' : album ? `/album/${albumId}` : '/you');
    } catch (e) { err.textContent = e.message; share.disabled = false; }
  });

  aspectSeg.classList.add('aspect-float');
  editor.classList.add('compose-editor');
  editor.append(h('div', { class: 'stage-wrap' }, stage, aspectSeg),
    h('div', { class: 'zoom-row' }, h('span', { class: 'hint' }, 'Drag to frame'), zoom),
    tray, remove, altInput,
    h('div', { class: 'caption-row' }, avatar(me.user, 36), h('div', { class: 'caption-box' }, caption, count)),
    tagRow,
    audience ? h('div', { class: 'aud-row' }, h('span', { class: 'hint' }, 'Who sees it'), audience) : null,
    plain ? h('p', { class: 'hint ask-note' }, 'Questions go to your circle only.') : null,
    err, h('div', { class: 'share-bar' }, bar, share));
  put(body, fileInput, empty, editor);
  return page;
}

// ---------- profiles & posts ----------

async function ProfilePage(username, self) {
  const data = await api('GET', `/api/users/${encodeURIComponent(username)}`);
  const u = data.user;
  const rel = data.relation;
  const page = h('div', {}, topbar(self ? 'You' : u.displayName, { back: self ? '/settings' : '/', right: self ? null : h('button', { class: 'btn ghost', 'aria-label': 'More', onclick: () => sheet(u.displayName, [
    { label: `Report ${u.displayName}`, onclick: () => reportSheet('user', u.id) },
    { label: `Block ${u.displayName}`, danger: true, onclick: () => blockUser(u) }]) }, icon('more')) }));
  const body = h('div', { class: 'page' });
  page.append(body);
  const av = avatar(u, 76);
  if (self) {
    const pick = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      e.target.value = '';
      try {
        const bmp = await E.loadBitmap(f);
        const crop = await avatarCropper(bmp);
        if (!crop) return;
        const out = await E.render(bmp, { aspect: 1, crop, maxEdge: 512 });
        const up = await uploadBlob(out.blob);
        await api('PATCH', '/api/me', { avatarUploadId: up.id });
        state.me = null; render();
      } catch (x) { toast(x.message); }
    } });
    put(body, pick);
    av.style.cursor = 'pointer'; av.title = 'Change photo'; av.addEventListener('click', () => pick.click());
  }
  const relLine = rel === 'circle' ? `In your circle since ${new Date(data.friendsSince).toLocaleDateString([], { month: 'long', year: 'numeric' })}`
    : data.followsYou ? 'Follows you' : null;
  put(body, h('div', { class: 'profile-head' }, av, h('div', {},
    h('h1', {}, u.displayName), h('div', { class: 'muted small' }, '@', u.username),
    u.bio ? h('p', {}, u.bio) : null,
    relLine ? h('div', { class: 'muted small' }, rel === 'circle' ? h('span', { class: 'circle-dot' }) : null, relLine) : null)));

  const follow = async () => { try { const r = await api('POST', '/api/follows', { userId: u.id }); toast(r.relation === 'requested' ? `Request sent. ${u.displayName} approves followers.` : `Following ${u.displayName}.`); render(); } catch (e) { toast(e.message); } };
  const unfollow = async () => { await api('DELETE', `/api/follows/${u.id}`); render(); };
  if (self) {
    put(body, h('div', { class: 'row tight', style: { marginBottom: '16px' } },
      h('a', { class: 'btn primary', href: '#/circle' }, 'Your circle'),
      h('a', { class: 'btn', href: '#/following' }, 'Following'),
      h('a', { class: 'btn', href: '#/import' }, 'Import photos')));
  } else if (rel === 'circle') {
    put(body, h('div', { class: 'row', style: { marginBottom: '8px' } },
      h('a', { class: 'btn small primary', href: `#/instead?with=${encodeURIComponent(u.displayName.split(' ')[0])}` }, `Make a plan with ${u.displayName.split(' ')[0]}`),
      h('a', { class: 'btn small', href: `#/letters/new?to=${encodeURIComponent(u.username)}` }, 'Write a letter'),
      data.hasYear ? h('a', { class: 'btn small', href: `#/year/${encodeURIComponent(u.username)}` }, 'Their year') : null),
      h('p', { class: 'hint' }, 'In your circle: all their posts, any time, and you can comment. Seeing each other is better.'));
  } else {
    put(body, h('div', { class: 'row', style: { marginBottom: '14px' } },
      rel === 'following' ? h('button', { class: 'btn', onclick: unfollow }, 'Following ✓') :
        rel === 'requested' ? h('button', { class: 'btn', onclick: unfollow }, 'Requested · cancel') :
          h('button', { class: 'btn primary', onclick: follow }, data.followMode === 'open' ? 'Follow' : 'Ask to follow')),
      rel === 'following' ? h('p', { class: 'hint' }, 'Just their latest post here, and in your deliveries. If you know each other, add each other to your circles in person to see everything.') :
        h('p', { class: 'hint' }, 'Follow to see their posts. To be in each other’s circle, meet up and scan their code.'));
  }
  if (!data.posts.length) put(body, h('p', { class: 'muted center', style: { padding: '30px 0' } }, self ? 'Your posts will live here. Share today’s, or bring your old photos from Instagram or Facebook.' : rel === 'none' || rel === 'requested' ? '' : 'Nothing here yet.'));
  put(body, h('div', { class: 'grid' }, data.posts.map((p) => h('a', { href: `#/p/${p.id}`, class: p.seen ? '' : 'unseen', 'aria-label': `Post from ${new Date(p.date).toLocaleDateString()}` },
    p.cover ? h('img', { src: p.cover, alt: '', loading: 'lazy' }) : null, p.count > 1 ? h('span', { class: 'multi' }) : null,
    p.imported ? h('span', { class: 'old' }, new Date(p.date).getFullYear()) : null))));
  return page;
}

/** Position a new profile photo inside the circle: drag to move, slide or pinch to zoom. Resolves to a crop, or null. */
function avatarCropper(bmp) {
  return new Promise((resolve) => {
    let crop = E.clampCrop(bmp.width, bmp.height, 1, { zoom: 1, cx: 0.5, cy: 0.5 });
    const canvas = h('canvas', { class: 'av-canvas', 'aria-label': 'Drag to move your photo' });
    const draw = () => { crop = E.clampCrop(bmp.width, bmp.height, 1, crop); E.drawPreview(canvas, bmp, 1, crop, 600); };
    const zoom = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, 'aria-label': 'Zoom', oninput: () => { crop = { ...crop, zoom: Number(zoom.value) }; draw(); } });
    // Drag: move the crop centre opposite to the finger, scaled to the visible part of the photo.
    const pts = new Map();
    let last = null, pinch = null;
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) { crop = { ...crop, zoom: Math.min(4, Math.max(1, crop.zoom * (d / pinch))) }; zoom.value = crop.zoom; draw(); }
        pinch = d;
        return;
      }
      const r = canvas.getBoundingClientRect();
      const { sw, sh } = E.cropRect(bmp.width, bmp.height, 1, crop);
      crop = { ...crop, cx: crop.cx - ((e.clientX - last[0]) / r.width) * (sw / bmp.width), cy: crop.cy - ((e.clientY - last[1]) / r.height) * (sh / bmp.height) };
      last = [e.clientX, e.clientY];
      draw();
    });
    const up = (e) => { pts.delete(e.pointerId); pinch = null; const rest = [...pts.values()][0]; if (rest) last = rest; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); crop = { ...crop, zoom: Math.min(4, Math.max(1, crop.zoom * (e.deltaY < 0 ? 1.06 : 0.94))) }; zoom.value = crop.zoom; draw(); }, { passive: false });
    const finish = (val) => { bg.remove(); resolve(val); };
    const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) finish(null); } },
      h('div', { class: 'sheet center av-sheet', role: 'dialog', 'aria-label': 'Position your photo' },
        h('h2', { style: { margin: '2px 0 0' } }, 'Position your photo'),
        h('p', { class: 'hint', style: { margin: 0 } }, 'Drag to move it. Pinch or use the slider to zoom.'),
        h('div', { class: 'av-frame' }, canvas),
        zoom,
        h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
          h('button', { class: 'btn ghost', style: { flex: 1 }, onclick: () => finish(null) }, 'Cancel'),
          h('button', { class: 'btn primary', style: { flex: 1 }, onclick: () => finish(crop) }, 'Use photo'))));
    document.body.append(bg);
    draw();
  });
}

async function invite() {
  try {
    const r = await api('POST', '/api/invites');
    const text = `Join my circle on Finite: social media the way it was meant to be. This link is just for you and works for a day.`;
    if (navigator.share) await navigator.share({ title: 'Finite', text, url: r.url }).catch(() => {});
    else { await navigator.clipboard?.writeText(r.url); toast('Personal invite copied. It works once, for 24 hours, and you’ll confirm it’s them.'); }
  } catch (e) { toast(e.message); }
}

async function PostPage(id) {
  const page = h('div', { class: 'post-page' }, topbar('Post', { back: '/' }));
  try {
    const p = await api('GET', `/api/posts/${id}`);
    const back = page.firstChild.firstChild;
    back.setAttribute('href', p.mine ? '#/you' : `#/u/${encodeURIComponent(p.author.username)}`);
    if (history.length > 1) back.addEventListener('click', (e) => { e.preventDefault(); history.back(); });
    const card = postCard(p, { detail: true });
    page.append(card);
    if (document.documentElement.classList.contains('vt-forward')) { const sl = card.querySelector('.slide'); if (sl) sl.style.viewTransitionName = 'vt-photo'; }
    if (p.canComment) page.append(...await commentsBox(p));
    if (route().endsWith('/comments')) requestAnimationFrame(() => setTimeout(() => page.querySelector('.comments')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 380));
  } catch (e) {
    page.append(h('div', { class: 'page' }, h('p', {}, e.message)));
  }
  return page;
}

/** Comments: only the poster's circle can read or write them. No likes on comments, no counts. */
async function commentsBox(p) {
  const me = state.me || await api('GET', '/api/me');
  const list = h('ul', { class: 'comment-list' });
  const draw = async () => {
    const r = await api('GET', `/api/posts/${p.id}/comments`);
    list.replaceChildren(...r.comments.map((c) => h('li', {}, avatar(c.user, 32),
      h('div', { class: 'c-body' },
        h('div', {}, h('b', {}, c.user.displayName), ' ', c.text),
        h('div', { class: 'c-meta' }, h('span', {}, ago(c.at)),
          c.canDelete ? h('button', { onclick: async () => { await api('DELETE', `/api/comments/${c.id}`); draw(); } }, 'Delete')
            : h('button', { onclick: () => reportSheet('comment', c.id) }, 'Report'))))));
    if (!r.comments.length) list.append(h('li', { class: 'c-empty' }, `Only ${p.mine ? 'your' : `${p.author.displayName.split(' ')[0]}’s`} circle can see comments here.`));
  };
  await draw();
  const input = h('input', { type: 'text', maxLength: 500, placeholder: `Add a comment for ${p.mine ? 'your circle' : p.author.displayName.split(' ')[0]}…`, 'aria-label': 'Comment', enterkeyhint: 'send' });
  const send = h('button', { class: 'send', type: 'submit', disabled: true }, 'Post');
  input.addEventListener('input', () => { send.disabled = !input.value.trim(); });
  const bar = h('form', { class: 'comment-bar', onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    send.disabled = true;
    try { await api('POST', `/api/posts/${p.id}/comments`, { text: input.value }); input.value = ''; await draw(); list.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); input.blur(); }
    catch (x) { toast(x.message); send.disabled = false; }
  } }, avatar(me.user, 32), input, send);
  return [h('section', { class: 'comments', 'aria-label': 'Comments' }, h('h2', { class: 'c-title' }, 'Comments'), bar, list)];
}

// ---------- 2.1: letters, keeps, archive, tags, a year in photos, phone down ----------

/** A grid of posts; questions show as words. */
function postGrid(posts) {
  return h('div', { class: 'grid' }, posts.map((p) => h('a', { href: `#/p/${p.id}`, class: `${p.kind === 'ask' && !p.cover ? 'ask-tile' : ''}${p.seen === false ? ' unseen' : ''}`, 'aria-label': p.kind === 'ask' ? `Question: ${p.caption}` : `Post from ${new Date(p.date).toLocaleDateString()}` },
    p.cover ? h('img', { src: p.cover, alt: '', loading: 'lazy' }) : h('span', {}, p.caption || ''), p.count > 1 ? h('span', { class: 'multi' }) : null)));
}

async function GridListPage(title, url, empty) {
  const d = await api('GET', url);
  const page = h('div', {}, topbar(title, { back: '/you' }));
  page.append(h('div', { class: 'page' }, d.posts.length ? postGrid(d.posts) : h('div', { class: 'empty-state' }, h('div', { class: 'ring', 'aria-hidden': 'true' }), h('p', { class: 'muted' }, empty))));
  return page;
}

async function TagsPage() {
  const d = await api('GET', '/api/me/tags');
  const page = h('div', {}, topbar('Tagged', { back: '/you' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  put(body, h('p', { class: 'muted' }, 'Someone in your circle tagged you. Tags show on the post and your profile only if you say yes.'));
  if (!d.pending.length) put(body, h('div', { class: 'empty-state' }, h('div', { class: 'ring', 'aria-hidden': 'true' }), h('p', { class: 'muted' }, 'Nothing waiting.')));
  for (const p of d.pending) {
    const card = postCard(p);
    put(body, card, h('div', { class: 'row tag-answer' },
      h('button', { class: 'btn primary', onclick: async () => { await api('POST', `/api/tags/${p.id}`, { show: true }); toast('Shown on your profile.'); render(); } }, 'Show it'),
      h('button', { class: 'btn ghost', onclick: async () => { await api('POST', `/api/tags/${p.id}`, { show: false }); toast('Hidden. Nobody is told.'); render(); } }, 'Not on my profile')));
  }
  return page;
}

async function LettersPage() {
  const d = await api('GET', '/api/letters');
  const page = h('div', {}, topbar('Letters', { back: '/', right: h('a', { class: 'btn small primary', href: '#/letters/new' }, 'Write') }));
  const body = h('div', { class: 'page letters-page' });
  page.append(body);
  put(body, h('p', { class: 'muted' }, 'Slow letters to people in your circle. Each arrives at 8 the next morning. No typing dots, no read receipts.'));
  const open = async (l) => {
    if (l.unopened) api('POST', `/api/letters/${l.id}/open`).catch(() => {});
    const close = () => bg.remove();
    const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
      h('div', { class: 'sheet letter-sheet', role: 'dialog', 'aria-label': `Letter from ${l.user.displayName}` }, h('div', { class: 'grabber' }),
        h('div', { class: 'letter-paper' }, h('div', { class: 'letter-from' }, avatar(l.user, 36), h('div', {}, h('b', {}, l.user.displayName), h('div', { class: 'hint' }, new Date(l.at).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })))),
          h('p', { class: 'letter-text' }, l.text)),
        h('div', { class: 'row' }, h('a', { class: 'btn primary', href: `#/letters/new?to=${encodeURIComponent(l.user.username)}`, onclick: close }, 'Write back'), h('button', { class: 'btn ghost', onclick: () => { close(); render(); } }, 'Close'))));
    document.body.append(bg); dragToClose(bg);
  };
  put(body, h('h2', { class: 'in-h' }, 'For you'),
    d.inbox.length ? h('ul', { class: 'letter-list' }, d.inbox.map((l) => h('li', {}, h('button', { class: `letter-row${l.unopened ? ' new' : ''}`, onclick: () => open(l) },
      h('span', { class: 'env', 'aria-hidden': 'true' }, icon('letter')), avatar(l.user, 34),
      h('span', { class: 'lr-text' }, h('b', {}, l.user.displayName), h('span', { class: 'hint' }, l.unopened ? 'New · ' + ago(l.deliversAt) : l.text.slice(0, 60))))))) :
      h('p', { class: 'muted' }, 'No letters yet. Write one: it’s a nice thing to wake up to.'));
  if (d.sent.length) put(body, h('h2', { class: 'in-h' }, 'Sent'), h('ul', { class: 'letter-list sent' }, d.sent.map((l) => h('li', {}, h('div', { class: 'letter-row' },
    avatar(l.user, 30), h('span', { class: 'lr-text' }, h('b', {}, `To ${l.user.displayName}`), h('span', { class: 'hint' }, l.delivered ? `Arrived ${new Date(l.deliversAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}` : `Arrives ${new Date(l.deliversAt).toLocaleString([], { weekday: 'long', hour: 'numeric' })}`)))))));
  return page;
}

async function LetterComposePage(params) {
  const friends = await api('GET', '/api/friends');
  const page = h('div', {}, topbar('Write a letter', { back: '/letters' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  if (!friends.length) { put(body, h('p', { class: 'muted' }, 'Letters go to people in your circle. Add someone in person first.'), h('a', { class: 'btn', href: '#/circle' }, 'Your circle')); return page; }
  let to = friends.find((f) => f.username === params.get('to'))?.id || null;
  const who = h('div', { class: 'tag-chips letter-to', role: 'radiogroup', 'aria-label': 'To' }, friends.map((f) => h('button', { type: 'button', class: 'tag-chip', role: 'radio', 'aria-pressed': String(f.id === to), onclick: (e) => {
    to = f.id; who.querySelectorAll('.tag-chip').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); check();
  } }, avatar(f, 22), f.displayName.split(' ')[0])));
  const text = h('textarea', { class: 'letter-input', rows: 10, maxLength: 2000, placeholder: 'Dear…', 'aria-label': 'Your letter' });
  const send = h('button', { class: 'btn primary block', disabled: true }, 'Send for tomorrow morning');
  const check = () => { send.disabled = !to || text.value.trim().length < 2; };
  text.addEventListener('input', check);
  send.onclick = async () => {
    send.disabled = true;
    try { const r = await api('POST', '/api/letters', { toId: to, text: text.value }); toast(`Sealed. It arrives ${new Date(r.deliversAt).toLocaleString([], { weekday: 'long', hour: 'numeric' })}.`); go('/letters'); }
    catch (e) { toast(e.message); check(); }
  };
  put(body, h('label', { class: 'tiny' }, 'To'), who, h('div', { class: 'letter-paper editable' }, text), h('p', { class: 'hint' }, 'One letter a day to each person. They’ll get it at 8 the next morning, their time.'), send);
  setTimeout(() => (to ? text : who).focus?.(), 60);
  return page;
}

async function YearPage(username, params) {
  const me = state.me || await api('GET', '/api/me');
  const self = !username || username === me.user.username;
  const name = self ? me.user.username : username;
  const year = Number(params.get('y')) || new Date().getFullYear();
  const d = await api('GET', `/api/users/${encodeURIComponent(name)}/year?y=${year}`);
  const page = h('div', {}, topbar(self ? 'Your year' : `${name}’s year`, { back: self ? '/you' : `/u/${encodeURIComponent(name)}` }));
  const body = h('div', { class: 'page year-page' });
  page.append(body);
  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1).toLocaleDateString([], { month: 'short' }));
  const byMonth = new Map(d.months.map((m) => [m.month, m]));
  const nowY = new Date().getFullYear(), nowM = new Date().getMonth() + 1;
  put(body, h('div', { class: 'year-head' },
    h('a', { class: 'icon-btn', href: `#/year/${encodeURIComponent(name)}?y=${year - 1}`, 'aria-label': 'Previous year' }, '‹'),
    h('h1', {}, String(year)),
    year < nowY ? h('a', { class: 'icon-btn', href: `#/year/${encodeURIComponent(name)}?y=${year + 1}`, 'aria-label': 'Next year' }, '›') : h('span', { class: 'icon-btn' })),
    h('p', { class: 'muted center' }, self ? 'One photo for each month. Pick the one that says the most.' : 'One photo for each month, picked by them.'));
  const pick = async (m) => {
    const r = await api('GET', `/api/me/posts-by-month?y=${year}&m=${m}`);
    const close = () => bg.remove();
    const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
      h('div', { class: 'sheet', role: 'dialog', 'aria-label': `Pick ${months[m - 1]}` }, h('div', { class: 'grabber' }),
        h('div', { class: 'tiny', style: { textAlign: 'center', marginBottom: '8px' } }, `${months[m - 1]} ${year}`),
        r.posts.filter((p) => p.cover).length ? h('div', { class: 'grid pick-grid' }, r.posts.filter((p) => p.cover).map((p) => h('button', { onclick: async () => { await api('PUT', '/api/me/year', { year, month: m, postId: p.id }); close(); render(); } }, h('img', { src: p.cover, alt: '' })))) :
          h('p', { class: 'muted center' }, 'No posts from this month.'),
        byMonth.has(m) ? h('button', { class: 'btn ghost block', onclick: async () => { await api('PUT', '/api/me/year', { year, month: m, postId: null }); close(); render(); } }, 'Clear this month') : null,
        h('button', { class: 'btn ghost block', onclick: close }, 'Cancel')));
    document.body.append(bg); dragToClose(bg);
  };
  put(body, h('div', { class: 'year-grid' }, months.map((label, i) => {
    const m = i + 1, got = byMonth.get(m), future = year === nowY && m > nowM;
    const inner = [got?.cover ? h('img', { src: got.cover, alt: '' }) : h('span', { class: 'ym-empty' }, self && !future ? '+' : ''), h('span', { class: 'ym-label' }, label)];
    return self && !future ? h('button', { class: `ym${got ? ' got' : ''}`, onclick: () => pick(m), 'aria-label': `${label}: ${got ? 'change' : 'pick a photo'}` }, ...inner)
      : got ? h('a', { class: 'ym got', href: `#/p/${got.id}` }, ...inner) : h('div', { class: `ym${future ? ' future' : ''}` }, ...inner);
  })));
  if (self) put(body, h('section', { class: 'sgroup', style: { marginTop: '20px' } }, h('div', { class: 'srows' }, stoggle('Show my year to my circle', d.shared, async (on) => { await api('PUT', '/api/me/year', { shared: on }); toast(on ? 'Your circle can see your year.' : 'Your year is just for you.'); }))));
  return page;
}

async function PhoneDownPage() {
  const page = h('div', {}, topbar('Phone down', { back: '/' }));
  const body = h('div', { class: 'page down-page' });
  page.append(body);
  let minutes = 60;
  const opts = [[30, '30 min'], [60, '1 hour'], [90, '1½ hours'], [120, '2 hours']];
  const seg = h('div', { class: 'down-opts', role: 'radiogroup' }, opts.map(([m, l]) => h('button', { type: 'button', role: 'radio', 'aria-pressed': String(m === minutes), onclick: (e) => {
    minutes = m; seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
  } }, l)));
  put(body, h('div', { class: 'down-hero' }, h('div', { class: 'down-moon', 'aria-hidden': 'true' }, icon('moon')),
    h('h1', {}, 'Put it down for a while'),
    h('p', { class: 'muted' }, 'Finite closes itself until the timer ends: no feed, no posting. When you come back, it shows what you did instead.')),
    seg,
    h('button', { class: 'btn primary block down-go', onclick: async () => {
      try { await api('POST', '/api/me/phonedown', { minutes }); buzz(20); go('/'); } catch (e) { toast(e.message); }
    } }, 'Start'),
    h('p', { class: 'hint center' }, 'Tip: tick things off in Instead while you’re away, from any device that isn’t locked.'));
  return page;
}

function PhoneDownLock(until) {
  const end = Date.parse(until);
  const page = h('div', { class: 'down-lock' });
  page.dataset.bare = '1';
  const left = h('div', { class: 'down-left' });
  const ring = h('div', { class: 'down-ring', 'aria-hidden': 'true' });
  const tick = () => {
    const ms = end - Date.now();
    if (ms <= 0) { clearInterval(iv); finish(); return; }
    const m = Math.ceil(ms / 60000);
    left.textContent = m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}` : `${m} min`;
  };
  const iv = setInterval(tick, 15000);
  onLeave(() => clearInterval(iv));
  const finish = async () => {
    const r = await api('POST', '/api/me/phonedown/end').catch(() => ({ minutes: 0, did: [] }));
    page.replaceChildren(h('div', { class: 'down-done' }, h('div', { class: 'ring', 'aria-hidden': 'true' }),
      h('h1', {}, `${r.minutes >= 60 ? `${Math.floor(r.minutes / 60)} h ${r.minutes % 60} min` : `${r.minutes} min`} away`),
      r.did.length ? h('div', {}, h('p', { class: 'muted' }, 'While you were gone:'), h('ul', { class: 'down-did' }, r.did.map((d) => h('li', {}, d.text)))) : h('p', { class: 'muted' }, 'However you spent it, it was yours.'),
      h('button', { class: 'btn primary', onclick: () => render() }, 'Back to Finite')));
  };
  // Ending early takes a deliberate hold, not a tap.
  let hold = null;
  const early = h('button', { class: 'down-early', onpointerdown: () => { early.classList.add('holding'); hold = setTimeout(finish, 2500); }, onpointerup: () => { clearTimeout(hold); early.classList.remove('holding'); }, onpointerleave: () => { clearTimeout(hold); early.classList.remove('holding'); } }, h('i'), h('span', {}, 'Hold to end early'));
  page.append(h('div', { class: 'down-center' }, ring, h('div', { class: 'down-moon', 'aria-hidden': 'true' }, icon('moon')),
    h('h1', {}, 'Phone down'), left, h('p', { class: 'muted' }, `Finite opens again at ${new Date(end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`), early,
    h('a', { class: 'btn ghost small', href: '#/instead' }, 'Tick off what you did')));
  tick();
  return page;
}

// ---------- settings ----------

/** iOS-style grouped list helpers. */
const group = (title, rows, foot) => h('section', { class: 'sgroup' }, title ? h('h3', {}, title) : null, h('div', { class: 'srows' }, rows.filter(Boolean)), foot ? h('p', { class: 'sfoot' }, foot) : null);
const srow = (href, label, value, badge) => h('a', { class: 'srow', href }, h('span', { class: 'slabel' }, label),
  badge ? h('span', { class: 'sbadge' }, badge) : null, value != null ? h('span', { class: 'svalue' }, value) : null, h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
const stoggle = (label, checked, onchange, hint) => {
  const id = `t${Math.random().toString(36).slice(2, 8)}`;
  return h('label', { class: 'srow toggle', for: id }, h('span', { class: 'slabel' }, label, hint ? h('span', { class: 'shint' }, hint) : null),
    h('input', { type: 'checkbox', id, role: 'switch', checked, onchange: (e) => onchange(e.target.checked) }), h('span', { class: 'switch', 'aria-hidden': 'true' }));
};

async function SettingsPage() {
  const me = state.me = await api('GET', '/api/me');
  const s = me.settings, pend = me.pending;
  const page = h('div', { class: 'settings-page' }, topbar('Settings'));
  const body = h('div', { class: 'page' });
  page.append(body);
  const saveSetting = async (key, value) => {
    try {
      const r = await api('POST', '/api/settings', { key, value });
      toast(r.applied === 'now' ? 'Done. That applies now.' : 'Saved. Looser settings start tomorrow, so nothing loosens mid-scroll.');
      render();
    } catch (e) { toast(e.message); }
  };
  const blocked = await api('GET', '/api/blocks').catch(() => []);

  // Bedtime, edited in place
  const bedStart = h('input', { type: 'time', value: minToTime(s.bedtime?.start ?? 1380), 'aria-label': 'Bedtime starts' });
  const bedEnd = h('input', { type: 'time', value: minToTime(s.bedtime?.end ?? 360), 'aria-label': 'Bedtime ends' });
  const bedTimes = h('div', { class: 'srow sub bed', hidden: !s.bedtime }, bedStart, h('span', { class: 'muted' }, 'to'), bedEnd);
  const saveBed = () => { if (bedStart.value && bedEnd.value) saveSetting('bedtime', { start: timeToMin(bedStart.value), end: timeToMin(bedEnd.value) }); };
  bedStart.addEventListener('change', saveBed); bedEnd.addEventListener('change', saveBed);
  const bedPending = pend.bedtime ? `Changes to ${pend.bedtime.value ? `${minToTime(pend.bedtime.value.start)}–${minToTime(pend.bedtime.value.end)}` : 'off'} tomorrow` : null;

  put(body,
    h('div', { class: 'me-row' },
      h('a', { class: 'me-link', href: '#/you' }, avatar(me.user, 56), h('div', { class: 'me-text' }, h('b', {}, me.user.displayName), h('span', {}, `@${me.user.username} · your profile`))),
      h('a', { class: 'btn small', href: '#/edit-profile' }, 'Edit')),

    group('People', [
      srow('#/circle', 'Your circle', `${me.circleSize} of ${me.circleMax}`, me.toConfirm ? `${me.toConfirm} to confirm` : null),
      srow(me.followRequests ? '#/followers' : '#/following', 'Following & followers', null, me.followRequests ? `${me.followRequests} new` : null),
      srow('#/search', 'Find people & accounts'),
      srow('#/circles', 'Groups'),
    ]),

    group('Your rhythm', [
      h('div', { class: 'srow static' }, h('span', { class: 'slabel' }, 'Deliveries'), h('span', { class: 'svalue' }, 'Every hour')),
      stoggle('Bedtime', !!s.bedtime, (on) => { bedTimes.hidden = !on; if (on) saveBed(); else saveSetting('bedtime', null); }, bedPending || 'Finite closes overnight'),
      bedTimes,
      srow('#/today', 'Today card', 'Weather, calendar, links'),
      srow('#/apps', 'Your apps'),
    ], 'Read a delivery as long as you like; once you leave, the next comes on the hour. Stricter settings apply now, looser ones tomorrow.'),

    group('Privacy', [
      stoggle('Approve followers first', me.followMode !== 'open', async (on) => { await api('PATCH', '/api/me', { followMode: on ? 'approve' : 'open' }); toast(on ? 'You’ll approve new followers first.' : 'Anyone can follow you now.'); }),
      stoggle('Findable by name', !!me.searchable, async (on) => { await api('PATCH', '/api/me', { searchable: on }); toast(on ? 'People can find you by name.' : 'Only your exact username finds you now.'); }),
      srow('#/blocked', 'Blocked accounts', blocked.length ? String(blocked.length) : 'None'),
    ], 'Followers can like what you share with them. Only your circle can comment. Nobody sees counts.'),

    group('Less scrolling', [
      srow('#/blocking', 'Block Instagram'),
      srow('#/instead', 'Instead', 'Ideas & plans'),
      srow('#/setup/1', 'Run setup again'),
    ]),

    group('Look', [
      h('div', { class: 'srow static' }, h('span', { class: 'slabel' }, 'App design', h('span', { class: 'shint' }, 'On this device only')),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'App design' }, THEMES.map((t) => h('button', {
          'aria-pressed': String((localStorage.getItem('finite-theme') || 'classic') === t),
          onclick: () => { localStorage.setItem('finite-theme', t); applyTheme(t); render(); },
        }, t === 'apple' ? 'Apple' : 'Classic')))),
      stoggle('Weather effects', localStorage.getItem('finite-wx-anim') === 'on', (on) => { localStorage.setItem('finite-wx-anim', on ? 'on' : 'off'); if (!on) localStorage.removeItem('finite-wx-preview'); weatherAnim.restart(); render(); }, 'Your city’s weather, gently, at the top'),
      h('div', { class: 'srow static' }, h('span', { class: 'slabel' }, 'Try one', h('span', { class: 'shint' }, 'Just to see it; Auto follows the real weather')),
        h('select', { class: 'wx-try', 'aria-label': 'Preview weather', onchange: (e) => { if (e.target.value) localStorage.setItem('finite-wx-preview', e.target.value); else localStorage.removeItem('finite-wx-preview'); weatherAnim.restart(); } },
          [['', 'Auto'], ['rain', 'Rain'], ['snow', 'Snow'], ['cloud', 'Clouds'], ['clear', 'Sun'], ['night', 'Stars'], ['fog', 'Fog'], ['storm', 'Storm']].map(([v, l]) => h('option', { value: v, selected: (localStorage.getItem('finite-wx-preview') || '') === v }, l)))),
    ]),

    group('About', [
      srow('#/about', 'About Finite', 'What’s left out, and why'),
      srow('#/import', 'Bring your photos', 'From Instagram or Facebook'),
      srow('#/privacy', 'Privacy policy'),
      srow('#/terms', 'Terms'),
    ], 'Finite 1.0'),

    me.user.isAdmin ? group('Admin', [srow('#/admin', 'Reports'), h('div', { class: 'srow static' }, (() => {
      const who = h('input', { type: 'text', placeholder: 'username for a reset link', autocapitalize: 'none', class: 'sinput' });
      return [who, h('button', { class: 'btn small', onclick: async () => {
        try { const r = await api('POST', '/api/admin/reset-link', { username: who.value }); await navigator.clipboard?.writeText(r.url); toast('Reset link copied. It works once, for 24 hours.'); } catch (e) { toast(e.message); }
      } }, 'Copy link')];
    })())]) : null,

    h('section', { class: 'sgroup' }, h('div', { class: 'srows' },
      h('button', { class: 'srow action', onclick: async () => { await api('POST', '/api/logout'); navigator.serviceWorker?.controller?.postMessage({ type: 'logout' }); state.me = null; go('/welcome'); } }, 'Log out'),
      h('button', { class: 'srow action danger', onclick: deleteAccount }, 'Delete account'))),
    h('p', { class: 'sfoot center' }, `Time zone: ${me.user.tz}`));
  return page;
}

async function EditProfilePage() {
  const me = state.me = await api('GET', '/api/me');
  const page = h('div', {}, topbar('Edit profile', { back: '/you' }));
  const body = h('div', { class: 'page edit-profile' });
  page.append(body);
  const av = avatar(me.user, 96);
  const pick = avatarPicker(() => render());
  const name = h('input', { type: 'text', value: me.user.displayName, maxLength: 40, id: 'ep-name' });
  const bio = h('textarea', { rows: 3, maxLength: 160, placeholder: 'A line about you', id: 'ep-bio' }, me.user.bio || '');
  const [bm, bd] = (me.user.birthday || '-').split('-');
  const month = h('select', { 'aria-label': 'Birthday month' }, h('option', { value: '' }, 'Month'), Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1).padStart(2, '0'), selected: bm === String(i + 1).padStart(2, '0') }, new Date(2000, i, 1).toLocaleString([], { month: 'long' }))));
  const day = h('select', { 'aria-label': 'Birthday day' }, h('option', { value: '' }, 'Day'), Array.from({ length: 31 }, (_, i) => h('option', { value: String(i + 1).padStart(2, '0'), selected: bd === String(i + 1).padStart(2, '0') }, i + 1)));
  put(body, pick,
    h('div', { class: 'ep-photo' }, av, h('button', { class: 'linkish', onclick: () => pick.click() }, 'Change photo')),
    h('div', { class: 'field' }, h('label', { for: 'ep-name' }, 'Name'), name),
    h('div', { class: 'field' }, h('label', { for: 'ep-bio' }, 'Bio'), bio),
    h('div', { class: 'field' }, h('label', {}, 'Birthday'), h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, month, day), h('div', { class: 'hint' }, 'Optional. Your circle gets a nudge to text you. No year, no wall posts.')),
    h('button', { class: 'btn primary block', onclick: async () => {
      try { await api('PATCH', '/api/me', { displayName: name.value, bio: bio.value, birthday: month.value && day.value ? `${month.value}-${day.value}` : null }); toast('Saved'); state.me = null; go('/you'); }
      catch (e) { toast(e.message); }
    } }, 'Save'));
  av.style.cursor = 'pointer'; av.addEventListener('click', () => pick.click());
  return page;
}

async function BlockedPage() {
  const list = await api('GET', '/api/blocks');
  const page = h('div', {}, topbar('Blocked accounts', { back: '/settings' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  put(body, list.length ? h('ul', { class: 'plist' }, list.map((b) => h('li', {}, h('div', { class: 'prow' }, avatar(b, 44), h('div', { class: 'pwho' }, h('div', { class: 'pname' }, b.username), h('div', { class: 'psub' }, b.displayName))),
    h('button', { class: 'btn small', onclick: async () => { await api('DELETE', `/api/blocks/${b.id}`); render(); } }, 'Unblock')))) :
    h('p', { class: 'muted center', style: { padding: '30px 0' } }, 'You haven’t blocked anyone.'),
    h('p', { class: 'hint' }, 'Blocked people can’t find you, see your posts or follow you, and you won’t see theirs. They aren’t told.'));
  return page;
}

/** A hidden file input that runs the profile-photo cropper and saves. */
function avatarPicker(after) {
  return h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    e.target.value = '';
    try {
      const bmp = await E.loadBitmap(f);
      const crop = await avatarCropper(bmp);
      if (!crop) return;
      const out = await E.render(bmp, { aspect: 1, crop, maxEdge: 512 });
      const up = await uploadBlob(out.blob);
      await api('PATCH', '/api/me', { avatarUploadId: up.id });
      state.me = null; toast('Photo updated'); after?.();
    } catch (x) { toast(x.message); }
  } });
}

/** You: your profile, your circle, your week (only you see it), and your posts. */
async function YouPage() {
  const me = state.me = await api('GET', '/api/me');
  const [data, friends, week, circ] = await Promise.all([api('GET', `/api/users/${encodeURIComponent(me.user.username)}`), api('GET', '/api/friends'), api('GET', '/api/me/week').catch(() => null), api('GET', '/api/circles').catch(() => ({ mine: [], albums: [] }))]);
  const page = h('div', { class: 'you-page' }, topbar(`@${me.user.username}`, { right: h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Settings' }, icon('settings')) }));
  const body = h('div', { class: 'you-body' });
  page.append(body);
  const pick = avatarPicker(() => render());
  const av = avatar(me.user, 92);
  const avWrap = h('button', { class: 'you-av', 'aria-label': 'Change profile photo', onclick: () => pick.click() }, av, h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'));
  put(body, pick, h('header', { class: 'you-head' }, avWrap,
    h('h1', {}, me.user.displayName), h('div', { class: 'muted' }, `@${me.user.username}`),
    me.user.bio ? h('p', { class: 'you-bio' }, me.user.bio) : h('a', { class: 'hint', href: '#/edit-profile' }, 'Add a bio'),
    h('div', { class: 'you-actions' }, h('a', { class: 'btn small', href: '#/edit-profile' }, 'Edit profile'), h('a', { class: 'btn small', href: '#/circle' }, 'Add to circle'), h('a', { class: 'btn small', href: '#/import' }, 'Import'))));

  // Your circle
  put(body, h('section', { class: 'you-section' },
    h('div', { class: 'you-sec-head' }, h('h2', {}, 'Your circle'), h('span', { class: 'hint' }, `${friends.length} of ${me.circleMax}`), h('a', { class: 'hint', href: '#/circle', style: { marginLeft: 'auto' } }, 'See all')),
    friends.length ? h('div', { class: 'you-circle' }, friends.map((f) => h('a', { href: `#/u/${encodeURIComponent(f.username)}` }, avatar(f, 52), h('span', {}, f.displayName.split(' ')[0]))),
      h('a', { href: '#/circle', class: 'add' }, h('span', { class: 'add-ring' }, '+'), h('span', {}, 'Add')))
      : h('a', { class: 'you-empty', href: '#/circle' }, 'Your circle is the people you actually know. Next time you’re together, show them your code →')));

  // Your things: letters, keeps, archive, a year in photos
  put(body, h('div', { class: 'you-links' },
    h('a', { href: '#/letters', class: me.lettersWaiting ? 'has-dot' : '' }, icon('letter'), h('span', {}, 'Letters')),
    h('a', { href: '#/keeps' }, icon('keep'), h('span', {}, 'Keeps')),
    h('a', { href: `#/year/${encodeURIComponent(me.user.username)}` }, h('span', { class: 'yr' }, String(new Date().getFullYear()).slice(2)), h('span', {}, 'Your year')),
    h('a', { href: '#/archive' }, icon('more'), h('span', {}, 'Archive'))));
  if (me.tagsWaiting) put(body, h('a', { class: 'notice', href: '#/tags' }, `Tagged in ${me.tagsWaiting === 1 ? 'a post' : `${me.tagsWaiting} posts`}: show on your profile?`));

  // Shared albums: yours and the ones you're in
  const albums = [
    ...circ.mine.filter((c) => c.albumTitle).map((c) => ({ id: c.id, title: c.albumTitle, sub: `${c.members.length + 1} people`, faces: c.members.slice(0, 3) })),
    ...circ.albums.map((a) => ({ id: a.id, title: a.albumTitle, sub: `Started by ${a.ownerName}`, faces: [] })),
  ];
  put(body, h('section', { class: 'you-section' },
    h('div', { class: 'you-sec-head' }, h('h2', {}, 'Shared albums'), h('a', { class: 'hint', href: '#/circles', style: { marginLeft: 'auto' } }, albums.length ? 'Manage' : '')),
    h('div', { class: 'you-albums' },
      albums.map((a) => h('a', { class: 'you-album', href: `#/album/${a.id}` },
        h('div', { class: 'ya-cover', 'aria-hidden': 'true' }, h('span', {}, a.title.trim()[0]?.toUpperCase() || '·'),
          a.faces.length ? h('div', { class: 'ya-faces' }, a.faces.map((f) => avatar(f, 22))) : null),
        h('div', { class: 'ya-title' }, a.title), h('div', { class: 'hint' }, a.sub))),
      h('a', { class: 'you-album new', href: '#/circles' }, h('div', { class: 'ya-cover' }, h('span', {}, '+')), h('div', { class: 'ya-title' }, 'New album'), h('div', { class: 'hint' }, 'With people in your circle')))));

  // Your week (private)
  if (week) {
    const max = Math.max(10, ...week.week.map((d) => d.minutes));
    const dayL = (d) => new Date(`${d}T12:00`).toLocaleDateString([], { weekday: 'narrow' });
    put(body, h('section', { class: 'you-section week-card' },
      h('div', { class: 'you-sec-head' }, h('h2', {}, 'Your week'), h('span', { class: 'hint' }, 'only you see this')),
      h('div', { class: 'week-stats' },
        h('div', {}, h('b', {}, `${week.avgPerDay}`), h('span', {}, 'min a day here')),
        h('div', {}, h('b', {}, `${week.totals.deliveries}`), h('span', {}, `deliver${week.totals.deliveries === 1 ? 'y' : 'ies'} read`)),
        h('div', {}, h('b', {}, `${week.totals.done}`), h('span', {}, 'done instead'))),
      h('div', { class: 'week-bars', 'aria-label': 'Minutes on Finite each day this week' }, week.week.map((d) => h('div', { title: `${d.day}: ${d.minutes} min` },
        h('i', { style: { height: `${Math.max(3, (d.minutes / max) * 100)}%` }, class: d.posted ? 'posted' : '' }), h('span', {}, dayL(d.day))))),
      h('p', { class: 'hint', style: { margin: '8px 0 0' } }, week.avgPerDay <= 15 ? 'A calm week. That’s the point.' : 'Finite works best in short visits. Read the delivery, then go live.')));
  }

  // Your posts
  put(body, h('section', { class: 'you-section' }, h('div', { class: 'you-sec-head' }, h('h2', {}, 'Your posts'), h('a', { class: 'hint', href: '#/post', style: { marginLeft: 'auto' } }, 'New post'))));
  if (!data.posts.length) put(body, h('a', { class: 'you-empty', href: '#/post' }, 'Your posts will live here. Share today’s, or bring your old photos from Instagram.'));
  body.append(h('div', { class: 'grid' }, data.posts.map((p) => h('a', { href: `#/p/${p.id}`, 'aria-label': `Post from ${new Date(p.date).toLocaleDateString()}` },
    p.cover ? h('img', { src: p.cover, alt: '', loading: 'lazy' }) : null, p.count > 1 ? h('span', { class: 'multi' }) : null,
    p.imported ? h('span', { class: 'old' }, new Date(p.date).getFullYear()) : null))));
  return page;
}


async function deleteAccount() {
  const pw = prompt('This deletes your account, posts, photos, comments, circle and followers for good. Type your password to confirm.');
  if (!pw) return;
  try { await api('DELETE', '/api/me', { password: pw }); navigator.serviceWorker?.controller?.postMessage({ type: 'logout' }); state.me = null; toast('Your account is gone. Take care.'); go('/welcome'); } catch (e) { toast(e.message); }
}

const personRow = (f, ...actions) => h('li', {}, avatar(f, 40),
  h('a', { href: `#/u/${encodeURIComponent(f.username)}`, style: { flex: 1, minWidth: 0, textDecoration: 'none' } }, h('div', {}, f.displayName), h('div', { class: 'hint' }, '@', f.username)), ...actions);

/** Your people, one screen: Circle · Followers · Following, as tabs across the top. Counts stay private (only your circle's, out of 150). */
async function PeoplePage(tab) {
  const [friends, reqs, f, me, igf] = await Promise.all([api('GET', '/api/friends'), api('GET', '/api/circle/requests'), api('GET', '/api/follows'), api('GET', '/api/me'), api('GET', '/api/ig/follows').catch(() => ({ following: [] }))]);
  state.me = me;
  const page = h('div', { class: 'people' }, topbar('People', { back: '/you' }));
  const tabs = [['circle', 'Circle', reqs.toConfirm.length], ['followers', 'Followers', f.requests.length], ['following', 'Following', 0]];
  page.append(h('nav', { class: 'ptabs', role: 'tablist' }, tabs.map(([id, label, badge]) => h('a', { href: `#/${id}`, role: 'tab', 'aria-selected': String(id === tab), class: id === tab ? 'on' : '' },
    label, badge ? h('span', { class: 'seg-badge', 'aria-label': `${badge} waiting` }, badge) : null))));
  const body = h('div', { class: 'page people-body' });
  page.append(body);

  // Search within the list, like any long list of people.
  const list = h('ul', { class: 'plist' });
  const filter = h('input', { type: 'search', class: 'psearch', placeholder: 'Search', 'aria-label': 'Search this list', autocomplete: 'off', autocapitalize: 'none' });
  filter.addEventListener('input', () => {
    const t = filter.value.trim().toLowerCase();
    for (const li of list.children) li.hidden = !!t && !(li.dataset.k || '').includes(t);
  });
  const row = (x, sub, ...actions) => {
    const li = h('li', {}, h('a', { class: 'prow', href: `#/u/${encodeURIComponent(x.username)}` }, avatar(x, 52),
      h('div', { class: 'pwho' }, h('div', { class: 'pname' }, x.username), h('div', { class: 'psub' }, sub || x.displayName))), ...actions);
    li.dataset.k = `${x.username} ${x.displayName}`.toLowerCase();
    return li;
  };
  const small = (label, onclick, primary) => h('button', { class: `btn small${primary ? ' primary' : ''}`, onclick }, label);
  const section = (title, items) => items.length ? [h('li', { class: 'psection' }, title), ...items] : [];

  if (tab === 'circle') {
    put(body, h('div', { class: 'circle-add' },
      h('div', { class: 'hint' }, `${me.circleSize} of ${me.circleMax} · people you actually know. Always open to you, and only your circle can comment.`),
      h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
        h('button', { class: 'btn primary', style: { flex: 1 }, onclick: () => codeSheet() }, 'Show my code'),
        h('button', { class: 'btn', style: { flex: 1 }, onclick: invite }, 'Personal invite'))));
    list.append(
      ...section('Is this them? They used your personal invite', reqs.toConfirm.map((x) => row(x, `${x.displayName} · joined with your invite`,
        small('Confirm', async () => { try { await api('POST', `/api/circle/requests/${x.id}/confirm`); toast(`${x.displayName} is in your circle.`); render(); } catch (e) { toast(e.message); } }, true),
        small('Not them', async () => { await api('DELETE', `/api/circle/requests/${x.id}`); render(); })))),
      ...section('Waiting for them to confirm', reqs.waiting.map((x) => row(x, null, small('Cancel', async () => { await api('DELETE', `/api/circle/requests/${x.id}`); render(); })))),
      ...section(reqs.toConfirm.length || reqs.waiting.length ? 'In your circle' : '', friends.map((x) => row(x, null,
        small('Remove', async () => { if (confirm(`Remove ${x.displayName} from your circle? You can still follow each other.`)) { await api('DELETE', `/api/friends/${x.id}`); render(); } })))));
    if (!friends.length && !reqs.toConfirm.length) list.append(h('li', { class: 'pempty' }, 'Nobody yet. Next time you’re with someone you’d actually call, show them your code.'));
  } else if (tab === 'followers') {
    list.append(
      ...section('Want to follow you', f.requests.map((x) => row(x, null,
        small('Confirm', async () => { await api('POST', `/api/follows/requests/${x.id}/accept`); render(); }, true),
        small('Delete', async () => { await api('DELETE', `/api/follows/requests/${x.id}`); render(); })))),
      ...section(f.requests.length ? 'Followers' : '', f.followers.map((x) => row(x, x.relation === 'circle' ? `${x.displayName} · circle` : null,
        small('Remove', async () => { if (confirm(`Remove ${x.displayName} as a follower? They aren’t told.`)) { await api('DELETE', `/api/followers/${x.id}`); render(); } })))));
    if (!f.followers.length && !f.requests.length) list.append(h('li', { class: 'pempty' }, 'No followers yet. That’s fine. Finite never shows anyone how many you have.'));
  } else {
    list.append(
      ...section('Requested', f.requested.map((x) => row(x, null, small('Requested', async () => { await api('DELETE', `/api/follows/${x.id}`); render(); })))),
      ...section(f.requested.length ? 'Following' : '', f.following.map((x) => row(x, x.relation === 'circle' ? `${x.displayName} · circle` : null,
        small('Following', async (e) => { await api('DELETE', `/api/follows/${x.id}`); e.target.textContent = 'Follow'; e.target.classList.add('primary'); e.target.onclick = async () => { await api('POST', '/api/follows', { userId: x.id }); render(); }; })))));
    for (const a of igf.following) {
      const li = h('li', {}, h('a', { class: 'prow', href: `#/ig/${encodeURIComponent(a.username)}` }, igAvatar(a, 52),
        h('div', { class: 'pwho' }, h('div', { class: 'pname' }, a.name), h('div', { class: 'psub' }, `${a.handle || `@${a.username}`} · ${a.platformName || 'Instagram'}`))), igFollowButton(a.username, true));
      li.dataset.k = `${a.username} ${a.name}`.toLowerCase();
      list.append(li);
    }
    if (!f.following.length && !f.requested.length && !igf.following.length) list.append(h('li', { class: 'pempty' }, 'You don’t follow anyone yet. People, shops, bands: their newest posts come once an hour.'));
    put(body, h('a', { class: 'btn block', href: '#/search', style: { marginBottom: '12px' } }, 'Find people and accounts'));
  }
  put(body, filter, list);
  return page;
}

/** Your in-person code, full screen. It changes every 30 seconds, so it only works with them right there. */
function codeSheet() {
  document.querySelector('.sheet-bg')?.remove();
  let tick = null;
  const close = () => { clearInterval(tick); bg.remove(); };
  const qrBox = h('div', { class: 'qr-box' });
  const timer = h('div', { class: 'hint center' });
  const draw = async () => {
    const c = await api('GET', '/api/circle/code');
    const { d, view } = qrPath(c.url);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${view} ${view}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Your circle code'); svg.setAttribute('shape-rendering', 'crispEdges');
    const bgr = document.createElementNS(NS, 'rect'); bgr.setAttribute('width', view); bgr.setAttribute('height', view); bgr.setAttribute('fill', '#fff');
    const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000');
    svg.append(bgr, path);
    qrBox.replaceChildren(svg);
    clearInterval(tick);
    tick = setInterval(() => {
      const left = Math.max(0, Math.ceil((c.expiresAt - Date.now()) / 1000));
      timer.textContent = `Changes in ${left}s`;
      if (left <= 0) draw();
    }, 500);
  };
  const bg = h('div', { class: 'sheet-bg', onclick: (e) => { if (e.target === bg) close(); } },
    h('div', { class: 'sheet center', role: 'dialog', 'aria-label': 'Your circle code' },
      h('h2', { style: { margin: '4px 0 0' } }, 'Add someone who’s here with you'),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'They point their phone camera at this. If they’re new, they sign up and land in your circle.'),
      qrBox, timer, scanButton(),
      h('button', { class: 'btn ghost block', onclick: close }, 'Done')));
  document.body.append(bg);
  onLeave(close);
  draw();
}

/** Scan someone's circle code inside Finite, where the camera is available; otherwise the phone camera opens the link. */
function scanButton() {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) return h('p', { class: 'hint', style: { margin: 0 } }, 'To scan someone else’s code, use your phone’s camera app.');
  return h('button', { class: 'btn block', onclick: async (e) => {
    const holder = e.target.parentElement;
    const video = h('video', { playsinline: true, muted: true, style: { width: '100%', borderRadius: '12px' } });
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { toast('Camera not available. Use your phone’s camera app instead.'); return; }
    video.srcObject = stream; holder.append(video); await video.play();
    const det = new BarcodeDetector({ formats: ['qr_code'] });
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); video.remove(); };
    onLeave(stop);
    const look = async () => {
      if (!video.isConnected) return;
      const codes = await det.detect(video).catch(() => []);
      const m = codes[0]?.rawValue?.match(/\/c\/([\w.-]+)$/);
      if (m) { stop(); go(`/c/${m[1]}`); return; }
      requestAnimationFrame(look);
    };
    look();
  } }, 'Scan their code');
}

/** Opened from someone's in-person code. */
async function ScanPage(token) {
  const page = h('div', { class: 'welcome' }, h('div', { class: 'brand', style: { marginBottom: '20px' } }, 'Finite'));
  let hold;
  try { hold = await api('POST', '/api/circle/hold', { token }); }
  catch (e) { page.append(h('h1', {}, 'That code changed'), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn', href: '#/' }, 'Open Finite')); return page; }
  const me = await api('GET', '/api/me').catch(() => null);
  if (me) {
    try {
      const r = await api('POST', '/api/circle/join', { hold: hold.hold });
      state.me = null;
      page.append(h('div', { class: 'ring', 'aria-hidden': 'true', style: { margin: '10px 0 18px' } }), h('h1', {}, `You and ${r.user.displayName} are in each other’s circle.`),
        h('p', { class: 'muted' }, 'You can see all of each other’s posts any time, and comment.'), h('a', { class: 'btn primary', href: '#/' }, 'Home'));
    } catch (e) { page.append(h('h1', {}, 'Couldn’t add them'), h('p', { class: 'muted' }, e.message), h('a', { class: 'btn', href: '#/' }, 'Home')); }
    return page;
  }
  sessionStorage.setItem('finite-hold', hold.hold);
  page.append(h('h1', {}, `${hold.inviter.displayName} wants you in their circle`),
    h('p', { class: 'muted' }, 'Finite is social media the way it was meant to be: people you know, newest first, delivered once an hour. Make an account in the next 15 minutes and you’re in.'),
    h('a', { class: 'btn primary block', href: '#/signup', style: { marginBottom: '10px' } }, 'Create an account'),
    h('a', { class: 'btn block', href: '#/login', onclick: () => sessionStorage.setItem('finite-after-login', `/c-hold`) }, 'I have an account'));
  return page;
}

/** Find people on Finite by name, or public accounts on other platforms. Only what you typed for: never suggestions. */
async function SearchPage() {
  const page = h('div', {}, topbar('Search', { back: '/' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  const [igInfo, st] = await Promise.all([api('GET', '/api/ig/follows').catch(() => ({})), api('GET', '/api/search/status').catch(() => ({ open: true }))]);
  const igOn = igInfo.enabled;
  if (!st.open) {
    put(body, h('section', { class: 'search-closed' },
      h('div', { class: 'ring', 'aria-hidden': 'true' }),
      h('h2', {}, 'Search opens with your next delivery'),
      h('p', { class: 'muted' }, st.reason === 'bedtime' ? `Finite is resting. Search is back at ${timeFmt(st.opensAt)}.` : `You’ve read this hour’s delivery. Search is back at ${st.opensAt ? timeFmt(st.opensAt) : 'the top of the hour'}, so finding new accounts never becomes a second feed.`),
      h('p', { class: 'hint' }, 'Adding someone you’re with? Your circle code works any time.'),
      h('a', { class: 'btn', href: '#/circle' }, 'Your circle')));
    return page;
  }
  const q = h('input', { type: 'search', class: 'psearch', placeholder: 'Name, @handle or a link', autocapitalize: 'none', autocomplete: 'off', 'aria-label': 'Search people' });
  const results = h('ul', { class: 'plist' });
  const igBox = h('div', { class: 'ig-box' });
  const hint = h('p', { class: 'hint' }, igOn || true ? 'Find people on Finite, or follow public accounts elsewhere: Instagram, Bluesky, Threads, Mastodon, Pixelfed, Tumblr, YouTube, Pinterest, Vimeo, Letterboxd, Glass, Micro.blog, Nostr, Flickr or any blog with a feed. Paste a link or a handle. No logins needed.' : 'Search for someone you know. Finite never suggests people or shows who’s popular.');
  let timer, last = '';
  const run = async () => {
    const term = q.value.trim();
    last = term;
    if (term.length < 2) { results.replaceChildren(); igBox.replaceChildren(); hint.hidden = false; return; }
    hint.hidden = true;
    const r = await api('GET', `/api/search?q=${encodeURIComponent(term.replace(/^@/, ''))}`).catch((e) => ({ results: [], error: e.message }));
    if (term !== last) return;
    results.replaceChildren(...(r.results.length ? [h('li', { class: 'psection' }, 'On Finite'), ...r.results.map((x) => h('li', {},
      h('a', { class: 'prow', href: `#/u/${encodeURIComponent(x.username)}` }, avatar(x, 48), h('div', { class: 'pwho' }, h('div', { class: 'pname' }, x.username), h('div', { class: 'psub' }, x.displayName))), relButton(x)))]
      : [h('li', { class: 'pempty' }, r.error || 'No one on Finite by that name.')]));
    igBox.replaceChildren(h('div', { class: 'psection' }, 'Other platforms'), h('p', { class: 'hint other-wait' }, h('span', { class: 'boot-ring small', 'aria-hidden': 'true' }), 'Looking on Instagram, Bluesky, Mastodon, Tumblr, YouTube, Pinterest and more…'));
    const rv = await api('GET', `/api/ig/search?q=${encodeURIComponent(term)}`).catch((e) => ({ results: [], error: e.message }));
    if (term !== last) return;
    const rows = rv.results.map((l) => {
      const a = l.account;
      const pics = l.recent.filter((m) => m.photos.length).slice(0, 3);
      return h('li', { class: 'other-hit' },
        h('div', { class: 'ig-result' },
          h('a', { class: 'prow', href: `#/ig/${encodeURIComponent(a.username)}` }, igAvatar(a, 48),
            h('div', { class: 'pwho' }, h('div', { class: 'pname' }, a.name), h('div', { class: 'psub' }, `${a.handle} · `, h('span', { class: 'plat' }, a.platformName)))),
          igFollowButton(a.username, l.following)),
        pics.length ? h('div', { class: 'ig-thumbs' }, pics.map((m) => h('img', { src: m.photos[0].url, alt: '', loading: 'lazy' }))) : null);
    });
    igBox.replaceChildren(h('div', { class: 'psection' }, 'Other platforms'),
      rows.length ? h('ul', { class: 'plist other-list' }, rows) :
        h('p', { class: 'hint' }, rv.unsupported ? `${rv.unsupported} doesn’t let anyone follow accounts without an account of their own, so Finite can’t show it.` : rv.error || 'Nothing by that name elsewhere. Try their exact handle, like name.bsky.social or @name@server, or paste a link to their profile or blog.'));
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 450); });
  put(body, q, hint, results, igBox);
  setTimeout(() => q.focus(), 50);
  return page;
}

function relButton(x) {
  if (x.relation === 'circle') return h('span', { class: 'pill' }, 'Circle');
  if (x.relation === 'following') return h('button', { class: 'btn', onclick: async () => { await api('DELETE', `/api/follows/${x.id}`); x.relation = 'none'; render(); } }, 'Following ✓');
  if (x.relation === 'requested') return h('span', { class: 'pill' }, 'Requested');
  return h('button', { class: 'btn primary', onclick: async (e) => {
    try { const r = await api('POST', '/api/follows', { userId: x.id }); e.target.replaceWith(h('span', { class: 'pill' }, r.relation === 'requested' ? 'Requested' : 'Following')); } catch (err) { toast(err.message); }
  } }, 'Follow');
}

/** First run: people, circle, Instagram, blocking, apps. Every step can be skipped. */
async function SetupPage(step) {
  const steps = ['Find people', 'Your circle', 'Instagram', 'Block Instagram', 'Your apps', 'Done'];
  const page = h('div', { class: 'setup-page' }, topbar(`Setup · ${step} of ${steps.length}`));
  page.dataset.bare = '1';
  const body = h('div', { class: 'page setup' });
  page.append(body);
  const next = () => go(step < steps.length ? `/setup/${step + 1}` : '/');
  const nav = (label = 'Next') => h('div', { class: 'row', style: { marginTop: '22px' } }, h('button', { class: 'btn primary', onclick: next }, label),
    step < steps.length ? h('button', { class: 'btn ghost', onclick: () => go('/') }, 'Skip setup') : null);
  put(body, h('div', { class: 'steps', 'aria-hidden': 'true' }, steps.map((_, i) => h('i', { class: i < step ? 'on' : '' }))));
  if (step === 1) {
    put(body, h('h1', {}, 'Who do you want to keep up with?'), h('p', { class: 'muted' }, 'Follow people on Finite by name or username. Their newest posts arrive once an hour, newest first. Finite never suggests anyone.'),
      h('a', { class: 'btn block', href: '#/search' }, 'Search for people'), nav());
  } else if (step === 2) {
    put(body, h('h1', {}, 'Your circle'), h('p', { class: 'muted' }, 'The people you actually know. They’re always open to you and you can comment on each other’s posts. Add them in person with your code, or send a personal invite you’ll confirm.'),
      h('a', { class: 'btn block', href: '#/circle' }, 'Show my code or send an invite'), nav());
  } else if (step === 3) {
    put(body, h('h1', {}, 'Your Instagram, without the feed'), h('p', { class: 'muted' }, 'Soon you’ll be able to link Instagram: your Instagram posts show up on Finite, and anything you post here can go to Instagram too, so you never need to open it.'),
      h('div', { class: 'card stack' }, h('b', {}, 'Coming next'), h('p', { class: 'hint', style: { margin: 0 } }, 'It needs an Instagram Creator or Business account (switching is free: Instagram → Settings → Account type and tools). Instagram doesn’t let any app show you other people’s Instagram posts, so the people you follow need to be on Finite.')),
      nav());
  } else if (step === 4) {
    put(body, h('h1', {}, 'Turn Instagram off'), h('p', { class: 'muted' }, 'Finite is the calm way to see people. It works best when the endless feed isn’t one tap away.'),
      blockingSteps(), nav('I did this'));
  } else if (step === 5) {
    const d = await api('GET', '/api/apps');
    put(body, h('h1', {}, 'The apps you’d rather open'), h('p', { class: 'muted' }, 'Ideas for what to do instead can open your music, books or maps. One tap sets them all; change any later in Settings.'),
      h('div', { class: 'row' }, d.presets.map((p) => h('button', { class: 'btn', onclick: async () => { await api('POST', '/api/apps/preset', { preset: p.id }); toast(`Linked ${p.apps.slice(0, 3).join(', ')} and more.`); next(); } }, p.name))),
      nav('Skip this'));
  } else {
    const f = await api('GET', '/api/feed').catch(() => ({}));
    put(body, h('div', { class: 'ring', 'aria-hidden': 'true', style: { margin: '20px 0' } }), h('h1', {}, 'You’re set.'),
      h('p', { class: 'muted' }, f.nextDelivery ? `Your next delivery arrives at ${timeFmt(f.nextDelivery)}. Read it, close the app, go live.` : 'Read your delivery, close the app, go live.'),
      h('button', { class: 'btn primary', onclick: () => go('/') }, 'Go home'));
  }
  return page;
}

function blockingSteps() {
  return h('div', { class: 'stack' },
    h('details', { class: 'how', open: true }, h('summary', {}, 'iPhone: Screen Time'),
      h('ol', { class: 'muted small' },
        h('li', {}, 'Settings → Screen Time → App Limits → Add Limit → Social → Instagram → 1 minute, every day.'),
        h('li', {}, 'Settings → Screen Time → Content & Privacy Restrictions → App Store, Media, Web & Games → Web Content → Limit Adult Websites → add instagram.com under Never Allow.'),
        h('li', {}, 'Optional: Screen Time Passcode, and give it to a friend, so turning it back on takes a conversation.'))),
    h('details', { class: 'how' }, h('summary', {}, 'Android: Digital Wellbeing'),
      h('ol', { class: 'muted small' }, h('li', {}, 'Settings → Digital Wellbeing → Dashboard → Instagram → App timer → 1 minute.'), h('li', {}, 'Or Focus mode with Instagram selected, on a schedule that never ends.'))),
    h('details', { class: 'how' }, h('summary', {}, 'Mac: Screen Time'),
      h('ol', { class: 'muted small' }, h('li', {}, 'System Settings → Screen Time → Content & Privacy → Store, Web & Games → Access to Web Content → Limit Adult Websites.'), h('li', {}, 'Choose Customize, then add instagram.com under Restricted.'))),
    h('p', { class: 'hint' }, 'The Finite iPhone app will do this for you with one tap, using Apple’s Screen Time.'));
}

function BlockingPage() {
  return h('div', {}, topbar('Block Instagram', { back: '/settings' }), h('div', { class: 'page' },
    h('p', { class: 'muted' }, 'Finite shows you the people you care about, then ends. Instagram is built to never end. Turning it off is the single best thing you can do for your attention.'),
    blockingSteps()));
}

async function AdminPage() {
  const reps = await api('GET', '/api/admin/reports');
  const page = h('div', {}, topbar('Reports', { back: '/settings' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  const act = async (id, action) => { await api('POST', `/api/admin/reports/${id}`, { action }); render(); };
  put(body, reps.length ? h('ul', { class: 'list' }, reps.map((r) => h('li', { style: { alignItems: 'flex-start' } },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', {}, h('span', { class: 'pill' }, r.kind), ' ', r.reason || 'No reason given'),
      h('div', { class: 'hint' }, r.what ? (r.kind === 'post' ? `@${r.what.author}: ${r.what.caption || '(no caption)'}` : r.kind === 'comment' ? `@${r.what.author}: ${r.what.text}` : `@${r.what.username} · ${r.what.bio || ''}`) : 'Already gone',
        ` · reported by ${r.reporter ? `@${r.reporter}` : 'a deleted account'} ${when(r.at)}`),
      r.what?.photo ? h('img', { src: `/photos/${r.what.photo}`, alt: '', style: { width: '96px', borderRadius: '8px', marginTop: '6px' } }) : null),
    h('div', { class: 'stack' },
      r.what ? h('button', { class: 'btn danger', onclick: () => { if (confirm(r.kind === 'user' ? 'Delete this account and everything in it?' : 'Remove it?')) act(r.id, 'remove'); } }, r.kind === 'user' ? 'Delete account' : 'Remove') : null,
      h('button', { class: 'btn ghost', onclick: () => act(r.id, 'dismiss') }, 'Dismiss'))))) :
    h('p', { class: 'muted' }, 'No open reports.'));
  return page;
}

// ---------- Instead ----------

const KIND_NAMES = { move: 'Move', make: 'Make', read: 'Read', people: 'People', outside: 'Outside', rest: 'Rest', learn: 'Learn' };
const dur = (m) => (m ? (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`) : 'any time');
function planTime(t) {
  const d = new Date(t), n = new Date();
  const days = Math.round((new Date(d.toDateString()) - new Date(n.toDateString())) / 86400000);
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'long', month: days > 6 ? 'short' : undefined, day: days > 6 ? 'numeric' : undefined });
  return `${day}, ${timeFmt(t)}`;
}
const dayLetter = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'narrow' });

async function InsteadPage(params) {
  const shuffle = Number(params.get('shuffle')) || 0;
  const d = await api('GET', `/api/instead${shuffle ? `?shuffle=${shuffle}` : ''}`);
  const st = d.stats;
  const page = h('div', { class: 'instead-page' }, topbar('Instead', { back: '/' }));
  const body = h('div', { class: 'page' });
  page.append(body);
  const did = async (payload, el) => {
    try {
      const r = await api('POST', '/api/instead/done', payload);
      if (el) el.classList.add('did');
      document.querySelectorAll('.toast').forEach((t) => t.remove());
      const t = h('div', { class: 'toast long', role: 'status' }, 'Nice. That counts. ',
        h('a', { href: `#/post?instead=${r.done.id}`, style: { color: 'inherit', fontWeight: 600 } }, 'Add a photo'));
      document.body.append(t);
      setTimeout(() => t.remove(), 6000);
      setTimeout(render, 450);
    } catch (e) { toast(e.message); }
  };
  const section = (title, ...kids) => h('section', { class: 'in-sec' }, h('h2', { class: 'in-h' }, title), ...kids);

  // ---- Hero: one thing to do right now, the rest a swipe away ----
  const [first, ...rest] = d.ideas;
  const ideaBody = (i) => [
    h('div', { class: 'idea-meta' }, h('span', { class: 'idea-kind' }, i.kindName), h('span', { class: 'idea-dur' }, dur(i.minutes))),
    h('p', { class: 'idea-text' }, fillAt(i.text, i.at)),
    i.why ? h('p', { class: 'idea-why' }, i.why) : null,
    i.link ? h('div', { class: 'idea-go' }, out(i.link.url, `${i.link.label} ↗`)) : null,
    i.pick ? h('div', { class: 'idea-pick' }, h('span', { class: 'hint' }, `Link your ${i.pick.roleName.toLowerCase()} app:`),
      h('div', { class: 'chips' }, i.pick.apps.map((a) => h('button', { class: 'chip', onclick: async () => {
        try { await api('PUT', '/api/apps', { role: i.pick.role, app: a.id }); toast(`Linked ${a.name}.`); render(); } catch (e) { toast(e.message); }
      } }, a.name)), h('a', { class: 'chip', href: '#/apps' }, 'Other…'))) : null,
  ];
  if (first) {
    const hero = h('article', { class: 'in-hero' }, h('div', { class: 'in-kicker' }, 'Right now, you could'), ...ideaBody(first));
    hero.append(h('button', { class: 'btn primary in-did', onclick: () => did({ ideaId: first.id }, hero) }, 'I did this'));
    put(body, d.note ? h('p', { class: 'in-note' }, fillAt(d.note.text, d.note.at)) : null, hero);
  }
  if (rest.length) {
    put(body, h('div', { class: 'in-more', role: 'list' }, rest.map((i) => {
      const c = h('article', { class: 'in-mini', role: 'listitem' }, ...ideaBody(i));
      c.append(h('button', { class: 'btn small', onclick: () => did({ ideaId: i.id }, c) }, 'I did this'));
      return c;
    })));
  }
  put(body, h('div', { class: 'in-shuffle' },
    d.shufflesLeft > 0 ? h('a', { class: 'btn ghost small', href: `#/instead?shuffle=${d.shuffle + 1}` }, `↻ Other ideas · ${d.shufflesLeft} left`) :
      h('span', { class: 'hint' }, 'No more shuffles for now. Pick one.'),
    d.appsChosen ? null : h('a', { class: 'hint', href: '#/apps' }, 'Choose your apps so ideas open them')));

  // ---- Today, at a glance ----
  const max = Math.max(1, ...st.week.map((w) => Math.max(w.done, w.reaches || 0)));
  put(body, h('section', { class: 'in-glance' },
    h('div', { class: 'in-nums' },
      h('div', {}, h('b', {}, st.today.done), h('span', {}, st.today.done === 1 ? 'thing today' : 'things today')),
      h('div', {}, h('b', {}, st.today.minutes < 60 ? `${st.today.minutes} min` : dur(st.today.minutes)), h('span', {}, 'of real life')),
      st.macLinked ? h('div', {}, h('b', {}, st.today.reaches ?? 0), h('span', {}, 'reaches on your Mac')) : null),
    h('div', { class: 'in-week', 'aria-label': `This week: ${st.totals.done} things done instead` },
      st.week.map((w) => h('div', { class: 'col', title: `${w.day}: ${w.done} done${w.reaches !== null ? `, ${w.reaches} reaches` : ''}` },
        h('div', { class: 'bar' }, h('i', { class: 'done', style: { height: `${Math.max(w.done ? 8 : 3, (w.done / max) * 100)}%` } }),
          st.macLinked ? h('i', { class: 'reach', style: { height: `${Math.max(3, ((w.reaches || 0) / max) * 100)}%` } }) : null),
        h('span', {}, dayLetter(w.day)))))));

  // ---- Your own list: tap one when you've done it ----
  const mineBox = h('div');
  const showMine = (editing) => {
    if (!editing) {
      mineBox.replaceChildren(
        d.mine.length ? h('div', { class: 'in-chips' }, d.mine.map((t) => h('button', { class: 'in-chip', title: 'Tap when you’ve done it', onclick: (e) => did({ text: t, kind: 'make', minutes: 0 }, e.currentTarget) }, h('span', { class: 'tick', 'aria-hidden': 'true' }), t))) :
          h('p', { class: 'muted' }, 'Write the things you’d rather be doing. They show up here, and on your Mac when you reach for a feed.'),
        h('button', { class: 'linkbtn', onclick: () => showMine(true) }, d.mine.length ? 'Edit list' : 'Write your list'));
    } else {
      const ta = h('textarea', { id: 'mine', rows: 5, placeholder: 'One per line, e.g.\nPractice guitar\nCall grandma' });
      ta.value = d.mine.join('\n');
      mineBox.replaceChildren(ta, h('div', { class: 'row', style: { marginTop: '8px' } },
        h('button', { class: 'btn primary small', onclick: async () => { const r = await api('PUT', '/api/instead/mine', { items: ta.value.split('\n') }); d.mine = r.mine; showMine(false); } }, 'Save'),
        h('button', { class: 'btn ghost small', onclick: () => showMine(false) }, 'Cancel')));
      ta.focus();
    }
  };
  showMine(false);
  put(body, section('Your list', mineBox));

  // ---- Log anything ----
  let kindVal = Object.keys(KIND_NAMES)[0];
  const what = h('input', { type: 'text', id: 'didwhat', placeholder: 'Something else you did…', maxLength: 120 });
  const mins = h('input', { type: 'number', id: 'didmins', min: 0, max: 600, value: 15, 'aria-label': 'Minutes' });
  const kinds = h('div', { class: 'aud-chips in-kinds', role: 'radiogroup', 'aria-label': 'Kind' }, Object.entries(KIND_NAMES).map(([k, v], ix) => h('button', { type: 'button', role: 'radio', class: 'chip', 'aria-pressed': String(!ix), 'aria-checked': String(!ix), onclick: (e) => {
    kindVal = k; kinds.querySelectorAll('.chip').forEach((b) => { const on = b === e.currentTarget; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); });
  } }, v)));
  put(body, section('Log something',
    h('form', { class: 'in-log', onsubmit: (e) => { e.preventDefault(); if (what.value.trim()) did({ text: what.value, kind: kindVal, minutes: Number(mins.value) }); } },
      h('div', { class: 'in-log-row' }, what, h('label', { class: 'in-mins' }, mins, h('span', {}, 'min')), h('button', { class: 'btn primary small', type: 'submit' }, 'Log')),
      kinds)));

  if (d.done.length) {
    put(body, section('Done today', h('ul', { class: 'in-done' }, d.done.map((x) => h('li', {},
      h('span', { class: 'dot', 'aria-hidden': 'true' }),
      h('div', { class: 'in-done-txt' }, h('div', {}, x.text), h('div', { class: 'hint' }, KIND_NAMES[x.kind] || x.kind)),
      x.hasPhoto ? h('span', { class: 'hint' }, 'Photo shared') : h('a', { class: 'btn small', href: `#/post?instead=${x.id}` }, 'Add photo'),
      h('button', { class: 'linkbtn', 'aria-label': 'Undo', onclick: async () => { await api('DELETE', `/api/instead/done/${x.id}`); render(); } }, 'Undo'))))));
  }

  // ---- Your circle ----
  put(body, section('Your circle, instead',
    d.friends.length ? h('ul', { class: 'in-feed' }, d.friends.map((x) => h('li', {},
      avatar(x.user, 38),
      h('div', { class: 'in-feed-txt' },
        h('div', {}, h('b', {}, x.user.displayName), ' ', x.text.charAt(0).toLowerCase() + x.text.slice(1)),
        h('div', { class: 'hint' }, KIND_NAMES[x.kind] || x.kind, x.minutes ? ` · ${dur(x.minutes)}` : '', ' · ', when(x.at), x.hasPhoto ? ' · photo comes with the next delivery' : '')),
      h('button', { class: 'btn small', 'aria-label': `Do this too: ${x.text}`, onclick: () => did({ text: x.text, kind: x.kind, minutes: x.minutes }) }, 'Me too')))) :
      h('p', { class: 'muted' }, 'When people in your circle tick off something they did instead of scrolling, it shows up here.')));

  // ---- Plans ----
  const withWho = params.get('with');
  const ptext = h('input', { type: 'text', id: 'plantext', placeholder: 'Walk by the river, anyone?', maxLength: 140, value: withWho ? `${withWho}, want to ` : '' });
  const pplace = h('input', { type: 'text', id: 'planplace', placeholder: 'Where (optional)', maxLength: 80 });
  const soon = new Date(Date.now() + 2 * 3600_000); soon.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  const pwhen = h('input', { type: 'datetime-local', id: 'planwhen', value: `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:00` });
  const perr = h('div', { class: 'error' });
  const form = h('details', { class: 'in-plan-new', open: !!withWho || !d.plans.length },
    h('summary', {}, '+ Make a plan'),
    h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault(); perr.textContent = '';
      try { await api('POST', '/api/plans', { text: ptext.value, place: pplace.value, startsAt: new Date(pwhen.value).toISOString() }); toast('Your circle will see it here.'); render(); }
      catch (x) { perr.textContent = x.message; }
    } }, ptext, h('div', { class: 'in-plan-row' }, pplace, pwhen), perr, h('button', { class: 'btn primary', type: 'submit' }, 'Share with your circle')));
  if (withWho) setTimeout(() => { ptext.scrollIntoView({ block: 'center', behavior: 'smooth' }); ptext.focus(); ptext.setSelectionRange(ptext.value.length, ptext.value.length); }, 300);
  put(body, section('Plans',
    d.plans.length ? h('ul', { class: 'in-plans' }, d.plans.map((p) => {
      const dt = new Date(p.startsAt);
      return h('li', {},
        h('div', { class: 'in-date', 'aria-hidden': 'true' }, h('span', {}, dt.toLocaleDateString(undefined, { weekday: 'short' })), h('b', {}, dt.getDate())),
        h('div', { class: 'in-plan-txt' },
          h('div', {}, h('b', {}, p.mine ? 'You' : p.author.displayName), ': ', p.text),
          h('div', { class: 'hint' }, planTime(p.startsAt), p.place ? ` · ${p.place}` : ''),
          p.going.length ? h('div', { class: 'in-going' }, p.going.slice(0, 5).map((g) => avatar(g, 20)), h('span', { class: 'hint' }, `${p.going.length} going`)) : null),
        p.mine ? h('button', { class: 'linkbtn danger', onclick: async () => { await api('DELETE', `/api/plans/${p.id}`); render(); } }, 'Cancel') :
          h('button', { class: `btn small${p.imIn ? '' : ' primary'}`, 'aria-pressed': String(p.imIn), onclick: async () => { await api('POST', `/api/plans/${p.id}/join`, { in: !p.imIn }); render(); } }, p.imIn ? 'I’m in ✓' : 'I’m in'));
    })) : h('p', { class: 'muted' }, 'No plans yet. The best thing to do instead is usually with someone.'),
    form));

  put(body, h('section', { class: 'sgroup in-share' }, h('div', { class: 'srows' }, stoggle('Share with my circle', d.share, async (on) => {
    await api('PUT', '/api/instead/share', { share: on });
    toast(on ? 'Your circle can see what you do instead.' : 'What you do instead is now just for you.');
  }, 'They see what you do instead, never how long you scrolled'))),
  h('section', { class: 'in-end' }, h('div', { class: 'ring', 'aria-hidden': 'true' }), h('h2', {}, 'That’s everything.'), h('p', { class: 'muted' }, 'Pick one and put the phone down.')));
  return page;
}

async function CirclesPage() {
  const c = await api('GET', '/api/circles');
  return h('div', {}, topbar('Groups', { back: '/settings' }), h('div', { class: 'page' },
    h('p', { class: 'muted' }, 'Smaller groups inside your circle, like Family or Close friends, so a post can go to just them. Group names are private to you. Give a group a shared album and everyone in it can add photos.'),
    h('a', { class: 'btn primary', href: '#/circles/new', style: { margin: '10px 0 18px' } }, 'New group'),
    c.mine.length ? h('ul', { class: 'list' }, c.mine.map((x) => h('li', {}, h('a', { class: 'item', href: `#/circles/${x.id}` },
      h('div', {}, h('div', {}, x.name), h('div', { class: 'hint' }, `${x.members.length} ${x.members.length === 1 ? 'person' : 'people'}${x.albumTitle ? ` · album: ${x.albumTitle}` : ''}`)), h('span', { class: 'muted' }, 'Edit'))))) : null,
    h('h2', {}, 'Shared albums'),
    [...c.mine.filter((x) => x.albumTitle).map((x) => ({ id: x.id, albumTitle: x.albumTitle, ownerName: 'you' })), ...c.albums].length
      ? h('ul', { class: 'list' }, [...c.mine.filter((x) => x.albumTitle).map((x) => ({ id: x.id, albumTitle: x.albumTitle, ownerName: 'you' })), ...c.albums].map((a) =>
        h('li', {}, h('a', { class: 'item', href: `#/album/${a.id}` }, h('div', {}, h('div', {}, a.albumTitle), h('div', { class: 'hint' }, `Started by ${a.ownerName}`)), h('span', { class: 'muted' }, '→')))))
      : h('p', { class: 'muted small' }, 'No shared albums yet. Trips, weddings and family are perfect for them.')));
}

async function CircleEditPage(id) {
  const [friends, circles] = await Promise.all([api('GET', '/api/friends'), api('GET', '/api/circles')]);
  const c = id === 'new' ? { name: '', albumTitle: '', members: [] } : circles.mine.find((x) => String(x.id) === id);
  if (!c) throw new Error('Group not found.');
  const name = h('input', { type: 'text', value: c.name, maxLength: 40, placeholder: 'Family' });
  const albumOn = h('input', { type: 'checkbox', id: 'albumon', checked: !!c.albumTitle });
  const album = h('input', { type: 'text', value: c.albumTitle || '', maxLength: 60, placeholder: 'Lisbon 2026' });
  const chosen = new Set(c.members.map((m) => m.id));
  const err = h('div', { class: 'error' });
  return h('div', {}, topbar(id === 'new' ? 'New group' : c.name, { back: '/circles' }), h('div', { class: 'page' },
    h('div', { class: 'field' }, h('label', {}, 'Name (only you see this)'), name),
    h('label', {}, 'Who’s in it'),
    friends.length ? h('ul', { class: 'list' }, friends.map((f) => {
      const cb = h('input', { type: 'checkbox', checked: chosen.has(f.id), id: `f${f.id}`, onchange: (e) => e.target.checked ? chosen.add(f.id) : chosen.delete(f.id) });
      return h('li', {}, cb, avatar(f, 32), h('label', { for: `f${f.id}`, style: { margin: 0, fontWeight: 400, flex: 1 } }, f.displayName));
    })) : h('p', { class: 'muted' }, 'Add people to your circle first.'),
    h('div', { class: 'card stack', style: { marginTop: '16px' } }, h('div', { class: 'row' }, albumOn, h('label', { for: 'albumon', style: { margin: 0 } }, 'Shared album')),
      h('div', { class: 'hint' }, 'Everyone in the group can add photos. Additions arrive with deliveries and don’t count as anyone’s daily post.'), album),
    err,
    h('div', { class: 'row', style: { marginTop: '16px' } },
      h('button', { class: 'btn primary', onclick: async () => {
        try {
          const body = { name: name.value, memberIds: [...chosen], albumTitle: albumOn.checked ? album.value || name.value : null };
          if (id === 'new') await api('POST', '/api/circles', body); else await api('PUT', `/api/circles/${id}`, body);
          go('/circles');
        } catch (e) { err.textContent = e.message; }
      } }, 'Save'),
      id !== 'new' ? h('button', { class: 'btn danger', onclick: async () => { if (confirm('Delete this circle? Posts shared only with it will disappear for its members.')) { await api('DELETE', `/api/circles/${id}`); go('/circles'); } } }, 'Delete') : null)));
}

async function AlbumPage(id) {
  const a = await api('GET', `/api/albums/${id}`);
  return h('div', {}, topbar(a.title, { back: '/circles' }), h('div', { class: 'page' },
    h('p', { class: 'muted' }, `Shared album started by ${a.owner}. New photos arrive with deliveries.`),
    h('a', { class: 'btn primary', href: `#/post?album=${a.id}`, style: { margin: '6px 0 16px' } }, 'Add photos'),
    h('div', { class: 'grid' }, a.items.map((p) => h('a', { href: `#/p/${p.id}`, class: p.seen ? '' : 'unseen' }, h('img', { src: p.cover, alt: `Photo by ${p.by}`, loading: 'lazy' }))))));
}

// ---------- phone sharing ----------

function SharePage() {
  const out = h('div');
  return h('div', {}, topbar('Save from your phone', { back: '/settings' }), h('div', { class: 'page' },
    h('h1', {}, 'Save it for later'),
    h('p', {}, 'See something in another app? Instead of opening its feed, share the link to Finite. It waits in Outside, inside your daily Outside time.'),
    h('h2', {}, 'Android'), h('p', { class: 'muted' }, 'Add Finite to your home screen (browser menu → Install app). It then appears in the share sheet of every app.'),
    h('h2', {}, 'iPhone & iPad'),
    h('p', { class: 'muted' }, 'iOS doesn’t let web apps join the share sheet, so a tiny Shortcut does it. Create a share key, then:'),
    h('ol', { class: 'muted small' },
      h('li', {}, 'Open Shortcuts → + → name it “Save to Finite”.'),
      h('li', {}, 'Tap ⓘ → turn on “Show in Share Sheet”, accepting URLs and Safari web pages.'),
      h('li', {}, 'Add action “Get Contents of URL”. URL: the endpoint below. Method: POST. Headers: Authorization = Bearer + your key. Request body: JSON with key “url” = Shortcut Input.'),
      h('li', {}, 'Add action “Show Notification”: “Saved to Finite”.')),
    h('button', { class: 'btn primary', onclick: async () => {
      const r = await api('POST', '/api/share-token', { name: 'Phone share shortcut' });
      out.replaceChildren(h('div', { class: 'card stack' },
        h('div', {}, h('label', {}, 'Endpoint'), h('div', { class: 'recovery', style: { fontSize: '.85rem', wordBreak: 'break-all' } }, r.endpoint)),
        h('div', {}, h('label', {}, 'Authorization header'), h('div', { class: 'recovery', style: { fontSize: '.8rem', wordBreak: 'break-all' } }, `Bearer ${r.token}`)),
        h('p', { class: 'hint' }, 'Shown once. This key can only save links; it can’t read anything. Remove it any time under Link your Mac → Linked devices.')));
    } }, 'Create a share key'), out));
}

async function SaveSharedPage(params) {
  const url = params.get('url') || (params.get('text') || '').match(/https?:\/\/\S+/)?.[0];
  try {
    await api('POST', '/api/outside/save', { url, title: params.get('title') || '', text: params.get('text') || '' });
    toast('Saved to Outside.');
  } catch (e) { toast(e.message); }
  setTimeout(() => go('/outside'), 50);
  return h('div', { class: 'boot' }, h('span', { class: 'mark' }));
}

// ---------- Outside ----------

async function OutsidePage() {
  const o = await api('GET', '/api/outside');
  const page = h('div', {}, topbar('Outside', { right: h('a', { class: 'btn ghost', href: '#/outside/sources' }, 'Sources') }));
  const body = h('div', { class: 'page' });
  page.append(body);
  const closed = (title, sub, extra) => { put(body, h('section', { class: 'endcard', style: { minHeight: '60dvh' } }, h('div', {}, h('div', { class: 'ring' }), h('h1', {}, title), h('p', { class: 'muted' }, sub), extra))); return page; };
  if (o.state === 'friends-first') return closed('Friends first.', `${o.friendsLeft} post${o.friendsLeft === 1 ? ' is' : 's are'} waiting from your friends. Outside opens once you’re caught up.`, h('a', { class: 'btn primary', href: '#/' }, 'See them'));
  if (o.state === 'timeup') return closed('That’s Outside for today.', `You used your ${Math.round(o.limitSec / 60)} minutes. The world will keep.`);
  if (o.state === 'bedtime') return closed('Resting.', 'Outside opens again in the morning.');
  if (o.state === 'off') return closed('Outside is off.', 'Turn it on in Settings → Rhythm if you want it.', h('a', { class: 'btn', href: '#/settings' }, 'Settings'));

  let remaining = o.limitSec - o.usedSec;
  const tb = h('div', { class: 'timebar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': o.limitSec, 'aria-label': 'Outside time left' }, h('i'));
  const left = h('div', { class: 'small muted' });
  const paint = () => { tb.firstChild.style.width = `${Math.max(0, (remaining / o.limitSec) * 100)}%`; tb.setAttribute('aria-valuenow', remaining); left.textContent = `${Math.ceil(remaining / 60)} min left today`; };
  paint();
  const t = setInterval(() => { if (document.visibilityState === 'visible') { remaining -= 1; paint(); if (remaining <= 0) { clearInterval(t); render(); } } }, 1000);
  const sync = (e) => { remaining = e.detail.remaining; paint(); if (e.detail.timeUp) render(); };
  document.addEventListener('outside-time', sync);
  onLeave(() => { clearInterval(t); document.removeEventListener('outside-time', sync); });
  put(body, left, tb);

  const markSeen = (id) => api('POST', '/api/outside/seen', { itemId: id }).catch(() => {});
  const io = new IntersectionObserver((ens) => { for (const en of ens) if (en.isIntersecting) { const id = Number(en.target.dataset.item); setTimeout(() => markSeen(id), 1500); io.unobserve(en.target); } }, { threshold: 0.8 });
  onLeave(() => io.disconnect());

  if (o.saved.length) {
    put(body, h('h2', { style: { marginTop: 0 } }, 'Saved'), h('div', { class: 'card', style: { marginBottom: '22px' } }, o.saved.map((s) => h('div', { class: 'item' },
      h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', style: { textDecoration: 'none' } }, h('div', { class: 't' }, s.title), h('div', { class: 'd' }, new URL(s.url).hostname, ' · saved ', when(s.savedAt))),
      h('button', { class: 'btn ghost small', style: { padding: '4px 0' }, onclick: async (e) => { await api('POST', `/api/outside/saved/${s.id}/read`); e.target.closest('.item').remove(); } }, 'Done')))));
  }
  for (const g of o.groups) {
    put(body, h('section', { class: 'source' }, h('h3', {}, g.source.title), h('div', { class: 'card', style: { padding: '0 16px' } }, g.items.map((it) => {
      const a = h('a', { class: 'item', href: it.link || '#', target: '_blank', rel: 'noopener noreferrer', onclick: () => markSeen(it.id) },
        h('div', { class: 't' }, it.title), it.summary ? h('div', { class: 's' }, it.summary) : null, it.publishedAt ? h('div', { class: 'd' }, when(it.publishedAt)) : null);
      a.dataset.item = it.id; io.observe(a);
      return a;
    }))));
  }
  if (o.state === 'empty') {
    put(body, h('section', { class: 'endcard', style: { minHeight: '40dvh' } }, h('div', {}, h('div', { class: 'ring' }),
      h('h1', {}, o.sourceCount ? 'That’s everything.' : 'Bring the outside in, briefly.'),
      h('p', { class: 'muted' }, o.sourceCount ? `New items arrive with the ${o.nextDelivery ? timeFmt(o.nextDelivery) : 'next'} delivery.` : 'Add a few sources you trust: news, a blog, a newsletter, a YouTube channel. They arrive with your deliveries, text first, inside a daily time limit.'),
      h('a', { class: 'btn', href: '#/outside/sources' }, o.sourceCount ? 'Manage sources' : 'Add sources'))));
  } else {
    put(body, h('p', { class: 'muted center small', style: { padding: '24px 0' } }, 'That’s everything from your sources until the next delivery.'));
  }
  return page;
}

async function SourcesPage() {
  const [mine, suggested] = await Promise.all([api('GET', '/api/sources'), api('GET', '/api/sources/suggested')]);
  const url = h('input', { type: 'url', placeholder: 'Paste a site, newsletter, channel or profile link', required: true });
  const err = h('div', { class: 'error' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Add');
  const add = async (u) => {
    err.textContent = ''; btn.disabled = true;
    try { const r = await api('POST', '/api/sources', { url: u }); toast(`Added ${r.title}. First items arrive at ${r.firstDelivery ? timeFmt(r.firstDelivery) : 'the next delivery'}.`); render(); }
    catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
  };
  const have = new Set(mine.map((m) => m.feedUrl));
  return h('div', {}, topbar('Sources', { back: '/outside' }), h('div', { class: 'page' },
    h('p', { class: 'muted' }, `Up to 12. Fewer, better sources is the point. Works with most news sites, blogs, Substack, YouTube channels, podcasts, and Bluesky or Mastodon profiles.`),
    h('form', { class: 'row', style: { flexWrap: 'nowrap', margin: '12px 0 4px' }, onsubmit: (e) => { e.preventDefault(); add(url.value); } }, url, btn), err,
    mine.length ? h('ul', { class: 'list', style: { marginTop: '12px' } }, mine.map((s) => h('li', {},
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', {}, s.title), h('div', { class: 'hint', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, s.lastError ? `⚠︎ ${s.lastError}` : new URL(s.feedUrl).hostname)),
      h('button', { class: 'btn ghost danger', onclick: async () => { await api('DELETE', `/api/sources/${s.id}`); render(); } }, 'Remove')))) : null,
    h('h2', {}, 'Established outlets with open feeds'),
    h('p', { class: 'muted small' }, 'Nothing is pre-selected. Tap to add.'),
    h('ul', { class: 'list' }, suggested.map((s) => h('li', {},
      h('div', { style: { flex: 1 } }, h('div', {}, s.title), h('div', { class: 'hint' }, s.blurb)),
      have.has(s.url) ? h('span', { class: 'pill' }, 'Added') : h('button', { class: 'btn', onclick: () => add(s.url) }, 'Add'))))));
}

// ---------- import ----------

function ImportPage() {
  const body = h('div', { class: 'page' });
  const file = h('input', { type: 'file', accept: '.zip,application/zip', class: 'hidden' });
  put(body, h('h1', {}, 'Bring your photos'),
    h('p', {}, 'Your years of photos can come with you. Import posts from Instagram or Facebook to your profile and Memories.'),
    h('p', { class: 'muted small' }, 'Imported posts never go into anyone’s feed, so importing can’t flood anyone. The ZIP is read here on your device; only the photos you choose are uploaded, re-encoded without location data. Videos are skipped (Finite is photos only).'),
    h('div', { class: 'card stack', style: { margin: '16px 0' } },
      h('div', { class: 'tiny' }, 'Get your file'),
      h('div', { class: 'small' }, h('b', {}, 'Instagram: '), 'Accounts Center → Your information and permissions → Download your information → choose Posts, format JSON.'),
      h('div', { class: 'small' }, h('b', {}, 'Facebook: '), 'Settings → Download your information → Posts → format JSON.'),
      h('div', { class: 'small muted' }, 'You’ll get an email from Meta with a ZIP. Pick it below.')),
    h('button', { class: 'btn primary', onclick: () => file.click() }, 'Choose ZIP file'), file);
  const results = h('div');
  put(body, results);

  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    results.replaceChildren(h('p', { class: 'muted' }, 'Reading your archive…'));
    try {
      const I = await import('./import.js');
      const zip = await I.readZip(f);
      const posts = await I.findPosts(zip);
      if (!posts.length) { results.replaceChildren(h('p', {}, 'No photo posts found. Make sure you chose JSON format and included Posts.')); return; }
      const chosen = new Set(posts.map((_, i) => i));
      const count = h('span');
      const upd = () => { count.textContent = `Import ${chosen.size} post${chosen.size === 1 ? '' : 's'}`; };
      const go_ = h('button', { class: 'btn primary block' }, count);
      upd();
      let shown = 0;
      const list = h('ul', { class: 'list' });
      const more = h('button', { class: 'btn ghost block' }, 'Show more');
      const io = new IntersectionObserver(async (ens) => {
        for (const en of ens) if (en.isIntersecting) {
          io.unobserve(en.target);
          const p = posts[Number(en.target.dataset.i)];
          try { const b = await zip.blob(p.media[0], I.mimeFor(p.media[0])); const u = URL.createObjectURL(b); en.target.src = u; onLeave(() => URL.revokeObjectURL(u)); } catch {}
        }
      });
      onLeave(() => io.disconnect());
      const showMore = () => {
        const next = posts.slice(shown, shown + 60);
        next.forEach((p, k) => {
          const i = shown + k;
          const img = h('img', { alt: '', style: { width: '56px', height: '56px', objectFit: 'cover', borderRadius: '8px', background: 'var(--line)' } });
          img.dataset.i = i; io.observe(img);
          list.append(h('li', {}, h('input', { type: 'checkbox', checked: true, 'aria-label': 'Include', onchange: (e) => { e.target.checked ? chosen.add(i) : chosen.delete(i); upd(); } }), img,
            h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'small' }, new Date(p.date).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }), ' · ', p.source, p.media.length > 1 ? ` · ${p.media.length} photos` : ''),
              h('div', { class: 'hint', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.caption || '—'))));
        });
        shown += next.length;
        more.classList.toggle('hidden', shown >= posts.length);
      };
      more.addEventListener('click', showMore);
      showMore();
      const bar = h('div', { class: 'progressbar hidden', style: { margin: '10px 0' } }, h('i', { style: { width: '0%' } }));
      const status = h('div', { class: 'hint' });
      go_.addEventListener('click', async () => {
        go_.disabled = true; bar.classList.remove('hidden');
        const todo = [...chosen].sort((a, b) => a - b).map((i) => posts[i]);
        let done = 0, failed = 0;
        for (const p of todo) {
          try {
            const photos = [];
            for (const m of p.media.slice(0, 10)) {
              const blob = await zip.blob(m, I.mimeFor(m));
              const out = await E.render(await E.loadBitmap(blob), { aspect: null });
              const up = await uploadBlob(out.blob);
              photos.push({ uploadId: up.id });
            }
            await api('POST', '/api/import/post', { caption: p.caption.slice(0, 280), takenAt: p.date, photos });
          } catch { failed += 1; }
          done += 1;
          bar.firstChild.style.width = `${(done / todo.length) * 100}%`;
          status.textContent = `${done} of ${todo.length}${failed ? ` · ${failed} skipped` : ''}`;
        }
        toast(`Imported ${done - failed} posts. They’re on your profile and in Memories.`);
        go('/you');
      });
      results.replaceChildren(h('h2', {}, `${posts.length} posts found`), h('div', { class: 'row', style: { marginBottom: '10px' } },
        h('button', { class: 'btn ghost', onclick: () => { posts.forEach((_, i) => chosen.add(i)); list.querySelectorAll('input').forEach((c) => { c.checked = true; }); upd(); } }, 'Select all'),
        h('button', { class: 'btn ghost', onclick: () => { chosen.clear(); list.querySelectorAll('input').forEach((c) => { c.checked = false; }); upd(); } }, 'Select none')),
      list, more, bar, status, h('div', { style: { position: 'sticky', bottom: `calc(var(--tabbar) + 12px)`, marginTop: '12px' } }, go_));
    } catch (e) { results.replaceChildren(h('p', { class: 'error' }, e.message)); }
  });
  return h('div', {}, topbar('Import', { back: '/you' }), body);
}

/** Privacy policy and terms: plain language, matching what the code actually does. */
function LegalPage(which) {
  const sec = (title, ...ps) => h('section', { class: 'legal-sec' }, h('h2', {}, title), ps.map((x) => h('p', {}, x)));
  const back = state.me ? '/settings' : '/signup';
  const body = which === 'privacy' ? [
    h('h1', {}, 'Privacy policy'), h('p', { class: 'muted' }, 'Finite 1.0 · Short version: we keep what the app needs to work, nothing to sell, and no tracking.'),
    sec('What Finite stores',
      'Your account: name, username, a scrambled (hashed) password, optional bio, optional birthday (month and day only) and your time zone.',
      'What you share: your photos and captions, likes, comments, who is in your circle, who you follow and who follows you, groups and shared albums, plans and things you did instead, letters you write and receive, posts you keep (only you see these), tags and whether you said yes, the photos you pick for Your year, and when you put your phone down.',
      'To run deliveries: which posts you have seen, when each delivery session started and ended, and how many minutes a day you spend in Finite (shown only to you, in Your week).',
      'Your settings: bedtime, Today card choices (a town name for weather, calendar links you add, which apps you prefer) and the accounts on other platforms you follow through Finite.'),
    sec('What Finite does not collect',
      'No email or phone number. No GPS location: photos are re-encoded on your device, which removes location data before upload. No contacts, no advertising IDs, no ads, no tracking or analytics companies, and nothing is sold.'),
    sec('Who can see what',
      'Posts go to the audience you choose: your followers and circle, only your circle, or a group. Comments are seen only by the poster’s circle. Nobody sees follower, like or comment counts; only you see who liked your posts. Your week is only for you.'),
    sec('Other services Finite talks to',
      'Weather comes from Open-Meteo using the town you typed. Calendar links you add are read by Finite’s server. Public accounts you follow on Instagram, Bluesky, Mastodon, Tumblr, Flickr or a blog are fetched by Finite’s server from what those sites publish for everyone, and their pictures are cached there, so your phone never contacts them. Finite isn’t affiliated with any of them.'),
    sec('Keeping and deleting',
      'Your data stays until you delete it. Deleting a post removes it and its photos. Settings → Delete account removes your account, posts, photos, comments, likes, follows, letters, keeps, tags and settings straight away. The app keeps a copy of what you’ve already seen on your device for reading offline; logging out clears it. Login sessions expire after 90 days.'),
    sec('Safety',
      'You can report a post, comment or person, and block anyone. Reports go to the people who run this Finite server, who can remove content that breaks the Terms.'),
    sec('Changes', 'If this policy changes, the new version appears here with the app update.'),
  ] : [
    h('h1', {}, 'Terms'), h('p', { class: 'muted' }, 'Finite 1.0 · By using Finite you agree to these terms.'),
    sec('Be someone people would want in their circle',
      'Post only photos you have the right to share. No harassment, threats, hate, nudity or sexual content, content that exploits minors, spam, scams, or anything illegal. Don’t pretend to be someone else.'),
    sec('Your content', 'You own what you post. You let Finite store it and show it to the audience you chose, only to run the app. Delete it any time.'),
    sec('Reports and removal', 'Anyone can report content or block people. Content that breaks these terms is removed, and accounts that keep breaking them are closed. Objectionable content is acted on within 24 hours of a report.'),
    sec('Age', 'You must be at least 13 years old to use Finite.'),
    sec('The service', 'Finite is provided as is. It may change, and features can be added or removed. We try to keep it running but can’t promise it always will be.'),
    sec('Leaving', 'You can delete your account in Settings at any time.'),
  ];
  const page = h('div', { class: 'legal' }, topbar(which === 'privacy' ? 'Privacy' : 'Terms', { back }), h('div', { class: 'page' }, body));
  if (!state.me) page.dataset.bare = '1';
  return page;
}

function AboutPage() {
  const li = (a, b) => h('li', {}, h('div', {}, h('b', {}, a), h('div', { class: 'hint' }, b)));
  return h('div', {}, topbar('About', { back: '/settings' }), h('div', { class: 'page' },
    h('h1', {}, 'Finite is designed to end.'),
    h('p', {}, 'See what the people you care about did, then put the phone down. Every feature was chosen with that question in mind, and so was every missing one.'),
    h('h2', {}, 'Left out on purpose'),
    h('ul', { class: 'list' },
      li('No public comments or DMs', 'Only your circle can comment, quietly, with no counts. For anything more, text them; it’s better.'),
      li('No like counts or follower counts', 'Only you see who liked your post, and nobody sees how many followers anyone has. Nothing to compare.'),
      li('No algorithm, explore page or ads', 'Everyone you follow, in the order they posted, then it ends.'),
      li('No video, Reels or Stories', 'Autoplay and countdowns are the hook. Photos only.'),
      li('No push notifications', 'Hourly deliveries are the only rhythm. Read one as long as you like; once you leave, Finite shows a quote and a Leave button until the next.'),
      li('No hashtags or suggested people', 'You find people by searching for them. Your circle is added only in person or by an invite you confirm.'),
      li('No streaks', 'Missing a day should feel like nothing, because it is.')),
    h('h2', {}, 'Privacy'),
    h('p', { class: 'muted' }, 'No email, no tracking, no ads. Photos are re-encoded on your device, which removes location data, and only the people you shared them with can load them. Pictures from other platforms come through Finite’s server, so your phone never talks to them.')));
}

// ---------- boot ----------

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
render();
