import { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT, type StripResult } from "./strip.js";
export { DEFAULT_BEACON_URL, DEFAULT_ENDPOINT };
export type FaroViteCommand = "build" | "serve";
export interface FaroViteLogger {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
}
export interface FaroViteResolvedConfig {
    readonly command?: FaroViteCommand;
    readonly root?: string;
    readonly base?: string;
    readonly publicDir?: string | false;
    readonly build?: {
        readonly outDir?: string;
        readonly ssr?: boolean | string;
    };
    readonly logger?: FaroViteLogger;
}
export interface FaroViteEmittedAsset {
    readonly type: "asset";
    readonly fileName: string;
    readonly source: string | Uint8Array;
}
export interface FaroVitePluginContext {
    emitFile(file: FaroViteEmittedAsset): string;
    warn?(message: string): void;
}
export interface FaroViteConnectReq {
    readonly url?: string;
    readonly method?: string;
}
export interface FaroViteConnectRes {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(chunk?: string): void;
}
export type FaroViteNext = (err?: unknown) => void;
export type FaroViteMiddleware = (req: FaroViteConnectReq, res: FaroViteConnectRes, next: FaroViteNext) => void | Promise<void>;
export interface FaroViteMiddlewares {
    use(handler: FaroViteMiddleware): void;
}
export interface FaroViteDevServer {
    readonly middlewares: FaroViteMiddlewares;
}
export interface FaroViteHtmlTagDescriptor {
    readonly tag: string;
    readonly attrs?: Readonly<Record<string, string | boolean>>;
    readonly children?: string;
    readonly injectTo?: "head" | "body" | "head-prepend" | "body-prepend";
}
export interface FaroViteTransformHtmlContext {
    readonly path?: string;
    readonly filename?: string;
    readonly server?: unknown;
}
export interface FaroViteBeaconConfig {
    /** Cloudflare Web Analytics site token. */
    readonly token: string;
    /** Skip loading beacon on localhost, preview, and staging hostnames (default true). */
    readonly prodOnly?: boolean;
    /** Additional hostnames or domain suffixes (e.g. "preview.example.com") to exclude when prodOnly is true. */
    readonly excludeHosts?: readonly string[];
    /** Inject the loader tag during `vite dev` as well (default false). */
    readonly includeDev?: boolean;
    /** Optional CSP nonce attribute added to the injected `<script>` tag. */
    readonly nonce?: string | null;
    /** Target HTML injection slot (default "head"). */
    readonly injectTo?: "head" | "body" | "head-prepend" | "body-prepend";
}
export interface FaroViteOptions {
    /** Emitted asset filename relative to Vite's build output directory (default "metrics.js"). */
    readonly outFile?: string;
    /** Same-origin RUM ingest path (default "/cdn-cgi/rum"). */
    readonly endpoint?: string;
    /** Upstream Cloudflare beacon URL (default DEFAULT_BEACON_URL). */
    readonly source?: string;
    /** Optional local raw beacon file to read instead of fetching over HTTPS. */
    readonly inputPath?: string;
    /** Optional fallback file path on disk (defaults to `<publicDir>/<outFile>` if present). */
    readonly fallbackPath?: string;
    /** Public URL path used for dev/preview middleware and HTML injection (defaults to `base + outFile`). */
    readonly scriptPath?: string;
    /** Serve stripped `/metrics.js` in `vite dev` and `vite preview` middlewares (default true). */
    readonly serveInDev?: boolean;
    /** Emit `metrics.js` during SSR builds (`build.ssr: true`) as well as client builds (default false). */
    readonly emitInSsr?: boolean;
    /** Keep serving/emitting `fallbackPath` if upstream HTTPS fetch fails (default true). */
    readonly fallbackOnNetworkError?: boolean;
    /** Throw if any guarded legacy polyfill remains after stripping (default true). */
    readonly failOnRemainingPolyfills?: boolean;
    /** Validate stripped JavaScript syntax with `node:vm` before emitting (default true). */
    readonly validateSyntax?: boolean;
    /** Optional `index.html` script injection config via `transformIndexHtml`. */
    readonly injectBeacon?: FaroViteBeaconConfig;
    /** Custom `fetch` implementation (useful for tests or custom proxies). */
    readonly fetchImpl?: typeof globalThis.fetch;
    /** Upstream fetch timeout in milliseconds (default 15000). */
    readonly timeoutMs?: number;
    /** Optional hook invoked after preparing/emitting the stripped beacon. */
    readonly onResult?: (result: FaroVitePreparedBeacon) => void | Promise<void>;
}
export interface FaroVitePrepareOptions {
    readonly outFile?: string;
    readonly endpoint?: string;
    readonly source?: string;
    readonly inputPath?: string;
    readonly fallbackPath?: string;
    readonly fallbackOnNetworkError?: boolean;
    readonly failOnRemainingPolyfills?: boolean;
    readonly validateSyntax?: boolean;
    readonly fetchImpl?: typeof globalThis.fetch;
    readonly timeoutMs?: number;
    readonly logger?: FaroViteLogger;
}
export interface FaroVitePreparedBeacon {
    readonly code: string;
    readonly fromCacheFallback: boolean;
    readonly strip: StripResult | null;
}
export interface ViteBeaconScriptAttributes {
    readonly defer: true;
    readonly src: string;
    readonly "data-cf-beacon": string;
    readonly nonce?: string;
}
export interface FaroVitePlugin {
    readonly name: string;
    readonly configResolved: (config: FaroViteResolvedConfig) => void;
    readonly buildStart: (this: FaroVitePluginContext | void) => Promise<void>;
    readonly generateBundle: (this: FaroVitePluginContext, outputOptions?: {
        readonly format?: string;
    }, bundle?: Record<string, unknown>) => Promise<void>;
    readonly configureServer: (server: FaroViteDevServer) => void;
    readonly configurePreviewServer: (server: FaroViteDevServer) => void;
    readonly transformIndexHtml: {
        readonly order: "post";
        readonly handler: (html: string, ctx?: FaroViteTransformHtmlContext) => FaroViteHtmlTagDescriptor[];
    };
}
export declare const VITE_METRICS_RESPONSE_HEADERS: {
    readonly "Content-Type": "application/javascript; charset=utf-8";
    readonly "Cache-Control": "public, max-age=86400, s-maxage=86400";
    readonly "X-Content-Type-Options": "nosniff";
};
/**
 * Builds strict-CSP `<script defer>` attributes for Vite HTML templates,
 * SvelteKit `app.html`, or Vue/React SSR shells.
 */
