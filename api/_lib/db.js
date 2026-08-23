// Storage: Neon Postgres when DATABASE_URL is set, otherwise an in-memory store
// (fine for trying things out; it resets whenever the serverless instance recycles).
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
export const persistent = !!url;

let sql = null, ready = null;
const mem = { users: new Map(), wallets: new Map(), states: new Map(), events: [], meta: new Map() };

async function init() {
  if (!url) return;
  if (!sql) sql = neon(url);
  if (!ready) ready = (async () => {
    await sql`create table if not exists rfx_users (id text primary key, created bigint not null)`;
    await sql`create table if not exists rfx_wallets (id text primary key, user_id text not null, chain text not null, address text not null, label text, is_default boolean default false, created bigint not null)`;
    await sql`create index if not exists rfx_wallets_user on rfx_wallets(user_id)`;
    await sql`create table if not exists rfx_states (user_id text primary key, data jsonb not null, updated bigint not null)`;
    await sql`create table if not exists rfx_events (id text primary key, ts bigint not null, data jsonb not null)`;
    await sql`create index if not exists rfx_events_ts on rfx_events(ts desc)`;
    await sql`create table if not exists rfx_meta (key text primary key, value jsonb)`;
  })();
  return ready;
}

export const db = {
  persistent,
  users: {
    async ensure(id) {
      await init();
      if (!sql) { if (!mem.users.has(id)) mem.users.set(id, { id, created: Date.now() }); return mem.users.get(id); }
      await sql`insert into rfx_users (id, created) values (${id}, ${Date.now()}) on conflict (id) do nothing`;
      return { id };
    }
  },
  wallets: {
    async list(userId) {
      await init();
      if (!sql) return [...mem.wallets.values()].filter(w => w.user_id === userId).sort((a, b) => a.created - b.created);
      return sql`select id, user_id, chain, address, label, is_default, created from rfx_wallets where user_id = ${userId} order by created asc`;
    },
    async findOwner(chain, address) {
      await init();
      if (!sql) return [...mem.wallets.values()].find(w => w.chain === chain && w.address === address) || null;
      const r = await sql`select * from rfx_wallets where chain = ${chain} and address = ${address} limit 1`;
      return r[0] || null;
    },
    async add(w) {
      await init();
      if (!sql) { mem.wallets.set(w.id, w); return w; }
      await sql`insert into rfx_wallets (id, user_id, chain, address, label, is_default, created) values (${w.id}, ${w.user_id}, ${w.chain}, ${w.address}, ${w.label}, ${w.is_default}, ${w.created})`;
      return w;
    },
    async update(userId, id, patch) {
      await init();
      if (!sql) { const w = mem.wallets.get(id); if (w && w.user_id === userId) Object.assign(w, patch); return; }
      if (patch.label !== undefined) await sql`update rfx_wallets set label = ${patch.label} where id = ${id} and user_id = ${userId}`;
      if (patch.is_default !== undefined) await sql`update rfx_wallets set is_default = ${patch.is_default} where id = ${id} and user_id = ${userId}`;
    },
    async clearDefault(userId, chain) {
      await init();
      if (!sql) { for (const w of mem.wallets.values()) if (w.user_id === userId && w.chain === chain) w.is_default = false; return; }
      await sql`update rfx_wallets set is_default = false where user_id = ${userId} and chain = ${chain}`;
    },
    async remove(userId, id) {
      await init();
      if (!sql) { const w = mem.wallets.get(id); if (w && w.user_id === userId) mem.wallets.delete(id); return; }
      await sql`delete from rfx_wallets where id = ${id} and user_id = ${userId}`;
    }
  },
  states: {
    async get(userId) {
      await init();
      if (!sql) return mem.states.get(userId) || null;
      const r = await sql`select data from rfx_states where user_id = ${userId}`;
      return r[0]?.data || null;
    },
    async set(userId, data) {
      await init();
      if (!sql) { mem.states.set(userId, data); return; }
      await sql`insert into rfx_states (user_id, data, updated) values (${userId}, ${JSON.stringify(data)}::jsonb, ${Date.now()}) on conflict (user_id) do update set data = excluded.data, updated = excluded.updated`;
    },
    async allWithArmed() {
      await init();
      if (!sql) return [...mem.states.entries()].filter(([, d]) => (d.tasks || []).some(t => t.state === 'armed')).map(([userId, data]) => ({ userId, data }));
      const r = await sql`select user_id, data from rfx_states where data->'tasks' @> '[{"state":"armed"}]'::jsonb`;
      return r.map(x => ({ userId: x.user_id, data: x.data }));
    }
  },
  events: {
    async recent(limit = 60, sinceTs = 0) {
      await init();
      if (!sql) return mem.events.filter(e => e.ts > sinceTs).slice(-limit).reverse();
      const r = await sql`select data from rfx_events where ts > ${sinceTs} order by ts desc limit ${limit}`;
      return r.map(x => x.data);
    },
    async add(list) {
      await init();
      if (!list.length) return;
      if (!sql) { const seen = new Set(mem.events.map(e => e.id)); for (const e of list) if (!seen.has(e.id)) mem.events.push(e); mem.events.sort((a, b) => a.ts - b.ts); if (mem.events.length > 500) mem.events = mem.events.slice(-500); return; }
      for (const e of list) await sql`insert into rfx_events (id, ts, data) values (${e.id}, ${e.ts}, ${JSON.stringify(e)}::jsonb) on conflict (id) do nothing`;
      await sql`delete from rfx_events where ts < ${Date.now() - 3 * 864e5}`;
    },
    async exists(ids) {
      await init();
      if (!sql) { const s = new Set(mem.events.map(e => e.id)); return new Set(ids.filter(i => s.has(i))); }
      if (!ids.length) return new Set();
      const r = await sql`select id from rfx_events where id = any(${ids})`;
      return new Set(r.map(x => x.id));
    }
  },
  meta: {
    async get(k) { await init(); if (!sql) return mem.meta.get(k) ?? null; const r = await sql`select value from rfx_meta where key = ${k}`; return r[0]?.value ?? null; },
    async set(k, v) { await init(); if (!sql) { mem.meta.set(k, v); return; } await sql`insert into rfx_meta (key, value) values (${k}, ${JSON.stringify(v)}::jsonb) on conflict (key) do update set value = excluded.value`; }
  }
};
