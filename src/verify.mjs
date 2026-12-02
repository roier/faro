// Faro — End-to-end verification helpers for /metrics.js headers, CSP, and /cdn-cgi/rum
// Zero dependencies. Uses standard Web Fetch & Headers APIs (Node.js >= 18).

import { DEFAULT_ENDPOINT, auditBeacon } from "./strip.mjs";

export const MOBILE_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

const VALID_JS_MIME_TYPES = new Set([
  "application/javascript",
  "text/javascript",
  "application/x-javascript",
  "text/ecmascript",
  "application/ecmascript",
]);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getHeader(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") {
    return headers.get(name);
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v == null ? null : String(v);
  }
  return null;
}

/**
 * Extracts Content-Security-Policy values from HTML `<meta http-equiv="Content-Security-Policy">` tags.
 */
export function extractMetaCsp(html) {
  if (typeof html !== "string" || !html) return [];
  const policies = [];
  const metaRe = /<meta\b([^>]*)>/gi;
  for (const match of html.matchAll(metaRe)) {
    const attrs = match[1];
    const httpEquivMatch = attrs.match(
      /\bhttp-equiv\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
    );
    const equiv = (
      httpEquivMatch?.[1] ??
      httpEquivMatch?.[2] ??
      httpEquivMatch?.[3] ??
      ""
    ).toLowerCase();
    if (equiv !== "content-security-policy") continue;

    const contentMatch = attrs.match(
      /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
    );
    const content = (
      contentMatch?.[1] ??
      contentMatch?.[2] ??
      contentMatch?.[3] ??
      ""
    ).trim();
    if (content) policies.push(content);
  }
  return policies;
}

/**
 * Parses one or more CSP header/meta strings into directive maps.
 */
export function parseCspPolicies(cspInputs) {
  const rawList = (Array.isArray(cspInputs) ? cspInputs : [cspInputs])
    .filter((v) => typeof v === "string" && v.trim().length > 0);

  const policies = [];
  for (const raw of rawList) {
    // Multiple Content-Security-Policy headers are comma-joined by Fetch Headers.get()
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const directives = new Map();
      for (const segment of trimmed.split(";")) {
        const tokens = segment.trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) continue;
        const name = tokens[0].toLowerCase();
        if (!directives.has(name)) {
          directives.set(name, tokens.slice(1));
        }
      }
      if (directives.size > 0) {
        policies.push(directives);
      }
    }
  }
  return policies;
}

function hostMatchesPattern(hostname, patternHost) {
  if (patternHost === hostname) return true;
  if (patternHost.startsWith("*.")) {
    const base = patternHost.slice(2);
    return hostname === base || hostname.endsWith(`.${base}`);
  }
  return false;
}

function sourceAllowsTarget(sources, originUrl, targetPath) {
  if (!sources || sources.length === 0) return false;
  if (sources.length === 1 && sources[0].toLowerCase() === "'none'") {
    return false;
  }

  const originScheme = originUrl.protocol.toLowerCase();
  const originHost = originUrl.hostname.toLowerCase();
  const originPort = originUrl.port;

  for (const rawToken of sources) {
    const token = rawToken.toLowerCase();
    if (token === "'self'" || token === "*") return true;
    if (token === originScheme) return true;
    if (token === "https:" && originScheme === "https:") return true;

    // Skip keyword/hash/nonce expressions for host matching
    if (token.startsWith("'")) continue;

    // Scheme-less host/path or full URL source expression
    let candidate = token;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
      if (candidate.endsWith(":")) continue;
      candidate = `${originScheme}//${candidate}`;
    }

    try {
      const parsed = new URL(candidate.replace(/\/\/\*\./, "//wildcard."));
      const patternHost = parsed.hostname.startsWith("wildcard.")
        ? `*.${parsed.hostname.slice("wildcard.".length)}`
        : parsed.hostname;
      if (parsed.protocol.toLowerCase() !== originScheme) continue;
      if (!hostMatchesPattern(originHost, patternHost)) continue;
      if (parsed.port && parsed.port !== originPort) continue;

      // Path prefix/exact match when CSP source includes a non-root path
      if (parsed.pathname && parsed.pathname !== "/") {
        if (parsed.pathname.endsWith("/")) {
          if (!targetPath.startsWith(parsed.pathname)) continue;
        } else if (targetPath !== parsed.pathname) {
          continue;
        }
      }
      return true;
    } catch {
      // Ignore malformed source expressions
    }
  }

  return false;
}

