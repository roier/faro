// Faro — Zero-dependency Nuxt 3/4 & Nitro server-route adapter for first-party /metrics.js
// Edge-safe (Node.js, Cloudflare Workers/Pages, Vercel Edge, Netlify Edge, Deno, Bun).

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
const VIRTUAL_HANDLER_ID = "#faro/metrics-handler" as const;

/**
 * Default non-production host matcher covering localhost, loopback IPs, local TLDs,
 * common preview platforms, and staging/preview prefixes.
 */
export const NON_PROD_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$|\.(?:local|test|pages\.dev|workers\.dev|vercel\.app|netlify\.app|run\.app|nuxt\.dev|nitro\.build)$|^(?:staging|preview)\./i;

export const NUXT_METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
  "X-Content-Type-Options": "nosniff",
} as const;

export interface FaroNitroHeaderMap {
  readonly [key: string]: string | readonly string[] | undefined;
}

export interface FaroNitroEvent {
  readonly method?: string;
  readonly path?: string;
  readonly headers?: {
    get(name: string): string | null;
  };
  readonly req?: {
    readonly method?: string;
    readonly url?: string;
    readonly headers?: {
      get?(name: string): string | null;
    } & FaroNitroHeaderMap;
  };
  readonly node?: {
    readonly req?: {
      readonly method?: string;
      readonly url?: string;
      readonly headers?: FaroNitroHeaderMap;
    };
  };
  readonly context?: {
    readonly security?: {
      readonly nonce?: string;
    };
  };
}

export interface FaroNuxtPreparedBeacon {
  readonly code: string;
  readonly strip: StripResult | null;
  readonly fromFallback: boolean;
  readonly cachedAt: number;
}

export interface FaroNitroHandlerOptions {
  /** Same-origin RUM ingest path (default "/cdn-cgi/rum"). */
  readonly endpoint?: string;
  /** Upstream Cloudflare beacon URL (default DEFAULT_BEACON_URL). */
  readonly source?: string;
  /** In-memory cache TTL in seconds (default 86400; 0 disables TTL reuse). */
  readonly cacheTtlSeconds?: number;
  /** Custom `Cache-Control` response header value. */
  readonly cacheControl?: string;
  /** Reject stripped output if any guarded legacy polyfill remains (default true). */
  readonly failOnRemainingPolyfills?: boolean;
  /** Optional fallback script returned when upstream fetch fails on a cold cache. */
  readonly fallbackCode?: string | (() => string | Promise<string>);
  /** Custom `fetch` implementation (useful for tests or custom proxies). */
  readonly fetchImpl?: typeof globalThis.fetch;
  /** Upstream fetch timeout in milliseconds (default 15000). */
  readonly timeoutMs?: number;
  /** Optional hook invoked after a fresh strip or fallback resolution. */
  readonly onResult?: (result: FaroNuxtPreparedBeacon) => void | Promise<void>;
}

export interface NuxtBeaconHostOptions {
  /**
   * Optional explicit production host allowlist (exact hosts like `"example.com"`
   * or wildcard subdomains like `"*.example.com"` or `".example.com"`).
   */
  readonly allowedHosts?: readonly string[];
  /**
   * Additional hostnames or wildcard patterns (e.g. `"preview.example.com"`)
   * to exclude even if they do not match `NON_PROD_HOST_RE`.
   */
  readonly excludeHosts?: readonly string[];
}

export interface NuxtBeaconAttributesOptions {
  /** Cloudflare Web Analytics site token. */
  readonly token: string;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Optional CSP nonce attribute. */
  readonly nonce?: string | null;
}

export interface NuxtBeaconScriptAttributes {
  readonly defer: true;
  readonly src: string;
  readonly "data-cf-beacon": string;
  readonly nonce?: string;
}

export interface NuxtBeaconConfig {
  /** Cloudflare Web Analytics site token. */
  readonly token: string;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Skip loading beacon on localhost, preview, and staging hostnames (default true). */
  readonly prodOnly?: boolean;
  /** Additional hostnames or domain suffixes to exclude when `prodOnly` is true. */
  readonly excludeHosts?: readonly string[];
  /** Optional CSP nonce attribute. */
  readonly nonce?: string | null;
}

export interface NuxtHeadScriptEntry {
  readonly defer?: true;
  readonly src?: string;
  readonly "data-cf-beacon"?: string;
  readonly nonce?: string;
  readonly innerHTML?: string;
}

