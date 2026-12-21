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

/* ---------- Minecraft-style click sound (synthesized, no audio files) ---------- */
let AC = null, MUTED = false;
try { MUTED = localStorage.getItem('gvmute') === '1'; } catch {}
function clickSound() {
  if (MUTED) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(380, t + .05);
    g.gain.setValueAtTime(.1, t); g.gain.exponentialRampToValueAtTime(.001, t + .07);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + .08);
    const b = AC.createBuffer(1, Math.floor(AC.sampleRate * .04), AC.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), h = AC.createGain();
    s.buffer = b; f.type = 'bandpass'; f.frequency.value = 2200; h.gain.value = .22;
    s.connect(f).connect(h).connect(AC.destination); s.start(t);
  } catch {}
}
document.addEventListener('pointerdown', e => { if (e.target.closest('button,.btn,nav a,.brand')) clickSound(); }, true);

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
const here = () => location.pathname === '/' ? '/' : location.pathname.replace('.html', '');
const loginUrl = () => `/auth/login?next=${here()}`;

async function boot(page) {
  bgVideo();
  const d = await api('/api/me'); ME = d.user; CONFIG = d.config;
  const link = (href, label, key) => `<a href="${href}" ${key === page ? 'aria-current="page"' : ''}>${label}</a>`;
  $('#nav').innerHTML = `<div class="wrap">
    <a class="brand" href="/"><img src="/logo.webp" alt="">GlowVanilla</a>
    <nav aria-label="Main">${link('/', 'Home', 'home')}${link('/store', 'Store', 'store')}${link('/apply', 'Applications', 'apply')}<a href="#" data-discord>Discord</a></nav>
    <div class="navend">
      ${ME?.admin ? `<a class="btn sm staff" href="/admin" ${page === 'admin' ? 'aria-current="page"' : ''}>Staff Panel</a>` : ''}
      ${ME ? `<span class="user"><img src="${avatar(ME)}" alt=""><span class="uname">${esc(ME.username)}</span><button class="btn sm" id="out">Sign out</button></span>`
           : `<a class="btn discord sm" href="${loginUrl()}">Sign in with Discord</a>`}
    </div></div>`;
  $('#out')?.addEventListener('click', async () => { await api('/auth/logout', 'POST'); location.reload(); });
  $$('[data-ip]').forEach(e => e.textContent = CONFIG.ip);
  $$('[data-discord]').forEach(e => e.href = CONFIG.discord);
  $('#copy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(CONFIG.ip); toast('Server IP copied'); } catch { toast('Copy failed. Select the IP manually.', true); } });
  if (!$('#snd')) {
    const b = document.createElement('button'); b.id = 'snd'; b.className = 'btn sm';
    const paint = () => { b.textContent = MUTED ? 'Sound off' : 'Sound on'; b.setAttribute('aria-pressed', String(!MUTED)); };
    b.onclick = () => { MUTED = !MUTED; try { localStorage.setItem('gvmute', MUTED ? '1' : '0'); } catch {} paint(); };
    paint(); document.body.append(b);
  }
}
