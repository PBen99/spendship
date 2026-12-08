# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Workflow

Spec-driven, deliberately lightweight: every feature has a file in `specs/` (see `specs/README.md` for the rules and template). Read the relevant spec before coding, fix the spec before the code if it is wrong, and tick its tasks as they are completed. Repo documents are written in English. The app itself is Vietnamese-only and VND-only: every text a user sees (UI, API messages) follows `specs/ui-copy-vi.md`, and specs quote UI copy in Vietnamese.

## UI rules

- Motion follows `specs/015-motion.md`. Every dropdown, expandable list or popup panel animates opening **and** closing (about 250 ms, chevron turning with it): inline lists use `Collapse` from `client/src/components.tsx`, floating panels follow `.select-panel` in `client/src/styles.css`. Never show or hide them with a bare `open ? … : null`; keep them mounted and `inert` while closed. Reduced motion turns all of it off.

## Commands

Run from the repo root (npm workspaces: `client`, `server`).

```bash
npm install
npm run dev:server     # wrangler dev on :8787 (API + built client assets, local D1)
npm run dev:client     # Vite dev server; proxies /api to :8787
npm run typecheck
npm test               # vitest, server only
npm run build          # client build into client/dist
npm run deploy         # build + wrangler deploy
npm run db:migrate:local -w server   # apply D1 migrations to the local database
```

Dependencies come from the public npm registry only. `package-lock.json` must keep `registry.npmjs.org` URLs in its `resolved` fields, since CI runs on GitHub-hosted runners.

Single test: `npm run test -w server -- src/index.test.ts -t "reports ok"`.

## Architecture

- **One Cloudflare Worker serves everything.** `server/wrangler.jsonc` points its `assets` at `../client/dist` (SPA fallback), and `run_worker_first: ["/api/*"]` sends API paths to the Hono app in `server/src/index.ts`. Because of that, `client/dist` must exist before `wrangler dev`/`deploy`; `npm run dev -w server` creates an empty one, and deploys build the client first.
- **Database is D1 (SQLite), bound as `DB`.** The `database_id` in `wrangler.jsonc` is the id of the production `spendship` database. Schema changes are numbered SQL files in `server/migrations/` (never edit one that has been merged; add a new one). The deploy job applies them remotely before `wrangler deploy`; server tests apply them to an in-memory `node:sqlite` database.
- **The client is a PWA** (`vite-plugin-pwa`, config in `client/vite.config.ts`). The service worker's navigation fallback must keep denying `/api/*`, otherwise API requests get the SPA shell.
- **Server code is Workers-runtime TypeScript, not a Node server.** Do not add Express-style or Node-only dependencies without checking they work on Workers.

## CI/CD

`.github/workflows/pipeline.yml`: `check` (typecheck, test, build) runs on every PR and on pushes to `main`. `deploy` runs after `check` only when a pull request is merged into `main` and the merge changes code: pushes that touch only `specs/`, `design/` or `*.md` do not run the pipeline on `main` (`paths-ignore`), and the `gate` job skips deploy for commits pushed to `main` without a merged PR. Deploys run one at a time (`concurrency: production`) and use the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and the `production` environment. A new top-level folder of non-code files must be added to `paths-ignore`, or merging it will deploy.
