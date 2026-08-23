// Source adapters. Each returns { events: [...], status: { source, ok, latency, note } }.
// Events share one shape so tasks can combine them:
// { id, ts, source, account, entity, summary, text, url, sentiment, confidence, event_type, novelty, tier, metric, change, window, chain, usd }
import { createHash } from 'node:crypto';
import { score } from './score.js';

const UA = 'Reflex/1.0 (+https://reflex.trade; ops@reflex.trade)';
const h = s => createHash('sha1').update(s).digest('hex').slice(0, 16);
const ASSET_WORDS = [['BTC', /\b(bitcoin|btc)\b/i], ['ETH', /\b(ethereum|ether|eth)\b/i], ['SOL', /\b(solana|sol)\b/i], ['DOGE', /\b(dogecoin|doge)\b/i], ['XRP', /\b(xrp|ripple)\b/i], ['BNB', /\bbnb\b/i]];
export function entityOf(text) { for (const [a, re] of ASSET_WORDS) if (re.test(text)) return a; return null; }

async function get(url, opts = {}, ms = 6000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { ...opts, signal: c.signal, headers: { 'User-Agent': UA, Accept: 'application/json, text/xml, */*', ...(opts.headers || {}) } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; }
  finally { clearTimeout(t); }
}
function timed(source, fn) {
  const t0 = Date.now();
  return fn().then(events => ({ events, status: { source, ok: true, latency: Date.now() - t0, count: events.length } }))
    .catch(e => ({ events: [], status: { source, ok: false, latency: Date.now() - t0, note: String(e.message || e).slice(0, 120) } }));
}

/* ── market: Coinbase Exchange public candles ── */
const PRODUCTS = { BTC: 'BTC-USD', ETH: 'ETH-USD', SOL: 'SOL-USD', DOGE: 'DOGE-USD', XRP: 'XRP-USD' };
export const prices = { BTC: 68400, ETH: 2150, SOL: 142, DOGE: 0.118, XRP: 0.62, BNB: 590, JUP: 0.41, HYPE: 28.5, USDC: 1 };
async function market() {
  const out = []; const minute = Math.floor(Date.now() / 60000);
  await Promise.all(Object.entries(PRODUCTS).map(async ([sym, prod]) => {
    const r = await get(`https://api.exchange.coinbase.com/products/${prod}/candles?granularity=60`);
    const c = await r.json(); if (!Array.isArray(c) || c.length < 11) return;
    prices[sym] = +c[0][4];
    const vol = i => c.slice(i, i + 5).reduce((s, k) => s + (+k[5]) * (+k[4]), 0);
    const v5 = vol(0), p5 = vol(5); const change = p5 > 0 ? (v5 / p5 - 1) * 100 : 0;
    const px = (+c[0][4] / +c[5][4] - 1) * 100;
    if (Math.abs(change) >= 12 || minute % 5 === 0) out.push({
      id: `market:${sym}:${minute}`, ts: Date.now(), source: 'market', account: 'coinbase', entity: sym, metric: 'volume', change: +change.toFixed(1), window: '5m',
      summary: `volume ${change >= 0 ? '+' : ''}${change.toFixed(1)}% over 5m · price ${px >= 0 ? '+' : ''}${px.toFixed(2)}%`, price: +c[0][4], price_change: +px.toFixed(2),
      sentiment: Math.max(-1, Math.min(1, px / 2)), confidence: .99, event_type: 'market', novelty: 'new', tier: 1
    });
  }));
  return out;
}

/* ── news: public RSS feeds ── */
const FEEDS = [['CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/', 2], ['Cointelegraph', 'https://cointelegraph.com/rss', 2], ['Decrypt', 'https://decrypt.co/feed', 3]];
function rss(xml) {
  const items = []; const re = /<item>([\s\S]*?)<\/item>/g; let m;
  while ((m = re.exec(xml))) {
    const f = tag => { const x = m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)); return x ? x[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim() : ''; };
    items.push({ title: f('title'), link: f('link'), date: f('pubDate'), desc: f('description').slice(0, 400) });
  }
  return items;
}
async function news() {
  const out = []; const cutoff = Date.now() - 36e5 * 6;
  await Promise.all(FEEDS.map(async ([name, url, tier]) => {
    const xml = await (await get(url)).text();
    for (const it of rss(xml).slice(0, 12)) {
      const ts = Date.parse(it.date) || Date.now(); if (ts < cutoff) continue;
      const text = `${it.title}. ${it.desc}`; const entity = entityOf(text);
      out.push({ id: `news:${h(it.link || it.title)}`, ts, source: 'news', account: name, entity, summary: it.title.slice(0, 140), text, url: it.link, tier, ...score(text, 'news') });
    }
  }));
  return out;
}

