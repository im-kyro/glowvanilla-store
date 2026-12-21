const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
  return d;
}
function toast(msg, bad) {
  let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(t._t); t._t = setTimeout(() => t.className = '', 3200);
}
const avatar = u => u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;
const money = n => '$' + (+n).toFixed(2);

/* ---------- Background video ---------- */
function bgVideo() {
  if ($('#bg')) return;
  const BG = window.__BG || { src: '/bg.mp4', poster: '/bg.jpg' };
  const v = document.createElement('video');
  v.id = 'bg'; v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.setAttribute('aria-hidden', 'true'); v.poster = BG.poster;
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) v.src = BG.src;
  const shade = document.createElement('div'); shade.id = 'bgshade';
  document.body.prepend(shade); document.body.prepend(v);
  v.play?.().catch(() => {});
}

let ME = null, CONFIG = {};
const getSeen = () => { try { return JSON.parse(localStorage.getItem('gvseen')) || {}; } catch { return {}; } };
const setSeen = s => { try { localStorage.setItem('gvseen', JSON.stringify(s)); } catch {} };
async function badge() {
  try {
    const seen = getSeen(), n = (await api('/api/support')).filter(t => t.messages.length > (seen[t.id] || 0)).length;
    const a = $('#nav a[href="/support"]'); if (a) a.textContent = n ? `Support (${n})` : 'Support';
  } catch {}
  setTimeout(badge, 15000);
}

const here = () => location.pathname === '/' ? '/' : location.pathname.replace('.html', '');
const loginUrl = () => `/auth/login?next=${here()}`;

async function boot(page) {
  bgVideo();
  const d = await api('/api/me'); ME = d.user; CONFIG = d.config;
  const link = (href, label, key) => `<a href="${href}" ${key === page ? 'aria-current="page"' : ''}>${label}</a>`;
  $('#nav').innerHTML = `<div class="wrap">
    <a class="brand" href="/"><img src="/logo.webp" alt="">GlowVanilla</a>
    <nav aria-label="Main">${link('/', 'Home', 'home')}${link('/store', 'Store', 'store')}${link('/apply', 'Applications', 'apply')}${link('/support', 'Support', 'support')}<a href="#" data-discord>Discord</a></nav>
    <div class="navend">
      ${ME?.admin ? `<a class="btn sm staff" href="/admin" ${page === 'admin' ? 'aria-current="page"' : ''}>Staff Panel</a>` : ''}
      ${ME ? `<span class="user"><img src="${avatar(ME)}" alt=""><span class="uname">${esc(ME.username)}</span><button class="btn sm" id="out">Sign out</button></span>`
           : `<a class="btn discord sm" href="${loginUrl()}">Sign in with Discord</a>`}
    </div></div>`;
  $('#out')?.addEventListener('click', async () => { await api('/auth/logout', 'POST'); location.reload(); });
  $$('[data-ip]').forEach(e => e.textContent = CONFIG.ip);
  $$('[data-discord]').forEach(e => e.href = CONFIG.discord);
  $('#copy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(CONFIG.ip); toast('Server IP copied'); } catch { toast('Copy failed. Select the IP manually.', true); } });
  if (ME && page !== 'support') badge();
}
