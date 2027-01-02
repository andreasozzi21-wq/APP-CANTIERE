// APP CANTIERE - server dati condivisi e notifiche (Cloudflare Worker + D1 "DB" + segreto APP_KEY + Cron * * * * *)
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
    db.prepare('CREATE TABLE IF NOT EXISTS records (k TEXT PRIMARY KEY, v TEXT, rev INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, hash TEXT)'),
    db.prepare("INSERT OR IGNORE INTO config VALUES ('rev', '0')"),
    db.prepare('CREATE TABLE IF NOT EXISTS viewers (name TEXT PRIMARY KEY)'),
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
    try {
      if (!env.APP_KEY) return reply({ error: 'APP_KEY mancante sul server' }, 500);
      const path = new URL(req.url).pathname, db = env.DB;
      await setup(db);
      const token = (req.headers.get('Authorization') || '').slice(7);
      const hash = async t => b64(await crypto.subtle.digest('SHA-256', te.encode(t)));
      const admin = token === env.APP_KEY;
      const user = admin ? null : await db.prepare('SELECT name FROM users WHERE hash=?').bind(await hash(token)).first();
      if (!admin && !user) return reply({ error: 'Codice non autorizzato' }, 401);
      const readonly = !!user && !!await db.prepare('SELECT name FROM viewers WHERE name=?').bind(user.name).first();
      if (path === '/users') {
        if (!admin) return reply({ error: 'Solo l’amministratore' }, 403);
        const { add, remove, viewer } = await req.json();
        let code;
        if (add) {
          code = b64(crypto.getRandomValues(new Uint8Array(18)));
          await db.prepare('INSERT OR REPLACE INTO users VALUES (?, ?)').bind(String(add).slice(0, 40), await hash(code)).run();
          await db.prepare('DELETE FROM viewers WHERE name=?').bind(String(add).slice(0, 40)).run();
          if (viewer) await db.prepare('INSERT INTO viewers VALUES (?)').bind(String(add).slice(0, 40)).run();
        }
        if (remove) await db.batch([db.prepare('DELETE FROM users WHERE name=?').bind(remove), db.prepare('DELETE FROM viewers WHERE name=?').bind(remove)]);
        const { results } = await db.prepare('SELECT name, (name IN (SELECT name FROM viewers)) AS viewer FROM users ORDER BY name').all();
        return reply({ users: results.map(r => ({ name: r.name, viewer: !!r.viewer })), code });
      }
      if (path === '/data') {
        const { since = 0, changes = [] } = await req.json();
        if (changes.length && !readonly) await db.batch([
          db.prepare("UPDATE config SET v = CAST(v AS INTEGER) + 1 WHERE k='rev'"),
          db.prepare("INSERT OR REPLACE INTO records (k, v, rev) SELECT json_extract(value, '$.k'), json_extract(value, '$.v'), (SELECT CAST(v AS INTEGER) FROM config WHERE k='rev') FROM json_each(?)").bind(JSON.stringify(changes))
        ]);
        const [rows, top] = await db.batch([
          db.prepare('SELECT k, v FROM records WHERE rev > ? ORDER BY rev, rowid').bind(since),
          db.prepare("SELECT CAST(v AS INTEGER) AS rev FROM config WHERE k='rev'")
        ]);
        return reply({ rev: top.results[0].rev, rows: rows.results, readonly });
      }
      if (path === '/key') return reply({ key: (await vapid(db)).pub });
      const { device, subscription, reminders } = await req.json();
      if (!device) return reply({ error: 'Dispositivo mancante' }, 400);
      if (path === '/sync') {
        await db.prepare('INSERT OR REPLACE INTO devices VALUES (?, ?)').bind(device, JSON.stringify(subscription)).run();
        const list = (reminders || []).slice(0, 300), ids = JSON.stringify(list.map(r => r.id));
        await db.batch([
          db.prepare('DELETE FROM reminders WHERE device=? AND id NOT IN (SELECT value FROM json_each(?))').bind(device, ids),
          db.prepare("INSERT INTO reminders (device, id, at, title, body) SELECT ?, json_extract(value, '$.id'), json_extract(value, '$.at'), substr(json_extract(value, '$.title'), 1, 160), substr(json_extract(value, '$.body'), 1, 200) FROM json_each(?) WHERE true ON CONFLICT(device, id) DO UPDATE SET title=excluded.title, body=excluded.body").bind(device, JSON.stringify(list))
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
