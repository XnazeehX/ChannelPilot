export type Privacy = "private" | "unlisted" | "public" | "scheduled";

export type JobStatus = "queued" | "uploading" | "completed" | "failed" | "cancelled";

export interface Channel {
  id: string;
  title: string;
  handle?: string | null;
  thumbnail?: string | null;
  uploadsPlaylist: string;
  videoCount: number;
  subscriberCount?: number | null;
  viewCount?: number | null;
}

export interface AccountView {
  id: string;
  email: string;
  name: string;
  picture?: string | null;
  channels: Channel[];
  oauthClientId: string;
  oauthProjectId?: string | null;
  connectedAt: string;
  quotaUsed: number;
  quotaLimit: number;
  uploadsUsed: number;
  uploadLimit: number;
}

export interface UploadMetadata {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  privacy: Privacy;
  publishAt?: string | null;
  madeForKids: boolean;
  license: string;
  embeddable: boolean;
  publicStatsViewable: boolean;
  thumbnailPath?: string | null;
  playlistId?: string | null;
  defaultLanguage?: string | null;
  defaultAudioLanguage?: string | null;
  captionFile?: string | null;
  captionLanguage?: string | null;
  captionName?: string | null;
}

export interface Job {
  id: string;
  channelId: string;
  channelTitle: string;
  accountId: string;
  accountEmail: string;
  filePath: string;
  fileName: string;
  fileSize: number;
  metadata: UploadMetadata;
  status: JobStatus;
  progress: number;
  bytesUploaded: number;
  sessionUrl?: string | null;
  videoId?: string | null;
  error?: string | null;
  warnings: string[];
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface SettingsView {
  oauthClientId: string;
  hasClientSecret: boolean;
  oauthProjectId?: string | null;
  cooldownSecs: number;
  quotaLimit: number;
}

export interface QuotaView {
  clientId: string;
  projectId?: string | null;
  units: number;
  limit: number;
  uploads: number;
  uploadLimit: number;
  date: string;
}

export interface StateView {
  appVersion: string;
  dataDir: string;
  settings: SettingsView;
  accounts: AccountView[];
  queue: Job[];
  history: Job[];
  cooldownUntil?: string | null;
  quota: QuotaView[];
}

export interface PickedFile {
  path: string;
  name: string;
  size: number;
  /** Optional one-off details for this file, overriding the batch template. */
  override?: UploadMetadata;
}

export interface LibraryVideo {
  id: string;
  channelId: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  publishedAt: string;
  thumbnail?: string | null;
  privacyStatus: string;
  uploadStatus: string;
  madeForKids?: boolean | null;
  license?: string | null;
  embeddable?: boolean | null;
  publicStatsViewable?: boolean | null;
  publishAt?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  duration?: string | null;
  defaultLanguage?: string | null;
  defaultAudioLanguage?: string | null;
  liveBroadcastContent?: string | null;
}

export interface LibraryView {
  channelId: string;
  videos: LibraryVideo[];
  fetchedAt: string;
  truncated: boolean;
}

export interface PlaylistOption {
  id: string;
  title: string;
  itemCount?: number | null;
}

export interface OAuthClientFile {
  clientId: string;
  clientSecret: string;
  projectId?: string | null;
  clientType: string;
}

export interface ToastMessage {
  id: number;
  kind: "success" | "error" | "info";
  title: string;
  detail?: string;
}

export type PageKey =
  | "overview"
  | "channels"
  | "compose"
  | "queue"
  | "library"
  | "history"
  | "settings";
