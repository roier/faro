# Faro Roadmap

Planned milestones and incremental improvements for **[@roier/faro](https://github.com/roier/faro)** ([Live Playground](https://lab.roier.systems/faro) · [Engineering Story](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)).

> Every item below keeps Faro **strictly typed TypeScript**, **zero runtime dependencies**, framework-agnostic, and resilient to upstream Cloudflare beacon updates.

## Engine, Types, Benchmarks & Releases

- [x] **Strict TypeScript migration & `dist/` build improvements** — Migrated core engine (`src/strip.ts`), verifier (`src/verify.ts`), and Cloudflare Worker (`worker/index.ts`) to strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, zero `any`) with generated `.d.ts` declarations (`StripOptions`, `BeaconAudit`, `StripResult`, `PolyfillMatch`), `npm run typecheck`, `npm run build`, and clean ESM output (`dist/strip.mjs`, `dist/verify.mjs`, `worker/index.js`) with zero runtime dependencies.
- [x] **Automated Lighthouse & byte-savings benchmark report (`benchmarks/`)** — Added reproducible `benchmarks/run.mjs` and `benchmarks/README.md` measuring live Cloudflare `beacon.min.js` raw/gzip/brotli byte savings, stripped polyfills, strip engine latency, and Lighthouse `legacy-javascript` (`99 -> 100`) impact.
- [x] **Visual before/after proof (`assets/faro-diff.gif`, `assets/faro-before-after.svg`)** — Added compact Risograph animated GIF and HiDPI animated SVG comparison graphics embedded in `README.md`.
- [x] **End-to-end RUM collector & header verifier (`--verify-rum`)** — Extended `bin/faro.mjs` and `src/verify.ts` to test `POST /cdn-cgi/rum?` (`HTTP 204`), verify `Cache-Control` / `Content-Type` headers on `/metrics.js`, and check `Content-Security-Policy` compatibility.
- [x] **`CHANGELOG.md` & `v1.1.0` release** — Documented all changes in Keep a Changelog format, verified TypeScript build + CLI + Worker exports, and tagged `v1.1.0`.

## CI & Upstream Drift Protection

- [x] **GitHub Actions CI & live upstream `beacon.min.js` drift check** — Added `.github/workflows/ci.yml` running `npm run typecheck && npm run build && npm test` across Node 20 & 22 on PRs/pushes plus a daily scheduled (`0 14 * * *`) + `workflow_dispatch` job that fetches live `https://static.cloudflareinsights.com/beacon.min.js`, strips it, validates syntax via `node --check`, and fails loudly if new legacy polyfill patterns appear.
- [x] **Reusable GitHub Action (`action.yml` for `uses: roier/faro@v1`)** — Packaged a zero-install composite GitHub Action at repo root with inputs (`out`, `endpoint`, `source`, `verify-url`, `verify-rum`, `node-version`) and outputs (`saved-bytes`, `stripped-count`, `out-path`, `remaining-polyfills`) that builds `/metrics.js` in CI and optionally runs `--verify` / `--verify-rum` post-deploy.
- [x] **Expanded polyfill pattern coverage & snapshot fixtures** — Expanded `src/strip.ts` (`Array.prototype.toReversed`, `toSorted`, `toSpliced`, `String.prototype.replaceAll`, `Object.fromEntries`, regex/comment-safe delimiter scanning, guarded ternaries, early-return IIFEs, `in`/`void 0 ===` guards, braceless `if`) and added regression snapshot fixtures in `test/faro.test.mjs` verified with `node --check`.

## Edge & Deployment Templates

- [x] **Cloudflare Pages Functions template (`examples/cloudflare-pages.md`)** — Added copy-paste strict TypeScript (`functions/metrics.ts`) and plain JavaScript (`functions/metrics.js`) handlers with edge caching (`cf.cacheTtl`) and `X-Faro-Saved-Bytes` diagnostics.
- [x] **Netlify Edge Functions & Vercel Edge Middleware templates (`examples/netlify-edge.md`, `examples/vercel-edge.md`)** — Added zero-build strict TypeScript edge proxy templates for serving stripped first-party `/metrics.js` on Netlify and Vercel.
- [x] **Cloudflare API auto-injection toggle helper (`examples/disable-auto-inject.md`)** — Added a safe, dry-run-by-default idempotent Node.js script and `curl` guide for setting `enabled: false` and `inclusive: false` on a zone's RUM ruleset via the Cloudflare API while keeping `/cdn-cgi/rum` active.

## Framework Integration Guides

