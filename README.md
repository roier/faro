<p align="center">
  <img src="./assets/banner.svg" alt="Faro — Fix Lighthouse Legacy JavaScript with Cloudflare Web Analytics by Roier Lab" width="100%" />
</p>

<p align="center">
  <a href="https://lab.roier.systems/faro"><strong>Live Interactive Playground</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript"><strong>How It Was Built (Engineering Story)</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://lab.roier.systems"><strong>Full Roier Lab Suite</strong></a>
</p>

<p align="center">
  <a href="https://github.com/roier/faro/actions/workflows/ci.yml">
    <img src="https://github.com/roier/faro/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
</p>

# Faro

**Fix Lighthouse "Legacy JavaScript" with Cloudflare Web Analytics — Framework-Agnostic Cloudflare Worker + Zero-Dependency CLI.**

Cloudflare's default edge-injected `https://static.cloudflareinsights.com/beacon.min.js` bundles guarded ES legacy polyfills (`Array.prototype.at`, `Array.prototype.findLast`, `Array.prototype.includes`, `Object.hasOwn`, etc.). Those polyfills trigger Lighthouse's **Legacy JavaScript** audit and knock Performance from **100** down to **99** — even on otherwise spotless sites.

**Faro** strips every guarded legacy polyfill cleanly using balanced delimiter parsing, rewrites the ingest endpoint to same-origin `/cdn-cgi/rum`, and lets you serve a clean first-party `/metrics.js` in **any stack** (WordPress, Webflow, Shopify Liquid, static HTML, Rails, Go, Next.js, Remix, Hydrogen, Astro).

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the engineering deep dive: **[How Faro Was Built](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.

---

## Minimal Yet Measurable Difference: `99 -> 100`

<p align="center">
  <img src="./assets/faro-diff.gif" alt="Animated before vs after diff: Cloudflare default beacon.min.js (Lighthouse 99, 3 legacy polyfills) transformed by Faro into first-party /metrics.js (Lighthouse 100, 0 polyfills, -778 B raw)" width="100%" />
</p>

<p align="center">
  <img src="./assets/faro-before-after.svg" alt="High-DPI Before vs After comparison plate: Cloudflare beacon.min.js (99 FAIL) vs Faro /metrics.js (100 PASS)" width="100%" />
</p>

Measured directly against live `https://static.cloudflareinsights.com/beacon.min.js` via `npm run benchmark` ([full methodology & polyfill breakdown -> `benchmarks/README.md`](./benchmarks/README.md)):

| Metric | Cloudflare Default (`beacon.min.js`) | Faro First-Party (`/metrics.js`) | Delta |
| :--- | ---: | ---: | ---: |
| **Raw size** | 31,853 B (31.11 KiB) | 31,075 B (30.35 KiB) | **-778 B (-2.44%)** |
| **Gzip (level 9)** | 10,260 B (10.02 KiB) | 10,067 B (9.83 KiB) | **-193 B (-1.88%)** |
| **Brotli (q=11)** | 9,322 B (9.10 KiB) | 9,127 B (8.91 KiB) | **-195 B (-2.09%)** |
| **Legacy JS polyfills** | 3 (`Array.prototype.findLast`, `at`, `includes`) | **0** | **-3 polyfills** |
| **RUM ingest endpoint** | `cloudflareinsights.com/cdn-cgi/rum` (3P) | `/cdn-cgi/rum` (1P, `HTTP/2 204`) | **Same-origin** |
| **Strip latency (p50)** | — | **~0.63 ms** | **Sub-millisecond** |
| **Lighthouse `legacy-javascript`** | FAIL (flagged) | **PASS (0 warnings)** | **Clean** |
| **Lighthouse Performance** | **99 / 100** | **100 / 100** | **+1 pt** |

Reproduce these exact numbers on your machine anytime:

```bash
npm run benchmark
# or machine-readable JSON:
node benchmarks/run.mjs --json
```

---

## Mode 1 — Zero-Build Cloudflare Worker (Any Stack)

Ideal for WordPress, Webflow, Shopify, Rails, Go, static hosts, or anywhere you don't want to touch a build pipeline. The Worker intercepts `GET /metrics.js`, fetches & caches `beacon.min.js` at Cloudflare Edge (`cf: { cacheTtl: 86400 }`), strips legacy polyfills on the fly, and returns a cacheable first-party script.

```bash
git clone https://github.com/roier/faro.git
cd faro/worker
# Uncomment `routes` in wrangler.toml for your domain (e.g. example.com/metrics.js)
npx wrangler deploy
```

Response headers served by the Worker:

```http
Content-Type: application/javascript; charset=utf-8
Cache-Control: public, max-age=86400, s-maxage=86400
X-Content-Type-Options: nosniff
```

---

## Mode 2 — Zero-Dependency CLI (Build-Time / CI)

Generate a clean `public/metrics.js` during your build step — or auto-detect your framework and generate ready-to-run config + `_headers` snippets with `--init` — with **zero** runtime dependencies (Node.js >= 18):

```bash
npx github:roier/faro --out public/metrics.js

# Or inspect your repo and print tailored config + _headers snippets (pass --write to create standalone files like _headers):
npx github:roier/faro --init
```

### CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `-o, --out <path>` | stdout | Write stripped beacon to disk (validates syntax first) |
| `-e, --endpoint <path>` | `/cdn-cgi/rum` | Same-origin RUM ingest path |
| `--source <url>` | `https://static.cloudflareinsights.com/beacon.min.js` | Upstream beacon URL |
| `-i, --input <path>` | — | Read raw beacon from a local file instead of fetching |
| `--verify <url-or-file>` | — | Audit a local file or live URL (sends Mobile Chrome UA) |
| `--verify-rum <url>` | — | End-to-end check: HTML + CSP, `/metrics.js` headers, and `POST /cdn-cgi/rum?` (`HTTP 204`) |
| `--init [dir]` | `cwd` | Detect Astro, Vite, SvelteKit, Next.js, Hydrogen, Nuxt, or Cloudflare Worker and emit config + `_headers` snippets |
| `--framework <name>` | auto | Override `--init` framework detection (`astro`, `hydrogen`, `nextjs`, `nuxt`, `sveltekit`, `vite`, `cloudflare-worker`, `static`) |
| `--token <site_token>` | `YOUR_SITE_TOKEN` | Site token injected into `--init` snippets |
| `--domain <host>` | `example.com` | Production domain used in `--init` Worker routes & verify commands |
| `--write` | `false` | Write safe standalone scaffold files (such as `public/_headers`) during `--init` without overwriting existing files |
| `--force` | `false` | Overwrite existing standalone scaffold files when combined with `--init --write` |
| `--json` | `false` | Emit machine-readable JSON output |
| `-v, --version` | — | Print Faro version |
| `-h, --help` | — | Show CLI help |

---

## Mode 3 — Reusable GitHub Action (`uses: roier/faro@v1`)

Generate a fresh, syntax-checked `/metrics.js` in any repository's CI workflow (zero `npm install`, zero runtime dependencies) and optionally run post-deploy `--verify` or `--verify-rum` checks:

```yaml
- name: Generate stripped /metrics.js
  id: faro
  uses: roier/faro@v1
  with:
    out: public/metrics.js
    endpoint: /cdn-cgi/rum

- name: Log byte savings
  run: |
    echo "Saved ${{ steps.faro.outputs.saved-bytes }} B (${{ steps.faro.outputs.stripped-count }} polyfills)"
```

Run post-deploy end-to-end verification (HTML + CSP + `/metrics.js` headers + `POST /cdn-cgi/rum?` `HTTP 204`):

```yaml
- name: Verify live site RUM pipeline
  uses: roier/faro@v1
  with:
    out: ""
    verify-rum: https://example.com
```

| Input | Default | Description |
| :--- | :--- | :--- |
| `out` | `public/metrics.js` | Output path for stripped `/metrics.js` (pass `""` to skip build and only verify) |
| `endpoint` | `/cdn-cgi/rum` | Same-origin RUM ingest endpoint |
| `source` | `https://static.cloudflareinsights.com/beacon.min.js` | Upstream beacon URL |
| `verify-url` | `""` | Optional live URL for `faro --verify` |
| `verify-rum` | `""` | Optional live URL for full `faro --verify-rum` check |
| `node-version` | `22` | Node.js version (`>= 18`) |

**Outputs**: `saved-bytes`, `stripped-count`, `out-path`, `remaining-polyfills`.

---

## Edge & Deployment Templates (`examples/`)

Drop-in, copy-paste templates for serving first-party `/metrics.js` at the edge and toggling Cloudflare auto-injection safely:

| Platform / Guide | Template |
| :--- | :--- |
| **Cloudflare Pages Functions** (`functions/metrics.ts` & `functions/metrics.js` with `cf.cacheTtl` + `X-Faro-Saved-Bytes`) | [`examples/cloudflare-pages.md`](./examples/cloudflare-pages.md) |
| **Netlify Edge Functions** (`netlify/edge-functions/metrics.ts` with durable CDN caching) | [`examples/netlify-edge.md`](./examples/netlify-edge.md) |
| **Vercel Edge** (App Router `app/metrics.js/route.ts` & standalone `middleware.ts`) | [`examples/vercel-edge.md`](./examples/vercel-edge.md) |
| **Cloudflare API Auto-Injection Toggle** (idempotent dry-run script + `curl` guide keeping `/cdn-cgi/rum` active) | [`examples/disable-auto-inject.md`](./examples/disable-auto-inject.md) |

## Framework Integration Guides (`guides/`)

| Framework | Guide |
| :--- | :--- |
| **Astro (Static, Hybrid & SSR)** (built-in `@roier/faro/astro` `astro:build:start` hook, `createBeaconAttributes`, `<script is:inline>`, `public/_headers` & `middleware.ts`) | [`guides/astro.md`](./guides/astro.md) |
| **Next.js (App Router & Static Builds)** (edge-safe `@roier/faro/next` `withFaroNextHeaders`, `getNextBeaconProps`, `createNextMetricsHandler`, `createNextCspHeader`, and `output: "export"` loader) | [`guides/nextjs.md`](./guides/nextjs.md) |
| **Shopify Hydrogen (Oxygen, Cloud Run & Cloudflare)** (edge-safe `@roier/faro/hydrogen` helper, `CF_BEACON_TOKEN` wiring, `useNonce()` strict CSP, and host allowlisting in `app/root.tsx`) | [`guides/shopify-hydrogen.md`](./guides/shopify-hydrogen.md) |
| **Vite, SvelteKit, Vue & React Router** (built-in `@roier/faro/vite` plugin, dev/preview middleware, client-only Rollup asset emit, subpath `base`, and SvelteKit CSP nonce wiring) | [`guides/vite.md`](./guides/vite.md) |
| **Nuxt 3/4 & Nitro** (edge-safe `@roier/faro/nuxt` Nitro route handler, `faroNuxt()` module, `nuxt-security` CSP nonces, and `nuxt generate` prerendering) | [`guides/nuxt.md`](./guides/nuxt.md) |
| **WordPress, Webflow & Ghost** (Cloudflare Worker `wrangler.toml` route binding, WordPress `wp_enqueue_script` / `script_loader_tag` MU-plugin, Webflow Head Code & Ghost Code Injection) | [`guides/wordpress.md`](./guides/wordpress.md) |

---

## Complete 3-Step Setup

### Step 1: Serve `/metrics.js`

Deploy the **Cloudflare Worker** on `<yourdomain>/metrics.js` (Mode 1), use an **Edge template** ([`examples/`](./examples/cloudflare-pages.md)), or generate `public/metrics.js` during build with the **CLI** (Mode 2) or **GitHub Action** (Mode 3).

### Step 2: Load First-Party `/metrics.js` in `<head>` or `<body>`

Replace or omit Cloudflare's third-party snippet and include your site token (find your `site_token` in Cloudflare Dashboard -> Web Analytics -> Manage site -> JS Snippet):

```html
<script
  defer
  src="/metrics.js"
  data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
></script>
```

### Step 3: Disable Cloudflare Edge Auto-Injection (Keep `/cdn-cgi/rum` Active)

Disable automatic script injection so Cloudflare Edge stops appending `static.cloudflareinsights.com/beacon.min.js` to your HTML, while keeping the same-origin `/cdn-cgi/rum` collector active (`HTTP/2 204`):

- **Dashboard**: Cloudflare Dashboard -> **Web Analytics** -> select your site -> **Manage site** -> **Disable automatic setup** (keep the site active so `/cdn-cgi/rum` continues collecting).
- **Cloudflare API** (see full idempotent script in [`examples/disable-auto-inject.md`](./examples/disable-auto-inject.md)):
  1. Set `enabled: false` on the zone RUM site (`PUT /accounts/${CLOUDFLARE_ACCOUNT_ID}/rum/site_info/${SITE_TAG}` with `{"zone_tag":"<ZONE_ID>","auto_install":true,"enabled":false}`).
  2. Set `inclusive: false` on the RUM ruleset rule (`PUT /accounts/${CLOUDFLARE_ACCOUNT_ID}/rum/v2/${RULESET_ID}/rule/${RULE_ID}` with `{"host":"*","paths":["*"],"inclusive":false,"is_paused":false}`).

---

## Step 4: Verify With Mobile Chrome User-Agent

> Cloudflare suppresses Edge auto-injection for default `curl` User-Agents. Always verify using a real **Mobile Chrome User-Agent**!

Using Faro's built-in verifier:

```bash
# 1. Verify live HTML has /metrics.js and ZERO static.cloudflareinsights.com/beacon.min.js
npx github:roier/faro --verify https://example.com

# 2. Verify live /metrics.js has 0 remaining polyfills & valid JS syntax
npx github:roier/faro --verify https://example.com/metrics.js

# 3. Run full end-to-end check (HTML + CSP headers, /metrics.js caching/MIME headers, and POST /cdn-cgi/rum? -> HTTP 204)
npx github:roier/faro --verify-rum https://example.com
```

Or directly with `curl`:

```bash
# Check HTML with Mobile Chrome UA
curl -sS -A "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36" \
  https://example.com | grep -E "metrics\.js|cloudflareinsights\.com/beacon"

# Check same-origin RUM collector returns HTTP/2 204
curl -i -X POST "https://example.com/cdn-cgi/rum?" \
  -H "Origin: https://example.com" \
  -H "Referer: https://example.com/" \
  -H "Content-Type: application/json" \
  --data '{}'
```

---

## Programmatic API (ESM + Strict TypeScript)

Built from strict TypeScript (`src/strip.ts`, `src/verify.ts`, `worker/index.ts`) with emitted `.d.ts` declarations (`StripOptions`, `StripResult`, `BeaconAudit`, `PolyfillMatch`) and **zero runtime dependencies**:

```ts
import {
  stripCloudflareBeacon,
  auditBeacon,
  DEFAULT_BEACON_URL,
  type StripOptions,
  type StripResult,
  type BeaconAudit,
  type PolyfillMatch,
} from "@roier/faro";

const raw = await fetch(DEFAULT_BEACON_URL).then((r) => r.text());
const options: StripOptions = { endpoint: "/cdn-cgi/rum" };
const result: StripResult = stripCloudflareBeacon(raw, options);

console.log({
  originalBytes: result.originalBytes,
  strippedBytes: result.strippedBytes,
  savedBytes: result.savedBytes,
  matches: result.matches as PolyfillMatch[],     // [{ target, kind, bytes }, ...]
  remainingPolyfills: result.remainingPolyfills,  // []
  hasEndpoint: result.hasEndpoint,                // true
});

// Audit an existing script without mutating it
const report: BeaconAudit = auditBeacon(result.code);
```

For Astro projects, import the built-in strict TypeScript integration from `@roier/faro/astro` (see [`guides/astro.md`](./guides/astro.md)):

```ts
import faroAstro from "@roier/faro/astro";
```

For Shopify Hydrogen storefronts, import the edge-safe strict TypeScript helpers from `@roier/faro/hydrogen` (see [`guides/shopify-hydrogen.md`](./guides/shopify-hydrogen.md)):

```ts
import { getHydrogenBeaconProps } from "@roier/faro/hydrogen";
```

For Vite, SvelteKit, Vue, and React Router apps, import the strict TypeScript Vite plugin from `@roier/faro/vite` (see [`guides/vite.md`](./guides/vite.md)):

```ts
import faroVite from "@roier/faro/vite";
```

For Nuxt 3/4 and Nitro apps, import the edge-safe module and server-route handler from `@roier/faro/nuxt` (see [`guides/nuxt.md`](./guides/nuxt.md)):

```ts
import faroNuxt, { createNitroMetricsHandler } from "@roier/faro/nuxt";
```

For Next.js App Router apps, import the edge-safe config, Server Component, and Route Handler helpers from `@roier/faro/next` (see [`guides/nextjs.md`](./guides/nextjs.md)):

```ts
import {
  withFaroNextHeaders,
  getNextBeaconProps,
  createNextMetricsHandler,
} from "@roier/faro/next";
```

For programmatic framework detection and config/`_headers` scaffolding, import from `@roier/faro/init`:

```ts
import { generateInitPlan, applyInitPlan } from "@roier/faro/init";
```

For programmatic bundle-size budget and tree-shaking checks, import from `@roier/faro/budget`:

```ts
import { runBudgetGate, formatBudgetGateReport } from "@roier/faro/budget";
```

---

## Development, Build & Tests

```bash
npm run typecheck   # Strict TypeScript check (tsgo --noEmit)
npm run build       # Emits dist/{strip,verify,astro,hydrogen,vite,nuxt,next,init,budget}.{mjs,d.ts} & worker/index.js
npm test            # Live Cloudflare beacon.min.js + Worker + CLI (--init/--verify-rum) + Astro + Hydrogen + Vite + Nuxt + Next + Budget suite
npm run budget      # Enforces per-entrypoint raw/gzip budgets & esbuild tree-shaking probes
npm run check       # Runs typecheck + build + test + budget end-to-end
npm run benchmark   # Reproducible raw / gzip / brotli / latency benchmark
```

`npm test` runs automated checks against the **real live** `https://static.cloudflareinsights.com/beacon.min.js` (with an automatic offline fixture fallback), validating syntax with `node --check`, verifying `remainingPolyfills.length === 0`, checking `/cdn-cgi/rum`, and testing both the Cloudflare Worker and CLI end-to-end.

---

## Part of [Roier Lab](https://lab.roier.systems)

Explore the sibling open-source tools in the **[Roier Lab Suite](https://lab.roier.systems)**:

| Tool | What It Does | Live Demo | GitHub |
| :--- | :--- | :--- | :--- |
| **Tono** | Tactile Web Audio micro-sound UI kit — 1-line CDN + HTML attributes, 0 KB assets | [lab.roier.systems/tono](https://lab.roier.systems/tono) | [roier/tono](https://github.com/roier/tono) |
| **Axon** | Declarative YAML/JSON interactive isometric architecture diagrams for React | [lab.roier.systems/axon](https://lab.roier.systems/axon) | [roier/axon](https://github.com/roier/axon) |
| **Tipo** | Zero-CLS self-hosted font metric & CSS fallback override generator | [lab.roier.systems/tipo](https://lab.roier.systems/tipo) | [roier/tipo](https://github.com/roier/tipo) |

## License

MIT — © 2026 [Roier](https://lab.roier.systems/faro)
