# Changelog

All notable changes to **[@roier/faro](https://github.com/roier/faro)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.9.0] - 2027-01-01

### Added
- **Next.js App Router & Route Handler Adapter (`@roier/faro/next`, `src/next.ts` -> `dist/next.{mjs,d.ts}`)**:
  - Added zero-dependency, edge-safe (`platform: "neutral"`) strict TypeScript Next.js adapter covering App Router Server Components, Route Handlers, `next.config.ts`, `middleware.ts`, and static exports (`output: "export"`).
  - Added `createNextMetricsHandler()` for `app/metrics.js/route.ts` with `GET`/`HEAD` support, `405 Method Not Allowed` on unsupported methods, deduplicated upstream fetches, TTL caching, stale/cold fallback (`X-Faro-Fallback: 1`), and `X-Faro-Saved-Bytes` / `X-Faro-Stripped-Count` headers.
  - Added `withFaroNextHeaders()` and `createNextMetricsHeaderEntry()` for `next.config.ts`, preserving existing sync/async `headers()` rules while configuring `Content-Type`, `Cache-Control`, and `X-Content-Type-Options: nosniff` on `/metrics.js`.
  - Added `getNextBeaconProps()`, `createNextBeaconAttributes()`, `resolveNextRequestHost()`, `isProductionNextBeaconHost()`, `resolveNextBeaconToken()`, `buildNextBeaconLoaderSnippet()`, and `createNextCspHeader()` with automatic `x-nonce` resolution from `await headers()`, `CF_BEACON_TOKEN` lookup, and `.vercel.app` / `localhost` / preview host suppression.

### Changed
- Updated `src/init.ts` Next.js scaffolding snippets to use `withFaroNextHeaders` and `getNextBeaconProps` from `@roier/faro/next`.
- Added `./next` subpath export in `package.json`, `dist/next.{mjs,d.ts}` emit in `scripts/build.mjs`, `dist/next.mjs` bundle-size budget and tree-shaking probes (`0 B` bare import, `493 B` selective import) in `src/budget.ts`, comprehensive unit/integration tests in `test/faro.test.mjs`, and updated `guides/nextjs.md`, `README.md`, and `ROADMAP.md`.

## [1.8.0] - 2026-12-28

### Added
- **Bundle-Size Budget & Tree-Shaking CI Gate (`@roier/faro/budget`, `src/budget.ts` -> `dist/budget.{mjs,d.ts}`, `scripts/check-budgets.mjs`)**:
  - Added strict TypeScript bundle budget and tree-shaking verifier (`FARO_BUNDLE_BUDGETS`, `FARO_TREESHAKE_CASES`, `measureArtifactSizes()`, `checkBundleBudgets()`, `checkTreeShaking()`, `runBudgetGate()`, `formatBudgetGateReport()`) with complete `.d.ts` declarations.
  - Enforces raw and level-9 gzip byte budgets across every entrypoint (`dist/*.mjs` and `worker/index.js`), rejects unbudgeted `dist/*.mjs` artifacts, checks `"sideEffects": false`, and verifies 0-byte bare-import elimination plus tight selective-export ceilings via `esbuild` across all subpaths.
  - Added `npm run budget`, `npm run check`, and CI enforcement in `.github/workflows/ci.yml` (writing Markdown budget & tree-shaking tables to `$GITHUB_STEP_SUMMARY`).

### Changed
- **Zero-Side-Effect Purity & Tree-Shaking Optimizations (`package.json`, `src/strip.ts`, `src/verify.ts`, `src/nuxt.ts`)**:
  - Declared `"sideEffects": false` and added `./budget` subpath export in `package.json`.
  - Refactored `src/strip.ts` to lazily initialize compiled polyfill `RegExp` matchers, keyword `Set`, and `TextEncoder` on first use instead of module evaluation, marked `VALID_JS_MIME_TYPES` in `src/verify.ts` and `faroNuxt` metadata binding in `src/nuxt.ts` with `/* @__PURE__ */`, cutting selective-import bundled footprints by up to 96–99% (e.g., `createNuxtBeaconAttributes` `10,554 B -> 393 B`, `DEFAULT_ENDPOINT` `3,724 B -> 37 B`, and `0 B` bare imports across every `dist/*.mjs`).
  - Updated `scripts/build.mjs`, `test/faro.test.mjs`, `README.md`, and `ROADMAP.md`.

## [1.7.0] - 2026-12-23

### Added
- **CLI `--init` Project Scaffolder & Framework Detector (`@roier/faro/init`, `src/init.ts` -> `dist/init.{mjs,d.ts}`, `bin/faro.mjs`)**:
  - Added strict TypeScript framework detection (`detectProjectFramework()`) and setup plan generation (`generateInitPlan()`, `applyInitPlan()`, `formatInitPlan()`, `buildHeadersSnippet()`) with complete `.d.ts` declarations (`FaroProjectFramework`, `FaroInitDetection`, `FaroInitOptions`, `FaroInitSnippet`, `FaroInitPlan`, `FaroInitWriteResult`).
  - Automatically detects **Shopify Hydrogen**, **Astro**, **Nuxt / Nitro**, **Next.js**, **SvelteKit**, **Vite**, **Cloudflare Workers**, and **Static / Generic HTML** projects from `package.json` dependencies, config files (`astro.config.*`, `next.config.*`, `nuxt.config.*`, `svelte.config.*`, `vite.config.*`, `wrangler.toml`/`json`/`jsonc`), and `tsconfig.json`.
  - Emits framework-tailored configuration snippets, CSP-safe `<script defer>` / component snippets, `public/_headers` (or `static/_headers` for SvelteKit) rules, and step-by-step verification commands.
  - Added `--init [dir]`, `--framework <name>`, `--token <site_token>`, `--domain <host>`, `--cwd <dir>`, `--write`, `--force`, and `--json` support to `bin/faro.mjs`, safely writing standalone scaffold files (`public/_headers`, `static/_headers`, `src/components/FaroBeacon.astro`) without clobbering existing files unless `--force` is specified.

### Changed
- Added `./init` subpath export in `package.json`, `dist/init.{mjs,d.ts}` emit in `scripts/build.mjs`, CLI & unit tests for `--init` in `test/faro.test.mjs`, and updated `README.md` and `ROADMAP.md`.

## [1.6.0] - 2026-12-18

### Added
- **Nuxt 3/4 & Nitro Server-Route Adapter (`@roier/faro/nuxt`, `src/nuxt.ts` -> `dist/nuxt.{mjs,d.ts}`)**:
  - Added zero-dependency, edge-safe (`platform: "neutral"`) strict TypeScript Nitro server-route handler (`createNitroMetricsHandler()`) compatible with Nuxt `server/routes/metrics.js.ts` and standalone Nitro servers across Node.js, Cloudflare Workers/Pages, Vercel, Netlify, Deno, and Bun.
  - Supports `GET` and `HEAD` (returning `405 Method Not Allowed` on other methods), deduplicates concurrent upstream fetches, caches stripped output in memory for `cacheTtlSeconds` (default `86400`), serves stale cache or `fallbackCode` when upstream is unreachable (`X-Faro-Fallback: 1`), and emits `Content-Type`, `Cache-Control`, `X-Content-Type-Options: nosniff`, `X-Faro-Stripped-Count`, and `X-Faro-Saved-Bytes` headers.
  - Added `faroNuxt()` module (supporting both `modules: [faroNuxt({ ... })]` and `modules: [["@roier/faro/nuxt", { ... }]]`) hooking `nitro:config` to mount a virtual `#faro/metrics-handler` route, configure `routeRules`, automatically register `prerender.routes` on static/`ssr: false` builds, and inject `<head>` tags respecting `app.baseURL`.
  - Added strict-CSP head helpers (`createNuxtBeaconAttributes()`, `createNuxtHeadScript()`, `buildNuxtBeaconLoaderSnippet()`, `getNuxtBeaconHeadScript()`, `extractNuxtBeaconHostname()`, `resolveNitroRequestHost()`, `isProductionNuxtBeaconHost()`) with automatic `nuxt-security` `event.context.security.nonce` resolution and preview-host filtering.
- **Nuxt 3/4 & Nitro Integration Guide (`guides/nuxt.md`)**:
  - Documented `faroNuxt()` setup, `nuxt generate` static prerendering, `server/routes/metrics.js.ts` with `createNitroMetricsHandler()`, SSR per-request CSP nonces via `getNuxtBeaconHeadScript()` + `useRequestEvent()`, `app.baseURL` subpaths, and `--verify-rum` verification.

### Changed
- Added `./nuxt` subpath export in `package.json`, `dist/nuxt.{mjs,d.ts}` emit in `scripts/build.mjs`, Nuxt/Nitro tests in `test/faro.test.mjs`, and updated `README.md` and `ROADMAP.md`.

## [1.5.0] - 2026-12-15

### Added
- **Vite Plugin & SvelteKit / Vue / React Router Adapter (`@roier/faro/vite`, `src/vite.ts` -> `dist/vite.{mjs,d.ts}`)**:
  - Added zero-dependency strict TypeScript Vite plugin (`faroVite()`, `prepareViteBeacon()`, `createViteBeaconAttributes()`, `buildViteBeaconLoaderSnippet()`, `createViteBeaconTags()`, `VITE_METRICS_RESPONSE_HEADERS`) with full `.d.ts` declarations (`FaroViteOptions`, `FaroVitePlugin`, `FaroViteBeaconConfig`, `FaroVitePreparedBeacon`, `ViteBeaconScriptAttributes`, and structural Vite hook/server interfaces).
  - Emits stripped, syntax-validated (`node:vm`), zero-polyfill `metrics.js` as a Rollup build asset via `generateBundle` (automatically skipping SSR server bundles unless `emitInSsr: true`), supports offline `fallbackPath` (`public/metrics.js`) recovery, and respects Vite `base` subpath configurations.
  - Serves `/metrics.js` in `vite dev` (`configureServer`) and `vite preview` (`configurePreviewServer`) from a deduplicated in-memory cache with `Content-Type`, `Cache-Control`, `X-Content-Type-Options: nosniff`, `X-Faro-Saved-Bytes`, and `X-Faro-Stripped-Count` response headers.
  - Supports `transformIndexHtml` injection in both strict-CSP external `<script defer>` mode (`prodOnly: false`) and production-host-guarded inline loader mode (`prodOnly: true`, default), with optional `nonce` and `excludeHosts`.
- **Vite, SvelteKit, Vue & React Router Guide (`guides/vite.md`)**:
  - Documented `faroVite()` setup, strict CSP vs. production-guarded injection, SvelteKit `app.html` + `createViteBeaconAttributes()`, subpath `base` deploys, `public/_headers`, and `--verify` / `--verify-rum` verification.
- **WordPress, Webflow & Ghost Integration Guide (`guides/wordpress.md`)**:
  - Documented zero-origin-change Cloudflare Worker route binding (`worker/wrangler.toml` + `npx wrangler deploy`) for apex and `www` CMS domains.
  - Added a production-safe WordPress Must-Use plugin (`wp-content/mu-plugins/faro-beacon.php`) using `wp_enqueue_script` (`$ver = null`, `defer`) and `script_loader_tag` attribute injection (`data-cf-beacon` via `wp_json_encode` + `esc_attr`), environment/staging/admin guards, optimization plugin exclusions, and strict CSP nonce notes.
  - Added step-by-step setup for **Webflow** (Site Settings -> Head Code + `*.webflow.io` staging behavior) and **Ghost** (Code Injection Site Header & `default.hbs`), plus `--verify-rum` checks and `README.md` / `ROADMAP.md` updates.

### Changed
- Added `./vite` subpath export in `package.json`, `dist/vite.{mjs,d.ts}` emit in `scripts/build.mjs`, Vite unit/middleware/HTML-injection/doc tests in `test/faro.test.mjs`, and Phase 2 milestones in `ROADMAP.md`.

## [1.4.0] - 2026-12-08

### Added
- **Shopify Hydrogen Helper (`@roier/faro/hydrogen`, `src/hydrogen.ts` -> `dist/hydrogen.{mjs,d.ts}`)**:
  - Added edge-safe, zero-dependency strict TypeScript helpers (`getHydrogenBeaconProps()`, `isProductionBeaconHost()`, `resolveRequestBeaconHost()`, `extractBeaconHostname()`, `resolveHydrogenBeaconToken()`, `createBeaconScriptAttributes()`, `METRICS_RESPONSE_HEADERS`) with full `.d.ts` declarations (`HydrogenBeaconEnv`, `HydrogenBeaconHostOptions`, `HydrogenBeaconAttributesOptions`, `HydrogenBeaconScriptProps`, `GetHydrogenBeaconPropsOptions`, `RequestLike`).
  - Automatically suppresses beacon injection on localhost, loopback IPs, `.local`, `.test`, `.myshopify.dev` Oxygen previews, `.run.app`, `.pages.dev`, `.workers.dev`, `staging.*`, and `preview.*` while supporting explicit `allowedHosts` and `excludeHosts` wildcard rules.
- **Shopify Hydrogen Integration Guide (`guides/shopify-hydrogen.md`)**:
  - Documented `public/metrics.js` build-time generation, `CF_BEACON_TOKEN` env wiring, `createContentSecurityPolicy()` strict `'self'` + nonce config in `app/entry.server.tsx`, `useNonce()` + host allowlisting in `app/root.tsx`, cache/MIME headers (`public/_headers` & Express), and post-deploy `faro --verify-rum` checks.

### Changed
- Added `./hydrogen` subpath export in `package.json`, `dist/hydrogen.{mjs,d.ts}` emit in `scripts/build.mjs`, Hydrogen unit/doc tests in `test/faro.test.mjs`, and guide/API references in `README.md` and `ROADMAP.md`.

## [1.3.0] - 2026-12-04

### Added
- **Astro Integration Adapter (`@roier/faro/astro`, `src/astro.ts` -> `dist/astro.{mjs,d.ts}`)**:
  - Added strict TypeScript Astro integration (`faroAstro()`, `refreshMetricsScript()`, `createBeaconAttributes()`, `buildBeaconLoaderSnippet()`) with zero runtime dependencies and full `.d.ts` declarations (`FaroAstroOptions`, `FaroAstroIntegration`, `FaroAstroRefreshResult`, `BeaconScriptAttributes`).
  - Hooks into `astro:config:setup` and `astro:build:start` to fetch/strip `beacon.min.js`, validate JavaScript syntax via `node:vm`, assert `0` remaining polyfills, write `public/metrics.js` before Astro copies assets to `dist/`, and safely fall back to an existing file on disk when building offline (`fallbackOnNetworkError: true`).
  - Supports both strict-CSP `<script is:inline {...createBeaconAttributes(...)} />` layout rendering and optional production-guarded `injectScript("head-inline", ...)` injection.
- **Astro Integration Guide (`guides/astro.md`)**: Documented `@roier/faro/astro`, zero-install `prebuild` and GitHub Action hooks, `FaroBeacon.astro` strict-CSP wiring, `public/_headers` + SSR `src/middleware.ts` cache/CSP headers, and `--verify-rum` validation.
- **Next.js Integration Guide (`guides/nextjs.md`)**: Documented build-time `public/metrics.js` generation (`prebuild` & GitHub Action), explicit `next.config.ts` cache/MIME headers, App Router per-request CSP nonce propagation (`middleware.ts`), production-only host-guarded `<script defer>` rendering in `app/layout.tsx`, and post-deploy verification with `faro --verify-rum`.

### Changed
- Added `"types": ["node"]` in `tsconfig.json` for TypeScript 7 compatibility and added `./astro` subpath export in `package.json` plus `dist/astro.mjs` / `dist/astro.d.ts` build output in `scripts/build.mjs`.
- Updated `README.md` and `ROADMAP.md` with `@roier/faro/astro` usage and `guides/astro.md` links.

## [1.2.0] - 2026-12-02

### Added
- **GitHub Actions CI & Daily Upstream `beacon.min.js` Drift Check (`.github/workflows/ci.yml`)**:
  - Added CI workflow running `npm run typecheck && npm run build && npm test` across Node 20 and Node 22 on `push` to `main` and `pull_request`.
  - Added daily scheduled (`0 14 * * *`) + `workflow_dispatch` drift-detection job fetching live `https://static.cloudflareinsights.com/beacon.min.js`, stripping via `node bin/faro.mjs --out /tmp/metrics.js --json`, validating syntax via `node --check /tmp/metrics.js`, auditing via `--verify`, and failing loudly if `remainingPolyfills.length > 0` or syntax fails.
- **Reusable Composite GitHub Action (`action.yml` for `uses: roier/faro@v1`)**:
  - Added zero-install composite GitHub Action with inputs (`out`, `endpoint`, `source`, `verify-url`, `verify-rum`, `node-version`) and outputs (`saved-bytes`, `stripped-count`, `out-path`, `remaining-polyfills`) to generate stripped `/metrics.js` in CI and optionally verify live deploys with `--verify` / `--verify-rum`.
- **Expanded Polyfill Engine Coverage & Regression Snapshot Fixtures (`src/strip.ts`, `test/faro.test.mjs`)**:
  - Expanded `LEGACY_TARGETS` to cover ES2022–ES2024 helpers (`Array.prototype.toReversed`, `Array.prototype.toSorted`, `Array.prototype.toSpliced`, `String.prototype.replaceAll`, `Object.fromEntries`) in addition to `at`, `findLast`, `findLastIndex`, `flat`, `flatMap`, `includes`, `startsWith`, `endsWith`, and `Object.hasOwn`.
  - Added support for minified ternary polyfills (negated and positive branches), early-return IIFEs, guarded `&&`/`||` IIFEs and parenthesized assignments, `"method"in Owner` and `void 0===Target` guards, braceless `if` statements, `else if` preservation, and regex/comment-safe balanced delimiter scanning.
  - Hardened detection and guard regexes with call-site lookaheads (`(?![.(\w$])`) so modern call sites like `if (!Object.hasOwn(obj, "k"))` never false-positive.
  - Added comprehensive snapshot regression fixtures verified with both `node --check` and runtime execution, plus unit tests validating `action.yml` and `.github/workflows/ci.yml`.
- **Production Edge & Cloudflare API Templates (`examples/`)**:
  - `examples/cloudflare-pages.md` (`functions/metrics.ts` & `functions/metrics.js` with `cf.cacheTtl` + `X-Faro-Saved-Bytes`)
  - `examples/netlify-edge.md` (Netlify Edge Function proxy with durable CDN caching)
  - `examples/vercel-edge.md` (Vercel Edge Route Handler & framework-agnostic Edge Middleware)
  - `examples/disable-auto-inject.md` (safe, dry-run-by-default idempotent Cloudflare API script and `curl` guide for setting `enabled: false` + `inclusive: false` while keeping `/cdn-cgi/rum` active)

### Changed
- Added CI status badge, GitHub Action (`uses: roier/faro@v1`) documentation, and Edge template directory links to `README.md`.
- Updated `ROADMAP.md` with completed `v1.2.0` milestones and included `action.yml` and `examples/` in `package.json` `files`.

## [1.1.0] - 2026-12-02

### Added
- **Strict TypeScript architecture (`src/strip.ts`, `src/verify.ts`, `worker/index.ts`)**:
  - Added strict `tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, zero `any`) and `tsconfig.build.json` declaration emitter.
  - Exported strictly typed interfaces `StripOptions`, `StripResult`, `BeaconAudit`, `PolyfillMatch`, `PolyfillPatternKind`, `LegacyTarget`, and `FaroWorkerEnv` (while preserving `StripBeaconOptions`, `StripBeaconResult`, and `AuditBeaconResult` aliases for `v1.0.x` backwards compatibility).
  - Enriched `StripResult` with `matches: PolyfillMatch[]` reporting each stripped polyfill's target name, guard pattern kind, and matched byte size.
  - Added `scripts/build.mjs` (`npm run build`) emitting clean zero-dependency ESM modules (`dist/strip.mjs`, `dist/strip.d.ts`, `dist/verify.mjs`, `dist/verify.d.ts`) and a standalone Cloudflare Worker (`worker/index.js`), plus `npm run typecheck`.
- **Reproducible Live Benchmark Suite (`benchmarks/run.mjs`, `benchmarks/README.md`)**:
  - Added `npm run benchmark` measuring live Cloudflare `beacon.min.js` raw (`31,853 B -> 31,075 B`, `-778 B / -2.44%`), gzip (`10,260 B -> 10,067 B`, `-193 B / -1.88%`), and brotli (`9,322 B -> 9,127 B`, `-195 B / -2.09%`) savings, exact stripped polyfills (`3 -> 0`), sub-millisecond strip latency (`~0.63 ms` p50), `node --check` validation, and Lighthouse `legacy-javascript` (`99 -> 100`) impact.
- **Visual Before/After Proof Assets (`assets/faro-diff.gif`, `assets/faro-before-after.svg`)**:
  - Added a compact (`91.7 KiB`) looping Risograph animated GIF (`assets/faro-diff.gif`) and crisp HiDPI vector graphic (`assets/faro-before-after.svg`) embedded in `README.md` alongside the benchmark table, plus reproducible `scripts/generate-gif.mjs`.

### Changed
- Updated `package.json` entrypoints (`main`, `module`, `types`, `exports`) to point to compiled `dist/strip.mjs`, `dist/strip.d.ts`, `dist/verify.mjs`, `dist/verify.d.ts`, and standalone `worker/index.js` while keeping **zero runtime dependencies**.
- Updated `bin/faro.mjs` and `test/faro.test.mjs` to consume the compiled `dist/` modules and verify `PolyfillMatch[]` metadata.
- Updated `README.md` and `ROADMAP.md` with visual before/after proof, benchmark tables, strict TypeScript usage examples, and completed milestone checkoffs.

## [1.0.1] - 2026-12-02

### Added
- **`--verify-rum <url>` CLI flag** (`bin/faro.mjs`, `src/verify.mjs`): Runs an end-to-end live verification against a deployed site:
  1. Fetches HTML with a Mobile Chrome `User-Agent` to confirm first-party `/metrics.js` inclusion, absence of legacy Edge auto-injection, and `Content-Security-Policy` compatibility (`script-src-elem` / `script-src`, `connect-src`, `default-src`, `'strict-dynamic'` nonces, and `<meta>` policies).
  2. Fetches `/metrics.js` and validates `Content-Type`, cacheable `Cache-Control` headers, JavaScript syntax, zero remaining legacy polyfills, and the same-origin RUM endpoint.
  3. Sends `POST /cdn-cgi/rum?` with `Origin`, `Referer`, and `Content-Type: application/json` to confirm `HTTP 204` from the Cloudflare collector.
- **Automated unit & integration tests** (`test/faro.test.mjs`) covering CSP parsing/compatibility, response header validation, HTML inspection, and end-to-end `--verify-rum` execution against a local HTTP test server.

### Changed
- `bin/faro.mjs` now reads its CLI version directly from `package.json` and validates missing option values cleanly.

## [1.0.0] - 2026-12-01

### Added
- Initial public release of `@roier/faro`: zero-dependency Cloudflare Web Analytics beacon polyfill stripper (`src/strip.mjs`, `src/strip.d.ts`), CLI (`bin/faro.mjs`), and Cloudflare Worker (`worker/index.js`).
- Live playground at [lab.roier.systems/faro](https://lab.roier.systems/faro) and engineering write-up at [blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript).
