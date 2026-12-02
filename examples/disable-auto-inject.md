# Disable Cloudflare Edge Auto-Injection (Keep `/cdn-cgi/rum` Active)

When you serve Faro's stripped first-party `/metrics.js`, you must stop Cloudflare Edge from auto-injecting `https://static.cloudflareinsights.com/beacon.min.js` into your HTML — **without deleting your Web Analytics site**, so the same-origin `/cdn-cgi/rum` collector keeps returning `HTTP/2 204`.

Two settings control this on a Cloudflare zone's RUM configuration:

1. **RUM Site (`site_info`)**: `enabled: false` (keeps the site & `site_token` active for `/cdn-cgi/rum` ingestion while disabling automatic HTML injection).
2. **RUM Ruleset Rule (`rum/v2`)**: `inclusive: false` (prevents Edge from matching any path for auto-injection).

## Prerequisites

Create a scoped Cloudflare API Token with:

- **Account -> Web Analytics: Edit** (or **Account Settings: Read** + **Web Analytics: Edit**)

Export your credentials in your shell:

```bash
export CLOUDFLARE_API_TOKEN="cfut_..."
export CLOUDFLARE_ACCOUNT_ID="your_account_id"
export CLOUDFLARE_ZONE_ID="your_zone_id"
```

---

## Option 1 — Safe, Idempotent Node.js Script (`disable-auto-inject.mjs`)

Runs in **dry-run mode by default** so you can inspect the exact site, `site_token`, and ruleset before making any API mutation. Pass `--apply` to update Cloudflare idempotently.

```js
#!/usr/bin/env node
// Safe, idempotent Cloudflare Web Analytics auto-injection toggle.
// Zero dependencies (Node.js >= 18).
//
// Usage:
//   node disable-auto-inject.mjs            # Dry-run (read-only preview)
//   node disable-auto-inject.mjs --apply    # Apply enabled=false + inclusive=false

const APPLY = process.argv.includes("--apply");
const API_BASE = "https://api.cloudflare.com/client/v4";

const token = process.env.CLOUDFLARE_API_TOKEN;
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const zoneId = process.env.CLOUDFLARE_ZONE_ID;

if (!token || !accountId || !zoneId) {
  console.error(
    "Missing required env vars: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ZONE_ID",
  );
  process.exit(1);
}

async function cfApi(path, init = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(
      `Cloudflare API ${init.method ?? "GET"} ${path} failed (HTTP ${res.status}): ${JSON.stringify(data.errors ?? data)}`,
    );
  }
  return data.result;
}

async function main() {
  const sites = await cfApi(`/accounts/${accountId}/rum/site_info/list`);
  const site = sites.find((s) => s.zone_tag === zoneId);

  if (!site) {
    throw new Error(`No Web Analytics RUM site found for zone_tag=${zoneId}`);
  }

  console.log("Found Web Analytics site:");
  console.log(`  site_tag   : ${site.site_tag}`);
  console.log(`  site_token : ${site.site_token}  (use this in data-cf-beacon)`);
  console.log(`  ruleset_id : ${site.ruleset?.id ?? "(none)"}`);
  console.log(`  enabled    : ${site.ruleset?.enabled ?? "unknown"}`);

  const rules = site.rules ?? [];
  for (const rule of rules) {
    console.log(
      `  rule ${rule.id}: host=${rule.host} paths=${JSON.stringify(rule.paths)} inclusive=${rule.inclusive} is_paused=${rule.is_paused}`,
    );
  }

  if (!APPLY) {
    console.log("\n[dry-run] No changes made. Re-run with --apply to disable Edge auto-injection.");
    return;
  }

  // 1. Set enabled: false on RUM site_info (idempotent)
  if (site.ruleset?.enabled !== false) {
    await cfApi(`/accounts/${accountId}/rum/site_info/${site.site_tag}`, {
      method: "PUT",
      body: JSON.stringify({
        zone_tag: zoneId,
        auto_install: true,
        enabled: false,
      }),
    });
    console.log(`[applied] site_info/${site.site_tag}: enabled -> false`);
  } else {
    console.log(`[ok] site_info/${site.site_tag}: already enabled=false`);
  }

  // 2. Set inclusive: false on every active auto-inject rule (idempotent)
  const rulesetId = site.ruleset?.id;
  if (rulesetId) {
    for (const rule of rules) {
      if (rule.inclusive !== false) {
        await cfApi(`/accounts/${accountId}/rum/v2/${rulesetId}/rule/${rule.id}`, {
          method: "PUT",
          body: JSON.stringify({
            host: rule.host ?? "*",
            paths: rule.paths ?? ["*"],
            inclusive: false,
            is_paused: false,
          }),
        });
        console.log(`[applied] rum/v2/${rulesetId}/rule/${rule.id}: inclusive -> false`);
      } else {
        console.log(`[ok] rum/v2/${rulesetId}/rule/${rule.id}: already inclusive=false`);
      }
    }
  }

  console.log("\nDone! Add your first-party snippet with the site_token printed above:");
  console.log(
    `<script defer src="/metrics.js" data-cf-beacon='{"token":"${site.site_token}","send":{"to":"/cdn-cgi/rum"}}'></script>`,
  );
}

main().catch((err) => {
  console.error(`[error] ${err.message}`);
  process.exit(1);
});
```

---

## Option 2 — Direct `curl` Commands

```bash
# 1. List RUM sites to get SITE_TAG, SITE_TOKEN, RULESET_ID, and RULE_ID
curl -sS "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/rum/site_info/list" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" | jq '.result[] | {site_tag, site_token, zone_tag, ruleset, rules}'

# 2. Disable Edge auto-injection on the RUM site (keeps /cdn-cgi/rum active)
curl -sS -X PUT \
  "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/rum/site_info/${SITE_TAG}" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data "{\"zone_tag\":\"${CLOUDFLARE_ZONE_ID}\",\"auto_install\":true,\"enabled\":false}"

# 3. Set inclusive: false on the RUM ruleset rule
curl -sS -X PUT \
  "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/rum/v2/${RULESET_ID}/rule/${RULE_ID}" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data '{"host":"*","paths":["*"],"inclusive":false,"is_paused":false}'
```

---

## Verify With Mobile Chrome User-Agent

> Always test with a Mobile Chrome `User-Agent` — Cloudflare suppresses Edge auto-injection for default `curl` User-Agents.

```bash
npx github:roier/faro --verify-rum https://your-domain.com
```

Expected result:
- `first-party /metrics.js: YES`
- `legacy Edge auto-inject: NONE`
- `remaining polyfills    : 0`
- `collector (POST .../cdn-cgi/rum?): HTTP 204 (expected 204)`
- `overall                : PASS`
