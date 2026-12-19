// Opens the Stripe customer portal (cancel, change card, invoices).
import { ready, getUser, account, stripe, origin } from './_lib.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!ready() || !process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Payments are not set up yet' });
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in' });
  try {
    const a = await account(user);
    if (!a.stripe_customer) return res.status(404).json({ error: 'No payments yet' });
    const path = /^\/[a-z0-9-]{1,40}$/.test((req.body && req.body.path) || '') ? req.body.path : '/app';
    const p = await stripe('billing_portal/sessions', { customer: a.stripe_customer, return_url: origin(req) + path });
    return res.status(200).json({ url: p.url });
  } catch (e) { return res.status(502).json({ error: 'Could not open billing: ' + e.message }); }
}
