import { ready, getUser, account, effectivePlan, foundingLeft, LIMITS, TOKENS } from './_lib.js';
export default async function handler(req, res) {
  if (!ready()) return res.status(503).json({ error: 'Accounts are not set up yet' });
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in' });
  try {
    const a = await account(user), plan = effectivePlan(a);
    return res.status(200).json({
      email: user.email, plan, founding: a.founding, pro_until: a.pro_until,
      ai_used: a.ai_used, ai_limit: LIMITS.coach[plan] === Infinity ? null : LIMITS.coach[plan],
      tokens_used: a.tokens_used || 0, tokens_limit: TOKENS[plan],
      has_billing: !!a.stripe_customer, founding_left: await foundingLeft()
    });
  } catch (e) { return res.status(500).json({ error: 'Could not load your account' }); }
}
