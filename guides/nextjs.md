# Next.js Integration Guide (App Router & Static Builds)

Serve a polyfill-free, first-party `/metrics.js` in **Next.js** using the edge-safe **`@roier/faro/next`** adapter (`withFaroNextHeaders()`, `getNextBeaconProps()`, `createNextCspHeader()`, `createNextMetricsHandler()`, and `buildNextBeaconLoaderSnippet()`), strict `Content-Security-Policy` nonce propagation in the App Router, and production-only `<script defer>` rendering.

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the full story at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.
>
> Prefer a standalone Vercel Edge Middleware template instead of `@roier/faro/next`? See [`examples/vercel-edge.md`](../examples/vercel-edge.md).

---

## 1. Serve `/metrics.js`: Build-Time (`public/metrics.js`) or Zero-Build Route Handler

Install `@roier/faro` (or use `npx` / GitHub Actions for zero-install `public/metrics.js` generation):

```bash
npm install github:roier/faro
```

### Option A — Build-Time Generation (`package.json` `prebuild`)

Generating `public/metrics.js` during `prebuild` avoids any runtime proxy overhead or edge cold starts, while validating JavaScript syntax and `0` legacy polyfills before `next build` runs:

```json
{
  "scripts": {
    "faro:beacon": "faro --out public/metrics.js",
    "prebuild": "npm run faro:beacon",
    "build": "next build"
  }
}
```

Or zero-install with `npx`:

```json
{
  "scripts": {
    "faro:beacon": "npx --yes github:roier/faro --out public/metrics.js",
    "prebuild": "npm run faro:beacon",
    "build": "next build"
  }
}
```

### Option B — Zero-Build App Router Route Handler (`app/metrics.js/route.ts`)

If you prefer on-demand stripping and in-memory caching without a `prebuild` step, drop `createNextMetricsHandler()` into `app/metrics.js/route.ts` (works on both Node.js and Next.js Edge Runtime):

```ts
import { createNextMetricsHandler } from "@roier/faro/next";

export const runtime = "edge"; // Optional: works on Node.js runtime too

export const GET = createNextMetricsHandler({
  endpoint: "/cdn-cgi/rum",
  cacheTtlSeconds: 86_400,
});

export const HEAD = GET;
```

### Option C — GitHub Actions CI (`uses: roier/faro@v1`)

If your production builds run in GitHub Actions, generate and verify `public/metrics.js` before `next build`:

```yaml
- name: Generate stripped /metrics.js
  uses: roier/faro@v1
  with:
    out: public/metrics.js
    endpoint: /cdn-cgi/rum

- name: Build Next.js
  run: npm run build
```

> **Git hygiene**: You can add `public/metrics.js` to `.gitignore` if every build environment has outbound HTTPS access to `static.cloudflareinsights.com`, or commit a known-good copy so offline/air-gapped Docker builds still have a verified fallback.

---

## 2. Set Cache & MIME Headers in `next.config.ts`

Wrap your config with `withFaroNextHeaders()` from `@roier/faro/next` so `/metrics.js` is always served with `Content-Type: application/javascript; charset=utf-8`, long-lived `Cache-Control`, and `X-Content-Type-Options: nosniff` (passing `faro --verify-rum` with zero warnings) while preserving any existing `headers()` rules:

```ts
import type { NextConfig } from "next";
import { withFaroNextHeaders } from "@roier/faro/next";

const nextConfig: NextConfig = {
  // your existing Next.js config
};

export default withFaroNextHeaders(nextConfig);
```

---

## 3. Propagate Per-Request CSP Nonces (`middleware.ts`)

Because Faro serves the beacon from first-party `/metrics.js` and sends telemetry to same-origin `/cdn-cgi/rum`, you **never** need to allowlist `https://static.cloudflareinsights.com` or `https://cloudflareinsights.com` in your `Content-Security-Policy`.

Generate a per-request nonce in `middleware.ts` and forward it via `x-nonce` using `createNextCspHeader()`:

```ts
import { NextResponse, type NextRequest } from "next/server";
import { createNextCspHeader } from "@roier/faro/next";

export function middleware(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = createNextCspHeader({ nonce });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|metrics\\.js).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
```

