export declare const DEFAULT_BEACON_URL: string;
export declare const DEFAULT_ENDPOINT: string;

export interface StripBeaconOptions {
  /** Same-origin RUM ingest endpoint (default "/cdn-cgi/rum") */
  endpoint?: string;
}

export interface StripBeaconResult {
  code: string;
  originalBytes: number;
  strippedBytes: number;
  savedBytes: number;
  strippedCount: number;
  strippedPolyfills: string[];
  remainingPolyfills: string[];
  endpoint: string;
  hasEndpoint: boolean;
}

export interface AuditBeaconResult {
  originalBytes: number;
  strippedBytes: number;
  savedBytes: number;
  remainingPolyfills: string[];
  hasEndpoint: boolean;
}

export declare function findRemainingPolyfills(source: string): string[];

export declare function stripCloudflareBeacon(
  source: string,
  options?: StripBeaconOptions,
): StripBeaconResult;

export declare function auditBeacon(
  source: string,
  options?: StripBeaconOptions,
): AuditBeaconResult;
