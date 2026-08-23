// Scheduled evaluation for every user with armed tasks (see vercel.json). On Vercel Pro set the schedule to "* * * * *".
import { json } from '../_lib/auth.js';
import { tick } from '../_lib/engine.js';
export default async function handler(req, res) {
  if (process.env.CRON_SECRET && (req.headers.authorization || '') !== `Bearer ${process.env.CRON_SECRET}`) return json(res, 401, { error: 'unauthorized' });
  try { const r = await tick(); json(res, 200, { ok: true, fresh: r.fresh.length, users: r.results.length, status: r.status }); }
  catch (e) { json(res, 500, { error: String(e.message || e) }); }
}
