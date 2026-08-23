// Local runner: `node dev.js` then open http://localhost:3000
// Serves the static site and mounts every file in /api the way Vercel does (req.query, req.body, req.cookies, res.status()).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const PORT = +process.env.PORT || 3000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function wrap(res) {
  res.status = c => { res.statusCode = c; return res; };
  res.json = b => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(b)); };
  return res;
}
async function body(req) { const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks).toString(); if (!raw) return undefined; try { return JSON.parse(raw); } catch { return raw; } }

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    const file = path.join(ROOT, 'api', '[...path].js');
    req.query = { ...Object.fromEntries(url.searchParams), path: url.pathname.slice(5).replace(/\/$/, '').split('/') }; req.body = await body(req);
    req.cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf('='); return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))]; }));
    try { const mod = await import(pathToFileURL(file).href + '?t=' + (process.env.NODE_ENV === 'production' ? '' : Date.now())); await mod.default(req, wrap(res)); }
    catch (e) { console.error(e); res.statusCode = 500; res.end(JSON.stringify({ error: String(e.message || e) })); }
    return;
  }
  let p = path.join(ROOT, decodeURIComponent(url.pathname)); if (!p.startsWith(ROOT)) { res.statusCode = 403; return res.end(); }
  try { if ((await stat(p)).isDirectory()) p = path.join(p, 'index.html'); const data = await readFile(p); res.setHeader('Content-Type', MIME[path.extname(p)] || 'application/octet-stream'); res.end(data); }
  catch { res.statusCode = 404; res.end('not found'); }
}).listen(PORT, () => console.log(`Reflex running at http://localhost:${PORT}`));
