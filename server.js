const express = require('express');
const cookieSession = require('cookie-session');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const env = process.env;
let rawBase = (env.BASE_URL || '').replace(/["'\s]/g, '');
if (/^(https?:\/*)?$/i.test(rawBase)) rawBase = env.RENDER_EXTERNAL_URL || 'http://localhost:3000';
if (!/^https?:\/\//i.test(rawBase)) rawBase = 'https://' + rawBase;
const BASE_URL = new URL(rawBase).origin;
console.log('Discord redirect URL:', `${BASE_URL}/auth/callback`);
const ADMINS = [...new Set([...require('./config').staffIds, ...(env.ADMIN_IDS || '').split(',')].map(s => String(s).trim()).filter(Boolean))];
const DATA_DIR = env.DATA_DIR || './data';
fs.mkdirSync(DATA_DIR, { recursive: true });
const FILE = path.join(DATA_DIR, 'db.json');

const defaults = {
  ranks: [
    { id: 'vip', name: 'VIP', price: 2.99, color: '#8fe3a8', tagline: 'Start with a little extra.', perks: ['30 Auction Slots (10 more)', 'Order expiration never ends', '30 Order Slots (10 more)', 'VIP tag in-game'] },
    { id: 'mvp', name: 'MVP', price: 5.99, color: '#7ec8f5', tagline: 'More room to trade and sell.', perks: ['40 Auction Slots (20 more)', 'Order & Auction expiration never ends', '40 Order Slots (20 more)', 'MVP tag in-game', '/nick'] },
    { id: 'mvpplus', name: 'MVP+', price: 9.99, color: '#f5c451', tagline: 'The full GlowVanilla experience.', perks: ['60 Auction Slots (40 more)', 'Order & Auction expiration never ends', '60 Order Slots (40 more)', 'MVP+ tag in-game', '/nick with colors', 'Priority support tickets', 'Early access to new features and events'] }
  ],
  apps: [], submissions: [], orders: [], tickets: [], staff: []
};
let db = fs.existsSync(FILE) ? { ...defaults, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } : defaults;
const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(FILE + '.tmp', FILE); };
if (db.rv !== 2) { db.ranks = defaults.ranks; db.rv = 2; }
save();

const uid = () => crypto.randomBytes(6).toString('hex');
const str = (v, n) => String(v ?? '').trim().slice(0, n);

async function notify(content) {
  if (!env.WEBHOOK_URL) return;
  try {
    await fetch(env.WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }) });
  } catch (e) { console.error('webhook failed', e.message); }
}
async function dm(userId, content) {
  if (!env.BOT_TOKEN) return;
  const h = { Authorization: `Bot ${env.BOT_TOKEN}`, 'Content-Type': 'application/json' };
  try {
    const ch = await (await fetch('https://discord.com/api/v10/users/@me/channels', { method: 'POST', headers: h, body: JSON.stringify({ recipient_id: userId }) })).json();
    if (ch.id) await fetch(`https://discord.com/api/v10/channels/${ch.id}/messages`, { method: 'POST', headers: h, body: JSON.stringify({ content }) });
  } catch (e) { console.error('dm failed', e.message); }
}

const app = express();
app.set('trust proxy', 1);
// ---------- Stripe webhook (needs the raw body, so it stays above express.json) ----------
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const parts = String(req.get('stripe-signature') || '').split(',').map(x => x.split('='));
  const t = (parts.find(x => x[0] === 't') || [])[1];
  if (!env.STRIPE_WEBHOOK_SECRET || !t || !Buffer.isBuffer(req.body) || Math.abs(Date.now() / 1000 - t) > 300) return res.status(400).send('bad request');
  const want = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${t}.`).update(req.body).digest('hex');
  if (!parts.some(([k, v]) => k === 'v1' && v.length === want.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(want)))) return res.status(400).send('bad signature');
  const ev = JSON.parse(req.body.toString()), s = ev.data.object;
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type) && s.payment_status === 'paid' && s.metadata?.orderId) {
    const m = s.metadata;
    let o = db.orders.find(x => x.id === m.orderId);
    if (!o) { o = { id: m.orderId, rankId: m.rankId, rankName: m.rankName, price: s.amount_total / 100, mcName: m.mcName, userId: m.userId, username: m.username, fulfilled: false, createdAt: Date.now() }; db.orders.push(o); }
    if (!o.paid) { o.paid = true; save(); notify(`Paid: **${o.rankName}** for **${o.mcName}**, order \`${o.id}\``); }
  }
  res.json({ received: true });
});
app.use(express.json({ limit: '100kb' }));
app.use(cookieSession({
  name: 'gv', keys: [env.SESSION_SECRET || 'change-me'], maxAge: 7 * 864e5,
  sameSite: 'lax', httpOnly: true, secure: BASE_URL.startsWith('https')
}));

const me = req => req.session.user || null;
const isOwner = u => !!u && ADMINS.includes(u.id);
const isAdmin = u => !!u && (isOwner(u) || db.staff.includes(u.id));
const needUser = (req, res, next) => me(req) ? next() : res.status(401).json({ error: 'Sign in with Discord first.' });
const needAdmin = (req, res, next) => isAdmin(me(req)) ? next() : res.status(403).json({ error: 'Admins only.' });

// ---------- Discord sign-in ----------
app.get('/auth/login', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.state = state;
  req.session.next = /^\/[a-z]*(\.html)?$/i.test(req.query.next || '') ? req.query.next : '/';
  const q = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID || '', redirect_uri: `${BASE_URL}/auth/callback`, response_type: 'code', scope: 'identify', state, prompt: 'none' });
  res.redirect(`https://discord.com/oauth2/authorize?${q}`);
});
app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code || !state || state !== req.session.state) return res.status(400).send('Sign-in expired. Go back and try again.');
  try {
    const tok = await (await fetch('https://discord.com/api/v10/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: `${BASE_URL}/auth/callback` })
    })).json();
    if (!tok.access_token) throw new Error('no token');
    const u = await (await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bearer ${tok.access_token}` } })).json();
    if (!u.id) throw new Error('no user');
    const next = req.session.next || '/';
    req.session = { user: { id: u.id, username: u.global_name || u.username, handle: u.username, avatar: u.avatar } };
    res.redirect(next);
  } catch (e) { res.status(500).send('Discord sign-in failed. Check the client ID, secret and redirect URI.'); }
});
app.post('/auth/logout', (req, res) => { req.session = null; res.json({ ok: true }); });

db.ranks.forEach(r => { r.perks = r.perks.map(p => p.replace(/\s*&\s*role in Discord/i, '')); });
save();

// ---------- Minecraft API ----------
const GROUPS = { vip: 'vip', mvp: 'mvp', mvpplus: 'mvp+' };
const needKey = (req, res, next) => {
  const a = Buffer.from(req.get('X-API-Key') || ''), b = Buffer.from(env.MC_API_KEY || '');
  if (!b.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).send('bad key');
  next();
};
app.get('/api/mc/pending', needKey, (req, res) =>
  res.type('text').send(db.orders.filter(o => o.paid && !o.fulfilled && GROUPS[o.rankId]).map(o => `${o.id},${o.mcName},${GROUPS[o.rankId]}`).join('\n')));
app.get('/api/mc/done/:id', needKey, (req, res) => {
  const o = db.orders.find(x => x.id === req.params.id && x.paid);
  if (!o) return res.status(404).send('not found');
  o.fulfilled = true; save(); res.send('ok');
});

// ---------- Public API ----------
app.get('/api/me', (req, res) => {
  const u = me(req);
  res.json({ user: u && { ...u, admin: isAdmin(u) }, config: { ip: env.SERVER_IP || 'glowvanilla.net', discord: 'https://' + (env.DISCORD_INVITE || 'discord.gg/glowvanilla').trim().replace(/^(https?:\/\/)?/i, '') } });
});
app.get('/api/ranks', (req, res) => res.json(db.ranks));
app.get('/api/apps', (req, res) => res.json(db.apps.filter(a => a.open)));
app.get('/api/my-submissions', needUser, (req, res) =>
  res.json(db.submissions.filter(s => s.userId === me(req).id).map(({ id, appId, appTitle, status, note, createdAt }) => ({ id, appId, appTitle, status, note, createdAt }))));

app.post('/api/apps/:id/submit', needUser, async (req, res) => {
  const a = db.apps.find(x => x.id === req.params.id && x.open);
  if (!a) return res.status(404).json({ error: 'This application is closed or no longer exists.' });
  const u = me(req);
  if (db.submissions.some(s => s.appId === a.id && s.userId === u.id && s.status !== 'denied'))
    return res.status(409).json({ error: 'You already have a pending or accepted submission for this application.' });
  const given = Array.isArray(req.body.answers) ? req.body.answers : [];
  const answers = [];
  for (let i = 0; i < a.questions.length; i++) {
    const v = str(given[i], 2000), q = a.questions[i];
    if (q.required && !v) return res.status(400).json({ error: `Answer required: ${q.label}` });
    answers.push({ q: q.label, a: v });
  }
  const sub = { id: uid(), appId: a.id, appTitle: a.title, userId: u.id, username: u.username, handle: u.handle, avatar: u.avatar, answers, status: 'pending', note: '', createdAt: Date.now() };
  db.submissions.push(sub); save();
  notify(`New **${a.title}** application from **${u.username}** (<@${u.id}>). Review it at ${BASE_URL}/admin`);
  res.json({ ok: true });
});

app.post('/api/checkout', needUser, async (req, res) => {
  const rank = db.ranks.find(r => r.id === req.body.rank);
  const mc = str(req.body.mcName, 20);
  if (!rank) return res.status(404).json({ error: 'Unknown rank.' });
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(mc)) return res.status(400).json({ error: 'Enter your exact Minecraft username (3-20 letters, numbers, _ or .).' });
  const u = me(req);
  const order = { id: uid(), rankId: rank.id, rankName: rank.name, price: rank.price, mcName: mc, userId: u.id, username: u.username, fulfilled: false, createdAt: Date.now() };
  db.orders.push(order); save();
  notify(`New order **${rank.name}** ($${rank.price}) for **${mc}** from ${u.username} (<@${u.id}>), order \`${order.id}\``);
  if (!env.STRIPE_SECRET_KEY) return res.json({ ok: true, orderId: order.id, url: env.STORE_URL || null });
  try {
    const body = new URLSearchParams({
      mode: 'payment', success_url: `${BASE_URL}/store?paid=1`, cancel_url: `${BASE_URL}/store`,
      'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(Math.round(rank.price * 100)),
      'line_items[0][price_data][product_data][name]': `${rank.name} rank for ${mc}`
    });
    for (const [k, v] of Object.entries({ orderId: order.id, rankId: rank.id, rankName: rank.name, mcName: mc, userId: u.id, username: u.username })) body.append(`metadata[${k}]`, v);
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }, body });
    const s = await r.json();
    if (!s.url) throw new Error(s.error?.message || 'no checkout url');
    res.json({ ok: true, orderId: order.id, url: s.url });
  } catch (e) { console.error('stripe failed', e.message); res.status(502).json({ error: 'Payment could not start. Try again.' }); }
});

const thread = t => (t.messages ||= [{ userId: t.userId, name: t.username, text: t.message, at: t.createdAt }]);
app.get('/api/support', needUser, (req, res) => {
  const u = me(req), list = db.tickets.filter(t => isAdmin(u) || t.userId === u.id);
  list.forEach(thread);
  res.json([...list].sort((a, b) => a.closed - b.closed || b.createdAt - a.createdAt));
});
app.post('/api/support', needUser, (req, res) => {
  const type = str(req.body.type, 30), version = str(req.body.version, 40), mcName = str(req.body.mcName, 20), message = str(req.body.message, 2000);
  if (!['Reporting', 'General Support', 'Other'].includes(type)) return res.status(400).json({ error: 'Pick a topic.' });
  if (!version || !mcName || !message) return res.status(400).json({ error: 'Fill in your version, Minecraft username and what you need help with.' });
  const u = me(req);
  if (db.tickets.filter(t => t.userId === u.id && !t.closed).length >= 3) return res.status(429).json({ error: 'You already have 3 open requests.' });
  const t = { id: uid(), type, version, mcName, message, userId: u.id, username: u.username, closed: false, createdAt: Date.now() };
  thread(t); db.tickets.push(t); save();
  notify(`New **${type}** request from **${u.username}** (${mcName}). Reply at ${BASE_URL}/support`);
  res.json(t);
});
app.post('/api/support/:id/message', needUser, (req, res) => {
  const u = me(req), t = db.tickets.find(x => x.id === req.params.id && (isAdmin(u) || x.userId === u.id));
  if (!t) return res.status(404).json({ error: 'Chat not found.' });
  const text = str(req.body.text, 2000);
  if (t.closed || !text) return res.status(400).json({ error: t.closed ? 'This chat is closed.' : 'Type a message.' });
  if (thread(t).length >= 200) return res.status(429).json({ error: 'This chat is full. Start a new one.' });
  t.messages.push({ userId: u.id, name: t.userId === u.id ? u.username : `${u.username} (Staff)`, text, at: Date.now() }); save();
  res.json({ ok: true });
});

// ---------- Admin API ----------
const admin = express.Router();
admin.use(needAdmin);
admin.get('/data', (req, res) => res.json({ apps: db.apps, submissions: db.submissions, orders: db.orders, tickets: db.tickets, staff: db.staff, owners: ADMINS, owner: isOwner(me(req)) }));

function cleanApp(b) {
  const title = str(b.title, 80);
  if (!title) return { error: 'Give the application a title.' };
  const questions = (Array.isArray(b.questions) ? b.questions : []).slice(0, 30)
    .map(q => ({ label: str(q.label, 200), type: q.type === 'long' ? 'long' : 'short', required: !!q.required })).filter(q => q.label);
  if (!questions.length) return { error: 'Add at least one question.' };
  return { title, description: str(b.description, 1000), open: !!b.open, questions };
}
admin.post('/apps', (req, res) => {
  const c = cleanApp(req.body); if (c.error) return res.status(400).json(c);
  const a = { id: uid(), createdAt: Date.now(), ...c }; db.apps.push(a); save(); res.json(a);
});
admin.put('/apps/:id', (req, res) => {
  const a = db.apps.find(x => x.id === req.params.id); if (!a) return res.status(404).json({ error: 'Not found.' });
  const c = cleanApp(req.body); if (c.error) return res.status(400).json(c);
  Object.assign(a, c); save(); res.json(a);
});
admin.delete('/apps/:id', (req, res) => { db.apps = db.apps.filter(x => x.id !== req.params.id); save(); res.json({ ok: true }); });
admin.post('/submissions/:id', async (req, res) => {
  const s = db.submissions.find(x => x.id === req.params.id); if (!s) return res.status(404).json({ error: 'Not found.' });
  if (!['accepted', 'denied', 'pending'].includes(req.body.status)) return res.status(400).json({ error: 'Bad status.' });
  s.status = req.body.status; s.note = str(req.body.note, 500); s.reviewedBy = me(req).username; save();
  if (s.status !== 'pending') dm(s.userId, `Your **${s.appTitle}** application on GlowVanilla was **${s.status}**.${s.note ? `\n> ${s.note}` : ''}`);
  res.json(s);
});
admin.post('/orders/:id', (req, res) => {
  const o = db.orders.find(x => x.id === req.params.id); if (!o) return res.status(404).json({ error: 'Not found.' });
  if ('paid' in req.body) o.paid = !!req.body.paid; if ('fulfilled' in req.body) o.fulfilled = !!req.body.fulfilled; save(); res.json(o);
});
admin.post('/tickets/:id', (req, res) => {
  const t = db.tickets.find(x => x.id === req.params.id); if (!t) return res.status(404).json({ error: 'Not found.' });
  t.closed = !!req.body.closed; save(); res.json(t);
});
const needOwner = (req, res, next) => isOwner(me(req)) ? next() : res.status(403).json({ error: 'Only the owner can change staff.' });
admin.post('/staff', needOwner, (req, res) => {
  const id = str(req.body.id, 25);
  if (!/^\d{17,20}$/.test(id)) return res.status(400).json({ error: 'Enter a Discord user ID (17-20 digits).' });
  if (!db.staff.includes(id) && !ADMINS.includes(id)) { db.staff.push(id); save(); }
  res.json({ ok: true });
});
admin.delete('/staff/:id', needOwner, (req, res) => { db.staff = db.staff.filter(x => x !== req.params.id); save(); res.json({ ok: true }); });
admin.put('/ranks/:id', (req, res) => {
  const r = db.ranks.find(x => x.id === req.params.id); if (!r) return res.status(404).json({ error: 'Not found.' });
  const price = Number(req.body.price);
  if (!(price >= 0 && price < 10000)) return res.status(400).json({ error: 'Enter a valid price.' });
  r.price = price; r.tagline = str(req.body.tagline, 120);
  r.perks = (Array.isArray(req.body.perks) ? req.body.perks : []).map(p => str(p, 120)).filter(Boolean).slice(0, 20);
  save(); res.json(r);
});
app.use('/api/admin', admin);

// ---------- Pages ----------
app.get('/admin', (req, res) => {
  if (isAdmin(me(req))) return res.sendFile(path.join(__dirname, 'public/admin.html'));
  if (me(req)) return res.status(403).send('Your Discord account is not on the staff list.');
  res.redirect('/auth/login?next=/admin');
});
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.listen(env.PORT || 3000, () => console.log('GlowVanilla store on', env.PORT || 3000));
