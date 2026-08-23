// GET: the signed-in user's tasks, activity, positions, feed, settings.
// POST: { action: 'upsert_task' | 'delete_task' | 'set_task_state' | 'kill' | 'settings' | 'reset', ... }
import { json, readBody, requireUser } from '../_lib/auth.js';
import { db } from '../_lib/db.js';
import { emptyState } from '../_lib/engine.js';
export default async function handler(req, res) {
  const userId = await requireUser(req, res); if (!userId) return;
  const state = (await db.states.get(userId)) || emptyState();
  if (req.method === 'GET') return json(res, 200, { state });
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const b = readBody(req);
  if (b.action === 'upsert_task' && b.task?.id && b.task?.spec) { const i = state.tasks.findIndex(t => t.id === b.task.id); const t = { ...b.task, hits: [] }; if (i >= 0) state.tasks[i] = { ...state.tasks[i], ...t }; else state.tasks.unshift(t); }
  else if (b.action === 'delete_task') state.tasks = state.tasks.filter(t => t.id !== b.id);
  else if (b.action === 'set_task_state') { const t = state.tasks.find(t => t.id === b.id); if (t) { if (b.state) t.state = b.state; if (b.mode) t.mode = b.mode; if (b.walletId !== undefined) t.walletId = b.walletId; t.hits = []; } }
  else if (b.action === 'kill') state.tasks.forEach(t => { if (t.state === 'armed') t.state = 'paused'; });
  else if (b.action === 'settings') state.settings = { ...state.settings, ...(b.settings || {}) };
  else if (b.action === 'reset') Object.assign(state, emptyState(), { settings: state.settings });
  else return json(res, 400, { error: 'unknown action' });
  await db.states.set(userId, state);
  json(res, 200, { state });
}
