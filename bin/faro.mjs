#!/usr/bin/env node
import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  auditBeacon,
  stripCloudflareBeacon,
} from "../dist/strip.mjs";
import {
  SUPPORTED_INIT_FRAMEWORKS,
  applyInitPlan,
  formatInitPlan,
  generateInitPlan,
  isSupportedInitFramework,
} from "../dist/init.mjs";
import { MOBILE_CHROME_UA, verifyRumEndToEnd } from "../dist/verify.mjs";

const { version: VERSION } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

function printHelp() {
  console.log(`faro v${VERSION} — Strip Legacy JavaScript polyfills from Cloudflare Web Analytics beacon.min.js

Usage:
  faro [options]
  npx github:roier/faro --out public/metrics.js

Options:
  -o, --out <path>       Write stripped beacon to file (prints to stdout if omitted)
  -e, --endpoint <path>  Same-origin RUM ingest path (default: ${DEFAULT_ENDPOINT})
  --source <url>         Upstream beacon URL (default: ${DEFAULT_BEACON_URL})
  -i, --input <path>     Read raw beacon from a local file instead of fetching
  --verify <target>      Verify a local JS file or live URL (HTML or /metrics.js)
  --verify-rum <url>     End-to-end check: HTML + CSP, /metrics.js headers, POST /cdn-cgi/rum? (204)
  --init [dir]           Detect framework and emit config + _headers snippets
  --framework <name>     Override framework detection (${SUPPORTED_INIT_FRAMEWORKS.join(", ")})
  --token <site_token>   Cloudflare Web Analytics site token for --init snippets
  --domain <host>        Production domain for --init Worker route & verify commands
  --write                Write safe standalone scaffold files (e.g. _headers) during --init
  --force                Overwrite existing scaffold files when used with --init --write
  --json                 Output machine-readable JSON summary
  -v, --version          Print version
  -h, --help             Show this help message
`);
}

