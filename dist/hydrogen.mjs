// Faro — Shopify Hydrogen / Remix integration helpers (built from src/hydrogen.ts)
const DEFAULT_ENDPOINT = "/cdn-cgi/rum";
const DEFAULT_SCRIPT_SRC = "/metrics.js";
const NON_PROD_HOST_RE = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app|myshopify\.dev)$|^(?:staging|preview)\./i;
function extractBeaconHostname(hostOrUrl) {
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
  const normalized = extractBeaconHostname(pattern.replace(/^\*\./, "__wildcard__."));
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
function resolveRequestBeaconHost(request) {
  if (!request) return "";
  const forwardedHost = request.headers.get("x-forwarded-host");
  const fromForwarded = extractBeaconHostname(forwardedHost);
  if (fromForwarded) return fromForwarded;
  const hostHeader = request.headers.get("host");
  const fromHost = extractBeaconHostname(hostHeader);
  if (fromHost) return fromHost;
  return extractBeaconHostname(request.url);
}
function isProductionBeaconHost(hostOrUrl, options = {}) {
  const hostname = extractBeaconHostname(hostOrUrl);
  if (!hostname) return false;
  if (NON_PROD_HOST_RE.test(hostname)) return false;
  if (matchesAnyHostPattern(hostname, options.excludeHosts)) return false;
  const allowed = (options.allowedHosts ?? []).filter((entry) => entry.trim().length > 0);
  if (allowed.length > 0) {
    return matchesAnyHostPattern(hostname, allowed);
  }
  return true;
}
function resolveHydrogenBeaconToken(env) {
  if (!env) return null;
  const raw = env.CF_BEACON_TOKEN ?? env.PUBLIC_CF_BEACON_TOKEN ?? "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}
function createBeaconScriptAttributes(options) {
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
function getHydrogenBeaconProps(options) {
  if (options.enabled === false) return null;
  const token = options.token?.trim() || resolveHydrogenBeaconToken(options.env) || "";
  if (!token) return null;
  const hostname = options.host ? extractBeaconHostname(options.host) : resolveRequestBeaconHost(options.request);
  if (!isProductionBeaconHost(hostname, {
    allowedHosts: options.allowedHosts,
    excludeHosts: options.excludeHosts
  })) {
    return null;
  }
  return createBeaconScriptAttributes({
    token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: options.nonce
  });
}
const METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
  "X-Content-Type-Options": "nosniff"
};
export {
  DEFAULT_ENDPOINT,
  DEFAULT_SCRIPT_SRC,
  METRICS_RESPONSE_HEADERS,
  NON_PROD_HOST_RE,
  createBeaconScriptAttributes,
  extractBeaconHostname,
  getHydrogenBeaconProps,
  isProductionBeaconHost,
  resolveHydrogenBeaconToken,
  resolveRequestBeaconHost
};
