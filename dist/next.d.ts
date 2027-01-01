import { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT, type StripResult } from "./strip.js";
export { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT };
export declare const DEFAULT_SCRIPT_SRC: "/metrics.js";
/**
 * Default non-production host matcher covering localhost, loopback IPs, local TLDs,
 * common preview platforms (`.vercel.app`, `.pages.dev`, `.workers.dev`, `.run.app`,
 * `.netlify.app`, `.amplifyapp.com`), and staging/preview prefixes.
 */
export declare const NON_PROD_HOST_RE: RegExp;
export declare const NEXT_METRICS_RESPONSE_HEADERS: {
    readonly "Content-Type": "application/javascript; charset=utf-8";
    readonly "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400";
    readonly "X-Content-Type-Options": "nosniff";
};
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
    readonly headers?: () => Promise<readonly NextConfigHeaderRule[]> | readonly NextConfigHeaderRule[];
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
/**
 * Extracts and normalizes a lowercase hostname (without port or trailing dot) from
 * a `Host` / `X-Forwarded-Host` header value or full URL string.
 */
export declare function extractNextBeaconHostname(hostOrUrl: string | null | undefined): string;
/**
 * Resolves the normalized hostname from Next.js `headers()` or a `Request` / `NextRequest`
 * (`x-forwarded-host`, `host`, or `request.url`).
 */
export declare function resolveNextRequestHost(headersOrRequest: NextHeadersLike | NextRequestLike | null | undefined): string;
/**
 * Returns `true` only when `hostOrUrl` resolves to a non-empty production hostname that
 * passes `NON_PROD_HOST_RE`, optional `excludeHosts`, and optional `allowedHosts`.
 */
export declare function isProductionNextBeaconHost(hostOrUrl: string | null | undefined, options?: NextBeaconHostOptions): boolean;
/**
 * Resolves a Cloudflare Web Analytics token from `CF_BEACON_TOKEN`,
 * `PUBLIC_CF_BEACON_TOKEN`, or `NEXT_PUBLIC_CF_BEACON_TOKEN`.
 */
export declare function resolveNextBeaconToken(env?: NextBeaconEnv | null | undefined): string | null;
/**
 * Builds strict-TypeScript `<script>` props ready to spread in `app/layout.tsx`:
 * `<script {...beaconProps} />`.
 */
export declare function createNextBeaconAttributes(options: NextBeaconAttributesOptions): NextBeaconScriptProps;
/**
 * Computes `<script>` props for Next.js App Router Server Components (`app/layout.tsx`),
 * reading `x-nonce` and `x-forwarded-host`/`host` from `await headers()` automatically and
 * returning `null` when disabled, missing a token, or serving a non-production host.
 */
export declare function getNextBeaconProps(options?: GetNextBeaconPropsOptions): NextBeaconScriptProps | null;
/**
 * Builds a minimal, production-host-guarded inline loader snippet for static Next.js builds
 * (`output: "export"`) where request headers are unavailable at render time.
 */
export declare function buildNextBeaconLoaderSnippet(options: NextBeaconLoaderOptions): string;
/**
 * Builds a strict same-origin `Content-Security-Policy` header string for Next.js
 * `middleware.ts` without allowlisting `static.cloudflareinsights.com` or `cloudflareinsights.com`.
 */
export declare function createNextCspHeader(options?: NextCspOptions): string;
/**
 * Creates a `next.config.ts` `headers()` entry serving `/metrics.js` with long-lived
 * CDN caching, JavaScript MIME type, and `X-Content-Type-Options: nosniff`.
 */
export declare function createNextMetricsHeaderEntry(options?: FaroNextHeadersOptions): NextConfigHeaderRule;
/**
 * Wraps a `next.config.ts` / `next.config.mjs` config object to serve `/metrics.js`
 * with explicit MIME, caching, and `nosniff` headers while preserving existing `headers()`.
 */
export declare function withFaroNextHeaders<TConfig extends NextConfigLike>(nextConfig?: TConfig, options?: FaroNextHeadersOptions): TConfig & {
    headers: () => Promise<readonly NextConfigHeaderRule[]>;
};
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
export declare function createNextMetricsHandler(options?: FaroNextHandlerOptions): (request?: NextRequestLike | null) => Promise<Response>;
