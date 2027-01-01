// Faro — Next.js App Router & Route Handler adapter (built from src/next.ts)
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon
} from "./strip.mjs";
const DEFAULT_SCRIPT_SRC = "/metrics.js";
const DEFAULT_CACHE_TTL_SECONDS = 86400;
const DEFAULT_TIMEOUT_MS = 15e3;
const DEFAULT_CACHE_CONTROL = "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400";
const NON_PROD_HOST_RE = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app|amplifyapp\.com)$|^(?:staging|preview)\./i;
const NEXT_METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": DEFAULT_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff"
};
function normalizeScriptSrc(scriptSrc) {
  const trimmed = (scriptSrc ?? DEFAULT_SCRIPT_SRC).trim();
  if (!trimmed) return DEFAULT_SCRIPT_SRC;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}
function normalizeEndpoint(endpoint) {
  const trimmed = (endpoint ?? DEFAULT_ENDPOINT).trim();
  if (!trimmed) return DEFAULT_ENDPOINT;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function escapeInlineScriptJson(value) {
  return JSON.stringify(value).replace(/<\//g, "<\\/");
}
function readRuntimeEnv() {
  if (typeof process === "undefined" || !process.env) return null;
  return process.env;
}
function extractNextBeaconHostname(hostOrUrl) {
  if (!hostOrUrl) return "";
  const firstSegment = hostOrUrl.split(",")[0]?.trim() ?? "";
  if (!firstSegment) return "";
  let rawHost = firstSegment;
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(firstSegment)) {
    try {
      rawHost = new URL(firstSegment).hostname;
    } catch {
      return "";
    }
  } else if (firstSegment.startsWith("[")) {
    const closeIdx = firstSegment.indexOf("]");
    if (closeIdx === -1) return "";
    rawHost = firstSegment.slice(1, closeIdx);
  } else {
    const colonIdx = firstSegment.indexOf(":");
    if (colonIdx !== -1) {
      rawHost = firstSegment.slice(0, colonIdx);
    }
  }
  return rawHost.replace(/\.+$/, "").trim().toLowerCase();
}
function matchesHostPattern(hostname, pattern) {
  const normalized = extractNextBeaconHostname(
    pattern.replace(/^\*\./, "__wildcard__.")
  );
  if (!normalized) return false;
  if (normalized.startsWith("__wildcard__.")) {
    const suffix = normalized.slice("__wildcard__.".length);
    return suffix.length > 0 && (hostname === suffix || hostname.endsWith(`.${suffix}`));
  }
  const trimmed = pattern.trim().toLowerCase().replace(/\.+$/, "");
  if (trimmed.startsWith(".")) {
    const suffix = trimmed.slice(1);
    return suffix.length > 0 && (hostname === suffix || hostname.endsWith(`.${suffix}`));
  }
  return hostname === normalized;
}
function matchesAnyHostPattern(hostname, patterns) {
  if (!patterns || patterns.length === 0) return false;
  for (const pattern of patterns) {
    if (pattern.trim().length > 0 && matchesHostPattern(hostname, pattern)) {
      return true;
    }
  }
  return false;
}
function resolveNextRequestHost(headersOrRequest) {
  if (!headersOrRequest) return "";
  const headerStore = "headers" in headersOrRequest ? headersOrRequest.headers : headersOrRequest;
  const fromForwarded = extractNextBeaconHostname(
    headerStore.get("x-forwarded-host")
  );
  if (fromForwarded) return fromForwarded;
  const fromHost = extractNextBeaconHostname(headerStore.get("host"));
  if (fromHost) return fromHost;
  if ("url" in headersOrRequest && headersOrRequest.url) {
    return extractNextBeaconHostname(headersOrRequest.url);
  }
  return "";
}
function isProductionNextBeaconHost(hostOrUrl, options = {}) {
  const hostname = extractNextBeaconHostname(hostOrUrl);
  if (!hostname) return false;
  if (NON_PROD_HOST_RE.test(hostname)) return false;
  if (matchesAnyHostPattern(hostname, options.excludeHosts)) return false;
  const allowed = (options.allowedHosts ?? []).filter(
    (entry) => entry.trim().length > 0
  );
  if (allowed.length > 0) {
    return matchesAnyHostPattern(hostname, allowed);
  }
  return true;
}
function resolveNextBeaconToken(env = readRuntimeEnv()) {
  if (!env) return null;
  const raw = env.CF_BEACON_TOKEN ?? env.PUBLIC_CF_BEACON_TOKEN ?? env.NEXT_PUBLIC_CF_BEACON_TOKEN ?? "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}
function createNextBeaconAttributes(options) {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }
  const endpoint = normalizeEndpoint(options.endpoint);
  const src = normalizeScriptSrc(options.scriptSrc);
  const nonce = options.nonce?.trim();
  const dataCfBeacon = JSON.stringify({
    token,
    send: { to: endpoint }
  });
  if (nonce) {
    return {
      defer: true,
      nonce,
      src,
      "data-cf-beacon": dataCfBeacon
    };
  }
  return {
    defer: true,
    src,
    "data-cf-beacon": dataCfBeacon
  };
}
function getNextBeaconProps(options = {}) {
  if (options.enabled === false) return null;
  const env = options.env !== void 0 ? options.env : readRuntimeEnv();
  const token = options.token?.trim() || resolveNextBeaconToken(env) || "";
  if (!token) return null;
  const hostname = options.host ? extractNextBeaconHostname(options.host) : resolveNextRequestHost(options.headers ?? options.request);
  if (!isProductionNextBeaconHost(hostname, {
    allowedHosts: options.allowedHosts,
    excludeHosts: options.excludeHosts
  })) {
    return null;
  }
  const nonceHeaderName = options.nonceHeader === void 0 ? "x-nonce" : options.nonceHeader;
  const headerStore = options.headers ?? options.request?.headers ?? null;
  const resolvedNonce = options.nonce !== void 0 ? options.nonce : nonceHeaderName && headerStore ? headerStore.get(nonceHeaderName) : void 0;
  return createNextBeaconAttributes({
    token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: resolvedNonce
  });
}
function buildNextBeaconLoaderSnippet(options) {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }
  const src = normalizeScriptSrc(options.scriptSrc);
  const endpoint = normalizeEndpoint(options.endpoint);
  const prodOnly = options.prodOnly ?? true;
  const beaconConfig = JSON.stringify({ token, send: { to: endpoint } });
  const extraExcludePatterns = (options.excludeHosts ?? []).map((host) => host.trim().toLowerCase()).filter((host) => host.length > 0).map(
    (host) => host.startsWith("*.") ? `(?:^|\\.)${escapeRegExp(host.slice(2))}$` : host.startsWith(".") ? `(?:^|\\.)${escapeRegExp(host.slice(1))}$` : `^${escapeRegExp(host)}$`
  );
  const nonProdCheck = prodOnly ? [
    `var h=location.hostname;`,
    `if(${NON_PROD_HOST_RE.toString()}.test(h))return;`,
    ...extraExcludePatterns.length > 0 ? [`if(/${extraExcludePatterns.join("|")}/i.test(h))return;`] : []
  ].join("") : "";
  return `(function(){try{${nonProdCheck}var s=document.createElement("script");s.defer=true;s.src=${escapeInlineScriptJson(src)};s.setAttribute("data-cf-beacon",${escapeInlineScriptJson(beaconConfig)});(document.head||document.documentElement).appendChild(s)}catch(_e){}})();`;
}
function createNextCspHeader(options = {}) {
  const nonce = options.nonce?.trim() ?? "";
  const scriptParts = [
    "'self'",
    ...nonce ? [`'nonce-${nonce}'`, "'strict-dynamic'"] : [],
    ...options.scriptSrc ?? []
  ];
  const connectParts = ["'self'", ...options.connectSrc ?? []];
  const styleParts = options.styleSrc ?? ["'self'", "'unsafe-inline'"];
  const imgParts = options.imgSrc ?? ["'self'", "data:", "blob:"];
  const fontParts = options.fontSrc ?? ["'self'"];
  const directives = [
    "default-src 'self'",
    `script-src ${scriptParts.join(" ")}`,
    `connect-src ${connectParts.join(" ")}`,
    `style-src ${styleParts.join(" ")}`,
    `img-src ${imgParts.join(" ")}`,
    `font-src ${fontParts.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    ...options.extraDirectives ?? []
  ];
  return directives.join("; ");
}
function createNextMetricsHeaderEntry(options = {}) {
  const source = normalizeScriptSrc(options.scriptPath);
  const cacheControl = options.cacheControl?.trim() || DEFAULT_CACHE_CONTROL;
  return {
    source,
    headers: [
      {
        key: "Content-Type",
        value: NEXT_METRICS_RESPONSE_HEADERS["Content-Type"]
      },
      {
        key: "Cache-Control",
        value: cacheControl
      },
      {
        key: "X-Content-Type-Options",
        value: NEXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"]
      }
    ]
  };
}
function withFaroNextHeaders(nextConfig = {}, options = {}) {
  const existingHeaders = nextConfig.headers;
  const entry = createNextMetricsHeaderEntry(options);
  return {
    ...nextConfig,
    async headers() {
      const resolved = existingHeaders ? await existingHeaders() : [];
      if (resolved.some((rule) => rule.source === entry.source)) {
        return resolved;
      }
      return [...resolved, entry];
    }
  };
}
async function resolveFallbackCode(fallbackCode) {
  if (typeof fallbackCode === "string") return fallbackCode;
  if (typeof fallbackCode === "function") return await fallbackCode();
  return null;
}
function createNextMetricsHandler(options = {}) {
  const endpoint = normalizeEndpoint(options.endpoint);
  const source = options.source?.trim() || DEFAULT_BEACON_URL;
  const cacheTtlMs = Math.max(
    0,
    (options.cacheTtlSeconds ?? DEFAULT_CACHE_TTL_SECONDS) * 1e3
  );
  const cacheControl = options.cacheControl?.trim() || DEFAULT_CACHE_CONTROL;
  const failOnRemainingPolyfills = options.failOnRemainingPolyfills ?? true;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  let cached = null;
  let inflight = null;
  async function refreshBeacon() {
    if (typeof fetchFn !== "function") {
      throw new Error(
        "Faro Next.js handler requires global `fetch` or `options.fetchImpl`."
      );
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : void 0;
    try {
      const upstream = await fetchFn(source, {
        ...controller ? { signal: controller.signal } : {},
        headers: { Accept: "application/javascript, text/javascript, */*" }
      });
      if (!upstream.ok) {
        throw new Error(
          `Upstream Cloudflare beacon returned HTTP ${upstream.status} from ${source}`
        );
      }
      const raw = await upstream.text();
      const strip = stripCloudflareBeacon(raw, { endpoint });
      if (failOnRemainingPolyfills && strip.remainingPolyfills.length > 0) {
        throw new Error(
          `Faro Next.js handler refused to serve beacon with remaining polyfills: ${strip.remainingPolyfills.join(", ")}`
        );
      }
      const prepared = {
        code: strip.code,
        strip,
        fromFallback: false,
        cachedAt: Date.now()
      };
      cached = prepared;
      await options.onResult?.(prepared);
      return prepared;
    } catch (error) {
      if (cached) {
        const stale = {
          ...cached,
          fromFallback: true
        };
        await options.onResult?.(stale);
        return stale;
      }
      const fallback = await resolveFallbackCode(options.fallbackCode);
      if (fallback !== null) {
        const prepared = {
          code: fallback,
          strip: null,
          fromFallback: true,
          cachedAt: Date.now()
        };
        cached = prepared;
        await options.onResult?.(prepared);
        return prepared;
      }
      throw error;
    } finally {
      if (timer !== void 0) clearTimeout(timer);
    }
  }
  async function resolveBeacon() {
    if (cached && cacheTtlMs > 0 && Date.now() - cached.cachedAt < cacheTtlMs) {
      return cached;
    }
    if (!inflight) {
      inflight = refreshBeacon().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }
  return async function handleNextMetricsRequest(request) {
    const method = (request?.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Content-Type": "text/plain; charset=utf-8"
        }
      });
    }
    try {
      const prepared = await resolveBeacon();
      const headers = new Headers({
        "Content-Type": NEXT_METRICS_RESPONSE_HEADERS["Content-Type"],
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": NEXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"]
      });
      if (prepared.strip) {
        headers.set("X-Faro-Saved-Bytes", String(prepared.strip.savedBytes));
        headers.set(
          "X-Faro-Stripped-Count",
          String(prepared.strip.strippedCount)
        );
      }
      if (prepared.fromFallback) {
        headers.set("X-Faro-Fallback", "1");
      }
      return new Response(method === "HEAD" ? null : prepared.code, {
        status: 200,
        headers
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return new Response(`Faro upstream error: ${message}`, {
        status: 502,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store"
        }
      });
    }
  };
}
export {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  DEFAULT_SCRIPT_SRC,
  NEXT_METRICS_RESPONSE_HEADERS,
  NON_PROD_HOST_RE,
  buildNextBeaconLoaderSnippet,
  createNextBeaconAttributes,
  createNextCspHeader,
  createNextMetricsHandler,
  createNextMetricsHeaderEntry,
  extractNextBeaconHostname,
  getNextBeaconProps,
  isProductionNextBeaconHost,
  resolveNextBeaconToken,
  resolveNextRequestHost,
  withFaroNextHeaders
};
