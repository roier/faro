export declare const DEFAULT_ENDPOINT: "/cdn-cgi/rum";
export declare const DEFAULT_SCRIPT_SRC: "/metrics.js";
/**
 * Default non-production host matcher covering localhost, loopback IPs, local TLDs,
 * common preview platforms (including Shopify Oxygen `.myshopify.dev`), and staging/preview prefixes.
 */
export declare const NON_PROD_HOST_RE: RegExp;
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
export declare function extractBeaconHostname(hostOrUrl: string | null | undefined): string;
/**
 * Resolves the normalized hostname from a Hydrogen/Remix `Request` (`x-forwarded-host`,
 * `host`, or `request.url`).
 */
export declare function resolveRequestBeaconHost(request: RequestLike | null | undefined): string;
/**
 * Returns `true` only when `hostOrUrl` resolves to a non-empty production hostname that
 * passes non-prod regex checks, optional `excludeHosts`, and optional `allowedHosts`.
 */
export declare function isProductionBeaconHost(hostOrUrl: string | null | undefined, options?: HydrogenBeaconHostOptions): boolean;
/**
 * Reads `CF_BEACON_TOKEN` (preferred server-only secret) or `PUBLIC_CF_BEACON_TOKEN`
 * from an environment object such as Hydrogen's `context.env`.
 */
export declare function resolveHydrogenBeaconToken(env: HydrogenBeaconEnv | null | undefined): string | null;
/**
 * Builds strict-TypeScript `<script>` props ready to spread in Hydrogen's `app/root.tsx`.
 * Pair with `<script {...beaconProps} nonce={nonce} />` using Hydrogen's `useNonce()`.
 */
export declare function createBeaconScriptAttributes(options: HydrogenBeaconAttributesOptions): HydrogenBeaconScriptProps;
/**
 * Computes `<script>` props for Hydrogen's `root.tsx` `loader` / `Layout`, returning `null`
 * whenever analytics are disabled, the token is missing, or the request host is non-production.
 */
export declare function getHydrogenBeaconProps(options: GetHydrogenBeaconPropsOptions): HydrogenBeaconScriptProps | null;
/**
 * Recommended `Cache-Control` and MIME headers for `/metrics.js` in Hydrogen servers
 * (Cloud Run Express/Node adapters or Oxygen/Cloudflare asset headers).
 */
export declare const METRICS_RESPONSE_HEADERS: {
    readonly "Content-Type": "application/javascript; charset=utf-8";
    readonly "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400";
    readonly "X-Content-Type-Options": "nosniff";
};