/**
 * Checks whether active Content-Security-Policy policies allow loading first-party
 * `/metrics.js` and posting telemetry to same-origin `/cdn-cgi/rum`.
 */
export function checkCspCompatibility(
  cspInputs,
  { origin, scriptPath = "/metrics.js", endpoint = DEFAULT_ENDPOINT, hasScriptNonce = false } = {},
) {
  const policies = parseCspPolicies(cspInputs);
  if (policies.length === 0) {
    return {
      present: false,
      compatible: true,
      scriptAllowed: true,
      connectAllowed: true,
      issues: [],
      warnings: [],
    };
  }

  const originUrl = new URL(origin);
  const issues = [];
  const warnings = [];
  let scriptAllowed = true;
  let connectAllowed = true;

  for (const directives of policies) {
    const scriptDirectiveName = directives.has("script-src-elem")
      ? "script-src-elem"
      : directives.has("script-src")
        ? "script-src"
        : directives.has("default-src")
          ? "default-src"
          : null;

    if (scriptDirectiveName) {
      const sources = directives.get(scriptDirectiveName);
      const lowerSources = sources.map((s) => s.toLowerCase());
      const usesStrictDynamic = lowerSources.includes("'strict-dynamic'");
      const hasPolicyNonce = lowerSources.some((s) => s.startsWith("'nonce-"));

      if (usesStrictDynamic) {
        if (!hasScriptNonce || !hasPolicyNonce) {
          scriptAllowed = false;
          issues.push(
            `CSP ${scriptDirectiveName} uses 'strict-dynamic' without a matching nonce on ${scriptPath} <script>`,
          );
        }
      } else if (!sourceAllowsTarget(sources, originUrl, scriptPath)) {
        scriptAllowed = false;
        issues.push(
          `CSP ${scriptDirectiveName} (${sources.join(" ")}) blocks first-party ${scriptPath}`,
        );
      }
    }

    const connectDirectiveName = directives.has("connect-src")
      ? "connect-src"
      : directives.has("default-src")
        ? "default-src"
        : null;

    if (connectDirectiveName) {
      const sources = directives.get(connectDirectiveName);
      if (!sourceAllowsTarget(sources, originUrl, endpoint)) {
        connectAllowed = false;
        issues.push(
          `CSP ${connectDirectiveName} (${sources.join(" ")}) blocks same-origin RUM POST ${endpoint}`,
        );
      }
    }
  }

  return {
    present: true,
    compatible: issues.length === 0,
    scriptAllowed,
    connectAllowed,
    issues,
    warnings,
  };
}

/**
 * Validates HTTP response headers on `/metrics.js` (`Content-Type`, `Cache-Control`,
 * and `X-Content-Type-Options`).
 */
