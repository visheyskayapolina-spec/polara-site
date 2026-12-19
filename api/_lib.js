// Shared helpers for Polara's API (files starting with _ are not routes on Vercel).
export const SB = process.env.SUPABASE_URL;
export const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const STRIPE_VERSION = '2026-04-22.dahlia';

export const LIMITS = {
  coach: { free: 20, plus: 300, pro: Infinity },
  parse: { free: 150, plus: 600, pro: 2000 }
};
export const FOUNDING_SPOTS = 200;

export function ready() { return !!(SB && ANON && SERVICE); }

export async function getUser(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  const r = await fetch(SB + '/auth/v1/user', { headers: { apikey: ANON, Authorization: h } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u : null;
}

export async function db(path, opts = {}) {
  const r = await fetch(SB + '/rest/v1/' + path, {
    ...opts,
    headers: { apikey: SERVICE, ...(SERVICE && SERVICE.startsWith('eyJ') ? { Authorization: 'Bearer ' + SERVICE } : {}), 'Content-Type': 'application/json', Prefer: 'return=representation', ...(opts.headers || {}) }
  });
  const t = await r.text();
  if (!r.ok) throw new Error('db ' + r.status + ' ' + t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}

export const monthKey = () => new Date().toISOString().slice(0, 7);

export async function account(user) {
  let rows = await db('accounts?user_id=eq.' + user.id + '&select=*');
  if (!rows.length) rows = await db('accounts?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'return=representation,resolution=merge-duplicates' }, body: JSON.stringify({ user_id: user.id, email: user.email }) });
  let a = rows[0];
  if (a.ai_month !== monthKey()) {
    a = (await db('accounts?user_id=eq.' + user.id, { method: 'PATCH', body: JSON.stringify({ ai_month: monthKey(), ai_used: 0, parse_used: 0 }) }))[0];
  }
  return a;
}

export function effectivePlan(a) {
  if (a.plan === 'pro' || (a.pro_until && new Date(a.pro_until) > new Date())) return 'pro';
  if (a.plan === 'plus') return 'plus';
  return 'free';
}

export async function foundingLeft() {
  const rows = await db('accounts?founding=eq.true&select=user_id');
  return Math.max(0, FOUNDING_SPOTS - rows.length);
}

function flatten(o, p = '', out = []) {
  for (const [k, v] of Object.entries(o)) {
    const key = p ? p + '[' + k + ']' : k;
    if (v !== null && typeof v === 'object') flatten(v, key, out);
    else if (v !== undefined && v !== null) out.push([key, String(v)]);
  }
  return out;
}

export async function stripe(path, params) {
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': STRIPE_VERSION },
    body: new URLSearchParams(flatten(params || {})).toString()
  });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || 'Stripe error');
  return d;
}

export function origin(req) {
  return (process.env.SITE_URL || 'https://' + req.headers.host).replace(/\/$/, '');
}
