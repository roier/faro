// Faro — Zero-dependency Next.js App Router & Route Handler adapter for first-party /metrics.js
// Edge-safe (Node.js, Next.js Edge Runtime, Vercel, Cloudflare Pages/Workers, Netlify, OpenNext).

import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
  type StripResult,
} from "./strip.ts";

export { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT };

export const DEFAULT_SCRIPT_SRC = "/metrics.js" as const;

const DEFAULT_CACHE_TTL_SECONDS = 86_400;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_CACHE_CONTROL =
  "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400" as const;

/**
 * Default non-production host matcher covering localhost, loopback IPs, local TLDs,
 * common preview platforms (`.vercel.app`, `.pages.dev`, `.workers.dev`, `.run.app`,
 * `.netlify.app`, `.amplifyapp.com`), and staging/preview prefixes.
 */
export const NON_PROD_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app|amplifyapp\.com)$|^(?:staging|preview)\./i;

export const NEXT_METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": DEFAULT_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
} as const;

export interface NextHeadersLike {
  get(name: string): string | null;
}

export interface NextRequestLike {
  readonly method?: string;
  readonly url?: string;
  readonly headers: NextHeadersLike;
}

export interface FaroNextPreparedBeacon {
  readonly code: string;
  readonly strip: StripResult | null;
  readonly fromFallback: boolean;
  readonly cachedAt: number;
}

export interface FaroNextHandlerOptions {
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** Upstream Cloudflare beacon URL (default `DEFAULT_BEACON_URL`). */
  readonly source?: string;
  /** In-memory cache TTL in seconds (default `86400`; `0` disables TTL reuse). */
  readonly cacheTtlSeconds?: number;
  /** Custom `Cache-Control` response header value. */
  readonly cacheControl?: string;
  /** Reject stripped output if any guarded legacy polyfill remains (default `true`). */
  readonly failOnRemainingPolyfills?: boolean;
  /** Optional fallback script returned when upstream fetch fails on a cold cache. */
  readonly fallbackCode?: string | (() => string | Promise<string>);
  /** Custom `fetch` implementation (useful for tests or custom proxies). */
  readonly fetchImpl?: typeof globalThis.fetch;
  /** Upstream fetch timeout in milliseconds (default `15000`). */
  readonly timeoutMs?: number;
  /** Optional hook invoked after a fresh strip or fallback resolution. */
  readonly onResult?: (result: FaroNextPreparedBeacon) => void | Promise<void>;
}

export interface NextConfigHeaderItem {
  readonly key: string;
  readonly value: string;
}

export interface NextConfigHeaderRule {
  readonly source: string;
  readonly headers: readonly NextConfigHeaderItem[];
}

export interface NextConfigLike {
  readonly headers?: () =>
    | Promise<readonly NextConfigHeaderRule[]>
    | readonly NextConfigHeaderRule[];
  readonly [key: string]: unknown;
}

export interface FaroNextHeadersOptions {
  /** Public route path for the stripped beacon script (default `"/metrics.js"`). */
  readonly scriptPath?: string;
  /** Custom `Cache-Control` header value. */
  readonly cacheControl?: string;
}

export interface NextBeaconEnv {
  readonly CF_BEACON_TOKEN?: string | undefined;
  readonly PUBLIC_CF_BEACON_TOKEN?: string | undefined;
  readonly NEXT_PUBLIC_CF_BEACON_TOKEN?: string | undefined;
}

export interface NextBeaconHostOptions {
  /**
   * Optional explicit production host allowlist (supports exact hosts like `"example.com"`
   * or wildcard subdomains like `"*.example.com"` or `".example.com"`).
   * When provided and non-empty, only matching hosts are considered production.
   */
  readonly allowedHosts?: readonly string[];
  /**
   * Additional hostnames or wildcard patterns (e.g. `"preview.example.com"`)
   * to exclude even if they do not match `NON_PROD_HOST_RE`.
   */
  readonly excludeHosts?: readonly string[];
}

export interface NextBeaconAttributesOptions {
  /** Cloudflare Web Analytics site token. */
  readonly token: string;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Optional CSP nonce attribute. */
  readonly nonce?: string | null;
}

