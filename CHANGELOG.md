# Changelog

All notable changes to **[@roier/faro](https://github.com/roier/faro)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
