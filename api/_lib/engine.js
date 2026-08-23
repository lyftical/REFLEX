// The agent. Runs on every /api/tick (client poll), /api/cron and /api/ingest.
// Evaluation is identical to the browser simulator so a task behaves the same in both.
import { db } from './db.js';
import { collect, prices } from './sources.js';
import { enrich } from './score.js';

const uid = p => p + '_' + Math.random().toString(36).slice(2, 10);
const fmtUsd = n => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const fmtPx = n => n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n >= 1 ? n.toFixed(2) : n.toFixed(4);
const fmtQty = (n, s) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : n >= 1 ? n.toFixed(3) : n.toFixed(5)) + ' ' + s;
const durMs = s => { const m = String(s || '').match(/^(\d+)\s*(m|h|d)$/); return m ? +m[1] * { m: 6e4, h: 36e5, d: 864e5 }[m[2]] : 0; };
const price = a => prices[a] || 1;

export function emptyState() { return { tasks: [], activity: [], positions: [], feed: [], settings: { dailyLoss: 500, maxTaskSize: 10000 }, cursor: 0 }; }

function matchTrigger(ev, tr) {
  const srcOk = ev.source === tr.source || (tr.source === 'x' && ev.source === 'truth_social') || (tr.source === 'news' && ev.source === 'filings') || (tr.source === 'filings' && ev.source === 'news');
  if (!srcOk) return { hit: false, why: null };
  if (tr.account && tr.account !== '@account' && (ev.account || '').toLowerCase().replace('@', '') !== tr.account.toLowerCase().replace('@', '')) return { hit: false, why: null };
  if (tr.about && tr.about !== '$TOKEN' && ev.entity !== tr.about) return { hit: false, why: null };
  if ((ev.confidence ?? 0) < .6) return { hit: false, why: `confidence ${(ev.confidence ?? 0).toFixed(2)} below threshold` };
  if (ev.novelty === 'repeat') return { hit: false, why: 'novelty repeat · ignored' };
  if (tr.source === 'market') { if (ev.metric && tr.metric && ev.metric !== tr.metric) return { hit: false, why: null }; const want = parseFloat(tr.change) || 0; const ch = ev.change || 0; const ok = want >= 0 ? ch >= want : ch <= want; return ok ? { hit: true, why: `${ev.metric} ${ch > 0 ? '+' : ''}${ch.toFixed(1)}% ≥ ${tr.change}` } : { hit: false, why: `${ev.metric} ${ch > 0 ? '+' : ''}${ch.toFixed(1)}% · below ${tr.change}` }; }
  if (tr.source === 'onchain') { if (tr.chain && ev.chain && tr.chain !== ev.chain) return { hit: false, why: null }; if (tr.min_usd && (ev.usd || 0) < tr.min_usd) return { hit: false, why: `${fmtUsd(ev.usd || 0)} below min ${fmtUsd(tr.min_usd)}` }; if (tr.event && ev.event_type && tr.event !== ev.event_type) return { hit: false, why: `${ev.event_type} · not a ${tr.event}` }; return { hit: true, why: `${ev.event_type || 'event'} ${fmtUsd(ev.usd || 0)}` }; }
  if (tr.event === 'corporate_purchase' && ev.event_type !== 'corporate_purchase') return { hit: false, why: `${ev.event_type} · not a confirmed purchase` };
  if (tr.event === 'breaking' && ev.event_type === 'speculation') return { hit: false, why: 'speculation · not breaking' };
  if (tr.source === 'news' && (ev.tier || 1) > (tr.min_tier || 2)) return { hit: false, why: `source tier ${ev.tier} · below min_tier` };
  const s = ev.sentiment ?? 0; const f = `${s >= 0 ? '+' : '−'}${Math.abs(s).toFixed(2)}`;
  if (tr.sentiment === 'positive' && s < .35) return { hit: false, why: `sentiment ${f} · below positive threshold` };
  if (tr.sentiment === 'negative' && s > -.35) return { hit: false, why: `sentiment ${f} · not negative enough` };
  return { hit: true, why: `sentiment ${f} · ${ev.novelty || 'new'}` };
}