export interface NextBeaconScriptProps {
  readonly defer: true;
  readonly src: string;
  readonly "data-cf-beacon": string;
  readonly nonce?: string;
}

export interface GetNextBeaconPropsOptions extends NextBeaconHostOptions {
  /** Environment object (defaults to `process.env` when available). */
  readonly env?: NextBeaconEnv | null;
  /** Explicit Cloudflare Web Analytics token override. */
  readonly token?: string | null;
  /** Next.js `await headers()` store from `next/headers`. */
  readonly headers?: NextHeadersLike | null;
  /** Optional incoming `Request` / `NextRequest` object. */
  readonly request?: NextRequestLike | null;
  /** Explicit `Host`, `X-Forwarded-Host`, or URL string when `headers` / `request` is not passed. */
  readonly host?: string | null;
  /** Header name inspected for a per-request CSP nonce (default `"x-nonce"`; pass `null` to disable). */
  readonly nonceHeader?: string | null;
  /** Explicit CSP nonce override. */
  readonly nonce?: string | null;
  /** Additional gate (for example `process.env.NODE_ENV === "production"`). Default `true`. */
  readonly enabled?: boolean;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
}

export interface NextBeaconLoaderOptions {
  /** Cloudflare Web Analytics site token. */
  readonly token: string;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Skip loading beacon on localhost, preview, and staging hostnames (default `true`). */
  readonly prodOnly?: boolean;
  /** Additional hostnames or domain suffixes to exclude when `prodOnly` is true. */
  readonly excludeHosts?: readonly string[];
}

export interface NextCspOptions {
  /** Per-request base64 nonce generated in `middleware.ts`. */
  readonly nonce?: string | null;
  /** Extra `script-src` sources beyond `'self'` (and `'nonce-...' 'strict-dynamic'` when nonce is set). */
  readonly scriptSrc?: readonly string[];
  /** Extra `connect-src` sources beyond `'self'`. */
  readonly connectSrc?: readonly string[];
  /** `style-src` sources (default `["'self'", "'unsafe-inline'"]`). */
  readonly styleSrc?: readonly string[];
  /** `img-src` sources (default `["'self'", "data:", "blob:"]`). */
  readonly imgSrc?: readonly string[];
  /** `font-src` sources (default `["'self'"]`). */
  readonly fontSrc?: readonly string[];
  /** Additional raw CSP directives to append. */
  readonly extraDirectives?: readonly string[];
}

