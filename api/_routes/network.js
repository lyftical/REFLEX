// Public: anonymised view of every live agent for the network graph.
import { json } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
import { collect, SOURCE_IDS } from '../_lib/sources.js';
import { createHash } from 'node:crypto';
const anon = id => createHash('sha1').update(id).digest('hex').slice(0, 6);
export default async function handler(req, res) {
  try {
    const users = await db.states.allWithArmed(); const c = await collect([]);
    const agents = []; const now = Date.now();
    for (const u of users) for (const t of u.data.tasks) {
      if (t.state !== 'armed') continue;
      const act = u.data.activity.filter(a => a.taskId === t.id);
      agents.push({ id: anon(u.userId + t.id), owner: anon(u.userId), name: t.spec.name, asset: t.spec.then.asset, action: t.spec.then.type, mode: t.mode, venue: t.venue || 'auto', sources: [...new Set(t.spec.when.triggers.map(x => x.source))], combine: t.spec.when.combine, within: t.spec.when.within, fills: t.fills || 0, lastFire: t.lastFire || null, evaluations: act.length, created: t.created || null, age: t.created ? now - t.created : null });
    }
    const recent = await db.events.recent(60);
    json(res, 200, { sources: SOURCE_IDS.map(id => ({ id, ...(c.status.find(s => s.source === id) || {}), events: recent.filter(e => e.source === id).length })), agents, events: recent.slice(0, 30).map(e => ({ id: e.id, ts: e.ts, source: e.source, entity: e.entity, summary: e.summary })), ts: now });
  } catch (e) { json(res, 500, { error: String(e.message || e) }); }
}
