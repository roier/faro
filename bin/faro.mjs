#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_BEACON_URL,
  DEFAULT_ENDPOINT,
  auditBeacon,
  stripCloudflareBeacon,
} from "../src/strip.mjs";

const VERSION = "1.0.0";
const MOBILE_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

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
  --json                 Output machine-readable JSON summary
  -v, --version          Print version
  -h, --help             Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    out: null,
    endpoint: DEFAULT_ENDPOINT,
    source: DEFAULT_BEACON_URL,
    input: null,
    verify: null,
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
    } else if (arg === "-o" || arg === "--out") {
      opts.out = argv[++i];
    } else if (arg.startsWith("--out=")) {
      opts.out = arg.slice(6);
    } else if (arg === "-e" || arg === "--endpoint") {
      opts.endpoint = argv[++i];
    } else if (arg.startsWith("--endpoint=")) {
      opts.endpoint = arg.slice(11);
    } else if (arg === "--source") {
      opts.source = argv[++i];
    } else if (arg.startsWith("--source=")) {
      opts.source = arg.slice(9);
    } else if (arg === "-i" || arg === "--input") {
      opts.input = argv[++i];
    } else if (arg.startsWith("--input=")) {
      opts.input = arg.slice(8);
    } else if (arg === "--verify") {
      opts.verify = argv[++i];
    } else if (arg.startsWith("--verify=")) {
      opts.verify = arg.slice(9);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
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
