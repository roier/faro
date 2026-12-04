import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const distDir = path.join(root, "dist");

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

// 1. Emit TypeScript declaration files (.d.ts) into dist/
execFileSync(
  path.join(root, "node_modules/.bin/tsc"),
  ["-p", path.join(root, "tsconfig.build.json")],
  { cwd: root, stdio: "inherit" },
);

// Rewrite `.ts` import specifiers in emitted .d.ts files to `.js` for clean Node/TS resolution
for (const entry of fs.readdirSync(distDir)) {
  if (!entry.endsWith(".d.ts")) continue;
  const fullPath = path.join(distDir, entry);
  const content = fs.readFileSync(fullPath, "utf8");
  const rewritten = content.replace(/(from\s+["']\.\/[^"']+)\.ts(["'])/g, "$1.js$2");
  if (rewritten !== content) {
    fs.writeFileSync(fullPath, rewritten, "utf8");
  }
}

// 2. Build clean ESM modules in dist/ (zero runtime dependencies, Web-standard APIs)
await esbuild.build({
  entryPoints: [path.join(root, "src/strip.ts")],
  outfile: path.join(distDir, "strip.mjs"),
  bundle: false,
  format: "esm",
  platform: "neutral",
  target: ["es2022"],
  banner: {
    js: "// Faro — Core Cloudflare Web Analytics beacon polyfill-stripping engine (built from src/strip.ts)",
  },
});

await esbuild.build({
  entryPoints: [path.join(root, "src/verify.ts")],
  outfile: path.join(distDir, "verify.mjs"),
  bundle: false,
  format: "esm",
  platform: "neutral",
  target: ["es2022"],
  banner: {
    js: "// Faro — End-to-end verification helpers (built from src/verify.ts)",
  },
});

await esbuild.build({
  entryPoints: [path.join(root, "src/astro.ts")],
  outfile: path.join(distDir, "astro.mjs"),
  bundle: false,
  format: "esm",
  platform: "node",
  target: ["es2022"],
  banner: {
    js: "// Faro — Astro integration adapter (built from src/astro.ts)",
  },
});

// Rewrite `./strip.ts` -> `./strip.mjs` in dist/verify.mjs and dist/astro.mjs
for (const entry of ["verify.mjs", "astro.mjs"]) {
  const distPath = path.join(distDir, entry);
  const code = fs
    .readFileSync(distPath, "utf8")
    .replace(/from\s+["']\.\/strip\.ts["']/g, 'from "./strip.mjs"');
  fs.writeFileSync(distPath, code, "utf8");
}

// 3. Build standalone Cloudflare Worker (worker/index.js) from worker/index.ts
await esbuild.build({
  entryPoints: [path.join(root, "worker/index.ts")],
  outfile: path.join(root, "worker/index.js"),
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: ["es2022"],
  banner: {
    js: "// Faro — Standalone Cloudflare Worker (built from worker/index.ts + src/strip.ts)",
  },
});

// 4. Verify syntax of all built ESM outputs with `node --check`
for (const file of [
  path.join(distDir, "strip.mjs"),
  path.join(distDir, "verify.mjs"),
  path.join(distDir, "astro.mjs"),
  path.join(root, "worker/index.js"),
  path.join(root, "bin/faro.mjs"),
]) {
  execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
}

const stripBytes = fs.statSync(path.join(distDir, "strip.mjs")).size;
const verifyBytes = fs.statSync(path.join(distDir, "verify.mjs")).size;
const astroBytes = fs.statSync(path.join(distDir, "astro.mjs")).size;
const workerBytes = fs.statSync(path.join(root, "worker/index.js")).size;

console.log(
  `[faro build] dist/strip.mjs (${stripBytes} B), dist/verify.mjs (${verifyBytes} B), dist/astro.mjs (${astroBytes} B), worker/index.js (${workerBytes} B)`,
);
