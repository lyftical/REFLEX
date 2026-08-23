// The client polls this while the app is open. It pulls fresh events from every source,
// evaluates this user's armed tasks on the server, and returns the updated state.
import { json, requireUser } from '../_lib/auth.js';
import { tick } from '../_lib/engine.js';
export default async function handler(req, res) {
  const userId = await requireUser(req, res); if (!userId) return;
  try {
    const r = await tick({ userId });
    const mine = r.results[0];
    json(res, 200, { state: mine.state, feed: mine.feed, fresh: r.fresh.length, status: r.status, prices: r.prices, ts: Date.now() });
  } catch (e) { json(res, 500, { error: String(e.message || e) }); }
}
