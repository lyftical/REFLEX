import { json, getUser } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
export default async function handler(req, res) {
  const userId = await getUser(req); if (!userId) return json(res, 200, { user: null });
  json(res, 200, { user: { id: userId, wallets: await db.wallets.list(userId) } });
}
