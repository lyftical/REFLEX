<p align="center"><img src="og.png" width="100%" alt="REFLEX"></p>

# REFLEX

**IF something happens online → THEN execute the trade.**

Reflex is an autonomous, event-driven trading agent. You describe a reflex in plain English — *"If Trump posts about Bitcoin, buy $10,000 of BTC"* — and the agent watches X, Truth Social, news wires, SEC filings, Telegram, market data, onchain activity and prediction markets, reads each event in context (stance, entity, novelty, credibility), and fires the order the instant your conditions are met.

- Fills in **31 ms on Solana**, 78 ms on Hyperliquid, 410 ms on BSC, 940 ms on Base, ~6 s on Ethereum.
- Stacked conditions: *"@account mentions a token AND 5‑minute volume jumps 30% within 5 minutes"*.
- Per-task caps, cooldowns, slippage limits, daily loss limit and a one-click kill switch.
- Free to use. **2.5% of profit, only on winning trades.**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/YOUR_USER/reflex&env=SESSION_SECRET&envDescription=Any%20long%20random%20string%20for%20session%20cookies)

## What's in the box

```
index.html        the whole site (landing, docs, app, network graph, wallets) — one file, no build step to run it
og.png            link-preview image
api/              serverless backend (one Vercel function, Node, no framework)
  [...path].js    router → api/_routes/*
  _routes/        health, auth (nonce/verify/me/logout), wallets, state, tick, events, network, parse, ingest, cron
  _lib/           db (Neon Postgres or in-memory), auth (SIWE-style for EVM + Solana), sources (real feed adapters), score, engine
dev.js            local runner that emulates Vercel's function runtime
src/              source of index.html (parts/ + assets/); python3 src/build.py regenerates it
docs/screenshots
```

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

Deploy: drag the folder onto <https://vercel.com/new> (preset **Other**) or click the button above. Set `SESSION_SECRET`. Everything else is optional.

| Env var | Enables |
|---|---|
| `SESSION_SECRET` | Sign-in sessions that survive cold starts (required) |
| `DATABASE_URL` | Postgres persistence (Neon works out of the box; tables auto-create). Without it, in-memory storage |
| `ANTHROPIC_API_KEY` | Model-based task compilation and event scoring |
| `X_BEARER_TOKEN` | The X feed |
| `INGEST_SECRET` | `POST /api/ingest` for your own scrapers (Truth Social, Telegram, private feeds) |
| `CRON_SECRET` | Protects `/api/cron` |

## How it works

1. **Watch** — `api/_lib/sources.js` polls public APIs (Coinbase candles, CoinDesk/Cointelegraph/Decrypt RSS, SEC EDGAR full-text search, mempool.space, Solana RPC, Polymarket) plus X with credentials. Everything is normalised into one event shape and de-duplicated.
2. **Understand** — `score.js` tags stance, entity, event type (statement / breaking / corporate_purchase / speculation), confidence and novelty. With an Anthropic key the model re-scores text events in one batched call.
3. **Decide** — `engine.js` evaluates every armed task: source, account, entity, sentiment thresholds, market/onchain metrics, `all`/`any` combinations with time windows, cooldowns, daily fill limits, slippage caps.
4. **Execute** — paper tasks fill at the real mid price with a slippage model. Live tasks are recorded as *would execute* from the chosen wallet; plug a venue adapter (Jupiter / 1inch / Hyperliquid / CEX) into `execute()` when you want real orders.

Evaluation runs on the server on every `/api/tick` (the app polls while open), every `/api/ingest`, and on the cron.

## Accounts and wallets

- **Sign in** = wallet signature (SIWE-style), verified server-side for EVM (`personal_sign`) and Solana (`signMessage`). HttpOnly JWT cookie.
- **Many wallets, one account.** Link extension wallets, or use the **Wallets** page to create, import, export and delete wallets whose keys are AES‑256 encrypted with a passphrase and never leave the browser. Each task runs from the wallet you choose.

## Push your own events

```bash
curl -X POST https://YOUR-APP.vercel.app/api/ingest \
  -H "Authorization: Bearer $INGEST_SECRET" -H "Content-Type: application/json" \
  -d '{"events":[{"source":"truth_social","account":"@realDonaldTrump","text":"Bitcoin is the future of America","url":"https://truthsocial.com/..."}]}'
```

## Screenshots

| | |
|---|---|
| ![home](docs/screenshots/home.png) | ![monitor](docs/screenshots/monitor.png) |
| ![app](docs/screenshots/app.png) | ![network](docs/screenshots/network.png) |

## Editing the site

The site is assembled from `src/parts/*.html` (CSS in `01-head`, landing, docs, network, wallets, app, script) with artwork inlined from `src/assets`. Edit a part, then:

```bash
npm run build      # writes index.html, syntax-checks the script
```

## Notes

- Vercel's Hobby plan runs cron daily; on Pro set `"schedule": "* * * * *"` in `vercel.json` for per-minute background evaluation. While the app is open, tasks are evaluated every ~6 s regardless.
- The link-preview image is referenced as `/og.png`. Facebook/WhatsApp need an absolute URL — replace it with `https://your-domain/og.png` once you have a domain.
- Trading digital assets involves substantial risk. Reflex executes instructions you define; it is not investment advice.

## License

MIT
