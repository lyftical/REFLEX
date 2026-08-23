import { json, makeNonce, normalizeAddress, signInMessage, linkMessage, domainOf, getUser } from '../_lib/auth.js';
export default async function handler(req, res) {
  const chain = String(req.query.chain || ''); const address = normalizeAddress(chain, String(req.query.address || ''));
  if (!address) return json(res, 400, { error: 'invalid chain or address' });
  const nonce = makeNonce(chain, address); const domain = domainOf(req);
  const user = req.query.purpose === 'link' ? await getUser(req) : null;
  if (req.query.purpose === 'link' && !user) return json(res, 401, { error: 'not signed in' });
  json(res, 200, { nonce, address, message: user ? linkMessage(domain, chain, address, user, nonce) : signInMessage(domain, chain, address, nonce) });
}
