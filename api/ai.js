// Polara AI: the planner sends a prompt, this asks Claude and returns JSON.
// Needs ANTHROPIC_API_KEY. Limits per plan are counted on the server.
import { ready, getUser, account, effectivePlan, db, LIMITS } from './_lib.js';

const MODEL = process.env.POLARA_MODEL || 'claude-haiku-5-5';
const hits = new Map();

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || !ready()) return res.status(503).json({ error: 'AI is not set up yet' });
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in' });

  const now = Date.now(), h = (hits.get(user.id) || []).filter(t => now - t < 60000);
  if (h.length >= 10) return res.status(429).json({ error: 'Too many requests' });
  h.push(now); hits.set(user.id, h);

  const prompt = String((req.body && req.body.prompt) || '').slice(0, 9000);
  const kind = req.body && req.body.kind === 'parse' ? 'parse' : 'coach';
  if (!prompt) return res.status(400).json({ error: 'Empty prompt' });

  let a, plan;
  try { a = await account(user); plan = effectivePlan(a); } catch (e) { return res.status(500).json({ error: 'Account error' }); }
  const col = kind === 'parse' ? 'parse_used' : 'ai_used', used = a[col] || 0, limit = LIMITS[kind][plan];
  if (used >= limit) return res.status(402).json({ error: 'limit', used, limit, plan });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 800, messages: [{ role: 'user', content: prompt + '\n\nAnswer with the JSON object only, no other text.' }] })
    });
    if (r.status === 429) return res.status(429).json({ error: 'Busy' });
    if (!r.ok) return res.status(502).json({ error: 'AI error ' + r.status });
    const data = await r.json();
    const text = (data.content || []).map(b => b.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return res.status(502).json({ error: 'No JSON' });
    const out = JSON.parse(m[0]);
    await db('accounts?user_id=eq.' + user.id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ [col]: used + 1 }) });
    res.setHeader('X-AI-Used', String(used + 1));
    if (limit !== Infinity) res.setHeader('X-AI-Limit', String(limit));
    return res.status(200).json(out);
  } catch (e) {
    return res.status(502).json({ error: 'AI failed' });
  }
}
