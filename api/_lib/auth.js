import { SignJWT, jwtVerify } from 'jose';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { verifyMessage, getAddress } from 'ethers';
import nacl from 'tweetnacl';
import bs58 from 'bs58';

const SECRET = process.env.SESSION_SECRET || (globalThis.__rfxSecret ||= randomBytes(32).toString('hex'));
const KEY = new TextEncoder().encode(SECRET);
const COOKIE = 'rfx_session';
export const COOKIE_NAME = COOKIE;

export function json(res, status, body) { res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); }
export function readBody(req) { if (req.body && typeof req.body === 'object') return req.body; try { return JSON.parse(req.body || '{}'); } catch { return {}; } }

/* ── nonces (stateless, HMAC-signed, 10 minute lifetime) ── */
export function makeNonce(chain, address) {
  const ts = Date.now().toString(36), rand = randomBytes(8).toString('hex');
  const mac = createHmac('sha256', SECRET).update(`${chain}|${address.toLowerCase()}|${ts}|${rand}`).digest('hex').slice(0, 24);
  return `${ts}.${rand}.${mac}`;
}
export function checkNonce(nonce, chain, address) {
  const [ts, rand, mac] = String(nonce || '').split('.');
  if (!ts || !rand || !mac) return false;
  const exp = createHmac('sha256', SECRET).update(`${chain}|${address.toLowerCase()}|${ts}|${rand}`).digest('hex').slice(0, 24);
  try { if (!timingSafeEqual(Buffer.from(mac), Buffer.from(exp))) return false; } catch { return false; }
  return Date.now() - parseInt(ts, 36) < 10 * 60 * 1000;
}

/* ── message formats (the client builds the identical text) ── */
export function signInMessage(domain, chain, address, nonce) {
  return `Sign in to Reflex\n\nDomain: ${domain}\nChain: ${chain}\nAddress: ${address}\nNonce: ${nonce}\n\nThis signature proves you control this wallet. It does not send a transaction or grant any permission.`;
}
export function linkMessage(domain, chain, address, userId, nonce) {
  return `Link wallet to Reflex account\n\nDomain: ${domain}\nChain: ${chain}\nAddress: ${address}\nAccount: ${userId}\nNonce: ${nonce}\n\nThis signature proves you control this wallet. It does not send a transaction or grant any permission.`;
}

/* ── signature verification ── */
export function normalizeAddress(chain, address) {
  if (chain === 'evm') { try { return getAddress(address); } catch { return null; } }
  if (chain === 'sol') { try { const b = bs58.decode(address); return b.length === 32 ? address : null; } catch { return null; } }
  return null;
}
export function verifySignature(chain, address, message, signature) {
  try {
    if (chain === 'evm') return getAddress(verifyMessage(message, signature)) === getAddress(address);
    if (chain === 'sol') {
      const sig = signature.startsWith('0x') ? Buffer.from(signature.slice(2), 'hex') : Buffer.from(signature, 'base64');
      return nacl.sign.detached.verify(new TextEncoder().encode(message), new Uint8Array(sig), bs58.decode(address));
    }
  } catch { }
  return false;
}

/* ── sessions ── */
export async function setSession(res, userId) {
  const token = await new SignJWT({ sub: userId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('30d').sign(KEY);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${process.env.VERCEL ? '; Secure' : ''}`);
}
export function clearSession(res) { res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`); }
export async function getUser(req) {
  const raw = req.cookies?.[COOKIE] || (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  try { const { payload } = await jwtVerify(raw, KEY); return payload.sub || null; } catch { return null; }
}
export async function requireUser(req, res) { const u = await getUser(req); if (!u) { json(res, 401, { error: 'not signed in' }); return null; } return u; }
export function domainOf(req) { return (req.headers['x-forwarded-host'] || req.headers.host || 'reflex').split(',')[0].trim(); }
