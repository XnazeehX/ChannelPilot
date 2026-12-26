/**
 * YouTube Data API v3 quota metering.
 *
 * Google meters two independent daily buckets per Google Cloud project, both resetting at
 * midnight America/Los_Angeles:
 *   - general: 10,000 units/day. `videos.insert`, `captions.insert`, `thumbnails.set`,
 *     `videos.update`, playlist writes, list/search calls, etc. spend general units.
 *   - uploads: 100 uploads/day. `videos.insert` is counted here (1 unit per call) and does NOT
 *     spend general units.
 */
export type QuotaBucket = "general" | "uploads";
export declare const DEFAULT_GENERAL_LIMIT = 10000;
export declare const DEFAULT_UPLOAD_LIMIT = 100;
/** Per-call costs from Google's "Determine quota cost" table. */
export declare const QUOTA_COSTS: {
    /** videos.insert — counted in the separate uploads bucket, not general units. */
    readonly upload: 1;
    /** list calls such as channels.list, playlistItems.list, videos.list. */
    readonly list: 1;
    /** videos.update, thumbnails.set, playlistItems.insert, most write calls. */
    readonly write: 50;
    /** captions.insert. */
    readonly caption: 400;
    /** search.list. */
    readonly search: 100;
};
export interface QuotaSnapshot {
    /** Pacific calendar day the counters belong to, formatted YYYY-MM-DD. */
    day: string;
    generalUsed: number;
    uploadsUsed: number;
}
export interface QuotaMeterOptions {
    generalLimit?: number;
    uploadLimit?: number;
    /** Injectable clock; defaults to `() => new Date()`. */
    now?: () => Date;
    /** Restore persisted counters. Any snapshot from an earlier day is reset to zero. */
    snapshot?: QuotaSnapshot;
}
export interface UploadExtras {
    thumbnail?: boolean;
    captions?: boolean;
    playlist?: boolean;
}
/** Calendar day in America/Los_Angeles (YYYY-MM-DD). Google's quota day boundary. */
export declare function quotaDay(date?: Date): string;
/**
 * General units spent on optional extras attached right after a successful upload.
 * The upload itself costs 1 upload unit; these extras spend general units.
 */
export declare function estimateUploadExtras(extras: UploadExtras): number;
/**
 * Earliest instant after `now` at which the Pacific quota day changes. Implemented by scanning
 * forward then binary-searching to the second, so DST changes need no special cases.
 */
export declare function nextQuotaReset(now?: Date): Date;
/**
 * Tracks both daily YouTube quota buckets against their limits. All methods roll the day over
 * automatically when the Pacific calendar day changes, so a long-lived process needs no timer.
 */
export declare class QuotaMeter {
    readonly generalLimit: number;
    readonly uploadLimit: number;
    private readonly now;
    private state;
    constructor(options?: QuotaMeterOptions);
    /** Resets both buckets if the Pacific calendar day has advanced. Returns true if it did. */
    rollover(): boolean;
    limit(bucket: QuotaBucket): number;
    used(bucket: QuotaBucket): number;
    remaining(bucket: QuotaBucket): number;
    /**
     * Charges `amount` units to `bucket` if the charge fits within today's limit. Returns false and
     * leaves the meter untouched when it would not fit; never partially charges.
     */
    spend(bucket: QuotaBucket, amount?: number): boolean;
    /** Copy of the current counters, after rolling the day over. Safe to persist as JSON. */
    snapshot(): QuotaSnapshot;
    /** Milliseconds until the next midnight Pacific reset. */
    msUntilReset(): number;
}
//# sourceMappingURL=index.d.ts.map