function requireArgValue(argv, index, flag) {
  const val = argv[index + 1];
  if (!val || val.startsWith("-")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return val;
}

function parseArgs(argv) {
  const opts = {
    out: null,
    endpoint: DEFAULT_ENDPOINT,
    source: DEFAULT_BEACON_URL,
    input: null,
    verify: null,
    verifyRum: null,
    init: false,
    cwd: process.cwd(),
    framework: null,
    token: null,
    domain: null,
    write: false,
    force: false,
    json: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "-v" || arg === "--version") {
      opts.version = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--init") {
      opts.init = true;
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        opts.cwd = path.resolve(process.cwd(), next);
        i++;
      }
    } else if (arg.startsWith("--init=")) {
      opts.init = true;
      const dir = arg.slice(7);
      if (dir) {
        opts.cwd = path.resolve(process.cwd(), dir);
      }
    } else if (arg === "--cwd") {
      opts.cwd = path.resolve(process.cwd(), requireArgValue(argv, i++, arg));
    } else if (arg.startsWith("--cwd=")) {
      opts.cwd = path.resolve(process.cwd(), arg.slice(6));
    } else if (arg === "--framework") {
      opts.framework = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--framework=")) {
      opts.framework = arg.slice(12);
    } else if (arg === "--token") {
      opts.token = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--token=")) {
      opts.token = arg.slice(8);
    } else if (arg === "--domain") {
      opts.domain = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--domain=")) {
      opts.domain = arg.slice(9);
    } else if (arg === "--write") {
      opts.write = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "-o" || arg === "--out") {
      opts.out = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--out=")) {
      opts.out = arg.slice(6);
    } else if (arg === "-e" || arg === "--endpoint") {
      opts.endpoint = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--endpoint=")) {
      opts.endpoint = arg.slice(11);
    } else if (arg === "--source") {
      opts.source = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--source=")) {
      opts.source = arg.slice(9);
    } else if (arg === "-i" || arg === "--input") {
      opts.input = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--input=")) {
      opts.input = arg.slice(8);
    } else if (arg === "--verify") {
      opts.verify = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--verify=")) {
      opts.verify = arg.slice(9);
    } else if (arg === "--verify-rum") {
      opts.verifyRum = requireArgValue(argv, i++, arg);
    } else if (arg.startsWith("--verify-rum=")) {
      opts.verifyRum = arg.slice(13);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

async function runInit(opts) {
  if (opts.framework && !isSupportedInitFramework(opts.framework)) {
    throw new Error(
      `Unsupported framework "${opts.framework}". Expected one of: ${SUPPORTED_INIT_FRAMEWORKS.join(", ")}`,
    );
  }

  const plan = await generateInitPlan({
    cwd: opts.cwd,
    ...(opts.framework ? { framework: opts.framework } : {}),
    ...(opts.token ? { token: opts.token } : {}),
    ...(opts.domain ? { domain: opts.domain } : {}),
    endpoint: opts.endpoint,
  });

  const writeResult = opts.write
    ? await applyInitPlan(plan, { force: opts.force })
    : undefined;

  if (opts.json) {
    console.log(
      JSON.stringify(
        writeResult ? { ...plan, writeResult } : plan,
        null,
        2,
      ),
    );
    return;
  }

  console.log(formatInitPlan(plan, writeResult));
}

async function runVerifyRum(target, opts) {
  const report = await verifyRumEndToEnd(target, { endpoint: opts.endpoint });

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const { html, script, rum } = report;
    const cspStatus = !html.csp.present
      ? "NONE (not restricted)"
      : html.csp.compatible
        ? "COMPATIBLE"
        : `INCOMPATIBLE (${html.csp.issues.join("; ")})`;

    const headerSummary = script.headers.ok
      ? `${script.headers.contentType}; Cache-Control: ${script.headers.cacheControl}`
      : script.headers.issues.join("; ");

    console.log(
      `[faro verify-rum] ${report.target}\n` +
        `  html (${html.url})\n` +
        `    status                 : ${html.status || "ERROR"}${html.error ? ` (${html.error})` : ""}\n` +
        `    first-party /metrics.js: ${html.hasFirstPartyMetrics ? "YES" : "NO"}\n` +
        `    legacy Edge auto-inject: ${html.hasEdgeBeacon ? "DETECTED" : "NONE"}\n` +
        `    CSP compatibility      : ${cspStatus}\n` +
        `  script (${script.url})\n` +
        `    status                 : ${script.status || "ERROR"}${script.error ? ` (${script.error})` : ""}\n` +
        `    headers                : ${headerSummary}\n` +
        `    syntax valid           : ${script.syntaxValid ? "YES" : "NO"}\n` +
        `    remaining polyfills    : ${script.remainingPolyfills.length === 0 ? "0" : script.remainingPolyfills.join(", ")}\n` +
        `    same-origin rum        : ${script.hasEndpoint ? opts.endpoint : "MISSING"}\n` +
        `  collector (POST ${rum.url})\n` +
        `    status                 : ${rum.status ? `HTTP ${rum.status}` : "ERROR"}${rum.ok ? " (expected 204)" : ` (${rum.error})`}\n` +
        `  overall                  : ${report.ok ? "PASS" : "FAIL"}`,
    );
    for (const warning of [...html.csp.warnings, ...script.headers.warnings]) {
      console.log(`  warning                  : ${warning}`);
    }
  }

  if (!report.ok) process.exit(1);
}

async function runVerify(target, opts) {
  const isUrl = /^https?:\/\//i.test(target);
  if (isUrl) {
    const res = await fetch(target, {
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": MOBILE_CHROME_UA },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${target}`);
    }
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const body = await res.text();

    if (contentType.includes("text/html") || body.trimStart().startsWith("<!")) {
      const hasFirstPartyMetrics =
        /src=["'][^"']*\/metrics\.js["']/.test(body);
      const hasEdgeBeacon =
        /static\.cloudflareinsights\.com\/beacon\.min\.js/.test(body);
      const ok = hasFirstPartyMetrics && !hasEdgeBeacon;
      const report = {
        mode: "html",
        target,
        ok,
        hasFirstPartyMetrics,
        hasEdgeBeacon,
      };
      if (opts.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `[faro verify] ${target}\n` +
            `  first-party /metrics.js : ${hasFirstPartyMetrics ? "YES" : "NO"}\n` +
            `  legacy Edge auto-inject : ${hasEdgeBeacon ? "DETECTED (disable RUM auto-install)" : "NONE"}\n` +
            `  status                  : ${ok ? "PASS" : "FAIL"}`,
        );
      }
      if (!ok) process.exit(1);
      return;
    }

    const audit = auditBeacon(body, { endpoint: opts.endpoint });
    let syntaxValid = true;
    try {
      new Function(body);
    } catch {
      syntaxValid = false;
    }
    const ok =
      syntaxValid && audit.remainingPolyfills.length === 0 && audit.hasEndpoint;
    const report = { mode: "script", target, ok, syntaxValid, ...audit };
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `[faro verify] ${target}\n` +
          `  bytes               : ${audit.originalBytes} B\n` +
          `  syntax valid        : ${syntaxValid ? "YES" : "NO"}\n` +
          `  remaining polyfills : ${audit.remainingPolyfills.length === 0 ? "0" : audit.remainingPolyfills.join(", ")}\n` +
          `  same-origin rum     : ${audit.hasEndpoint ? opts.endpoint : "MISSING"}\n` +
          `  status              : ${ok ? "PASS" : "FAIL"}`,
      );
    }
    if (!ok) process.exit(1);
    return;
  }

  // Local file verification
  const resolved = path.resolve(process.cwd(), target);
  const body = await fs.readFile(resolved, "utf8");
  const audit = auditBeacon(body, { endpoint: opts.endpoint });
  let syntaxValid = true;
  try {
    new Function(body);
  } catch {
    syntaxValid = false;
  }
  const ok =
    syntaxValid && audit.remainingPolyfills.length === 0 && audit.hasEndpoint;
  const report = { mode: "file", target: resolved, ok, syntaxValid, ...audit };
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[faro verify] ${path.relative(process.cwd(), resolved)}\n` +
        `  bytes               : ${audit.originalBytes} B\n` +
        `  syntax valid        : ${syntaxValid ? "YES" : "NO"}\n` +
        `  remaining polyfills : ${audit.remainingPolyfills.length === 0 ? "0" : audit.remainingPolyfills.join(", ")}\n` +
        `  same-origin rum     : ${audit.hasEndpoint ? opts.endpoint : "MISSING"}\n` +
        `  status              : ${ok ? "PASS" : "FAIL"}`,
    );
  }
  if (!ok) process.exit(1);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.version) {
    console.log(VERSION);
    return;
  }
  if (opts.verify) {
    await runVerify(opts.verify, opts);
    return;
  }
  if (opts.verifyRum) {
    await runVerifyRum(opts.verifyRum, opts);
    return;
  }
  if (opts.init) {
    await runInit(opts);
    return;
  }

  let rawSource;
  if (opts.input) {
    rawSource = await fs.readFile(path.resolve(process.cwd(), opts.input), "utf8");
  } else {
    const res = await fetch(opts.source, {
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": `faro-cli/${VERSION}` },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${opts.source}`);
    }
    rawSource = await res.text();
  }

  const result = stripCloudflareBeacon(rawSource, { endpoint: opts.endpoint });

  // Validate syntax before writing
  new Function(result.code);

  if (opts.out) {
    const outPath = path.resolve(process.cwd(), opts.out);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, result.code, "utf8");

    const summary = {
      out: outPath,
      originalBytes: result.originalBytes,
      strippedBytes: result.strippedBytes,
      savedBytes: result.savedBytes,
      strippedCount: result.strippedCount,
      strippedPolyfills: result.strippedPolyfills,
      remainingPolyfills: result.remainingPolyfills,
      endpoint: result.endpoint,
      hasEndpoint: result.hasEndpoint,
    };

    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(
        `[faro] wrote ${path.relative(process.cwd(), outPath)} ` +
          `(${(result.strippedBytes / 1024).toFixed(2)} KiB, ` +
          `stripped ${result.strippedCount} polyfills, saved ${result.savedBytes} B, ` +
          `endpoint ${result.endpoint})`,
      );
    }
  } else if (opts.json) {
    console.log(
      JSON.stringify(
        {
          originalBytes: result.originalBytes,
          strippedBytes: result.strippedBytes,
          savedBytes: result.savedBytes,
          strippedCount: result.strippedCount,
          strippedPolyfills: result.strippedPolyfills,
          remainingPolyfills: result.remainingPolyfills,
          endpoint: result.endpoint,
          hasEndpoint: result.hasEndpoint,
        },
        null,
        2,
      ),
    );
  } else {
    process.stdout.write(result.code);
  }
}

main().catch((err) => {
  console.error(`[faro] error: ${err?.message || err}`);
  process.exit(1);
});
