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
  "Array.prototype.toReversed",
  "Array.prototype.toSorted",
  "Array.prototype.toSpliced",
  "String.prototype.at",
  "String.prototype.startsWith",
  "String.prototype.endsWith",
  "String.prototype.includes",
  "String.prototype.replaceAll",
  "Object.hasOwn",
  "Object.fromEntries",
] as const;

export type LegacyTarget = (typeof LEGACY_TARGETS)[number];

export type PolyfillPatternKind =
  | "defineProperty"
  | "ifBlock"
  | "ternary"
  | "guardedIife"
  | "guardedAssign"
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

function buildOwnerMethodClauses(): {
  readonly definePropertyClause: string;
  readonly inGuardClause: string;
} {
  const byOwner = new Map<string, string[]>();
  for (const target of LEGACY_TARGETS) {
    const dot = target.lastIndexOf(".");
    const owner = target.slice(0, dot);
    const method = target.slice(dot + 1);
    const list = byOwner.get(owner) ?? [];
    list.push(method);
    byOwner.set(owner, list);
  }

  const defineParts: string[] = [];
  const inParts: string[] = [];
  for (const [owner, methods] of byOwner.entries()) {
    const escOwner = owner.replace(/\./g, "\\.");
    const methodAlt = methods.join("|");
    defineParts.push(
      `Object\\.defineProperty\\s*\\(\\s*${escOwner}\\s*,\\s*["'](?:${methodAlt})["']`,
    );
    inParts.push(`["'](${methodAlt})["']\\s*in\\s+(${escOwner})(?![.\\w$])`);
  }

  return {
    definePropertyClause: defineParts.join("|"),
    inGuardClause: inParts.join("|"),
  };
}

const { definePropertyClause, inGuardClause } = buildOwnerMethodClauses();

// Guard predicates matching "target is missing" (negated) vs "target exists" (positive).
// Every target reference uses `(?![.(\w$])` so call sites like `Object.hasOwn(o, k)` never match.
const NEGATED_GUARD_SRC =
  `(?:["']function["']\\s*!==?\\s*typeof\\s+(${TARGET_ALTERNATION})(?![.(\\w$])` +
  `|typeof\\s+(${TARGET_ALTERNATION})(?![.(\\w$])\\s*!==?\\s*["']function["']` +
  `|(?:void\\s+0|undefined|null)\\s*===?\\s*(${TARGET_ALTERNATION})(?![.(\\w$])` +
  `|(${TARGET_ALTERNATION})(?![.(\\w$])\\s*===?\\s*(?:void\\s+0|undefined|null)` +
  `|!(${TARGET_ALTERNATION})(?![.(\\w$])` +
  `|!\\(\\s*(?:${inGuardClause})\\s*\\))`;

const POSITIVE_GUARD_SRC =
  `(?:["']function["']\\s*===?\\s*typeof\\s+(${TARGET_ALTERNATION})(?![.(\\w$])` +
  `|typeof\\s+(${TARGET_ALTERNATION})(?![.(\\w$])\\s*===?\\s*["']function["']` +
  `|(?:${inGuardClause})` +
  `|(${TARGET_ALTERNATION})(?![.(\\w$]))`;

const NOOP_EXPR_SRC = `(?:void\\s+0|undefined|null|0|!1|false|""|'')`;

const EARLY_RETURN_IIFE_RE = new RegExp(
  `(?:!\\s*)?(?:\\(\\s*(?:function\\s*\\([^)]*\\)|\\([^)]*\\)\\s*=>)\\s*\\{|function\\s*\\([^)]*\\)\\s*\\{)\\s*if\\s*\\(\\s*${POSITIVE_GUARD_SRC}\\s*\\)\\s*(?:\\{\\s*return(?:\\s+void\\s+0)?\\s*;?\\s*\\}|return(?:\\s+void\\s+0)?\\s*;)`,
  "g",
);

const NEGATED_TERNARY_HEAD_RE = new RegExp(
  `${NEGATED_GUARD_SRC}\\s*\\?\\s*`,
  "g",
);

const POSITIVE_TERNARY_HEAD_RE = new RegExp(
  `${POSITIVE_GUARD_SRC}\\s*\\?\\s*${NOOP_EXPR_SRC}\\s*:\\s*`,
  "g",
);

