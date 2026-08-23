# Contributing

- Front end lives in `src/parts`; run `npm run build` after editing and commit the regenerated `index.html`.
- Backend handlers are plain `(req, res)` functions in `api/_routes`; shared code in `api/_lib`. `npm run dev` runs them locally exactly as Vercel does.
- Keep `index.html` dependency-free at runtime (the only CDN loads are `ethers` and `tweetnacl` on the Wallets page).
- New feed adapters go in `api/_lib/sources.js` and must return the shared event shape. Never commit API keys; use `.env`.
