import { type StripResult } from "./strip.js";
export type AstroCommand = "dev" | "build" | "preview" | "sync";
export type AstroInjectScriptStage = "head-inline" | "before-hydration" | "page" | "page-ssr";
export interface FaroAstroLogger {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
}
export interface AstroConfigLike {
    readonly root?: URL;
    readonly publicDir?: URL;
    readonly outDir?: URL;
}
export interface AstroConfigSetupOptions {
    readonly config: AstroConfigLike;
    readonly command: AstroCommand;
    readonly isRestart?: boolean;
    readonly injectScript: (stage: AstroInjectScriptStage, content: string) => void;
    readonly logger: FaroAstroLogger;
}
export interface AstroBuildStartOptions {
    readonly logger: FaroAstroLogger;
}
export interface FaroAstroBeaconConfig {
    /** Cloudflare Web Analytics site token. */
    readonly token: string;
    /** Skip loading beacon on localhost, preview, and staging hostnames (default true). */
    readonly prodOnly?: boolean;
    /** Additional hostnames or domain suffixes (e.g. "preview.example.com") to exclude when prodOnly is true. */
    readonly excludeHosts?: readonly string[];
    /** Inject the loader snippet during `astro dev` as well (default false). */
    readonly includeDev?: boolean;
}
export interface FaroAstroOptions {
    /** Output path relative to Astro's `publicDir`, or an absolute path (default "metrics.js"). */
    readonly outFile?: string;
    /** Same-origin RUM ingest path (default "/cdn-cgi/rum"). */
    readonly endpoint?: string;
    /** Upstream Cloudflare beacon URL (default DEFAULT_BEACON_URL). */
    readonly source?: string;
    /** Optional local raw beacon file to read instead of fetching over HTTPS. */
    readonly inputPath?: string;
    /** Public URL path used when generating script attributes/snippets (default "/metrics.js"). */
    readonly scriptPath?: string;
    /** Astro lifecycle commands that trigger refreshing `outFile` (default ["build"]). */
    readonly commands?: readonly AstroCommand[];
    /** Keep an existing non-empty `outFile` on disk if upstream fetch fails (default true). */
    readonly fallbackOnNetworkError?: boolean;
    /** Throw if any guarded legacy polyfill remains after stripping (default true). */
    readonly failOnRemainingPolyfills?: boolean;
    /** Validate stripped JavaScript syntax with `node:vm` before writing (default true). */
    readonly validateSyntax?: boolean;
    /** Optional `head-inline` loader injection when you prefer automatic `<head>` wiring via `astro:config:setup`. */
    readonly injectBeacon?: FaroAstroBeaconConfig;
    /** Custom `fetch` implementation (useful for tests or custom proxies). */
    readonly fetchImpl?: typeof globalThis.fetch;
    /** Upstream fetch timeout in milliseconds (default 15000). */
    readonly timeoutMs?: number;
    /** Optional hook invoked after each refresh attempt. */
    readonly onResult?: (result: FaroAstroRefreshResult) => void | Promise<void>;
}
export interface FaroAstroRefreshOptions {
    readonly outPath: string;
    readonly endpoint?: string;
    readonly source?: string;
    readonly inputPath?: string;
    readonly fallbackOnNetworkError?: boolean;
    readonly failOnRemainingPolyfills?: boolean;
    readonly validateSyntax?: boolean;
    readonly fetchImpl?: typeof globalThis.fetch;
    readonly timeoutMs?: number;
    readonly logger?: FaroAstroLogger;
}
export interface FaroAstroRefreshResult {
    readonly outPath: string;
    readonly fromCacheFallback: boolean;
    readonly strip: StripResult | null;
}
export interface BeaconScriptAttributes {
    readonly defer: true;
    readonly src: string;
    readonly "data-cf-beacon": string;
}
export interface FaroAstroIntegration {
    readonly name: string;
    readonly hooks: {
        readonly "astro:config:setup": (options: AstroConfigSetupOptions) => Promise<void>;
        readonly "astro:build:start": (options: AstroBuildStartOptions) => Promise<void>;
    };
}
/**
 * Builds `<script is:inline>` attributes for Astro templates (`Layout.astro`).
 * Rendering `<script is:inline {...createBeaconAttributes({ token })}></script>`
 * preserves `defer` and `data-cf-beacon` verbatim without requiring `'unsafe-inline'` CSP.
 */
export declare function createBeaconAttributes(options: {
    readonly token: string;
    readonly endpoint?: string;
    readonly scriptSrc?: string;
}): BeaconScriptAttributes;
/**
 * Builds a minimal inline `<head>` loader script for Astro `injectScript("head-inline", ...)`.
 * Note: inline scripts require `'unsafe-inline'` or a CSP hash/nonce; for strict CSP without
 * `'unsafe-inline'`, prefer `<script is:inline {...createBeaconAttributes(...)} />` in your layout.
 */
export declare function buildBeaconLoaderSnippet(config: FaroAstroBeaconConfig, options?: {
    readonly endpoint?: string;
    readonly scriptSrc?: string;
}): string;
/**
 * Fetches (or reads locally), strips legacy polyfills, syntax-checks, and writes `/metrics.js`.
 */
export declare function refreshMetricsScript(options: FaroAstroRefreshOptions): Promise<FaroAstroRefreshResult>;
/**
 * Astro integration that refreshes first-party `public/metrics.js` cleanly during builds
 * and optionally injects a production-guarded Cloudflare Web Analytics loader.
 */
export declare function faroAstro(options?: FaroAstroOptions): FaroAstroIntegration;
export default faroAstro;
