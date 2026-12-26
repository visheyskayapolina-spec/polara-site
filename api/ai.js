// Polara AI: the planner sends a prompt, this asks Claude and returns JSON.
// Needs ANTHROPIC_API_KEY. Limits per plan are counted on the server.
import { ready, getUser, account, effectivePlan, db, LIMITS, TOKENS, MAX_OUT } from './_lib.js';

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
  if (used >= limit) return res.status(402).json({ error: 'limit', reason: 'messages', used, limit, plan });
  const tUsed = a.tokens_used || 0, tLimit = TOKENS[plan], tLeft = tLimit - tUsed;
  if (tLeft <= 0) return res.status(402).json({ error: 'limit', reason: 'tokens', used: tUsed, limit: tLimit, plan });
  // Keep the prompt inside what is left this month (about 4 characters per token).
  if (prompt.length / 4 + 100 > tLeft) return res.status(402).json({ error: 'limit', reason: 'tokens', used: tUsed, limit: tLimit, plan });
  const maxOut = Math.max(100, Math.min(MAX_OUT[plan], tLeft));

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: maxOut, messages: [{ role: 'user', content: prompt + '\n\nAnswer with the JSON object only, no other text.' }] })
    });
    if (r.status === 429) return res.status(429).json({ error: 'Busy' });
    if (!r.ok) return res.status(502).json({ error: 'AI error ' + r.status });
    const data = await r.json();
    const text = (data.content || []).map(b => b.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return res.status(502).json({ error: 'No JSON' });
    const u = data.usage || {};
    const spent = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) || Math.ceil((prompt.length + text.length) / 4);
    const upd = { [col]: used + 1 }, pm = { method: 'PATCH', headers: { Prefer: 'return=minimal' } };
    try { await db('accounts?user_id=eq.' + user.id, { ...pm, body: JSON.stringify({ ...upd, tokens_used: tUsed + spent }) }); }
    catch (e) { await db('accounts?user_id=eq.' + user.id, { ...pm, body: JSON.stringify(upd) }); } // tokens_used column not added yet
    let out; try { out = JSON.parse(m[0]); } catch (e) { return res.status(502).json({ error: 'Bad JSON' }); }
    res.setHeader('X-AI-Used', String(used + 1));
    res.setHeader('X-AI-Tokens-Used', String(tUsed + spent));
    res.setHeader('X-AI-Tokens-Limit', String(tLimit));
    if (limit !== Infinity) res.setHeader('X-AI-Limit', String(limit));
    return res.status(200).json(out);
  } catch (e) {
    return res.status(502).json({ error: 'AI failed' });
  }
}