/* ── filings: SEC EDGAR full-text search ── */
async function filings() {
  const d = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  const q = encodeURIComponent('"bitcoin treasury" OR "purchased bitcoin" OR "bitcoin purchase" OR "acquired bitcoin"');
  const r = await get(`https://efts.sec.gov/LATEST/search-index?q=${q}&forms=8-K&dateRange=custom&startdt=${d}`, { headers: { 'User-Agent': 'Reflex ops@reflex.trade' } });
  const j = await r.json(); const hits = j?.hits?.hits || [];
  return hits.slice(0, 15).map(x => {
    const s = x._source || {}; const name = (s.display_names || [])[0] || 'Unknown filer';
    const id = `filing:${h(x._id)}`; const ts = Date.parse(s.file_date) || Date.now();
    const [adsh, file] = String(x._id).split(':'); const cik = (s.ciks || [])[0];
    const url = cik && adsh ? `https://www.sec.gov/Archives/edgar/data/${+cik}/${adsh.replace(/-/g, '')}/${file}` : 'https://www.sec.gov/cgi-bin/browse-edgar';
    return { id, ts, source: 'filings', account: '8-K', entity: 'BTC', summary: `${name.replace(/\s*\(CIK.*$/, '')} · 8-K references a bitcoin purchase`, url, tier: 1, sentiment: .7, confidence: .82, event_type: 'corporate_purchase', novelty: 'new' };
  });
}

