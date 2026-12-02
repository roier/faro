// Faro — Standalone Cloudflare Worker (built from worker/index.ts + src/strip.ts)

// src/strip.ts
var DEFAULT_BEACON_URL = "https://static.cloudflareinsights.com/beacon.min.js";
var DEFAULT_ENDPOINT = "/cdn-cgi/rum";
var LEGACY_TARGETS = [
  "Array.prototype.at",
  "Array.prototype.findLast",
  "Array.prototype.findLastIndex",
  "Array.prototype.flat",
  "Array.prototype.flatMap",
  "Array.prototype.includes",
  "String.prototype.at",
  "String.prototype.startsWith",
  "String.prototype.endsWith",
  "String.prototype.includes",
  "Object.hasOwn"
];
var TARGET_ALTERNATION = LEGACY_TARGETS.map(
  (t) => t.replace(/\./g, "\\.")
).join("|");
var GUARDED_DEFINE_PROPERTY_RE = new RegExp(
  `(?:["']function["']\\s*!==?\\s*typeof\\s+(${TARGET_ALTERNATION})|typeof\\s+(${TARGET_ALTERNATION})\\s*!==?\\s*["']function["']|!(${TARGET_ALTERNATION}))\\s*&&\\s*Object\\.defineProperty\\s*\\(`,
  "g"
);
var GUARDED_IF_BLOCK_RE = new RegExp(
  `if\\s*\\(\\s*(?:["']function["']\\s*!==?\\s*typeof\\s+(${TARGET_ALTERNATION})|typeof\\s+(${TARGET_ALTERNATION})\\s*!==?\\s*["']function["']|!(${TARGET_ALTERNATION}))\\s*\\)\\s*\\{`,
  "g"
);
var DIRECT_ASSIGN_RE = new RegExp(
  `(${TARGET_ALTERNATION})\\s*=(?!=)`,
  "g"
);
var DETECT_POLYFILL_RE = new RegExp(
  `(?:Object\\.defineProperty\\s*\\(\\s*(?:Array\\.prototype|String\\.prototype|Object)\\s*,\\s*["'](?:at|findLast|findLastIndex|flat|flatMap|includes|startsWith|endsWith|hasOwn)["']|(?:typeof\\s+|!)(${TARGET_ALTERNATION})|(${TARGET_ALTERNATION})\\s*=(?!=))`,
  "g"
);
var UPSTREAM_RUM_RE = /https:\\?\/\\?\/cloudflareinsights\.com\\?\/cdn-cgi\\?\/rum/g;
var encoder = new TextEncoder();
function byteLength(str) {
  return encoder.encode(str).byteLength;
}
function findMatchingDelimiter(source, openIdx, openChar, closeChar) {
  let depth = 0;
  let quote = null;
  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === void 0) break;
    if (quote !== null) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}
function stripBalancedPattern(source, regex, openChar, closeChar, replacement, kind) {
  let result = "";
  let lastIdx = 0;
  const matches = [];
  for (const match of source.matchAll(regex)) {
    const startIdx = match.index;
    if (startIdx === void 0 || startIdx < lastIdx) continue;
    const openIdx = startIdx + match[0].length - 1;
    const closeIdx = findMatchingDelimiter(source, openIdx, openChar, closeChar);
    if (closeIdx === -1) continue;
    const matchedSnippet = source.slice(startIdx, closeIdx + 1);
    result += source.slice(lastIdx, startIdx) + replacement;
    lastIdx = closeIdx + 1;
    const targetName = match[1] ?? match[2] ?? match[3] ?? "unknown";
    matches.push({
      target: targetName,
      kind,
      bytes: byteLength(matchedSnippet)
    });
  }
  result += source.slice(lastIdx);
  return { code: result, matches };
}
function findRemainingPolyfills(source) {
  const found = /* @__PURE__ */ new Set();
  for (const match of source.matchAll(DETECT_POLYFILL_RE)) {
    const named = match[1] ?? match[2];
    if (named) {
      found.add(named);
    } else {
      const m = match[0].match(
        /(Array\.prototype|String\.prototype|Object)\s*,\s*["'](\w+)["']/
      );
      if (m?.[1] && m[2]) {
        found.add(`${m[1]}.${m[2]}`);
      }
    }
  }
  return Array.from(found);
}
function stripCloudflareBeacon(source, options = {}) {
  if (typeof source !== "string") {
    throw new TypeError("stripCloudflareBeacon expects a string source");
  }
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const originalBytes = byteLength(source);
  let code = source;
  const matches = [];
  const defProp = stripBalancedPattern(
    code,
    GUARDED_DEFINE_PROPERTY_RE,
    "(",
    ")",
    "void 0",
    "defineProperty"
  );
  code = defProp.code;
  matches.push(...defProp.matches);
  const ifBlock = stripBalancedPattern(
    code,
    GUARDED_IF_BLOCK_RE,
    "{",
    "}",
    "",
    "ifBlock"
  );
  code = ifBlock.code;
  matches.push(...ifBlock.matches);
  code = code.replace(DIRECT_ASSIGN_RE, (full, target) => {
    matches.push({
      target,
      kind: "directAssign",
      bytes: byteLength(full)
    });
    return "void 0 && ";
  });
  if (endpoint) {
    code = code.replace(UPSTREAM_RUM_RE, endpoint);
  }
  const strippedBytes = byteLength(code);
  const remainingPolyfills = findRemainingPolyfills(code);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasUpstreamRum = UPSTREAM_RUM_RE.test(code);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasEndpoint = Boolean(
    endpoint && code.includes(endpoint) && !hasUpstreamRum
  );
  const strippedPolyfills = matches.map((m) => m.target);
  return {
    code,
    originalBytes,
    strippedBytes,
    savedBytes: originalBytes - strippedBytes,
    strippedCount: matches.length,
    strippedPolyfills,
    matches,
    remainingPolyfills,
    endpoint,
    hasEndpoint
  };
}

// worker/index.ts
var CACHE_CONTROL = "public, max-age=86400, s-maxage=86400";
var worker = {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const beaconPath = env.FARO_PATH ?? "/metrics.js";
    if (url.pathname !== beaconPath) {
      return fetch(request);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" }
      });
    }
    const upstreamUrl = env.FARO_UPSTREAM ?? DEFAULT_BEACON_URL;
    const endpoint = env.FARO_ENDPOINT ?? DEFAULT_ENDPOINT;
    const upstreamInit = {
      cf: { cacheTtl: 86400, cacheEverything: true }
    };
    const upstreamRes = await fetch(upstreamUrl, upstreamInit);
    if (!upstreamRes.ok) {
      return new Response(
        `/* faro: upstream returned HTTP ${upstreamRes.status} */`,
        {
          status: 502,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      );
    }
    const rawSource = await upstreamRes.text();
    const { code, savedBytes, strippedCount } = stripCloudflareBeacon(
      rawSource,
      { endpoint }
    );
    const headers = new Headers({
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "X-Faro-Stripped": String(strippedCount),
      "X-Faro-Saved-Bytes": String(savedBytes)
    });
    return new Response(request.method === "HEAD" ? null : code, {
      status: 200,
      headers
    });
  }
};
var index_default = worker;
export {
  index_default as default
};