- [x] **Next.js integration guide (`guides/nextjs.md`)** — Documented build-time generation into `public/metrics.js`, `next.config.ts` cache/MIME headers, App Router CSP nonce propagation (`middleware.ts`), and production-only `<script defer>` rendering in `app/layout.tsx`.
- [x] **Astro integration & guide (`@roier/faro/astro`, `guides/astro.md`)** — Built strict TypeScript Astro integration (`src/astro.ts` -> `dist/astro.{mjs,d.ts}`) refreshing `public/metrics.js` in `astro:build:start` with syntax validation, zero-polyfill assertions, offline cache fallback, `createBeaconAttributes()`, optional `head-inline` beacon injection, and full `guides/astro.md` documentation.
- [x] **Shopify Hydrogen guide & helper (`@roier/faro/hydrogen`, `guides/shopify-hydrogen.md`)** — Built edge-safe strict TypeScript helper (`src/hydrogen.ts` -> `dist/hydrogen.{mjs,d.ts}`) with `getHydrogenBeaconProps()`, `isProductionBeaconHost()`, `resolveHydrogenBeaconToken()`, `createBeaconScriptAttributes()`, and `METRICS_RESPONSE_HEADERS`, plus `guides/shopify-hydrogen.md` covering `CF_BEACON_TOKEN` env wiring, Hydrogen `useNonce()` strict CSP support, and host allowlisting in `app/root.tsx`.
- [x] **WordPress & static CMS guide (`guides/wordpress.md`)** — Document Cloudflare Worker route binding plus `wp_enqueue_script` / `script_loader_tag` attribute injection for WordPress, Webflow, and Ghost sites.

## Ecosystem Adapters, Build Budgets & CLI (Phase 2)

- [x] **Vite plugin & SvelteKit / Vue / React Router guide (`@roier/faro/vite`, `guides/vite.md`)** — Built zero-dependency strict TypeScript Vite plugin (`src/vite.ts` -> `dist/vite.{mjs,d.ts}`) emitting polyfill-free `metrics.js` via `generateBundle` (client-only on SSR builds), serving `/metrics.js` in `vite dev` / `vite preview` with deduplicated in-memory caching, supporting `transformIndexHtml` (strict-CSP `<script defer>` and production-guarded loader), subpath `base`, offline `fallbackPath`, and `createViteBeaconAttributes()`, plus `guides/vite.md`.
- [x] **Nuxt & Nitro server-route adapter (`@roier/faro/nuxt`)** — Built zero-dependency, edge-safe strict TypeScript Nitro route handler (`createNitroMetricsHandler`) and Nuxt 3/4 module (`faroNuxt()`) in `src/nuxt.ts` -> `dist/nuxt.{mjs,d.ts}` with deduplicated TTL caching, stale/cold fallback, static `prerender.routes` support, `app.baseURL` awareness, `getNuxtBeaconHeadScript()` (`nuxt-security` CSP nonce auto-resolution + host allowlisting), and `guides/nuxt.md`.
- [x] **Bundle-size budget & tree-shaking CI gate (`.github/workflows/ci.yml`)** — Enforce per-entrypoint raw/gzip byte budgets across `dist/*.mjs` and `worker/index.js` on every PR via `@roier/faro/budget` (`src/budget.ts` -> `dist/budget.{mjs,d.ts}`), `"sideEffects": false`, `/* @__PURE__ */` & lazy matcher initialization, and `npm run budget`.
- [x] **CLI `--init` project scaffolder (`@roier/faro/init`, `bin/faro.mjs`)** — Built strict TypeScript framework detector & scaffolder (`src/init.ts` -> `dist/init.{mjs,d.ts}`) supporting Astro, Vite, SvelteKit, Next.js, Shopify Hydrogen, Nuxt/Nitro, Cloudflare Workers, and static HTML, emitting tailored config + `_headers` snippets with safe `--write` scaffolding and `--json` output.

## First-Class App Router & Edge Ecosystem (Phase 3)

- [x] **Next.js App Router & Route Handler adapter (`@roier/faro/next`)** — Build edge-safe strict TypeScript Next.js adapter (`src/next.ts` -> `dist/next.{mjs,d.ts}`) providing `createNextMetricsHandler()` (`app/metrics.js/route.ts`), `withFaroNextHeaders()` (`next.config.ts`), `getNextBeaconProps()` (App Router Server Component `headers()` + `x-nonce` + host guard), `buildNextBeaconLoaderSnippet()` (static `output: "export"`), `createNextCspHeader()` (`middleware.ts`), `--init` integration, and updated `guides/nextjs.md`.
- [ ] **Post-deploy Lighthouse CI & CrUX / CWV verification helper (`@roier/faro/audit`)** — Optional `--verify-lighthouse` / GitHub Action integration asserting `legacy-javascript` score `1.0` and zero third-party `cloudflareinsights.com` requests in headless Chromium.
- [ ] **Deno Fresh & Bun fullstack server adapters (`@roier/faro/bun`, `@roier/faro/fresh`)** — Zero-dependency strict TypeScript route middleware & response helpers for Bun `Bun.serve` and Deno Fresh routes.
