// APP CANTIERE - server notifiche (Cloudflare Worker + D1 "DB" + segreto APP_KEY + Cron * * * * *)
const ORIGINS = ['https://andreasozzi21-wq.github.io', 'http://localhost:8000'];
const te = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
const EC = { name: 'ECDH', namedCurve: 'P-256' };

async function setup(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, sub TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS reminders (device TEXT, id TEXT, at INTEGER, title TEXT, body TEXT, sent INTEGER DEFAULT 0, PRIMARY KEY (device, id))')
  ]);
}
async function vapid(db) {
  let row = await db.prepare("SELECT v FROM config WHERE k='vapid'").first();
  if (!row) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    const v = JSON.stringify({ jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)) });
    await db.prepare("INSERT OR IGNORE INTO config VALUES ('vapid', ?)").bind(v).run();
    row = await db.prepare("SELECT v FROM config WHERE k='vapid'").first();
  }
  return JSON.parse(row.v);
}
export async function encrypt(sub, text) {
  const ua = unb64(sub.keys.p256dh), auth = unb64(sub.keys.auth);
  const local = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, EC, false, []) }, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, join(te.encode('WebPush: info\0'), ua, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(te.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, data);
}
async function push(db, sub, message) {
  const v = await vapid(db);
  const head = b64(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(te.encode(JSON.stringify({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: ORIGINS[0] })));
  const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head + '.' + claims)));
  return fetch(sub.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${head}.${claims}.${sig}, k=${v.pub}`, 'Content-Encoding': 'aes128gcm', TTL: '86400', Urgency: 'high' }, body: await encrypt(sub, JSON.stringify(message)) });
}
export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!env.APP_KEY || req.headers.get('Authorization') !== 'Bearer ' + env.APP_KEY) return reply({ error: 'Chiave errata' }, 401);
    try {
      const path = new URL(req.url).pathname, db = env.DB;
      await setup(db);
      if (path === '/key') return reply({ key: (await vapid(db)).pub });
      const { device, subscription, reminders } = await req.json();
      if (!device) return reply({ error: 'Dispositivo mancante' }, 400);
      if (path === '/sync') {
        await db.prepare('INSERT OR REPLACE INTO devices VALUES (?, ?)').bind(device, JSON.stringify(subscription)).run();
        const list = (reminders || []).slice(0, 300), ids = JSON.stringify(list.map(r => r.id));
        await db.batch([
          db.prepare('DELETE FROM reminders WHERE device=? AND id NOT IN (SELECT value FROM json_each(?))').bind(device, ids),
          ...list.map(r => db.prepare('INSERT INTO reminders (device,id,at,title,body) VALUES (?,?,?,?,?) ON CONFLICT(device,id) DO UPDATE SET title=excluded.title, body=excluded.body').bind(device, r.id, r.at, String(r.title).slice(0, 160), String(r.body).slice(0, 200)))
        ]);
        return reply({ ok: true, count: list.length });
      }
      if (path === '/test') {
        const row = await db.prepare('SELECT sub FROM devices WHERE id=?').bind(device).first();
        if (!row) return reply({ error: 'Dispositivo non registrato' }, 404);
        const res = await push(db, JSON.parse(row.sub), { title: 'APP CANTIERE', body: 'Le notifiche funzionano.' });
        return reply({ ok: res.ok, status: res.status }, res.ok ? 200 : 502);
      }
      return reply({ error: 'Non trovato' }, 404);
    } catch (e) { return reply({ error: String(e.message || e) }, 500); }
  },
  async scheduled(event, env) {
    const db = env.DB, now = Date.now();
    await setup(db);
    const { results } = await db.prepare('SELECT r.device, r.id, r.title, r.body, d.sub FROM reminders r JOIN devices d ON d.id=r.device WHERE r.sent=0 AND r.at<=? AND r.at>? ORDER BY r.at LIMIT 20').bind(now, now - 86400000).all();
    for (const r of results) {
      try {
        const res = await push(db, JSON.parse(r.sub), { title: r.title, body: r.body, tag: r.id });
        if (res.status === 404 || res.status === 410) await db.prepare('DELETE FROM devices WHERE id=?').bind(r.device).run();
        else if (res.ok) await db.prepare('UPDATE reminders SET sent=1 WHERE device=? AND id=?').bind(r.device, r.id).run();
      } catch (e) { console.log(e.message); }
    }
  }
};