export declare function createViteBeaconAttributes(options: {
    readonly token: string;
    readonly endpoint?: string;
    readonly scriptSrc?: string;
    readonly nonce?: string | null;
}): ViteBeaconScriptAttributes;
/**
 * Builds a minimal production-guarded inline `<head>` loader script for Vite SPAs.
 * For strict CSP without `'unsafe-inline'`, pass `prodOnly: false` in `injectBeacon`
 * (which emits an external `<script defer src="/metrics.js">`) or pass a per-request `nonce`.
 */
export declare function buildViteBeaconLoaderSnippet(config: FaroViteBeaconConfig, options?: {
    readonly endpoint?: string;
    readonly scriptSrc?: string;
}): string;
/**
 * Creates Vite `HtmlTagDescriptor` entries for `transformIndexHtml`.
 * Emits an external `<script defer>` tag when `prodOnly` is `false`, or a
 * production-guarded inline loader when `prodOnly` is `true` (default).
 */
export declare function createViteBeaconTags(config: FaroViteBeaconConfig, options?: {
    readonly endpoint?: string;
    readonly scriptSrc?: string;
}): FaroViteHtmlTagDescriptor[];
/**
 * Fetches (or reads from `inputPath`), strips legacy polyfills, validates syntax,
 * and returns a ready-to-emit `/metrics.js` payload with optional disk fallback.
 */
export declare function prepareViteBeacon(options?: FaroVitePrepareOptions): Promise<FaroVitePreparedBeacon>;
/**
 * Vite plugin that serves stripped `/metrics.js` in `vite dev`/`vite preview`,
 * emits polyfill-free `metrics.js` into the client build output (`generateBundle`),
 * and optionally injects a production-guarded Cloudflare Web Analytics loader tag.
 */
export declare function faroVite(options?: FaroViteOptions): FaroVitePlugin;
export default faroVite;
