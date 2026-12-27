// Launch check: shows whether payments, AI and accounts are set up, without revealing any key.
// Open https://www.thepolarastudio.com/api/health
import { ready, foundingLeft } from './_lib.js';

const PRICES = { founding: 'PRICE_FOUNDING', plus_month: 'PRICE_PLUS_MONTH', plus_year: 'PRICE_PLUS_YEAR', pro_month: 'PRICE_PRO_MONTH', pro_year: 'PRICE_PRO_YEAR' };

async function stripeGet(path) {
  const r = await fetch('https://api.stripe.com/v1/' + path, { headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY } });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || 'Stripe error');
  return d;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.STRIPE_SECRET_KEY || '';
  const out = {
    accounts: ready(),
    ai: !!process.env.ANTHROPIC_API_KEY,
    stripe: { key: key ? (/_live_/.test(key) ? 'live' : /_test_/.test(key) ? 'test' : 'unknown') : 'missing', webhook_secret: !!process.env.STRIPE_WEBHOOK_SECRET, prices: {}, webhook_endpoint: null }
  };
  if (key) {
    for (const [k, env] of Object.entries(PRICES)) {
      const id = process.env[env];
      if (!id) { out.stripe.prices[k] = 'missing'; continue; }
      try {
        const p = await stripeGet('prices/' + encodeURIComponent(id));
        out.stripe.prices[k] = { live: p.livemode, active: p.active, amount: p.unit_amount / 100, currency: p.currency, every: p.recurring ? p.recurring.interval : 'once' };
      } catch (e) { out.stripe.prices[k] = 'error: ' + e.message; }
    }
    try {
      const w = await stripeGet('webhook_endpoints?limit=20');
      const mine = (w.data || []).filter(x => /\/api\/stripe-webhook/.test(x.url));
      out.stripe.webhook_endpoint = mine.length ? mine.map(x => ({ url: x.url, live: x.livemode, status: x.status, events: x.enabled_events })) : 'not found';
    } catch (e) { out.stripe.webhook_endpoint = 'error: ' + e.message; }
  }
  try { if (ready()) out.founding_left = await foundingLeft(); } catch (e) {}
  return res.status(200).json(out);
}
