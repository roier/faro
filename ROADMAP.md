# Faro Roadmap

Planned milestones and incremental improvements for **[@roier/faro](https://github.com/roier/faro)** ([Live Playground](https://lab.roier.systems/faro) · [Engineering Story](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)).

> Every item below keeps Faro **strictly typed TypeScript**, **zero runtime dependencies**, framework-agnostic, and resilient to upstream Cloudflare beacon updates.

## Engine, Types, Benchmarks & Releases

- [x] **Strict TypeScript migration & `dist/` build improvements** — Migrated core engine (`src/strip.ts`), verifier (`src/verify.ts`), and Cloudflare Worker (`worker/index.ts`) to strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, zero `any`) with generated `.d.ts` declarations (`StripOptions`, `BeaconAudit`, `StripResult`, `PolyfillMatch`), `npm run typecheck`, `npm run build`, and clean ESM output (`dist/strip.mjs`, `dist/verify.mjs`, `worker/index.js`) with zero runtime dependencies.
- [x] **Automated Lighthouse & byte-savings benchmark report (`benchmarks/`)** — Added reproducible `benchmarks/run.mjs` and `benchmarks/README.md` measuring live Cloudflare `beacon.min.js` raw/gzip/brotli byte savings, stripped polyfills, strip engine latency, and Lighthouse `legacy-javascript` (`99 -> 100`) impact.
- [x] **Visual before/after proof (`assets/faro-diff.gif`, `assets/faro-before-after.svg`)** — Added compact Risograph animated GIF and HiDPI animated SVG comparison graphics embedded in `README.md`.
- [x] **End-to-end RUM collector & header verifier (`--verify-rum`)** — Extended `bin/faro.mjs` and `src/verify.ts` to test `POST /cdn-cgi/rum?` (`HTTP 204`), verify `Cache-Control` / `Content-Type` headers on `/metrics.js`, and check `Content-Security-Policy` compatibility.
- [x] **`CHANGELOG.md` & `v1.1.0` release** — Documented all changes in Keep a Changelog format, verified TypeScript build + CLI + Worker exports, and tagged `v1.1.0`.

## CI & Upstream Drift Protection (Next Priority)

- [ ] **GitHub Actions CI & live upstream `beacon.min.js` drift check** — Add `.github/workflows/ci.yml` running `npm run typecheck && npm run build && npm test` on PRs plus a scheduled daily job that fetches live `https://static.cloudflareinsights.com/beacon.min.js`, strips it, validates syntax via `node --check`, and fails loudly if new legacy polyfill patterns appear.
- [ ] **Reusable GitHub Action (`action.yml` for `uses: roier/faro@v1`)** — Package a reusable GitHub Action that builds a stripped `/metrics.js` file during CI and optionally runs `--verify` / `--verify-rum` against a live or preview URL post-deploy.
- [ ] **Expanded polyfill pattern coverage & snapshot fixtures** — Add strictly typed regression fixtures in `test/faro.test.mjs` covering historical Cloudflare beacon versions, ES2022–ES2024 guarded helpers, and tricky minified ternary/IIFE shapes.

## Edge & Deployment Templates

- [ ] **Cloudflare Pages Functions template (`examples/cloudflare-pages.md`)** — Add a ready-to-drop strict TypeScript `functions/metrics.ts` handler with edge caching (`cf.cacheTtl`) and `X-Faro-Saved-Bytes` diagnostics.
- [ ] **Netlify Edge Functions & Vercel Edge Middleware templates (`examples/netlify-edge.md`, `examples/vercel-edge.md`)** — Provide zero-build strict TypeScript edge proxy examples for serving stripped first-party `/metrics.js` on Netlify and Vercel.
- [ ] **Cloudflare API auto-injection toggle helper (`examples/disable-auto-inject.md`)** — Add a safe, idempotent script and guide for setting `enabled: false` and `inclusive: false` on a zone's RUM ruleset via the Cloudflare API while keeping `/cdn-cgi/rum` active.

## Framework Integration Guides

- [ ] **Next.js integration guide (`guides/nextjs.md`)** — Document build-time generation into `public/metrics.js`, App Router nonce propagation, and production-only `<script defer>` rendering.
- [ ] **Astro integration guide (`guides/astro.md`)** — Document an Astro build integration hook that refreshes `public/metrics.js` and wires `data-cf-beacon` cleanly.
- [ ] **Shopify Hydrogen guide (`guides/shopify-hydrogen.md`)** — Document `CF_BEACON_TOKEN` env wiring, Hydrogen `useNonce()` CSP support, and host allowlisting in `app/root.tsx`.
- [ ] **WordPress & static CMS guide (`guides/wordpress.md`)** — Document Cloudflare Worker route binding plus `wp_enqueue_script` / `script_loader_tag` attribute injection for WordPress, Webflow, and Ghost sites.
