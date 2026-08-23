// Push events from your own scrapers or providers (Truth Social, Telegram, private feeds).
// POST { "events": [{ "source": "truth_social", "account": "@realDonaldTrump", "text": "...", "url": "...", "ts": 1710000000000 }] }
// Header: Authorization: Bearer <INGEST_SECRET>
import { json, readBody } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
import { score, enrich } from '../_lib/score.js';
import { entityOf } from '../_lib/sources.js';
import { processEvents } from '../_lib/engine.js';
import { createHash } from 'node:crypto';
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const secret = process.env.INGEST_SECRET; if (!secret) return json(res, 501, { error: 'set INGEST_SECRET to enable ingest' });
  if ((req.headers.authorization || '') !== `Bearer ${secret}`) return json(res, 401, { error: 'bad secret' });
  const list = (readBody(req).events || []).slice(0, 50).filter(e => e && e.source && (e.text || e.summary)).map(e => {
    const text = e.text || e.summary; const id = `${e.source}:${createHash('sha1').update(e.id || (e.account + text)).digest('hex').slice(0, 16)}`;
    return { id, ts: +e.ts || Date.now(), source: e.source, account: e.account || null, entity: e.entity || entityOf(text), summary: (e.summary || text).slice(0, 140), text, url: e.url, tier: e.tier || 1, ...score(text, e.source), ...(e.sentiment != null ? { sentiment: +e.sentiment } : {}), ...(e.event_type ? { event_type: e.event_type } : {}) };
  });
  const known = await db.events.exists(list.map(e => e.id)); let fresh = list.filter(e => !known.has(e.id));
  fresh = await enrich(fresh); await db.events.add(fresh);
  let evaluated = 0;
  for (const u of await db.states.allWithArmed()) { const feed = processEvents(u.data, fresh); if (feed.length) { await db.states.set(u.userId, u.data); evaluated++; } }
  json(res, 200, { accepted: fresh.length, duplicates: list.length - fresh.length, usersEvaluated: evaluated });
}