function evaluate(state, ev) {
  const out = []; const now = Date.now();
  for (const task of state.tasks) {
    if (task.state !== 'armed') continue;
    const w = task.spec.when; const win = durMs(w.within) || 3e5; task.hits = (task.hits || []).filter(h => now - h.ts < win);
    let touched = false, hitNow = false, why = null;
    w.triggers.forEach((tr, i) => { const r = matchTrigger(ev, tr); if (r.why) touched = true; if (r.hit) { hitNow = true; why = r.why; task.hits = task.hits.filter(h => h.i !== i); task.hits.push({ i, ts: now, why: r.why }); } else if (r.why && !why) why = r.why; });
    if (!touched) continue;
    const satisfied = w.combine === 'any' ? hitNow : w.triggers.every((_, i) => task.hits.some(h => h.i === i));
    const signals = task.hits.length;
    if (!satisfied) { out.push({ task, fired: false, why: hitNow ? `${signals}/${w.triggers.length} conditions met · waiting` : why }); continue; }
    const cd = durMs(task.spec.limits?.cooldown); if (task.lastFill && now - task.lastFill < cd) { out.push({ task, fired: false, why: 'conditions met · in cooldown' }); continue; }
    const day = new Date().toDateString(); const fillsToday = state.activity.filter(a => a.fill && a.taskId === task.id && new Date(a.ts).toDateString() === day).length;
    if (fillsToday >= (task.spec.limits?.fills_per_day || 1)) { out.push({ task, fired: false, why: 'conditions met · daily fill limit reached' }); continue; }
    out.push({ task, fired: true, why, mult: task.spec.then.scale_by_signals ? Math.max(1, signals) : 1 }); task.hits = [];
  }
  return out;
}

function record(state, task, ev, why, decision, fill, meta) {
  state.activity.unshift({ id: uid('act'), ts: Date.now(), taskId: task.id, task: task.spec.name, event: `${ev.source} · ${ev.account || ''} · ${ev.summary}`, eventId: ev.id, decision: why || '', fill: fill ? decision : null, skipped: fill ? null : (decision === why ? 'skipped' : decision), lat: meta?.lat || null, meta: meta || null });
  state.activity = state.activity.slice(0, 300);
}

