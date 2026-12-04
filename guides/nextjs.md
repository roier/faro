# Next.js Integration Guide (App Router & Static Builds)

Serve a polyfill-free, first-party `/metrics.js` in **Next.js** with build-time generation into `public/metrics.js`, strict `Content-Security-Policy` nonce propagation in the App Router, and production-only `<script defer>` rendering.

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the full story at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.
>
> Prefer a zero-build Edge Route Handler instead of generating `public/metrics.js` at build time? See [`examples/vercel-edge.md`](../examples/vercel-edge.md).

---

## 1. Generate `public/metrics.js` at Build Time

Generating `/metrics.js` during `prebuild` avoids any runtime proxy overhead or edge cold starts, while validating JavaScript syntax and `0` legacy polyfills before your Next.js build runs.

### Option A — Zero-Install `npx` Hook (`package.json`)

```json
{
  "scripts": {
    "faro:beacon": "npx --yes github:roier/faro --out public/metrics.js",
    "prebuild": "npm run faro:beacon",
    "build": "next build"
  }
}
```

### Option B — Pinned DevDependency

```bash
npm install --save-dev github:roier/faro
```

```json
{
  "scripts": {
    "faro:beacon": "faro --out public/metrics.js",
    "prebuild": "npm run faro:beacon",
    "build": "next build"
  }
}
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

Next.js serves files from `public/` automatically, but configuring explicit headers guarantees long-lived CDN/browser caching and `X-Content-Type-Options: nosniff` (passing `faro --verify-rum` with zero warnings):

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/metrics.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value:
              "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
```

---

## 3. Propagate Per-Request CSP Nonces (`middleware.ts`)

Because Faro serves the beacon from first-party `/metrics.js` and sends telemetry to same-origin `/cdn-cgi/rum`, you **never** need to allowlist `https://static.cloudflareinsights.com` or `https://cloudflareinsights.com` in your `Content-Security-Policy`.

Generate a per-request nonce in `middleware.ts` and forward it via `x-nonce`:

```ts
import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "connect-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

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

Use a small host guard so Cloudflare Web Analytics never fires on `localhost`, preview deployments (`.vercel.app`, `.run.app`), or staging domains — and read `CF_BEACON_TOKEN` on the server so no `NEXT_PUBLIC_` prefix is needed.

Render a native `<script defer>` element directly inside `<head>` so `data-cf-beacon` is guaranteed to be present in the initial HTML without extra client hydration overhead:

```tsx
import { headers } from "next/headers";
import type { ReactNode } from "react";

const NON_PROD_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0)$|\.(?:local|test|vercel\.app|run\.app|pages\.dev)$|^staging\./i;

function isProductionHost(hostHeader: string | null): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(":")[0]?.trim().toLowerCase() ?? "";
  return hostname.length > 0 && !NON_PROD_HOST_RE.test(hostname);
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const headerStore = await headers();
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const cfBeaconToken = process.env.CF_BEACON_TOKEN?.trim();

  const shouldLoadBeacon =
    process.env.NODE_ENV === "production" &&
    Boolean(cfBeaconToken) &&
    isProductionHost(host);

  return (
    <html lang="en">
      <head>
        {shouldLoadBeacon && cfBeaconToken ? (
          <script
            defer
            nonce={nonce}
            src="/metrics.js"
            data-cf-beacon={JSON.stringify({
              token: cfBeaconToken,
              send: { to: "/cdn-cgi/rum" },
            })}
          />
        ) : null}
      </head>
      <body>{children}</body>
    </html>
  );
}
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
