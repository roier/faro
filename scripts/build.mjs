import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import * as esbuild from "esbuild";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const distDir = path.join(root, "dist");
const tsgoBin = path.join(
  root,
  `node_modules/.bin/${process.platform === "win32" ? "tsgo.cmd" : "tsgo"}`,
);

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

// 1. Emit TypeScript declaration files (.d.ts) with tsgo and bundle all 4 targets concurrently
await Promise.all([
  execFileAsync(tsgoBin, ["-p", path.join(root, "tsconfig.build.json")], {
    cwd: root,
    shell: process.platform === "win32",
  }).then(({ stdout, stderr }) => {
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/strip.ts")],
    outfile: path.join(distDir, "strip.mjs"),
    bundle: false,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    banner: {
      js: "// Faro — Core Cloudflare Web Analytics beacon polyfill-stripping engine (built from src/strip.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/verify.ts")],
    outfile: path.join(distDir, "verify.mjs"),
    bundle: false,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    banner: {
      js: "// Faro — End-to-end verification helpers (built from src/verify.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/astro.ts")],
    outfile: path.join(distDir, "astro.mjs"),
    bundle: false,
    format: "esm",
    platform: "node",
    target: ["es2022"],
    banner: {
      js: "// Faro — Astro integration adapter (built from src/astro.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/hydrogen.ts")],
    outfile: path.join(distDir, "hydrogen.mjs"),
    bundle: false,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    banner: {
      js: "// Faro — Shopify Hydrogen / Remix integration helpers (built from src/hydrogen.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/vite.ts")],
    outfile: path.join(distDir, "vite.mjs"),
    bundle: false,
    format: "esm",
    platform: "node",
    target: ["es2022"],
    banner: {
      js: "// Faro — Vite plugin & SvelteKit / Vue / React Router helpers (built from src/vite.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/nuxt.ts")],
    outfile: path.join(distDir, "nuxt.mjs"),
    bundle: false,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    banner: {
      js: "// Faro — Nuxt 3/4 & Nitro server-route adapter (built from src/nuxt.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/next.ts")],
    outfile: path.join(distDir, "next.mjs"),
    bundle: false,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    banner: {
      js: "// Faro — Next.js App Router & Route Handler adapter (built from src/next.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/init.ts")],
    outfile: path.join(distDir, "init.mjs"),
    bundle: false,
    format: "esm",
    platform: "node",
    target: ["es2022"],
    banner: {
      js: "// Faro — Framework detection and CLI --init project scaffolder (built from src/init.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "src/budget.ts")],
    outfile: path.join(distDir, "budget.mjs"),
    bundle: false,
    format: "esm",
    platform: "node",
    target: ["es2022"],
    banner: {
      js: "// Faro — Bundle-size budget & tree-shaking verifier (built from src/budget.ts)",
    },
  }),
  esbuild.build({
    entryPoints: [path.join(root, "worker/index.ts")],
    outfile: path.join(root, "worker/index.js"),
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: ["es2022"],
    banner: {
      js: "// Faro — Standalone Cloudflare Worker (built from worker/index.ts + src/strip.ts)",
    },
  }),
]);

// 2. Rewrite `.ts` import specifiers in emitted .d.ts files to `.js` for clean Node/TS resolution
for (const entry of fs.readdirSync(distDir)) {
  if (!entry.endsWith(".d.ts")) continue;
  const fullPath = path.join(distDir, entry);
  const content = fs.readFileSync(fullPath, "utf8");
  const rewritten = content.replace(/(from\s+["']\.\/[^"']+)\.ts(["'])/g, "$1.js$2");
  if (rewritten !== content) {
    fs.writeFileSync(fullPath, rewritten, "utf8");
  }
}

// 3. Rewrite `./strip.ts` -> `./strip.mjs` in dist/verify.mjs, dist/astro.mjs, dist/vite.mjs, dist/nuxt.mjs, dist/next.mjs, and dist/init.mjs
for (const entry of ["verify.mjs", "astro.mjs", "vite.mjs", "nuxt.mjs", "next.mjs", "init.mjs"]) {
  const distPath = path.join(distDir, entry);
  const code = fs
    .readFileSync(distPath, "utf8")
    .replace(/from\s+["']\.\/strip\.ts["']/g, 'from "./strip.mjs"');
  fs.writeFileSync(distPath, code, "utf8");
}

// 4. Verify syntax of all built ESM outputs in parallel with `node --check`
await Promise.all(
  [
    path.join(distDir, "strip.mjs"),
    path.join(distDir, "verify.mjs"),
    path.join(distDir, "astro.mjs"),
    path.join(distDir, "hydrogen.mjs"),
    path.join(distDir, "vite.mjs"),
    path.join(distDir, "nuxt.mjs"),
    path.join(distDir, "next.mjs"),
    path.join(distDir, "init.mjs"),
    path.join(distDir, "budget.mjs"),
    path.join(root, "worker/index.js"),
    path.join(root, "bin/faro.mjs"),
  ].map((file) => execFileAsync(process.execPath, ["--check", file])),
);

const stripBytes = fs.statSync(path.join(distDir, "strip.mjs")).size;
const verifyBytes = fs.statSync(path.join(distDir, "verify.mjs")).size;
const astroBytes = fs.statSync(path.join(distDir, "astro.mjs")).size;
const hydrogenBytes = fs.statSync(path.join(distDir, "hydrogen.mjs")).size;
const viteBytes = fs.statSync(path.join(distDir, "vite.mjs")).size;
const nuxtBytes = fs.statSync(path.join(distDir, "nuxt.mjs")).size;
const nextBytes = fs.statSync(path.join(distDir, "next.mjs")).size;
const initBytes = fs.statSync(path.join(distDir, "init.mjs")).size;
const budgetBytes = fs.statSync(path.join(distDir, "budget.mjs")).size;
const workerBytes = fs.statSync(path.join(root, "worker/index.js")).size;

console.log(
  `[faro build] dist/strip.mjs (${stripBytes} B), dist/verify.mjs (${verifyBytes} B), dist/astro.mjs (${astroBytes} B), dist/hydrogen.mjs (${hydrogenBytes} B), dist/vite.mjs (${viteBytes} B), dist/nuxt.mjs (${nuxtBytes} B), dist/next.mjs (${nextBytes} B), dist/init.mjs (${initBytes} B), dist/budget.mjs (${budgetBytes} B), worker/index.js (${workerBytes} B)`,
);
