// Faro — Framework-agnostic Shopify Hydrogen / Remix integration for first-party /metrics.js
// Zero runtime dependencies. Edge-safe (Shopify Oxygen, Cloudflare Workers, Node.js, Bun).

export const DEFAULT_ENDPOINT = "/cdn-cgi/rum" as const;
export const DEFAULT_SCRIPT_SRC = "/metrics.js" as const;

/**
 * Default non-production host matcher covering localhost, loopback IPs, local TLDs,
 * common preview platforms (including Shopify Oxygen `.myshopify.dev`), and staging/preview prefixes.
 */
export const NON_PROD_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app|myshopify\.dev)$|^(?:staging|preview)\./i;

export interface HydrogenBeaconEnv {
  readonly CF_BEACON_TOKEN?: string | undefined;
  readonly PUBLIC_CF_BEACON_TOKEN?: string | undefined;
}

export interface RequestLike {
  readonly headers: {
    get(name: string): string | null;
  };
  readonly url?: string;
}

export interface HydrogenBeaconHostOptions {
  /**
   * Optional explicit production host allowlist (supports exact hosts like `"example.com"`
   * or wildcard subdomains like `"*.example.com"` or `".example.com"`).
   * When provided and non-empty, only matching hosts are considered production.
   */
  readonly allowedHosts?: readonly string[];
  /**
   * Additional hostnames or wildcard patterns (e.g. `"preview.example.com"`, `"*.preview.app"`)
   * to exclude even if they do not match `NON_PROD_HOST_RE`.
   */
  readonly excludeHosts?: readonly string[];
}

export interface HydrogenBeaconAttributesOptions {
  /** Cloudflare Web Analytics site token. */
  readonly token: string;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Optional CSP nonce from Hydrogen's `useNonce()` or server request context. */
  readonly nonce?: string | null;
}

export interface HydrogenBeaconScriptProps {
  readonly defer: true;
  readonly src: string;
  readonly "data-cf-beacon": string;
  readonly nonce?: string;
}

export interface GetHydrogenBeaconPropsOptions extends HydrogenBeaconHostOptions {
  /** Optional runtime environment object (`context.env` in Hydrogen / Oxygen / Workers). */
  readonly env?: HydrogenBeaconEnv | null;
  /** Explicit Cloudflare Web Analytics token override (falls back to `env.CF_BEACON_TOKEN` / `env.PUBLIC_CF_BEACON_TOKEN`). */
  readonly token?: string | null;
  /** Incoming Request object used to resolve `x-forwarded-host`, `host`, or `url` hostname. */
  readonly request?: RequestLike | null;
  /** Explicit `Host`, `X-Forwarded-Host`, or URL string when `request` is not passed. */
  readonly host?: string | null;
  /** Additional gate (for example `process.env.NODE_ENV === "production"`). Default `true`. */
  readonly enabled?: boolean;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Optional CSP nonce if already known on the server. */
  readonly nonce?: string | null;
}

/**
 * Extracts and normalizes a lowercase hostname (without port or trailing dot) from
 * a `Host` / `X-Forwarded-Host` header value or full URL string.
 */
export function extractBeaconHostname(hostOrUrl: string | null | undefined): string {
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

function matchesHostPattern(hostname: string, pattern: string): boolean {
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

function matchesAnyHostPattern(
  hostname: string,
  patterns: readonly string[] | undefined,
): boolean {
  if (!patterns || patterns.length === 0) return false;
  for (const pattern of patterns) {
    if (pattern.trim().length > 0 && matchesHostPattern(hostname, pattern)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the normalized hostname from a Hydrogen/Remix `Request` (`x-forwarded-host`,
 * `host`, or `request.url`).
 */
export function resolveRequestBeaconHost(request: RequestLike | null | undefined): string {
  if (!request) return "";
  const forwardedHost = request.headers.get("x-forwarded-host");
  const fromForwarded = extractBeaconHostname(forwardedHost);
  if (fromForwarded) return fromForwarded;

  const hostHeader = request.headers.get("host");
  const fromHost = extractBeaconHostname(hostHeader);
  if (fromHost) return fromHost;

  return extractBeaconHostname(request.url);
}

/**
 * Returns `true` only when `hostOrUrl` resolves to a non-empty production hostname that
 * passes non-prod regex checks, optional `excludeHosts`, and optional `allowedHosts`.
 */
export function isProductionBeaconHost(
  hostOrUrl: string | null | undefined,
  options: HydrogenBeaconHostOptions = {},
): boolean {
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

/**
 * Reads `CF_BEACON_TOKEN` (preferred server-only secret) or `PUBLIC_CF_BEACON_TOKEN`
 * from an environment object such as Hydrogen's `context.env`.
 */
export function resolveHydrogenBeaconToken(
  env: HydrogenBeaconEnv | null | undefined,
): string | null {
  if (!env) return null;
  const raw = env.CF_BEACON_TOKEN ?? env.PUBLIC_CF_BEACON_TOKEN ?? "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds strict-TypeScript `<script>` props ready to spread in Hydrogen's `app/root.tsx`.
 * Pair with `<script {...beaconProps} nonce={nonce} />` using Hydrogen's `useNonce()`.
 */
export function createBeaconScriptAttributes(
  options: HydrogenBeaconAttributesOptions,
): HydrogenBeaconScriptProps {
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
    send: { to: endpoint },
  });

  if (nonce) {
    return {
      defer: true,
      nonce,
      src,
      "data-cf-beacon": dataCfBeacon,
    };
  }

  return {
    defer: true,
    src,
    "data-cf-beacon": dataCfBeacon,
  };
}

/**
 * Computes `<script>` props for Hydrogen's `root.tsx` `loader` / `Layout`, returning `null`
 * whenever analytics are disabled, the token is missing, or the request host is non-production.
 */
export function getHydrogenBeaconProps(
  options: GetHydrogenBeaconPropsOptions,
): HydrogenBeaconScriptProps | null {
  if (options.enabled === false) return null;

  const token =
    options.token?.trim() || resolveHydrogenBeaconToken(options.env) || "";
  if (!token) return null;

  const hostname = options.host
    ? extractBeaconHostname(options.host)
    : resolveRequestBeaconHost(options.request);

  if (
    !isProductionBeaconHost(hostname, {
      allowedHosts: options.allowedHosts,
      excludeHosts: options.excludeHosts,
    })
  ) {
    return null;
  }

  return createBeaconScriptAttributes({
    token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: options.nonce,
  });
}

/**
 * Recommended `Cache-Control` and MIME headers for `/metrics.js` in Hydrogen servers
 * (Cloud Run Express/Node adapters or Oxygen/Cloudflare asset headers).
 */
export const METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
  "X-Content-Type-Options": "nosniff",
} as const;
