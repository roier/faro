// Faro — Framework-agnostic Astro integration for first-party /metrics.js
// Zero runtime dependencies. Strict TypeScript with exported .d.ts declarations.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon,
  type StripResult,
} from "./strip.ts";

export type AstroCommand = "dev" | "build" | "preview" | "sync";

export type AstroInjectScriptStage =
  | "head-inline"
  | "before-hydration"
  | "page"
  | "page-ssr";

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

const DEFAULT_TIMEOUT_MS = 15_000;

const CONSOLE_LOGGER: FaroAstroLogger = {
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

function normalizeScriptPath(scriptPath: string | undefined, outFile: string): string {
  if (scriptPath && scriptPath.trim().length > 0) {
    const trimmed = scriptPath.trim();
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }
  const base = path.isAbsolute(outFile) ? path.basename(outFile) : outFile;
  const posixRel = base.split(path.sep).join("/").replace(/^\/+/, "");
  return `/${posixRel || "metrics.js"}`;
}

function resolveOutPath(config: AstroConfigLike, outFile: string): string {
  if (path.isAbsolute(outFile)) {
    return outFile;
  }
  const cwdUrl = pathToFileURL(`${process.cwd()}${path.sep}`);
  const rootUrl = config.root ?? cwdUrl;
  const publicDirUrl = config.publicDir ?? new URL("./public/", rootUrl);
  const publicDirPath = fileURLToPath(publicDirUrl);
  return path.resolve(publicDirPath, outFile);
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

async function hasNonEmptyFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

/**
 * Builds `<script is:inline>` attributes for Astro templates (`Layout.astro`).
 * Rendering `<script is:inline {...createBeaconAttributes({ token })}></script>`
 * preserves `defer` and `data-cf-beacon` verbatim without requiring `'unsafe-inline'` CSP.
 */
export function createBeaconAttributes(options: {
  readonly token: string;
  readonly endpoint?: string;
  readonly scriptSrc?: string;
}): BeaconScriptAttributes {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }
  const endpoint = options.endpoint?.trim() || DEFAULT_ENDPOINT;
  const rawSrc = options.scriptSrc?.trim() || "/metrics.js";
  const src = rawSrc.startsWith("/") ? rawSrc : `/${rawSrc}`;
  return {
    defer: true,
    src,
    "data-cf-beacon": JSON.stringify({
      token,
      send: { to: endpoint },
    }),
  };
}

/**
 * Builds a minimal inline `<head>` loader script for Astro `injectScript("head-inline", ...)`.
 * Note: inline scripts require `'unsafe-inline'` or a CSP hash/nonce; for strict CSP without
 * `'unsafe-inline'`, prefer `<script is:inline {...createBeaconAttributes(...)} />` in your layout.
 */
export function buildBeaconLoaderSnippet(
  config: FaroAstroBeaconConfig,
  options: { readonly endpoint?: string; readonly scriptSrc?: string } = {},
): string {
  const attrs = createBeaconAttributes({
    token: config.token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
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

  return (
    `(function(){${hostGuard}` +
    `var s=document.createElement("script");` +
    `s.defer=true;` +
    `s.src=${escapeInlineJson(attrs.src)};` +
    `s.setAttribute("data-cf-beacon",${escapeInlineJson(attrs["data-cf-beacon"])});` +
    `document.head.appendChild(s);` +
    `})();`
  );
}

/**
 * Fetches (or reads locally), strips legacy polyfills, syntax-checks, and writes `/metrics.js`.
 */
export async function refreshMetricsScript(
  options: FaroAstroRefreshOptions,
): Promise<FaroAstroRefreshResult> {
  const {
    outPath,
    endpoint = DEFAULT_ENDPOINT,
    source = DEFAULT_BEACON_URL,
    inputPath,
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
    if (!inputPath && fallbackOnNetworkError && (await hasNonEmptyFile(outPath))) {
      logger.warn(
        `Unable to refresh ${outPath} (${formatError(err)}); keeping existing file on disk.`,
      );
      return {
        outPath,
        fromCacheFallback: true,
        strip: null,
      };
    }
    throw err;
  }

  const result = stripCloudflareBeacon(rawSource, { endpoint });

  if (validateSyntax) {
    new vm.Script(result.code, { filename: path.basename(outPath) });
  }

  if (failOnRemainingPolyfills && result.remainingPolyfills.length > 0) {
    throw new Error(
      `Remaining legacy polyfills detected after stripping: ${result.remainingPolyfills.join(", ")}`,
    );
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, result.code, "utf8");

  logger.info(
    `Generated ${outPath} (${result.originalBytes} B -> ${result.strippedBytes} B, saved ${result.savedBytes} B, stripped ${result.strippedCount} polyfills)`,
  );

  return {
    outPath,
    fromCacheFallback: false,
    strip: result,
  };
}

/**
 * Astro integration that refreshes first-party `public/metrics.js` cleanly during builds
 * and optionally injects a production-guarded Cloudflare Web Analytics loader.
 */
export function faroAstro(options: FaroAstroOptions = {}): FaroAstroIntegration {
  const {
    outFile = "metrics.js",
    endpoint = DEFAULT_ENDPOINT,
    source = DEFAULT_BEACON_URL,
    inputPath,
    scriptPath,
    commands = ["build"],
    fallbackOnNetworkError = true,
    failOnRemainingPolyfills = true,
    validateSyntax = true,
    injectBeacon,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    onResult,
  } = options;

  let resolvedOutPath: string | null = null;
  let activeCommand: AstroCommand = "build";

  const runRefresh = async (logger: FaroAstroLogger): Promise<void> => {
    if (!resolvedOutPath) {
      throw new Error("Faro Astro integration ran before astro:config:setup.");
    }
    const result = await refreshMetricsScript({
      outPath: resolvedOutPath,
      endpoint,
      source,
      inputPath,
      fallbackOnNetworkError,
      failOnRemainingPolyfills,
      validateSyntax,
      fetchImpl,
      timeoutMs,
      logger,
    });
    if (onResult) {
      await onResult(result);
    }
  };

  return {
    name: "@roier/faro/astro",
    hooks: {
      "astro:config:setup": async ({
        config,
        command,
        injectScript,
        logger,
      }: AstroConfigSetupOptions): Promise<void> => {
        activeCommand = command;
        resolvedOutPath = resolveOutPath(config, outFile);

        if (injectBeacon) {
          const shouldInject = command === "build" || Boolean(injectBeacon.includeDev);
          if (shouldInject) {
            const snippet = buildBeaconLoaderSnippet(injectBeacon, {
              endpoint,
              scriptSrc: normalizeScriptPath(scriptPath, outFile),
            });
            injectScript("head-inline", snippet);
          }
        }

        if (command !== "build" && commands.includes(command)) {
          await runRefresh(logger);
        }
      },
      "astro:build:start": async ({ logger }: AstroBuildStartOptions): Promise<void> => {
        if (!commands.includes(activeCommand)) return;
        await runRefresh(logger);
      },
    },
  };
}

export default faroAstro;
