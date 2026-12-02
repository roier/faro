# Changelog

All notable changes to **[@roier/faro](https://github.com/roier/faro)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
