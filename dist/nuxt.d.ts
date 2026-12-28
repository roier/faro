import { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT, type StripResult } from "./strip.js";
export { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT };
export declare const DEFAULT_SCRIPT_SRC: "/metrics.js";
/**
 * Default non-production host matcher covering localhost, loopback IPs, local TLDs,
 * common preview platforms, and staging/preview prefixes.
 */
export declare const NON_PROD_HOST_RE: RegExp;
export declare const NUXT_METRICS_RESPONSE_HEADERS: {
    readonly "Content-Type": "application/javascript; charset=utf-8";
    readonly "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400";
    readonly "X-Content-Type-Options": "nosniff";
};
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
    hook(name: "nitro:config", callback: (nitroConfig: FaroNitroConfigLike) => void | Promise<void>): void;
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
/**
 * Extracts and normalizes a lowercase hostname (without port or trailing dot) from
 * a `Host` / `X-Forwarded-Host` header value or full URL string.
 */
export declare function extractNuxtBeaconHostname(hostOrUrl: string | null | undefined): string;
/**
 * Resolves the normalized request hostname from a Nitro / h3 `H3Event`
 * (`x-forwarded-host`, `host`, or `req.url`).
 */
export declare function resolveNitroRequestHost(event: FaroNitroEvent | null | undefined): string;
/**
 * Returns `true` only when `hostOrUrl` resolves to a production hostname that passes
 * `NON_PROD_HOST_RE`, optional `excludeHosts`, and optional `allowedHosts`.
 */
export declare function isProductionNuxtBeaconHost(hostOrUrl: string | null | undefined, options?: NuxtBeaconHostOptions): boolean;
/**
 * Builds strict-CSP `<script defer>` attributes for Nuxt `app.head.script` or `useHead()`.
 */
export declare function createNuxtBeaconAttributes(options: NuxtBeaconAttributesOptions): NuxtBeaconScriptAttributes;
/**
 * Builds a minimal production-guarded inline loader snippet for Nuxt `useHead()` / `app.head.script`
 * when static builds deploy across both preview (`*.pages.dev`, `localhost`) and production hosts.
 */
export declare function buildNuxtBeaconLoaderSnippet(config: NuxtBeaconConfig): string;
/**
 * Creates a Nuxt Unhead `<script>` entry suitable for `app.head.script` or `useHead({ script: [...] })`.
 * Emits an external `<script defer src="/metrics.js">` tag when `prodOnly` is `false` (strict CSP),
 * or a production-host-guarded inline loader when `prodOnly` is `true` (default).
 */
export declare function createNuxtHeadScript(config: NuxtBeaconConfig): NuxtHeadScriptEntry;
/**
 * Resolves a strict-CSP external `<script defer>` entry for SSR `app.vue` / `useHead()`,
 * returning `null` whenever analytics are disabled, the token is empty, or the request
 * host is non-production. Automatically reads `event.context.security.nonce` when present.
 */
export declare function getNuxtBeaconHeadScript(options: GetNuxtBeaconHeadScriptOptions): NuxtBeaconScriptAttributes | null;
/**
 * Creates a zero-dependency, edge-safe Nitro server-route handler serving stripped `/metrics.js`.
 * Compatible with Nuxt `server/routes/metrics.js.ts` (`defineEventHandler(createNitroMetricsHandler())`)
 * and standalone Nitro servers across Node.js, Cloudflare Workers/Pages, Vercel, Netlify, Deno, and Bun.
 */
export declare function createNitroMetricsHandler(options?: FaroNitroHandlerOptions): (event?: FaroNitroEvent) => Promise<Response>;
/**
 * Nuxt 3/4 module wiring a Nitro server route for first-party `/metrics.js`,
 * cache/MIME `routeRules`, optional static `prerender`, and `<head>` beacon injection.
 *
 * Supports both `modules: [faroNuxt({ token })]` and `modules: [["@roier/faro/nuxt", { token }]]`.
 */
declare const NUXT_MODULE_META: {
    readonly name: "@roier/faro/nuxt";
    readonly configKey: "faro";
};
export interface FaroNuxtCallable {
    (options?: FaroNuxtModuleOptions): FaroNuxtModule;
    (inlineOptions: FaroNuxtModuleOptions, nuxt: FaroNuxtInstance): void;
}
export interface FaroNuxtModuleFactory extends FaroNuxtCallable {
    readonly meta: typeof NUXT_MODULE_META;
}
/**
 * Nuxt 3/4 module wiring a Nitro server route for first-party `/metrics.js`,
 * cache/MIME `routeRules`, optional static `prerender`, and `<head>` beacon injection.
 *
 * Supports both `modules: [faroNuxt({ token })]` and `modules: [["@roier/faro/nuxt", { token }]]`.
 */
export declare const faroNuxt: FaroNuxtModuleFactory;
export default faroNuxt;
