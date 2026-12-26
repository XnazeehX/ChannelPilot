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

export const DEFAULT_GENERAL_LIMIT = 10_000;
export const DEFAULT_UPLOAD_LIMIT = 100;

/** Per-call costs from Google's "Determine quota cost" table. */
export const QUOTA_COSTS = {
  /** videos.insert — counted in the separate uploads bucket, not general units. */
  upload: 1,
  /** list calls such as channels.list, playlistItems.list, videos.list. */
  list: 1,
  /** videos.update, thumbnails.set, playlistItems.insert, most write calls. */
  write: 50,
  /** captions.insert. */
  caption: 400,
  /** search.list. */
  search: 100,
} as const;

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

const PACIFIC_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar day in America/Los_Angeles (YYYY-MM-DD). Google's quota day boundary. */
export function quotaDay(date: Date = new Date()): string {
  return PACIFIC_DAY.format(date);
}

/**
 * General units spent on optional extras attached right after a successful upload.
 * The upload itself costs 1 upload unit; these extras spend general units.
 */
export function estimateUploadExtras(extras: UploadExtras): number {
  let units = 0;
  if (extras.thumbnail) units += QUOTA_COSTS.write;
  if (extras.captions) units += QUOTA_COSTS.caption;
  if (extras.playlist) units += QUOTA_COSTS.write;
  return units;
}

function assertWholeNumber(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
  }
}

function assertBucket(bucket: string): asserts bucket is QuotaBucket {
  if (bucket !== "general" && bucket !== "uploads") {
    throw new RangeError(`unknown quota bucket: ${String(bucket)}`);
  }
}

/**
 * Earliest instant after `now` at which the Pacific quota day changes. Implemented by scanning
 * forward then binary-searching to the second, so DST changes need no special cases.
 */
export function nextQuotaReset(now: Date = new Date()): Date {
  const day = quotaDay(now);
  const step = 15 * 60 * 1000;
  let previous = now.getTime();
  let upper = previous;
  const maxLookahead = 27 * 60 * 60 * 1000;
  while (upper - now.getTime() <= maxLookahead) {
    upper += step;
    if (quotaDay(new Date(upper)) !== day) break;
    previous = upper;
  }
  let lo = previous;
  let hi = upper;
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (quotaDay(new Date(mid)) === day) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}

/**
 * Tracks both daily YouTube quota buckets against their limits. All methods roll the day over
 * automatically when the Pacific calendar day changes, so a long-lived process needs no timer.
 */
export class QuotaMeter {
  readonly generalLimit: number;
  readonly uploadLimit: number;
  private readonly now: () => Date;
  private state: QuotaSnapshot;

  constructor(options: QuotaMeterOptions = {}) {
    const generalLimit = options.generalLimit ?? DEFAULT_GENERAL_LIMIT;
    const uploadLimit = options.uploadLimit ?? DEFAULT_UPLOAD_LIMIT;
    assertWholeNumber("generalLimit", generalLimit);
    assertWholeNumber("uploadLimit", uploadLimit);
    this.generalLimit = generalLimit;
    this.uploadLimit = uploadLimit;
    this.now = options.now ?? (() => new Date());

    if (options.snapshot) {
      assertWholeNumber("snapshot.generalUsed", options.snapshot.generalUsed);
      assertWholeNumber("snapshot.uploadsUsed", options.snapshot.uploadsUsed);
      this.state = {
        day: options.snapshot.day,
        generalUsed: options.snapshot.generalUsed,
        uploadsUsed: options.snapshot.uploadsUsed,
      };
    } else {
      this.state = { day: quotaDay(this.now()), generalUsed: 0, uploadsUsed: 0 };
    }
    this.rollover();
  }

  /** Resets both buckets if the Pacific calendar day has advanced. Returns true if it did. */
  rollover(): boolean {
    const today = quotaDay(this.now());
    if (this.state.day === today) return false;
    this.state = { day: today, generalUsed: 0, uploadsUsed: 0 };
    return true;
  }

  limit(bucket: QuotaBucket): number {
    assertBucket(bucket);
    return bucket === "general" ? this.generalLimit : this.uploadLimit;
  }

  used(bucket: QuotaBucket): number {
    assertBucket(bucket);
    this.rollover();
    return bucket === "general" ? this.state.generalUsed : this.state.uploadsUsed;
  }

  remaining(bucket: QuotaBucket): number {
    return Math.max(0, this.limit(bucket) - this.used(bucket));
  }

  /**
   * Charges `amount` units to `bucket` if the charge fits within today's limit. Returns false and
   * leaves the meter untouched when it would not fit; never partially charges.
   */
  spend(bucket: QuotaBucket, amount: number = 1): boolean {
    assertBucket(bucket);
    assertWholeNumber("amount", amount);
    this.rollover();
    const used = bucket === "general" ? this.state.generalUsed : this.state.uploadsUsed;
    const limit = this.limit(bucket);
    if (used + amount > limit) return false;
    if (bucket === "general") this.state.generalUsed = used + amount;
    else this.state.uploadsUsed = used + amount;
    return true;
  }

  /** Copy of the current counters, after rolling the day over. Safe to persist as JSON. */
  snapshot(): QuotaSnapshot {
    this.rollover();
    return { ...this.state };
  }

  /** Milliseconds until the next midnight Pacific reset. */
  msUntilReset(): number {
    return Math.max(0, nextQuotaReset(this.now()).getTime() - this.now().getTime());
  }
}
