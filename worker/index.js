import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
} from "../src/strip.mjs";

const CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const beaconPath = env.FARO_PATH || "/metrics.js";

    if (url.pathname !== beaconPath) {
      return fetch(request);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    const upstreamUrl = env.FARO_UPSTREAM || DEFAULT_BEACON_URL;
    const endpoint = env.FARO_ENDPOINT || DEFAULT_ENDPOINT;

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
