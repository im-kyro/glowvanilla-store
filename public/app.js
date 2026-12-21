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

/* ---------- Dirt-style crunch (synthesized) + optional music (public/music.mp3) ---------- */
let AC = null, MUTED = false;
try { MUTED = localStorage.getItem('gvmute') === '1'; } catch {}
const music = new Audio('/music.mp3'); music.loop = true; music.volume = .25;
const playMusic = () => { if (!MUTED) music.play().catch(() => {}); };
function clickSound() {
  if (MUTED) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    for (let n = 0; n < 4; n++) {
      const t = AC.currentTime + n * .035, len = Math.floor(AC.sampleRate * .06);
      const b = AC.createBuffer(1, len, AC.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
      const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = b; f.type = 'lowpass'; f.frequency.value = 700 + Math.random() * 900; g.gain.value = .5 - n * .08;
      s.connect(f).connect(g).connect(AC.destination); s.start(t);
    }
  } catch {}
}
document.addEventListener('pointerdown', playMusic);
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
  if (!$('#snd')) {
    const b = document.createElement('button'); b.id = 'snd'; b.className = 'btn sm';
    const paint = () => { b.textContent = MUTED ? 'Sound off' : 'Sound on'; b.setAttribute('aria-pressed', String(!MUTED)); };
    b.onclick = () => { MUTED = !MUTED; MUTED ? music.pause() : playMusic(); try { localStorage.setItem('gvmute', MUTED ? '1' : '0'); } catch {} paint(); };
    paint(); document.body.append(b);
  }
}
