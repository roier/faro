import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  DEFAULT_BEACON_URL,
  LEGACY_TARGETS,
  auditBeacon,
  findRemainingPolyfills,
  stripCloudflareBeacon,
} from "../dist/strip.mjs";
import {
  checkCspCompatibility,
  checkMetricsHeaders,
  extractMetaCsp,
  inspectBeaconHtml,
} from "../dist/verify.mjs";
import faroAstro, {
  buildBeaconLoaderSnippet,
  createBeaconAttributes,
  refreshMetricsScript,
} from "../dist/astro.mjs";
import {
  METRICS_RESPONSE_HEADERS,
  createBeaconScriptAttributes,
  extractBeaconHostname,
  getHydrogenBeaconProps,
  isProductionBeaconHost,
  resolveHydrogenBeaconToken,
  resolveRequestBeaconHost,
} from "../dist/hydrogen.mjs";
import faroVite, {
  VITE_METRICS_RESPONSE_HEADERS,
  buildViteBeaconLoaderSnippet,
  createViteBeaconAttributes,
  createViteBeaconTags,
  prepareViteBeacon,
} from "../dist/vite.mjs";
import faroNuxt, {
  NUXT_METRICS_RESPONSE_HEADERS,
  buildNuxtBeaconLoaderSnippet,
  createNitroMetricsHandler,
  createNuxtBeaconAttributes,
  createNuxtHeadScript,
  extractNuxtBeaconHostname,
  getNuxtBeaconHeadScript,
  isProductionNuxtBeaconHost,
  resolveNitroRequestHost,
} from "../dist/nuxt.mjs";
import {
  NEXT_METRICS_RESPONSE_HEADERS,
  buildNextBeaconLoaderSnippet,
  createNextBeaconAttributes,
  createNextCspHeader,
  createNextMetricsHandler,
  createNextMetricsHeaderEntry,
  extractNextBeaconHostname,
  getNextBeaconProps,
  isProductionNextBeaconHost,
  resolveNextBeaconToken,
  resolveNextRequestHost,
  withFaroNextHeaders,
} from "../dist/next.mjs";
import {
  SUPPORTED_INIT_FRAMEWORKS,
  applyInitPlan,
  buildHeadersSnippet,
  detectProjectFramework,
  formatInitPlan,
  generateInitPlan,
  isSupportedInitFramework,
} from "../dist/init.mjs";
import {
  FARO_BUNDLE_BUDGETS,
  FARO_TREESHAKE_CASES,
  checkBundleBudgets,
  checkTreeShaking,
  formatBudgetGateReport,
  measureArtifactSizes,
  runBudgetGate,
} from "../dist/budget.mjs";
import worker from "../worker/index.js";

const execFileAsync = promisify(execFile);

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const binPath = path.join(rootDir, "bin/faro.mjs");

const ALLOWED_PATTERN_KINDS = new Set([
  "defineProperty",
  "ifBlock",
  "ternary",
  "guardedIife",
  "guardedAssign",
  "directAssign",
]);

/**
 * Validates JavaScript syntax via `node --check` using a temporary file.
 * @param {string} code
 * @param {string} label
 */
