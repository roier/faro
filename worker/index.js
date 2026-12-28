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
  "Array.prototype.toReversed",
  "Array.prototype.toSorted",
  "Array.prototype.toSpliced",
  "String.prototype.at",
  "String.prototype.startsWith",
  "String.prototype.endsWith",
  "String.prototype.includes",
  "String.prototype.replaceAll",
  "Object.hasOwn",
  "Object.fromEntries"
];
var UPSTREAM_RUM_RE = /https:\\?\/\\?\/cloudflareinsights\.com\\?\/cdn-cgi\\?\/rum/g;
var cachedMatchers;
var cachedRegexPrecedingKeywords;
var cachedEncoder;
function getStripMatchers() {
  if (cachedMatchers) return cachedMatchers;
  const targetAlternation = LEGACY_TARGETS.map(
    (t) => t.replace(/\./g, "\\.")
  ).join("|");
  const byOwner = /* @__PURE__ */ new Map();
  for (const target of LEGACY_TARGETS) {
    const dot = target.lastIndexOf(".");
    const owner = target.slice(0, dot);
    const method = target.slice(dot + 1);
    const list = byOwner.get(owner) ?? [];
    list.push(method);
    byOwner.set(owner, list);
  }
  const defineParts = [];
  const inParts = [];
  for (const [owner, methods] of byOwner.entries()) {
    const escOwner = owner.replace(/\./g, "\\.");
    const methodAlt = methods.join("|");
    defineParts.push(
      `Object\\.defineProperty\\s*\\(\\s*${escOwner}\\s*,\\s*["'](?:${methodAlt})["']`
    );
    inParts.push(`["'](${methodAlt})["']\\s*in\\s+(${escOwner})(?![.\\w$])`);
  }
  const definePropertyClause = defineParts.join("|");
  const inGuardClause = inParts.join("|");
  const negatedGuardSrc = `(?:["']function["']\\s*!==?\\s*typeof\\s+(${targetAlternation})(?![.(\\w$])|typeof\\s+(${targetAlternation})(?![.(\\w$])\\s*!==?\\s*["']function["']|(?:void\\s+0|undefined|null)\\s*===?\\s*(${targetAlternation})(?![.(\\w$])|(${targetAlternation})(?![.(\\w$])\\s*===?\\s*(?:void\\s+0|undefined|null)|!(${targetAlternation})(?![.(\\w$])|!\\(\\s*(?:${inGuardClause})\\s*\\))`;
  const positiveGuardSrc = `(?:["']function["']\\s*===?\\s*typeof\\s+(${targetAlternation})(?![.(\\w$])|typeof\\s+(${targetAlternation})(?![.(\\w$])\\s*===?\\s*["']function["']|(?:${inGuardClause})|(${targetAlternation})(?![.(\\w$]))`;
  const noopExprSrc = `(?:void\\s+0|undefined|null|0|!1|false|""|'')`;
  cachedMatchers = {
    earlyReturnIifeRe: new RegExp(
      `(?:!\\s*)?(?:\\(\\s*(?:function\\s*\\([^)]*\\)|\\([^)]*\\)\\s*=>)\\s*\\{|function\\s*\\([^)]*\\)\\s*\\{)\\s*if\\s*\\(\\s*${positiveGuardSrc}\\s*\\)\\s*(?:\\{\\s*return(?:\\s+void\\s+0)?\\s*;?\\s*\\}|return(?:\\s+void\\s+0)?\\s*;)`,
      "g"
    ),
    negatedTernaryHeadRe: new RegExp(`${negatedGuardSrc}\\s*\\?\\s*`, "g"),
    positiveTernaryHeadRe: new RegExp(
      `${positiveGuardSrc}\\s*\\?\\s*${noopExprSrc}\\s*:\\s*`,
      "g"
    ),
    ternaryNoopTailRe: new RegExp(`^\\s*:\\s*${noopExprSrc}(?![.\\w$([])`),
    guardedDefinePropertyRe: new RegExp(
      `(?:${negatedGuardSrc}\\s*&&|${positiveGuardSrc}\\s*\\|\\|)\\s*Object\\.defineProperty\\s*\\(`,
      "g"
    ),
    guardedExprHeadRe: new RegExp(
      `(?:${negatedGuardSrc}\\s*&&|${positiveGuardSrc}\\s*\\|\\|)\\s*`,
      "g"
    ),
    guardedIfBlockRe: new RegExp(
      `if\\s*\\(\\s*${negatedGuardSrc}\\s*\\)\\s*\\{`,
      "g"
    ),
    guardedIfSingleRe: new RegExp(
      `if\\s*\\(\\s*${negatedGuardSrc}\\s*\\)\\s*`,
      "g"
    ),
    directAssignRe: new RegExp(`(${targetAlternation})\\s*=(?!=)`, "g"),
    targetAssignStartRe: new RegExp(`^(${targetAlternation})\\s*=(?!=)\\s*`),
    detectPolyfillRe: new RegExp(
      `(?:${definePropertyClause}|(?:typeof\\s+|!)(${targetAlternation})(?![.(\\w$])|(${targetAlternation})\\s*=(?!=))`,
      "g"
    )
  };
  return cachedMatchers;
}
function getRegexPrecedingKeywords() {
  if (!cachedRegexPrecedingKeywords) {
    cachedRegexPrecedingKeywords = /* @__PURE__ */ new Set([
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
      "await"
    ]);
  }
  return cachedRegexPrecedingKeywords;
}
function byteLength(str) {
  if (!cachedEncoder) {
    cachedEncoder = new TextEncoder();
  }
  return cachedEncoder.encode(str).byteLength;
}
function extractTargetFromMatch(match) {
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
function isIdentChar(ch) {
  return ch !== void 0 && /[\w$]/.test(ch);
}
function isRegexStart(source, slashIdx) {
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(source[j] ?? "")) j -= 1;
  if (j < 0) return true;
  const prev = source[j] ?? "";
  if ("(,=:[!&|?{};~^+-*%<>".includes(prev)) return true;
  if (isIdentChar(prev)) {
    let start = j;
    while (start > 0 && isIdentChar(source[start - 1])) start -= 1;
    const word = source.slice(start, j + 1);
    return getRegexPrecedingKeywords().has(word);
  }
  return false;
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
function skipWhitespace(source, idx) {
  let i = idx;
  while (i < source.length && /\s/.test(source[i] ?? "")) i += 1;
  return i;
}
function matchFunctionLiteralEnd(source, startIdx) {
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
function matchPolyfillExprEnd(source, startIdx, allowUnparenthesizedAssign) {
  const idx = skipWhitespace(source, startIdx);
  const rest = source.slice(idx);
  const defProp = rest.match(/^Object\.defineProperty\s*\(/);
  if (defProp) {
    const openParen = idx + defProp[0].length - 1;
    const closeParen = findMatchingDelimiter(source, openParen, "(", ")");
    if (closeParen === -1) return null;
    return { endIdx: closeParen, isIife: false };
  }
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
  if (source[idx] === "(") {
    const closeParen = findMatchingDelimiter(source, idx, "(", ")");
    if (closeParen === -1) return null;
    const inner = source.slice(idx + 1, closeParen);
    const afterParen = skipWhitespace(source, closeParen + 1);
    if (source[afterParen] === "(") {
      const callClose = findMatchingDelimiter(source, afterParen, "(", ")");
      if (callClose !== -1 && isPolyfillBody(inner)) {
        return { endIdx: callClose, isIife: true };
      }
    }
    if (isPolyfillBody(inner)) {
      const looksLikeIife = /^\s*(?:!|void\s+)?(?:\(\s*)?(?:function\b|\([^)]*\)\s*=>)/.test(inner);
      return { endIdx: closeParen, isIife: looksLikeIife };
    }
    return null;
  }
  if (allowUnparenthesizedAssign) {
    const assignMatch = rest.match(getStripMatchers().targetAssignStartRe);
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
function isPolyfillBody(inner) {
  const { detectPolyfillRe } = getStripMatchers();
  detectPolyfillRe.lastIndex = 0;
  const detected = detectPolyfillRe.test(inner);
  detectPolyfillRe.lastIndex = 0;
  return detected;
}
function isSafeExpressionBoundary(source, nextIdx) {
  const idx = skipWhitespace(source, nextIdx);
  const ch = source[idx];
  return ch === void 0 || ch === ";" || ch === "," || ch === ")" || ch === "}" || ch === ":";
}
function needsEmptyBlockForIfRemoval(source, ifStartIdx) {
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
function stripEarlyReturnIifes(source) {
  let result = "";
  let lastIdx = 0;
  const matches = [];
  const { earlyReturnIifeRe } = getStripMatchers();
  for (const match of source.matchAll(earlyReturnIifeRe)) {
    const startIdx = match.index;
    if (startIdx === void 0 || startIdx < lastIdx) continue;
    const head = match[0];
    const braceOffset = head.indexOf("{");
    if (braceOffset === -1) continue;
    const openBrace = startIdx + braceOffset;
    const closeBrace = findMatchingDelimiter(source, openBrace, "{", "}");
    if (closeBrace === -1) continue;
    const startsWithParen = /^(?:!\s*)?\(/.test(head);
    let endIdx = closeBrace;
    if (startsWithParen) {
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
      bytes: byteLength(matchedSnippet)
    });
  }
  result += source.slice(lastIdx);
  return { code: result, matches };
}
function stripGuardedTernaries(source) {
  let code = source;
  const matches = [];
  const { negatedTernaryHeadRe, positiveTernaryHeadRe, ternaryNoopTailRe } = getStripMatchers();
  {
    let result = "";
    let lastIdx = 0;
    for (const match of code.matchAll(negatedTernaryHeadRe)) {
      const startIdx = match.index;
      if (startIdx === void 0 || startIdx < lastIdx) continue;
      const exprStart = startIdx + match[0].length;
      const expr = matchPolyfillExprEnd(code, exprStart, true);
      if (!expr) continue;
      const tail = code.slice(expr.endIdx + 1).match(ternaryNoopTailRe);
      if (!tail) continue;
      const endIdx = expr.endIdx + tail[0].length;
      const matchedSnippet = code.slice(startIdx, endIdx + 1);
      result += code.slice(lastIdx, startIdx) + "void 0";
      lastIdx = endIdx + 1;
      matches.push({
        target: extractTargetFromMatch(match),
        kind: "ternary",
        bytes: byteLength(matchedSnippet)
      });
    }
    result += code.slice(lastIdx);
    code = result;
  }
  {
    let result = "";
    let lastIdx = 0;
    for (const match of code.matchAll(positiveTernaryHeadRe)) {
      const startIdx = match.index;
      if (startIdx === void 0 || startIdx < lastIdx) continue;
      const exprStart = startIdx + match[0].length;
      const expr = matchPolyfillExprEnd(code, exprStart, true);
      if (!expr) continue;
      const matchedSnippet = code.slice(startIdx, expr.endIdx + 1);
      result += code.slice(lastIdx, startIdx) + "void 0";
      lastIdx = expr.endIdx + 1;
      matches.push({
        target: extractTargetFromMatch(match),
        kind: "ternary",
        bytes: byteLength(matchedSnippet)
      });
    }
    result += code.slice(lastIdx);
    code = result;
  }
  return { code, matches };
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
    const effectiveReplacement = kind === "ifBlock" && replacement === "" && needsEmptyBlockForIfRemoval(source, startIdx) ? "{}" : replacement;
    result += source.slice(lastIdx, startIdx) + effectiveReplacement;
    lastIdx = closeIdx + 1;
    matches.push({
      target: extractTargetFromMatch(match),
      kind,
      bytes: byteLength(matchedSnippet)
    });
  }
  result += source.slice(lastIdx);
  return { code: result, matches };
}
function stripGuardedExpressions(source) {
  let result = "";
  let lastIdx = 0;
  const matches = [];
  const { guardedExprHeadRe } = getStripMatchers();
  for (const match of source.matchAll(guardedExprHeadRe)) {
    const startIdx = match.index;
    if (startIdx === void 0 || startIdx < lastIdx) continue;
    const exprStart = startIdx + match[0].length;
    const expr = matchPolyfillExprEnd(source, exprStart, false);
    if (!expr) continue;
    const matchedSnippet = source.slice(startIdx, expr.endIdx + 1);
    result += source.slice(lastIdx, startIdx) + "void 0";
    lastIdx = expr.endIdx + 1;
    matches.push({
      target: extractTargetFromMatch(match),
      kind: expr.isIife ? "guardedIife" : "guardedAssign",
      bytes: byteLength(matchedSnippet)
    });
  }
  result += source.slice(lastIdx);
  return { code: result, matches };
}
function stripBracelessIfStatements(source) {
  let result = "";
  let lastIdx = 0;
  const matches = [];
  const { guardedIfSingleRe } = getStripMatchers();
  for (const match of source.matchAll(guardedIfSingleRe)) {
    const startIdx = match.index;
    if (startIdx === void 0 || startIdx < lastIdx) continue;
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
      bytes: byteLength(matchedSnippet)
    });
  }
  result += source.slice(lastIdx);
  return { code: result, matches };
}
function stripDirectAssignments(source) {
  let result = "";
  let lastIdx = 0;
  const matches = [];
  const { directAssignRe } = getStripMatchers();
  for (const match of source.matchAll(directAssignRe)) {
    const startIdx = match.index;
    if (startIdx === void 0 || startIdx < lastIdx) continue;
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
        bytes: byteLength(matchedSnippet)
      });
    } else {
      const matchedSnippet = match[0];
      result += source.slice(lastIdx, startIdx) + "void 0 && ";
      lastIdx = startIdx + matchedSnippet.length;
      matches.push({
        target,
        kind: "directAssign",
        bytes: byteLength(matchedSnippet)
      });
    }
  }
  result += source.slice(lastIdx);
  return { code: result, matches };
}
function findRemainingPolyfills(source) {
  const { detectPolyfillRe } = getStripMatchers();
  const found = /* @__PURE__ */ new Set();
  for (const match of source.matchAll(detectPolyfillRe)) {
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
  const { guardedDefinePropertyRe, guardedIfBlockRe } = getStripMatchers();
  const earlyIife = stripEarlyReturnIifes(code);
  code = earlyIife.code;
  matches.push(...earlyIife.matches);
  const ternaries = stripGuardedTernaries(code);
  code = ternaries.code;
  matches.push(...ternaries.matches);
  const defProp = stripBalancedPattern(
    code,
    guardedDefinePropertyRe,
    "(",
    ")",
    "void 0",
    "defineProperty"
  );
  code = defProp.code;
  matches.push(...defProp.matches);
  const guardedExprs = stripGuardedExpressions(code);
  code = guardedExprs.code;
  matches.push(...guardedExprs.matches);
  const ifBlock = stripBalancedPattern(
    code,
    guardedIfBlockRe,
    "{",
    "}",
    "",
    "ifBlock"
  );
  code = ifBlock.code;
  matches.push(...ifBlock.matches);
  const ifSingle = stripBracelessIfStatements(code);
  code = ifSingle.code;
  matches.push(...ifSingle.matches);
  const directAssign = stripDirectAssignments(code);
  code = directAssign.code;
  matches.push(...directAssign.matches);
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
