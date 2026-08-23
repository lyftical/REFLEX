import { json, readBody, checkNonce, normalizeAddress, verifySignature, signInMessage, domainOf, setSession } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const { chain, address: raw, nonce, signature, walletName } = readBody(req);
  const address = normalizeAddress(chain, String(raw || '')); if (!address) return json(res, 400, { error: 'invalid address' });
  if (!checkNonce(nonce, chain, address)) return json(res, 400, { error: 'nonce invalid or expired' });
  const message = signInMessage(domainOf(req), chain, address, nonce);
  if (!verifySignature(chain, address, message, String(signature || ''))) return json(res, 401, { error: 'signature does not match' });
  const existing = await db.wallets.findOwner(chain, address);
  const userId = existing ? existing.user_id : `${chain}:${address}`;
  await db.users.ensure(userId);
  if (!existing) await db.wallets.add({ id: 'w_' + Math.random().toString(36).slice(2, 10), user_id: userId, chain, address, label: walletName || (chain === 'evm' ? 'EVM wallet' : 'Solana wallet'), is_default: true, created: Date.now() });
  await setSession(res, userId);
  json(res, 200, { ok: true, userId, wallets: await db.wallets.list(userId) });
}
