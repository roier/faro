// Faro — Astro integration adapter (built from src/astro.ts)
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  stripCloudflareBeacon
} from "./strip.mjs";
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
function normalizeScriptPath(scriptPath, outFile) {
  if (scriptPath && scriptPath.trim().length > 0) {
    const trimmed = scriptPath.trim();
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }
  const base = path.isAbsolute(outFile) ? path.basename(outFile) : outFile;
  const posixRel = base.split(path.sep).join("/").replace(/^\/+/, "");
  return `/${posixRel || "metrics.js"}`;
}
function resolveOutPath(config, outFile) {
  if (path.isAbsolute(outFile)) {
    return outFile;
  }
  const cwdUrl = pathToFileURL(`${process.cwd()}${path.sep}`);
  const rootUrl = config.root ?? cwdUrl;
  const publicDirUrl = config.publicDir ?? new URL("./public/", rootUrl);
  const publicDirPath = fileURLToPath(publicDirUrl);
  return path.resolve(publicDirPath, outFile);
}
function escapeInlineJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
async function hasNonEmptyFile(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}
function createBeaconAttributes(options) {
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
      send: { to: endpoint }
    })
  };
}
function buildBeaconLoaderSnippet(config, options = {}) {
  const attrs = createBeaconAttributes({
    token: config.token,
    endpoint: options.endpoint,
    scriptSrc: options.scriptSrc
  });
  const prodOnly = config.prodOnly ?? true;
  const extraHosts = (config.excludeHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean);
  const extraPattern = extraHosts.length > 0 ? `|^(?:${extraHosts.map(escapeRegExp).join("|")})$` : "";
  const hostGuard = prodOnly ? `var h=location.hostname.toLowerCase();if(!h||/^(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0)$|\\.(?:local|test|pages\\.dev|workers\\.dev|vercel\\.app|netlify\\.app|run\\.app)$|^staging\\.${extraPattern}/i.test(h))return;` : "";
  return `(function(){${hostGuard}var s=document.createElement("script");s.defer=true;s.src=${escapeInlineJson(attrs.src)};s.setAttribute("data-cf-beacon",${escapeInlineJson(attrs["data-cf-beacon"])});document.head.appendChild(s);})();`;
}
async function refreshMetricsScript(options) {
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
    if (!inputPath && fallbackOnNetworkError && await hasNonEmptyFile(outPath)) {
      logger.warn(
        `Unable to refresh ${outPath} (${formatError(err)}); keeping existing file on disk.`
      );
      return {
        outPath,
        fromCacheFallback: true,
        strip: null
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
      `Remaining legacy polyfills detected after stripping: ${result.remainingPolyfills.join(", ")}`
    );
  }
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, result.code, "utf8");
  logger.info(
    `Generated ${outPath} (${result.originalBytes} B -> ${result.strippedBytes} B, saved ${result.savedBytes} B, stripped ${result.strippedCount} polyfills)`
  );
  return {
    outPath,
    fromCacheFallback: false,
    strip: result
  };
}
function faroAstro(options = {}) {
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
    onResult
  } = options;
  let resolvedOutPath = null;
  let activeCommand = "build";
  const runRefresh = async (logger) => {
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
      logger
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
        logger
      }) => {
        activeCommand = command;
        resolvedOutPath = resolveOutPath(config, outFile);
        if (injectBeacon) {
          const shouldInject = command === "build" || Boolean(injectBeacon.includeDev);
          if (shouldInject) {
            const snippet = buildBeaconLoaderSnippet(injectBeacon, {
              endpoint,
              scriptSrc: normalizeScriptPath(scriptPath, outFile)
            });
            injectScript("head-inline", snippet);
          }
        }
        if (command !== "build" && commands.includes(command)) {
          await runRefresh(logger);
        }
      },
      "astro:build:start": async ({ logger }) => {
        if (!commands.includes(activeCommand)) return;
        await runRefresh(logger);
      }
    }
  };
}
var astro_default = faroAstro;
export {
  buildBeaconLoaderSnippet,
  createBeaconAttributes,
  astro_default as default,
  faroAstro,
  refreshMetricsScript
};
