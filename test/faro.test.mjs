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
  auditBeacon,
  stripCloudflareBeacon,
} from "../dist/strip.mjs";
import {
  checkCspCompatibility,
  checkMetricsHeaders,
  extractMetaCsp,
  inspectBeaconHtml,
} from "../dist/verify.mjs";
import worker from "../worker/index.js";

const execFileAsync = promisify(execFile);

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const binPath = path.join(rootDir, "bin/faro.mjs");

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

async function loadBeaconSource() {
  try {
    const res = await fetch(DEFAULT_BEACON_URL, {
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": "faro-test/1.0.0" },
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
      assert.ok(["defineProperty", "ifBlock", "directAssign"].includes(match.kind));
    }

    const afterAudit = auditBeacon(stripped.code);
    assert.deepEqual(afterAudit.remainingPolyfills, []);
    assert.equal(afterAudit.hasEndpoint, true);
    assert.equal(afterAudit.savedBytes, 0);

    // Verify valid JS syntax with `node --check`
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "faro-test-"));
    const outFile = path.join(tmpDir, "metrics.js");
    try {
      await fs.writeFile(outFile, stripped.code, "utf8");
      execFileSync(process.execPath, ["--check", outFile], { stdio: "pipe" });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }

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
