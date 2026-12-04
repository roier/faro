# Astro Integration Guide (Static, Hybrid & SSR Builds)

Serve a polyfill-free, first-party `/metrics.js` in **Astro** (v4 & v5, static or `@astrojs/cloudflare` / Node SSR) with an automatic `astro:build:start` integration hook, clean `data-cf-beacon` wiring, strict `Content-Security-Policy` compatibility, and edge caching headers.

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the full story at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.
>
> Deploying on Cloudflare Pages or Vercel Edge without touching `public/`? See [`examples/cloudflare-pages.md`](../examples/cloudflare-pages.md) or [`examples/vercel-edge.md`](../examples/vercel-edge.md).

---

## 1. Refresh `public/metrics.js` on Every Build

### Option A — Built-in `@roier/faro/astro` Integration (Recommended)

Install `@roier/faro` as a devDependency:

```bash
npm install --save-dev github:roier/faro
```

Add `faroAstro()` to `astro.config.mjs` (or `astro.config.ts`). On every `astro build`, the `astro:build:start` hook fetches `beacon.min.js`, strips all guarded legacy polyfills, rewrites the ingest URL to `/cdn-cgi/rum`, validates JavaScript syntax, confirms `0` remaining polyfills, and writes `public/metrics.js` right before Astro copies `public/` into `dist/`:

```ts
// astro.config.ts
import { defineConfig } from "astro/config";
import faroAstro from "@roier/faro/astro";

export default defineConfig({
  integrations: [
    faroAstro({
      // Writes <publicDir>/metrics.js before Astro copies public/ -> dist/
      outFile: "metrics.js",
      endpoint: "/cdn-cgi/rum",
      // Keep an existing committed public/metrics.js if a build runs offline
      fallbackOnNetworkError: true,
    }),
  ],
});
```

### Option B — Zero-Install `prebuild` Hook (`package.json`)

If you prefer not to add a devDependency, invoke Faro's CLI right before `astro build`:

```json
{
  "scripts": {
    "faro:beacon": "npx --yes github:roier/faro --out public/metrics.js",
    "prebuild": "npm run faro:beacon",
    "build": "astro build"
  }
}
```

### Option C — GitHub Actions CI (`uses: roier/faro@v1`)

```yaml
- name: Generate stripped /metrics.js
  uses: roier/faro@v1
  with:
    out: public/metrics.js
    endpoint: /cdn-cgi/rum

- name: Build Astro site
  run: npm run build
```

---

## 2. Wire `data-cf-beacon` Cleanly in Your Layout

### Approach A — Strict-CSP `<script is:inline defer>` Component (Recommended)

In Astro templates, **always add `is:inline`** to external `<script src="/metrics.js">` tags. Without `is:inline`, Astro/Vite treats the `<script>` as a bundled module, strips `defer` or `data-cf-beacon`, or emits a warning for files in `public/`. With `is:inline` + `src="/metrics.js"` (and no inline body), Astro emits the exact tag verbatim — and strict `script-src 'self'` CSP policies allow it with **zero** `'unsafe-inline'`.

Create `src/components/FaroBeacon.astro`:

```astro
---
import { createBeaconAttributes } from "@roier/faro/astro";

interface Props {
  token?: string;
  endpoint?: string;
}

const token = (
  Astro.props.token ??
  import.meta.env.PUBLIC_CF_BEACON_TOKEN ??
  process.env.CF_BEACON_TOKEN ??
  ""
).trim();

const NON_PROD_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app)$|^staging\./i;

const hostname = Astro.url.hostname.toLowerCase();
const isProdHost = hostname.length > 0 && !NON_PROD_HOST_RE.test(hostname);

// For static builds (`import.meta.env.PROD`), `Astro.url.hostname` comes from `site` in astro.config;
// for SSR builds, `Astro.url.hostname` reflects the live request host.
const shouldRender = import.meta.env.PROD && token.length > 0 && isProdHost;
const scriptAttrs = shouldRender
  ? createBeaconAttributes({
      token,
      endpoint: Astro.props.endpoint ?? "/cdn-cgi/rum",
    })
  : null;
---

{scriptAttrs && <script is:inline {...scriptAttrs}></script>}
```

