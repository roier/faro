// Faro — Zero-dependency Vite plugin for first-party, polyfill-free /metrics.js
// Works with Vite SPAs (React, Vue, Svelte, Preact), SvelteKit, and React Router v7.

import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
  type StripResult,
} from "./strip.ts";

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

export type FaroViteMiddleware = (
  req: FaroViteConnectReq,
  res: FaroViteConnectRes,
  next: FaroViteNext,
) => void | Promise<void>;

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
  readonly generateBundle: (
    this: FaroVitePluginContext,
    outputOptions?: { readonly format?: string },
    bundle?: Record<string, unknown>,
  ) => Promise<void>;
  readonly configureServer: (server: FaroViteDevServer) => void;
  readonly configurePreviewServer: (server: FaroViteDevServer) => void;
  readonly transformIndexHtml: {
    readonly order: "post";
    readonly handler: (
      html: string,
      ctx?: FaroViteTransformHtmlContext,
    ) => FaroViteHtmlTagDescriptor[];
  };
}

export const VITE_METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=86400, s-maxage=86400",
  "X-Content-Type-Options": "nosniff",
} as const;

const DEFAULT_TIMEOUT_MS = 15_000;

const CONSOLE_LOGGER: FaroViteLogger = {
  info(message: string): void {
    console.info(`[faro] ${message}`);
  },
  warn(message: string): void {
    console.warn(`[faro] ${message}`);
  },
  error(message: string): void {
    console.error(`[faro] ${message}`);
  },
};

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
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

function normalizeOutFile(outFile: string | undefined): string {
  const cleaned = (outFile ?? "metrics.js").trim().replace(/^\/+/, "");
  return cleaned || "metrics.js";
}

function normalizeScriptPath(
  scriptPath: string | undefined,
  outFile: string,
  base = "/",
): string {
  if (scriptPath && scriptPath.trim().length > 0) {
    const trimmed = scriptPath.trim();
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }
  const cleanOut = normalizeOutFile(outFile);
  const trimmedBase = base.trim();
  if (!trimmedBase || trimmedBase === "/" || trimmedBase.startsWith(".")) {
    return `/${cleanOut}`;
  }
  const normalizedBase = trimmedBase.startsWith("/")
    ? trimmedBase
    : `/${trimmedBase}`;
  const baseWithSlash = normalizedBase.endsWith("/")
    ? normalizedBase
    : `${normalizedBase}/`;
  return `${baseWithSlash}${cleanOut}`;
}

function resolveDefaultFallbackPath(
  config: FaroViteResolvedConfig,
  outFile: string,
): string | undefined {
  if (config.publicDir === false) return undefined;
  const root = config.root ?? process.cwd();
  const publicDir = config.publicDir
    ? path.resolve(root, config.publicDir)
    : path.resolve(root, "public");
  return path.resolve(publicDir, normalizeOutFile(outFile));
}

async function fetchBeaconSource(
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

async function readNonEmptyFile(filePath: string): Promise<string | null> {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size === 0) return null;
    const text = await fs.readFile(filePath, "utf8");
    return text.trim().length > 0 ? text : null;
  } catch {
    return null;
  }
}

/**
 * Builds strict-CSP `<script defer>` attributes for Vite HTML templates,
 * SvelteKit `app.html`, or Vue/React SSR shells.
 */
export function createViteBeaconAttributes(options: {
  readonly token: string;
  readonly endpoint?: string;
  readonly scriptSrc?: string;
  readonly nonce?: string | null;
}): ViteBeaconScriptAttributes {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }
  const endpoint = options.endpoint?.trim() || DEFAULT_ENDPOINT;
  const rawSrc = options.scriptSrc?.trim() || "/metrics.js";
  const src = rawSrc.startsWith("/") ? rawSrc : `/${rawSrc}`;
  const nonce = options.nonce?.trim() || undefined;
  const dataBeacon = JSON.stringify({
    token,
    send: { to: endpoint },
  });

  if (nonce) {
    return {
      defer: true,
      nonce,
      src,
      "data-cf-beacon": dataBeacon,
    };
  }

  return {
    defer: true,
    src,
    "data-cf-beacon": dataBeacon,
  };
}

/**
 * Builds a minimal production-guarded inline `<head>` loader script for Vite SPAs.
 * For strict CSP without `'unsafe-inline'`, pass `prodOnly: false` in `injectBeacon`
 * (which emits an external `<script defer src="/metrics.js">`) or pass a per-request `nonce`.
 */
