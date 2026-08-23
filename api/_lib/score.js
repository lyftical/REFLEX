// Context scoring. The heuristic runs always; when ANTHROPIC_API_KEY is set, `enrich()` re-scores
// text events with a model (stance, entity, novelty, credibility) in one batched call.
const POS = ['bullish', 'surge', 'soar', 'record', 'rally', 'gain', 'adopt', 'approve', 'approval', 'launch', 'partnership', 'buy', 'bought', 'purchase', 'accumulate', 'upgrade', 'growth', 'inflow', 'all-time high', 'ath', 'love', 'great', 'huge', 'win'];
const NEG = ['bearish', 'crash', 'plunge', 'dump', 'hack', 'exploit', 'halt', 'halts', 'lawsuit', 'sue', 'ban', 'bans', 'fraud', 'scam', 'outflow', 'liquidation', 'liquidated', 'decline', 'drop', 'fall', 'fell', 'selloff', 'sell-off', 'delay', 'reject', 'rejected', 'zero', 'collapse', 'bankrupt', 'warning', 'risk'];
const SPEC = /\b(expect|expects|expected|could|may|might|rumou?r|reportedly|sources say|analysts?|speculat|plans? to|considering)\b/i;
const BREAK = /\b(breaking|just in|halts?|suspend|hack|exploit|lawsuit|charged|arrest|outage|emergency)\b/i;
const PURCHASE = /\b(purchased?|acquired?|bought|adds?|added|holdings? now)\b.{0,40}\b(bitcoin|btc)\b|\b(bitcoin|btc)\b.{0,40}\b(purchase|treasury|acquisition)\b/i;

export function score(text, source) {
  const t = (text || '').toLowerCase(); let s = 0, n = 0;
  for (const w of POS) if (t.includes(w)) { s += 1; n++; }
  for (const w of NEG) if (t.includes(w)) { s -= 1; n++; }
  const sentiment = n ? Math.max(-1, Math.min(1, s / Math.sqrt(n) * .6)) : 0;
  let event_type = 'statement';
  if (PURCHASE.test(t) && !SPEC.test(t)) event_type = 'corporate_purchase';
  else if (SPEC.test(t)) event_type = 'speculation';
  else if (BREAK.test(t)) event_type = 'breaking';
  const confidence = event_type === 'speculation' ? .45 : source === 'x' ? .72 : .78;
  return { sentiment: +sentiment.toFixed(2), confidence, event_type, novelty: 'new' };
}

export async function enrich(events) {
  const key = process.env.ANTHROPIC_API_KEY; const text = events.filter(e => e.text && ['x', 'news', 'truth_social', 'telegram'].includes(e.source)).slice(0, 20);
  if (!key || !text.length) return events;
  try {
    const prompt = `Score each item for crypto trading relevance. Return ONLY a JSON array, same order, objects: {"entity": "BTC|ETH|SOL|DOGE|XRP|BNB|null", "sentiment": -1..1 (author's stance toward the entity), "event_type": "statement|breaking|corporate_purchase|speculation|market|odds", "confidence": 0..1 (how credible and unambiguous), "novelty": "new|repeat"}.\n\n` + text.map((e, i) => `${i + 1}. [${e.source} ${e.account}] ${e.text.slice(0, 400)}`).join('\n');
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 1500, messages: [{ role: 'user', content: prompt }] }) });
    const j = await r.json(); const raw = (j.content || []).map(c => c.text || '').join('').replace(/```json|```/g, '').trim();
    const arr = JSON.parse(raw); if (!Array.isArray(arr)) return events;
    arr.forEach((o, i) => { const e = text[i]; if (!e || !o) return; if (o.entity && o.entity !== 'null') e.entity = o.entity; if (typeof o.sentiment === 'number') e.sentiment = o.sentiment; if (o.event_type) e.event_type = o.event_type; if (typeof o.confidence === 'number') e.confidence = o.confidence; if (o.novelty) e.novelty = o.novelty; e.scored_by = 'model'; });
  } catch { }
  return events;
}
