import { type BeaconAudit } from "./strip.js";
export declare const MOBILE_CHROME_UA: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
export type HeaderInput = Headers | Readonly<Record<string, string | number | null | undefined>> | null | undefined;
export type CspInput = string | null | undefined | ReadonlyArray<string | null | undefined>;
export interface CspCheckOptions {
    readonly origin: string;
    readonly scriptPath?: string;
    readonly endpoint?: string;
    readonly hasScriptNonce?: boolean;
}
export interface CspCompatibilityReport {
    readonly present: boolean;
    readonly compatible: boolean;
    readonly scriptAllowed: boolean;
    readonly connectAllowed: boolean;
    readonly issues: string[];
    readonly warnings: string[];
}
export interface MetricsHeadersReport {
    readonly ok: boolean;
    readonly contentType: string;
    readonly contentTypeOk: boolean;
    readonly cacheControl: string;
    readonly cacheControlOk: boolean;
    readonly maxAge: number | null;
    readonly sMaxAge: number | null;
    readonly xContentTypeOptions: string;
    readonly issues: string[];
    readonly warnings: string[];
}
export interface BeaconHtmlInspection {
    readonly hasFirstPartyMetrics: boolean;
    readonly hasEdgeBeacon: boolean;
    readonly hasScriptNonce: boolean;
}
export interface VerifyRumOptions {
    readonly endpoint?: string;
    readonly fetchImpl?: typeof globalThis.fetch;
    readonly timeoutMs?: number;
}
export interface HtmlCheckOutcome {
    readonly url: string;
    readonly status: number;
    readonly ok: boolean;
    readonly hasFirstPartyMetrics: boolean;
    readonly hasEdgeBeacon: boolean;
    readonly csp: CspCompatibilityReport;
    readonly error?: string;
}
export interface ScriptCheckOutcome extends BeaconAudit {
    readonly url: string;
    readonly status: number;
    readonly ok: boolean;
    readonly syntaxValid: boolean;
    readonly headers: MetricsHeadersReport;
    readonly error?: string;
}
export interface RumCollectorOutcome {
    readonly url: string;
    readonly status: number;
    readonly ok: boolean;
    readonly error?: string;
}
export interface VerifyRumReport {
    readonly mode: "rum";
    readonly target: string;
    readonly ok: boolean;
    readonly html: HtmlCheckOutcome;
    readonly script: ScriptCheckOutcome;
    readonly rum: RumCollectorOutcome;
}
/**
 * Extracts Content-Security-Policy values from HTML `<meta http-equiv="Content-Security-Policy">` tags.
 */
export declare function extractMetaCsp(html: string): string[];
/**
 * Parses one or more CSP header/meta strings into directive maps.
 */
export declare function parseCspPolicies(cspInputs: CspInput): Array<Map<string, string[]>>;
/**
 * Checks whether active Content-Security-Policy policies allow loading first-party
 * `/metrics.js` and posting telemetry to same-origin `/cdn-cgi/rum`.
 */
export declare function checkCspCompatibility(cspInputs: CspInput, options: CspCheckOptions): CspCompatibilityReport;
/**
 * Validates HTTP response headers on `/metrics.js` (`Content-Type`, `Cache-Control`,
 * and `X-Content-Type-Options`).
 */
export declare function checkMetricsHeaders(headers: HeaderInput): MetricsHeadersReport;
/**
 * Inspects HTML to confirm first-party `/metrics.js` inclusion, absence of legacy
 * Cloudflare Edge auto-injection, and whether `<script>` carries a CSP `nonce`.
 */
export declare function inspectBeaconHtml(html: string, scriptPath?: string): BeaconHtmlInspection;
/**
 * Runs an end-to-end live verification against a deployed site:
 *  1. Fetches HTML (Mobile Chrome UA) to check `/metrics.js` tag, no Edge auto-injection, and CSP.
 *  2. Fetches `/metrics.js` to validate `Content-Type`, `Cache-Control`, JS syntax, 0 polyfills, and RUM endpoint.
 *  3. Sends `POST /cdn-cgi/rum?` and verifies `HTTP 204`.
 */
export declare function verifyRumEndToEnd(target: string, options?: VerifyRumOptions): Promise<VerifyRumReport>;