export function buildViteBeaconLoaderSnippet(
  config: FaroViteBeaconConfig,
  options: { readonly endpoint?: string; readonly scriptSrc?: string } = {},
): string {
  const attrs = createViteBeaconAttributes({
    token: config.token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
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
      `if(!h||/^(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0)$|\\.(?:local|test|pages\\.dev|workers\\.dev|vercel\\.app|netlify\\.app|run\\.app)$|^staging\\.${extraPattern}/i.test(h))return;`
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
 * Creates Vite `HtmlTagDescriptor` entries for `transformIndexHtml`.
 * Emits an external `<script defer>` tag when `prodOnly` is `false`, or a
 * production-guarded inline loader when `prodOnly` is `true` (default).
 */
export function createViteBeaconTags(
  config: FaroViteBeaconConfig,
  options: { readonly endpoint?: string; readonly scriptSrc?: string } = {},
): FaroViteHtmlTagDescriptor[] {
  const injectTo = config.injectTo ?? "head";
  const prodOnly = config.prodOnly ?? true;

  if (!prodOnly) {
    const attrs = createViteBeaconAttributes({
      token: config.token,
      endpoint: options.endpoint,
      scriptSrc: options.scriptSrc,
      nonce: config.nonce,
    });
    const tagAttrs: Record<string, string | boolean> = {
      defer: attrs.defer,
      src: attrs.src,
      "data-cf-beacon": attrs["data-cf-beacon"],
    };
    if (attrs.nonce) {
      tagAttrs.nonce = attrs.nonce;
    }
    return [
      {
        tag: "script",
        attrs: tagAttrs,
        injectTo,
      },
    ];
  }

  const nonce = config.nonce?.trim() || undefined;
  const children = buildViteBeaconLoaderSnippet(config, options);
  return [
    {
      tag: "script",
      ...(nonce ? { attrs: { nonce } } : {}),
      children,
      injectTo,
    },
  ];
}

/**
 * Fetches (or reads from `inputPath`), strips legacy polyfills, validates syntax,
 * and returns a ready-to-emit `/metrics.js` payload with optional disk fallback.
 */
export async function prepareViteBeacon(
  options: FaroVitePrepareOptions = {},
): Promise<FaroVitePreparedBeacon> {
  const {
    outFile = "metrics.js",
    endpoint = DEFAULT_ENDPOINT,
    source = DEFAULT_BEACON_URL,
    inputPath,
    fallbackPath,
    fallbackOnNetworkError = true,
    failOnRemainingPolyfills = true,
    validateSyntax = true,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    logger = CONSOLE_LOGGER,
  } = options;

  let rawSource: string;
  try {
    if (inputPath) {
      rawSource = await fs.readFile(inputPath, "utf8");
    } else {
      rawSource = await fetchBeaconSource(source, fetchImpl, timeoutMs);
    }
  } catch (err) {
    if (!inputPath && fallbackOnNetworkError && fallbackPath) {
      const cached = await readNonEmptyFile(fallbackPath);
      if (cached !== null) {
        logger.warn(
          `[faro] Unable to refresh ${outFile} (${formatError(err)}); using fallback file ${fallbackPath}.`,
        );
        return {
          code: cached,
          fromCacheFallback: true,
          strip: null,
        };
      }
    }
    throw err;
  }

  const result = stripCloudflareBeacon(rawSource, { endpoint });

  if (validateSyntax) {
    new vm.Script(result.code, { filename: path.basename(normalizeOutFile(outFile)) });
  }

  if (failOnRemainingPolyfills && result.remainingPolyfills.length > 0) {
    throw new Error(
      `Remaining legacy polyfills detected after stripping: ${result.remainingPolyfills.join(", ")}`,
    );
  }

  logger.info(
    `[faro] Prepared ${normalizeOutFile(outFile)} (${result.originalBytes} B -> ${result.strippedBytes} B, saved ${result.savedBytes} B, stripped ${result.strippedCount} polyfills)`,
  );

  return {
    code: result.code,
    fromCacheFallback: false,
    strip: result,
  };
}

function attachDevMiddleware(
  server: FaroViteDevServer,
  getScriptPath: () => string,
  getPrepared: () => Promise<FaroVitePreparedBeacon>,
  logger: FaroViteLogger,
): void {
  server.middlewares.use(async (req, res, next) => {
    const method = (req.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      next();
      return;
    }

    const rawUrl = req.url ?? "";
    const queryIdx = rawUrl.indexOf("?");
    const pathname = queryIdx === -1 ? rawUrl : rawUrl.slice(0, queryIdx);
    if (pathname !== getScriptPath()) {
      next();
      return;
    }

    try {
      const prepared = await getPrepared();
      res.statusCode = 200;
      for (const [header, value] of Object.entries(VITE_METRICS_RESPONSE_HEADERS)) {
        res.setHeader(header, value);
      }
      if (prepared.strip) {
        res.setHeader("X-Faro-Saved-Bytes", String(prepared.strip.savedBytes));
        res.setHeader("X-Faro-Stripped-Count", String(prepared.strip.strippedCount));
      }
      res.end(method === "HEAD" ? "" : prepared.code);
    } catch (err) {
      logger.error(`[faro] Failed to serve ${pathname}: ${formatError(err)}`);
      next(err);
    }
  });
}

/**
 * Vite plugin that serves stripped `/metrics.js` in `vite dev`/`vite preview`,
 * emits polyfill-free `metrics.js` into the client build output (`generateBundle`),
 * and optionally injects a production-guarded Cloudflare Web Analytics loader tag.
 */
export function faroVite(options: FaroViteOptions = {}): FaroVitePlugin {
  const {
    outFile = "metrics.js",
    endpoint = DEFAULT_ENDPOINT,
    source = DEFAULT_BEACON_URL,
    inputPath,
    fallbackPath,
    scriptPath,
    serveInDev = true,
    emitInSsr = false,
    fallbackOnNetworkError = true,
    failOnRemainingPolyfills = true,
    validateSyntax = true,
    injectBeacon,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    onResult,
  } = options;

  const cleanOutFile = normalizeOutFile(outFile);
  let resolvedConfig: FaroViteResolvedConfig = {
    command: "build",
    base: "/",
  };
  let preparedPromise: Promise<FaroVitePreparedBeacon> | null = null;
  let notifiedResult = false;

  const getLogger = (): FaroViteLogger => resolvedConfig.logger ?? CONSOLE_LOGGER;

  const getScriptPath = (): string =>
    normalizeScriptPath(scriptPath, cleanOutFile, resolvedConfig.base ?? "/");

  const getPrepared = (): Promise<FaroVitePreparedBeacon> => {
    if (!preparedPromise) {
      const resolvedFallback =
        fallbackPath ?? resolveDefaultFallbackPath(resolvedConfig, cleanOutFile);
      preparedPromise = prepareViteBeacon({
        outFile: cleanOutFile,
        endpoint,
        source,
        inputPath,
        fallbackPath: resolvedFallback,
        fallbackOnNetworkError,
        failOnRemainingPolyfills,
        validateSyntax,
        fetchImpl,
        timeoutMs,
        logger: getLogger(),
      }).catch((err) => {
        preparedPromise = null;
        throw err;
      });
    }
    return preparedPromise;
  };

  const shouldEmitInCurrentBuild = (): boolean => {
    const isSsr = Boolean(resolvedConfig.build?.ssr);
    return !isSsr || emitInSsr;
  };

  return {
    name: "@roier/faro/vite",

    configResolved(config: FaroViteResolvedConfig): void {
      resolvedConfig = config;
    },

    async buildStart(): Promise<void> {
      if (!shouldEmitInCurrentBuild()) return;
      await getPrepared();
    },

    async generateBundle(): Promise<void> {
      if (!shouldEmitInCurrentBuild()) return;
      const prepared = await getPrepared();
      this.emitFile({
        type: "asset",
        fileName: cleanOutFile,
        source: prepared.code,
      });
      if (onResult && !notifiedResult) {
        notifiedResult = true;
        await onResult(prepared);
      }
    },

    configureServer(server: FaroViteDevServer): void {
      if (!serveInDev) return;
      attachDevMiddleware(server, getScriptPath, getPrepared, getLogger());
    },

    configurePreviewServer(server: FaroViteDevServer): void {
      if (!serveInDev) return;
      attachDevMiddleware(server, getScriptPath, getPrepared, getLogger());
    },

    transformIndexHtml: {
      order: "post",
      handler(): FaroViteHtmlTagDescriptor[] {
        if (!injectBeacon) return [];
        const isServe = resolvedConfig.command === "serve";
        if (isServe && !injectBeacon.includeDev) return [];
        return createViteBeaconTags(injectBeacon, {
          endpoint,
          scriptSrc: getScriptPath(),
        });
      },
    },
  };
}

export default faroVite;
