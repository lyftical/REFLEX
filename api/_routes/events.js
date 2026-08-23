// Public: the most recent normalized events across all sources (+ per-source health). Used by the landing monitor.
import { json } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
import { collect } from '../_lib/sources.js';
export default async function handler(req, res) {
  try {
    const c = await collect([]); await db.events.add(c.events);
    const since = +req.query.since || 0;
    json(res, 200, { events: await db.events.recent(Math.min(+req.query.limit || 40, 100), since), status: c.status, prices: c.prices, ts: Date.now() });
  } catch (e) { json(res, 500, { error: String(e.message || e) }); }
}
