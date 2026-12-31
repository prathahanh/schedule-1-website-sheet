import { createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from 'redis';

const COLS = ['members', 'clients', 'tasks', 'stock', 'ledger', 'recipes', 'radio', 'meta'];
const env = (...names) => process.env[Object.keys(process.env).find(k => names.some(n => k === n || k.endsWith('_' + n)))];
const URL_ = env('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL');
const TOKEN = env('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN');

const digest = s => createHash('sha256').update(String(s)).digest();

let client;
function connected() {
  if (!client) {
    const next = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 5000, reconnectStrategy: false } });
    next.on('error', e => { console.error(e); client = undefined; });
    client = next.connect().then(() => next).catch(e => { client = undefined; throw e; });
  }
  return client;
}

async function redis(commands) {
  if (process.env.REDIS_URL) {
    const db = await connected();
    return Promise.all(commands.map(c => db.sendCommand(c.map(String))));
  }
  const r = await fetch(`${URL_}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(commands) });
  if (!r.ok) throw new Error('redis ' + r.status);
  const out = await r.json();
  const failed = out.find(x => x.error);
  if (failed) throw new Error(failed.error);
  return out.map(x => x.result);
}

const toObject = flat => {
  const out = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]] = JSON.parse(flat[i + 1]);
  return out;
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.SITE_CODE) return res.status(500).json({ error: 'SITE_CODE manquant' });
  if (!timingSafeEqual(digest(req.headers['x-code'] || ''), digest(process.env.SITE_CODE))) {
    await new Promise(r => setTimeout(r, 600));
    return res.status(401).json({ error: 'code' });
  }
  if (!process.env.REDIS_URL && (!URL_ || !TOKEN)) return res.status(503).json({ error: 'no-storage' });
  try {
    if (req.method === 'GET') {
      const [v] = await redis([['GET', 'pdq:v']]);
      const version = String(v || 0);
      if (req.query.v === version) return res.json({ v: version, same: true });
      const all = await redis(COLS.map(c => ['HGETALL', 'pdq:' + c]));
      return res.json({ v: version, data: Object.fromEntries(COLS.map((c, i) => [c, toObject(all[i])])) });
    }
    if (req.method === 'POST') {
      const { col, id, value } = req.body || {};
      const text = value === null ? '' : JSON.stringify(value);
      if (!COLS.includes(col) || !/^[\w.~:@+-]{1,80}$/.test(id) || (value !== null && (typeof value !== 'object' || text.length > 200000))) return res.status(400).json({ error: 'requête invalide' });
      await redis([value === null ? ['HDEL', 'pdq:' + col, id] : ['HSET', 'pdq:' + col, id, text], ['INCR', 'pdq:v']]);
      return res.json({ ok: true });
    }
    return res.status(405).json({ error: 'méthode' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'stockage' });
  }
}
