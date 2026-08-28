# Deploying to Railway (two services)

The Red Hollow deploys as **two Railway services in one project**, both built from
this repo's root (the `@red-hollow/sim` workspace dep means neither service can
use a Root Directory other than `/`):

| Service  | Config as code         | What it runs                                  |
|----------|------------------------|-----------------------------------------------|
| `server` | `railway.server.json`  | Colyseus rooms + HTTP (`tsx server/src/index.ts`) |
| `client` | `railway.client.json`  | Vite build served by `client/scripts/serve-static.mjs` |

Why split: the server holds match state in memory with no rehydration, so a
client redeploy must not restart it. See the trade-offs in `docs/web-playtest.md`.

## One-time setup

Create both services from the same GitHub repo, then per service:

### 1. `server`

- **Settings → Config as code:** `railway.server.json`
- **Settings → Networking:** generate a public domain. Note it — the client needs it.
- **Variables:**
  - `NIXPACKS_INSTALL_CMD=npm ci --omit=dev`
    Keeps the client's devDependencies (notably `@playwright/test`, which downloads
    browsers on install) out of the server image. All server runtime deps —
    `tsx`, `express`, `@colyseus/*` — are real `dependencies`.
  - `RED_HOLLOW_DATA=/data` (see Volume below)
- **Volume:** attach one mounted at `/data`. Without it, `JsonProfileStore` and
  `JsonLeaderboardStore` write to the ephemeral container filesystem and every
  profile and leaderboard entry is lost on each deploy or restart.
- **Replicas: 1. Do not scale this service.** Join codes live in an in-memory
  `Map` in `server/src/index.ts` and matchMaker uses local (non-Redis) presence —
  a second replica resolves roughly half of all join codes to "bad or expired".

### 2. `client`

- **Settings → Config as code:** `railway.client.json`
- **Variables:**
  - `VITE_SERVER_URL=wss://<the server service's public domain>`
    **Build-time.** Vite bakes it into the bundle, so changing it requires a
    redeploy of this service, not just a restart. It must be `wss://` — the page
    is served over https and a `ws://` socket is blocked as mixed content.
  - `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`
    This service does need devDependencies (Vite) to build, but not Playwright's
    ~500 MB of browsers.
- **Settings → Networking:** generate a public domain. This is the playtest URL.

Deploy `server` first, copy its domain into the client's `VITE_SERVER_URL`, then
deploy `client`.

## Verifying a deploy

```bash
curl https://<server-domain>/health          # {"ok":true,"game":"the-red-hollow"}
curl https://<server-domain>/leaderboard     # {"entries":[...]}
curl -X POST https://<server-domain>/rooms   # {"code":"ABC123","roomId":"..."}
```

Then open `https://<client-domain>`, HOST from the title screen, and confirm the
lobby shows a join code — that proves the client reached the server over `wss://`.
`?solo=1` bypasses the server entirely and will pass even when co-op is broken,
so it is not a valid smoke test of a deployment.

## Known constraints

- **Single replica**, as above.
- **Persistence is a JSON file on a volume** (R-44 trust-based accounts). Fine for
  playtests; it is not a database.
- **The client build ships ~275 MB of art**, most of it `art/characters/cards`.
  It is served from a single Railway region with no CDN in front. If cold loads
  get painful, the fix is a real static host (Cloudflare Pages / Vercel) for the
  `client` service — the split makes that a DNS and env-var change.
- `client/public/` is gitignored; `sync-art.mjs` regenerates it from `/art` during
  `prebuild`, so the build depends on `/art` being committed.