export interface GetNuxtBeaconHeadScriptOptions extends NuxtBeaconHostOptions {
  /** Cloudflare Web Analytics site token. */
  readonly token?: string | null;
  /** Incoming Nitro/h3 `H3Event` (e.g. from `useRequestEvent()`). */
  readonly event?: FaroNitroEvent | null;
  /** Explicit `Host`, `X-Forwarded-Host`, or URL string when `event` is not passed. */
  readonly host?: string | null;
  /** Additional runtime gate (default `true`). */
  readonly enabled?: boolean;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** First-party script path (default `"/metrics.js"`). */
  readonly scriptSrc?: string;
  /** Optional CSP nonce (falls back to `event.context.security.nonce` when present). */
  readonly nonce?: string | null;
}

export interface FaroNitroVirtualHandlerEntry {
  readonly route: string;
  readonly handler: string;
  readonly method?: string;
}

export interface FaroNitroRouteRule {
  readonly headers?: Record<string, string>;
}

export interface FaroNitroConfigLike {
  handlers?: FaroNitroVirtualHandlerEntry[];
  virtual?: Record<string, string | (() => string)>;
  routeRules?: Record<string, FaroNitroRouteRule>;
  prerender?: {
    routes?: string[];
  };
}

export interface FaroNuxtAppHeadConfig {
  script?: NuxtHeadScriptEntry[];
}

export interface FaroNuxtOptionsLike {
  ssr?: boolean;
  faro?: FaroNuxtModuleOptions;
  app?: {
    baseURL?: string;
    head?: FaroNuxtAppHeadConfig;
  };
}

export interface FaroNuxtInstance {
  readonly options: FaroNuxtOptionsLike;
  hook(
    name: "nitro:config",
    callback: (nitroConfig: FaroNitroConfigLike) => void | Promise<void>,
  ): void;
}

export interface FaroNuxtModuleOptions {
  /** Public route path for the Nitro metrics handler (default `"/metrics.js"`). */
  readonly scriptPath?: string;
  /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
  readonly endpoint?: string;
  /** Upstream Cloudflare beacon URL (default DEFAULT_BEACON_URL). */
  readonly source?: string;
  /** In-memory cache TTL in seconds inside the Nitro route handler (default 86400). */
  readonly cacheTtlSeconds?: number;
  /** Prerender `/metrics.js` during `nuxt generate` / static builds (defaults to `!nuxt.options.ssr`). */
  readonly prerender?: boolean;
  /** Cloudflare Web Analytics token for automatic `app.head.script` registration. */
  readonly token?: string;
  /** Optional CSP nonce or placeholder applied to injected `<script>` tags. */
  readonly nonce?: string | null;
  /** Skip loading beacon on localhost, preview, and staging hostnames (default true). */
  readonly prodOnly?: boolean;
  /** Additional hostnames or domain suffixes to exclude when `prodOnly` is true. */
  readonly excludeHosts?: readonly string[];
  /** Set `false` to only mount the Nitro route and manage `<head>` tags via `useHead()`. */
  readonly injectHead?: boolean;
}

export interface FaroNuxtModule {
  (inlineOptions: FaroNuxtModuleOptions | undefined, nuxt: FaroNuxtInstance): Promise<void> | void;
  readonly meta?: {
    readonly name: string;
    readonly configKey: string;
  };
}