function normalizeScriptSrc(scriptSrc: string | undefined): string {
  const trimmed = (scriptSrc ?? DEFAULT_SCRIPT_SRC).trim();
  if (!trimmed) return DEFAULT_SCRIPT_SRC;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function normalizeEndpoint(endpoint: string | undefined): string {
  const trimmed = (endpoint ?? DEFAULT_ENDPOINT).trim();
  if (!trimmed) return DEFAULT_ENDPOINT;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeInlineScriptJson(value: string): string {
  return JSON.stringify(value).replace(/<\//g, "<\\/");
}

function readRuntimeEnv(): NextBeaconEnv | null {
  if (typeof process === "undefined" || !process.env) return null;
  return process.env as NextBeaconEnv;
}

/**
 * Extracts and normalizes a lowercase hostname (without port or trailing dot) from
 * a `Host` / `X-Forwarded-Host` header value or full URL string.
 */
export function extractNextBeaconHostname(
  hostOrUrl: string | null | undefined,
): string {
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
  const normalized = extractNextBeaconHostname(
    pattern.replace(/^\*\./, "__wildcard__."),
  );
  if (!normalized) return false;

  if (normalized.startsWith("__wildcard__.")) {
    const suffix = normalized.slice("__wildcard__.".length);
    return (
      suffix.length > 0 &&
      (hostname === suffix || hostname.endsWith(`.${suffix}`))
    );
  }

  const trimmed = pattern.trim().toLowerCase().replace(/\.+$/, "");
  if (trimmed.startsWith(".")) {
    const suffix = trimmed.slice(1);
    return (
      suffix.length > 0 &&
      (hostname === suffix || hostname.endsWith(`.${suffix}`))
    );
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
 * Resolves the normalized hostname from Next.js `headers()` or a `Request` / `NextRequest`
 * (`x-forwarded-host`, `host`, or `request.url`).
 */
export function resolveNextRequestHost(
  headersOrRequest: NextHeadersLike | NextRequestLike | null | undefined,
): string {
  if (!headersOrRequest) return "";

  const headerStore =
    "headers" in headersOrRequest
      ? headersOrRequest.headers
      : headersOrRequest;

  const fromForwarded = extractNextBeaconHostname(
    headerStore.get("x-forwarded-host"),
  );
  if (fromForwarded) return fromForwarded;

  const fromHost = extractNextBeaconHostname(headerStore.get("host"));
  if (fromHost) return fromHost;

  if ("url" in headersOrRequest && headersOrRequest.url) {
    return extractNextBeaconHostname(headersOrRequest.url);
  }

  return "";
}

/**
 * Returns `true` only when `hostOrUrl` resolves to a non-empty production hostname that
 * passes `NON_PROD_HOST_RE`, optional `excludeHosts`, and optional `allowedHosts`.
 */
export function isProductionNextBeaconHost(
  hostOrUrl: string | null | undefined,
  options: NextBeaconHostOptions = {},
): boolean {
  const hostname = extractNextBeaconHostname(hostOrUrl);
  if (!hostname) return false;
  if (NON_PROD_HOST_RE.test(hostname)) return false;
  if (matchesAnyHostPattern(hostname, options.excludeHosts)) return false;

  const allowed = (options.allowedHosts ?? []).filter(
    (entry) => entry.trim().length > 0,
  );
  if (allowed.length > 0) {
    return matchesAnyHostPattern(hostname, allowed);
  }
  return true;
}

/**
 * Resolves a Cloudflare Web Analytics token from `CF_BEACON_TOKEN`,
 * `PUBLIC_CF_BEACON_TOKEN`, or `NEXT_PUBLIC_CF_BEACON_TOKEN`.
 */
export function resolveNextBeaconToken(
  env: NextBeaconEnv | null | undefined = readRuntimeEnv(),
): string | null {
  if (!env) return null;
  const raw =
    env.CF_BEACON_TOKEN ??
    env.PUBLIC_CF_BEACON_TOKEN ??
    env.NEXT_PUBLIC_CF_BEACON_TOKEN ??
    "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds strict-TypeScript `<script>` props ready to spread in `app/layout.tsx`:
 * `<script {...beaconProps} />`.
 */
export function createNextBeaconAttributes(
  options: NextBeaconAttributesOptions,
): NextBeaconScriptProps {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }

  const endpoint = normalizeEndpoint(options.endpoint);
  const src = normalizeScriptSrc(options.scriptSrc);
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
 * Computes `<script>` props for Next.js App Router Server Components (`app/layout.tsx`),
 * reading `x-nonce` and `x-forwarded-host`/`host` from `await headers()` automatically and
 * returning `null` when disabled, missing a token, or serving a non-production host.
 */
export function getNextBeaconProps(
  options: GetNextBeaconPropsOptions = {},
): NextBeaconScriptProps | null {
  if (options.enabled === false) return null;

  const env = options.env !== undefined ? options.env : readRuntimeEnv();
  const token = options.token?.trim() || resolveNextBeaconToken(env) || "";
  if (!token) return null;

  const hostname = options.host
    ? extractNextBeaconHostname(options.host)
    : resolveNextRequestHost(options.headers ?? options.request);

  if (
    !isProductionNextBeaconHost(hostname, {
      allowedHosts: options.allowedHosts,
      excludeHosts: options.excludeHosts,
    })
  ) {
    return null;
  }

  const nonceHeaderName =
    options.nonceHeader === undefined ? "x-nonce" : options.nonceHeader;
  const headerStore = options.headers ?? options.request?.headers ?? null;
  const resolvedNonce =
    options.nonce !== undefined
      ? options.nonce
      : nonceHeaderName && headerStore
        ? headerStore.get(nonceHeaderName)
        : undefined;

  return createNextBeaconAttributes({
    token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: resolvedNonce,
  });
}

/**
 * Builds a minimal, production-host-guarded inline loader snippet for static Next.js builds
 * (`output: "export"`) where request headers are unavailable at render time.
 */
export function buildNextBeaconLoaderSnippet(
  options: NextBeaconLoaderOptions,
): string {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }

  const src = normalizeScriptSrc(options.scriptSrc);
  const endpoint = normalizeEndpoint(options.endpoint);
  const prodOnly = options.prodOnly ?? true;
  const beaconConfig = JSON.stringify({ token, send: { to: endpoint } });

  const extraExcludePatterns = (options.excludeHosts ?? [])
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host.length > 0)
    .map((host) =>
      host.startsWith("*.")
        ? `(?:^|\\.)${escapeRegExp(host.slice(2))}$`
        : host.startsWith(".")
          ? `(?:^|\\.)${escapeRegExp(host.slice(1))}$`
          : `^${escapeRegExp(host)}$`,
    );

  const nonProdCheck = prodOnly
    ? [
        `var h=location.hostname;`,
        `if(${NON_PROD_HOST_RE.toString()}.test(h))return;`,
        ...(extraExcludePatterns.length > 0
          ? [`if(/${extraExcludePatterns.join("|")}/i.test(h))return;`]
          : []),
      ].join("")
    : "";

  return `(function(){try{${nonProdCheck}var s=document.createElement("script");s.defer=true;s.src=${escapeInlineScriptJson(src)};s.setAttribute("data-cf-beacon",${escapeInlineScriptJson(beaconConfig)});(document.head||document.documentElement).appendChild(s)}catch(_e){}})();`;
}

/**
 * Builds a strict same-origin `Content-Security-Policy` header string for Next.js
 * `middleware.ts` without allowlisting `static.cloudflareinsights.com` or `cloudflareinsights.com`.
 */
export function createNextCspHeader(options: NextCspOptions = {}): string {
  const nonce = options.nonce?.trim() ?? "";
  const scriptParts = [
    "'self'",
    ...(nonce ? [`'nonce-${nonce}'`, "'strict-dynamic'"] : []),
    ...(options.scriptSrc ?? []),
  ];
  const connectParts = ["'self'", ...(options.connectSrc ?? [])];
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
    ...(options.extraDirectives ?? []),
  ];

  return directives.join("; ");
}

/**
 * Creates a `next.config.ts` `headers()` entry serving `/metrics.js` with long-lived
 * CDN caching, JavaScript MIME type, and `X-Content-Type-Options: nosniff`.
 */
export function createNextMetricsHeaderEntry(
  options: FaroNextHeadersOptions = {},
): NextConfigHeaderRule {
  const source = normalizeScriptSrc(options.scriptPath);
  const cacheControl = options.cacheControl?.trim() || DEFAULT_CACHE_CONTROL;

  return {
    source,
    headers: [
      {
        key: "Content-Type",
        value: NEXT_METRICS_RESPONSE_HEADERS["Content-Type"],
      },
      {
        key: "Cache-Control",
        value: cacheControl,
      },
      {
        key: "X-Content-Type-Options",
        value: NEXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"],
      },
    ],
  };
}

/**
 * Wraps a `next.config.ts` / `next.config.mjs` config object to serve `/metrics.js`
 * with explicit MIME, caching, and `nosniff` headers while preserving existing `headers()`.
 */
export function withFaroNextHeaders<TConfig extends NextConfigLike>(
  nextConfig: TConfig = {} as TConfig,
  options: FaroNextHeadersOptions = {},
): TConfig & {
  headers: () => Promise<readonly NextConfigHeaderRule[]>;
} {
  const existingHeaders = nextConfig.headers;
  const entry = createNextMetricsHeaderEntry(options);

  return {
    ...nextConfig,
    async headers(): Promise<readonly NextConfigHeaderRule[]> {
      const resolved = existingHeaders ? await existingHeaders() : [];
      if (resolved.some((rule) => rule.source === entry.source)) {
        return resolved;
      }
      return [...resolved, entry];
    },
  };
}

async function resolveFallbackCode(
  fallbackCode: FaroNextHandlerOptions["fallbackCode"],
): Promise<string | null> {
  if (typeof fallbackCode === "string") return fallbackCode;
  if (typeof fallbackCode === "function") return await fallbackCode();
  return null;
}

/**
 * Creates a zero-dependency Next.js App Router Route Handler (`app/metrics.js/route.ts`)
 * that fetches Cloudflare's upstream `beacon.min.js`, strips legacy ES polyfills,
 * rewrites the RUM ingest endpoint to same-origin `/cdn-cgi/rum`, and caches the result.
 *
 * Usage in `app/metrics.js/route.ts`:
 * ```ts
 * import { createNextMetricsHandler } from "@roier/faro/next";
 * export const GET = createNextMetricsHandler();
 * export const HEAD = GET;
 * ```
 */
export function createNextMetricsHandler(
  options: FaroNextHandlerOptions = {},
): (request?: NextRequestLike | null) => Promise<Response> {
  const endpoint = normalizeEndpoint(options.endpoint);
  const source = options.source?.trim() || DEFAULT_BEACON_URL;
  const cacheTtlMs = Math.max(
    0,
    (options.cacheTtlSeconds ?? DEFAULT_CACHE_TTL_SECONDS) * 1000,
  );
  const cacheControl = options.cacheControl?.trim() || DEFAULT_CACHE_CONTROL;
  const failOnRemainingPolyfills = options.failOnRemainingPolyfills ?? true;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  let cached: FaroNextPreparedBeacon | null = null;
  let inflight: Promise<FaroNextPreparedBeacon> | null = null;

  async function refreshBeacon(): Promise<FaroNextPreparedBeacon> {
    if (typeof fetchFn !== "function") {
      throw new Error(
        "Faro Next.js handler requires global `fetch` or `options.fetchImpl`.",
      );
    }

    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer =
      controller && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : undefined;

    try {
      const upstream = await fetchFn(source, {
        ...(controller ? { signal: controller.signal } : {}),
        headers: { Accept: "application/javascript, text/javascript, */*" },
      });

      if (!upstream.ok) {
        throw new Error(
          `Upstream Cloudflare beacon returned HTTP ${upstream.status} from ${source}`,
        );
      }

      const raw = await upstream.text();
      const strip = stripCloudflareBeacon(raw, { endpoint });

      if (failOnRemainingPolyfills && strip.remainingPolyfills.length > 0) {
        throw new Error(
          `Faro Next.js handler refused to serve beacon with remaining polyfills: ${strip.remainingPolyfills.join(", ")}`,
        );
      }

      const prepared: FaroNextPreparedBeacon = {
        code: strip.code,
        strip,
        fromFallback: false,
        cachedAt: Date.now(),
      };
      cached = prepared;
      await options.onResult?.(prepared);
      return prepared;
    } catch (error) {
      if (cached) {
        const stale: FaroNextPreparedBeacon = {
          ...cached,
          fromFallback: true,
        };
        await options.onResult?.(stale);
        return stale;
      }

      const fallback = await resolveFallbackCode(options.fallbackCode);
      if (fallback !== null) {
        const prepared: FaroNextPreparedBeacon = {
          code: fallback,
          strip: null,
          fromFallback: true,
          cachedAt: Date.now(),
        };
        cached = prepared;
        await options.onResult?.(prepared);
        return prepared;
      }

      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async function resolveBeacon(): Promise<FaroNextPreparedBeacon> {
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

  return async function handleNextMetricsRequest(
    request?: NextRequestLike | null,
  ): Promise<Response> {
    const method = (request?.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    try {
      const prepared = await resolveBeacon();
      const headers = new Headers({
        "Content-Type": NEXT_METRICS_RESPONSE_HEADERS["Content-Type"],
        "Cache-Control": cacheControl,
        "X-Content-Type-Options":
          NEXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"],
      });

      if (prepared.strip) {
        headers.set("X-Faro-Saved-Bytes", String(prepared.strip.savedBytes));
        headers.set(
          "X-Faro-Stripped-Count",
          String(prepared.strip.strippedCount),
        );
      }
      if (prepared.fromFallback) {
        headers.set("X-Faro-Fallback", "1");
      }

      return new Response(method === "HEAD" ? null : prepared.code, {
        status: 200,
        headers,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);
      return new Response(`Faro upstream error: ${message}`, {
        status: 502,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
  };
}
