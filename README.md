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

# Faro

**Fix Lighthouse "Legacy JavaScript" with Cloudflare Web Analytics — Framework-Agnostic Cloudflare Worker + Zero-Dependency CLI.**

Cloudflare's default edge-injected `https://static.cloudflareinsights.com/beacon.min.js` bundles guarded ES legacy polyfills (`Array.prototype.at`, `Array.prototype.findLast`, `Array.prototype.includes`, `Object.hasOwn`, etc.). Those polyfills trigger Lighthouse's **Legacy JavaScript** audit and knock Performance from **100** down to **99** — even on otherwise spotless sites.

**Faro** strips every guarded legacy polyfill cleanly using balanced delimiter parsing, rewrites the ingest endpoint to same-origin `/cdn-cgi/rum`, and lets you serve a clean first-party `/metrics.js` in **any stack** (WordPress, Webflow, Shopify Liquid, static HTML, Rails, Go, Next.js, Remix, Hydrogen, Astro).

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the engineering deep dive: **[How Faro Was Built](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.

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

Generate a clean `public/metrics.js` during your build step — works with Node.js >= 18 and requires **zero** dependencies:

```bash
npx github:roier/faro --out public/metrics.js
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
| `--json` | `false` | Emit machine-readable JSON output |
| `-h, --help` | — | Show CLI help |

---

## Complete 3-Step Setup

### Step 1: Serve `/metrics.js`

Deploy the **Cloudflare Worker** on `<yourdomain>/metrics.js` (Mode 1), or generate `public/metrics.js` during build with the **CLI** (Mode 2).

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
- **Cloudflare API**:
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

## Programmatic API (ESM + TypeScript)

```ts
import {
  stripCloudflareBeacon,
  auditBeacon,
  DEFAULT_BEACON_URL,
} from "@roier/faro";

const raw = await fetch(DEFAULT_BEACON_URL).then((r) => r.text());
const result = stripCloudflareBeacon(raw, { endpoint: "/cdn-cgi/rum" });

console.log({
  originalBytes: result.originalBytes,
  strippedBytes: result.strippedBytes,
  savedBytes: result.savedBytes,
  remainingPolyfills: result.remainingPolyfills, // []
  hasEndpoint: result.hasEndpoint,               // true
});

// Audit an existing script without mutating it
const report = auditBeacon(result.code);
```

---

## Development & Tests

```bash
npm test
```

Runs automated tests against the **real live** `https://static.cloudflareinsights.com/beacon.min.js` (with an automatic offline fixture fallback), validating syntax with `node --check`, verifying `remainingPolyfills.length === 0`, checking `/cdn-cgi/rum`, and testing both the Cloudflare Worker and CLI end-to-end.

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
