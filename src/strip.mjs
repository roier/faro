// Faro — Core Cloudflare Web Analytics beacon polyfill-stripping engine
// Zero dependencies. Works in Cloudflare Workers, Node.js, Bun, and Deno.

export const DEFAULT_BEACON_URL =
  "https://static.cloudflareinsights.com/beacon.min.js";
export const DEFAULT_ENDPOINT = "/cdn-cgi/rum";

const LEGACY_TARGETS = [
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
  "Object.hasOwn",
];

const TARGET_ALTERNATION = LEGACY_TARGETS.map((t) =>
  t.replace(/\./g, "\\."),
).join("|");

const GUARDED_DEFINE_PROPERTY_RE = new RegExp(
  `(?:["']function["']\\s*!==?\\s*typeof\\s+(${TARGET_ALTERNATION})|typeof\\s+(${TARGET_ALTERNATION})\\s*!==?\\s*["']function["']|!(${TARGET_ALTERNATION}))\\s*&&\\s*Object\\.defineProperty\\s*\\(`,
  "g",
);

const GUARDED_IF_BLOCK_RE = new RegExp(
  `if\\s*\\(\\s*(?:["']function["']\\s*!==?\\s*typeof\\s+(${TARGET_ALTERNATION})|typeof\\s+(${TARGET_ALTERNATION})\\s*!==?\\s*["']function["']|!(${TARGET_ALTERNATION}))\\s*\\)\\s*\\{`,
  "g",
);

const DIRECT_ASSIGN_RE = new RegExp(
  `(${TARGET_ALTERNATION})\\s*=(?!=)`,
  "g",
);

const DETECT_POLYFILL_RE = new RegExp(
  `(?:Object\\.defineProperty\\s*\\(\\s*(?:Array\\.prototype|String\\.prototype|Object)\\s*,\\s*["'](?:at|findLast|findLastIndex|flat|flatMap|includes|startsWith|endsWith|hasOwn)["']|(?:typeof\\s+|!)(${TARGET_ALTERNATION})|(${TARGET_ALTERNATION})\\s*=(?!=))`,
  "g",
);

const UPSTREAM_RUM_RE = /https:\\?\/\\?\/cloudflareinsights\.com\\?\/cdn-cgi\\?\/rum/g;

const encoder = new TextEncoder();

function byteLength(str) {
  return encoder.encode(str).byteLength;
}

/**
 * Finds the matching closing delimiter (`)` or `}`) starting from `openIdx`,
 * safely skipping quoted strings and escaped characters.
 */
function findMatchingDelimiter(source, openIdx, openChar, closeChar) {
  let depth = 0;
  let quote = null;
  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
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

function stripBalancedPattern(source, regex, openChar, closeChar, replacement) {
  let result = "";
  let lastIdx = 0;
  const stripped = [];

  for (const match of source.matchAll(regex)) {
    const startIdx = match.index;
    if (startIdx < lastIdx) continue;
    const openIdx = startIdx + match[0].length - 1;
    const closeIdx = findMatchingDelimiter(source, openIdx, openChar, closeChar);
    if (closeIdx === -1) continue;

    result += source.slice(lastIdx, startIdx) + replacement;
    lastIdx = closeIdx + 1;
    const targetName = match[1] || match[2] || match[3] || "unknown";
    stripped.push(targetName);
  }

  result += source.slice(lastIdx);
  return { code: result, stripped };
}

/**
 * Detects any remaining guarded or direct legacy ES polyfills in a beacon source.
 */
export function findRemainingPolyfills(source) {
  const found = new Set();
  for (const match of source.matchAll(DETECT_POLYFILL_RE)) {
    const named = match[1] || match[2];
    if (named) {
      found.add(named);
    } else {
      const m = match[0].match(
        /(Array\.prototype|String\.prototype|Object)\s*,\s*["'](\w+)["']/,
      );
      if (m) found.add(`${m[1]}.${m[2]}`);
    }
  }
  return Array.from(found);
}

/**
 * Strips legacy ES polyfills from Cloudflare's beacon.min.js and rewrites the
 * RUM ingest endpoint to a same-origin path (default `/cdn-cgi/rum`).
 */
export function stripCloudflareBeacon(
  source,
  { endpoint = DEFAULT_ENDPOINT } = {},
) {
  if (typeof source !== "string") {
    throw new TypeError("stripCloudflareBeacon expects a string source");
  }

  const originalBytes = byteLength(source);
  let code = source;
  const strippedPolyfills = [];

  // 1. Strip guarded `Object.defineProperty(...)` polyfills with balanced parens
  const defProp = stripBalancedPattern(
    code,
    GUARDED_DEFINE_PROPERTY_RE,
    "(",
    ")",
    "void 0",
  );
  code = defProp.code;
  strippedPolyfills.push(...defProp.stripped);

  // 2. Strip guarded `if (...) { ... }` polyfill blocks with balanced braces
  const ifBlock = stripBalancedPattern(
    code,
    GUARDED_IF_BLOCK_RE,
    "{",
    "}",
    "",
  );
  code = ifBlock.code;
  strippedPolyfills.push(...ifBlock.stripped);

  // 3. Neutralize any direct prototype/Object.hasOwn assignments
  code = code.replace(DIRECT_ASSIGN_RE, (full, target) => {
    strippedPolyfills.push(target);
    return "void 0 && ";
  });

  // 4. Rewrite upstream RUM ingest endpoint to same-origin endpoint
  if (endpoint) {
    code = code.replace(UPSTREAM_RUM_RE, endpoint);
  }

  const strippedBytes = byteLength(code);
  const remainingPolyfills = findRemainingPolyfills(code);
  const hasEndpoint = Boolean(
    endpoint && code.includes(endpoint) && !UPSTREAM_RUM_RE.test(code),
  );
  UPSTREAM_RUM_RE.lastIndex = 0;

  return {
    code,
    originalBytes,
    strippedBytes,
    savedBytes: originalBytes - strippedBytes,
    strippedCount: strippedPolyfills.length,
    strippedPolyfills,
    remainingPolyfills,
    endpoint,
    hasEndpoint,
  };
}

/**
 * Audits a beacon script string and reports byte savings, remaining legacy
 * polyfills, and whether the same-origin RUM endpoint is configured.
 */
export function auditBeacon(source, { endpoint = DEFAULT_ENDPOINT } = {}) {
  if (typeof source !== "string") {
    throw new TypeError("auditBeacon expects a string source");
  }

  const originalBytes = byteLength(source);
  const remainingPolyfills = findRemainingPolyfills(source);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasUpstreamRum = UPSTREAM_RUM_RE.test(source);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasEndpoint = Boolean(endpoint && source.includes(endpoint) && !hasUpstreamRum);

  const preview = stripCloudflareBeacon(source, { endpoint });

  return {
    originalBytes,
    strippedBytes: preview.strippedBytes,
    savedBytes: originalBytes - preview.strippedBytes,
    remainingPolyfills,
    hasEndpoint,
  };
}
