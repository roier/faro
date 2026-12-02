# Faro Benchmarks

Reproducible benchmark suite comparing Cloudflare's default edge-injected `https://static.cloudflareinsights.com/beacon.min.js` against Faro's first-party stripped `/metrics.js` output.

## Run Locally

```bash
npm run benchmark
# or directly with Node.js >= 18 (zero runtime dependencies):
node benchmarks/run.mjs
node benchmarks/run.mjs --markdown
node benchmarks/run.mjs --json
```

> By default, `benchmarks/run.mjs` fetches the **live** `https://static.cloudflareinsights.com/beacon.min.js`, strips legacy polyfills, verifies JavaScript syntax with `node --check`, measures raw / gzip (level 9) / brotli (quality 11) byte sizes, and runs 200 timed strip iterations. Use `--fixture` for offline runs or `--input <file>` to benchmark a local snapshot.

---

## Verified Live Results (`v1.1.0`)

Measured against live `https://static.cloudflareinsights.com/beacon.min.js` on Node `v22.23.5`:

| Metric | Cloudflare Default (`beacon.min.js`) | Faro First-Party (`/metrics.js`) | Delta |
| :--- | ---: | ---: | ---: |
| **Raw size** | 31,853 B (31.11 KiB) | 31,075 B (30.35 KiB) | **-778 B (-2.44%)** |
| **Gzip (level 9)** | 10,260 B (10.02 KiB) | 10,067 B (9.83 KiB) | **-193 B (-1.88%)** |
| **Brotli (q=11)** | 9,322 B (9.10 KiB) | 9,127 B (8.91 KiB) | **-195 B (-2.09%)** |
| **Legacy JS polyfills** | 3 (`Array.prototype.findLast`, `at`, `includes`) | **0** | **-3 polyfills** |
| **RUM ingest endpoint** | `cloudflareinsights.com/cdn-cgi/rum` (3P) | `/cdn-cgi/rum` (1P, `HTTP/2 204`) | **Same-origin** |
| **Syntax check (`node --check`)** | PASS | **PASS** | **Valid JS** |
| **Strip engine latency (p50)** | — | **~0.63 ms** | **Sub-millisecond** |
| **Lighthouse `legacy-javascript`** | FAIL (flagged) | **PASS (0 warnings)** | **Clean** |
| **Lighthouse Performance** | **99 / 100** | **100 / 100** | **+1 pt** |

---

## Stripped Polyfill Breakdown (Live Upstream)

Every guarded `Object.defineProperty(...)` polyfill matched by Faro's balanced delimiter parser on the live Cloudflare beacon:

| Target | Guard Pattern | Matched Bytes | Replacement |
| :--- | :--- | ---: | :--- |
| `Array.prototype.findLast` | `defineProperty` | 235 B | `void 0` |
| `Array.prototype.at` | `defineProperty` | 234 B | `void 0` |
| `Array.prototype.includes` | `defineProperty` | 297 B | `void 0` |
| **Total polyfills stripped** | **3 guarded blocks** | **766 B** | **0 remaining** |

*(Plus `-30 B` from rewriting `https://cloudflareinsights.com/cdn-cgi/rum` to `/cdn-cgi/rum` and `+18 B` for the three `void 0` expression placeholders = **-778 B** net raw savings.)*

Faro also detects and strips `Array.prototype.findLastIndex`, `Array.prototype.flat`, `Array.prototype.flatMap`, `String.prototype.at`, `String.prototype.startsWith`, `String.prototype.endsWith`, `String.prototype.includes`, and `Object.hasOwn` across guarded `Object.defineProperty(...)`, `if (...) { ... }`, and direct assignment shapes so upstream beacon drift is caught cleanly.

---

## Why 778 Bytes Drops Lighthouse From `100` to `99`

Lighthouse's **`legacy-javascript`** audit scans every downloaded script for legacy ES polyfill signatures (`Array.prototype.at`, `Array.prototype.findLast`, `Array.prototype.includes`, `Object.hasOwn`, etc.). When it matches those signatures inside Cloudflare's `10.02 KiB` gzipped `beacon.min.js`, Lighthouse flags the entire script under **"Avoid serving legacy JavaScript to modern browsers"** (estimating ~10 KiB of wasted bytes) and deducts a point from the Performance score — keeping an otherwise spotless `100 / 100` page stuck at **`99 / 100`**.

Stripping those three guarded blocks with Faro removes every legacy signature while preserving 100% of Web Analytics telemetry (`POST /cdn-cgi/rum?` -> `HTTP/2 204`) — turning `legacy-javascript` green and unlocking **`100 / 100`**.
