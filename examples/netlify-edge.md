# Netlify Edge Functions Template (`netlify/edge-functions/metrics.ts`)

Serve a stripped, first-party `/metrics.js` directly from a **Netlify Edge Function** (Deno runtime, Web-standard APIs) with durable CDN caching and `X-Faro-Saved-Bytes` diagnostics.

## 1. Install `@roier/faro`

```bash
npm install github:roier/faro
```

## 2. Create `netlify/edge-functions/metrics.ts`

```ts
import type { Config, Context } from "@netlify/edge-functions";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "@roier/faro";

const BROWSER_CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";
const CDN_CACHE_CONTROL =
  "public, durable, max-age=86400, stale-while-revalidate=86400";

export default async function handler(
  request: Request,
  _context: Context,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const upstreamRes = await fetch(DEFAULT_BEACON_URL, {
    headers: { Accept: "application/javascript" },
  });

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
      "Cache-Control": BROWSER_CACHE_CONTROL,
      "Netlify-CDN-Cache-Control": CDN_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Faro-Stripped": String(strippedCount),
      "X-Faro-Saved-Bytes": String(savedBytes),
    },
  });
}

export const config: Config = {
  path: "/metrics.js",
  cache: "manual",
};
```

> **Note on `/cdn-cgi/rum`**: If your domain is proxied through Cloudflare in front of Netlify, same-origin `POST /cdn-cgi/rum?` is handled automatically by Cloudflare Edge (`HTTP/2 204`). If you are not proxying through Cloudflare (DNS-only), set `endpoint: "https://cloudflareinsights.com/cdn-cgi/rum"` in `stripCloudflareBeacon` and omit `send.to` in `data-cf-beacon`.

## 3. Load First-Party `/metrics.js` in Your HTML

```html
<script
  defer
  src="/metrics.js"
  data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
></script>
```

> Make sure Cloudflare Edge auto-injection is disabled while keeping `/cdn-cgi/rum` active — see [`examples/disable-auto-inject.md`](./disable-auto-inject.md).

## 4. Verify After Deploy

```bash
npx github:roier/faro --verify-rum https://your-domain.com
```
