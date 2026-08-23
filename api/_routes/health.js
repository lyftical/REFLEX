import { json } from '../_lib/auth.js';
import { persistent } from '../_lib/db.js';
export default function handler(req, res) {
  json(res, 200, { ok: true, service: 'reflex-api', storage: persistent ? 'postgres' : 'memory', model: !!process.env.ANTHROPIC_API_KEY, x: !!process.env.X_BEARER_TOKEN, ts: Date.now() });
}
