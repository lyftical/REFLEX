# Contributing

This is a source-available, all-rights-reserved repository. Pull requests are not accepted; please report problems as issues.

This repository exists so the code behind Reflex can be audited. Security reports are very welcome: open an issue, or if the report is sensitive, contact the maintainers privately first.

- Front end lives in `src/parts`; run `npm run build` after editing and commit the regenerated `index.html`.
- Backend handlers are plain `(req, res)` functions in `api/_routes`; shared code in `api/_lib`. `npm run dev` runs them locally.
- Never commit API keys; use `.env` (ignored by git).
