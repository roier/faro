// Faro — Framework detection and CLI --init project scaffolder (built from src/init.ts)
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_ENDPOINT } from "./strip.mjs";
const SUPPORTED_INIT_FRAMEWORKS = [
  "astro",
  "hydrogen",
  "nextjs",
  "nuxt",
  "sveltekit",
  "vite",
  "cloudflare-worker",
  "static"
];
const DEFAULT_TOKEN = "YOUR_SITE_TOKEN";
const DEFAULT_SCRIPT_PATH = "/metrics.js";
const DEFAULT_DOMAIN = "example.com";
const FRAMEWORK_LABELS = {
  astro: "Astro",
  hydrogen: "Shopify Hydrogen",
  nextjs: "Next.js",
  nuxt: "Nuxt / Nitro",
  sveltekit: "SvelteKit (Vite)",
  vite: "Vite",
  "cloudflare-worker": "Cloudflare Worker",
  static: "Static / Generic HTML"
};
const FRAMEWORK_GUIDES = {
  astro: "guides/astro.md",
  hydrogen: "guides/shopify-hydrogen.md",
  nextjs: "guides/nextjs.md",
  nuxt: "guides/nuxt.md",
  sveltekit: "guides/vite.md",
  vite: "guides/vite.md",
  "cloudflare-worker": "worker/wrangler.toml",
  static: "README.md"
};
function isSupportedInitFramework(value) {
  return SUPPORTED_INIT_FRAMEWORKS.includes(value);
}
function normalizeScriptPath(scriptPath) {
  const trimmed = (scriptPath ?? DEFAULT_SCRIPT_PATH).trim();
  if (!trimmed) return DEFAULT_SCRIPT_PATH;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}
function normalizeEndpoint(endpoint) {
  const trimmed = (endpoint ?? DEFAULT_ENDPOINT).trim();
  if (!trimmed) return DEFAULT_ENDPOINT;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}
