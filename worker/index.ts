// Faro — Zero-build Cloudflare Worker for serving stripped first-party /metrics.js
// Works in front of any stack (WordPress, Webflow, Shopify, Rails, Go, static HTML, Next.js).

import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "../src/strip.ts";

export interface FaroWorkerEnv {
  /** First-party script path to intercept (default "/metrics.js"). */
  readonly FARO_PATH?: string;
  /** Upstream Cloudflare beacon URL (default "https://static.cloudflareinsights.com/beacon.min.js"). */
  readonly FARO_UPSTREAM?: string;
  /** Same-origin RUM ingest endpoint (default "/cdn-cgi/rum"). */
  readonly FARO_ENDPOINT?: string;
}

export interface CloudflareCacheProperties {
  readonly cacheTtl?: number;
  readonly cacheEverything?: boolean;
}

export interface CloudflareRequestInit extends RequestInit {
  readonly cf?: CloudflareCacheProperties;
}

export interface FaroWorkerHandler {
  fetch(request: Request, env?: FaroWorkerEnv): Promise<Response>;
}

const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

const worker: FaroWorkerHandler = {
  async fetch(request: Request, env: FaroWorkerEnv = {}): Promise<Response> {
    const url = new URL(request.url);
    const beaconPath = env.FARO_PATH ?? "/metrics.js";

    if (url.pathname !== beaconPath) {
      return fetch(request);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    const upstreamUrl = env.FARO_UPSTREAM ?? DEFAULT_BEACON_URL;
    const endpoint = env.FARO_ENDPOINT ?? DEFAULT_ENDPOINT;

    const upstreamInit: CloudflareRequestInit = {
      cf: { cacheTtl: 86400, cacheEverything: true },
    };
    const upstreamRes = await fetch(upstreamUrl, upstreamInit);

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
    const { code, savedBytes, strippedCount } = stripCloudflareBeacon(
      rawSource,
      { endpoint },
    );

    const headers = new Headers({
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Faro-Stripped": String(strippedCount),
      "X-Faro-Saved-Bytes": String(savedBytes),
    });

    return new Response(request.method === "HEAD" ? null : code, {
      status: 200,
      headers,
    });
  },
};

export default worker;