/* ── onchain: Bitcoin blocks (mempool.space) + Solana throughput (public RPC) ── */
async function onchain() {
  const out = [];
  await Promise.all([
    (async () => {
      const blocks = await (await get('https://mempool.space/api/v1/blocks')).json();
      for (const b of blocks.slice(0, 3)) out.push({ id: `onchain:btc:${b.height}`, ts: b.timestamp * 1000, source: 'onchain', account: 'bitcoin', entity: 'BTC', chain: 'bitcoin', event_type: 'block', summary: `block ${b.height.toLocaleString()} · ${b.tx_count.toLocaleString()} txs · ${(b.size / 1e6).toFixed(2)} MB`, usd: (b.extras?.totalFees || 0) / 1e8 * prices.BTC, sentiment: 0, confidence: .99, novelty: 'new', tier: 1 });
    })(),
    (async () => {
      const r = await get('https://api.mainnet-beta.solana.com', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getRecentPerformanceSamples', params: [1] }) });
      const j = await r.json(); const s = j.result?.[0]; if (!s) return;
      const tps = Math.round(s.numTransactions / s.samplePeriodSecs); const slot = s.slot;
      out.push({ id: `onchain:sol:${Math.floor(slot / 150)}`, ts: Date.now(), source: 'onchain', account: 'solana', entity: 'SOL', chain: 'solana', event_type: 'throughput', summary: `slot ${slot.toLocaleString()} · ${tps.toLocaleString()} tps`, sentiment: 0, confidence: .99, novelty: 'new', tier: 1 });
    })()
  ]);
  return out;
}

/* ── prediction markets: Polymarket ── */
async function prediction() {
  const j = await (await get('https://gamma-api.polymarket.com/markets?limit=10&active=true&closed=false&order=volume24hr&ascending=false')).json();
  const hour = Math.floor(Date.now() / 36e5); const out = [];
  for (const m of j || []) {
    let yes = null; try { yes = +JSON.parse(m.outcomePrices || '[]')[0]; } catch { }
    const d = +m.oneDayPriceChange || 0; const q = m.question || m.slug || 'market';
    out.push({ id: `predict:${h(m.slug || q)}:${hour}`, ts: Date.now(), source: 'prediction', account: 'polymarket', entity: entityOf(q), summary: `${q.slice(0, 90)} · yes ${yes != null ? Math.round(yes * 100) + '%' : '?'} (24h ${d >= 0 ? '+' : ''}${Math.round(d * 100)} pts)`, text: q, url: m.slug ? `https://polymarket.com/event/${m.slug}` : undefined, sentiment: Math.max(-1, Math.min(1, d * 4)), confidence: .9, event_type: 'odds', novelty: 'new', tier: 1, change: +(d * 100).toFixed(1), metric: 'odds' });
  }
  return out;
}

/* ── X: official API with X_BEARER_TOKEN, otherwise the public syndication (embed) endpoint, no key needed ── */
const X_DEFAULT = ['elonmusk', 'saylor', 'cz_binance', 'VitalikButerin', 'brian_armstrong'];
function nextData(html) { const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); return m ? JSON.parse(m[1]) : null; }
async function xSyndication(accounts) {
  const out = [];
  await Promise.all(accounts.slice(0, 6).map(async a => {
    const html = await (await get(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(a)}`, { headers: { Accept: 'text/html' } })).text();
    const j = nextData(html); const entries = j?.props?.pageProps?.timeline?.entries || [];
    for (const e of entries.slice(0, 8)) {
      const t = e.content?.tweet; if (!t || t.retweeted_status) continue;
      const text = t.full_text || t.text || ''; const ts = Date.parse(t.created_at) || Date.now();
      out.push({ id: `x:${t.id_str}`, ts, source: 'x', account: '@' + (t.user?.screen_name || a), entity: entityOf(text), summary: text.slice(0, 140), text, url: `https://x.com/${a}/status/${t.id_str}`, tier: 1, ...score(text, 'x') });
    }
  }));
  return out;
}
async function x(accounts) {
  const from = [...new Set([...accounts.map(a => a.replace(/^@/, '')), ...X_DEFAULT])].slice(0, 10);
  const token = process.env.X_BEARER_TOKEN;
  if (!token) return xSyndication(from);
  try {
    const q = encodeURIComponent(from.map(a => `from:${a}`).join(' OR ') + ' -is:retweet');
    const j = await (await get(`https://api.x.com/2/tweets/search/recent?query=${q}&max_results=20&tweet.fields=created_at,author_id&expansions=author_id&user.fields=username`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const users = Object.fromEntries((j.includes?.users || []).map(u => [u.id, u.username]));
    return (j.data || []).map(t => { const text = t.text; return { id: `x:${t.id}`, ts: Date.parse(t.created_at) || Date.now(), source: 'x', account: '@' + (users[t.author_id] || 'unknown'), entity: entityOf(text), summary: text.slice(0, 140), text, url: `https://x.com/i/status/${t.id}`, tier: 1, ...score(text, 'x') }; });
  } catch (e) { return xSyndication(from); }
}

/* ── Truth Social: public Mastodon-style API (no key), with /api/ingest as the fallback path ── */
async function truthSocial(accounts) {
  const names = [...new Set([...accounts.filter(a => /trump/i.test(a)).map(a => a.replace(/^@/, '')), 'realDonaldTrump'])].slice(0, 3); const out = [];
  await Promise.all(names.map(async a => {
    const acct = await (await get(`https://truthsocial.com/api/v1/accounts/lookup?acct=${encodeURIComponent(a)}`)).json(); if (!acct?.id) return;
    const posts = await (await get(`https://truthsocial.com/api/v1/accounts/${acct.id}/statuses?exclude_replies=true&limit=10`)).json();
    for (const p of posts || []) { const text = String(p.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); if (!text) continue; out.push({ id: `truth:${p.id}`, ts: Date.parse(p.created_at) || Date.now(), source: 'truth_social', account: '@' + a, entity: entityOf(text), summary: text.slice(0, 140), text, url: p.url, tier: 1, ...score(text, 'truth_social') }); }
  }));
  return out;
}

/* ── Telegram: public channel previews at t.me/s/<channel> (no key) ── */
const TG_DEFAULT = ['cointelegraph', 'CoinDeskGlobal', 'whale_alert_io'];
async function telegram(accounts) {
  const chans = [...new Set([...accounts.filter(a => /^t\.me\/|^tg:/i.test(a)).map(a => a.replace(/^t\.me\/s?\/?|^tg:/i, '')), ...TG_DEFAULT])].slice(0, 5); const out = [];
  await Promise.all(chans.map(async c => {
    const html = await (await get(`https://t.me/s/${encodeURIComponent(c)}`, { headers: { Accept: 'text/html' } })).text();
    const re = /data-post="([^"]+)"[\s\S]*?tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>[\s\S]*?<time[^>]*datetime="([^"]+)"/g; let m, n = 0;
    while ((m = re.exec(html)) && n++ < 8) { const text = m[2].replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim(); if (!text) continue; out.push({ id: `tg:${m[1].replace('/', ':')}`, ts: Date.parse(m[3]) || Date.now(), source: 'telegram', account: c, entity: entityOf(text), summary: text.slice(0, 140), text, url: `https://t.me/${m[1]}`, tier: 2, ...score(text, 'telegram') }); }
  }));
  return out;
}

export const SOURCE_IDS = ['x', 'truth_social', 'news', 'filings', 'telegram', 'market', 'onchain', 'prediction'];
let cache = { ts: 0, result: null, key: '' };
export async function collect(accounts = []) {
  const key = accounts.join(',');
  if (cache.result && Date.now() - cache.ts < 12000 && cache.key === key) return cache.result;
  const parts = await Promise.all([
    timed('x', () => x(accounts)), timed('truth_social', () => truthSocial(accounts)), timed('news', news), timed('filings', filings),
    timed('telegram', () => telegram(accounts)), timed('market', market), timed('onchain', onchain), timed('prediction', prediction)
  ]);
  const result = { events: parts.flatMap(p => p.events).sort((a, b) => a.ts - b.ts), status: parts.map(p => p.status), prices: { ...prices }, ts: Date.now() };
  cache = { ts: Date.now(), result, key };
  return result;
}
