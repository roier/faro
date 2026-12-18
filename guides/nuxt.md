# Nuxt 3/4 & Nitro Integration Guide

Serve a polyfill-free, first-party `/metrics.js` in **Nuxt 3 / Nuxt 4** and standalone **Nitro** apps across Node.js, Cloudflare Workers/Pages, Vercel, Netlify, Deno, and Bun using the zero-dependency `@roier/faro/nuxt` adapter (`dist/nuxt.mjs`).

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the engineering deep dive at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.

---

## 1. Install `@roier/faro`

```bash
npm install github:roier/faro
```

---

## 2. Option A — Nuxt Module (`nuxt.config.ts`)

Add `faroNuxt()` to `modules` in `nuxt.config.ts` (or pass `["@roier/faro/nuxt", { ... }]`). Faro registers a Nitro virtual route handler at `/metrics.js`, attaches `Cache-Control` + `X-Content-Type-Options: nosniff` `routeRules`, automatically prerenders `/metrics.js` when `ssr: false` / `nuxt generate` is used, and optionally wires `<head>` beacon loading:

```ts
// nuxt.config.ts
import faroNuxt from "@roier/faro/nuxt";

export default defineNuxtConfig({
  modules: [
    faroNuxt({
      endpoint: "/cdn-cgi/rum",
      // Optional: automatically injects a production-guarded loader into app.head.script
      token: process.env.NUXT_PUBLIC_CF_BEACON_TOKEN,
      prodOnly: true,
      excludeHosts: ["staging.example.com"],
    }),
  ],
});
```

### Static Prerendering (`nuxt generate`)

When `ssr: false` (or `prerender: true` in `faroNuxt(...)`), Faro adds `/metrics.js` to Nitro's `prerender.routes` so `npx nuxt generate` writes a clean, polyfill-free `.output/public/metrics.js` static file alongside your HTML.

### Subpath Deployments (`app.baseURL`)

If your Nuxt app is served from a subpath (e.g. `app: { baseURL: "/docs/" }`), Nitro mounts the `/metrics.js` handler under `/docs/metrics.js` automatically and `faroNuxt()` sets `<script src="/docs/metrics.js">` in `app.head.script`.

---

## 3. Option B — Explicit Nitro Server Route (`server/routes/metrics.js.ts`)

For standalone **Nitro** apps or when you want explicit control over caching, stale fallbacks, or custom upstream sources in Nuxt, create `server/routes/metrics.js.ts` (or `routes/metrics.js.ts` in Nitro):

```ts
// server/routes/metrics.js.ts
import { defineEventHandler } from "h3";
import { createNitroMetricsHandler } from "@roier/faro/nuxt";

export default defineEventHandler(
  createNitroMetricsHandler({
    endpoint: "/cdn-cgi/rum",
    cacheTtlSeconds: 86_400,
    // Optional cold-cache fallback if upstream beacon.min.js is unreachable
    // fallbackCode: "/* cached beacon */",
  }),
);
```

`createNitroMetricsHandler()` is 100% edge-safe (zero `node:*` imports), deduplicates concurrent upstream fetches, handles `GET` and `HEAD` (returning `405` for other methods), serves stale cached output if upstream errors, and returns:

```http
Content-Type: application/javascript; charset=utf-8
Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400
X-Content-Type-Options: nosniff
X-Faro-Stripped-Count: 3
X-Faro-Saved-Bytes: 778
X-Faro-Fallback: 0
```

---

## 4. Strict CSP & Per-Request Nonces (`app.vue` / `nuxt-security`)

For strict `Content-Security-Policy` headers without `'unsafe-inline'`:

### Approach 1 — SSR Per-Request Nonce & Host Guard (`app.vue`)

Disable automatic head injection (`injectHead: false`) and use `getNuxtBeaconHeadScript()` inside `app.vue` with Nuxt's `useRequestEvent()` and `useHead()`. It automatically resolves the request host (`x-forwarded-host`, `host`, `req.url`), blocks `localhost` / preview domains (`*.pages.dev`, `*.workers.dev`, `*.vercel.app`, `*.netlify.app`, `*.run.app`), and reads `event.context.security.nonce` when using `nuxt-security`:

```vue
<!-- app.vue -->
<script setup lang="ts">
import { getNuxtBeaconHeadScript } from "@roier/faro/nuxt";

const config = useRuntimeConfig();
const event = import.meta.server ? useRequestEvent() : null;

const beaconScript = getNuxtBeaconHeadScript({
  token: config.public.cfBeaconToken,
  event,
  allowedHosts: ["example.com", "www.example.com"],
  // Optional manual nonce override (auto-reads event.context.security.nonce if omitted)
  // nonce: useNonce(),
});

if (beaconScript) {
  useHead({
    script: [beaconScript],
  });
}
</script>
```

### Approach 2 — Static External `<script defer>` (`prodOnly: false`)

If your CDN or `nuxt-security` manages CSP and you want a pure external tag via `faroNuxt()`:

```ts
// nuxt.config.ts
import faroNuxt from "@roier/faro/nuxt";

export default defineNuxtConfig({
  modules: [
    faroNuxt({
      token: process.env.NUXT_PUBLIC_CF_BEACON_TOKEN,
      prodOnly: false, // Emits external <script defer src="/metrics.js" data-cf-beacon='...'>
    }),
  ],
});
```

---

## 5. Disable Cloudflare Auto-Injection & Verify Live

Disable automatic Edge script injection in Cloudflare Web Analytics (keeping `/cdn-cgi/rum` active — see [`examples/disable-auto-inject.md`](../examples/disable-auto-inject.md)), then verify your live deployment with a Mobile Chrome User-Agent:

```bash
npx github:roier/faro --verify-rum https://example.com
```

Expected result:
- HTML includes `/metrics.js` (and **0** occurrences of `static.cloudflareinsights.com/beacon.min.js`)
- `/metrics.js` returns `HTTP 200`, `application/javascript; charset=utf-8`, `Cache-Control`, and **0** legacy polyfills
- `POST /cdn-cgi/rum?` returns `HTTP 204`
