// Faro — Bundle-size budget & tree-shaking verifier (built from src/budget.ts)
import fs from "node:fs/promises";
import path from "node:path";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
const FARO_BUNDLE_BUDGETS = [
  { file: "dist/strip.mjs", maxRawBytes: 26500, maxGzipBytes: 5800 },
  { file: "dist/verify.mjs", maxRawBytes: 17500, maxGzipBytes: 5100 },
  { file: "dist/astro.mjs", maxRawBytes: 9500, maxGzipBytes: 3400 },
  { file: "dist/hydrogen.mjs", maxRawBytes: 6500, maxGzipBytes: 2300 },
  { file: "dist/vite.mjs", maxRawBytes: 14e3, maxGzipBytes: 4600 },
  { file: "dist/nuxt.mjs", maxRawBytes: 19e3, maxGzipBytes: 5800 },
  { file: "dist/next.mjs", maxRawBytes: 16500, maxGzipBytes: 5e3 },
  { file: "dist/init.mjs", maxRawBytes: 34e3, maxGzipBytes: 8500 },
  { file: "dist/budget.mjs", maxRawBytes: 16e3, maxGzipBytes: 4400 },
  { file: "worker/index.js", maxRawBytes: 27e3, maxGzipBytes: 6400 }
];
const FARO_TREESHAKE_CASES = [
  {
    name: "side-effect-free:dist/strip.mjs",
    code: 'import "./dist/strip.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/verify.mjs",
    code: 'import "./dist/verify.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/astro.mjs",
    code: 'import "./dist/astro.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/hydrogen.mjs",
    code: 'import "./dist/hydrogen.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/vite.mjs",
    code: 'import "./dist/vite.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/nuxt.mjs",
    code: 'import "./dist/nuxt.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/next.mjs",
    code: 'import "./dist/next.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/init.mjs",
    code: 'import "./dist/init.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "side-effect-free:dist/budget.mjs",
    code: 'import "./dist/budget.mjs";',
    maxBytes: 0,
    maxGzipBytes: 0
  },
  {
    name: "selective:strip:DEFAULT_ENDPOINT",
    code: 'import { DEFAULT_ENDPOINT } from "./dist/strip.mjs"; console.log(DEFAULT_ENDPOINT);',
    maxBytes: 128,
    maxGzipBytes: 128,
    requiredPatterns: ["/cdn-cgi/rum"],
    forbiddenPatterns: ["Array.prototype.findLast", "Object.defineProperty"]
  },
  {
    name: "selective:verify:checkMetricsHeaders",
    code: 'import { checkMetricsHeaders } from "./dist/verify.mjs"; console.log(checkMetricsHeaders);',
    maxBytes: 1800,
    maxGzipBytes: 950,
    requiredPatterns: ["cache-control"],
    forbiddenPatterns: ["Content-Security-Policy", "Array.prototype.findLast"]
  },
  {
    name: "selective:astro:createBeaconAttributes",
    code: 'import { createBeaconAttributes } from "./dist/astro.mjs"; console.log(createBeaconAttributes);',
    maxBytes: 700,
    maxGzipBytes: 450,
    requiredPatterns: ["data-cf-beacon"],
    forbiddenPatterns: ["astro:build:start", "Array.prototype.findLast"]
  },
  {
    name: "selective:hydrogen:isProductionBeaconHost",
    code: 'import { isProductionBeaconHost } from "./dist/hydrogen.mjs"; console.log(isProductionBeaconHost);',
    maxBytes: 1400,
    maxGzipBytes: 750,
    requiredPatterns: ["myshopify"],
    forbiddenPatterns: ["CF_BEACON_TOKEN"]
  },
  {
    name: "selective:vite:createViteBeaconAttributes",
    code: 'import { createViteBeaconAttributes } from "./dist/vite.mjs"; console.log(createViteBeaconAttributes);',
    maxBytes: 700,
    maxGzipBytes: 450,
    requiredPatterns: ["data-cf-beacon"],
    forbiddenPatterns: ["generateBundle", "Array.prototype.findLast"]
  },
  {
    name: "selective:nuxt:createNuxtBeaconAttributes",
    code: 'import { createNuxtBeaconAttributes } from "./dist/nuxt.mjs"; console.log(createNuxtBeaconAttributes);',
    maxBytes: 650,
    maxGzipBytes: 420,
    requiredPatterns: ["data-cf-beacon"],
    forbiddenPatterns: [
      "nitro:config",
      "Method Not Allowed",
      "Array.prototype.findLast"
    ]
  },
  {
    name: "selective:next:createNextBeaconAttributes",
    code: 'import { createNextBeaconAttributes } from "./dist/next.mjs"; console.log(createNextBeaconAttributes);',
    maxBytes: 650,
    maxGzipBytes: 420,
    requiredPatterns: ["data-cf-beacon"],
    forbiddenPatterns: [
      "createNextMetricsHandler",
      "Method Not Allowed",
      "Array.prototype.findLast"
    ]
  },
  {
    name: "selective:init:buildHeadersSnippet",
    code: 'import { buildHeadersSnippet } from "./dist/init.mjs"; console.log(buildHeadersSnippet);',
    maxBytes: 600,
    maxGzipBytes: 400,
    requiredPatterns: ["X-Content-Type-Options"],
    forbiddenPatterns: ["shopify-hydrogen", "Array.prototype.findLast"]
  },
  {
    name: "selective:budget:measureArtifactSizes",
    code: 'import { measureArtifactSizes } from "./dist/budget.mjs"; console.log(measureArtifactSizes);',
    maxBytes: 600,
    maxGzipBytes: 400,
    forbiddenPatterns: ["FARO_TREESHAKE_CASES", "side-effect-free"]
  }
];
async function measureArtifactSizes(filePath) {
  const buf = await fs.readFile(filePath);
  const rawBytes = buf.byteLength;
  const gzipBytes = rawBytes === 0 ? 0 : gzipSync(buf, { level: 9 }).byteLength;
  const brotliBytes = rawBytes === 0 ? 0 : brotliCompressSync(buf, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 }
  }).byteLength;
  return { rawBytes, gzipBytes, brotliBytes };
}
function roundPct(value, limit) {
  if (limit <= 0) return value === 0 ? 0 : 100;
  return Math.round(value / limit * 1e3) / 10;
}
async function checkBundleBudgets(rootDir, budgets = FARO_BUNDLE_BUDGETS) {
  const budgetedSet = new Set(budgets.map((b) => b.file));
  const distDir = path.join(rootDir, "dist");
  const unbudgetedFiles = [];
  try {
    const entries = await fs.readdir(distDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".mjs")) continue;
      const relPath = `dist/${entry.name}`;
      if (!budgetedSet.has(relPath)) {
        unbudgetedFiles.push(relPath);
      }
    }
    unbudgetedFiles.sort();
  } catch {
  }
  const missingFiles = [];
  const artifacts = [];
  for (const spec of budgets) {
    const absPath = path.join(rootDir, spec.file);
    try {
      const metrics = await measureArtifactSizes(absPath);
      const violations = [];
      if (metrics.rawBytes > spec.maxRawBytes) {
        violations.push(
          `raw ${metrics.rawBytes} B exceeds budget ${spec.maxRawBytes} B (+${metrics.rawBytes - spec.maxRawBytes} B)`
        );
      }
      if (metrics.gzipBytes > spec.maxGzipBytes) {
        violations.push(
          `gzip ${metrics.gzipBytes} B exceeds budget ${spec.maxGzipBytes} B (+${metrics.gzipBytes - spec.maxGzipBytes} B)`
        );
      }
      artifacts.push({
        file: spec.file,
        rawBytes: metrics.rawBytes,
        gzipBytes: metrics.gzipBytes,
        brotliBytes: metrics.brotliBytes,
        maxRawBytes: spec.maxRawBytes,
        maxGzipBytes: spec.maxGzipBytes,
        rawUtilizationPct: roundPct(metrics.rawBytes, spec.maxRawBytes),
        gzipUtilizationPct: roundPct(metrics.gzipBytes, spec.maxGzipBytes),
        ok: violations.length === 0,
        violations
      });
    } catch {
      missingFiles.push(spec.file);
      artifacts.push({
        file: spec.file,
        rawBytes: 0,
        gzipBytes: 0,
        brotliBytes: 0,
        maxRawBytes: spec.maxRawBytes,
        maxGzipBytes: spec.maxGzipBytes,
        rawUtilizationPct: 0,
        gzipUtilizationPct: 0,
        ok: false,
        violations: ["missing build artifact"]
      });
    }
  }
  const ok = unbudgetedFiles.length === 0 && missingFiles.length === 0 && artifacts.every((artifact) => artifact.ok);
  return {
    ok,
    artifacts,
    unbudgetedFiles,
    missingFiles
  };
}
async function hasValidSideEffectsFlag(rootDir) {
  try {
    const raw = await fs.readFile(path.join(rootDir, "package.json"), "utf8");
    const parsed = JSON.parse(raw);
    return parsed.sideEffects === false;
  } catch {
    return false;
  }
}
async function checkTreeShaking(rootDir, cases = FARO_TREESHAKE_CASES, verifySideEffectsFlag = true) {
  const sideEffectsFlagValid = verifySideEffectsFlag ? await hasValidSideEffectsFlag(rootDir) : true;
  const esbuild = await import("esbuild");
  const results = [];
  for (const spec of cases) {
    const res = await esbuild.build({
      stdin: {
        contents: spec.code,
        resolveDir: rootDir,
        loader: "js"
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      treeShaking: true,
      minify: true,
      logLevel: "silent",
      external: ["node:*"]
    });
    const output = res.outputFiles?.[0];
    const text = output?.text ?? "";
    const contents = output?.contents ?? new Uint8Array(0);
    const bytes = contents.byteLength;
    const gzipBytes = bytes === 0 ? 0 : gzipSync(contents, { level: 9 }).byteLength;
    const violations = [];
    if (bytes > spec.maxBytes) {
      violations.push(
        `minified ${bytes} B exceeds ceiling ${spec.maxBytes} B (+${bytes - spec.maxBytes} B)`
      );
    }
    if (gzipBytes > spec.maxGzipBytes) {
      violations.push(
        `gzip ${gzipBytes} B exceeds ceiling ${spec.maxGzipBytes} B (+${gzipBytes - spec.maxGzipBytes} B)`
      );
    }
    for (const pattern of spec.requiredPatterns ?? []) {
      if (!text.includes(pattern)) {
        violations.push(`missing expected retained symbol "${pattern}"`);
      }
    }
    for (const pattern of spec.forbiddenPatterns ?? []) {
      if (text.includes(pattern)) {
        violations.push(`retained dead code matching "${pattern}"`);
      }
    }
    results.push({
      name: spec.name,
      bytes,
      gzipBytes,
      maxBytes: spec.maxBytes,
      maxGzipBytes: spec.maxGzipBytes,
      ok: violations.length === 0,
      violations
    });
  }
  return {
    ok: sideEffectsFlagValid && results.every((r) => r.ok),
    sideEffectsFlagValid,
    cases: results
  };
}
async function runBudgetGate(options) {
  const budgets = await checkBundleBudgets(options.rootDir, options.budgets);
  const treeShaking = await checkTreeShaking(
    options.rootDir,
    options.treeShakeCases,
    options.verifySideEffectsFlag ?? true
  );
  return {
    ok: budgets.ok && treeShaking.ok,
    budgets,
    treeShaking
  };
}
function formatBudgetGateReport(report, options = {}) {
  if (options.markdown) {
    const lines2 = [
      "### Faro Bundle-Size Budget & Tree-Shaking Gate",
      "",
      "| Entrypoint | Raw | Raw Budget | Gzip (L9) | Gzip Budget | Brotli (Q11) | Status |",
      "| :--- | ---: | ---: | ---: | ---: | ---: | :--- |"
    ];
    for (const item of report.budgets.artifacts) {
      const status = item.ok ? "PASS" : `FAIL (${item.violations.join("; ")})`;
      lines2.push(
        `| \`${item.file}\` | ${item.rawBytes} B | ${item.maxRawBytes} B (${item.rawUtilizationPct}%) | ${item.gzipBytes} B | ${item.maxGzipBytes} B (${item.gzipUtilizationPct}%) | ${item.brotliBytes} B | ${status} |`
      );
    }
    if (report.budgets.unbudgetedFiles.length > 0) {
      lines2.push(
        "",
        `Unbudgeted \`dist/*.mjs\` artifacts: ${report.budgets.unbudgetedFiles.join(", ")}`
      );
    }
    lines2.push(
      "",
      `**\`package.json\` \`"sideEffects": false\`**: ${report.treeShaking.sideEffectsFlagValid ? "PASS" : "FAIL"}`,
      "",
      "| Tree-Shaking Probe | Minified | Ceiling | Gzip | Ceiling | Status |",
      "| :--- | ---: | ---: | ---: | ---: | :--- |"
    );
    for (const tc of report.treeShaking.cases) {
      const status = tc.ok ? "PASS" : `FAIL (${tc.violations.join("; ")})`;
      lines2.push(
        `| \`${tc.name}\` | ${tc.bytes} B | ${tc.maxBytes} B | ${tc.gzipBytes} B | ${tc.maxGzipBytes} B | ${status} |`
      );
    }
    return lines2.join("\n");
  }
  const lines = ["[faro budget] Per-entrypoint size budgets:"];
  for (const item of report.budgets.artifacts) {
    const icon = item.ok ? "PASS" : "FAIL";
    lines.push(
      `  ${icon} ${item.file.padEnd(18)} raw ${String(item.rawBytes).padStart(6)} / ${String(item.maxRawBytes).padStart(6)} B (${String(item.rawUtilizationPct).padStart(5)}%) | gzip ${String(item.gzipBytes).padStart(5)} / ${String(item.maxGzipBytes).padStart(5)} B (${String(item.gzipUtilizationPct).padStart(5)}%) | brotli ${String(item.brotliBytes).padStart(5)} B`
    );
    for (const violation of item.violations) {
      lines.push(`       -> ${violation}`);
    }
  }
  if (report.budgets.unbudgetedFiles.length > 0) {
    lines.push(
      `  FAIL unbudgeted dist/*.mjs files: ${report.budgets.unbudgetedFiles.join(", ")}`
    );
  }
  lines.push(
    `[faro budget] package.json "sideEffects": false -> ${report.treeShaking.sideEffectsFlagValid ? "PASS" : "FAIL"}`
  );
  lines.push("[faro budget] Tree-shaking probes:");
  for (const tc of report.treeShaking.cases) {
    const icon = tc.ok ? "PASS" : "FAIL";
    lines.push(
      `  ${icon} ${tc.name.padEnd(40)} ${String(tc.bytes).padStart(5)} / ${String(tc.maxBytes).padStart(5)} B min | ${String(tc.gzipBytes).padStart(4)} / ${String(tc.maxGzipBytes).padStart(4)} B gzip`
    );
    for (const violation of tc.violations) {
      lines.push(`       -> ${violation}`);
    }
  }
  return lines.join("\n");
}
export {
  FARO_BUNDLE_BUDGETS,
  FARO_TREESHAKE_CASES,
  checkBundleBudgets,
  checkTreeShaking,
  formatBudgetGateReport,
  measureArtifactSizes,
  runBudgetGate
};
