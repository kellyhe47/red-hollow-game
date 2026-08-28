# Deploying to Railway (two services)

Live project: `natural-renewal` (Railway auto-named it), repo `kellyhe47/red-hollow-game`,
branch `main`, region US West.

Railway builds with **Railpack**, and creates one service per npm workspace when you
deploy a monorepo. That gave three services — but `sim` is a pure library with no
entry point and **must not exist as a service**; it fails to build forever.

| Service                | Deployable | Runs                                          |
|------------------------|-----------|-----------------------------------------------|
| `@red-hollow/server`   | yes       | `npm run start` → `tsx src/index.ts`          |
| `@red-hollow/client`   | yes       | `npm run build` then `npm run start` → `scripts/serve-static.mjs` |
| `@red-hollow/sim`      | **no**    | library only — delete this service            |

## Config-as-code is not available to us

Railway deprecated `railway.json` config files. **As of 2026-08-28, services that
never used config-as-code cannot opt in**, and ours never did. The
`railway.server.json` / `railway.client.json` files that briefly lived here were
therefore dead on arrival and have been removed.

Everything is instead driven by **package.json scripts**, so Railpack autodetects
correctly with no per-service UI configuration:

- `server/package.json` has `start` → Railpack runs it. Already working.
- `client/package.json` has `build` (Vite, with `prebuild` running `sync-art.mjs`)
  and `start` (`scripts/serve-static.mjs`, which binds `0.0.0.0:$PORT`).

**A stored Custom Start Command overrides the `start` script.** The client service
was created with `npm run dev --workspace=@red-hollow/client` saved as its custom
start command, so it shipped a Vite dev server bound to localhost — unreachable
through Railway's proxy no matter what domain it has. The build log names this
explicitly:

```
↳ Custom start command detected, skipping Caddy start
Deploy
  $ npm run dev --workspace=@red-hollow/client
```

Fix it in **Settings → Deploy → Custom Start Command**: set it to
`npm run start --workspace=@red-hollow/client`, or clear the field so Railpack
picks up the `start` script on its own. Adding the `start` script alone does
**not** override a stored custom command.

Anything that cannot live in a script is a manual UI step, below.

## Manual setup (Railway UI)

### `server`
- **Networking → Generate Domain.** Without this the service is "Unexposed" and
  unreachable. The client needs this hostname.
- **Variables → `RED_HOLLOW_DATA=/data`**, and attach a **Volume mounted at `/data`**.
  `JsonProfileStore` / `JsonLeaderboardStore` otherwise write to the ephemeral
  container filesystem and every profile and leaderboard row is lost on each deploy.
- **Healthcheck Path → `/health`.**
- **Replicas: 1. Never scale this service.** Join codes live in an in-memory `Map`
  in `server/src/index.ts` and matchMaker uses local (non-Redis) presence; a second
  replica resolves roughly half of all join codes to "bad or expired".

### `client`
- **Networking → Generate Domain.** This is the playtest URL.
- **Variables → `VITE_SERVER_URL=wss://<server's public domain>`.** Build-time: Vite
  bakes it into the bundle, so changing it needs a redeploy, not a restart. Must be
  `wss://` — the page is https and a `ws://` socket is blocked as mixed content.
  Unset, the bundle ships `ws://localhost:2567` and co-op silently never connects.
- **Variables → `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`.** This service needs
  devDependencies (Vite) to build, but not Playwright's ~500 MB of browsers.

Deploy `server` first, copy its domain into the client's `VITE_SERVER_URL`, redeploy
`client`.

## Verifying a deploy

```bash
curl https://<server-domain>/health          # {"ok":true,"game":"the-red-hollow"}
curl -X POST https://<server-domain>/rooms   # {"code":"ABC123","roomId":"..."}
```

Then open `https://<client-domain>`, HOST from the title screen, and confirm the lobby
shows a join code — that proves the client reached the server over `wss://`. `?solo=1`
bypasses the server entirely and passes even when co-op is broken, so it is not a
valid smoke test of a deployment.

Check the client's **Deploy Logs** say `[red-hollow] client listening on :8080 (static, …)`.
If they say `VITE v5 ready` / `➜ Local: http://localhost:8080/`, Railpack fell back to
the `dev` script and the deploy is wrong regardless of what the status badge says.

## Known constraints

- **Single replica**, as above.
- **Persistence is a JSON file on a volume** (R-44 trust-based accounts). Fine for
  playtests; it is not a database.
- **The client build ships ~325 MB of art**, most of it `art/characters/cards`, served
  from one region with no CDN. If cold loads get painful the fix is a real static host
  (Cloudflare Pages / Vercel) for the client — the two-service split makes that a DNS
  and env-var change.
- `client/public/` is gitignored; `sync-art.mjs` regenerates it from `/art` during
  `prebuild`, so the build depends on `/art` being committed.