export function checkMetricsHeaders(headers) {
  const contentType = getHeader(headers, "content-type") || "";
  const mime = contentType.split(";")[0].trim().toLowerCase();
  const contentTypeOk = VALID_JS_MIME_TYPES.has(mime);

  const cacheControl = getHeader(headers, "cache-control") || "";
  const ccLower = cacheControl.toLowerCase();
  const maxAgeMatch = ccLower.match(/\bmax-age\s*=\s*(\d+)/);
  const sMaxAgeMatch = ccLower.match(/\bs-maxage\s*=\s*(\d+)/);
  const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : null;
  const sMaxAge = sMaxAgeMatch ? Number(sMaxAgeMatch[1]) : null;

  const issues = [];
  const warnings = [];

  if (!contentTypeOk) {
    issues.push(
      `Invalid Content-Type "${contentType || "(missing)"}" (expected application/javascript or text/javascript)`,
    );
  }

  let cacheControlOk = true;
  if (!cacheControl.trim()) {
    cacheControlOk = false;
    issues.push("Missing Cache-Control header on /metrics.js");
  } else if (/\bno-store\b/.test(ccLower) || /\bno-cache\b/.test(ccLower)) {
    cacheControlOk = false;
    issues.push(`Non-cacheable Cache-Control "${cacheControl}"`);
  } else if (maxAge === 0 && (!sMaxAge || sMaxAge <= 0)) {
    cacheControlOk = false;
    issues.push(`Cache-Control has zero TTL "${cacheControl}"`);
  } else if (/\bprivate\b/.test(ccLower)) {
    warnings.push(`Cache-Control is marked private ("${cacheControl}"); prefer public caching`);
  }

  const xContentTypeOptions = getHeader(headers, "x-content-type-options") || "";
  if (xContentTypeOptions.toLowerCase().trim() !== "nosniff") {
    warnings.push("Missing recommended header X-Content-Type-Options: nosniff");
  }

  return {
    ok: contentTypeOk && cacheControlOk,
    contentType,
    contentTypeOk,
    cacheControl,
    cacheControlOk,
    maxAge,
    sMaxAge,
    xContentTypeOptions,
    issues,
    warnings,
  };
}

/**
 * Inspects HTML to confirm first-party `/metrics.js` inclusion, absence of legacy
 * Cloudflare Edge auto-injection, and whether `<script>` carries a CSP `nonce`.
 */
export function inspectBeaconHtml(html, scriptPath = "/metrics.js") {
  const cleanHtml = html.replace(/<!--[\s\S]*?-->/g, "");
  const escapedPath = escapeRegExp(scriptPath);
  const scriptTagRe = /<script\b[^>]*>/gi;
  const srcPathRe = new RegExp(`(?:^|https?:\\/\\/[^/"']+)${escapedPath}(?:[?#]|$)`);

  let hasFirstPartyMetrics = false;
  let hasScriptNonce = false;

  for (const match of cleanHtml.matchAll(scriptTagRe)) {
    const tag = match[0];
    const srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const src = srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "";
    if (!src) continue;
    if (srcPathRe.test(src)) {
      hasFirstPartyMetrics = true;
      if (/\bnonce(?:\s*=|\b)/i.test(tag)) {
        hasScriptNonce = true;
      }
    }
  }

  const hasEdgeBeacon =
    /static\.cloudflareinsights\.com\/beacon\.min\.js/.test(cleanHtml);

  return {
    hasFirstPartyMetrics,
    hasEdgeBeacon,
    hasScriptNonce,
  };
}

/**
 * Runs an end-to-end live verification against a deployed site:
 *  1. Fetches HTML (Mobile Chrome UA) to check `/metrics.js` tag, no Edge auto-injection, and CSP.
 *  2. Fetches `/metrics.js` to validate `Content-Type`, `Cache-Control`, JS syntax, 0 polyfills, and RUM endpoint.
 *  3. Sends `POST /cdn-cgi/rum?` and verifies `HTTP 204`.
 */
export async function verifyRumEndToEnd(
  target,
  { endpoint = DEFAULT_ENDPOINT, fetchImpl = globalThis.fetch, timeoutMs = 15_000 } = {},
) {
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    throw new Error(`Invalid URL for --verify-rum: ${target}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`--verify-rum requires an http:// or https:// URL, got: ${target}`);
  }

  const origin = parsed.origin;
  const isScriptTarget = parsed.pathname.endsWith(".js");
  const pageUrl = isScriptTarget ? `${origin}/` : parsed.toString();
  const scriptUrl = isScriptTarget ? parsed.toString() : `${origin}/metrics.js`;
  const scriptPath = new URL(scriptUrl).pathname;

  const resolvedRum = new URL(endpoint, origin);
  const rumUrl = resolvedRum.search
    ? resolvedRum.toString()
    : `${resolvedRum.toString()}?`;

  const [htmlOutcome, scriptOutcome, rumOutcome] = await Promise.all([
    fetchHtmlCheck(pageUrl, scriptPath, endpoint, origin, fetchImpl, timeoutMs),
    fetchScriptCheck(scriptUrl, endpoint, fetchImpl, timeoutMs),
    fetchRumCheck(rumUrl, origin, pageUrl, fetchImpl, timeoutMs),
  ]);

  const ok = htmlOutcome.ok && scriptOutcome.ok && rumOutcome.ok;

  return {
    mode: "rum",
    target,
    ok,
    html: htmlOutcome,
    script: scriptOutcome,
    rum: rumOutcome,
  };
}

