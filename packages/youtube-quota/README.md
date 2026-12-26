# youtube-quota-meter

Dependency-free YouTube Data API v3 quota metering for Node.js 18+. Tracks the two daily buckets
Google meters per Google Cloud project — the 10,000 general units and the separate 100-upload
bucket — with an automatic reset at midnight America/Los_Angeles.

Extracted from [ChannelPilot](https://github.com/XnazeehX/ChannelPilot), which uses the same cost
model to guard sequential uploads and `videos.insert` calls.

## Install

```bash
npm install youtube-quota-meter
```

## Usage

```ts
import { QuotaMeter, QUOTA_COSTS, estimateUploadExtras } from "youtube-quota-meter";

const meter = new QuotaMeter({ generalLimit: 10_000, uploadLimit: 100 });

if (!meter.spend("uploads", QUOTA_COSTS.upload)) {
  throw new Error("Daily upload bucket exhausted");
}
meter.spend("general", estimateUploadExtras({ thumbnail: true, captions: true }));

console.log(meter.remaining("general")); // 9550
console.log(meter.msUntilReset());
```

Persist and restore across restarts:

```ts
const saved = JSON.parse(await fs.readFile("quota.json", "utf8"));
const meter = new QuotaMeter({ snapshot: saved });
// ...spend during the day...
await fs.writeFile("quota.json", JSON.stringify(meter.snapshot()));
```

A snapshot from an earlier Pacific day is reset to zero on construction.

## API

| Export | Description |
| --- | --- |
| `QuotaMeter` | Tracks `general` and `uploads` buckets. Methods: `spend(bucket, amount)`, `used(bucket)`, `remaining(bucket)`, `limit(bucket)`, `snapshot()`, `rollover()`, `msUntilReset()`. `spend` is all-or-nothing. |
| `QUOTA_COSTS` | `{ upload: 1, list: 1, write: 50, caption: 400, search: 100 }` from Google's quota cost table. |
| `DEFAULT_GENERAL_LIMIT` / `DEFAULT_UPLOAD_LIMIT` | `10000` and `100`. |
| `estimateUploadExtras({ thumbnail, captions, playlist })` | General units for the post-upload extras: 50 for a thumbnail, 400 for captions, 50 for a playlist add. |
| `quotaDay(date?)` | `YYYY-MM-DD` in America/Los_Angeles for a given instant. |
| `nextQuotaReset(date?)` | Next midnight Pacific as a `Date` (DST-safe). |

## Notes

- `videos.insert` is charged to `uploads`, not `general`. Google's docs: 100 uploads/day/project
  by default, independent of the 10,000 general units.
- Limits are configurable per project; the defaults match Google's published numbers.
- Invalid amounts (negative, fractional, unknown bucket) throw `RangeError`; an over-limit spend
  returns `false` and leaves counters untouched.

## License

MIT