function execute(state, task, ev, mult, why, t0) {
  const th = task.spec.then; const asset = th.asset === '$TOKEN' ? (ev.entity || 'BTC') : th.asset;
  let usd = th.size.kind === 'usd' ? th.size.value : th.size.kind === 'pct' ? 25000 * th.size.value / 100 : th.size.value * price(asset);
  usd = Math.min(usd * mult, state.settings?.maxTaskSize || 1e9);
  const mid = ev.price && ev.entity === asset ? ev.price : price(asset);
  const slip = Math.min(0.004, 0.0004 + usd / 2e7) * (Math.random() * .8 + .6);
  let type = th.type; const pos = state.positions.find(p => p.asset === asset);
  if (type === 'sell' && !pos) type = th.alt || 'sell';
  if ((type === 'sell' || type === 'close') && !pos) return record(state, task, ev, why, `no ${asset} position to ${type}`, false);
  const maxSlip = (task.spec.limits?.max_slippage || .5) / 100; if (slip > maxSlip) return record(state, task, ev, why, `quoted slippage ${(slip * 100).toFixed(2)}% > max ${(maxSlip * 100).toFixed(2)}% · skipped`, false);
  const px = mid * (1 + (type === 'buy' || type === 'long' ? slip : -slip)); const chain = type === 'short' || task.venue === 'hyperliquid' ? 'hl' : task.venue === 'jupiter' || (task.venue === 'auto' && ['SOL', 'JUP', 'DOGE', 'BONK'].includes(asset)) ? 'sol' : task.venue === 'auto' ? 'base' : 'eth'; const LAT = { sol: [22, 39], hl: [61, 97], bsc: [320, 520], base: [700, 1250], eth: [4200, 8600] }[chain]; const lat = Math.min(Date.now() - t0, 15) + Math.round(LAT[0] + Math.random() * (LAT[1] - LAT[0]));
  if (task.mode === 'live') return record(state, task, ev, why, `${type.toUpperCase()} ${asset} ${fmtUsd(usd)} · would execute from wallet ${task.walletId || 'default'} · execution adapter not configured`, false, { lat, wouldExecute: true });
  let qty, side;
  if (type === 'buy' || type === 'long') { qty = usd / px; side = 'long'; const p = pos && pos.side === 'long' ? pos : null; if (p) { p.entry = (p.entry * p.qty + px * qty) / (p.qty + qty); p.qty += qty; } else state.positions.push({ id: uid('pos'), asset, side, qty, entry: px, venue: task.venue || 'auto', taskId: task.id }); }
  else if (type === 'short') { qty = usd / px; side = 'short'; state.positions.push({ id: uid('pos'), asset, side, qty, entry: px, venue: 'hyperliquid', taskId: task.id }); }
  else { qty = type === 'close' ? pos.qty : Math.min(pos.qty, th.size.kind === 'pct' ? pos.qty * th.size.value / 100 : usd / px); side = 'close'; pos.qty -= qty; if (pos.qty <= 1e-9) state.positions = state.positions.filter(p => p !== pos); }
  task.lastFill = Date.now(); task.fills = (task.fills || 0) + 1; task.lastFire = Date.now();
  const fill = `${type.toUpperCase()} ${fmtQty(qty, asset)} @ ${fmtPx(px)}${mult > 1 ? ` · ×${mult} signals` : ''}`;
  record(state, task, ev, why, fill, true, { type, asset, qty, price: px, usd, slip, venue: task.venue, lat });
}

export function processEvents(state, events) {
  const t0 = Date.now(); const feed = [];
  for (const ev of events) {
    const results = evaluate(state, ev); const fired = results.filter(r => r.fired);
    fired.forEach(r => execute(state, r.task, ev, r.mult, r.why, t0));
    results.filter(r => !r.fired && /conditions met|waiting/.test(r.why)).forEach(r => record(state, r.task, ev, r.why, r.why, false));
    const armed = state.tasks.some(t => t.state === 'armed');
    const outcome = fired.length ? { kind: 'fired', tasks: fired.map(r => r.task.spec.name) } : results.length ? { kind: 'no_action', why: results[0].why } : { kind: 'no_action', why: armed ? 'no armed task matches' : 'no armed tasks' };
    feed.unshift({ id: ev.id, ts: ev.ts, source: ev.source, account: ev.account, entity: ev.entity, summary: ev.summary, sentiment: ev.sentiment, url: ev.url, outcome });
  }
  state.feed = [...feed, ...(state.feed || [])].slice(0, 60);
  return feed;
}

/* Pull fresh events from every source, store the new ones, evaluate them for one user or for everyone. */
export async function tick({ userId = null } = {}) {
  const targets = userId ? [{ userId, data: (await db.states.get(userId)) || emptyState() }] : await db.states.allWithArmed();
  const accounts = targets.flatMap(t => t.data.tasks.filter(x => x.state === 'armed').flatMap(x => x.spec.when.triggers.map(tr => tr.account).filter(a => a && a !== '@account')));
  const collected = await collect(accounts);
  const known = await db.events.exists(collected.events.map(e => e.id));
  let fresh = collected.events.filter(e => !known.has(e.id));
  fresh = await enrich(fresh);
  await db.events.add(fresh);
  const results = [];
  for (const t of targets) {
    const state = t.data; const before = JSON.stringify(state);
    const feed = processEvents(state, fresh); state.cursor = Date.now();
    if (feed.length || before !== JSON.stringify(state)) await db.states.set(t.userId, state);
    results.push({ userId: t.userId, state, feed });
  }
  return { fresh, status: collected.status, prices: collected.prices, results };
}