async function fetchHtmlCheck(pageUrl, scriptPath, endpoint, origin, fetchImpl, timeoutMs) {
  try {
    const res = await fetchImpl(pageUrl, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": MOBILE_CHROME_UA },
    });
    const body = await res.text();
    const { hasFirstPartyMetrics, hasEdgeBeacon, hasScriptNonce } =
      inspectBeaconHtml(body, scriptPath);
    const headerCsp = res.headers.get("content-security-policy");
    const metaCsp = extractMetaCsp(body);
    const csp = checkCspCompatibility([headerCsp, ...metaCsp], {
      origin,
      scriptPath,
      endpoint,
      hasScriptNonce,
    });

    const ok =
      res.ok && hasFirstPartyMetrics && !hasEdgeBeacon && csp.compatible;

    return {
      url: pageUrl,
      status: res.status,
      ok,
      hasFirstPartyMetrics,
      hasEdgeBeacon,
      csp,
      ...(res.ok ? {} : { error: `HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      url: pageUrl,
      status: 0,
      ok: false,
      hasFirstPartyMetrics: false,
      hasEdgeBeacon: false,
      csp: {
        present: false,
        compatible: false,
        scriptAllowed: false,
        connectAllowed: false,
        issues: [],
        warnings: [],
      },
      error: err?.message || String(err),
    };
  }
}

async function fetchScriptCheck(scriptUrl, endpoint, fetchImpl, timeoutMs) {
  try {
    const res = await fetchImpl(scriptUrl, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": MOBILE_CHROME_UA },
    });
    const headers = checkMetricsHeaders(res.headers);
    const body = await res.text();
    const audit = auditBeacon(body, { endpoint });
    let syntaxValid = true;
    try {
      new Function(body);
    } catch {
      syntaxValid = false;
    }

    const ok =
      res.ok &&
      headers.ok &&
      syntaxValid &&
      audit.remainingPolyfills.length === 0 &&
      audit.hasEndpoint;

    return {
      url: scriptUrl,
      status: res.status,
      ok,
      syntaxValid,
      headers,
      ...audit,
      ...(res.ok ? {} : { error: `HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      url: scriptUrl,
      status: 0,
      ok: false,
      syntaxValid: false,
      headers: {
        ok: false,
        contentType: "",
        contentTypeOk: false,
        cacheControl: "",
        cacheControlOk: false,
        maxAge: null,
        sMaxAge: null,
        xContentTypeOptions: "",
        issues: [],
        warnings: [],
      },
      originalBytes: 0,
      strippedBytes: 0,
      savedBytes: 0,
      strippedCount: 0,
      remainingPolyfills: [],
      hasEndpoint: false,
      error: err?.message || String(err),
    };
  }
}

async function fetchRumCheck(rumUrl, origin, pageUrl, fetchImpl, timeoutMs) {
  try {
    const res = await fetchImpl(rumUrl, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Origin: origin,
        Referer: pageUrl,
        "Content-Type": "application/json",
        "User-Agent": MOBILE_CHROME_UA,
      },
      body: "{}",
    });
    const ok = res.status === 204;
    return {
      url: rumUrl,
      status: res.status,
      ok,
      ...(ok ? {} : { error: `Expected HTTP 204, got HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      url: rumUrl,
      status: 0,
      ok: false,
      error: err?.message || String(err),
    };
  }
}
