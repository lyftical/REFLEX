// Single catch-all function (Hobby plan allows 12 functions; this is one). Routes /api/<name> to _routes/<name>.js
import health from './_routes/health.js';
import nonce from './_routes/auth_nonce.js';
import verify from './_routes/auth_verify.js';
import me from './_routes/auth_me.js';
import logout from './_routes/auth_logout.js';
import wallets from './_routes/wallets.js';
import state from './_routes/state.js';
import tick from './_routes/tick.js';
import events from './_routes/events.js';
import network from './_routes/network.js';
import parse from './_routes/parse.js';
import ingest from './_routes/ingest.js';
import cron from './_routes/cron.js';

const ROUTES = { 'health': health, 'auth/nonce': nonce, 'auth/verify': verify, 'auth/me': me, 'auth/logout': logout, wallets, state, tick, events, network, parse, ingest, cron };

export default async function handler(req, res) {
  const seg = req.query?.path; const key = Array.isArray(seg) ? seg.join('/') : String(seg || new URL(req.url, 'http://x').pathname.replace(/^\/api\//, ''));
  const fn = ROUTES[key.replace(/\/$/, '')];
  if (!fn) { res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ error: 'no such endpoint', endpoints: Object.keys(ROUTES) })); }
  return fn(req, res);
}
