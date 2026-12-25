// Polara waitlist: saves emails in Upstash Redis (Vercel → Storage → Upstash for Redis, connect to this project).
// GET /api/waitlist              → { count }
// GET /api/waitlist?key=ADMIN    → CSV of everyone (set WAITLIST_ADMIN_KEY in Vercel env vars)
// POST /api/waitlist {email, ig, src, consent} → { position }

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const d = await r.json();
  if (d.error) throw new Error(d.error);
  return d.result;
}

export default async function handler(req, res) {
  if (!URL_ || !TOKEN) return res.status(503).json({ error: 'Storage is not connected yet' });
  try {
    if (req.method === 'GET') {
      const admin = process.env.WAITLIST_ADMIN_KEY;
      if (admin && req.query.key === admin) {
        const emails = await redis(['ZRANGE', 'waitlist', 0, -1]);
        const flat = (await redis(['HGETALL', 'waitlist:info'])) || [];
        const info = {};
        for (let j = 0; j + 1 < flat.length; j += 2) info[flat[j]] = flat[j + 1];
        const rows = ['position,email,instagram,source,joined_at'];
        for (let i = 0; i < emails.length; i++) {
          let x = {}; try { x = info[emails[i]] ? JSON.parse(info[emails[i]]) : {}; } catch (e) {}
          rows.push([i + 1, emails[i], x.ig || '', x.src || '', x.at || ''].map(v => '"' + String(v).replace(/"/g, '""') + '"').join(','));
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="polara-waitlist.csv"');
        return res.status(200).send(rows.join('\n'));
      }
      return res.status(200).json({ count: await redis(['ZCARD', 'waitlist']) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase().slice(0, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Invalid email' });
    if (b.consent !== true) return res.status(400).json({ error: 'Consent needed' });
    const ig = String(b.ig || '').trim().replace(/^@/, '').slice(0, 60);
    const src = String(b.src || '').slice(0, 40);
    await redis(['ZADD', 'waitlist', 'NX', Date.now(), email]);
    const existing = await redis(['HGET', 'waitlist:info', email]);
    if (!existing) await redis(['HSET', 'waitlist:info', email, JSON.stringify({ ig, src, at: new Date().toISOString(), consent: true })]);
    const rank = await redis(['ZRANK', 'waitlist', email]);
    return res.status(200).json({ position: (rank || 0) + 1 });
  } catch (e) {
    return res.status(500).json({ error: 'Could not save' });
  }
}
