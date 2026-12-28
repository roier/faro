// Faro — Nuxt 3/4 & Nitro server-route adapter (built from src/nuxt.ts)
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon
} from "./strip.mjs";
const DEFAULT_SCRIPT_SRC = "/metrics.js";
const DEFAULT_CACHE_TTL_SECONDS = 86400;
const DEFAULT_TIMEOUT_MS = 15e3;
const VIRTUAL_HANDLER_ID = "#faro/metrics-handler";
const NON_PROD_HOST_RE = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app|nuxt\.dev|nitro\.build)$|^(?:staging|preview)\./i;
const NUXT_METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
  "X-Content-Type-Options": "nosniff"
};
function escapeInlineJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function formatError(err) {
  return err instanceof Error ? err.message : String(err);
}
function normalizeScriptPath(scriptPath, baseUrl = "/") {
  const raw = (scriptPath ?? DEFAULT_SCRIPT_SRC).trim() || DEFAULT_SCRIPT_SRC;
  const routePath = raw.startsWith("/") ? raw : `/${raw}`;
  const trimmedBase = baseUrl.trim();
  if (!trimmedBase || trimmedBase === "/" || trimmedBase.startsWith(".")) {
    return routePath;
  }
  const normalizedBase = trimmedBase.startsWith("/") ? trimmedBase : `/${trimmedBase}`;
  const cleanBase = normalizedBase.replace(/\/+$/, "");
  if (routePath === cleanBase || routePath.startsWith(`${cleanBase}/`)) {
    return routePath;
  }
  return `${cleanBase}${routePath}`;
}
function normalizeNitroRoute(scriptPath) {
  const raw = (scriptPath ?? DEFAULT_SCRIPT_SRC).trim() || DEFAULT_SCRIPT_SRC;
  return raw.startsWith("/") ? raw : `/${raw}`;
}
function extractNuxtBeaconHostname(hostOrUrl) {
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
  const trimmed = pattern.trim().toLowerCase().replace(/\.+$/, "");
  if (!trimmed) return false;
  if (trimmed.startsWith("*.")) {
    const suffix = extractNuxtBeaconHostname(trimmed.slice(2));
    return suffix.length > 0 && (hostname === suffix || hostname.endsWith(`.${suffix}`));
  }
  if (trimmed.startsWith(".")) {
    const suffix = extractNuxtBeaconHostname(trimmed.slice(1));
    return suffix.length > 0 && (hostname === suffix || hostname.endsWith(`.${suffix}`));
  }
  const normalized = extractNuxtBeaconHostname(trimmed);
  return normalized.length > 0 && hostname === normalized;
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
function readHeaderValue(headers, name) {
  if (!headers) return null;
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (typeof direct === "string") return direct;
  if (Array.isArray(direct) && direct.length > 0) {
    return direct[0] ?? null;
  }
  return null;
}
function resolveNitroRequestHost(event) {
  if (!event) return "";
  const forwardedHeader = event.headers?.get("x-forwarded-host") ?? event.req?.headers?.get?.("x-forwarded-host") ?? readHeaderValue(event.req?.headers, "x-forwarded-host") ?? readHeaderValue(event.node?.req?.headers, "x-forwarded-host");
  const fromForwarded = extractNuxtBeaconHostname(forwardedHeader);
  if (fromForwarded) return fromForwarded;
  const hostHeader = event.headers?.get("host") ?? event.req?.headers?.get?.("host") ?? readHeaderValue(event.req?.headers, "host") ?? readHeaderValue(event.node?.req?.headers, "host");
  const fromHost = extractNuxtBeaconHostname(hostHeader);
  if (fromHost) return fromHost;
  return extractNuxtBeaconHostname(event.req?.url ?? event.node?.req?.url);
}
function isProductionNuxtBeaconHost(hostOrUrl, options = {}) {
  const hostname = extractNuxtBeaconHostname(hostOrUrl);
  if (!hostname) return false;
  if (NON_PROD_HOST_RE.test(hostname)) return false;
  if (matchesAnyHostPattern(hostname, options.excludeHosts)) return false;
  const allowed = (options.allowedHosts ?? []).filter((entry) => entry.trim().length > 0);
  if (allowed.length > 0) {
    return matchesAnyHostPattern(hostname, allowed);
  }
  return true;
}
function createNuxtBeaconAttributes(options) {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }
  const endpoint = options.endpoint?.trim() || DEFAULT_ENDPOINT;
  const rawSrc = options.scriptSrc?.trim() || DEFAULT_SCRIPT_SRC;
  const src = rawSrc.startsWith("/") ? rawSrc : `/${rawSrc}`;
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
function buildNuxtBeaconLoaderSnippet(config) {
  const attrs = createNuxtBeaconAttributes({
    token: config.token,
    endpoint: config.endpoint,
    scriptSrc: config.scriptSrc,
    nonce: config.nonce
  });
  const prodOnly = config.prodOnly ?? true;
  const extraHosts = (config.excludeHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean);
  const extraPattern = extraHosts.length > 0 ? `|^(?:${extraHosts.map(escapeRegExp).join("|")})$` : "";
  const hostGuard = prodOnly ? `var h=location.hostname.toLowerCase();if(!h||/^(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0)$|\\.(?:local|test|pages\\.dev|workers\\.dev|vercel\\.app|netlify\\.app|run\\.app|nuxt\\.dev|nitro\\.build)$|^(?:staging|preview)\\.${extraPattern}/i.test(h))return;` : "";
  const nonceStatement = attrs.nonce ? `s.nonce=${escapeInlineJson(attrs.nonce)};` : "";
  return `(function(){${hostGuard}var s=document.createElement("script");s.defer=true;` + nonceStatement + `s.src=${escapeInlineJson(attrs.src)};s.setAttribute("data-cf-beacon",${escapeInlineJson(attrs["data-cf-beacon"])});document.head.appendChild(s);})();`;
}
function createNuxtHeadScript(config) {
  const prodOnly = config.prodOnly ?? true;
  if (!prodOnly) {
    return createNuxtBeaconAttributes({
      token: config.token,
      endpoint: config.endpoint,
      scriptSrc: config.scriptSrc,
      nonce: config.nonce
    });
  }
  const nonce = config.nonce?.trim() || void 0;
  const innerHTML = buildNuxtBeaconLoaderSnippet(config);
  return nonce ? { nonce, innerHTML } : { innerHTML };
}
function getNuxtBeaconHeadScript(options) {
  if (options.enabled === false) return null;
  const token = options.token?.trim() ?? "";
  if (!token) return null;
  const hostname = options.host ? extractNuxtBeaconHostname(options.host) : resolveNitroRequestHost(options.event);
  if (!isProductionNuxtBeaconHost(hostname, {
    allowedHosts: options.allowedHosts,
    excludeHosts: options.excludeHosts
  })) {
    return null;
  }
  const resolvedNonce = options.nonce !== void 0 ? options.nonce : options.event?.context?.security?.nonce ?? null;
  return createNuxtBeaconAttributes({
    token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: resolvedNonce
  });
}
async function fetchUpstreamBeacon(source, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(source, {
      signal: controller.signal,
      headers: { Accept: "application/javascript, text/javascript, */*" }
    });
    if (!res.ok) {
      throw new Error(`Upstream ${source} returned HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
async function resolveFallbackCode(fallback) {
  if (!fallback) return null;
  const resolved = typeof fallback === "function" ? await fallback() : fallback;
  return resolved.trim().length > 0 ? resolved : null;
}
function createNitroMetricsHandler(options = {}) {
  const endpoint = options.endpoint?.trim() || DEFAULT_ENDPOINT;
  const source = options.source?.trim() || DEFAULT_BEACON_URL;
  const cacheTtlMs = Math.max(0, options.cacheTtlSeconds ?? DEFAULT_CACHE_TTL_SECONDS) * 1e3;
  const cacheControl = options.cacheControl?.trim() || NUXT_METRICS_RESPONSE_HEADERS["Cache-Control"];
  const failOnRemainingPolyfills = options.failOnRemainingPolyfills ?? true;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let cached = null;
  let inflight = null;
  const refresh = async () => {
    try {
      const rawSource = await fetchUpstreamBeacon(source, fetchImpl, timeoutMs);
      const strip = stripCloudflareBeacon(rawSource, { endpoint });
      if (failOnRemainingPolyfills && strip.remainingPolyfills.length > 0) {
        throw new Error(
          `Remaining legacy polyfills detected after strip: ${strip.remainingPolyfills.join(", ")}`
        );
      }
      const fresh = {
        code: strip.code,
        strip,
        fromFallback: false,
        cachedAt: Date.now()
      };
      cached = fresh;
      await options.onResult?.(fresh);
      return fresh;
    } catch (err) {
      if (cached) {
        const stale = {
          code: cached.code,
          strip: cached.strip,
          fromFallback: true,
          cachedAt: cached.cachedAt
        };
        await options.onResult?.(stale);
        return stale;
      }
      const fallback = await resolveFallbackCode(options.fallbackCode);
      if (fallback) {
        const fallbackEntry = {
          code: fallback,
          strip: null,
          fromFallback: true,
          cachedAt: Date.now()
        };
        await options.onResult?.(fallbackEntry);
        return fallbackEntry;
      }
      throw err;
    }
  };
  const getBeacon = async () => {
    if (cached && cacheTtlMs > 0 && Date.now() - cached.cachedAt < cacheTtlMs) {
      return cached;
    }
    if (!inflight) {
      inflight = refresh().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  };
  return async (event) => {
    const method = (event?.method ?? event?.req?.method ?? event?.node?.req?.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Cache-Control": "no-store"
        }
      });
    }
    try {
      const entry = await getBeacon();
      const headers = new Headers({
        "Content-Type": NUXT_METRICS_RESPONSE_HEADERS["Content-Type"],
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": NUXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"],
        "X-Faro-Stripped-Count": String(entry.strip?.strippedCount ?? 0),
        "X-Faro-Saved-Bytes": String(entry.strip?.savedBytes ?? 0),
        "X-Faro-Fallback": entry.fromFallback ? "1" : "0"
      });
      return new Response(method === "HEAD" ? null : entry.code, {
        status: 200,
        headers
      });
    } catch (err) {
      return new Response(`/* faro: upstream beacon unavailable (${formatError(err)}) */`, {
        status: 502,
        headers: {
          "Content-Type": NUXT_METRICS_RESPONSE_HEADERS["Content-Type"],
          "Cache-Control": "no-store",
          "X-Content-Type-Options": NUXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"]
        }
      });
    }
  };
}
function buildVirtualNitroHandlerCode(options) {
  const handlerOpts = {
    endpoint: options.endpoint?.trim() || DEFAULT_ENDPOINT
  };
  if (options.source?.trim()) {
    handlerOpts.source = options.source.trim();
  }
  if (typeof options.cacheTtlSeconds === "number") {
    handlerOpts.cacheTtlSeconds = options.cacheTtlSeconds;
  }
  return [
    'import { defineEventHandler } from "h3";',
    'import { createNitroMetricsHandler } from "@roier/faro/nuxt";',
    `export default defineEventHandler(createNitroMetricsHandler(${JSON.stringify(handlerOpts)}));`,
    ""
  ].join("\n");
}
function configureNuxtModule(inlineOptions, nuxt) {
  const mergedOptions = {
    ...nuxt.options.faro ?? {},
    ...inlineOptions ?? {}
  };
  const nitroRoute = normalizeNitroRoute(mergedOptions.scriptPath);
  const baseUrl = nuxt.options.app?.baseURL ?? "/";
  const publicScriptSrc = normalizeScriptPath(mergedOptions.scriptPath, baseUrl);
  const shouldPrerender = mergedOptions.prerender ?? nuxt.options.ssr === false;
  nuxt.hook("nitro:config", (nitroConfig) => {
    nitroConfig.virtual ??= {};
    nitroConfig.handlers ??= [];
    nitroConfig.routeRules ??= {};
    nitroConfig.virtual[VIRTUAL_HANDLER_ID] = buildVirtualNitroHandlerCode(mergedOptions);
    const alreadyRegistered = nitroConfig.handlers.some(
      (entry) => entry.route === nitroRoute && entry.handler === VIRTUAL_HANDLER_ID
    );
    if (!alreadyRegistered) {
      nitroConfig.handlers.push({
        route: nitroRoute,
        handler: VIRTUAL_HANDLER_ID
      });
    }
    const existingRule = nitroConfig.routeRules[nitroRoute];
    nitroConfig.routeRules[nitroRoute] = {
      ...existingRule,
      headers: {
        ...NUXT_METRICS_RESPONSE_HEADERS,
        ...existingRule?.headers ?? {}
      }
    };
    if (shouldPrerender) {
      nitroConfig.prerender ??= {};
      nitroConfig.prerender.routes ??= [];
      if (!nitroConfig.prerender.routes.includes(nitroRoute)) {
        nitroConfig.prerender.routes.push(nitroRoute);
      }
    }
  });
  const token = mergedOptions.token?.trim();
  if (token && mergedOptions.injectHead !== false) {
    nuxt.options.app ??= {};
    nuxt.options.app.head ??= {};
    nuxt.options.app.head.script ??= [];
    nuxt.options.app.head.script.push(
      createNuxtHeadScript({
        token,
        endpoint: mergedOptions.endpoint,
        scriptSrc: publicScriptSrc,
        prodOnly: mergedOptions.prodOnly,
        excludeHosts: mergedOptions.excludeHosts,
        nonce: mergedOptions.nonce
      })
    );
  }
}
function isFaroNuxtInstance(value) {
  if (!value || typeof value !== "object") return false;
  const candidate = value;
  return typeof candidate.hook === "function" && typeof candidate.options === "object";
}
const NUXT_MODULE_META = {
  name: "@roier/faro/nuxt",
  configKey: "faro"
};
function faroNuxtImpl(options = {}, nuxt) {
  if (isFaroNuxtInstance(nuxt)) {
    configureNuxtModule(options, nuxt);
    return;
  }
  const moduleFn = Object.assign(
    (resolvedOptions, targetNuxt) => {
      configureNuxtModule({ ...options, ...resolvedOptions ?? {} }, targetNuxt);
    },
    { meta: NUXT_MODULE_META }
  );
  return moduleFn;
}
const faroNuxtCallable = faroNuxtImpl;
const faroNuxt = /* @__PURE__ */ Object.assign(
  faroNuxtCallable,
  { meta: NUXT_MODULE_META }
);
var nuxt_default = faroNuxt;
export {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  DEFAULT_SCRIPT_SRC,
  NON_PROD_HOST_RE,
  NUXT_METRICS_RESPONSE_HEADERS,
  buildNuxtBeaconLoaderSnippet,
  createNitroMetricsHandler,
  createNuxtBeaconAttributes,
  createNuxtHeadScript,
  nuxt_default as default,
  extractNuxtBeaconHostname,
  faroNuxt,
  getNuxtBeaconHeadScript,
  isProductionNuxtBeaconHost,
  resolveNitroRequestHost
};