function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function normalizeScriptPath(scriptPath: string | undefined, baseUrl = "/"): string {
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

function normalizeNitroRoute(scriptPath: string | undefined): string {
  const raw = (scriptPath ?? DEFAULT_SCRIPT_SRC).trim() || DEFAULT_SCRIPT_SRC;
  return raw.startsWith("/") ? raw : `/${raw}`;
}

/**
 * Extracts and normalizes a lowercase hostname (without port or trailing dot) from
 * a `Host` / `X-Forwarded-Host` header value or full URL string.
 */
export function extractNuxtBeaconHostname(hostOrUrl: string | null | undefined): string {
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

function readHeaderValue(
  headers: FaroNitroHeaderMap | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (typeof direct === "string") return direct;
  if (Array.isArray(direct) && direct.length > 0) {
    return direct[0] ?? null;
  }
  return null;
}

/**
 * Resolves the normalized request hostname from a Nitro / h3 `H3Event`
 * (`x-forwarded-host`, `host`, or `req.url`).
 */
export function resolveNitroRequestHost(event: FaroNitroEvent | null | undefined): string {
  if (!event) return "";

  const forwardedHeader =
    event.headers?.get("x-forwarded-host") ??
    event.req?.headers?.get?.("x-forwarded-host") ??
    readHeaderValue(event.req?.headers, "x-forwarded-host") ??
    readHeaderValue(event.node?.req?.headers, "x-forwarded-host");
  const fromForwarded = extractNuxtBeaconHostname(forwardedHeader);
  if (fromForwarded) return fromForwarded;

  const hostHeader =
    event.headers?.get("host") ??
    event.req?.headers?.get?.("host") ??
    readHeaderValue(event.req?.headers, "host") ??
    readHeaderValue(event.node?.req?.headers, "host");
  const fromHost = extractNuxtBeaconHostname(hostHeader);
  if (fromHost) return fromHost;

  return extractNuxtBeaconHostname(event.req?.url ?? event.node?.req?.url);
}

/**
 * Returns `true` only when `hostOrUrl` resolves to a production hostname that passes
 * `NON_PROD_HOST_RE`, optional `excludeHosts`, and optional `allowedHosts`.
 */
export function isProductionNuxtBeaconHost(
  hostOrUrl: string | null | undefined,
  options: NuxtBeaconHostOptions = {},
): boolean {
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

/**
 * Builds strict-CSP `<script defer>` attributes for Nuxt `app.head.script` or `useHead()`.
 */
export function createNuxtBeaconAttributes(
  options: NuxtBeaconAttributesOptions,
): NuxtBeaconScriptAttributes {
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
 * Builds a minimal production-guarded inline loader snippet for Nuxt `useHead()` / `app.head.script`
 * when static builds deploy across both preview (`*.pages.dev`, `localhost`) and production hosts.
 */
export function buildNuxtBeaconLoaderSnippet(config: NuxtBeaconConfig): string {
  const attrs = createNuxtBeaconAttributes({
    token: config.token,
    endpoint: config.endpoint,
    scriptSrc: config.scriptSrc,
    nonce: config.nonce,
  });

  const prodOnly = config.prodOnly ?? true;
  const extraHosts = (config.excludeHosts ?? [])
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  const extraPattern =
    extraHosts.length > 0
      ? `|^(?:${extraHosts.map(escapeRegExp).join("|")})$`
      : "";

  const hostGuard = prodOnly
    ? `var h=location.hostname.toLowerCase();` +
      `if(!h||/^(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0)$|\\.(?:local|test|pages\\.dev|workers\\.dev|vercel\\.app|netlify\\.app|run\\.app|nuxt\\.dev|nitro\\.build)$|^(?:staging|preview)\\.${extraPattern}/i.test(h))return;`
    : "";

  const nonceStatement = attrs.nonce
    ? `s.nonce=${escapeInlineJson(attrs.nonce)};`
    : "";

  return (
    `(function(){${hostGuard}` +
    `var s=document.createElement("script");` +
    `s.defer=true;` +
    nonceStatement +
    `s.src=${escapeInlineJson(attrs.src)};` +
    `s.setAttribute("data-cf-beacon",${escapeInlineJson(attrs["data-cf-beacon"])});` +
    `document.head.appendChild(s);` +
    `})();`
  );
}

/**
 * Creates a Nuxt Unhead `<script>` entry suitable for `app.head.script` or `useHead({ script: [...] })`.
 * Emits an external `<script defer src="/metrics.js">` tag when `prodOnly` is `false` (strict CSP),
 * or a production-host-guarded inline loader when `prodOnly` is `true` (default).
 */
export function createNuxtHeadScript(config: NuxtBeaconConfig): NuxtHeadScriptEntry {
  const prodOnly = config.prodOnly ?? true;
  if (!prodOnly) {
    return createNuxtBeaconAttributes({
      token: config.token,
      endpoint: config.endpoint,
      scriptSrc: config.scriptSrc,
      nonce: config.nonce,
    });
  }

  const nonce = config.nonce?.trim() || undefined;
  const innerHTML = buildNuxtBeaconLoaderSnippet(config);
  return nonce ? { nonce, innerHTML } : { innerHTML };
}

/**
 * Resolves a strict-CSP external `<script defer>` entry for SSR `app.vue` / `useHead()`,
 * returning `null` whenever analytics are disabled, the token is empty, or the request
 * host is non-production. Automatically reads `event.context.security.nonce` when present.
 */
export function getNuxtBeaconHeadScript(
  options: GetNuxtBeaconHeadScriptOptions,
): NuxtBeaconScriptAttributes | null {
  if (options.enabled === false) return null;

  const token = options.token?.trim() ?? "";
  if (!token) return null;

  const hostname = options.host
    ? extractNuxtBeaconHostname(options.host)
    : resolveNitroRequestHost(options.event);

  if (
    !isProductionNuxtBeaconHost(hostname, {
      allowedHosts: options.allowedHosts,
      excludeHosts: options.excludeHosts,
    })
  ) {
    return null;
  }

  const resolvedNonce =
    options.nonce !== undefined
      ? options.nonce
      : options.event?.context?.security?.nonce ?? null;

  return createNuxtBeaconAttributes({
    token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: resolvedNonce,
  });
}

async function fetchUpstreamBeacon(
  source: string,
  fetchImpl: typeof globalThis.fetch,
  timeoutMs: number,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(source, {
      signal: controller.signal,
      headers: { Accept: "application/javascript, text/javascript, */*" },
    });
    if (!res.ok) {
      throw new Error(`Upstream ${source} returned HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function resolveFallbackCode(
  fallback: string | (() => string | Promise<string>) | undefined,
): Promise<string | null> {
  if (!fallback) return null;
  const resolved = typeof fallback === "function" ? await fallback() : fallback;
  return resolved.trim().length > 0 ? resolved : null;
}

/**
 * Creates a zero-dependency, edge-safe Nitro server-route handler serving stripped `/metrics.js`.
 * Compatible with Nuxt `server/routes/metrics.js.ts` (`defineEventHandler(createNitroMetricsHandler())`)
 * and standalone Nitro servers across Node.js, Cloudflare Workers/Pages, Vercel, Netlify, Deno, and Bun.
 */
export function createNitroMetricsHandler(
  options: FaroNitroHandlerOptions = {},
): (event?: FaroNitroEvent) => Promise<Response> {
  const endpoint = options.endpoint?.trim() || DEFAULT_ENDPOINT;
  const source = options.source?.trim() || DEFAULT_BEACON_URL;
  const cacheTtlMs = Math.max(0, options.cacheTtlSeconds ?? DEFAULT_CACHE_TTL_SECONDS) * 1_000;
  const cacheControl =
    options.cacheControl?.trim() || NUXT_METRICS_RESPONSE_HEADERS["Cache-Control"];
  const failOnRemainingPolyfills = options.failOnRemainingPolyfills ?? true;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let cached: FaroNuxtPreparedBeacon | null = null;
  let inflight: Promise<FaroNuxtPreparedBeacon> | null = null;

  const refresh = async (): Promise<FaroNuxtPreparedBeacon> => {
    try {
      const rawSource = await fetchUpstreamBeacon(source, fetchImpl, timeoutMs);
      const strip = stripCloudflareBeacon(rawSource, { endpoint });
      if (failOnRemainingPolyfills && strip.remainingPolyfills.length > 0) {
        throw new Error(
          `Remaining legacy polyfills detected after strip: ${strip.remainingPolyfills.join(", ")}`,
        );
      }

      const fresh: FaroNuxtPreparedBeacon = {
        code: strip.code,
        strip,
        fromFallback: false,
        cachedAt: Date.now(),
      };
      cached = fresh;
      await options.onResult?.(fresh);
      return fresh;
    } catch (err) {
      if (cached) {
        const stale: FaroNuxtPreparedBeacon = {
          code: cached.code,
          strip: cached.strip,
          fromFallback: true,
          cachedAt: cached.cachedAt,
        };
        await options.onResult?.(stale);
        return stale;
      }

      const fallback = await resolveFallbackCode(options.fallbackCode);
      if (fallback) {
        const fallbackEntry: FaroNuxtPreparedBeacon = {
          code: fallback,
          strip: null,
          fromFallback: true,
          cachedAt: Date.now(),
        };
        await options.onResult?.(fallbackEntry);
        return fallbackEntry;
      }

      throw err;
    }
  };

  const getBeacon = async (): Promise<FaroNuxtPreparedBeacon> => {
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

  return async (event?: FaroNitroEvent): Promise<Response> => {
    const method = (
      event?.method ??
      event?.req?.method ??
      event?.node?.req?.method ??
      "GET"
    ).toUpperCase();

    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Cache-Control": "no-store",
        },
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
        "X-Faro-Fallback": entry.fromFallback ? "1" : "0",
      });

      return new Response(method === "HEAD" ? null : entry.code, {
        status: 200,
        headers,
      });
    } catch (err) {
      return new Response(`/* faro: upstream beacon unavailable (${formatError(err)}) */`, {
        status: 502,
        headers: {
          "Content-Type": NUXT_METRICS_RESPONSE_HEADERS["Content-Type"],
          "Cache-Control": "no-store",
          "X-Content-Type-Options": NUXT_METRICS_RESPONSE_HEADERS["X-Content-Type-Options"],
        },
      });
    }
  };
}

function buildVirtualNitroHandlerCode(options: FaroNuxtModuleOptions): string {
  const handlerOpts: Record<string, unknown> = {
    endpoint: options.endpoint?.trim() || DEFAULT_ENDPOINT,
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
    "",
  ].join("\n");
}

function configureNuxtModule(
  inlineOptions: FaroNuxtModuleOptions | undefined,
  nuxt: FaroNuxtInstance,
): void {
  const mergedOptions: FaroNuxtModuleOptions = {
    ...(nuxt.options.faro ?? {}),
    ...(inlineOptions ?? {}),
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
      (entry) => entry.route === nitroRoute && entry.handler === VIRTUAL_HANDLER_ID,
    );
    if (!alreadyRegistered) {
      nitroConfig.handlers.push({
        route: nitroRoute,
        handler: VIRTUAL_HANDLER_ID,
      });
    }

    const existingRule = nitroConfig.routeRules[nitroRoute];
    nitroConfig.routeRules[nitroRoute] = {
      ...existingRule,
      headers: {
        ...NUXT_METRICS_RESPONSE_HEADERS,
        ...(existingRule?.headers ?? {}),
      },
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
        nonce: mergedOptions.nonce,
      }),
    );
  }
}

function isFaroNuxtInstance(value: unknown): value is FaroNuxtInstance {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<FaroNuxtInstance>;
  return typeof candidate.hook === "function" && typeof candidate.options === "object";
}

/**
 * Nuxt 3/4 module wiring a Nitro server route for first-party `/metrics.js`,
 * cache/MIME `routeRules`, optional static `prerender`, and `<head>` beacon injection.
 *
 * Supports both `modules: [faroNuxt({ token })]` and `modules: [["@roier/faro/nuxt", { token }]]`.
 */
const NUXT_MODULE_META = {
  name: "@roier/faro/nuxt",
  configKey: "faro",
} as const;

export interface FaroNuxtCallable {
  (options?: FaroNuxtModuleOptions): FaroNuxtModule;
  (inlineOptions: FaroNuxtModuleOptions, nuxt: FaroNuxtInstance): void;
}

export interface FaroNuxtModuleFactory extends FaroNuxtCallable {
  readonly meta: typeof NUXT_MODULE_META;
}

function faroNuxtImpl(options?: FaroNuxtModuleOptions): FaroNuxtModule;
function faroNuxtImpl(
  inlineOptions: FaroNuxtModuleOptions,
  nuxt: FaroNuxtInstance,
): void;
function faroNuxtImpl(
  options: FaroNuxtModuleOptions = {},
  nuxt?: FaroNuxtInstance,
): FaroNuxtModule | void {
  if (isFaroNuxtInstance(nuxt)) {
    configureNuxtModule(options, nuxt);
    return;
  }

  const moduleFn: FaroNuxtModule = Object.assign(
    (resolvedOptions: FaroNuxtModuleOptions | undefined, targetNuxt: FaroNuxtInstance) => {
      configureNuxtModule({ ...options, ...(resolvedOptions ?? {}) }, targetNuxt);
    },
    { meta: NUXT_MODULE_META },
  );
  return moduleFn;
}

const faroNuxtCallable: FaroNuxtCallable = faroNuxtImpl;

/**
 * Nuxt 3/4 module wiring a Nitro server route for first-party `/metrics.js`,
 * cache/MIME `routeRules`, optional static `prerender`, and `<head>` beacon injection.
 *
 * Supports both `modules: [faroNuxt({ token })]` and `modules: [["@roier/faro/nuxt", { token }]]`.
 */
export const faroNuxt: FaroNuxtModuleFactory = /* @__PURE__ */ Object.assign(
  faroNuxtCallable,
  { meta: NUXT_MODULE_META },
);

export default faroNuxt;
