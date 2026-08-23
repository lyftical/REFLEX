// Compile plain English into a task spec with the model (server-side, so the API key never ships to the browser).
import { json, readBody } from '../_lib/auth.js';
import { SYSTEM } from '../_lib/prompt.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return json(res, 501, { error: 'no model configured (set ANTHROPIC_API_KEY)' });
  const { text } = readBody(req); if (!text) return json(res, 400, { error: 'text required' });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 1200, system: SYSTEM, messages: [{ role: 'user', content: String(text).slice(0, 2000) }] }) });
    const j = await r.json(); const raw = (j.content || []).map(c => c.text || '').join('').replace(/```json|```/g, '').trim();
    json(res, 200, { spec: JSON.parse(raw), via: 'model' });
  } catch (e) { json(res, 502, { error: 'model call failed: ' + String(e.message || e) }); }
}