> **Static export (`output: "export"`) / ISR pages without nonces**: Omit `'strict-dynamic'` and `'nonce-...'` and keep `script-src 'self'; connect-src 'self'`. Both `/metrics.js` and `POST /cdn-cgi/rum?` are strictly same-origin.

---

## 4. Production-Only `<script defer>` in `app/layout.tsx`

Use `getNextBeaconProps()` from `@roier/faro/next` in your Server Component `app/layout.tsx`. It automatically:

- Reads `x-forwarded-host` / `host` and suppresses the beacon on `localhost`, `.local`, `.test`, `.vercel.app`, `.pages.dev`, `.workers.dev`, `.run.app`, and `staging.*` / `preview.*` hosts (with optional `allowedHosts` / `excludeHosts`).
- Reads `x-nonce` from `await headers()` and attaches `nonce={...}` cleanly.
- Reads `CF_BEACON_TOKEN` (or `PUBLIC_CF_BEACON_TOKEN` / `NEXT_PUBLIC_CF_BEACON_TOKEN`) on the server so no client env prefix is required.

```tsx
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { getNextBeaconProps } from "@roier/faro/next";

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const beaconProps = getNextBeaconProps({
    headers: await headers(),
    enabled: process.env.NODE_ENV === "production",
    // Optional explicit host allowlist:
    // allowedHosts: ["example.com", "*.example.com"],
  });

  return (
    <html lang="en">
      <head>{beaconProps ? <script {...beaconProps} /> : null}</head>
      <body>{children}</body>
    </html>
  );
}
```

### Static Export (`output: "export"`)

For purely static Next.js exports where `headers()` is unavailable at request time, use `buildNextBeaconLoaderSnippet()` to emit a production-host-guarded inline loader:

```tsx
import { buildNextBeaconLoaderSnippet } from "@roier/faro/next";

const loaderSnippet =
  process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_CF_BEACON_TOKEN
    ? buildNextBeaconLoaderSnippet({
        token: process.env.NEXT_PUBLIC_CF_BEACON_TOKEN,
      })
    : null;

// Inside <head>:
{loaderSnippet ? (
  <script dangerouslySetInnerHTML={{ __html: loaderSnippet }} />
) : null}
```

### Environment Variable

Set `CF_BEACON_TOKEN` in your production hosting environment (find your zone's `site_token` in Cloudflare Dashboard -> **Web Analytics** -> **Manage site** -> **JS Snippet**):

```bash
CF_BEACON_TOKEN=your_cloudflare_web_analytics_site_token
```

> **Why native `<script defer>` instead of `next/script`?**
> Cloudflare's beacon reads its configuration synchronously from `document.currentScript.getAttribute("data-cf-beacon")` when executed. Rendering `<script defer>` directly in Server Component HTML ensures the attribute is always attached, avoids client-side script loader overhead, and plays cleanly with `'strict-dynamic'` nonces.

---

## 5. Disable Cloudflare Edge Auto-Injection

Turn off automatic script injection in Cloudflare so Edge stops appending `https://static.cloudflareinsights.com/beacon.min.js` to your HTML while keeping the same-origin `/cdn-cgi/rum` collector active (`HTTP/2 204`).

See the idempotent API script and Dashboard steps in [`examples/disable-auto-inject.md`](../examples/disable-auto-inject.md).

---

## 6. Verify End-to-End After Deploy

Always test with a **Mobile Chrome User-Agent** (Cloudflare suppresses auto-injection for default `curl` User-Agents). Faro's `--verify-rum` checks HTML, CSP (`'strict-dynamic'` + `nonce` + `connect-src`), `/metrics.js` headers & `0` polyfills, and `POST /cdn-cgi/rum?` (`HTTP 204`) in one command:

```bash
npx github:roier/faro --verify-rum https://your-domain.com
```

For machine-readable CI gating, add `--json` or run the reusable GitHub Action post-deploy:

```yaml
- name: Verify live Next.js RUM pipeline
  uses: roier/faro@v1
  with:
    out: ""
    verify-rum: https://your-domain.com
```
