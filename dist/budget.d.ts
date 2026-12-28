export interface BundleBudgetSpec {
    readonly file: string;
    readonly maxRawBytes: number;
    readonly maxGzipBytes: number;
}
export interface ArtifactSizeMetrics {
    readonly rawBytes: number;
    readonly gzipBytes: number;
    readonly brotliBytes: number;
}
export interface ArtifactSizeReport extends ArtifactSizeMetrics {
    readonly file: string;
    readonly maxRawBytes: number;
    readonly maxGzipBytes: number;
    readonly rawUtilizationPct: number;
    readonly gzipUtilizationPct: number;
    readonly ok: boolean;
    readonly violations: readonly string[];
}
export interface BundleBudgetResult {
    readonly ok: boolean;
    readonly artifacts: readonly ArtifactSizeReport[];
    readonly unbudgetedFiles: readonly string[];
    readonly missingFiles: readonly string[];
}
export interface TreeShakeCaseSpec {
    readonly name: string;
    readonly code: string;
    readonly maxBytes: number;
    readonly maxGzipBytes: number;
    readonly forbiddenPatterns?: readonly string[];
    readonly requiredPatterns?: readonly string[];
}
export interface TreeShakeCaseResult {
    readonly name: string;
    readonly bytes: number;
    readonly gzipBytes: number;
    readonly maxBytes: number;
    readonly maxGzipBytes: number;
    readonly ok: boolean;
    readonly violations: readonly string[];
}
export interface TreeShakeResult {
    readonly ok: boolean;
    readonly sideEffectsFlagValid: boolean;
    readonly cases: readonly TreeShakeCaseResult[];
}
export interface BudgetGateReport {
    readonly ok: boolean;
    readonly budgets: BundleBudgetResult;
    readonly treeShaking: TreeShakeResult;
}
export interface BudgetGateOptions {
    readonly rootDir: string;
    readonly budgets?: readonly BundleBudgetSpec[];
    readonly treeShakeCases?: readonly TreeShakeCaseSpec[];
    readonly verifySideEffectsFlag?: boolean;
}
export interface FormatBudgetReportOptions {
    readonly markdown?: boolean;
}
/**
 * Hard raw & gzip byte budgets for every compiled entrypoint in `dist/*.mjs` and `worker/index.js`.
 */
export declare const FARO_BUNDLE_BUDGETS: readonly BundleBudgetSpec[];
/**
 * Tree-shaking assertions verifying zero top-level side effects across all `dist/*.mjs`
 * entrypoints and tight selective-import dead-code elimination ceilings.
 */
export declare const FARO_TREESHAKE_CASES: readonly TreeShakeCaseSpec[];
/**
 * Computes raw, gzip (level 9), and brotli (quality 11) byte sizes for a built artifact.
 */
export declare function measureArtifactSizes(filePath: string): Promise<ArtifactSizeMetrics>;
/**
 * Audits every `dist/*.mjs` artifact and `worker/index.js` against per-entrypoint
 * raw and gzip byte budgets, failing if any entrypoint exceeds its ceiling or is unbudgeted.
 */
export declare function checkBundleBudgets(rootDir: string, budgets?: readonly BundleBudgetSpec[]): Promise<BundleBudgetResult>;
/**
 * Verifies `"sideEffects": false` and runs esbuild tree-shaking assertions across
 * all `dist/*.mjs` entrypoints.
 */
export declare function checkTreeShaking(rootDir: string, cases?: readonly TreeShakeCaseSpec[], verifySideEffectsFlag?: boolean): Promise<TreeShakeResult>;
/**
 * Runs both the per-entrypoint bundle-size budget check and tree-shaking verification.
 */
export declare function runBudgetGate(options: BudgetGateOptions): Promise<BudgetGateReport>;
/**
 * Formats a `BudgetGateReport` as plain text (CLI) or Markdown (`$GITHUB_STEP_SUMMARY`).
 */
export declare function formatBudgetGateReport(report: BudgetGateReport, options?: FormatBudgetReportOptions): string;
