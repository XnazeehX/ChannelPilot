import type { Job, Privacy, StateView, UploadMetadata } from "../types";

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value.toFixed(i === 0 ? 0 : digits)} ${units[i]}`;
}

export function formatNumber(value?: number | null): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatCompact(value?: number | null): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function relativeTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const diff = Date.now() - date.getTime();
  const future = diff < 0;
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return future ? "in a moment" : "just now";
  if (mins < 60) return future ? `in ${mins} min` : `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return future ? `in ${hours} hr` : `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return future ? `in ${days} d` : `${days} d ago`;
  return formatDate(iso);
}

export function channelHandle(handle?: string | null): string {
  if (!handle) return "YouTube channel";
  return handle.startsWith("@") ? handle : `@${handle}`;
}

export function channelInitials(title: string): string {
  const parts = title.replace(/[^a-zA-Z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "YT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function fileStem(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, "");
  const idx = base.lastIndexOf(".");
  return idx > 0 ? base.slice(0, idx) : base;
}

export function baseName(path: string): string {
  return path.replace(/^.*[\\/]/, "");
}

export function expandTitle(template: string, fileName: string): string {
  const raw = template.trim() || "{filename}";
  return raw.replaceAll("{filename}", fileStem(fileName)).slice(0, 100);
}

export function defaultUploadMetadata(): UploadMetadata {
  return {
    title: "{filename}",
    description: "",
    tags: [],
    categoryId: "22",
    privacy: "private",
    publishAt: null,
    madeForKids: false,
    license: "youtube",
    embeddable: true,
    publicStatsViewable: true,
    thumbnailPath: null,
    playlistId: null,
    defaultLanguage: null,
    defaultAudioLanguage: null,
    captionFile: null,
    captionLanguage: null,
    captionName: null,
  };
}

export function privacyLabel(privacy: Privacy): string {
  return privacy.charAt(0).toUpperCase() + privacy.slice(1);
}

export function privacyOfVideo(video: { privacyStatus: string; publishAt?: string | null }): Privacy {
  if (video.privacyStatus === "public") return "public";
  if (video.privacyStatus === "unlisted") return "unlisted";
  if (video.privacyStatus === "private" && video.publishAt) return "scheduled";
  return "private";
}

export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input.split(/[,\n]/)) {
    const tag = raw.trim().replace(/^#/, "").trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

export function jobStatusLabel(job: Job): string {
  switch (job.status) {
    case "queued":
      return "Queued";
    case "uploading":
      return job.progress >= 99.9 ? "Finalizing" : "Uploading";
    case "completed":
      return "Published";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
  }
}

/** Converts an ISO instant to the value format a datetime-local input expects (local time). */
export function toLocalInputValue(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Converts a datetime-local value (local time) into an ISO instant. */
export function fromLocalInputValue(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural ?? `${singular}s`}`;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function isUploadingNow(state: StateView): boolean {
  return state.queue.some((job) => job.status === "uploading");
}

export function formatEta(progress: number, startedAt?: string | null): string {
  if (!startedAt || progress <= 0.5) return "";
  const started = new Date(startedAt).getTime();
  if (Number.isNaN(started)) return "";
  const elapsed = (Date.now() - started) / 1000;
  if (elapsed <= 0) return "";
  const remaining = elapsed * ((100 - progress) / progress);
  if (!Number.isFinite(remaining) || remaining <= 0) return "";
  if (remaining < 60) return `~${Math.ceil(remaining)}s left`;
  return `~${Math.ceil(remaining / 60)} min left`;
}
