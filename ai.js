// Polara AI endpoint: the planner sends a prompt, this asks Claude and returns JSON.
// Needs the environment variable ANTHROPIC_API_KEY in Vercel (Settings → Environment Variables).
// Without the key the planner still works, just without AI (it uses its built-in offline parser).

const MODEL = process.env.POLARA_MODEL || 'claude-haiku-5-5';
const hits = new Map(); // simple per-IP limit, best effort

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: 'AI is not set up yet' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0] || 'x';
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (h.length >= 12) return res.status(429).json({ error: 'Too many requests' });
  h.push(now); hits.set(ip, h);

  const prompt = String((req.body && req.body.prompt) || '').slice(0, 9000);
  if (!prompt) return res.status(400).json({ error: 'Empty prompt' });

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
    return res.status(200).json(JSON.parse(m[0]));
  } catch (e) {
    return res.status(502).json({ error: 'AI failed' });
  }
}