async function assertValidJsSyntax(code, label) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-syntax-"));
  const filePath = path.join(tmpDir, `${label}.js`);
  try {
    await fs.writeFile(filePath, code, "utf8");
    execFileSync(process.execPath, ["--check", filePath], { stdio: "pipe" });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

// Realistic fallback fixture modeled on live Cloudflare beacon.min.js
const FALLBACK_FIXTURE = `!(function(){
  function send(d){var o=new XMLHttpRequest;o.open("POST","https://cloudflareinsights.com/cdn-cgi/rum",!0);o.send(d)}
  "function"!=typeof Array.prototype.findLast&&Object.defineProperty(Array.prototype,"findLast",{value:function(t,e){for(let n=this.length-1;n>=0;n--)if(t.call(e,this[n],n,this))return this[n]},writable:!0,configurable:!0,enumerable:!1}),
  "function"!=typeof Array.prototype.findLastIndex&&Object.defineProperty(Array.prototype,"findLastIndex",{value:function(t,e){for(let n=this.length-1;n>=0;n--)if(t.call(e,this[n],n,this))return n;return -1},writable:!0,configurable:!0,enumerable:!1}),
  "function"!=typeof Array.prototype.at&&Object.defineProperty(Array.prototype,"at",{value:function(t){const e=Math.trunc(t)||0,n=e>=0?e:this.length+e;if(!(n<0||n>=this.length))return this[n]},writable:!0,configurable:!0,enumerable:!1}),
  "function"!=typeof Array.prototype.includes&&Object.defineProperty(Array.prototype,"includes",{value:function(t,e=0){let n=Math.trunc(e)||0;for(n<0&&(n=Math.max(this.length+n,0));n<this.length;n++){const r=this[n];if(r===t||r!=r&&t!=t)return!0}return!1},writable:!0,configurable:!0,enumerable:!1}),
  "function"!=typeof Object.hasOwn&&Object.defineProperty(Object,"hasOwn",{value:function(o,k){return Object.prototype.hasOwnProperty.call(o,k)},writable:!0,configurable:!0,enumerable:!1});
  if(!Array.prototype.flat){Array.prototype.flat=function(){return this}}
  window.__cfBeacon={send:send};
})();`;

/**
 * Snapshot fixtures covering historical Cloudflare beacon versions, ES2022-ES2024
 * guarded helpers, and tricky minified ternary/IIFE/comma-expression shapes.
 * @type {ReadonlyArray<{
 *   name: string;
 *   source: string;
 *   expectedTargets: ReadonlyArray<string>;
 *   expectedKinds: ReadonlyArray<string>;
 *   endpoint?: string;
 * }>}
 */
const REGRESSION_FIXTURES = [
  {
    name: "historical-beacon-2023-escaped-rum",
    source: `!function(){
      var u="https:\\/\\/cloudflareinsights.com\\/cdn-cgi\\/rum";
      if(!Array.prototype.includes){Array.prototype.includes=function(t,e){return this.indexOf(t,e)!==-1}}
      if(typeof Object.hasOwn!=="function"){Object.defineProperty(Object,"hasOwn",{value:function(o,k){return Object.prototype.hasOwnProperty.call(o,k)}})}
      if(!Array.prototype.flat){Array.prototype.flat=function(){return this.reduce(function(a,b){return a.concat(b)},[])}}
      return u;
    }();`,
    expectedTargets: [
      "Array.prototype.includes",
      "Object.hasOwn",
      "Array.prototype.flat",
    ],
    expectedKinds: ["ifBlock"],
  },
  {
    name: "es2022-es2024-guarded-helpers-with-regex-literal",
    source: `!(function(){
      var rum="https://cloudflareinsights.com/cdn-cgi/rum";
      "function"!=typeof Array.prototype.at&&Object.defineProperty(Array.prototype,"at",{value:function(i){var k=Math.trunc(i)||0;return k<0&&(k+=this.length),k<0||k>=this.length?void 0:this[k]}}),
      "function"!=typeof Array.prototype.findLast&&Object.defineProperty(Array.prototype,"findLast",{value:function(fn){for(var i=this.length-1;i>=0;i--)if(fn(this[i],i,this))return this[i]}}),
      "function"!=typeof Array.prototype.findLastIndex&&Object.defineProperty(Array.prototype,"findLastIndex",{value:function(fn){for(var i=this.length-1;i>=0;i--)if(fn(this[i],i,this))return i;return -1}}),
      "function"!=typeof Array.prototype.includes&&Object.defineProperty(Array.prototype,"includes",{value:function(x){return this.indexOf(x)>=0}}),
      "function"!=typeof Array.prototype.toReversed&&Object.defineProperty(Array.prototype,"toReversed",{value:function(){return this.slice().reverse()}}),
      "function"!=typeof Array.prototype.toSorted&&Object.defineProperty(Array.prototype,"toSorted",{value:function(cmp){return this.slice().sort(cmp)}}),
      "function"!=typeof Object.hasOwn&&Object.defineProperty(Object,"hasOwn",{value:function(o,k){return Object.prototype.hasOwnProperty.call(o,k)}}),
      "function"!=typeof String.prototype.replaceAll&&Object.defineProperty(String.prototype,"replaceAll",{value:function(s,r){var esc=s.replace(/[.*+?^$\{}()|[\\]\\\\]/g,"\\\\$&").replace(/'/g,"\\'");return this.replace(new RegExp(esc,"g"),r)}});
      return rum;
    })();`,
    expectedTargets: [
      "Array.prototype.at",
      "Array.prototype.findLast",
      "Array.prototype.findLastIndex",
      "Array.prototype.includes",
      "Array.prototype.toReversed",
      "Array.prototype.toSorted",
      "Object.hasOwn",
      "String.prototype.replaceAll",
    ],
    expectedKinds: ["defineProperty"],
  },
  {
    name: "minified-ternaries-and-comma-expressions",
    source: `!(function(){
      var u="https://cloudflareinsights.com/cdn-cgi/rum",ok=1;
      "function"!=typeof Array.prototype.toReversed?Object.defineProperty(Array.prototype,"toReversed",{value:function(){return this.slice().reverse()}}):void 0,
      "function"==typeof Array.prototype.toSorted?void 0:Object.defineProperty(Array.prototype,"toSorted",{value:function(c){return this.slice().sort(c)}}),
      !Object.hasOwn?(Object.hasOwn=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)}):0,
      String.prototype.replaceAll?void 0:String.prototype.replaceAll=function(a,b){return this.split(a).join(b)},
      ok&&u;
    })();`,
    expectedTargets: [
      "Array.prototype.toReversed",
      "Array.prototype.toSorted",
      "Object.hasOwn",
      "String.prototype.replaceAll",
    ],
    expectedKinds: ["ternary"],
  },
  {
    name: "early-return-and-guarded-iifes",
    source: `!(function(){
      var u="https://cloudflareinsights.com/cdn-cgi/rum";
      (function(){if("function"==typeof Array.prototype.at)return;Object.defineProperty(Array.prototype,"at",{value:function(n){return this[n<0?this.length+n:n]}})})(),
      (()=>{if(Array.prototype.toSorted)return;Array.prototype.toSorted=function(c){return this.slice().sort(c)}})(),
      !function(){if("replaceAll"in String.prototype)return;Object.defineProperty(String.prototype,"replaceAll",{value:function(a,b){return this.split(a).join(b)}})}(),
      void 0===Object.hasOwn&&(()=>{Object.defineProperty(Object,"hasOwn",{value:(o,k)=>Object.prototype.hasOwnProperty.call(o,k)})})(),
      "toReversed"in Array.prototype||Object.defineProperty(Array.prototype,"toReversed",{value:function(){return this.slice().reverse()}}),
      Array.prototype.findLastIndex||(Array.prototype.findLastIndex=function(fn){for(var i=this.length-1;i>=0;i--)if(fn(this[i]))return i;return -1});
      return u;
    })();`,
    expectedTargets: [
      "Array.prototype.at",
      "Array.prototype.toSorted",
      "String.prototype.replaceAll",
      "Object.hasOwn",
      "Array.prototype.toReversed",
      "Array.prototype.findLastIndex",
    ],
    expectedKinds: ["guardedIife", "defineProperty", "guardedAssign"],
  },
  {
    name: "braceless-if-else-and-bound-direct-assign",
    source: `!(function(){
      var u="https://cloudflareinsights.com/cdn-cgi/rum";
      if(!Array.prototype.toSorted)Object.defineProperty(Array.prototype,"toSorted",{value:function(c){return this.slice().sort(c)}});
      if("function"!=typeof String.prototype.replaceAll)String.prototype.replaceAll=function(a,b){return this.split(a).join(b)};
      if(u.length>0){u=u}else if(!Array.prototype.flat){Array.prototype.flat=function(){return this}}
      Array.prototype.toSpliced=function(){return this.slice()}.bind(null);
      return u;
    })();`,
    expectedTargets: [
      "Array.prototype.toSorted",
      "String.prototype.replaceAll",
      "Array.prototype.flat",
      "Array.prototype.toSpliced",
    ],
    expectedKinds: ["ifBlock", "directAssign"],
  },
];

async function loadBeaconSource() {
  try {
    const res = await fetch(DEFAULT_BEACON_URL, {
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "faro-test/1.2.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return { source: text, isLive: true };
  } catch {
    return { source: FALLBACK_FIXTURE, isLive: false };
  }
}

describe("Faro core engine (live Cloudflare beacon.min.js)", () => {
  it("strips legacy polyfills, rewrites RUM endpoint, passes node --check, and reduces bytes", async () => {
    const { source, isLive } = await loadBeaconSource();
    const beforeAudit = auditBeacon(source);
    assert.ok(
      beforeAudit.remainingPolyfills.length > 0,
      "Expected raw beacon to contain legacy polyfills",
    );
    assert.equal(beforeAudit.hasEndpoint, false);

    const stripped = stripCloudflareBeacon(source);
    assert.equal(
      stripped.remainingPolyfills.length,
      0,
      `Unexpected remaining polyfills: ${stripped.remainingPolyfills.join(", ")}`,
    );
    assert.equal(stripped.hasEndpoint, true);
    assert.ok(stripped.code.includes("/cdn-cgi/rum"));
    assert.ok(!stripped.code.includes("cloudflareinsights.com/cdn-cgi/rum"));
    assert.ok(
      stripped.savedBytes > 500,
      `Expected meaningful byte reduction, got ${stripped.savedBytes} B`,
    );
    assert.equal(stripped.matches.length, stripped.strippedCount);
    for (const match of stripped.matches) {
      assert.equal(typeof match.target, "string");
      assert.ok(match.bytes > 0, `Expected positive byte length for ${match.target}`);
      assert.ok(ALLOWED_PATTERN_KINDS.has(match.kind));
    }

    const afterAudit = auditBeacon(stripped.code);
    assert.deepEqual(afterAudit.remainingPolyfills, []);
    assert.equal(afterAudit.hasEndpoint, true);
    assert.equal(afterAudit.savedBytes, 0);

    await assertValidJsSyntax(stripped.code, "live-metrics");

    console.log(
      `[faro test] verified ${isLive ? "LIVE" : "FIXTURE"} beacon: ` +
        `${stripped.originalBytes} B -> ${stripped.strippedBytes} B ` +
        `(saved ${stripped.savedBytes} B, stripped ${stripped.strippedCount} polyfills)`,
    );
  });

  it("handles balanced if-block polyfills, Object.hasOwn, findLastIndex, and custom endpoints", () => {
    const result = stripCloudflareBeacon(FALLBACK_FIXTURE, {
      endpoint: "/analytics/rum",
    });
    assert.equal(result.remainingPolyfills.length, 0);
    assert.equal(result.hasEndpoint, true);
    assert.ok(result.code.includes("/analytics/rum"));
    assert.ok(result.strippedCount >= 6);
    new Function(result.code);
  });
});

describe("Faro expanded polyfill coverage & snapshot regression fixtures", () => {
  it("exports expanded ES2022-ES2024 targets in LEGACY_TARGETS", () => {
    for (const target of [
      "Array.prototype.at",
      "Array.prototype.findLast",
      "Array.prototype.findLastIndex",
      "Array.prototype.includes",
      "Array.prototype.toReversed",
      "Array.prototype.toSorted",
      "Array.prototype.toSpliced",
      "Object.hasOwn",
      "Object.fromEntries",
      "String.prototype.replaceAll",
    ]) {
      assert.ok(
        LEGACY_TARGETS.includes(target),
        `Expected LEGACY_TARGETS to include ${target}`,
      );
    }
  });

  for (const fixture of REGRESSION_FIXTURES) {
    it(`strips fixture "${fixture.name}" cleanly and passes node --check`, async () => {
      const before = auditBeacon(fixture.source);
      assert.ok(
        before.remainingPolyfills.length > 0,
        `Fixture "${fixture.name}" should have polyfills before stripping`,
      );

      const stripped = stripCloudflareBeacon(fixture.source, {
        endpoint: fixture.endpoint,
      });

      assert.deepEqual(
        stripped.remainingPolyfills,
        [],
        `Remaining polyfills in "${fixture.name}": ${stripped.remainingPolyfills.join(", ")}`,
      );
      assert.equal(stripped.hasEndpoint, true);
      assert.ok(stripped.savedBytes > 0);
      assert.equal(stripped.matches.length, stripped.strippedCount);

      for (const expectedTarget of fixture.expectedTargets) {
        assert.ok(
          stripped.strippedPolyfills.includes(expectedTarget),
          `Fixture "${fixture.name}" expected stripped target "${expectedTarget}", got [${stripped.strippedPolyfills.join(", ")}]`,
        );
      }

      const observedKinds = new Set(stripped.matches.map((m) => m.kind));
      for (const expectedKind of fixture.expectedKinds) {
        assert.ok(
          observedKinds.has(expectedKind),
          `Fixture "${fixture.name}" expected pattern kind "${expectedKind}", got [${Array.from(observedKinds).join(", ")}]`,
        );
      }

      // Verify both static JS parsing via `node --check` and runtime execution
      await assertValidJsSyntax(stripped.code, fixture.name);
      new Function(stripped.code)();

      // Verify idempotency on second pass
      const secondPass = stripCloudflareBeacon(stripped.code);
      assert.equal(secondPass.strippedCount, 0);
      assert.equal(secondPass.savedBytes, 0);
      assert.deepEqual(secondPass.remainingPolyfills, []);
    });
  }

  it("never false-positives on legitimate modern ES call sites", async () => {
    const cleanModernBeacon = `!(function(){
      var endpoint="/cdn-cgi/rum";
      var obj={a:1},arr=[3,1,2],text="a-b-c";
      if(!Object.hasOwn(obj,"b")){obj.b=2}
      var hasA=Object.hasOwn?Object.hasOwn(obj,"a"):false;
      var last=arr.at(-1);
      var sorted=arr.toSorted();
      var reversed=arr.toReversed();
      var replaced=text.replaceAll("-","_");
      return [endpoint,hasA,last,sorted,reversed,replaced];
    })();`;

    assert.deepEqual(findRemainingPolyfills(cleanModernBeacon), []);
    const stripped = stripCloudflareBeacon(cleanModernBeacon);
    assert.equal(stripped.strippedCount, 0);
    assert.equal(stripped.savedBytes, 0);
    assert.deepEqual(stripped.remainingPolyfills, []);
    assert.equal(stripped.code, cleanModernBeacon);
    await assertValidJsSyntax(stripped.code, "clean-modern");
    new Function(stripped.code)();
  });
});

describe("Faro Cloudflare Worker", () => {
  it("intercepts GET /metrics.js, strips beacon, and returns proper cache headers", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url) === DEFAULT_BEACON_URL) {
        assert.equal(init?.cf?.cacheTtl, 86400);
        return new Response(FALLBACK_FIXTURE, {
          status: 200,
          headers: { "Content-Type": "application/javascript" },
        });
      }
      return new Response("origin-passthrough", { status: 200 });
    };

    try {
      const res = await worker.fetch(new Request("https://example.com/metrics.js"));
      assert.equal(res.status, 200);
      assert.equal(
        res.headers.get("Content-Type"),
        "application/javascript; charset=utf-8",
      );
      assert.equal(
        res.headers.get("Cache-Control"),
        "public, max-age=86400, s-maxage=86400",
      );
      const body = await res.text();
      const audit = auditBeacon(body);
      assert.deepEqual(audit.remainingPolyfills, []);
      assert.equal(audit.hasEndpoint, true);

      // Non-matching route passes through
      const other = await worker.fetch(new Request("https://example.com/about"));
      assert.equal(await other.text(), "origin-passthrough");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("Faro CLI (bin/faro.mjs)", () => {
  it("runs --input, --out, --json, and --verify end-to-end", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-cli-"));
    const inFile = path.join(tmpDir, "raw-beacon.js");
    const outFile = path.join(tmpDir, "public/metrics.js");
    try {
      await fs.writeFile(inFile, FALLBACK_FIXTURE, "utf8");

      const genOut = execFileSync(
        process.execPath,
        [binPath, "--input", inFile, "--out", outFile, "--json"],
        { encoding: "utf8" },
      );
      const genReport = JSON.parse(genOut);
      assert.equal(genReport.remainingPolyfills.length, 0);
      assert.equal(genReport.hasEndpoint, true);
      assert.ok(genReport.savedBytes > 500);

      const verifyOut = execFileSync(
        process.execPath,
        [binPath, "--verify", outFile, "--json"],
        { encoding: "utf8" },
      );
      const verifyReport = JSON.parse(verifyOut);
      assert.equal(verifyReport.ok, true);
      assert.equal(verifyReport.syntaxValid, true);
      assert.deepEqual(verifyReport.remainingPolyfills, []);

      // Help flag exits 0
      const helpOut = execFileSync(process.execPath, [binPath, "--help"], {
        encoding: "utf8",
      });
      assert.ok(helpOut.includes("npx github:roier/faro"));
      assert.ok(helpOut.includes("--verify-rum"));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Faro GitHub Action (action.yml) & CI workflow", () => {
  it("defines valid composite action.yml inputs, outputs, and CLI --json contract", async () => {
    const actionYml = await fs.readFile(path.join(rootDir, "action.yml"), "utf8");

    assert.match(actionYml, /using:\s*["']?composite["']?/);

    for (const inputName of [
      "out",
      "endpoint",
      "source",
      "verify-url",
      "verify-rum",
      "node-version",
    ]) {
      assert.match(
        actionYml,
        new RegExp(`^  ${inputName}:$`, "m"),
        `action.yml missing input "${inputName}"`,
      );
    }

    for (const outputName of [
      "saved-bytes",
      "stripped-count",
      "out-path",
      "remaining-polyfills",
    ]) {
      assert.match(
        actionYml,
        new RegExp(`^  ${outputName}:$`, "m"),
        `action.yml missing output "${outputName}"`,
      );
      assert.ok(
        actionYml.includes(`steps.faro-build.outputs.${outputName}`),
        `action.yml output "${outputName}" must wire to steps.faro-build.outputs.${outputName}`,
      );
    }

    // Verify CLI --json emits every field consumed by action.yml
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-action-"));
    const inFile = path.join(tmpDir, "beacon.js");
    const outFile = path.join(tmpDir, "dist/metrics.js");
    try {
      await fs.writeFile(inFile, FALLBACK_FIXTURE, "utf8");
      const rawJson = execFileSync(
        process.execPath,
        [binPath, "--input", inFile, "--out", outFile, "--json"],
        { encoding: "utf8" },
      );
      const summary = JSON.parse(rawJson);
      assert.equal(typeof summary.savedBytes, "number");
      assert.ok(summary.savedBytes > 0);
      assert.equal(typeof summary.strippedCount, "number");
      assert.ok(summary.strippedCount >= 6);
      assert.equal(summary.out, outFile);
      assert.ok(Array.isArray(summary.remainingPolyfills));
      assert.equal(summary.remainingPolyfills.length, 0);
      assert.equal(typeof summary.strippedBytes, "number");
      assert.equal(summary.hasEndpoint, true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("includes CI workflow with Node 20/22 matrix and daily upstream drift check", async () => {
    const ciYml = await fs.readFile(
      path.join(rootDir, ".github/workflows/ci.yml"),
      "utf8",
    );
    assert.ok(ciYml.includes("node-version: [20, 22]"));
    assert.ok(ciYml.includes("0 14 * * *"));
    assert.ok(ciYml.includes("workflow_dispatch"));
    assert.ok(ciYml.includes("npm run typecheck && npm run build && npm test"));
    assert.ok(ciYml.includes("node bin/faro.mjs --out /tmp/metrics.js --json"));
    assert.ok(ciYml.includes("node --check /tmp/metrics.js"));
    assert.ok(ciYml.includes("remainingPolyfills"));
  });
});

describe("Faro RUM, header, and CSP verification", () => {
  it("evaluates CSP compatibility across directives, strict-dynamic nonces, and meta tags", () => {
    assert.deepEqual(
      checkCspCompatibility(null, { origin: "https://example.com" }),
      {
        present: false,
        compatible: true,
        scriptAllowed: true,
        connectAllowed: true,
        issues: [],
        warnings: [],
      },
    );

    const okCsp = checkCspCompatibility(
      "default-src 'none'; script-src 'self'; connect-src 'self'",
      { origin: "https://example.com" },
    );
    assert.equal(okCsp.present, true);
    assert.equal(okCsp.compatible, true);

    const blockedConnect = checkCspCompatibility(
      "default-src 'self'; connect-src https://api.other.com",
      { origin: "https://example.com" },
    );
    assert.equal(blockedConnect.compatible, false);
    assert.equal(blockedConnect.scriptAllowed, true);
    assert.equal(blockedConnect.connectAllowed, false);

    const strictWithoutNonce = checkCspCompatibility(
      "script-src 'strict-dynamic' 'nonce-abc123'; connect-src 'self'",
      { origin: "https://example.com", hasScriptNonce: false },
    );
    assert.equal(strictWithoutNonce.compatible, false);

    const strictWithNonce = checkCspCompatibility(
      "script-src 'strict-dynamic' 'nonce-abc123'; connect-src 'self'",
      { origin: "https://example.com", hasScriptNonce: true },
    );
    assert.equal(strictWithNonce.compatible, true);

    const metaPolicies = extractMetaCsp(
      `<head><meta content="default-src 'self'; connect-src https://example.com" http-equiv="Content-Security-Policy"></head>`,
    );
    assert.equal(metaPolicies.length, 1);
    assert.equal(
      checkCspCompatibility(metaPolicies, { origin: "https://example.com" }).compatible,
      true,
    );
  });

  it("validates Content-Type, Cache-Control, and X-Content-Type-Options headers", () => {
    const good = checkMetricsHeaders({
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "X-Content-Type-Options": "nosniff",
    });
    assert.equal(good.ok, true);
    assert.equal(good.maxAge, 86400);
    assert.equal(good.sMaxAge, 86400);
    assert.deepEqual(good.warnings, []);

    const bad = checkMetricsHeaders({
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.contentTypeOk, false);
    assert.equal(bad.cacheControlOk, false);
    assert.equal(bad.warnings.length, 1);
  });

  it("inspects HTML for /metrics.js, nonce attributes, and legacy Edge beacon", () => {
    const clean = inspectBeaconHtml(
      `<!doctype html><html><head><!-- <script src="https://static.cloudflareinsights.com/beacon.min.js"></script> --><script defer nonce="n1" src="/metrics.js"></script></head></html>`,
    );
    assert.equal(clean.hasFirstPartyMetrics, true);
    assert.equal(clean.hasScriptNonce, true);
    assert.equal(clean.hasEdgeBeacon, false);
  });

  it("runs --verify-rum end-to-end against a live HTTP server (PASS and FAIL cases)", async () => {
    const strippedBeacon = stripCloudflareBeacon(FALLBACK_FIXTURE).code;
    let mode = "pass";
    let sawMobileUa = false;
    let sawRumHeaders = false;

    const server = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url, "http://127.0.0.1");

      if (req.method === "GET" && reqUrl.pathname === "/") {
        sawMobileUa = /Chrome\/.*Mobile/.test(req.headers["user-agent"] || "");
        if (mode === "pass") {
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self'; connect-src 'self'",
          });
          res.end(
            `<!doctype html><html><head><script defer src="/metrics.js" data-cf-beacon='{"token":"t"}'></script></head><body>ok</body></html>`,
          );
        } else {
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": "default-src 'self'; connect-src https://blocked.invalid",
          });
          res.end(
            `<!doctype html><html><head><script defer src="/metrics.js"></script></head><body>fail</body></html>`,
          );
        }
        return;
      }

      if (req.method === "GET" && reqUrl.pathname === "/metrics.js") {
        if (mode === "pass") {
          res.writeHead(200, {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=86400, s-maxage=86400",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(strippedBeacon);
        } else {
          res.writeHead(200, {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store",
          });
          res.end(strippedBeacon);
        }
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/cdn-cgi/rum") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const rawBody = Buffer.concat(chunks).toString("utf8");
        sawRumHeaders =
          Boolean(req.headers.origin) &&
          Boolean(req.headers.referer) &&
          req.headers["content-type"] === "application/json" &&
          rawBody === "{}";
        res.writeHead(mode === "pass" ? 204 : 403);
        res.end();
        return;
      }

      res.writeHead(404);
      res.end("not found");
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const { stdout: passOut } = await execFileAsync(
        process.execPath,
        [binPath, "--verify-rum", baseUrl, "--json"],
        { encoding: "utf8" },
      );
      const passReport = JSON.parse(passOut);
      assert.equal(passReport.ok, true);
      assert.equal(passReport.mode, "rum");
      assert.equal(passReport.html.ok, true);
      assert.equal(passReport.html.csp.compatible, true);
      assert.equal(passReport.script.ok, true);
      assert.equal(passReport.script.headers.ok, true);
      assert.equal(passReport.rum.ok, true);
      assert.equal(passReport.rum.status, 204);
      assert.equal(sawMobileUa, true);
      assert.equal(sawRumHeaders, true);

      mode = "fail";
      let failExitCode = 0;
      let failOut = "";
      try {
        await execFileAsync(
          process.execPath,
          [binPath, "--verify-rum", baseUrl, "--json"],
          { encoding: "utf8" },
        );
      } catch (err) {
        failExitCode = err.code;
        failOut = err.stdout;
      }
      assert.equal(failExitCode, 1);
      const failReport = JSON.parse(failOut);
      assert.equal(failReport.ok, false);
      assert.equal(failReport.html.csp.compatible, false);
      assert.equal(failReport.script.headers.cacheControlOk, false);
      assert.equal(failReport.rum.ok, false);
      assert.equal(failReport.rum.status, 403);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe("Faro Astro integration (@roier/faro/astro)", () => {
  it("refreshes public/metrics.js on astro:build:start and injects optional head-inline loader", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-astro-"));
    try {
      const publicDir = new URL("./public/", `file://${tmpDir}/`);
      const injected = [];
      const infoLogs = [];
      let capturedResult = null;

      const integration = faroAstro({
        endpoint: "/cdn-cgi/rum",
        fetchImpl: async () =>
          new Response(FALLBACK_FIXTURE, {
            status: 200,
            headers: { "Content-Type": "application/javascript" },
          }),
        injectBeacon: {
          token: "tok_astro_123",
          excludeHosts: ["preview.example.com"],
        },
        onResult: (result) => {
          capturedResult = result;
        },
      });

      assert.equal(integration.name, "@roier/faro/astro");

      const logger = {
        info: (msg) => infoLogs.push(msg),
        warn: () => {},
        error: () => {},
      };

      await integration.hooks["astro:config:setup"]({
        config: {
          root: new URL(`file://${tmpDir}/`),
          publicDir,
        },
        command: "build",
        injectScript: (stage, content) => injected.push({ stage, content }),
        logger,
      });

      assert.equal(injected.length, 1);
      assert.equal(injected[0].stage, "head-inline");
      assert.match(injected[0].content, /tok_astro_123/);
      assert.match(injected[0].content, /\/metrics\.js/);
      assert.match(injected[0].content, /preview\\\.example\\\.com/);
      await assertValidJsSyntax(injected[0].content, "astro-head-inline");

      await integration.hooks["astro:build:start"]({ logger });

      const outPath = path.join(tmpDir, "public", "metrics.js");
      const written = await fs.readFile(outPath, "utf8");
      await assertValidJsSyntax(written, "astro-metrics");

      const audit = auditBeacon(written);
      assert.deepEqual(audit.remainingPolyfills, []);
      assert.equal(audit.hasEndpoint, true);
      assert.ok(capturedResult);
      assert.equal(capturedResult.fromCacheFallback, false);
      assert.ok(capturedResult.strip.savedBytes > 0);
      assert.equal(infoLogs.length, 1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("falls back to existing metrics.js on network error when fallbackOnNetworkError is true", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-astro-fallback-"));
    try {
      const outPath = path.join(tmpDir, "public", "metrics.js");
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, "/* cached metrics.js */", "utf8");

      const warnings = [];
      const res = await refreshMetricsScript({
        outPath,
        fetchImpl: async () => {
          throw new Error("offline");
        },
        fallbackOnNetworkError: true,
        logger: {
          info: () => {},
          warn: (msg) => warnings.push(msg),
          error: () => {},
        },
      });

      assert.equal(res.fromCacheFallback, true);
      assert.equal(res.strip, null);
      assert.equal(warnings.length, 1);
      assert.equal(await fs.readFile(outPath, "utf8"), "/* cached metrics.js */");

      await assert.rejects(
        () =>
          refreshMetricsScript({
            outPath: path.join(tmpDir, "public", "missing.js"),
            fetchImpl: async () => {
              throw new Error("offline");
            },
            fallbackOnNetworkError: true,
          }),
        /offline/,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("builds strict-CSP script attributes and escapes inline snippet safely", async () => {
    const attrs = createBeaconAttributes({
      token: "  abc_123  ",
      endpoint: "/cdn-cgi/rum",
      scriptSrc: "metrics.js",
    });

    assert.equal(attrs.defer, true);
    assert.equal(attrs.src, "/metrics.js");
    assert.deepEqual(JSON.parse(attrs["data-cf-beacon"]), {
      token: "abc_123",
      send: { to: "/cdn-cgi/rum" },
    });

    assert.throws(() => createBeaconAttributes({ token: "   " }), /non-empty/);

    const snippet = buildBeaconLoaderSnippet({ token: "tok</script>" });
    assert.equal(snippet.includes("</script>"), false);
    await assertValidJsSyntax(snippet, "astro-escaped-snippet");
  });

  it("documents Astro integration cleanly in guides/astro.md", async () => {
    const guide = await fs.readFile(path.join(rootDir, "guides/astro.md"), "utf8");
    assert.match(guide, /@roier\/faro\/astro/);
    assert.match(guide, /is:inline/);
    assert.match(guide, /public\/_headers/);
    assert.match(guide, /https:\/\/lab\.roier\.systems\/faro/);
    assert.match(guide, /https:\/\/blog\.roier\.systems\/faro-fixing-cloudflare-legacy-javascript/);
  });
});

describe("Faro Shopify Hydrogen integration (@roier/faro/hydrogen)", () => {
  it("normalizes hostnames, forwarded headers, ports, IPv6, and URLs", () => {
    assert.equal(extractBeaconHostname("Shop.Example.COM:8443"), "shop.example.com");
    assert.equal(extractBeaconHostname("www.example.com, proxy.internal"), "www.example.com");
    assert.equal(extractBeaconHostname("https://store.example.com./cart"), "store.example.com");
    assert.equal(extractBeaconHostname("[::1]:3000"), "::1");
    assert.equal(extractBeaconHostname("   "), "");
    assert.equal(extractBeaconHostname(null), "");

    const forwardedReq = {
      headers: new Headers({
        "x-forwarded-host": "cdn.example.com, 10.0.0.5",
        host: "localhost:3000",
      }),
      url: "http://127.0.0.1:3000/products/mug",
    };
    assert.equal(resolveRequestBeaconHost(forwardedReq), "cdn.example.com");

    const urlFallbackReq = {
      headers: new Headers(),
      url: "https://shop.example.com/collections/all",
    };
    assert.equal(resolveRequestBeaconHost(urlFallbackReq), "shop.example.com");
  });

  it("blocks non-production hosts and enforces allowedHosts / excludeHosts", () => {
    for (const nonProd of [
      "localhost:3000",
      "127.0.0.1:8080",
      "::1",
      "store.local",
      "store.test",
      "preview-123.myshopify.dev",
      "branch.o2.myshopify.dev",
      "preview-abc.pages.dev",
      "store.workers.dev",
      "store.run.app",
      "staging.example.com",
      "preview.example.com",
    ]) {
      assert.equal(isProductionBeaconHost(nonProd), false, `expected ${nonProd} to be non-prod`);
    }

    assert.equal(isProductionBeaconHost("shop.example.com"), true);
    assert.equal(
      isProductionBeaconHost("shop.example.com", {
        allowedHosts: ["www.example.com", "*.shop.example.com"],
      }),
      true,
    );
    assert.equal(
      isProductionBeaconHost("other.example.com", {
        allowedHosts: ["www.example.com", "*.shop.example.com"],
      }),
      false,
    );
    assert.equal(
      isProductionBeaconHost("beta.shop.example.com", {
        allowedHosts: ["*.example.com"],
        excludeHosts: ["beta.shop.example.com"],
      }),
      false,
    );
  });

  it("resolves CF_BEACON_TOKEN / PUBLIC_CF_BEACON_TOKEN and builds root.tsx script props with nonce", () => {
    assert.equal(
      resolveHydrogenBeaconToken({
        CF_BEACON_TOKEN: "  tok_private  ",
        PUBLIC_CF_BEACON_TOKEN: "tok_public",
      }),
      "tok_private",
    );
    assert.equal(
      resolveHydrogenBeaconToken({ PUBLIC_CF_BEACON_TOKEN: " tok_public " }),
      "tok_public",
    );
    assert.equal(resolveHydrogenBeaconToken({ CF_BEACON_TOKEN: "   " }), null);

    const withNonce = createBeaconScriptAttributes({
      token: " tok_123 ",
      nonce: " nonce_xyz ",
      scriptSrc: "metrics.js",
    });
    assert.deepEqual(withNonce, {
      defer: true,
      nonce: "nonce_xyz",
      src: "/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_123",
        send: { to: "/cdn-cgi/rum" },
      }),
    });

    const withoutNonce = createBeaconScriptAttributes({ token: "tok_123" });
    assert.equal("nonce" in withoutNonce, false);
    assert.throws(() => createBeaconScriptAttributes({ token: "  " }), /non-empty/);

    const prodProps = getHydrogenBeaconProps({
      env: { CF_BEACON_TOKEN: "tok_prod" },
      request: new Request("https://www.example.com/"),
      allowedHosts: ["example.com", "www.example.com"],
      nonce: "req_nonce",
    });
    assert.deepEqual(prodProps, {
      defer: true,
      nonce: "req_nonce",
      src: "/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_prod",
        send: { to: "/cdn-cgi/rum" },
      }),
    });

    assert.equal(
      getHydrogenBeaconProps({
        env: { CF_BEACON_TOKEN: "tok_prod" },
        request: new Request("https://store-preview.myshopify.dev/"),
      }),
      null,
    );
    assert.equal(
      getHydrogenBeaconProps({
        env: { CF_BEACON_TOKEN: "tok_prod" },
        host: "www.example.com",
        enabled: false,
      }),
      null,
    );

    const headerCheck = checkMetricsHeaders(METRICS_RESPONSE_HEADERS);
    assert.equal(headerCheck.ok, true);
  });

  it("documents Shopify Hydrogen integration cleanly in guides/shopify-hydrogen.md", async () => {
    const guide = await fs.readFile(path.join(rootDir, "guides/shopify-hydrogen.md"), "utf8");
    assert.match(guide, /@roier\/faro\/hydrogen/);
    assert.match(guide, /CF_BEACON_TOKEN/);
    assert.match(guide, /useNonce\(\)/);
    assert.match(guide, /allowedHosts/);
    assert.match(guide, /app\/root\.tsx/);
    assert.match(guide, /https:\/\/lab\.roier\.systems\/faro/);
    assert.match(guide, /https:\/\/blog\.roier\.systems\/faro-fixing-cloudflare-legacy-javascript/);
  });
});

describe("Faro WordPress & static CMS guide (guides/wordpress.md)", () => {
  it("documents WordPress, Webflow & Ghost integration cleanly in guides/wordpress.md", async () => {
    const guide = await fs.readFile(path.join(rootDir, "guides/wordpress.md"), "utf8");
    assert.match(guide, /wrangler\.toml/);
    assert.match(guide, /wp_enqueue_script/);
    assert.match(guide, /script_loader_tag/);
    assert.match(guide, /data-cf-beacon/);
    assert.match(guide, /Webflow/);
    assert.match(guide, /Ghost/);
    assert.match(guide, /disable-auto-inject\.md/);
    assert.match(guide, /--verify-rum/);
    assert.match(guide, /https:\/\/lab\.roier\.systems\/faro/);
    assert.match(guide, /https:\/\/blog\.roier\.systems\/faro-fixing-cloudflare-legacy-javascript/);
  });
});

describe("Faro Vite plugin (@roier/faro/vite)", () => {
  it("emits stripped metrics.js in client builds and skips SSR builds by default", async () => {
    const emitted = [];
    let callbackResult = null;

    const plugin = faroVite({
      endpoint: "/cdn-cgi/rum",
      fetchImpl: async () =>
        new Response(FALLBACK_FIXTURE, {
          status: 200,
          headers: { "Content-Type": "application/javascript" },
        }),
      onResult: (res) => {
        callbackResult = res;
      },
    });

    assert.equal(plugin.name, "@roier/faro/vite");

    plugin.configResolved({
      command: "build",
      base: "/",
      build: { ssr: false },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });

    await plugin.buildStart();
    await plugin.generateBundle.call({
      emitFile: (file) => {
        emitted.push(file);
        return "asset-ref-1";
      },
    });

    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].type, "asset");
    assert.equal(emitted[0].fileName, "metrics.js");
    await assertValidJsSyntax(emitted[0].source, "vite-emitted-metrics");

    const audit = auditBeacon(emitted[0].source);
    assert.deepEqual(audit.remainingPolyfills, []);
    assert.equal(audit.hasEndpoint, true);
    assert.ok(callbackResult);
    assert.equal(callbackResult.fromCacheFallback, false);
    assert.ok(callbackResult.strip.savedBytes > 0);

    // SSR build should skip emitting by default
    const ssrEmitted = [];
    const ssrPlugin = faroVite({
      fetchImpl: async () => new Response(FALLBACK_FIXTURE, { status: 200 }),
    });
    ssrPlugin.configResolved({
      command: "build",
      base: "/",
      build: { ssr: true },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    await ssrPlugin.buildStart();
    await ssrPlugin.generateBundle.call({
      emitFile: (file) => {
        ssrEmitted.push(file);
        return "ssr-ref";
      },
    });
    assert.equal(ssrEmitted.length, 0);
  });

  it("serves /metrics.js in vite dev and preview middleware with deduplicated fetch and headers", async () => {
    let fetchCount = 0;
    const middlewares = [];
    const previewMiddlewares = [];

    const plugin = faroVite({
      fetchImpl: async () => {
        fetchCount++;
        return new Response(FALLBACK_FIXTURE, {
          status: 200,
          headers: { "Content-Type": "application/javascript" },
        });
      },
    });

    plugin.configResolved({
      command: "serve",
      base: "/app/",
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    plugin.configureServer({ middlewares: { use: (fn) => middlewares.push(fn) } });
    plugin.configurePreviewServer({
      middlewares: { use: (fn) => previewMiddlewares.push(fn) },
    });

    assert.equal(middlewares.length, 1);
    assert.equal(previewMiddlewares.length, 1);

    const invokeMiddleware = (mw, req) =>
      new Promise((resolve, reject) => {
        const headers = {};
        let body = "";
        let passedNext = false;
        const res = {
          statusCode: 0,
          setHeader: (k, v) => {
            headers[k] = v;
          },
          end: (chunk = "") => {
            body = chunk;
            resolve({ statusCode: res.statusCode, headers, body, passedNext });
          },
        };
        Promise.resolve(
          mw(req, res, (err) => {
            if (err) {
              reject(err);
              return;
            }
            passedNext = true;
            resolve({ statusCode: res.statusCode, headers, body, passedNext });
          }),
        ).catch(reject);
      });

    // Unrelated route passes to next()
    const miss = await invokeMiddleware(middlewares[0], {
      method: "GET",
      url: "/app/main.js",
    });
    assert.equal(miss.passedNext, true);

    // Concurrent GET + HEAD share single fetch and return valid headers
    const [getRes, headRes] = await Promise.all([
      invokeMiddleware(middlewares[0], {
        method: "GET",
        url: "/app/metrics.js?v=123",
      }),
      invokeMiddleware(previewMiddlewares[0], {
        method: "HEAD",
        url: "/app/metrics.js",
      }),
    ]);

    assert.equal(fetchCount, 1);
    assert.equal(getRes.statusCode, 200);
    assert.equal(headRes.statusCode, 200);
    assert.equal(headRes.body, "");
    assert.equal(auditBeacon(getRes.body).remainingPolyfills.length, 0);
    assert.ok(Number(getRes.headers["X-Faro-Saved-Bytes"]) > 0);
    assert.ok(Number(getRes.headers["X-Faro-Stripped-Count"]) >= 1);
    assert.equal(checkMetricsHeaders(getRes.headers).ok, true);
    assert.equal(checkMetricsHeaders(VITE_METRICS_RESPONSE_HEADERS).ok, true);
  });

  it("injects transformIndexHtml tags in both strict-CSP external and prodOnly inline modes", async () => {
    const devPlugin = faroVite({
      injectBeacon: {
        token: "tok_vite_dev",
        excludeHosts: ["beta.example.com"],
        nonce: "nonce_dev",
      },
    });
    devPlugin.configResolved({ command: "serve", base: "/docs/" });
    assert.deepEqual(devPlugin.transformIndexHtml.handler("<html></html>"), []);

    const buildInlinePlugin = faroVite({
      injectBeacon: {
        token: "tok_vite_prod",
        excludeHosts: ["beta.example.com"],
        nonce: "nonce_123",
      },
    });
    buildInlinePlugin.configResolved({ command: "build", base: "/docs/" });
    const inlineTags = buildInlinePlugin.transformIndexHtml.handler("<html></html>");
    assert.equal(inlineTags.length, 1);
    assert.equal(inlineTags[0].tag, "script");
    assert.equal(inlineTags[0].attrs.nonce, "nonce_123");
    assert.equal(inlineTags[0].injectTo, "head");
    assert.match(inlineTags[0].children, /\/docs\/metrics\.js/);
    assert.match(inlineTags[0].children, /beta\\\.example\\\.com/);
    await assertValidJsSyntax(inlineTags[0].children, "vite-inline-loader");

    const strictTags = createViteBeaconTags(
      { token: "tok_strict", prodOnly: false, nonce: "nonce_strict" },
      { scriptSrc: "/metrics.js" },
    );
    assert.equal(strictTags.length, 1);
    assert.deepEqual(strictTags[0].attrs, {
      defer: true,
      src: "/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_strict",
        send: { to: "/cdn-cgi/rum" },
      }),
      nonce: "nonce_strict",
    });
    assert.equal(strictTags[0].children, undefined);

    const attrs = createViteBeaconAttributes({ token: " tok_v " });
    assert.equal(attrs.defer, true);
    assert.equal(attrs.src, "/metrics.js");
    assert.throws(() => createViteBeaconAttributes({ token: "   " }), /non-empty/);

    const escaped = buildViteBeaconLoaderSnippet({ token: "tok</script>" });
    assert.equal(escaped.includes("</script>"), false);
    await assertValidJsSyntax(escaped, "vite-escaped-snippet");
  });

  it("recovers from network errors using fallbackPath and rejects when no fallback exists", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-vite-fallback-"));
    try {
      const fallbackPath = path.join(tmpDir, "public", "metrics.js");
      await fs.mkdir(path.dirname(fallbackPath), { recursive: true });
      await fs.writeFile(fallbackPath, "/* cached vite metrics */", "utf8");

      const warnings = [];
      const fallbackResult = await prepareViteBeacon({
        fallbackPath,
        fetchImpl: async () => {
          throw new Error("network down");
        },
        logger: {
          info: () => {},
          warn: (msg) => warnings.push(msg),
          error: () => {},
        },
      });

      assert.equal(fallbackResult.fromCacheFallback, true);
      assert.equal(fallbackResult.strip, null);
      assert.equal(fallbackResult.code, "/* cached vite metrics */");
      assert.equal(warnings.length, 1);

      await assert.rejects(
        () =>
          prepareViteBeacon({
            fallbackPath: path.join(tmpDir, "public", "missing.js"),
            fetchImpl: async () => {
              throw new Error("network down");
            },
          }),
        /network down/,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("documents Vite, SvelteKit, Vue & React Router integration cleanly in guides/vite.md", async () => {
    const guide = await fs.readFile(path.join(rootDir, "guides/vite.md"), "utf8");
    assert.match(guide, /@roier\/faro\/vite/);
    assert.match(guide, /faroVite/);
    assert.match(guide, /SvelteKit/);
    assert.match(guide, /Vue/);
    assert.match(guide, /createViteBeaconAttributes/);
    assert.match(guide, /--verify-rum/);
    assert.match(guide, /https:\/\/lab\.roier\.systems\/faro/);
    assert.match(guide, /https:\/\/blog\.roier\.systems\/faro-fixing-cloudflare-legacy-javascript/);
  });
});

describe("Faro Nuxt & Nitro adapter (@roier/faro/nuxt)", () => {
  it("serves stripped /metrics.js in Nitro with deduplicated fetch, HEAD support, and cache/stale fallback", async () => {
    let fetchCount = 0;
    let shouldFail = false;
    const results = [];

    const handler = createNitroMetricsHandler({
      endpoint: "/collect/rum",
      cacheTtlSeconds: 60,
      fetchImpl: async () => {
        fetchCount++;
        if (shouldFail) {
          throw new Error("upstream offline");
        }
        return new Response(FALLBACK_FIXTURE, {
          status: 200,
          headers: { "Content-Type": "application/javascript" },
        });
      },
      onResult: (res) => {
        results.push(res);
      },
    });

    // Concurrent GET + HEAD share one upstream fetch
    const [getRes, headRes] = await Promise.all([
      handler({ method: "GET" }),
      handler({ node: { req: { method: "HEAD" } } }),
    ]);

    assert.equal(fetchCount, 1);
    assert.equal(getRes.status, 200);
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), "");
    assert.equal(getRes.headers.get("X-Faro-Fallback"), "0");
    assert.ok(Number(getRes.headers.get("X-Faro-Stripped-Count")) >= 1);
    assert.ok(Number(getRes.headers.get("X-Faro-Saved-Bytes")) > 0);
    assert.equal(checkMetricsHeaders(Object.fromEntries(getRes.headers.entries())).ok, true);
    assert.equal(checkMetricsHeaders(NUXT_METRICS_RESPONSE_HEADERS).ok, true);

    const body = await getRes.text();
    await assertValidJsSyntax(body, "nitro-metrics-js");
    const audit = auditBeacon(body, { endpoint: "/collect/rum" });
    assert.deepEqual(audit.remainingPolyfills, []);
    assert.equal(audit.hasEndpoint, true);

    // Subsequent call within TTL uses memory cache
    const cachedRes = await handler({ req: { method: "GET" } });
    assert.equal(fetchCount, 1);
    assert.equal(cachedRes.status, 200);

    // Non-GET/HEAD returns 405
    const postRes = await handler({ method: "POST" });
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get("Allow"), "GET, HEAD");

    // Zero-TTL handler falls back to stale cache when upstream fails, or fallbackCode / 502 on cold error
    shouldFail = false;
    const staleHandler = createNitroMetricsHandler({
      cacheTtlSeconds: 0,
      fetchImpl: async () => {
        if (shouldFail) throw new Error("upstream timeout");
        return new Response(FALLBACK_FIXTURE, { status: 200 });
      },
    });
    const warmRes = await staleHandler({ method: "GET" });
    assert.equal(warmRes.status, 200);

    shouldFail = true;
    const fallbackRes = await staleHandler({ method: "GET" });
    assert.equal(fallbackRes.status, 200);
    assert.equal(fallbackRes.headers.get("X-Faro-Fallback"), "1");

    const coldFallbackHandler = createNitroMetricsHandler({
      fallbackCode: "/* static nuxt fallback */",
      fetchImpl: async () => {
        throw new Error("offline");
      },
    });
    const coldFallbackRes = await coldFallbackHandler({ method: "GET" });
    assert.equal(coldFallbackRes.status, 200);
    assert.equal(coldFallbackRes.headers.get("X-Faro-Fallback"), "1");
    assert.equal(await coldFallbackRes.text(), "/* static nuxt fallback */");

    const coldErrorHandler = createNitroMetricsHandler({
      fetchImpl: async () => new Response("bad gateway", { status: 503 }),
    });
    const errRes = await coldErrorHandler({ method: "GET" });
    assert.equal(errRes.status, 502);
    assert.match(await errRes.text(), /HTTP 503/);
    assert.ok(results.length >= 1);
  });

  it("builds Nuxt head script tags with CSP nonces, host checks, and nuxt-security context", async () => {
    const attrs = createNuxtBeaconAttributes({
      token: " tok_nuxt_123 ",
      nonce: " nonce_abc ",
      scriptSrc: "metrics.js",
    });
    assert.deepEqual(attrs, {
      defer: true,
      nonce: "nonce_abc",
      src: "/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_nuxt_123",
        send: { to: "/cdn-cgi/rum" },
      }),
    });
    assert.throws(() => createNuxtBeaconAttributes({ token: "   " }), /non-empty/);

    const strictTag = createNuxtHeadScript({
      token: "tok_strict",
      prodOnly: false,
      nonce: "nonce_strict",
    });
    assert.equal(strictTag.src, "/metrics.js");
    assert.equal(strictTag.nonce, "nonce_strict");
    assert.equal(strictTag.innerHTML, undefined);

    const inlineTag = createNuxtHeadScript({
      token: "tok</script>",
      excludeHosts: ["beta.example.com"],
      nonce: "nonce_inline",
    });
    assert.equal(inlineTag.nonce, "nonce_inline");
    assert.ok(inlineTag.innerHTML);
    assert.equal(inlineTag.innerHTML.includes("</script>"), false);
    assert.match(inlineTag.innerHTML, /beta\\\.example\\\.com/);
    await assertValidJsSyntax(inlineTag.innerHTML, "nuxt-inline-loader");

    const snippet = buildNuxtBeaconLoaderSnippet({ token: "tok_s" });
    await assertValidJsSyntax(snippet, "nuxt-snippet");

    // SSR H3Event host + nuxt-security nonce resolution
    assert.equal(extractNuxtBeaconHostname("App.Example.COM:3000"), "app.example.com");
    const h3Event = {
      node: {
        req: {
          headers: {
            "x-forwarded-host": "www.example.com, 10.0.0.2",
            host: "localhost:3000",
          },
          url: "/pricing",
        },
      },
      context: {
        security: {
          nonce: "sec_nonce_999",
        },
      },
    };
    assert.equal(resolveNitroRequestHost(h3Event), "www.example.com");
    assert.equal(isProductionNuxtBeaconHost("preview.nuxt.dev"), false);

    const ssrScript = getNuxtBeaconHeadScript({
      token: "tok_ssr",
      event: h3Event,
      allowedHosts: ["example.com", "*.example.com"],
    });
    assert.deepEqual(ssrScript, {
      defer: true,
      nonce: "sec_nonce_999",
      src: "/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_ssr",
        send: { to: "/cdn-cgi/rum" },
      }),
    });

    assert.equal(
      getNuxtBeaconHeadScript({
        token: "tok_ssr",
        event: { headers: new Headers({ host: "localhost:3000" }) },
      }),
      null,
    );
  });

  it("wires Nitro virtual handler, routeRules, prerender, and app.head.script via faroNuxt()", () => {
    const hooks = {};
    const nuxtMock = {
      options: {
        ssr: false,
        app: {
          baseURL: "/docs/",
          head: { script: [] },
        },
      },
      hook: (name, fn) => {
        hooks[name] = fn;
      },
    };

    const mod = faroNuxt({
      token: "tok_nuxt_mod",
      endpoint: "/cdn-cgi/rum",
      prodOnly: false,
      nonce: "__CSP_NONCE__",
    });
    assert.equal(mod.meta?.name, "@roier/faro/nuxt");
    mod(undefined, nuxtMock);

    assert.equal(typeof hooks["nitro:config"], "function");
    const nitroConfig = {};
    hooks["nitro:config"](nitroConfig);

    assert.ok(nitroConfig.virtual["#faro/metrics-handler"]);
    assert.match(nitroConfig.virtual["#faro/metrics-handler"], /createNitroMetricsHandler/);
    assert.deepEqual(nitroConfig.handlers, [
      { route: "/metrics.js", handler: "#faro/metrics-handler" },
    ]);
    assert.deepEqual(nitroConfig.routeRules["/metrics.js"], {
      headers: NUXT_METRICS_RESPONSE_HEADERS,
    });
    assert.deepEqual(nitroConfig.prerender.routes, ["/metrics.js"]);

    assert.equal(nuxtMock.options.app.head.script.length, 1);
    assert.deepEqual(nuxtMock.options.app.head.script[0], {
      defer: true,
      nonce: "__CSP_NONCE__",
      src: "/docs/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_nuxt_mod",
        send: { to: "/cdn-cgi/rum" },
      }),
    });

    // Also supports direct Nuxt module invocation: faroNuxt(inlineOptions, nuxt)
    const directHooks = {};
    const directNuxt = {
      options: { ssr: true, app: { baseURL: "/" } },
      hook: (name, fn) => {
        directHooks[name] = fn;
      },
    };
    faroNuxt({ endpoint: "/rum" }, directNuxt);
    const directNitro = {};
    directHooks["nitro:config"](directNitro);
    assert.equal(directNitro.prerender, undefined);
    assert.match(directNitro.virtual["#faro/metrics-handler"], /"\/rum"/);
  });

  it("documents Nuxt 3/4 & Nitro integration cleanly in guides/nuxt.md", async () => {
    const guide = await fs.readFile(path.join(rootDir, "guides/nuxt.md"), "utf8");
    assert.match(guide, /@roier\/faro\/nuxt/);
    assert.match(guide, /faroNuxt/);
    assert.match(guide, /createNitroMetricsHandler/);
    assert.match(guide, /getNuxtBeaconHeadScript/);
    assert.match(guide, /nuxt-security/);
    assert.match(guide, /--verify-rum/);
    assert.match(guide, /https:\/\/lab\.roier\.systems\/faro/);
    assert.match(guide, /https:\/\/blog\.roier\.systems\/faro-fixing-cloudflare-legacy-javascript/);
  });
});

describe("Faro CLI --init project scaffolder (@roier/faro/init)", () => {
  it("detects Astro, Hydrogen, Next.js, Nuxt, SvelteKit, Vite, Cloudflare Worker, and static fallbacks", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "faro-init-detect-"));
    try {
      const cases = [
        {
          name: "hydrogen",
          pkg: { dependencies: { "@shopify/hydrogen": "^2025.1.0", vite: "^6.0.0" } },
          files: ["vite.config.ts", "tsconfig.json"],
          expectedFramework: "hydrogen",
          expectedPublicDir: "public",
          expectedTs: true,
        },
        {
          name: "astro",
          pkg: { dependencies: { astro: "^5.0.0" } },
          files: ["astro.config.mjs"],
          expectedFramework: "astro",
          expectedPublicDir: "public",
          expectedTs: false,
        },
        {
          name: "nextjs",
          pkg: { dependencies: { next: "^15.0.0", react: "^19.0.0" } },
          files: ["next.config.ts", "tsconfig.json"],
          expectedFramework: "nextjs",
          expectedPublicDir: "public",
          expectedTs: true,
        },
        {
          name: "nuxt",
          pkg: { devDependencies: { nuxt: "^3.15.0" } },
          files: ["nuxt.config.ts"],
          expectedFramework: "nuxt",
          expectedPublicDir: "public",
          expectedTs: true,
        },
        {
          name: "sveltekit",
          pkg: { devDependencies: { "@sveltejs/kit": "^2.0.0", vite: "^6.0.0" } },
          files: ["svelte.config.js", "vite.config.ts"],
          expectedFramework: "sveltekit",
          expectedPublicDir: "static",
          expectedTs: true,
        },
        {
          name: "vite",
          pkg: { devDependencies: { vite: "^6.0.0" } },
          files: ["vite.config.mjs"],
          expectedFramework: "vite",
          expectedPublicDir: "public",
          expectedTs: false,
        },
        {
          name: "worker",
          pkg: { devDependencies: { wrangler: "^3.0.0" } },
          files: ["wrangler.toml"],
          expectedFramework: "cloudflare-worker",
          expectedPublicDir: ".",
          expectedTs: false,
        },
        {
          name: "static",
          pkg: null,
          files: ["index.html"],
          expectedFramework: "static",
          expectedPublicDir: "public",
          expectedTs: false,
        },
      ];

      for (const testCase of cases) {
        const dir = path.join(tmpRoot, testCase.name);
        await fs.mkdir(dir, { recursive: true });
        if (testCase.pkg) {
          await fs.writeFile(path.join(dir, "package.json"), JSON.stringify(testCase.pkg), "utf8");
        }
        for (const file of testCase.files) {
          await fs.writeFile(path.join(dir, file), "", "utf8");
        }

        const detected = await detectProjectFramework(dir);
        assert.equal(detected.framework, testCase.expectedFramework, `case=${testCase.name}`);
        assert.equal(detected.publicDir, testCase.expectedPublicDir, `case=${testCase.name}`);
        assert.equal(detected.usesTypeScript, testCase.expectedTs, `case=${testCase.name}`);
      }

      // Malformed package.json should never throw and should fall back cleanly
      const brokenDir = path.join(tmpRoot, "broken-json");
      await fs.mkdir(brokenDir, { recursive: true });
      await fs.writeFile(path.join(brokenDir, "package.json"), "{ invalid json", "utf8");
      const fallback = await detectProjectFramework(brokenDir);
      assert.equal(fallback.framework, "static");
      assert.equal(fallback.confidence, "fallback");

      assert.equal(isSupportedInitFramework("astro"), true);
      assert.equal(isSupportedInitFramework("unknown"), false);
      assert.ok(SUPPORTED_INIT_FRAMEWORKS.includes("cloudflare-worker"));
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("generates framework snippets, _headers, and safely writes standalone files without clobbering", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "faro-init-apply-"));
    try {
      const astroDir = path.join(tmpRoot, "astro-app");
      await fs.mkdir(astroDir, { recursive: true });
      await fs.writeFile(
        path.join(astroDir, "package.json"),
        JSON.stringify({ name: "astro-demo", dependencies: { astro: "^5.0.0" } }),
        "utf8",
      );
      await fs.writeFile(path.join(astroDir, "astro.config.ts"), "export default {};\n", "utf8");

      const plan = await generateInitPlan({
        cwd: astroDir,
        token: "tok_astro'123",
        endpoint: "/rum",
        domain: "https://astro.example.com/",
      });

      assert.equal(plan.detection.framework, "astro");
      assert.equal(plan.endpoint, "/rum");
      assert.equal(plan.domain, "astro.example.com");
      assert.ok(plan.headersSnippet.includes("/metrics.js"));
      assert.ok(plan.headersSnippet.includes("X-Content-Type-Options: nosniff"));
      assert.ok(plan.snippets.some((s) => s.targetPath === "astro.config.ts" && s.content.includes("@roier/faro/astro")));
      assert.ok(plan.snippets.some((s) => s.targetPath === "src/components/FaroBeacon.astro" && s.writeable));
      assert.ok(plan.snippets.some((s) => s.targetPath === "public/_headers" && s.writeable));

      const formatted = formatInitPlan(plan);
      assert.match(formatted, /\[faro init\] Detected: Astro/);
      assert.match(formatted, /--write/);

      // First write creates standalone files (public/_headers & FaroBeacon.astro) without touching astro.config.ts
      const firstWrite = await applyInitPlan(plan);
      assert.deepEqual(firstWrite.written.sort(), [
        "public/_headers",
        "src/components/FaroBeacon.astro",
      ]);
      assert.deepEqual(firstWrite.skipped, []);
      assert.equal(
        await fs.readFile(path.join(astroDir, "astro.config.ts"), "utf8"),
        "export default {};\n",
      );
      const writtenHeaders = await fs.readFile(path.join(astroDir, "public/_headers"), "utf8");
      assert.equal(writtenHeaders, `${buildHeadersSnippet("/metrics.js")}\n`);

      // Second write without --force skips existing files
      await fs.writeFile(path.join(astroDir, "public/_headers"), "# custom headers\n", "utf8");
      const secondWrite = await applyInitPlan(plan);
      assert.deepEqual(secondWrite.written, []);
      assert.deepEqual(secondWrite.skipped.sort(), [
        "public/_headers",
        "src/components/FaroBeacon.astro",
      ]);
      assert.equal(
        await fs.readFile(path.join(astroDir, "public/_headers"), "utf8"),
        "# custom headers\n",
      );

      // With force: true, overwrites standalone files
      const forcedWrite = await applyInitPlan(plan, { force: true });
      assert.deepEqual(forcedWrite.written.sort(), [
        "public/_headers",
        "src/components/FaroBeacon.astro",
      ]);
      assert.equal(
        await fs.readFile(path.join(astroDir, "public/_headers"), "utf8"),
        `${buildHeadersSnippet("/metrics.js")}\n`,
      );
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("runs `faro --init` via CLI with --json, --write, --framework, and error handling", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "faro-init-cli-"));
    try {
      const viteDir = path.join(tmpRoot, "vite-app");
      await fs.mkdir(viteDir, { recursive: true });
      await fs.writeFile(
        path.join(viteDir, "package.json"),
        JSON.stringify({ devDependencies: { vite: "^6.0.0" } }),
        "utf8",
      );
      await fs.writeFile(path.join(viteDir, "vite.config.ts"), "export default {};\n", "utf8");

      const jsonOut = execFileSync(
        process.execPath,
        [
          binPath,
          "--init",
          viteDir,
          "--token",
          "tok_vite_cli",
          "--endpoint",
          "/cdn-cgi/rum",
          "--write",
          "--json",
        ],
        { encoding: "utf8" },
      );
      const report = JSON.parse(jsonOut);
      assert.equal(report.detection.framework, "vite");
      assert.equal(report.token, "tok_vite_cli");
      assert.deepEqual(report.writeResult.written, ["public/_headers"]);
      const headersOnDisk = await fs.readFile(path.join(viteDir, "public/_headers"), "utf8");
      assert.match(headersOnDisk, /Content-Type: application\/javascript; charset=utf-8/);

      // Override framework to cloudflare-worker
      const workerOut = execFileSync(
        process.execPath,
        [
          binPath,
          "--init",
          "--cwd",
          viteDir,
          "--framework",
          "cloudflare-worker",
          "--domain",
          "shop.example.com",
        ],
        { encoding: "utf8" },
      );
      assert.match(workerOut, /Detected: Cloudflare Worker/);
      assert.match(workerOut, /shop\.example\.com\/metrics\.js/);

      // Unsupported framework fails cleanly with exit code 1
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            [binPath, "--init", viteDir, "--framework", "rails"],
            { encoding: "utf8", stdio: "pipe" },
          ),
        /Unsupported framework "rails"/,
      );

      // Help output documents --init
      const helpOut = execFileSync(process.execPath, [binPath, "--help"], {
        encoding: "utf8",
      });
      assert.match(helpOut, /--init/);
      assert.match(helpOut, /--framework/);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe("Faro bundle-size budgets & tree-shaking CI gate (@roier/faro/budget)", () => {
  it("passes per-entrypoint raw/gzip budgets and zero-side-effect tree-shaking checks", async () => {
    const pkgJson = JSON.parse(
      await fs.readFile(path.join(rootDir, "package.json"), "utf8"),
    );
    assert.equal(pkgJson.sideEffects, false);

    const report = await runBudgetGate({ rootDir });
    assert.equal(report.ok, true);
    assert.equal(report.budgets.ok, true);
    assert.deepEqual(report.budgets.unbudgetedFiles, []);
    assert.deepEqual(report.budgets.missingFiles, []);
    assert.equal(report.budgets.artifacts.length, FARO_BUNDLE_BUDGETS.length);
    assert.equal(report.treeShaking.ok, true);
    assert.equal(report.treeShaking.sideEffectsFlagValid, true);
    assert.equal(report.treeShaking.cases.length, FARO_TREESHAKE_CASES.length);

    const cliText = formatBudgetGateReport(report);
    assert.match(cliText, /Per-entrypoint size budgets/);
    assert.match(cliText, /Tree-shaking probes/);

    const mdText = formatBudgetGateReport(report, { markdown: true });
    assert.match(mdText, /### Faro Bundle-Size Budget & Tree-Shaking Gate/);
    assert.match(mdText, /\| Entrypoint \| Raw \| Raw Budget \|/);
  });

  it("flags over-budget artifacts, unbudgeted dist/*.mjs files, and retained side effects", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "faro-budget-"));
    try {
      await fs.mkdir(path.join(tmpRoot, "dist"), { recursive: true });
      await fs.mkdir(path.join(tmpRoot, "worker"), { recursive: true });
      await fs.writeFile(
        path.join(tmpRoot, "package.json"),
        JSON.stringify({ name: "budget-test", type: "module" }),
        "utf8",
      );
      await fs.writeFile(
        path.join(tmpRoot, "dist/a.mjs"),
        'export const A = "hello";\n',
        "utf8",
      );
      await fs.writeFile(
        path.join(tmpRoot, "dist/extra.mjs"),
        'console.log("side-effect");\n',
        "utf8",
      );
      await fs.writeFile(
        path.join(tmpRoot, "worker/index.js"),
        "export default {};\n",
        "utf8",
      );

      const metrics = await measureArtifactSizes(path.join(tmpRoot, "dist/a.mjs"));
      assert.ok(metrics.rawBytes > 0);
      assert.ok(metrics.gzipBytes > 0);
      assert.ok(metrics.brotliBytes > 0);

      const budgetResult = await checkBundleBudgets(tmpRoot, [
        { file: "dist/a.mjs", maxRawBytes: 5, maxGzipBytes: 5 },
        { file: "worker/index.js", maxRawBytes: 100, maxGzipBytes: 100 },
      ]);
      assert.equal(budgetResult.ok, false);
      assert.deepEqual(budgetResult.unbudgetedFiles, ["dist/extra.mjs"]);
      assert.equal(budgetResult.artifacts[0]?.ok, false);
      assert.match(budgetResult.artifacts[0]?.violations.join(" ") ?? "", /exceeds budget/);

      const treeShakeResult = await checkTreeShaking(tmpRoot, [
        {
          name: "side-effect-leak",
          code: 'import "./dist/extra.mjs";',
          maxBytes: 0,
          maxGzipBytes: 0,
        },
      ]);
      assert.equal(treeShakeResult.ok, false);
      assert.equal(treeShakeResult.sideEffectsFlagValid, false);
      assert.equal(treeShakeResult.cases[0]?.ok, false);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("enforces `npm run budget` in .github/workflows/ci.yml and runs scripts/check-budgets.mjs --json", async () => {
    const ciYml = await fs.readFile(
      path.join(rootDir, ".github/workflows/ci.yml"),
      "utf8",
    );
    assert.match(ciYml, /npm run budget/);

    const budgetScript = path.join(rootDir, "scripts/check-budgets.mjs");
    const jsonOut = execFileSync(process.execPath, [budgetScript, "--json"], {
      encoding: "utf8",
    });
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.budgets.ok, true);
    assert.equal(parsed.treeShaking.ok, true);
  });
});

describe("Faro Next.js App Router & Route Handler adapter (@roier/faro/next)", () => {
  it("serves stripped /metrics.js via createNextMetricsHandler with deduped cache, HEAD, 405, and stale/cold fallback", async () => {
    let fetchCalls = 0;
    const handler = createNextMetricsHandler({
      endpoint: "/rum",
      cacheTtlSeconds: 60,
      fetchImpl: async () => {
        fetchCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          `!function(){if(!Array.prototype.at){Array.prototype.at=function(n){return this[n]}}console.log("https://cloudflareinsights.com/cdn-cgi/rum");}();`,
          { status: 200 },
        );
      },
    });

    const [resA, resB] = await Promise.all([
      handler(new Request("https://example.com/metrics.js")),
      handler(new Request("https://example.com/metrics.js")),
    ]);
    assert.equal(fetchCalls, 1);
    assert.equal(resA.status, 200);
    assert.equal(resB.status, 200);
    assert.equal(resA.headers.get("content-type"), NEXT_METRICS_RESPONSE_HEADERS["Content-Type"]);
    assert.equal(resA.headers.get("x-content-type-options"), "nosniff");
    assert.equal(resA.headers.get("x-faro-stripped-count"), "1");
    assert.ok(Number(resA.headers.get("x-faro-saved-bytes")) > 0);
    const body = await resA.text();
    assert.equal(body.includes("Array.prototype.at"), false);
    assert.ok(body.includes("/rum"));
    await assertValidJsSyntax(body, "next-route-handler");

    // HEAD returns empty body with headers; POST returns 405
    const headRes = await handler(new Request("https://example.com/metrics.js", { method: "HEAD" }));
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), "");
    const postRes = await handler(new Request("https://example.com/metrics.js", { method: "POST" }));
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get("allow"), "GET, HEAD");

    // Stale fallback when TTL is 0 and upstream fails
    let shouldFail = false;
    const staleHandler = createNextMetricsHandler({
      cacheTtlSeconds: 0,
      fetchImpl: async () => {
        if (shouldFail) throw new Error("upstream down");
        return new Response(`console.log("https://cloudflareinsights.com/cdn-cgi/rum");`, { status: 200 });
      },
    });
    const warmRes = await staleHandler();
    assert.equal(warmRes.status, 200);
    shouldFail = true;
    const staleRes = await staleHandler();
    assert.equal(staleRes.status, 200);
    assert.equal(staleRes.headers.get("x-faro-fallback"), "1");

    // Cold fallbackCode when initial upstream fetch fails
    const coldHandler = createNextMetricsHandler({
      fallbackCode: "/* cached */",
      fetchImpl: async () => new Response("err", { status: 503 }),
    });
    const coldRes = await coldHandler();
    assert.equal(coldRes.status, 200);
    assert.equal(coldRes.headers.get("x-faro-fallback"), "1");
    assert.equal(await coldRes.text(), "/* cached */");

    // 502 when upstream fails with no fallback
    const failHandler = createNextMetricsHandler({
      fetchImpl: async () => new Response("err", { status: 502 }),
    });
    const failRes = await failHandler();
    assert.equal(failRes.status, 502);
  });

  it("wraps next.config.ts headers cleanly with withFaroNextHeaders without duplicating rules", async () => {
    const customConfig = withFaroNextHeaders({
      reactStrictMode: true,
      async headers() {
        return [
          {
            source: "/(.*)",
            headers: [{ key: "X-Frame-Options", value: "DENY" }],
          },
        ];
      },
    });
    assert.equal(customConfig.reactStrictMode, true);
    const rules = await customConfig.headers();
    assert.equal(rules.length, 2);
    assert.equal(rules[0]?.source, "/(.*)");
    assert.deepEqual(rules[1], createNextMetricsHeaderEntry());

    // Calling twice does not duplicate /metrics.js entry
    const wrappedTwice = withFaroNextHeaders(customConfig);
    const twiceRules = await wrappedTwice.headers();
    assert.equal(twiceRules.length, 2);
  });

  it("resolves host guards, x-nonce, tokens, CSP headers, and static loader snippets", async () => {
    assert.equal(extractNextBeaconHostname("Shop.Example.COM:443"), "shop.example.com");
    assert.equal(isProductionNextBeaconHost("preview-123.vercel.app"), false);
    assert.equal(isProductionNextBeaconHost("localhost:3000"), false);
    assert.equal(isProductionNextBeaconHost("www.example.com", { allowedHosts: ["example.com", "*.example.com"] }), true);
    assert.equal(isProductionNextBeaconHost("beta.example.com", { excludeHosts: ["beta.example.com"] }), false);

    assert.equal(
      resolveNextBeaconToken({
        CF_BEACON_TOKEN: "tok_server",
        NEXT_PUBLIC_CF_BEACON_TOKEN: "tok_public",
      }),
      "tok_server",
    );

    const hdrs = new Headers({
      "x-forwarded-host": "store.example.com, 10.0.0.1",
      host: "localhost:3000",
      "x-nonce": "nonce_next_123",
    });
    assert.equal(resolveNextRequestHost(hdrs), "store.example.com");

    const props = getNextBeaconProps({
      headers: hdrs,
      env: { CF_BEACON_TOKEN: "tok_next_prod" },
      endpoint: "/cdn-cgi/rum",
    });
    assert.deepEqual(props, {
      defer: true,
      nonce: "nonce_next_123",
      src: "/metrics.js",
      "data-cf-beacon": JSON.stringify({
        token: "tok_next_prod",
        send: { to: "/cdn-cgi/rum" },
      }),
    });

    assert.equal(
      getNextBeaconProps({
        headers: new Headers({ host: "my-branch.vercel.app" }),
        env: { CF_BEACON_TOKEN: "tok_next_prod" },
      }),
      null,
    );

    const attrs = createNextBeaconAttributes({ token: "tok_attr", nonce: "n1" });
    assert.equal(attrs.nonce, "n1");
    assert.equal(attrs.defer, true);

    const csp = createNextCspHeader({ nonce: "abc123" });
    assert.match(csp, /script-src 'self' 'nonce-abc123' 'strict-dynamic'/);
    assert.match(csp, /connect-src 'self'/);
    assert.equal(csp.includes("cloudflareinsights.com"), false);

    const loader = buildNextBeaconLoaderSnippet({
      token: "tok</script>",
      excludeHosts: ["staging.example.com"],
    });
    assert.equal(loader.includes("</script>"), false);
    assert.match(loader, /staging\\\.example\\\.com/);
    await assertValidJsSyntax(loader, "next-static-loader");
  });

  it("documents @roier/faro/next cleanly in guides/nextjs.md and emits it in --init", async () => {
    const guide = await fs.readFile(path.join(rootDir, "guides/nextjs.md"), "utf8");
    assert.match(guide, /@roier\/faro\/next/);
    assert.match(guide, /withFaroNextHeaders/);
    assert.match(guide, /getNextBeaconProps/);
    assert.match(guide, /createNextMetricsHandler/);
    assert.match(guide, /createNextCspHeader/);
    assert.match(guide, /buildNextBeaconLoaderSnippet/);
    assert.match(guide, /https:\/\/lab\.roier\.systems\/faro/);
    assert.match(guide, /https:\/\/blog\.roier\.systems\/faro-fixing-cloudflare-legacy-javascript/);

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "faro-init-next-"));
    try {
      await fs.writeFile(
        path.join(tmpRoot, "package.json"),
        JSON.stringify({ dependencies: { next: "^15.0.0", react: "^19.0.0" } }),
        "utf8",
      );
      await fs.writeFile(path.join(tmpRoot, "next.config.ts"), "export default {};\n", "utf8");
      await fs.writeFile(path.join(tmpRoot, "tsconfig.json"), "{}\n", "utf8");

      const plan = await generateInitPlan({ cwd: tmpRoot, token: "tok_init_next" });
      assert.equal(plan.detection.framework, "nextjs");
      assert.ok(plan.snippets.some((s) => s.id === "config" && s.content.includes("withFaroNextHeaders")));
      assert.ok(plan.snippets.some((s) => s.id === "layout" && s.content.includes("getNextBeaconProps")));
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
