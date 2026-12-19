// Starts a Stripe Checkout (Managed Payments) for the signed-in user.
import { ready, getUser, account, effectivePlan, foundingLeft, stripe, origin } from './_lib.js';

const PRICES = {
  founding: 'PRICE_FOUNDING', plus_month: 'PRICE_PLUS_MONTH', plus_year: 'PRICE_PLUS_YEAR',
  pro_month: 'PRICE_PRO_MONTH', pro_year: 'PRICE_PRO_YEAR'
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!ready() || !process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Payments are not set up yet' });
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in' });
  const kind = String((req.body && req.body.kind) || '');
  const price = PRICES[kind] && process.env[PRICES[kind]];
  if (!price) return res.status(400).json({ error: 'Unknown plan' });
  const path = /^\/[a-z0-9-]{1,40}$/.test((req.body && req.body.path) || '') ? req.body.path : '/app';
  const base = origin(req) + path;
  try {
    const a = await account(user);
    if (kind === 'founding') {
      if (a.founding) return res.status(409).json({ error: 'You are already a founding member' });
      if ((await foundingLeft()) <= 0) return res.status(409).json({ error: 'All founding spots are taken' });
    } else if (a.plan === 'plus' || a.plan === 'pro') {
      if (a.stripe_customer) {
        const p = await stripe('billing_portal/sessions', { customer: a.stripe_customer, return_url: base });
        return res.status(200).json({ url: p.url });
      }
    }
    const sub = kind !== 'founding';
    const params = {
      mode: sub ? 'subscription' : 'payment',
      line_items: [{ price, quantity: 1 }],
      success_url: base + '?paid=' + kind,
      cancel_url: base + '?canceled=1',
      client_reference_id: user.id,
      metadata: { user_id: user.id, kind },
      managed_payments: { enabled: true }
    };
    if (a.stripe_customer) params.customer = a.stripe_customer; else params.customer_email = user.email;
    if (sub) params.subscription_data = { metadata: { user_id: user.id, kind } };
    const s = await stripe('checkout/sessions', params);
    return res.status(200).json({ url: s.url });
  } catch (e) {
    return res.status(502).json({ error: 'Could not start the payment: ' + e.message });
  }
}
