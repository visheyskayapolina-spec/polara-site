// Stripe tells us about payments here. Set STRIPE_WEBHOOK_SECRET in Vercel.
import crypto from 'node:crypto';
import { db } from './_lib.js';

export const config = { api: { bodyParser: false } };

async function rawBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString('utf8');
}

function verify(body, header, secret) {
  const parts = Object.fromEntries(String(header || '').split(',').map(p => p.split('=')).filter(p => p.length === 2).map(([k, v]) => [k, v]));
  const sigs = String(header || '').split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  if (!parts.t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return false;
  const expected = crypto.createHmac('sha256', secret).update(parts.t + '.' + body).digest('hex');
  return sigs.some(s => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

async function upsert(userId, fields) {
  await db('accounts?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=merge-duplicates' }, body: JSON.stringify({ user_id: userId, ...fields }) });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).end();
  const body = await rawBody(req);
  if (!verify(body, req.headers['stripe-signature'], secret)) return res.status(400).send('Bad signature');
  const ev = JSON.parse(body), o = ev.data && ev.data.object;
  try {
    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
      const uid = (o.metadata && o.metadata.user_id) || o.client_reference_id, kind = o.metadata && o.metadata.kind;
      // A bank payment can still be pending here; Stripe then sends async_payment_succeeded later.
      if (o.payment_status && o.payment_status !== 'paid' && o.payment_status !== 'no_payment_required') return res.status(200).json({ received: true, pending: true });
      if (uid && kind === 'founding') {
        const rows = await db('accounts?user_id=eq.' + uid + '&select=pro_until,founding');
        // Stripe can send the same event twice: give the founding year only once.
        if (rows[0] && rows[0].founding) return res.status(200).json({ received: true, duplicate: true });
        const from = rows[0] && rows[0].pro_until && new Date(rows[0].pro_until) > new Date() ? new Date(rows[0].pro_until) : new Date();
        from.setFullYear(from.getFullYear() + 1);
        await upsert(uid, { founding: true, pro_until: from.toISOString(), ...(o.customer ? { stripe_customer: o.customer } : {}) });
      } else if (uid && kind) {
        await upsert(uid, { plan: kind.startsWith('pro') ? 'pro' : 'plus', stripe_customer: o.customer, stripe_subscription: o.subscription });
      }
    } else if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
      let uid = o.metadata && o.metadata.user_id;
      if (!uid) { const rows = await db('accounts?stripe_subscription=eq.' + o.id + '&select=user_id'); uid = rows[0] && rows[0].user_id; }
      if (uid) {
        const live = ev.type === 'customer.subscription.updated' && ['active', 'trialing', 'past_due'].includes(o.status);
        const kind = (o.metadata && o.metadata.kind) || '';
        await upsert(uid, { plan: live ? (kind.startsWith('pro') ? 'pro' : 'plus') : 'free', stripe_subscription: o.id, ...(o.customer ? { stripe_customer: o.customer } : {}) });
      }
    }
    return res.status(200).json({ received: true });
  } catch (e) {
    return res.status(500).send('Webhook handling failed');
  }
}
