import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GENERAL_LIMIT,
  DEFAULT_UPLOAD_LIMIT,
  QUOTA_COSTS,
  QuotaMeter,
  estimateUploadExtras,
  nextQuotaReset,
  quotaDay,
} from "../dist/index.js";

test("cost table matches Google's quota costs", () => {
  assert.equal(QUOTA_COSTS.upload, 1);
  assert.equal(QUOTA_COSTS.list, 1);
  assert.equal(QUOTA_COSTS.write, 50);
  assert.equal(QUOTA_COSTS.caption, 400);
  assert.equal(QUOTA_COSTS.search, 100);
  assert.equal(DEFAULT_GENERAL_LIMIT, 10_000);
  assert.equal(DEFAULT_UPLOAD_LIMIT, 100);
});

test("quota day rolls at midnight Pacific (UTC-8 in winter)", () => {
  assert.equal(quotaDay(new Date("2026-12-26T07:59:59Z")), "2026-12-25");
  assert.equal(quotaDay(new Date("2026-12-26T08:00:00Z")), "2026-12-26");
});

test("quota day follows Pacific daylight time in summer (UTC-7)", () => {
  assert.equal(quotaDay(new Date("2026-07-01T06:59:59Z")), "2026-06-30");
  assert.equal(quotaDay(new Date("2026-07-01T07:00:00Z")), "2026-07-01");
});

test("spend charges and refuses without partial charges", () => {
  const meter = new QuotaMeter({ generalLimit: 1000 });
  assert.equal(meter.spend("general", QUOTA_COSTS.caption), true);
  assert.equal(meter.used("general"), 400);
  assert.equal(meter.remaining("general"), 600);
  assert.equal(meter.spend("general", 601), false);
  assert.equal(meter.used("general"), 400);
  assert.equal(meter.spend("general", 600), true);
  assert.equal(meter.remaining("general"), 0);
  assert.equal(meter.spend("general", 1), false);
});

test("uploads bucket is independent of general units", () => {
  const meter = new QuotaMeter({ generalLimit: 10_000, uploadLimit: 2 });
  assert.equal(meter.spend("uploads", QUOTA_COSTS.upload), true);
  assert.equal(meter.spend("uploads", QUOTA_COSTS.upload), true);
  assert.equal(meter.spend("uploads", QUOTA_COSTS.upload), false);
  assert.equal(meter.used("general"), 0);
  assert.equal(meter.remaining("general"), 10_000);
});

test("counters reset automatically when the Pacific day changes", () => {
  let now = new Date("2026-12-26T07:00:00Z"); // Dec 25, 23:00 PST
  const meter = new QuotaMeter({ now: () => now, generalLimit: 100 });
  assert.equal(meter.spend("general", 100), true);
  assert.equal(meter.remaining("general"), 0);

  now = new Date("2026-12-26T07:59:59Z"); // still Dec 25 PST
  assert.equal(meter.remaining("general"), 0);

  now = new Date("2026-12-26T08:00:00Z"); // Dec 26, 00:00 PST
  assert.equal(meter.remaining("general"), 100);
  assert.equal(meter.spend("general", 50), true);
  assert.equal(meter.snapshot().day, "2026-12-26");
});

test("snapshot restores same-day counters and drops stale-day counters", () => {
  const now = new Date("2026-12-26T20:00:00Z");
  const restored = new QuotaMeter({
    now: () => now,
    generalLimit: 1000,
    snapshot: { day: "2026-12-26", generalUsed: 450, uploadsUsed: 3 },
  });
  assert.equal(restored.used("general"), 450);
  assert.equal(restored.used("uploads"), 3);

  const stale = new QuotaMeter({
    now: () => now,
    generalLimit: 1000,
    snapshot: { day: "2026-12-25", generalUsed: 450, uploadsUsed: 3 },
  });
  assert.equal(stale.used("general"), 0);
  assert.equal(stale.used("uploads"), 0);
  assert.deepEqual(stale.snapshot(), { day: "2026-12-26", generalUsed: 0, uploadsUsed: 0 });
});

test("snapshot is a copy and cannot mutate the meter", () => {
  const meter = new QuotaMeter();
  meter.spend("general", 10);
  const snap = meter.snapshot();
  snap.generalUsed = 9999;
  assert.equal(meter.used("general"), 10);
});

test("estimateUploadExtras sums general units per optional extra", () => {
  assert.equal(estimateUploadExtras({}), 0);
  assert.equal(estimateUploadExtras({ thumbnail: true }), 50);
  assert.equal(estimateUploadExtras({ captions: true }), 400);
  assert.equal(estimateUploadExtras({ thumbnail: true, captions: true, playlist: true }), 500);
});

test("nextQuotaReset finds midnight Pacific in winter and summer", () => {
  assert.equal(
    nextQuotaReset(new Date("2026-12-26T07:30:00Z")).toISOString(),
    "2026-12-26T08:00:00.000Z",
  );
  assert.equal(
    nextQuotaReset(new Date("2026-07-01T06:30:00Z")).toISOString(),
    "2026-07-01T07:00:00.000Z",
  );
  assert.equal(
    nextQuotaReset(new Date("2026-12-26T08:00:00Z")).toISOString(),
    "2026-12-27T08:00:00.000Z",
  );
});

test("invalid input is rejected", () => {
  const meter = new QuotaMeter();
  assert.throws(() => meter.spend("general", -1), RangeError);
  assert.throws(() => meter.spend("general", 1.5), RangeError);
  assert.throws(() => meter.spend("bogus", 1), RangeError);
  assert.throws(() => new QuotaMeter({ generalLimit: -5 }), RangeError);
  assert.throws(
    () => new QuotaMeter({ snapshot: { day: "2026-12-26", generalUsed: -1, uploadsUsed: 0 } }),
    RangeError,
  );
});