const TERNARY_NOOP_TAIL_RE = new RegExp(
  `^\\s*:\\s*${NOOP_EXPR_SRC}(?![.\\w$([])`,
);

const GUARDED_DEFINE_PROPERTY_RE = new RegExp(
  `(?:${NEGATED_GUARD_SRC}\\s*&&|${POSITIVE_GUARD_SRC}\\s*\\|\\|)\\s*Object\\.defineProperty\\s*\\(`,
  "g",
);

const GUARDED_EXPR_HEAD_RE = new RegExp(
  `(?:${NEGATED_GUARD_SRC}\\s*&&|${POSITIVE_GUARD_SRC}\\s*\\|\\|)\\s*`,
  "g",
);

const GUARDED_IF_BLOCK_RE = new RegExp(
  `if\\s*\\(\\s*${NEGATED_GUARD_SRC}\\s*\\)\\s*\\{`,
  "g",
);

const GUARDED_IF_SINGLE_RE = new RegExp(
  `if\\s*\\(\\s*${NEGATED_GUARD_SRC}\\s*\\)\\s*`,
  "g",
);

const DIRECT_ASSIGN_RE = new RegExp(
  `(${TARGET_ALTERNATION})\\s*=(?!=)`,
  "g",
);

const TARGET_ASSIGN_START_RE = new RegExp(
  `^(${TARGET_ALTERNATION})\\s*=(?!=)\\s*`,
);

const DETECT_POLYFILL_RE = new RegExp(
  `(?:${definePropertyClause}|(?:typeof\\s+|!)(${TARGET_ALTERNATION})(?![.(\\w$])|(${TARGET_ALTERNATION})\\s*=(?!=))`,
  "g",
);

const UPSTREAM_RUM_RE =
  /https:\\?\/\\?\/cloudflareinsights\.com\\?\/cdn-cgi\\?\/rum/g;

const REGEX_PRECEDING_KEYWORDS = new Set<string>([
  "return",
  "typeof",
  "void",
  "case",
  "in",
  "instanceof",
  "new",
  "throw",
  "else",
  "do",
  "delete",
  "of",
  "yield",
  "await",
]);

const encoder = new TextEncoder();

function byteLength(str: string): number {
  return encoder.encode(str).byteLength;
}

/**
 * Resolves the target name (e.g. "Array.prototype.at") from a RegExp match
 * produced by `NEGATED_GUARD_SRC` or `POSITIVE_GUARD_SRC`.
 */
function extractTargetFromMatch(match: RegExpMatchArray): string {
  for (let i = 1; i < match.length; i++) {
    const group = match[i];
    if (!group) continue;
    if (group.includes(".")) return group;
    const next = match[i + 1];
    if (next && (next === "Object" || next.endsWith(".prototype"))) {
      return `${next}.${group}`;
    }
  }
  return "unknown";
}

function isIdentChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\w$]/.test(ch);
}

/**
 * Determines whether `/` at `slashIdx` starts a RegExp literal rather than division.
 */
function isRegexStart(source: string, slashIdx: number): boolean {
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(source[j] ?? "")) j -= 1;
  if (j < 0) return true;

  const prev = source[j] ?? "";
  if ("(,=:[!&|?{};~^+-*%<>".includes(prev)) return true;

  if (isIdentChar(prev)) {
    let start = j;
    while (start > 0 && isIdentChar(source[start - 1])) start -= 1;
    const word = source.slice(start, j + 1);
    return REGEX_PRECEDING_KEYWORDS.has(word);
  }

  return false;
}

/**
 * Finds the matching closing delimiter (`)` or `}`) starting from `openIdx`,
 * safely skipping strings, template literals, comments, and regex literals.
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

    if (ch === "/") {
      const next = source[i + 1];
      if (next === "/") {
        const nl = source.indexOf("\n", i + 2);
        if (nl === -1) return -1;
        i = nl;
        continue;
      }
      if (next === "*") {
        const endComment = source.indexOf("*/", i + 2);
        if (endComment === -1) return -1;
        i = endComment + 1;
        continue;
      }
      if (isRegexStart(source, i)) {
        let inClass = false;
        let k = i + 1;
        for (; k < source.length; k++) {
          const rc = source[k];
          if (rc === "\\") {
            k += 1;
            continue;
          }
          if (rc === "[") {
            inClass = true;
          } else if (rc === "]") {
            inClass = false;
          } else if (rc === "/" && !inClass) {
            break;
          } else if (rc === "\n") {
            break;
          }
        }
        i = k;
        continue;
      }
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

