# WordPress, Webflow & Ghost Integration Guide

Serve a polyfill-free, first-party `/metrics.js` on **WordPress**, **Webflow**, and **Ghost** sites with zero build pipeline changes using Faro's **Cloudflare Worker route binding** (`worker/wrangler.toml`) and CMS-native script injection (`wp_enqueue_script` + `script_loader_tag` for WordPress, Head Code for Webflow, and Site Header / `default.hbs` for Ghost).

> Try the live beacon auditor at **[lab.roier.systems/faro](https://lab.roier.systems/faro)** or read the full story at **[blog.roier.systems/faro-fixing-cloudflare-legacy-javascript](https://blog.roier.systems/faro-fixing-cloudflare-legacy-javascript)**.
>
> Prefer an origin build file instead of a Worker route? Generate `metrics.js` in CI with [`action.yml`](../action.yml) or `npx github:roier/faro --out metrics.js` and serve it from your site root.

---

## 1. Bind Faro's Cloudflare Worker Route (`worker/wrangler.toml`)

CMS origins (PHP/WordPress, Webflow hosting, Ghost/Nginx) rarely run Node build hooks that emit `public/metrics.js`. Binding Faro's standalone Worker to `/metrics.js` at Cloudflare Edge solves this with **zero origin changes**:

- Requests to `GET /metrics.js` are intercepted at Cloudflare Edge before reaching WordPress, Webflow, or Ghost.
- The Worker caches upstream `beacon.min.js` at the edge (`cf: { cacheTtl: 86400, cacheEverything: true }`), strips every guarded legacy polyfill, rewrites the ingest URL to `/cdn-cgi/rum`, and returns `Cache-Control: public, max-age=86400, s-maxage=86400` + `X-Content-Type-Options: nosniff`.
- All other routes (`/`, `/wp-admin/*`, `/ghost/*`, API endpoints) pass straight through untouched.

### Deploy `worker/` with Wrangler

1. Clone Faro and open `worker/`:

```bash
git clone https://github.com/roier/faro.git
cd faro/worker
```

2. Edit [`worker/wrangler.toml`](../worker/wrangler.toml) to bind `/metrics.js` on every hostname your site serves:

```toml
name = "faro-beacon"
main = "index.js"
compatibility_date = "2026-01-01"

routes = [
  { pattern = "example.com/metrics.js", zone_name = "example.com" },
  { pattern = "www.example.com/metrics.js", zone_name = "example.com" }
]

[vars]
FARO_PATH = "/metrics.js"
FARO_ENDPOINT = "/cdn-cgi/rum"
```

3. Deploy to Cloudflare Workers:

```bash
npx wrangler deploy
```

> **Proxy requirement**: Ensure your domain's DNS records in Cloudflare are **Proxied (orange cloud)** so Cloudflare Edge evaluates Worker routes on `/metrics.js`. You can also manage routes in **Cloudflare Dashboard -> Workers & Pages -> `faro-beacon` -> Settings -> Domains & Routes**.

4. Verify the Worker route responds directly from the edge:

```bash
curl -sSI https://example.com/metrics.js
```

Confirm you see `HTTP/2 200`, `content-type: application/javascript; charset=utf-8`, `x-faro-stripped`, and `x-faro-saved-bytes`.

---

## 2. WordPress (`wp_enqueue_script` + `script_loader_tag`)

The cleanest way to load `/metrics.js` in WordPress is a small **Must-Use plugin** (`wp-content/mu-plugins/faro-beacon.php`). MU-plugins load automatically on every request and survive theme switches and updates. (Alternatively, add the same hooks to a child theme's `functions.php`.)

### Step A — Store Your Site Token in `wp-config.php`

Find your `site_token` in **Cloudflare Dashboard -> Web Analytics -> Manage site -> JS Snippet**, then define `FARO_BEACON_TOKEN` in `wp-config.php` (or pass it as an environment variable `FARO_BEACON_TOKEN`):

```php
// wp-config.php
define( 'FARO_BEACON_TOKEN', 'your_cloudflare_web_analytics_site_token' );
```

### Step B — Add `wp-content/mu-plugins/faro-beacon.php`

Create `wp-content/mu-plugins/faro-beacon.php`:

```php
<?php
/**
 * Plugin Name: Faro First-Party Cloudflare Web Analytics
 * Description: Loads stripped first-party /metrics.js with defer and data-cf-beacon on production pages.
 */

defined( 'ABSPATH' ) || exit;

/**
 * Resolve the Cloudflare Web Analytics token from wp-config.php or environment.
 */
function faro_resolve_beacon_token(): string {
	if ( defined( 'FARO_BEACON_TOKEN' ) && is_string( FARO_BEACON_TOKEN ) ) {
		$token = trim( FARO_BEACON_TOKEN );
		if ( '' !== $token ) {
			return $token;
		}
	}

	$env_token = getenv( 'FARO_BEACON_TOKEN' );
	return is_string( $env_token ) ? trim( $env_token ) : '';
}

/**
 * Guard against admin, AJAX/cron/REST/preview contexts and local/staging hosts.
 */
function faro_is_production_request(): bool {
	if (
		is_admin() ||
		wp_doing_ajax() ||
		wp_doing_cron() ||
		is_feed() ||
		is_preview() ||
		is_customize_preview() ||
		( function_exists( 'is_embed' ) && is_embed() )
	) {
		return false;
	}

	if ( function_exists( 'wp_get_environment_type' ) && 'production' !== wp_get_environment_type() ) {
		return false;
	}

	$raw_host = '';
	if ( isset( $_SERVER['HTTP_HOST'] ) && is_string( $_SERVER['HTTP_HOST'] ) ) {
		$raw_host = $_SERVER['HTTP_HOST'];
	} else {
		$parsed_host = wp_parse_url( home_url( '/' ), PHP_URL_HOST );
		$raw_host    = is_string( $parsed_host ) ? $parsed_host : '';
	}

	$hostname = strtolower( preg_replace( '/:\d+$/', '', trim( $raw_host ) ) ?? '' );
	if ( '' === $hostname ) {
		return false;
	}

	$non_prod_re = '/^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?)$|\.(?:local|test|wpenginepowered\.com|kinsta\.cloud|flywheelsites\.com|pages\.dev|workers\.dev)$|^(?:staging|preview)\./i';
	return 1 !== preg_match( $non_prod_re, $hostname );
}

/**
 * Enqueue first-party /metrics.js cleanly without ?ver= query strings.
 */
add_action(
	'wp_enqueue_scripts',
	static function (): void {
		if ( ! faro_is_production_request() ) {
			return;
		}

		if ( '' === faro_resolve_beacon_token() ) {
			return;
		}

		wp_enqueue_script(
			'faro-beacon',
			home_url( '/metrics.js' ),
			array(),
			null, // Keep exact /metrics.js path without ?ver= cache-busting query params.
			array(
				'strategy'  => 'defer',
				'in_footer' => false,
			)
		);
	}
);

/**
 * Inject `defer` (for WordPress < 6.3 compatibility) and `data-cf-beacon` via `script_loader_tag`.
 */
add_filter(
	'script_loader_tag',
	static function ( string $tag, string $handle, string $src ): string {
		if ( 'faro-beacon' !== $handle ) {
			return $tag;
		}

		$token = faro_resolve_beacon_token();
		if ( '' === $token ) {
			return '';
		}

		$payload = wp_json_encode(
			array(
				'token' => $token,
				'send'  => array(
					'to' => '/cdn-cgi/rum',
				),
			),
			JSON_UNESCAPED_SLASHES
		);

		if ( false === $payload ) {
			return '';
		}

		$attrs = sprintf( ' data-cf-beacon="%s"', esc_attr( $payload ) );
		if ( false === stripos( $tag, ' defer' ) ) {
			$attrs = ' defer' . $attrs;
		}

		return preg_replace( '/<script\b/', '<script' . $attrs, $tag, 1 ) ?? $tag;
	},
	10,
	3
);
```

### WordPress Gotchas to Check

1. **Optimization & cache plugins (WP Rocket, LiteSpeed Cache, Autoptimize, Perfmatters)**:
   Add `/metrics.js` to your plugin's **Exclude JavaScript from Minify / Combine / Delay JS Execution** list and exclude it from third-party CDN URL rewriting (`cdn.example.com`). Rewriting `/metrics.js` to a separate CDN domain or delaying execution can strip `data-cf-beacon` or break `document.currentScript` resolution.
2. **Strict `Content-Security-Policy` nonces**:
   If your WordPress site sends a per-request CSP nonce, append `nonce="..."` inside the same `script_loader_tag` callback (or via `wp_script_attributes` on WordPress 6.3+). Keep `script-src 'self'` and `connect-src 'self'` — no `cloudflareinsights.com` allowlist is needed.

---

## 3. Webflow

Webflow sites using a custom domain proxied through Cloudflare can serve `/metrics.js` with zero external hosting.

### Step A — Bind Worker Routes for Your Custom Domain

In [`worker/wrangler.toml`](../worker/wrangler.toml), bind both apex and `www` routes (matching your Webflow default domain redirect):

```toml
routes = [
  { pattern = "example.com/metrics.js", zone_name = "example.com" },
  { pattern = "www.example.com/metrics.js", zone_name = "example.com" }
]
```

Ensure your Webflow DNS records (`A` / `CNAME`) in Cloudflare are **Proxied (orange cloud)** and deploy with `npx wrangler deploy`.

### Step B — Inject `<script defer>` in Webflow Head Code

Open **Webflow -> Site Settings -> Custom Code -> Head Code** and paste:

```html
<script
  defer
  src="/metrics.js"
  data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
></script>
```

Publish your Webflow site to your custom domain.

> **Webflow staging (`*.webflow.io`)**: Staging publishes on `*.webflow.io` do not route through your Cloudflare zone, so `/metrics.js` is only served on your custom domain (preventing staging noise in Cloudflare Web Analytics automatically).

---

## 4. Ghost (Ghost(Pro) & Self-Hosted)

Ghost works with Faro through **Code Injection** (no theme fork required) or directly inside a custom theme's `default.hbs`.

### Step A — Bind Worker Route on Your Ghost Domain

Bind `example.com/metrics.js` in [`worker/wrangler.toml`](../worker/wrangler.toml) and deploy with `npx wrangler deploy`. Because Cloudflare Edge intercepts `/metrics.js` before traffic reaches Ghost, **no Nginx `location` rules or Ghost route overrides are needed**.

### Step B — Add the Tag via Ghost Admin or `default.hbs`

- **Option A — Ghost Admin (Recommended, zero theme edits)**:
  Go to **Ghost Admin -> Settings -> Code injection -> Site Header** and add:

  ```html
  <script
    defer
    src="/metrics.js"
    data-cf-beacon='{"token":"YOUR_SITE_TOKEN","send":{"to":"/cdn-cgi/rum"}}'
  ></script>
  ```

- **Option B — Custom Handlebars Theme (`default.hbs`)**:
  Insert the same `<script defer src="/metrics.js" data-cf-beacon=...>` tag inside `<head>` right before `</head>` in `default.hbs`.

---

## 5. Disable Cloudflare Edge Auto-Injection

Turn off automatic script injection in Cloudflare so Edge stops appending `https://static.cloudflareinsights.com/beacon.min.js` to your WordPress, Webflow, or Ghost HTML while keeping same-origin `/cdn-cgi/rum` active (`HTTP/2 204`).

See the idempotent API script and Dashboard steps in [`examples/disable-auto-inject.md`](../examples/disable-auto-inject.md).

---

## 6. Verify End-to-End With Mobile Chrome User-Agent

> Cloudflare suppresses Edge auto-injection for default `curl` User-Agents. Always verify using a real **Mobile Chrome User-Agent** or Faro's built-in verifier.

Run Faro's end-to-end checks against your live site:

```bash
# 1. Confirm HTML loads /metrics.js and has ZERO static.cloudflareinsights.com/beacon.min.js
npx github:roier/faro --verify https://example.com

# 2. Confirm /metrics.js has 0 remaining polyfills & valid syntax
npx github:roier/faro --verify https://example.com/metrics.js

# 3. Full end-to-end RUM pipeline check (HTML + CSP, /metrics.js headers, POST /cdn-cgi/rum? -> HTTP 204)
npx github:roier/faro --verify-rum https://example.com
```

Or check post-deploy in GitHub Actions:

```yaml
- name: Verify live CMS RUM pipeline
  uses: roier/faro@v1
  with:
    out: ""
    verify-rum: https://example.com
```