function normalizeDomain(domain) {
  const trimmed = (domain ?? DEFAULT_DOMAIN).trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  return trimmed || DEFAULT_DOMAIN;
}
function buildHtmlBeaconJsonAttr(token, endpoint) {
  return JSON.stringify({
    token,
    send: { to: endpoint }
  }).replace(/'/g, "\\u0027");
}
function buildHtmlScriptTag(scriptPath, token, endpoint) {
  const attr = buildHtmlBeaconJsonAttr(token, endpoint);
  return `<script
  defer
  src="${scriptPath}"
  data-cf-beacon='${attr}'
></script>`;
}
function buildHeadersSnippet(scriptPath = DEFAULT_SCRIPT_PATH) {
  const normalizedPath = normalizeScriptPath(scriptPath);
  return [
    normalizedPath,
    "  Content-Type: application/javascript; charset=utf-8",
    "  Cache-Control: public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
    "  X-Content-Type-Options: nosniff"
  ].join("\n");
}
function findMatchingEntry(entries, candidates) {
  for (const name of candidates) {
    if (entries.has(name)) return name;
  }
  return void 0;
}
function collectDependencies(pkg) {
  const deps = /* @__PURE__ */ new Set();
  if (!pkg) return deps;
  for (const group of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
    if (!group || typeof group !== "object") continue;
    for (const key of Object.keys(group)) {
      deps.add(key);
    }
  }
  return deps;
}
async function readPackageJson(cwd) {
  try {
    const raw = await fs.readFile(path.join(cwd, "package.json"), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
async function listTopLevelEntries(cwd) {
  try {
    const entries = await fs.readdir(cwd);
    return new Set(entries);
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function detectTypeScript(entries, deps, configFile) {
  if (configFile && /\.(?:ts|mts|cts)$/i.test(configFile)) return true;
  if (entries.has("tsconfig.json") || entries.has("tsconfig.app.json")) return true;
  return deps.has("typescript");
}
async function detectProjectFramework(cwd = process.cwd(), overrideFramework) {
  const resolvedCwd = path.resolve(cwd);
  const [pkg, entries] = await Promise.all([
    readPackageJson(resolvedCwd),
    listTopLevelEntries(resolvedCwd)
  ]);
  const deps = collectDependencies(pkg);
  const packageName = pkg && typeof pkg.name === "string" && pkg.name.trim().length > 0 ? pkg.name.trim() : void 0;
  const astroConfig = findMatchingEntry(entries, [
    "astro.config.ts",
    "astro.config.mts",
    "astro.config.mjs",
    "astro.config.js",
    "astro.config.cjs"
  ]);
  const nextConfig = findMatchingEntry(entries, [
    "next.config.ts",
    "next.config.mts",
    "next.config.mjs",
    "next.config.js",
    "next.config.cjs"
  ]);
  const nuxtConfig = findMatchingEntry(entries, [
    "nuxt.config.ts",
    "nuxt.config.mts",
    "nuxt.config.mjs",
    "nuxt.config.js"
  ]);
  const svelteConfig = findMatchingEntry(entries, [
    "svelte.config.ts",
    "svelte.config.js",
    "svelte.config.mjs"
  ]);
  const viteConfig = findMatchingEntry(entries, [
    "vite.config.ts",
    "vite.config.mts",
    "vite.config.mjs",
    "vite.config.js",
    "vite.config.cjs"
  ]);
  const wranglerConfig = findMatchingEntry(entries, [
    "wrangler.toml",
    "wrangler.jsonc",
    "wrangler.json"
  ]);
  const buildDetection = (framework, confidence, reasons, configFile) => {
    const publicDir = framework === "sveltekit" ? "static" : framework === "cloudflare-worker" ? "." : "public";
    return {
      framework,
      label: FRAMEWORK_LABELS[framework],
      confidence,
      reasons,
      ...packageName ? { packageName } : {},
      publicDir,
      ...configFile ? { configFile } : {},
      usesTypeScript: detectTypeScript(entries, deps, configFile)
    };
  };
  if (overrideFramework) {
    const configByFramework = {
      astro: astroConfig,
      hydrogen: viteConfig,
      nextjs: nextConfig,
      nuxt: nuxtConfig,
      sveltekit: svelteConfig ?? viteConfig,
      vite: viteConfig,
      "cloudflare-worker": wranglerConfig,
      static: void 0
    };
    return buildDetection(
      overrideFramework,
      "high",
      [`explicit --framework=${overrideFramework}`],
      configByFramework[overrideFramework]
    );
  }
  if (deps.has("@shopify/hydrogen")) {
    const reasons = ["dependency: @shopify/hydrogen"];
    if (viteConfig) reasons.push(viteConfig);
    return buildDetection("hydrogen", "high", reasons, viteConfig);
  }
  if (astroConfig || deps.has("astro")) {
    const reasons = [];
    if (astroConfig) reasons.push(astroConfig);
    if (deps.has("astro")) reasons.push("dependency: astro");
    return buildDetection(
      "astro",
      astroConfig ? "high" : "medium",
      reasons,
      astroConfig
    );
  }
  if (nuxtConfig || deps.has("nuxt") || deps.has("nitropack")) {
    const reasons = [];
    if (nuxtConfig) reasons.push(nuxtConfig);
    if (deps.has("nuxt")) reasons.push("dependency: nuxt");
    if (deps.has("nitropack")) reasons.push("dependency: nitropack");
    return buildDetection(
      "nuxt",
      nuxtConfig || deps.has("nuxt") ? "high" : "medium",
      reasons,
      nuxtConfig
    );
  }
  if (nextConfig || deps.has("next")) {
    const reasons = [];
    if (nextConfig) reasons.push(nextConfig);
    if (deps.has("next")) reasons.push("dependency: next");
    return buildDetection(
      "nextjs",
      nextConfig ? "high" : "medium",
      reasons,
      nextConfig
    );
  }
  if (svelteConfig || deps.has("@sveltejs/kit")) {
    const reasons = [];
    if (svelteConfig) reasons.push(svelteConfig);
    if (deps.has("@sveltejs/kit")) reasons.push("dependency: @sveltejs/kit");
    return buildDetection(
      "sveltekit",
      svelteConfig ? "high" : "medium",
      reasons,
      viteConfig ?? svelteConfig
    );
  }
  if (viteConfig || deps.has("vite") || deps.has("@react-router/dev")) {
    const reasons = [];
    if (viteConfig) reasons.push(viteConfig);
    if (deps.has("vite")) reasons.push("dependency: vite");
    if (deps.has("@react-router/dev")) reasons.push("dependency: @react-router/dev");
    return buildDetection(
      "vite",
      viteConfig ? "high" : "medium",
      reasons,
      viteConfig
    );
  }
  if (wranglerConfig || deps.has("wrangler") || deps.has("@cloudflare/workers-types")) {
    const reasons = [];
    if (wranglerConfig) reasons.push(wranglerConfig);
    if (deps.has("wrangler")) reasons.push("dependency: wrangler");
    if (deps.has("@cloudflare/workers-types")) reasons.push("dependency: @cloudflare/workers-types");
    return buildDetection(
      "cloudflare-worker",
      wranglerConfig ? "high" : "medium",
      reasons,
      wranglerConfig
    );
  }
  return buildDetection(
    "static",
    "fallback",
    [
      entries.has("public") ? "directory: public/ (no framework config found)" : "no framework config or package dependency matched; using static fallback"
    ]
  );
}
function buildHeadersFileSnippet(publicDir, headersSnippet) {
  const targetPath = path.posix.join(publicDir, "_headers");
  return {
    id: "headers",
    title: "Edge Cache & MIME Headers (_headers)",
    targetPath,
    language: "txt",
    content: `${headersSnippet}
`,
    writeable: true,
    note: "Used by Cloudflare Pages, Netlify, and static edge hosts to serve /metrics.js with immutable-friendly caching and nosniff."
  };
}
function buildAstroSnippets(detection, endpoint, scriptPath, token, headersSnippet) {
  const configTarget = detection.configFile ?? (detection.usesTypeScript ? "astro.config.ts" : "astro.config.mjs");
  const outFile = scriptPath.replace(/^\//, "");
  const configSnippet = [
    `import { defineConfig } from "astro/config";`,
    `import faroAstro from "@roier/faro/astro";`,
    ``,
    `export default defineConfig({`,
    `  integrations: [`,
    `    faroAstro({`,
    `      outFile: ${JSON.stringify(outFile)},`,
    `      endpoint: ${JSON.stringify(endpoint)},`,
    `      fallbackOnNetworkError: true,`,
    `    }),`,
    `  ],`,
    `});`
  ].join("\n");
  const componentSnippet = [
    `---`,
    `import { createBeaconAttributes } from "@roier/faro/astro";`,
    ``,
    `const token = (`,
    `  import.meta.env.PUBLIC_CF_BEACON_TOKEN ??`,
    `  process.env.CF_BEACON_TOKEN ??`,
    `  ${JSON.stringify(token)}`,
    `).trim();`,
    `const isProd = import.meta.env.PROD;`,
    `const attrs = isProd && token ? createBeaconAttributes({ token, endpoint: ${JSON.stringify(endpoint)}, scriptPath: ${JSON.stringify(scriptPath)} }) : null;`,
    `---`,
    ``,
    `{attrs && <script is:inline {...attrs} />}`
  ].join("\n");
  return [
    {
      id: "config",
      title: `Astro Integration (${configTarget})`,
      targetPath: configTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: configSnippet,
      writeable: false,
      note: "Refreshes public/metrics.js during `astro build` and keeps an existing copy if building offline."
    },
    {
      id: "component",
      title: "Strict-CSP Beacon Component (src/components/FaroBeacon.astro)",
      targetPath: "src/components/FaroBeacon.astro",
      language: "astro",
      content: `${componentSnippet}
`,
      writeable: true,
      note: "Render <FaroBeacon /> inside your base layout <head>; `is:inline` preserves `defer` and `data-cf-beacon`."
    },
    buildHeadersFileSnippet(detection.publicDir, headersSnippet)
  ];
}
function buildViteSnippets(detection, endpoint, scriptPath, token, headersSnippet) {
  const isSvelteKit = detection.framework === "sveltekit";
  const configTarget = detection.configFile ?? (detection.usesTypeScript ? "vite.config.ts" : "vite.config.mjs");
  const outFile = scriptPath.replace(/^\//, "");
  const viteConfigLines = [
    `import { defineConfig } from "vite";`,
    ...isSvelteKit ? [`import { sveltekit } from "@sveltejs/kit/vite";`] : [],
    `import faroVite from "@roier/faro/vite";`,
    ``,
    `export default defineConfig({`,
    `  plugins: [`,
    ...isSvelteKit ? [`    sveltekit(),`] : [],
    `    faroVite({`,
    `      outFile: ${JSON.stringify(outFile)},`,
    `      endpoint: ${JSON.stringify(endpoint)},`,
    `      serveInDev: true,`,
    ...isSvelteKit ? [] : [
      `      injectBeacon: {`,
      `        token: process.env.VITE_CF_BEACON_TOKEN ?? ${JSON.stringify(token)},`,
      `        prodOnly: true,`,
      `      },`
    ],
    `    }),`,
    `  ],`,
    `});`
  ].join("\n");
  const snippets = [
    {
      id: "config",
      title: `Vite Plugin Config (${configTarget})`,
      targetPath: configTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: viteConfigLines,
      writeable: false,
      note: isSvelteKit ? "Emits metrics.js in the client bundle (auto-skips SSR) and serves it in `vite dev` / `vite preview`." : "Emits metrics.js on `vite build`, serves it in `vite dev` / `vite preview`, and injects a prod-guarded loader."
    }
  ];
  if (isSvelteKit) {
    snippets.push({
      id: "html",
      title: "SvelteKit App Shell (src/app.html)",
      targetPath: "src/app.html",
      language: "html",
      content: buildHtmlScriptTag(scriptPath, token, endpoint),
      writeable: false,
      note: "Place inside <head> of src/app.html (or gate via hooks.server.ts on production hosts)."
    });
  }
  snippets.push(buildHeadersFileSnippet(detection.publicDir, headersSnippet));
  return snippets;
}
function buildNextJsSnippets(detection, endpoint, scriptPath, token, headersSnippet) {
  const outRel = path.posix.join("public", scriptPath.replace(/^\//, ""));
  const configTarget = detection.configFile ?? (detection.usesTypeScript ? "next.config.ts" : "next.config.mjs");
  const layoutTarget = detection.usesTypeScript ? "app/layout.tsx" : "app/layout.jsx";
  const packageScripts = JSON.stringify(
    {
      scripts: {
        "faro:beacon": `faro --out ${outRel} --endpoint ${endpoint}`,
        prebuild: "npm run faro:beacon"
      }
    },
    null,
    2
  );
  const nextHeadersSnippet = detection.usesTypeScript ? [
    `import type { NextConfig } from "next";`,
    ``,
    `const nextConfig: NextConfig = {`,
    `  async headers() {`,
    `    return [`,
    `      {`,
    `        source: ${JSON.stringify(scriptPath)},`,
    `        headers: [`,
    `          { key: "Content-Type", value: "application/javascript; charset=utf-8" },`,
    `          { key: "Cache-Control", value: "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400" },`,
    `          { key: "X-Content-Type-Options", value: "nosniff" },`,
    `        ],`,
    `      },`,
    `    ];`,
    `  },`,
    `};`,
    ``,
    `export default nextConfig;`
  ].join("\n") : [
    `/** @type {import("next").NextConfig} */`,
    `const nextConfig = {`,
    `  async headers() {`,
    `    return [`,
    `      {`,
    `        source: ${JSON.stringify(scriptPath)},`,
    `        headers: [`,
    `          { key: "Content-Type", value: "application/javascript; charset=utf-8" },`,
    `          { key: "Cache-Control", value: "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400" },`,
    `          { key: "X-Content-Type-Options", value: "nosniff" },`,
    `        ],`,
    `      },`,
    `    ];`,
    `  },`,
    `};`,
    ``,
    `export default nextConfig;`
  ].join("\n");
  const layoutSnippet = [
    `const beaconToken = process.env.NEXT_PUBLIC_CF_BEACON_TOKEN ?? ${JSON.stringify(token)};`,
    `const isProd = process.env.NODE_ENV === "production";`,
    ``,
    `{isProd && beaconToken && (`,
    `  <script`,
    `    defer`,
    `    src=${JSON.stringify(scriptPath)}`,
    `    data-cf-beacon={JSON.stringify({ token: beaconToken, send: { to: ${JSON.stringify(endpoint)} } })}`,
    `  />`,
    `)}`
  ].join("\n");
  return [
    {
      id: "package-scripts",
      title: "Build-Time Script Hook (package.json)",
      targetPath: "package.json",
      language: "json",
      content: packageScripts,
      writeable: false,
      note: "Generates a syntax-checked, polyfill-free public/metrics.js before every `next build`."
    },
    {
      id: "config",
      title: `Response Headers (${configTarget})`,
      targetPath: configTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: nextHeadersSnippet,
      writeable: false
    },
    {
      id: "layout",
      title: `Root Layout Script (${layoutTarget})`,
      targetPath: layoutTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: layoutSnippet,
      writeable: false
    },
    buildHeadersFileSnippet(detection.publicDir, headersSnippet)
  ];
}
function buildHydrogenSnippets(detection, endpoint, scriptPath, token, headersSnippet) {
  const outRel = path.posix.join("public", scriptPath.replace(/^\//, ""));
  const rootTarget = detection.usesTypeScript ? "app/root.tsx" : "app/root.jsx";
  const packageScripts = JSON.stringify(
    {
      scripts: {
        "faro:beacon": `faro --out ${outRel} --endpoint ${endpoint}`,
        prebuild: "npm run faro:beacon"
      }
    },
    null,
    2
  );
  const rootSnippet = [
    `import { useNonce } from "@shopify/hydrogen";`,
    `import { getHydrogenBeaconProps } from "@roier/faro/hydrogen";`,
    ``,
    `// Inside loader({ context, request }):`,
    `const beaconProps = getHydrogenBeaconProps({`,
    `  env: context.env,`,
    `  request,`,
    `  endpoint: ${JSON.stringify(endpoint)},`,
    `  scriptSrc: ${JSON.stringify(scriptPath)},`,
    `  // Fallback when CF_BEACON_TOKEN is not set in env:`,
    `  token: context.env?.CF_BEACON_TOKEN ?? ${JSON.stringify(token)},`,
    `});`,
    ``,
    `// Inside Layout / App JSX:`,
    `const nonce = useNonce();`,
    `{beaconProps && <script {...beaconProps} nonce={nonce} />}`
  ].join("\n");
  return [
    {
      id: "package-scripts",
      title: "Build-Time Script Hook (package.json)",
      targetPath: "package.json",
      language: "json",
      content: packageScripts,
      writeable: false
    },
    {
      id: "root",
      title: `Hydrogen Root Loader & Script (${rootTarget})`,
      targetPath: rootTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: rootSnippet,
      writeable: false,
      note: "Automatically suppresses analytics on localhost, *.myshopify.dev Oxygen previews, and *.run.app."
    },
    buildHeadersFileSnippet(detection.publicDir, headersSnippet)
  ];
}
function buildNuxtSnippets(detection, endpoint, scriptPath, token, headersSnippet) {
  const configTarget = detection.configFile ?? (detection.usesTypeScript ? "nuxt.config.ts" : "nuxt.config.mjs");
  const configSnippet = [
    `import faroNuxt from "@roier/faro/nuxt";`,
    ``,
    `export default defineNuxtConfig({`,
    `  modules: [`,
    `    faroNuxt({`,
    `      scriptPath: ${JSON.stringify(scriptPath)},`,
    `      endpoint: ${JSON.stringify(endpoint)},`,
    `      token: process.env.NUXT_PUBLIC_CF_BEACON_TOKEN ?? ${JSON.stringify(token)},`,
    `      prodOnly: true,`,
    `    }),`,
    `  ],`,
    `});`
  ].join("\n");
  const nitroRouteExt = detection.usesTypeScript ? "ts" : "js";
  const nitroRouteTarget = `server/routes/metrics.js.${nitroRouteExt}`;
  const nitroRouteSnippet = [
    `import { defineEventHandler } from "h3";`,
    `import { createNitroMetricsHandler } from "@roier/faro/nuxt";`,
    ``,
    `export default defineEventHandler(`,
    `  createNitroMetricsHandler({`,
    `    endpoint: ${JSON.stringify(endpoint)},`,
    `    cacheTtlSeconds: 86_400,`,
    `  }),`,
    `);`
  ].join("\n");
  return [
    {
      id: "config",
      title: `Nuxt Module (${configTarget})`,
      targetPath: configTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: configSnippet,
      writeable: false,
      note: "Registers the Nitro virtual route, routeRules headers, prerender route, and head loader automatically."
    },
    {
      id: "nitro-route",
      title: `Alternative Explicit Nitro Route (${nitroRouteTarget})`,
      targetPath: nitroRouteTarget,
      language: detection.usesTypeScript ? "ts" : "js",
      content: `${nitroRouteSnippet}
`,
      writeable: false,
      note: "Use this instead of the Nuxt module if you want manual control inside server/routes/."
    },
    buildHeadersFileSnippet(detection.publicDir, headersSnippet)
  ];
}
function buildCloudflareWorkerSnippets(detection, endpoint, scriptPath, token, domain) {
  const wranglerTarget = detection.configFile ?? "wrangler.toml";
  const routePattern = `${domain}${scriptPath}`;
  const wwwPattern = domain.startsWith("www.") ? null : `www.${domain}${scriptPath}`;
  const routesLines = [
    `  { pattern = ${JSON.stringify(routePattern)}, zone_name = ${JSON.stringify(domain)} },`,
    ...wwwPattern ? [`  { pattern = ${JSON.stringify(wwwPattern)}, zone_name = ${JSON.stringify(domain)} },`] : []
  ];
  const wranglerSnippet = [
    `name = "faro-beacon"`,
    `main = ${detection.usesTypeScript ? `"src/index.ts"` : `"src/index.js"`}`,
    `compatibility_date = "2026-01-01"`,
    ``,
    `routes = [`,
    ...routesLines,
    `]`,
    ``,
    `[vars]`,
    `FARO_PATH = ${JSON.stringify(scriptPath)}`,
    `FARO_ENDPOINT = ${JSON.stringify(endpoint)}`
  ].join("\n");
  const workerEntry = detection.usesTypeScript ? "src/index.ts" : "src/index.js";
  const workerCode = [
    `export { default } from "@roier/faro/worker";`
  ].join("\n");
  return [
    {
      id: "wrangler",
      title: `Cloudflare Worker Routes & Vars (${wranglerTarget})`,
      targetPath: wranglerTarget,
      language: "toml",
      content: `${wranglerSnippet}
`,
      writeable: false,
      note: "The Worker serves Content-Type, Cache-Control, and X-Content-Type-Options: nosniff directly at the edge."
    },
    {
      id: "worker-entry",
      title: `Worker Entrypoint (${workerEntry})`,
      targetPath: workerEntry,
      language: detection.usesTypeScript ? "ts" : "js",
      content: `${workerCode}
`,
      writeable: false
    },
    {
      id: "html",
      title: "First-Party HTML Snippet (<head>)",
      targetPath: "index.html",
      language: "html",
      content: buildHtmlScriptTag(scriptPath, token, endpoint),
      writeable: false
    }
  ];
}
function buildStaticSnippets(detection, endpoint, scriptPath, token, headersSnippet) {
  const outRel = path.posix.join(detection.publicDir, scriptPath.replace(/^\//, ""));
  const packageScripts = JSON.stringify(
    {
      scripts: {
        "faro:beacon": `npx --yes github:roier/faro --out ${outRel} --endpoint ${endpoint}`,
        prebuild: "npm run faro:beacon"
      }
    },
    null,
    2
  );
  return [
    {
      id: "package-scripts",
      title: "Build-Time Beacon Generation (package.json)",
      targetPath: "package.json",
      language: "json",
      content: packageScripts,
      writeable: false
    },
    {
      id: "html",
      title: "First-Party HTML Snippet (<head>)",
      targetPath: "index.html",
      language: "html",
      content: buildHtmlScriptTag(scriptPath, token, endpoint),
      writeable: false
    },
    buildHeadersFileSnippet(detection.publicDir, headersSnippet)
  ];
}
async function generateInitPlan(options = {}) {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const endpoint = normalizeEndpoint(options.endpoint);
  const scriptPath = normalizeScriptPath(options.scriptPath);
  const token = (options.token ?? DEFAULT_TOKEN).trim() || DEFAULT_TOKEN;
  const domain = normalizeDomain(options.domain);
  const detection = await detectProjectFramework(cwd, options.framework);
  const headersSnippet = buildHeadersSnippet(scriptPath);
  const outFileRel = path.posix.join(
    detection.publicDir === "." ? "public" : detection.publicDir,
    scriptPath.replace(/^\//, "")
  );
  let snippets;
  switch (detection.framework) {
    case "astro":
      snippets = buildAstroSnippets(detection, endpoint, scriptPath, token, headersSnippet);
      break;
    case "vite":
    case "sveltekit":
      snippets = buildViteSnippets(detection, endpoint, scriptPath, token, headersSnippet);
      break;
    case "nextjs":
      snippets = buildNextJsSnippets(detection, endpoint, scriptPath, token, headersSnippet);
      break;
    case "hydrogen":
      snippets = buildHydrogenSnippets(detection, endpoint, scriptPath, token, headersSnippet);
      break;
    case "nuxt":
      snippets = buildNuxtSnippets(detection, endpoint, scriptPath, token, headersSnippet);
      break;
    case "cloudflare-worker":
      snippets = buildCloudflareWorkerSnippets(detection, endpoint, scriptPath, token, domain);
      break;
    case "static":
    default:
      snippets = buildStaticSnippets(detection, endpoint, scriptPath, token, headersSnippet);
      break;
  }
  const usesAdapterPkg = detection.framework === "astro" || detection.framework === "vite" || detection.framework === "sveltekit" || detection.framework === "hydrogen" || detection.framework === "nuxt" || detection.framework === "cloudflare-worker";
  const installCommand = usesAdapterPkg ? "npm install --save-dev github:roier/faro" : `npx --yes github:roier/faro --out ${outFileRel} --endpoint ${endpoint}`;
  const buildCommand = detection.framework === "cloudflare-worker" ? "npx wrangler deploy" : detection.framework === "astro" || detection.framework === "vite" || detection.framework === "sveltekit" || detection.framework === "nuxt" ? "npm run build" : `npx faro --out ${outFileRel} --endpoint ${endpoint}`;
  const verifyCommand = `npx --yes github:roier/faro --verify-rum https://${domain} --endpoint ${endpoint}`;
  const nextSteps = [
    `Review the ${detection.label} configuration snippet(s) above and add your Cloudflare Web Analytics site token.`,
    ...detection.framework === "cloudflare-worker" ? [`Deploy the Worker route on https://${domain}${scriptPath} with \`${buildCommand}\`.`] : [
      `Add the \`_headers\` rules (or \`next.config\` headers) so \`${scriptPath}\` is served with \`Content-Type: application/javascript; charset=utf-8\` and \`X-Content-Type-Options: nosniff\`.`,
      `Run \`${buildCommand}\` to generate a polyfill-free \`${scriptPath}\`.`
    ],
    "Disable Cloudflare Edge Web Analytics auto-injection (keeping the site active so `/cdn-cgi/rum` returns `HTTP/2 204`).",
    `Verify live HTML, headers, CSP, and collector with \`${verifyCommand}\`.`
  ];
  return {
    cwd,
    detection,
    endpoint,
    scriptPath,
    token,
    domain,
    guidePath: FRAMEWORK_GUIDES[detection.framework],
    installCommand,
    buildCommand,
    verifyCommand,
    headersSnippet,
    snippets,
    nextSteps
  };
}
async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
async function applyInitPlan(plan, options = {}) {
  const force = options.force ?? false;
  const files = [];
  const written = [];
  const skipped = [];
  for (const snippet of plan.snippets) {
    if (!snippet.writeable) continue;
    const absolutePath = path.resolve(plan.cwd, snippet.targetPath);
    const relativeResolved = path.relative(plan.cwd, absolutePath);
    if (relativeResolved.startsWith("..") || path.isAbsolute(relativeResolved)) {
      throw new Error(`Refusing to write outside project root: ${snippet.targetPath}`);
    }
    const exists = await fileExists(absolutePath);
    if (exists && !force) {
      files.push({
        path: snippet.targetPath,
        absolutePath,
        status: "skipped-exists"
      });
      skipped.push(snippet.targetPath);
      continue;
    }
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, snippet.content, "utf8");
    files.push({
      path: snippet.targetPath,
      absolutePath,
      status: "written"
    });
    written.push(snippet.targetPath);
  }
  return { written, skipped, files };
}
function formatInitPlan(plan, writeResult) {
  const lines = [
    `[faro init] Detected: ${plan.detection.label} (${plan.detection.confidence} confidence)`,
    `  directory  : ${plan.cwd}`,
    `  reasons    : ${plan.detection.reasons.join(", ")}`,
    `  typescript : ${plan.detection.usesTypeScript ? "yes" : "no"}`,
    `  guide      : ${plan.guidePath}`,
    `  install    : ${plan.installCommand}`,
    ""
  ];
  for (const snippet of plan.snippets) {
    lines.push(`--- ${snippet.title} [${snippet.targetPath}] ---`);
    if (snippet.note) {
      lines.push(`# ${snippet.note}`);
    }
    lines.push(snippet.content.trimEnd());
    lines.push("");
  }
  if (writeResult) {
    lines.push("--- Scaffold Files (--write) ---");
    if (writeResult.files.length === 0) {
      lines.push("  (no standalone scaffold files for this target)");
    } else {
      for (const item of writeResult.files) {
        const tag = item.status === "written" ? "WROTE" : "SKIPPED (already exists; pass --force to overwrite)";
        lines.push(`  ${tag}: ${item.path}`);
      }
    }
    lines.push("");
  } else if (plan.snippets.some((s) => s.writeable)) {
    const writeablePaths = plan.snippets.filter((s) => s.writeable).map((s) => s.targetPath).join(", ");
    lines.push(`Tip: Pass --write to scaffold standalone files (${writeablePaths}).`);
    lines.push("");
  }
  lines.push("--- Next Steps ---");
  plan.nextSteps.forEach((step, idx) => {
    lines.push(`  ${idx + 1}. ${step}`);
  });
  return lines.join("\n");
}
export {
  SUPPORTED_INIT_FRAMEWORKS,
  applyInitPlan,
  buildHeadersSnippet,
  detectProjectFramework,
  formatInitPlan,
  generateInitPlan,
  isSupportedInitFramework
};