function skipWhitespace(source: string, idx: number): number {
  let i = idx;
  while (i < source.length && /\s/.test(source[i] ?? "")) i += 1;
  return i;
}

/**
 * Matches a function expression (`function(...) { ... }`) or block arrow
 * function (`(...) => { ... }` / `x => { ... }`) starting at `startIdx`,
 * returning the inclusive index of its closing `}` or -1.
 */
function matchFunctionLiteralEnd(source: string, startIdx: number): number {
  const idx = skipWhitespace(source, startIdx);
  const rest = source.slice(idx);

  const fnMatch = rest.match(/^function(?:\s+[\w$]+)?\s*\(/);
  if (fnMatch) {
    const openParen = idx + fnMatch[0].length - 1;
    const closeParen = findMatchingDelimiter(source, openParen, "(", ")");
    if (closeParen === -1) return -1;
    const openBrace = skipWhitespace(source, closeParen + 1);
    if (source[openBrace] !== "{") return -1;
    return findMatchingDelimiter(source, openBrace, "{", "}");
  }

  if (source[idx] === "(") {
    const closeParen = findMatchingDelimiter(source, idx, "(", ")");
    if (closeParen === -1) return -1;
    const arrowIdx = skipWhitespace(source, closeParen + 1);
    if (source.slice(arrowIdx, arrowIdx + 2) !== "=>") return -1;
    const openBrace = skipWhitespace(source, arrowIdx + 2);
    if (source[openBrace] !== "{") return -1;
    return findMatchingDelimiter(source, openBrace, "{", "}");
  }

  const singleArgArrow = rest.match(/^[\w$]+\s*=>\s*\{/);
  if (singleArgArrow) {
    const openBrace = idx + singleArgArrow[0].length - 1;
    return findMatchingDelimiter(source, openBrace, "{", "}");
  }

  return -1;
}

interface PolyfillExprMatch {
  readonly endIdx: number;
  readonly isIife: boolean;
}

/**
 * Matches a polyfill RHS expression starting at `startIdx`:
 * - `Object.defineProperty(...)`
 * - Parenthesized IIFE `(function(){...})()` or `(()=>{...})()`
 * - Unary IIFE `!function(){...}()`
 * - Parenthesized polyfill assignment `(Target = ...)`
 * - Direct function assignment `Target = function(...){...}`
 */
function matchPolyfillExprEnd(
  source: string,
  startIdx: number,
  allowUnparenthesizedAssign: boolean,
): PolyfillExprMatch | null {
  const idx = skipWhitespace(source, startIdx);
  const rest = source.slice(idx);

  // 1. Object.defineProperty(...)
  const defProp = rest.match(/^Object\.defineProperty\s*\(/);
  if (defProp) {
    const openParen = idx + defProp[0].length - 1;
    const closeParen = findMatchingDelimiter(source, openParen, "(", ")");
    if (closeParen === -1) return null;
    return { endIdx: closeParen, isIife: false };
  }

  // 2. Unary IIFE: `!function(){...}()` / `void function(){...}()`
  const unaryIife = rest.match(/^(?:!|void\s+)function(?:\s+[\w$]+)?\s*\(/);
  if (unaryIife) {
    const openParen = idx + unaryIife[0].length - 1;
    const closeParen = findMatchingDelimiter(source, openParen, "(", ")");
    if (closeParen === -1) return null;
    const openBrace = skipWhitespace(source, closeParen + 1);
    if (source[openBrace] !== "{") return null;
    const closeBrace = findMatchingDelimiter(source, openBrace, "{", "}");
    if (closeBrace === -1) return null;
    const callOpen = skipWhitespace(source, closeBrace + 1);
    if (source[callOpen] !== "(") return null;
    const callClose = findMatchingDelimiter(source, callOpen, "(", ")");
    if (callClose === -1) return null;
    return { endIdx: callClose, isIife: true };
  }

  // 3. Parenthesized expression: IIFE `(function(){...})()` or `(Target = ...)`
  if (source[idx] === "(") {
    const closeParen = findMatchingDelimiter(source, idx, "(", ")");
    if (closeParen === -1) return null;
    const inner = source.slice(idx + 1, closeParen);

    // Check for trailing invocation: `(...)()`
    const afterParen = skipWhitespace(source, closeParen + 1);
    if (source[afterParen] === "(") {
      const callClose = findMatchingDelimiter(source, afterParen, "(", ")");
      if (callClose !== -1 && isPolyfillBody(inner)) {
        return { endIdx: callClose, isIife: true };
      }
    }

    // Check for parenthesized IIFE like `((function(){...})())` or `(!function(){...}())`
    if (isPolyfillBody(inner)) {
      const looksLikeIife =
        /^\s*(?:!|void\s+)?(?:\(\s*)?(?:function\b|\([^)]*\)\s*=>)/.test(inner);
      return { endIdx: closeParen, isIife: looksLikeIife };
    }

    return null;
  }

  // 4. Direct target assignment to function literal: `Target = function(...){...}`
  if (allowUnparenthesizedAssign) {
    const assignMatch = rest.match(TARGET_ASSIGN_START_RE);
    if (assignMatch) {
      const rhsStart = idx + assignMatch[0].length;
      const fnEnd = matchFunctionLiteralEnd(source, rhsStart);
      if (fnEnd !== -1 && isSafeExpressionBoundary(source, fnEnd + 1)) {
        return { endIdx: fnEnd, isIife: false };
      }
    }
  }

  return null;
}

function isPolyfillBody(inner: string): boolean {
  DETECT_POLYFILL_RE.lastIndex = 0;
  const detected = DETECT_POLYFILL_RE.test(inner);
  DETECT_POLYFILL_RE.lastIndex = 0;
  return detected;
}

function isSafeExpressionBoundary(source: string, nextIdx: number): boolean {
  const idx = skipWhitespace(source, nextIdx);
  const ch = source[idx];
  return (
    ch === undefined ||
    ch === ";" ||
    ch === "," ||
    ch === ")" ||
    ch === "}" ||
    ch === ":"
  );
}

function needsEmptyBlockForIfRemoval(source: string, ifStartIdx: number): boolean {
  let j = ifStartIdx - 1;
  while (j >= 0 && /\s/.test(source[j] ?? "")) j -= 1;
  if (j < 0) return false;
  if (source[j] === ")") return true;
  if (isIdentChar(source[j])) {
    let start = j;
    while (start > 0 && isIdentChar(source[start - 1])) start -= 1;
    return source.slice(start, j + 1) === "else";
  }
  return false;
}

interface StripPassOutcome {
  readonly code: string;
  readonly matches: PolyfillMatch[];
}

function stripEarlyReturnIifes(source: string): StripPassOutcome {
  let result = "";
  let lastIdx = 0;
  const matches: PolyfillMatch[] = [];

  for (const match of source.matchAll(EARLY_RETURN_IIFE_RE)) {
    const startIdx = match.index;
    if (startIdx === undefined || startIdx < lastIdx) continue;

    const head = match[0];
    const braceOffset = head.indexOf("{");
    if (braceOffset === -1) continue;
    const openBrace = startIdx + braceOffset;
    const closeBrace = findMatchingDelimiter(source, openBrace, "{", "}");
    if (closeBrace === -1) continue;

    const startsWithParen = /^(?:!\s*)?\(/.test(head);
    let endIdx = closeBrace;

    if (startsWithParen) {
      // Handle `(function(){...})()` or `(function(){...}())`
      const afterBrace = skipWhitespace(source, closeBrace + 1);
      if (source[afterBrace] === ")") {
        const callOpen = skipWhitespace(source, afterBrace + 1);
        if (source[callOpen] !== "(") continue;
        const callClose = findMatchingDelimiter(source, callOpen, "(", ")");
        if (callClose === -1) continue;
        endIdx = callClose;
      } else if (source[afterBrace] === "(") {
        const callClose = findMatchingDelimiter(source, afterBrace, "(", ")");
        if (callClose === -1) continue;
        const outerClose = skipWhitespace(source, callClose + 1);
        if (source[outerClose] !== ")") continue;
        endIdx = outerClose;
      } else {
        continue;
      }
    } else {
      // Handle `!function(){...}()`
      const callOpen = skipWhitespace(source, closeBrace + 1);
      if (source[callOpen] !== "(") continue;
      const callClose = findMatchingDelimiter(source, callOpen, "(", ")");
      if (callClose === -1) continue;
      endIdx = callClose;
    }

    const body = source.slice(openBrace + 1, closeBrace);
    if (!isPolyfillBody(body)) continue;

    const matchedSnippet = source.slice(startIdx, endIdx + 1);
    result += source.slice(lastIdx, startIdx) + "void 0";
    lastIdx = endIdx + 1;

    matches.push({
      target: extractTargetFromMatch(match),
      kind: "guardedIife",
      bytes: byteLength(matchedSnippet),
    });
  }

  result += source.slice(lastIdx);
  return { code: result, matches };
}

function stripGuardedTernaries(source: string): StripPassOutcome {
  let code = source;
  const matches: PolyfillMatch[] = [];

  // Form A: <NEGATED_GUARD> ? <POLYFILL_EXPR> : <NOOP_EXPR>
  {
    let result = "";
    let lastIdx = 0;

    for (const match of code.matchAll(NEGATED_TERNARY_HEAD_RE)) {
      const startIdx = match.index;
      if (startIdx === undefined || startIdx < lastIdx) continue;

      const exprStart = startIdx + match[0].length;
      const expr = matchPolyfillExprEnd(code, exprStart, true);
      if (!expr) continue;

      const tail = code.slice(expr.endIdx + 1).match(TERNARY_NOOP_TAIL_RE);
      if (!tail) continue;

      const endIdx = expr.endIdx + tail[0].length;
      const matchedSnippet = code.slice(startIdx, endIdx + 1);
      result += code.slice(lastIdx, startIdx) + "void 0";
      lastIdx = endIdx + 1;

      matches.push({
        target: extractTargetFromMatch(match),
        kind: "ternary",
        bytes: byteLength(matchedSnippet),
      });
    }

    result += code.slice(lastIdx);
    code = result;
  }

  // Form B: <POSITIVE_GUARD> ? <NOOP_EXPR> : <POLYFILL_EXPR>
  {
    let result = "";
    let lastIdx = 0;

    for (const match of code.matchAll(POSITIVE_TERNARY_HEAD_RE)) {
      const startIdx = match.index;
      if (startIdx === undefined || startIdx < lastIdx) continue;

      const exprStart = startIdx + match[0].length;
      const expr = matchPolyfillExprEnd(code, exprStart, true);
      if (!expr) continue;

      const matchedSnippet = code.slice(startIdx, expr.endIdx + 1);
      result += code.slice(lastIdx, startIdx) + "void 0";
      lastIdx = expr.endIdx + 1;

      matches.push({
        target: extractTargetFromMatch(match),
        kind: "ternary",
        bytes: byteLength(matchedSnippet),
      });
    }

    result += code.slice(lastIdx);
    code = result;
  }

  return { code, matches };
}

function stripBalancedPattern(
  source: string,
  regex: RegExp,
  openChar: "(" | "{",
  closeChar: ")" | "}",
  replacement: string,
  kind: Extract<PolyfillPatternKind, "defineProperty" | "ifBlock">,
): StripPassOutcome {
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
    const effectiveReplacement =
      kind === "ifBlock" &&
      replacement === "" &&
      needsEmptyBlockForIfRemoval(source, startIdx)
        ? "{}"
        : replacement;

    result += source.slice(lastIdx, startIdx) + effectiveReplacement;
    lastIdx = closeIdx + 1;

    matches.push({
      target: extractTargetFromMatch(match),
      kind,
      bytes: byteLength(matchedSnippet),
    });
  }

  result += source.slice(lastIdx);
  return { code: result, matches };
}

function stripGuardedExpressions(source: string): StripPassOutcome {
  let result = "";
  let lastIdx = 0;
  const matches: PolyfillMatch[] = [];

  for (const match of source.matchAll(GUARDED_EXPR_HEAD_RE)) {
    const startIdx = match.index;
    if (startIdx === undefined || startIdx < lastIdx) continue;

    const exprStart = startIdx + match[0].length;
    const expr = matchPolyfillExprEnd(source, exprStart, false);
    if (!expr) continue;

    const matchedSnippet = source.slice(startIdx, expr.endIdx + 1);
    result += source.slice(lastIdx, startIdx) + "void 0";
    lastIdx = expr.endIdx + 1;

    matches.push({
      target: extractTargetFromMatch(match),
      kind: expr.isIife ? "guardedIife" : "guardedAssign",
      bytes: byteLength(matchedSnippet),
    });
  }

  result += source.slice(lastIdx);
  return { code: result, matches };
}

function stripBracelessIfStatements(source: string): StripPassOutcome {
  let result = "";
  let lastIdx = 0;
  const matches: PolyfillMatch[] = [];

  for (const match of source.matchAll(GUARDED_IF_SINGLE_RE)) {
    const startIdx = match.index;
    if (startIdx === undefined || startIdx < lastIdx) continue;

    const stmtStart = startIdx + match[0].length;
    if (source[stmtStart] === "{") continue;

    const expr = matchPolyfillExprEnd(source, stmtStart, true);
    if (!expr) continue;

    const matchedSnippet = source.slice(startIdx, expr.endIdx + 1);
    result += source.slice(lastIdx, startIdx) + "void 0";
    lastIdx = expr.endIdx + 1;

    matches.push({
      target: extractTargetFromMatch(match),
      kind: "ifBlock",
      bytes: byteLength(matchedSnippet),
    });
  }

  result += source.slice(lastIdx);
  return { code: result, matches };
}

function stripDirectAssignments(source: string): StripPassOutcome {
  let result = "";
  let lastIdx = 0;
  const matches: PolyfillMatch[] = [];

  for (const match of source.matchAll(DIRECT_ASSIGN_RE)) {
    const startIdx = match.index;
    if (startIdx === undefined || startIdx < lastIdx) continue;

    const target = match[1] ?? "unknown";
    const rhsStart = startIdx + match[0].length;
    const fnEnd = matchFunctionLiteralEnd(source, rhsStart);

    if (fnEnd !== -1 && isSafeExpressionBoundary(source, fnEnd + 1)) {
      const matchedSnippet = source.slice(startIdx, fnEnd + 1);
      result += source.slice(lastIdx, startIdx) + "void 0";
      lastIdx = fnEnd + 1;
      matches.push({
        target,
        kind: "directAssign",
        bytes: byteLength(matchedSnippet),
      });
    } else {
      const matchedSnippet = match[0];
      result += source.slice(lastIdx, startIdx) + "void 0 && ";
      lastIdx = startIdx + matchedSnippet.length;
      matches.push({
        target,
        kind: "directAssign",
        bytes: byteLength(matchedSnippet),
      });
    }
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

  // 1. Strip early-return guarded IIFEs: `(function(){if(Target)return;...})()`
  const earlyIife = stripEarlyReturnIifes(code);
  code = earlyIife.code;
  matches.push(...earlyIife.matches);

  // 2. Strip guarded ternary polyfills (both negated and positive guard orders)
  const ternaries = stripGuardedTernaries(code);
  code = ternaries.code;
  matches.push(...ternaries.matches);

  // 3. Strip guarded `Object.defineProperty(...)` polyfills with balanced parens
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

  // 4. Strip guarded `&&`/`||` IIFEs and parenthesized assignments
  const guardedExprs = stripGuardedExpressions(code);
  code = guardedExprs.code;
  matches.push(...guardedExprs.matches);

  // 5. Strip guarded `if (...) { ... }` polyfill blocks with balanced braces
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

  // 6. Strip braceless `if (...) Object.defineProperty(...)` / `if (...) Target = fn`
  const ifSingle = stripBracelessIfStatements(code);
  code = ifSingle.code;
  matches.push(...ifSingle.matches);

  // 7. Neutralize any remaining direct prototype/Object.hasOwn assignments
  const directAssign = stripDirectAssignments(code);
  code = directAssign.code;
  matches.push(...directAssign.matches);

  // 8. Rewrite upstream RUM ingest endpoint to same-origin endpoint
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
