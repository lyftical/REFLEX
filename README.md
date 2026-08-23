<p align="center"><img src="og.png" width="100%" alt="REFLEX"></p>

# REFLEX

**If it happens online, the trade is already executed.**

This is the public source code of [Reflex](#), an autonomous event-driven trading agent. It's published so anyone can verify what the site and its backend actually do — how sign-in works, what leaves your browser, how wallets are handled, and how trades are evaluated and executed.

## Why it's public

- **Sign-in is a wallet signature, nothing else.** See `api/_lib/auth.js`. The server verifies a signed message; it never receives a private key and never asks you to send a transaction.
- **Wallet keys never leave your browser.** Wallets you create or import on the Wallets page are encrypted with your passphrase (AES‑256‑GCM, PBKDF2) and stored locally. Only the public address is linked to your account. See the `Vault` module in `src/parts/05-script.html`.
- **Only public addresses and task rules are stored server-side.** See `api/_lib/db.js` for the full schema.
- **Every feed adapter, scoring rule and execution path is readable.** See `api/_lib/sources.js`, `score.js` and `engine.js`.

## Layout

```
index.html        the site (landing, docs, app, network, wallets) — a single self-contained file
src/              its source: src/parts/*.html + src/assets; python3 src/build.py regenerates index.html
api/              the backend — plain Node request handlers
  _routes/        health, auth (nonce/verify/me/logout), wallets, state, tick, events, network, parse, ingest, cron
  _lib/           auth, db, sources (feed adapters), score (context engine), engine (rule evaluation + fills)
dev.js            runs the site and API locally
```

## Read / run it locally

```bash
npm install
npm run dev        # http://localhost:3000
```

`.env.example` lists the environment variables the backend understands. None are required to read the code or run it locally.

## Notes

- Trading digital assets involves substantial risk. Reflex executes instructions you define; nothing here is investment advice.

## License

All rights reserved. This code is published so it can be read and audited; it may not be used, copied, modified, deployed or redistributed. See `LICENSE`.
