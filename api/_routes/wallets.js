import { json, readBody, requireUser, checkNonce, normalizeAddress, verifySignature, linkMessage, domainOf } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
export default async function handler(req, res) {
  const userId = await requireUser(req, res); if (!userId) return;
  if (req.method === 'GET') return json(res, 200, { wallets: await db.wallets.list(userId) });
  const b = readBody(req);
  if (req.method === 'POST') {
    const address = normalizeAddress(b.chain, String(b.address || '')); if (!address) return json(res, 400, { error: 'invalid address' });
    if (!checkNonce(b.nonce, b.chain, address)) return json(res, 400, { error: 'nonce invalid or expired' });
    const message = linkMessage(domainOf(req), b.chain, address, userId, b.nonce);
    if (!verifySignature(b.chain, address, message, String(b.signature || ''))) return json(res, 401, { error: 'signature does not match' });
    const owner = await db.wallets.findOwner(b.chain, address);
    if (owner && owner.user_id !== userId) return json(res, 409, { error: 'wallet is linked to another account' });
    if (owner) return json(res, 200, { wallets: await db.wallets.list(userId), note: 'already linked' });
    const mine = await db.wallets.list(userId); const isDefault = !mine.some(w => w.chain === b.chain);
    await db.wallets.add({ id: 'w_' + Math.random().toString(36).slice(2, 10), user_id: userId, chain: b.chain, address, label: String(b.label || b.walletName || 'Wallet').slice(0, 40), is_default: isDefault, created: Date.now() });
    return json(res, 200, { wallets: await db.wallets.list(userId) });
  }
  if (req.method === 'PATCH') {
    if (b.label !== undefined) await db.wallets.update(userId, b.id, { label: String(b.label).slice(0, 40) });
    if (b.is_default) { const w = (await db.wallets.list(userId)).find(x => x.id === b.id); if (w) { await db.wallets.clearDefault(userId, w.chain); await db.wallets.update(userId, b.id, { is_default: true }); } }
    return json(res, 200, { wallets: await db.wallets.list(userId) });
  }
  if (req.method === 'DELETE') {
    const mine = await db.wallets.list(userId); if (mine.length <= 1) return json(res, 400, { error: 'keep at least one wallet on the account' });
    await db.wallets.remove(userId, b.id || req.query.id);
    return json(res, 200, { wallets: await db.wallets.list(userId) });
  }
  json(res, 405, { error: 'method not allowed' });
}
