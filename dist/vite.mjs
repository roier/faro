// Faro — Vite plugin & SvelteKit / Vue / React Router helpers (built from src/vite.ts)
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon
} from "./strip.mjs";
const VITE_METRICS_RESPONSE_HEADERS = {
  "Content-Type": "application/javascript; charset=utf-8",
  "Cache-Control": "public, max-age=86400, s-maxage=86400",
  "X-Content-Type-Options": "nosniff"
};
const DEFAULT_TIMEOUT_MS = 15e3;
const CONSOLE_LOGGER = {
  info(message) {
    console.info(`[faro] ${message}`);
  },
  warn(message) {
    console.warn(`[faro] ${message}`);
  },
  error(message) {
    console.error(`[faro] ${message}`);
  }
};
function formatError(err) {
  return err instanceof Error ? err.message : String(err);
}
function escapeInlineJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function normalizeOutFile(outFile) {
  const cleaned = (outFile ?? "metrics.js").trim().replace(/^\/+/, "");
  return cleaned || "metrics.js";
}
function normalizeScriptPath(scriptPath, outFile, base = "/") {
  if (scriptPath && scriptPath.trim().length > 0) {
    const trimmed = scriptPath.trim();
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }
  const cleanOut = normalizeOutFile(outFile);
  const trimmedBase = base.trim();
  if (!trimmedBase || trimmedBase === "/" || trimmedBase.startsWith(".")) {
    return `/${cleanOut}`;
  }
  const normalizedBase = trimmedBase.startsWith("/") ? trimmedBase : `/${trimmedBase}`;
  const baseWithSlash = normalizedBase.endsWith("/") ? normalizedBase : `${normalizedBase}/`;
  return `${baseWithSlash}${cleanOut}`;
}
function resolveDefaultFallbackPath(config, outFile) {
  if (config.publicDir === false) return void 0;
  const root = config.root ?? process.cwd();
  const publicDir = config.publicDir ? path.resolve(root, config.publicDir) : path.resolve(root, "public");
  return path.resolve(publicDir, normalizeOutFile(outFile));
}
async function fetchBeaconSource(source, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(source, {
      signal: controller.signal,
      headers: { Accept: "application/javascript, text/javascript, */*" }
    });
    if (!res.ok) {
      throw new Error(`Upstream ${source} returned HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}
async function readNonEmptyFile(filePath) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size === 0) return null;
    const text = await fs.readFile(filePath, "utf8");
    return text.trim().length > 0 ? text : null;
  } catch {
    return null;
  }
}
function createViteBeaconAttributes(options) {
  const token = options.token.trim();
  if (!token) {
    throw new Error("Faro beacon token must be a non-empty string.");
  }
  const endpoint = options.endpoint?.trim() || DEFAULT_ENDPOINT;
  const rawSrc = options.scriptSrc?.trim() || "/metrics.js";
  const src = rawSrc.startsWith("/") ? rawSrc : `/${rawSrc}`;
  const nonce = options.nonce?.trim() || void 0;
  const dataBeacon = JSON.stringify({
    token,
    send: { to: endpoint }
  });
  if (nonce) {
    return {
      defer: true,
      nonce,
      src,
      "data-cf-beacon": dataBeacon
    };
  }
  return {
    defer: true,
    src,
    "data-cf-beacon": dataBeacon
  };
}
function buildViteBeaconLoaderSnippet(config, options = {}) {
  const attrs = createViteBeaconAttributes({
    token: config.token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc,
    nonce: config.nonce
  });
  const prodOnly = config.prodOnly ?? true;
  const extraHosts = (config.excludeHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean);
  const extraPattern = extraHosts.length > 0 ? `|^(?:${extraHosts.map(escapeRegExp).join("|")})$` : "";
  const hostGuard = prodOnly ? `var h=location.hostname.toLowerCase();if(!h||/^(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0)$|\\.(?:local|test|pages\\.dev|workers\\.dev|vercel\\.app|netlify\\.app|run\\.app)$|^staging\\.${extraPattern}/i.test(h))return;` : "";
  const nonceStatement = attrs.nonce ? `s.nonce=${escapeInlineJson(attrs.nonce)};` : "";
  return `(function(){${hostGuard}var s=document.createElement("script");s.defer=true;` + nonceStatement + `s.src=${escapeInlineJson(attrs.src)};s.setAttribute("data-cf-beacon",${escapeInlineJson(attrs["data-cf-beacon"])});document.head.appendChild(s);})();`;
}
function createViteBeaconTags(config, options = {}) {
  const injectTo = config.injectTo ?? "head";
  const prodOnly = config.prodOnly ?? true;
  if (!prodOnly) {
    const attrs = createViteBeaconAttributes({
      token: config.token,
      endpoint: options.endpoint,
      scriptSrc: options.scriptSrc,
      nonce: config.nonce
    });
    const tagAttrs = {
      defer: attrs.defer,
      src: attrs.src,
      "data-cf-beacon": attrs["data-cf-beacon"]
    };
    if (attrs.nonce) {
      tagAttrs.nonce = attrs.nonce;
    }
    return [
      {
        tag: "script",
        attrs: tagAttrs,
        injectTo
      }
    ];
  }
  const nonce = config.nonce?.trim() || void 0;
  const children = buildViteBeaconLoaderSnippet(config, options);
  return [
    {
      tag: "script",
      ...nonce ? { attrs: { nonce } } : {},
      children,
      injectTo
    }
  ];
}
async function prepareViteBeacon(options = {}) {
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
    logger = CONSOLE_LOGGER
  } = options;
  let rawSource;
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
          `[faro] Unable to refresh ${outFile} (${formatError(err)}); using fallback file ${fallbackPath}.`
        );
        return {
          code: cached,
          fromCacheFallback: true,
          strip: null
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
      `Remaining legacy polyfills detected after stripping: ${result.remainingPolyfills.join(", ")}`
    );
  }
  logger.info(
    `[faro] Prepared ${normalizeOutFile(outFile)} (${result.originalBytes} B -> ${result.strippedBytes} B, saved ${result.savedBytes} B, stripped ${result.strippedCount} polyfills)`
  );
  return {
    code: result.code,
    fromCacheFallback: false,
    strip: result
  };
}
function attachDevMiddleware(server, getScriptPath, getPrepared, logger) {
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
function faroVite(options = {}) {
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
    onResult
  } = options;
  const cleanOutFile = normalizeOutFile(outFile);
  let resolvedConfig = {
    command: "build",
    base: "/"
  };
  let preparedPromise = null;
  let notifiedResult = false;
  const getLogger = () => resolvedConfig.logger ?? CONSOLE_LOGGER;
  const getScriptPath = () => normalizeScriptPath(scriptPath, cleanOutFile, resolvedConfig.base ?? "/");
  const getPrepared = () => {
    if (!preparedPromise) {
      const resolvedFallback = fallbackPath ?? resolveDefaultFallbackPath(resolvedConfig, cleanOutFile);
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
        logger: getLogger()
      }).catch((err) => {
        preparedPromise = null;
        throw err;
      });
    }
    return preparedPromise;
  };
  const shouldEmitInCurrentBuild = () => {
    const isSsr = Boolean(resolvedConfig.build?.ssr);
    return !isSsr || emitInSsr;
  };
  return {
    name: "@roier/faro/vite",
    configResolved(config) {
      resolvedConfig = config;
    },
    async buildStart() {
      if (!shouldEmitInCurrentBuild()) return;
      await getPrepared();
    },
    async generateBundle() {
      if (!shouldEmitInCurrentBuild()) return;
      const prepared = await getPrepared();
      this.emitFile({
        type: "asset",
        fileName: cleanOutFile,
        source: prepared.code
      });
      if (onResult && !notifiedResult) {
        notifiedResult = true;
        await onResult(prepared);
      }
    },
    configureServer(server) {
      if (!serveInDev) return;
      attachDevMiddleware(server, getScriptPath, getPrepared, getLogger());
    },
    configurePreviewServer(server) {
      if (!serveInDev) return;
      attachDevMiddleware(server, getScriptPath, getPrepared, getLogger());
    },
    transformIndexHtml: {
      order: "post",
      handler() {
        if (!injectBeacon) return [];
        const isServe = resolvedConfig.command === "serve";
        if (isServe && !injectBeacon.includeDev) return [];
        return createViteBeaconTags(injectBeacon, {
          endpoint,
          scriptSrc: getScriptPath()
        });
      }
    }
  };
}
var vite_default = faroVite;
export {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  VITE_METRICS_RESPONSE_HEADERS,
  buildViteBeaconLoaderSnippet,
  createViteBeaconAttributes,
  createViteBeaconTags,
  vite_default as default,
  faroVite,
  prepareViteBeacon
};
