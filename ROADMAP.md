# Faro Roadmap

Planned milestones and incremental improvements for **[@roier/faro](https://github.com/roier/faro)** ([Live Playground](https://lab.roier.systems/faro) · [Engineering Story](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)).

> Every unchecked item below is scoped as a self-contained, testable deliverable that keeps Faro zero-dependency, framework-agnostic, and resilient to upstream Cloudflare beacon updates.

## CI, Upstream Drift & Verification

- [ ] **GitHub Actions CI & live upstream `beacon.min.js` drift check** — Add `.github/workflows/ci.yml` running `npm test` on PRs plus a scheduled daily job that fetches live `https://static.cloudflareinsights.com/beacon.min.js`, strips it, validates syntax via `node --check`, and fails loudly if new legacy polyfill patterns appear.
- [ ] **Reusable GitHub Action (`action.yml` for `uses: roier/faro@v1`)** — Package a reusable GitHub Action that builds a stripped `/metrics.js` file during CI and optionally runs `--verify` against a live or preview URL post-deploy.
- [x] **End-to-end RUM collector & header verifier (`--verify-rum`)** — Extend `bin/faro.mjs` to test `POST /cdn-cgi/rum?` (`HTTP 204`), verify `Cache-Control` / `Content-Type` headers on `/metrics.js`, and check `Content-Security-Policy` compatibility.
- [ ] **Automated Lighthouse & byte-savings benchmark report (`benchmarks/`)** — Add a reproducible benchmark script and `benchmarks/README.md` comparing upstream vs. Faro-stripped raw/gzip/brotli sizes and Lighthouse `legacy-javascript` audit scores.

## Edge & Deployment Templates

- [ ] **Cloudflare Pages Functions template (`examples/cloudflare-pages.md`)** — Add a ready-to-drop `functions/metrics.js` handler with edge caching (`cf.cacheTtl`) and `X-Faro-Saved-Bytes` diagnostics.
- [ ] **Netlify Edge Functions & Vercel Edge Middleware templates (`examples/netlify-edge.md`, `examples/vercel-edge.md`)** — Provide zero-build edge proxy examples for serving stripped first-party `/metrics.js` on Netlify and Vercel.
- [ ] **Cloudflare API auto-injection toggle helper (`examples/disable-auto-inject.md`)** — Add a safe, idempotent script and guide for setting `enabled: false` and `inclusive: false` on a zone's RUM ruleset via the Cloudflare API while keeping `/cdn-cgi/rum` active.

## Framework Integration Guides

- [ ] **Next.js integration guide (`guides/nextjs.md`)** — Document build-time generation into `public/metrics.js`, App Router nonce propagation, and production-only `<script defer>` rendering.
- [ ] **Astro integration guide (`guides/astro.md`)** — Document an Astro build integration hook that refreshes `public/metrics.js` and wires `data-cf-beacon` cleanly.
- [ ] **Shopify Hydrogen guide (`guides/shopify-hydrogen.md`)** — Document `CF_BEACON_TOKEN` env wiring, Hydrogen `useNonce()` CSP support, and host allowlisting in `app/root.tsx`.
- [ ] **WordPress & static CMS guide (`guides/wordpress.md`)** — Document Cloudflare Worker route binding plus `wp_enqueue_script` / `script_loader_tag` attribute injection for WordPress, Webflow, and Ghost sites.

## Engine, Types & Releases

- [ ] **Strict TypeScript migration & `dist/` build improvements** — Migrate `src/strip.mjs` to strict TypeScript (`src/strip.ts`) with generated `.d.ts` declarations, `npm run typecheck`, and clean ESM output while keeping zero runtime dependencies.
- [ ] **Expanded polyfill pattern coverage & snapshot fixtures** — Add regression fixtures in `test/faro.test.mjs` covering historical Cloudflare beacon versions, ES2022–ES2024 guarded helpers, and tricky minified ternary/IIFE shapes.
- [ ] **`CHANGELOG.md` & `v1.1.0` release** — Document all changes in Keep a Changelog format, verify CLI + Worker exports, and tag `v1.1.0`.
