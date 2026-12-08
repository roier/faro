# Shopify Hydrogen Integration Guide (Oxygen, Cloud Run & Cloudflare)

Serve a polyfill-free, first-party `/metrics.js` in **Shopify Hydrogen** (Remix / React Router v7 on Shopify Oxygen, Cloud Run, or Node) using `@roier/faro/hydrogen`, `CF_BEACON_TOKEN` environment wiring, Hydrogen's `useNonce()` strict CSP support, and production host allowlisting in `app/root.tsx`.

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the full story at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.
>
> Prefer an edge Worker route instead of generating `public/metrics.js` at build time? See [`worker/wrangler.toml`](../worker/wrangler.toml) or [`examples/cloudflare-pages.md`](../examples/cloudflare-pages.md).

---

## 1. Generate `public/metrics.js` During Build

Install `@roier/faro` (edge-safe, **zero** runtime dependencies):

```bash
npm install github:roier/faro
```

Generate a syntax-checked, polyfill-free `public/metrics.js` before `shopify hydrogen build` (or in your `Dockerfile` / `prebuild` script) so Vite/Hydrogen copies it into `dist/client/metrics.js`:

### Option A — `package.json` `prebuild` Hook

```json
{
  "scripts": {
    "faro:beacon": "faro --out public/metrics.js",
    "prebuild": "npm run faro:beacon",
    "build": "shopify hydrogen build --codegen"
  }
}
```

### Option B — Zero-Install `npx` or GitHub Actions CI (`uses: roier/faro@v1`)

```yaml
- name: Generate stripped /metrics.js
  uses: roier/faro@v1
  with:
    out: public/metrics.js
    endpoint: /cdn-cgi/rum

- name: Build Hydrogen storefront
  run: npm run build
```

> **Offline / air-gapped Docker builds**: Keep a verified `public/metrics.js` committed as a fallback or run `faro --out public/metrics.js` in your CI builder stage before `docker build`.

---

## 2. Configure `CF_BEACON_TOKEN` Environment Wiring

Store your Cloudflare Web Analytics `site_token` in `CF_BEACON_TOKEN` (found in Cloudflare Dashboard -> **Web Analytics** -> **Manage site** -> **JS Snippet**):

```bash
# Production environment (Shopify Oxygen Environment Variables / Cloud Run / .env)
CF_BEACON_TOKEN=your_cloudflare_web_analytics_site_token
```

Extend your Hydrogen `Env` TypeScript declaration (`env.d.ts` or `app/lib/context.ts`) if needed:

```ts
// env.d.ts
import type { HydrogenEnv } from "@shopify/hydrogen";

declare global {
  interface Env extends HydrogenEnv {
    CF_BEACON_TOKEN?: string;
    PUBLIC_CF_BEACON_TOKEN?: string;
  }
}
```

> Keeping the token in `CF_BEACON_TOKEN` (server-only) and resolving `beaconProps` in `root.tsx`'s `loader` guarantees preview/staging responses never even serialize the production token into HTML.

---

## 3. Keep Hydrogen's `createContentSecurityPolicy()` Strict

Because Faro serves `/metrics.js` from your storefront origin and posts telemetry to same-origin `/cdn-cgi/rum`, you **do not** need `https://static.cloudflareinsights.com` or `https://cloudflareinsights.com` in your CSP.

In `app/entry.server.tsx`, ensure `'self'` is allowed for scripts and `connectSrc` (which Hydrogen enables by default):

```tsx
import { createContentSecurityPolicy } from "@shopify/hydrogen";
import type { AppLoadContext, EntryContext } from "@shopify/remix-oxygen";
import { RemixServer } from "@remix-run/react";
import { renderToReadableStream } from "react-dom/server";

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  remixContext: EntryContext,
  context: AppLoadContext,
) {
  const { nonce, header, NonceProvider } = createContentSecurityPolicy({
    shop: {
      checkoutDomain: context.env.PUBLIC_CHECKOUT_DOMAIN,
      storeDomain: context.env.PUBLIC_STORE_DOMAIN,
    },
    // Same-origin /metrics.js and /cdn-cgi/rum need only 'self' + nonce
    scriptSrc: ["'self'"],
    connectSrc: ["'self'"],
  });

  const body = await renderToReadableStream(
    <NonceProvider>
      <RemixServer context={remixContext} url={request.url} nonce={nonce} />
    </NonceProvider>,
    {
      nonce,
      signal: request.signal,
      onError(error) {
        console.error(error);
        responseStatusCode = 500;
      },
    },
  );

  responseHeaders.set("Content-Type", "text/html");
  responseHeaders.set("Content-Security-Policy", header);

  return new Response(body, {
    headers: responseHeaders,
    status: responseStatusCode,
  });
}
```

