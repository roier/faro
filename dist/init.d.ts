export type FaroProjectFramework = "astro" | "hydrogen" | "nextjs" | "nuxt" | "sveltekit" | "vite" | "cloudflare-worker" | "static";
export declare const SUPPORTED_INIT_FRAMEWORKS: readonly FaroProjectFramework[];
export type FaroInitSnippetLanguage = "ts" | "js" | "json" | "toml" | "html" | "astro" | "vue" | "txt";
export interface FaroInitDetection {
    readonly framework: FaroProjectFramework;
    readonly label: string;
    readonly confidence: "high" | "medium" | "fallback";
    readonly reasons: readonly string[];
    readonly packageName?: string;
    readonly publicDir: string;
    readonly configFile?: string;
    readonly usesTypeScript: boolean;
}
export interface FaroInitOptions {
    /** Target project directory (defaults to `process.cwd()`). */
    readonly cwd?: string;
    /** Optional explicit framework override instead of auto-detection. */
    readonly framework?: FaroProjectFramework;
    /** Cloudflare Web Analytics site token placeholder or real token. */
    readonly token?: string;
    /** Same-origin RUM ingest path (default `"/cdn-cgi/rum"`). */
    readonly endpoint?: string;
    /** Public path where the stripped beacon script is served (default `"/metrics.js"`). */
    readonly scriptPath?: string;
    /** Production domain used in Cloudflare Worker route / verify examples (default `"example.com"`). */
    readonly domain?: string;
}
export interface FaroInitSnippet {
    readonly id: string;
    readonly title: string;
    readonly targetPath: string;
    readonly language: FaroInitSnippetLanguage;
    readonly content: string;
    readonly writeable: boolean;
    readonly note?: string;
}
export interface FaroInitPlan {
    readonly cwd: string;
    readonly detection: FaroInitDetection;
    readonly endpoint: string;
    readonly scriptPath: string;
    readonly token: string;
    readonly domain: string;
    readonly guidePath: string;
    readonly installCommand: string;
    readonly buildCommand: string;
    readonly verifyCommand: string;
    readonly headersSnippet: string;
    readonly snippets: readonly FaroInitSnippet[];
    readonly nextSteps: readonly string[];
}
export interface FaroInitApplyOptions {
    /** Overwrite existing standalone scaffold files (default `false`). */
    readonly force?: boolean;
}
export interface FaroInitWriteItem {
    readonly path: string;
    readonly absolutePath: string;
    readonly status: "written" | "skipped-exists";
}
export interface FaroInitWriteResult {
    readonly written: readonly string[];
    readonly skipped: readonly string[];
    readonly files: readonly FaroInitWriteItem[];
}
export declare function isSupportedInitFramework(value: string): value is FaroProjectFramework;
export declare function buildHeadersSnippet(scriptPath?: string): string;
/**
 * Inspects `package.json` and top-level config files in `cwd` to detect the active framework.
 */
export declare function detectProjectFramework(cwd?: string, overrideFramework?: FaroProjectFramework): Promise<FaroInitDetection>;
/**
 * Generates a complete, framework-tailored Faro setup plan (`snippets`, `_headers`, commands, and next steps).
 */
export declare function generateInitPlan(options?: FaroInitOptions): Promise<FaroInitPlan>;
/**
 * Writes safe standalone scaffold files (`writeable: true`) from a `FaroInitPlan` into `plan.cwd`.
 * Never overwrites existing files unless `options.force` is `true`.
 */
export declare function applyInitPlan(plan: FaroInitPlan, options?: FaroInitApplyOptions): Promise<FaroInitWriteResult>;
/**
 * Formats a `FaroInitPlan` (and optional `applyInitPlan()` result) for readable CLI stdout output.
 */
export declare function formatInitPlan(plan: FaroInitPlan, writeResult?: FaroInitWriteResult): string;
