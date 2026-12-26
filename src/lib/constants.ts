import { DEFAULT_GENERAL_LIMIT, DEFAULT_UPLOAD_LIMIT, QUOTA_COSTS } from "youtube-quota-meter";
import type { Privacy } from "../types";

export { DEFAULT_GENERAL_LIMIT as DEFAULT_QUOTA_LIMIT, DEFAULT_UPLOAD_LIMIT };

export const MIN_COOLDOWN_SECS = 120;
export const MAX_COOLDOWN_SECS = 3600;
export const DEFAULT_COOLDOWN_SECS = 120;
/** General-quota costs of optional extras attached after an upload. */
export const EST_CAPTION_QUOTA = QUOTA_COSTS.caption;
export const EST_WRITE_QUOTA = QUOTA_COSTS.write;

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "1", label: "Film & Animation" },
  { id: "2", label: "Autos & Vehicles" },
  { id: "10", label: "Music" },
  { id: "15", label: "Pets & Animals" },
  { id: "17", label: "Sports" },
  { id: "18", label: "Short Movies" },
  { id: "19", label: "Travel & Events" },
  { id: "20", label: "Gaming" },
  { id: "21", label: "Videoblogging" },
  { id: "22", label: "People & Blogs" },
  { id: "23", label: "Comedy" },
  { id: "24", label: "Entertainment" },
  { id: "25", label: "News & Politics" },
  { id: "26", label: "Howto & Style" },
  { id: "27", label: "Education" },
  { id: "28", label: "Science & Technology" },
  { id: "29", label: "Nonprofits & Activism" },
];

export const LANGUAGES: { code: string; label: string }[] = [
  { code: "", label: "Not set" },
  { code: "en", label: "English" },
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "es", label: "Spanish" },
  { code: "pt", label: "Portuguese" },
  { code: "pt-BR", label: "Portuguese (Brazil)" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "it", label: "Italian" },
  { code: "nl", label: "Dutch" },
  { code: "pl", label: "Polish" },
  { code: "ru", label: "Russian" },
  { code: "uk", label: "Ukrainian" },
  { code: "tr", label: "Turkish" },
  { code: "ar", label: "Arabic" },
  { code: "hi", label: "Hindi" },
  { code: "id", label: "Indonesian" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese (Simplified)" },
  { code: "zh-TW", label: "Chinese (Traditional)" },
];

export const PRIVACY_OPTIONS: { value: Privacy; label: string; hint: string }[] = [
  { value: "private", label: "Private", hint: "Only you and people you choose can watch." },
  { value: "unlisted", label: "Unlisted", hint: "Anyone with the link can watch." },
  { value: "public", label: "Public", hint: "Everyone can watch right away." },
  { value: "scheduled", label: "Scheduled", hint: "Go public automatically at a set time." },
];

export const LICENSE_OPTIONS = [
  { value: "youtube", label: "Standard YouTube License" },
  { value: "creativeCommon", label: "Creative Commons — Attribution" },
];

export const ACCEPTED_VIDEO_EXTENSIONS = [
  "mp4", "mov", "avi", "mkv", "webm", "flv", "wmv", "m4v", "mpg", "mpeg", "3gp", "ts",
];

export const OAUTH_SETUP_LINKS = {
  library: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
  credentials: "https://console.cloud.google.com/apis/credentials",
  consent: "https://console.cloud.google.com/auth/overview",
  audience: "https://console.cloud.google.com/auth/audience",
  quota: "https://console.cloud.google.com/apis/api/youtube.googleapis.com/quotas",
  permissions: "https://myaccount.google.com/permissions",
};
