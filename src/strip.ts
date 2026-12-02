// Faro — Core Cloudflare Web Analytics beacon polyfill-stripping engine
// Zero runtime dependencies. Works in Cloudflare Workers, Node.js, Bun, and Deno.

export const DEFAULT_BEACON_URL =
  "https://static.cloudflareinsights.com/beacon.min.js" as const;
export const DEFAULT_ENDPOINT = "/cdn-cgi/rum" as const;

export const LEGACY_TARGETS = [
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
] as const;

export type LegacyTarget = (typeof LEGACY_TARGETS)[number];

export type PolyfillPatternKind =
  | "defineProperty"
  | "ifBlock"
  | "directAssign";

export interface PolyfillMatch {
  /** Target prototype or global property name (e.g. "Array.prototype.at"). */
  readonly target: string;
  /** Syntactic guard pattern that matched and was stripped. */
  readonly kind: PolyfillPatternKind;
  /** UTF-8 byte length of the original matched snippet before stripping. */
  readonly bytes: number;
}

export interface StripOptions {
  /** Same-origin RUM ingest endpoint (default "/cdn-cgi/rum"). */
  readonly endpoint?: string;
}

export interface StripResult {
  readonly code: string;
  readonly originalBytes: number;
  readonly strippedBytes: number;
  readonly savedBytes: number;
  readonly strippedCount: number;
  readonly strippedPolyfills: string[];
  readonly matches: PolyfillMatch[];
  readonly remainingPolyfills: string[];
  readonly endpoint: string;
  readonly hasEndpoint: boolean;
}

export interface BeaconAudit {
  readonly originalBytes: number;
  readonly strippedBytes: number;
  readonly savedBytes: number;
  readonly remainingPolyfills: string[];
  readonly hasEndpoint: boolean;
}

/** Backwards-compatible type aliases for v1.0.x consumers. */
export type StripBeaconOptions = StripOptions;
export type StripBeaconResult = StripResult;
export type AuditBeaconResult = BeaconAudit;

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

const UPSTREAM_RUM_RE =
  /https:\\?\/\\?\/cloudflareinsights\.com\\?\/cdn-cgi\\?\/rum/g;

const encoder = new TextEncoder();

function byteLength(str: string): number {
  return encoder.encode(str).byteLength;
}

/**
 * Finds the matching closing delimiter (`)` or `}`) starting from `openIdx`,
 * safely skipping quoted strings and escaped characters.
 */
function findMatchingDelimiter(
  source: string,
  openIdx: number,
  openChar: "(" | "{",
  closeChar: ")" | "}",
): number {
  let depth = 0;
  let quote: '"' | "'" | "`" | null = null;

  for (let i = openIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === undefined) break;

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

interface BalancedStripOutcome {
  readonly code: string;
  readonly matches: PolyfillMatch[];
}

function stripBalancedPattern(
  source: string,
  regex: RegExp,
  openChar: "(" | "{",
  closeChar: ")" | "}",
  replacement: string,
  kind: Extract<PolyfillPatternKind, "defineProperty" | "ifBlock">,
): BalancedStripOutcome {
  let result = "";
  let lastIdx = 0;
  const matches: PolyfillMatch[] = [];

  for (const match of source.matchAll(regex)) {
    const startIdx = match.index;
    if (startIdx === undefined || startIdx < lastIdx) continue;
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
      bytes: byteLength(matchedSnippet),
    });
  }

  result += source.slice(lastIdx);
  return { code: result, matches };
}

/**
 * Detects any remaining guarded or direct legacy ES polyfills in a beacon source.
 */
export function findRemainingPolyfills(source: string): string[] {
  const found = new Set<string>();
  for (const match of source.matchAll(DETECT_POLYFILL_RE)) {
    const named = match[1] ?? match[2];
    if (named) {
      found.add(named);
    } else {
      const m = match[0].match(
        /(Array\.prototype|String\.prototype|Object)\s*,\s*["'](\w+)["']/,
      );
      if (m?.[1] && m[2]) {
        found.add(`${m[1]}.${m[2]}`);
      }
    }
  }
  return Array.from(found);
}

/**
 * Strips legacy ES polyfills from Cloudflare's beacon.min.js and rewrites the
 * RUM ingest endpoint to a same-origin path (default `/cdn-cgi/rum`).
 */
export function stripCloudflareBeacon(
  source: string,
  options: StripOptions = {},
): StripResult {
  if (typeof source !== "string") {
    throw new TypeError("stripCloudflareBeacon expects a string source");
  }

  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const originalBytes = byteLength(source);
  let code = source;
  const matches: PolyfillMatch[] = [];

  // 1. Strip guarded `Object.defineProperty(...)` polyfills with balanced parens
  const defProp = stripBalancedPattern(
    code,
    GUARDED_DEFINE_PROPERTY_RE,
    "(",
    ")",
    "void 0",
    "defineProperty",
  );
  code = defProp.code;
  matches.push(...defProp.matches);

  // 2. Strip guarded `if (...) { ... }` polyfill blocks with balanced braces
  const ifBlock = stripBalancedPattern(
    code,
    GUARDED_IF_BLOCK_RE,
    "{",
    "}",
    "",
    "ifBlock",
  );
  code = ifBlock.code;
  matches.push(...ifBlock.matches);

  // 3. Neutralize any direct prototype/Object.hasOwn assignments
  code = code.replace(DIRECT_ASSIGN_RE, (full: string, target: string) => {
    matches.push({
      target,
      kind: "directAssign",
      bytes: byteLength(full),
    });
    return "void 0 && ";
  });

  // 4. Rewrite upstream RUM ingest endpoint to same-origin endpoint
  if (endpoint) {
    code = code.replace(UPSTREAM_RUM_RE, endpoint);
  }

  const strippedBytes = byteLength(code);
  const remainingPolyfills = findRemainingPolyfills(code);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasUpstreamRum = UPSTREAM_RUM_RE.test(code);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasEndpoint = Boolean(
    endpoint && code.includes(endpoint) && !hasUpstreamRum,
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
    hasEndpoint,
  };
}

/**
 * Audits a beacon script string and reports byte savings, remaining legacy
 * polyfills, and whether the same-origin RUM endpoint is configured.
 */
export function auditBeacon(
  source: string,
  options: StripOptions = {},
): BeaconAudit {
  if (typeof source !== "string") {
    throw new TypeError("auditBeacon expects a string source");
  }

  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const originalBytes = byteLength(source);
  const remainingPolyfills = findRemainingPolyfills(source);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasUpstreamRum = UPSTREAM_RUM_RE.test(source);
  UPSTREAM_RUM_RE.lastIndex = 0;
  const hasEndpoint = Boolean(
    endpoint && source.includes(endpoint) && !hasUpstreamRum,
  );

  const preview = stripCloudflareBeacon(source, { endpoint });

  return {
    originalBytes,
    strippedBytes: preview.strippedBytes,
    savedBytes: originalBytes - preview.strippedBytes,
    remainingPolyfills,
    hasEndpoint,
  };
}
