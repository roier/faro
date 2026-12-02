# Vercel Edge Middleware & Route Handler Template

Serve a stripped, first-party `/metrics.js` at the **Vercel Edge** using either a Next.js App Router Edge Route Handler (`app/metrics.js/route.ts`) or standalone Vercel Edge Middleware (`middleware.ts`).

## 1. Install `@roier/faro`

```bash
npm install github:roier/faro
```

## Option A — Next.js App Router Edge Route Handler (`app/metrics.js/route.ts`)

```ts
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "@roier/faro";

export const runtime = "edge";

const CACHE_CONTROL =
  "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400";

async function buildBeaconResponse(includeBody: boolean): Promise<Response> {
  const upstreamRes = await fetch(DEFAULT_BEACON_URL, {
    next: { revalidate: 86400 },
  } as RequestInit);

  if (!upstreamRes.ok) {
    return new Response(
      `/* faro: upstream returned HTTP ${upstreamRes.status} */`,
      {
        status: 502,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const rawSource = await upstreamRes.text();
  const { code, savedBytes, strippedCount } = stripCloudflareBeacon(rawSource, {
    endpoint: DEFAULT_ENDPOINT,
  });

  return new Response(includeBody ? code : null, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Faro-Stripped": String(strippedCount),
      "X-Faro-Saved-Bytes": String(savedBytes),
    },
  });
}

export async function GET(): Promise<Response> {
  return buildBeaconResponse(true);
}

export async function HEAD(): Promise<Response> {
  return buildBeaconResponse(false);
}
```

## Option B — Framework-Agnostic Vercel Edge Middleware (`middleware.ts`)

Works on any static site, Astro, Remix, Vite, or Next.js project deployed on Vercel:

```ts
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "@roier/faro";

export const config = {
  matcher: "/metrics.js",
};

const CACHE_CONTROL =
  "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400";

export default async function middleware(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const upstreamRes = await fetch(DEFAULT_BEACON_URL);
  if (!upstreamRes.ok) {
    return new Response(
      `/* faro: upstream returned HTTP ${upstreamRes.status} */`,
      {
        status: 502,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const rawSource = await upstreamRes.text();
  const { code, savedBytes, strippedCount } = stripCloudflareBeacon(rawSource, {
    endpoint: DEFAULT_ENDPOINT,
  });

  return new Response(request.method === "HEAD" ? null : code, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Faro-Stripped": String(strippedCount),
      "X-Faro-Saved-Bytes": String(savedBytes),
    },
  });
}
```

> **Note on `/cdn-cgi/rum`**: When your Vercel domain is proxied behind Cloudflare (orange-cloud), same-origin `POST /cdn-cgi/rum?` is handled automatically by Cloudflare Edge (`HTTP/2 204`). If your domain points directly to Vercel without Cloudflare proxy, pass `endpoint: "https://cloudflareinsights.com/cdn-cgi/rum"` to `stripCloudflareBeacon` and omit `send.to` in `data-cf-beacon`.

## 2. Load First-Party `/metrics.js` in Your HTML

```html
<script
  defer
  src="/metrics.js"
  data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
></script>
```

> Make sure Cloudflare Edge auto-injection is disabled while keeping `/cdn-cgi/rum` active — see [`examples/disable-auto-inject.md`](./disable-auto-inject.md).

## 3. Verify After Deploy

```bash
npx github:roier/faro --verify-rum https://your-domain.com
```
