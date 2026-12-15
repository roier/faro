# Vite, SvelteKit, Vue & React Router Integration Guide

Serve a polyfill-free, first-party `/metrics.js` in any **Vite** project — including **React**, **Vue**, **Svelte / SvelteKit**, **React Router v7**, and **Solid** — using the zero-dependency `@roier/faro/vite` plugin (`dist/vite.mjs`).

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the full story at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.
>
> Deploying on Cloudflare Pages, Netlify Edge, or Vercel Edge without touching `vite.config.ts`? See [`examples/cloudflare-pages.md`](../examples/cloudflare-pages.md), [`examples/netlify-edge.md`](../examples/netlify-edge.md), or [`examples/vercel-edge.md`](../examples/vercel-edge.md).

---

## 1. Install & Enable `faroVite()` in `vite.config.ts`

Install `@roier/faro` as a `devDependency`:

```bash
npm install --save-dev github:roier/faro
```

Add `faroVite()` to `vite.config.ts`:

```ts
// vite.config.ts
import { defineConfig } from "vite";
import faroVite from "@roier/faro/vite";

export default defineConfig({
  plugins: [
    faroVite({
      // Emits dist/metrics.js in client builds (skips server/SSR bundles by default)
      outFile: "metrics.js",
      endpoint: "/cdn-cgi/rum",
      // Serves /metrics.js in `vite dev` and `vite preview`
      serveInDev: true,
      // Optional: inject a production-guarded <script> into index.html
      injectBeacon: {
        token: process.env.VITE_CF_BEACON_TOKEN ?? "",
        prodOnly: true,
      },
    }),
  ],
});
```

What `faroVite()` does automatically:

1. **In `vite build`**: fetches `beacon.min.js`, strips all guarded legacy polyfills, rewrites the ingest URL to `/cdn-cgi/rum`, validates JavaScript syntax via `node:vm`, asserts `0` remaining polyfills, and emits `metrics.js` cleanly via Rollup `this.emitFile()` (respecting Vite `base` paths and skipping SSR server bundles unless `emitInSsr: true`).
2. **In `vite dev` & `vite preview`**: serves `/metrics.js` from an in-memory deduplicated cache with `Content-Type: application/javascript; charset=utf-8`, `Cache-Control`, and `X-Content-Type-Options: nosniff` so local `faro --verify` checks pass before deploying.
3. **Offline / Docker fallback**: if upstream fetch fails during a build and `public/metrics.js` (or a custom `fallbackPath`) exists on disk, Faro emits that fallback with a warning instead of breaking the build (`fallbackOnNetworkError: true`).

---

## 2. Strict CSP vs. Production-Guarded Injection

### Approach A — Strict CSP (`script-src 'self'`, Zero `'unsafe-inline'`)

When your `index.html` or CDN enforces a strict `Content-Security-Policy` without `'unsafe-inline'`, set `prodOnly: false` so `transformIndexHtml` emits an external `<script defer>` tag (or add the tag manually in `index.html`):

```ts
faroVite({
  injectBeacon: {
    token: "YOUR_SITE_TOKEN",
    prodOnly: false, // Emits <script defer src="/metrics.js" data-cf-beacon='...'>
    // nonce: "__CSP_NONCE__", // Optional placeholder replaced at edge/server
  },
});
```

Or hardcode the external tag directly in `index.html` (Vite ignores external `public/` / emitted asset paths without bundling them):

```html
<script
  defer
  src="/metrics.js"
  data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
></script>
```

### Approach B — Production-Guarded SPA Injection (`prodOnly: true`, Default)

If your static SPA ships the same `dist/index.html` to `localhost`, `*.pages.dev`, `*.vercel.app`, `*.netlify.app`, and production domains, `prodOnly: true` (the default) injects a tiny host-checked loader so preview traffic never pollutes your production analytics:

```ts
faroVite({
  injectBeacon: {
    token: "YOUR_SITE_TOKEN",
    prodOnly: true,
    excludeHosts: ["beta.example.com"],
  },
});
```

---

## 3. SvelteKit (`vite.config.ts` + `src/hooks.server.ts`)

SvelteKit runs two Vite passes (`client` and `ssr`) and manages HTML via `src/app.html` rather than `index.html`. Leave `injectBeacon` unset in `vite.config.ts` — `faroVite()` automatically skips the SSR bundle (`emitInSsr: false`) and emits `metrics.js` into the client assets:

```ts
// vite.config.ts
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
import faroVite from "@roier/faro/vite";

export default defineConfig({
  plugins: [
    sveltekit(),
    faroVite({
      outFile: "metrics.js",
      endpoint: "/cdn-cgi/rum",
    }),
  ],
});
```

In `src/app.html`, include the first-party `<script defer>` tag (with `%sveltekit.nonce%` if using SvelteKit's `csp` config, or conditionally render it in `+layout.svelte` / `hooks.server.ts` using `createViteBeaconAttributes`):

```html
<!doctype html>
<html lang="en">
  <head>
    %sveltekit.head%
    <script
      defer
      nonce="%sveltekit.nonce%"
      src="/metrics.js"
      data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
    ></script>
  </head>
  <body>
    <div style="display: contents">%sveltekit.body%</div>
  </body>
</html>
```

Or build the exact attribute object in strict TypeScript on the server with `createViteBeaconAttributes()` from `@roier/faro/vite`:

```ts
import { createViteBeaconAttributes } from "@roier/faro/vite";

const attrs = createViteBeaconAttributes({
  token: env.CF_BEACON_TOKEN,
  endpoint: "/cdn-cgi/rum",
  nonce: event.locals.nonce,
});
```

---

## 4. Vue & React Router v7 (Subpath `base` & `_headers`)

If your Vite app deploys under a subpath (`base: "/docs/"`), `faroVite()` automatically resolves `scriptPath` to `/docs/metrics.js` in both dev middleware and `transformIndexHtml` (unless you override `scriptPath` explicitly).

For static hosts like **Cloudflare Pages** or **Netlify**, add `public/_headers` so `/metrics.js` ships with immutable-friendly edge cache headers and `X-Content-Type-Options: nosniff`:

```text
/metrics.js
  Content-Type: application/javascript; charset=utf-8
  Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400
  X-Content-Type-Options: nosniff
```

And remember to **disable Cloudflare Edge auto-injection** while keeping `/cdn-cgi/rum` enabled — see [`examples/disable-auto-inject.md`](../examples/disable-auto-inject.md).

---

## 5. Verify Locally & Post-Deploy

```bash
# 1. Verify the local Vite preview server serves a clean /metrics.js
npx vite preview --port 4173 &
npx github:roier/faro --verify http://127.0.0.1:4173/metrics.js

# 2. Full end-to-end production check (Mobile Chrome UA HTML + CSP + /metrics.js headers + POST /cdn-cgi/rum? -> HTTP 204)
npx github:roier/faro --verify-rum https://example.com
```
