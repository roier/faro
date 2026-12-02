# Cloudflare Pages Functions Template (`functions/metrics.js` / `functions/metrics.ts`)

Serve a stripped, first-party `/metrics.js` directly from **Cloudflare Pages Functions** with edge caching (`cf.cacheTtl`) and diagnostic headers (`X-Faro-Saved-Bytes`, `X-Faro-Stripped`) — zero build-step asset generation required.

## 1. Install `@roier/faro`

```bash
npm install github:roier/faro
```

## 2. Add the Pages Function

Cloudflare Pages maps `functions/metrics.js` (or `functions/metrics.ts`) to `GET /metrics.js` automatically.

### Strict TypeScript (`functions/metrics.ts`)

```ts
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "@roier/faro";

interface Env {
  /** Optional custom upstream beacon URL. */
  readonly FARO_UPSTREAM?: string;
  /** Optional same-origin RUM ingest path (default "/cdn-cgi/rum"). */
  readonly FARO_ENDPOINT?: string;
}

interface CloudflarePagesContext {
  readonly request: Request;
  readonly env: Env;
}

interface CloudflareRequestInit extends RequestInit {
  readonly cf?: {
    readonly cacheTtl?: number;
    readonly cacheEverything?: boolean;
  };
}

const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

export async function onRequestGet(
  context: CloudflarePagesContext,
): Promise<Response> {
  const upstreamUrl = context.env.FARO_UPSTREAM ?? DEFAULT_BEACON_URL;
  const endpoint = context.env.FARO_ENDPOINT ?? DEFAULT_ENDPOINT;

  const init: CloudflareRequestInit = {
    cf: {
      cacheTtl: 86400,
      cacheEverything: true,
    },
  };

  const upstreamRes = await fetch(upstreamUrl, init);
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
    endpoint,
  });

  return new Response(code, {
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

export async function onRequestHead(
  context: CloudflarePagesContext,
): Promise<Response> {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
```

### Plain JavaScript (`functions/metrics.js`)

If your Pages project doesn't use TypeScript, drop this file into `functions/metrics.js`:

```js
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "@roier/faro";

const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

export async function onRequestGet({ env }) {
  const upstreamUrl = env.FARO_UPSTREAM ?? DEFAULT_BEACON_URL;
  const endpoint = env.FARO_ENDPOINT ?? DEFAULT_ENDPOINT;

  const upstreamRes = await fetch(upstreamUrl, {
    cf: { cacheTtl: 86400, cacheEverything: true },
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
    endpoint,
  });

  return new Response(code, {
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

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, { status: res.status, headers: res.headers });
}
```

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