Then include `<FaroBeacon />` inside `<head>` in `src/layouts/BaseLayout.astro`:

```astro
---
import FaroBeacon from "../components/FaroBeacon.astro";
---
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <slot name="head" />
    <FaroBeacon />
  </head>
  <body>
    <slot />
  </body>
</html>
```

> **Static sites (`output: "static"`) with preview URLs:** If you deploy static Astro builds to both `example.com` and preview domains like `*.pages.dev`, add a small external or inline host check or rely on `site: "https://example.com"` in `astro.config.ts` and Cloudflare Web Analytics hostname filtering.

### Approach B — Automatic `head-inline` Injection via `faroAstro()`

If you don't want to touch any `.astro` layout files and your CSP permits inline scripts (or `'unsafe-inline'`), pass `injectBeacon` directly to `faroAstro()`:

```ts
// astro.config.ts
import { defineConfig } from "astro/config";
import faroAstro from "@roier/faro/astro";

export default defineConfig({
  integrations: [
    faroAstro({
      injectBeacon: {
        token: process.env.CF_BEACON_TOKEN ?? "",
        prodOnly: true, // Skips localhost, .pages.dev, .workers.dev, .run.app, staging.*
      },
    }),
  ],
});
```

> **Note:** `injectBeacon` uses Astro's `injectScript("head-inline", ...)` API to append `<script defer src="/metrics.js" data-cf-beacon=...>` on production hosts at runtime. For strict CSP without `'unsafe-inline'` and static HTML inspection with `faro --verify-rum`, prefer **Approach A** (`<FaroBeacon />`).

---

## 3. Configure Cache & MIME Headers for `/metrics.js`

### Static Hosts (Cloudflare Pages / Netlify) — `public/_headers`

Add `public/_headers` so `/metrics.js` is served with explicit JS MIME type, 24-hour edge/browser caching, and `nosniff`:

```text
/metrics.js
  Content-Type: application/javascript; charset=utf-8
  Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400
  X-Content-Type-Options: nosniff
```

### SSR / Node / Cloudflare Workers Middleware (`src/middleware.ts`)

If your Astro site runs in SSR mode (`output: "server"` or `adapter: cloudflare()`), set CSP and `/metrics.js` headers cleanly in `src/middleware.ts`:

```ts
import { defineMiddleware } from "astro:middleware";

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();

  if (context.url.pathname === "/metrics.js") {
    response.headers.set(
      "Content-Type",
      "application/javascript; charset=utf-8",
    );
    response.headers.set(
      "Cache-Control",
      "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
    );
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  }

  if (!response.headers.has("Content-Security-Policy")) {
    response.headers.set(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self'",
        "connect-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
    );
  }

  return response;
});
```

---

## 4. Disable Cloudflare Edge Auto-Injection

Turn off automatic script injection in Cloudflare so Edge stops appending `https://static.cloudflareinsights.com/beacon.min.js` to your HTML while keeping same-origin `/cdn-cgi/rum` active (`HTTP/2 204`).

See the idempotent API script and Dashboard steps in [`examples/disable-auto-inject.md`](../examples/disable-auto-inject.md).

---

## 5. Verify End-to-End After Deploy

Always test with a **Mobile Chrome User-Agent** (Cloudflare suppresses auto-injection for default `curl` User-Agents). Faro's `--verify-rum` verifies HTML, CSP, `/metrics.js` headers & `0` polyfills, and `POST /cdn-cgi/rum?` (`HTTP 204`) in one command:

```bash
npx github:roier/faro --verify-rum https://your-domain.com
```

Or run it in GitHub Actions right after your Astro deploy:

```yaml
- name: Verify live Astro RUM pipeline
  uses: roier/faro@v1
  with:
    out: ""
    verify-rum: https://your-domain.com
```
