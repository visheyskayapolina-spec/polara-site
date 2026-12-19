import { SB, ANON, ready } from './_lib.js';
export default function handler(req, res) {
  if (!ready()) return res.status(503).json({ error: 'Accounts are not set up yet' });
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).json({ url: SB, anon: ANON });
}