---

## 4. Wire `useNonce()` and Host Allowlisting in `app/root.tsx`

Import `getHydrogenBeaconProps` from `@roier/faro/hydrogen` inside `app/root.tsx`.

- `getHydrogenBeaconProps()` reads `CF_BEACON_TOKEN` (or `PUBLIC_CF_BEACON_TOKEN`) from `context.env`.
- It inspects `x-forwarded-host`, `host`, and `request.url` and automatically suppresses the beacon on `localhost`, `127.0.0.1`, `.local`, `.test`, `.myshopify.dev` (Oxygen previews), `.run.app`, `.pages.dev`, `.workers.dev`, `staging.*`, and `preview.*`.
- Pass `allowedHosts` to restrict analytics strictly to your canonical production domains (supporting exact hosts and `*.example.com` wildcards).
- Render `<script {...data.beaconProps} nonce={nonce} />` in `Layout` using Hydrogen's `useNonce()` hook so strict CSP nonces pass cleanly.

```tsx
// app/root.tsx
import { getHydrogenBeaconProps } from "@roier/faro/hydrogen";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLoaderData } from "@remix-run/react";
import { useNonce } from "@shopify/hydrogen";
import type { LoaderFunctionArgs } from "@shopify/remix-oxygen";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const beaconProps = getHydrogenBeaconProps({
    env: context.env,
    request,
    // Restrict strictly to production storefront host(s)
    allowedHosts: ["yourstore.com", "www.yourstore.com"],
    endpoint: "/cdn-cgi/rum",
    scriptSrc: "/metrics.js",
  });

  return {
    beaconProps,
  };
}

export function Layout({ children }: { children?: React.ReactNode }) {
  const nonce = useNonce();
  const data = useLoaderData<typeof loader>();

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <Meta />
        <Links />
        {data?.beaconProps ? <script {...data.beaconProps} nonce={nonce} /> : null}
      </head>
      <body>
        {children}
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
```

> **Note on `isProductionBeaconHost()`**: If you prefer rendering directly from `env` in a shared helper, `@roier/faro/hydrogen` also exports `isProductionBeaconHost()`, `resolveHydrogenBeaconToken()`, `createBeaconScriptAttributes()`, and `METRICS_RESPONSE_HEADERS` with full TypeScript declarations (`dist/hydrogen.d.ts`).

---

## 5. Cache & MIME Headers for `/metrics.js`

Serve `/metrics.js` with `Content-Type: application/javascript; charset=utf-8`, 24-hour caching, and `X-Content-Type-Options: nosniff`:

### Shopify Oxygen / Cloudflare Pages (`public/_headers`)

```text
/metrics.js
  Content-Type: application/javascript; charset=utf-8
  Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400
  X-Content-Type-Options: nosniff
```

### Custom Node / Express Server (`server.ts` on Cloud Run / Fly.io)

```ts
import { METRICS_RESPONSE_HEADERS } from "@roier/faro/hydrogen";
import express from "express";

const app = express();

app.use(
  "/metrics.js",
  express.static("dist/client/metrics.js", {
    setHeaders(res) {
      for (const [key, value] of Object.entries(METRICS_RESPONSE_HEADERS)) {
        res.setHeader(key, value);
      }
    },
  }),
);
```

---

## 6. Disable Cloudflare Edge Auto-Injection

Turn off automatic script injection in Cloudflare so Edge stops appending `https://static.cloudflareinsights.com/beacon.min.js` to your storefront HTML while keeping same-origin `/cdn-cgi/rum` active (`HTTP/2 204`).

See the idempotent API script and Dashboard steps in [`examples/disable-auto-inject.md`](../examples/disable-auto-inject.md).

---

## 7. Verify End-to-End After Deploy

Always test with a **Mobile Chrome User-Agent** (Cloudflare suppresses Edge auto-injection for default `curl` User-Agents). Faro's `--verify-rum` validates HTML + CSP nonces, `/metrics.js` headers & `0` legacy polyfills, and `POST /cdn-cgi/rum?` (`HTTP 204`) in one run:

```bash
npx github:roier/faro --verify-rum https://yourstore.com
```

Or run it in GitHub Actions right after deploying Oxygen or Cloud Run:

```yaml
- name: Verify live Hydrogen RUM pipeline
  uses: roier/faro@v1
  with:
    out: ""
    verify-rum: https://yourstore.com
```
