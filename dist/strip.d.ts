export declare const DEFAULT_BEACON_URL: "https://static.cloudflareinsights.com/beacon.min.js";
export declare const DEFAULT_ENDPOINT: "/cdn-cgi/rum";
export declare const LEGACY_TARGETS: readonly ["Array.prototype.at", "Array.prototype.findLast", "Array.prototype.findLastIndex", "Array.prototype.flat", "Array.prototype.flatMap", "Array.prototype.includes", "Array.prototype.toReversed", "Array.prototype.toSorted", "Array.prototype.toSpliced", "String.prototype.at", "String.prototype.startsWith", "String.prototype.endsWith", "String.prototype.includes", "String.prototype.replaceAll", "Object.hasOwn", "Object.fromEntries"];
export type LegacyTarget = (typeof LEGACY_TARGETS)[number];
export type PolyfillPatternKind = "defineProperty" | "ifBlock" | "ternary" | "guardedIife" | "guardedAssign" | "directAssign";
export interface PolyfillMatch {
    /** Target prototype or global property name (e.g. "Array.prototype.at"). */
    readonly target: string;
    /** Syntactic guard pattern that matched and was stripped. */
    readonly kind: PolyfillPatternKind;
    /** UTF-8 byte length of the original matched snippet before stripping. */
    readonly bytes: number;
}
export interface StripOptions {
    /** Same-origin RUM ingest endpoint (default "/cdn-cgi/rum"). */
    readonly endpoint?: string;
}
export interface StripResult {
    readonly code: string;
    readonly originalBytes: number;
    readonly strippedBytes: number;
    readonly savedBytes: number;
    readonly strippedCount: number;
    readonly strippedPolyfills: string[];
    readonly matches: PolyfillMatch[];
    readonly remainingPolyfills: string[];
    readonly endpoint: string;
    readonly hasEndpoint: boolean;
}
export interface BeaconAudit {
    readonly originalBytes: number;
    readonly strippedBytes: number;
    readonly savedBytes: number;
    readonly remainingPolyfills: string[];
    readonly hasEndpoint: boolean;
}
/** Backwards-compatible type aliases for v1.0.x consumers. */
export type StripBeaconOptions = StripOptions;
export type StripBeaconResult = StripResult;
export type AuditBeaconResult = BeaconAudit;
/**
 * Detects any remaining guarded or direct legacy ES polyfills in a beacon source.
 */
export declare function findRemainingPolyfills(source: string): string[];
/**
 * Strips legacy ES polyfills from Cloudflare's beacon.min.js and rewrites the
 * RUM ingest endpoint to a same-origin path (default `/cdn-cgi/rum`).
 */
export declare function stripCloudflareBeacon(source: string, options?: StripOptions): StripResult;
/**
 * Audits a beacon script string and reports byte savings, remaining legacy
 * polyfills, and whether the same-origin RUM endpoint is configured.
 */
export declare function auditBeacon(source: string, options?: StripOptions): BeaconAudit;
