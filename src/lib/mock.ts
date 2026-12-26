/**
 * Browser-only demo backend. Used when the UI is opened with `npm run dev` outside Tauri so the
 * interface can be previewed and tested without touching Google or the real app data file.
 */
import type {
  AccountView,
  Channel,
  Job,
  LibraryVideo,
  LibraryView,
  OAuthClientFile,
  PickedFile,
  StateView,
  UploadMetadata,
} from "../types";
import { defaultUploadMetadata, expandTitle, fileStem } from "./format";

function svgUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function avatar(name: string, from: string, to: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="160" height="160" rx="44" fill="url(#g)"/><text x="80" y="99" text-anchor="middle" font-family="Segoe UI,Arial" font-size="62" font-weight="800" fill="#081016" letter-spacing="-2">${initials}</text></svg>`,
  );
}

function thumb(title: string, kicker: string, from: string, to: string, accent: string): string {
  const words = title.split(" ");
  const line1 = words.slice(0, Math.max(2, Math.ceil(words.length / 2))).join(" ");
  const line2 = words.slice(Math.max(2, Math.ceil(words.length / 2))).join(" ");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient><radialGradient id="r" cx="0.82" cy="0.18" r="0.7"><stop stop-color="${accent}" stop-opacity="0.75"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs><rect width="640" height="360" fill="url(#g)"/><rect width="640" height="360" fill="url(#r)"/><circle cx="540" cy="268" r="130" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="28"/><circle cx="540" cy="268" r="68" fill="#ffffff" fill-opacity="0.12"/><rect x="42" y="38" rx="18" width="${Math.min(kicker.length * 12 + 44, 320)}" height="42" fill="#06090f" fill-opacity="0.7"/><text x="64" y="67" font-family="Segoe UI,Arial" font-size="20" font-weight="700" fill="${accent}" letter-spacing="2">${esc(kicker.toUpperCase())}</text><text x="42" y="196" font-family="Segoe UI,Arial" font-size="50" font-weight="800" fill="#ffffff" letter-spacing="-1.5">${esc(line1)}</text><text x="42" y="252" font-family="Segoe UI,Arial" font-size="50" font-weight="800" fill="#ffffff" letter-spacing="-1.5">${esc(line2)}</text></svg>`,
  );
}

function makeChannel(id: string, title: string, handle: string, from: string, to: string, uploads: number, subs: number, views: number, uploadsPlaylist: string): Channel {
  return {
    id,
    title,
    handle,
    thumbnail: avatar(title, from, to),
    uploadsPlaylist,
    videoCount: uploads,
    subscriberCount: subs,
    viewCount: views,
  };
}

const channelMaya = makeChannel("UCmaya01", "Maya Makes", "@mayamakes", "#5eead4", "#0ea5a0", 128, 48200, 3120000, "UUmaya01");
const channelAtlas = makeChannel("UCatlas02", "Atlas After Hours", "@atlasafterhours", "#ffb86b", "#f0563a", 64, 21600, 1240000, "UUatlas02");
const channelMina = makeChannel("UCmina03", "Mina Chats", "@minachats", "#a5b4fc", "#7c5cf0", 39, 8900, 410000, "UUmina03");

export function getInitialVideoLibrary(channelId: string): LibraryVideo[] {
  const channel = channelId === "UCmaya01" ? channelMaya : channelId === "UCatlas02" ? channelAtlas : channelMina;
  if (!channel) return [];
  const palettes: Record<string, [string, string, string, string][]> = {
    UCmaya01: [
      ["#0f2f33", "#134e4a", "#5eead4", "WORKSHOP"],
      ["#1f2937", "#0f172a", "#fbbf24", "BUILD LOG"],
      ["#312e81", "#1e1b4b", "#a5b4fc", "STUDIO TOUR"],
      ["#3f1d2e", "#1f1020", "#fb7185", "FAVOURITES"],
    ],
    UCatlas02: [
      ["#2b1a12", "#1a0f0c", "#ffb86b", "ESSAY"],
      ["#1c2541", "#0b132b", "#7dd3fc", "FIELD NOTES"],
      ["#3b1f1a", "#1a0d0a", "#fca5a5", "DEEP DIVE"],
      ["#1f2a1c", "#0d150c", "#bef264", "GUIDE"],
    ],
    UCmina03: [
      ["#231942", "#120b2e", "#c4b5fd", "PODCAST"],
      ["#2d1b3d", "#170d20", "#f0abfc", "Q&A"],
      ["#1e1b4b", "#0f0d2e", "#93c5fd", "DISCUSSION"],
      ["#33241a", "#1a120d", "#fdba74", "STORY"],
    ],
  };
  const colors = palettes[channelId] ?? palettes.UCmaya01;
  const titles: Record<string, string[]> = {
    UCmaya01: [
      "I built a tiny workshop in 48 hours",
      "5 tools that changed how I work",
      "Studio tour: every corner explained",
      "My favourite builds of the year",
    ],
    UCatlas02: [
      "Why night trains still matter",
      "The city that erased its river",
      "A short history of the weekend",
      "How to read an old map",
    ],
    UCmina03: [
      "Episode 12: Starting over, quietly",
      "Answering your questions about burnout",
      "The books that rewired my brain",
      "A story about moving home",
    ],
  };
  const list = titles[channelId] ?? titles.UCmaya01;
  return list.map((title, index) => ({
    id: `${channelId.replace("UC", "vid")}${index + 1}`,
    channelId,
    title,
    description: `${title}\n\nThanks for watching. Subscribe for a new episode every week.\n\nChapters:\n0:00 Intro\n0:45 The idea\n3:10 What I learned`,
    tags: ["channelpilot", channel.handle?.replace("@", "") ?? "youtube", "creator"],
    categoryId: channelId === "UCatlas02" ? "27" : "22",
    publishedAt: new Date(Date.now() - (index * 6 + 2) * 86400000).toISOString(),
    thumbnail: thumb(title, colors[index][3], colors[index][0], colors[index][1], colors[index][2]),
    privacyStatus: index === 2 ? "unlisted" : "public",
    uploadStatus: "processed",
    madeForKids: false,
    license: "youtube",
    embeddable: true,
    publicStatsViewable: true,
    publishAt: null,
    views: [48200, 12900, 3400, 76100][index] ?? 1000,
    likes: [3100, 880, 210, 5200][index] ?? 50,
    comments: [142, 63, 18, 301][index] ?? 4,
    duration: ["PT8M42S", "PT5M18S", "PT12M05S", "PT6M31S"][index] ?? "PT5M",
    defaultLanguage: "en",
    defaultAudioLanguage: null,
    liveBroadcastContent: "none",
  }));
}

type JobSeed = Partial<Omit<Job, "metadata">> &
  Pick<Job, "id" | "channelId" | "channelTitle" | "accountEmail" | "fileName" | "fileSize" | "status"> & {
    metadata?: Partial<UploadMetadata>;
  };

function makeJob(partial: JobSeed): Job {
  const now = Date.now();
  const meta: UploadMetadata = {
    ...defaultUploadMetadata(),
    title: "{filename}",
    description: "In this episode we take a closer look at the process, the tools, and what comes next.\n\nChapters\n0:00 Intro\n0:40 Getting started\n4:12 Results",
    tags: ["behind the scenes", "creator", "tutorial"],
    categoryId: partial.channelId === "UCatlas02" ? "27" : "22",
    privacy: "scheduled",
    publishAt: new Date(now + 5 * 3600000).toISOString(),
    thumbnailPath: "C:\\Users\\Demo\\Videos\\thumbnails\\episode-cover.jpg",
    captionFile: "C:\\Users\\Demo\\Videos\\captions\\episode-en.srt",
    captionLanguage: "en",
    captionName: "English",
    defaultLanguage: "en",
    ...(partial.metadata ?? {}),
  };
  return {
    id: partial.id,
    channelId: partial.channelId,
    channelTitle: partial.channelTitle,
    accountId: partial.accountId ?? "acct-maya",
    accountEmail: partial.accountEmail,
    filePath: `C:\\Users\\Demo\\Videos\\${partial.fileName}`,
    fileName: partial.fileName,
    fileSize: partial.fileSize,
    metadata: meta,
    status: partial.status,
    progress: partial.progress ?? 0,
    bytesUploaded: partial.bytesUploaded ?? 0,
    sessionUrl: null,
    videoId: partial.videoId ?? null,
    error: partial.error ?? null,
    warnings: partial.warnings ?? [],
    createdAt: new Date(now - 7200000).toISOString(),
    updatedAt: new Date(now - 60000).toISOString(),
    startedAt: partial.startedAt ?? null,
    completedAt: partial.completedAt ?? null,
  };
}

function freshState(empty: boolean): StateView {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (empty) {
    return {
      appVersion: "1.0.0",
      dataDir: "C:\\Users\\Demo\\AppData\\Roaming\\ChannelPilot",
      settings: { oauthClientId: "", hasClientSecret: false, oauthProjectId: null, cooldownSecs: 120, quotaLimit: 10000 },
      accounts: [],
      queue: [],
      history: [],
      cooldownUntil: null,
      quota: [],
    };
  }
  const accounts: AccountView[] = [
    {
      id: "acct-maya",
      email: "maya.makes.studio@gmail.com",
      name: "Maya Chen",
      picture: avatar("Maya Chen", "#5eead4", "#0f766e"),
      channels: [channelMaya, channelAtlas],
      oauthClientId: "482913650221-demo.apps.googleusercontent.com",
      oauthProjectId: "channelpilot-studio",
      connectedAt: new Date(now - 12 * 86400000).toISOString(),
      quotaUsed: 4853,
      quotaLimit: 10000,
      uploadsUsed: 12,
      uploadLimit: 100,
    },
    {
      id: "acct-mina",
      email: "mina.chats.podcast@gmail.com",
      name: "Mina Patel",
      picture: avatar("Mina Patel", "#a5b4fc", "#6d28d9"),
      channels: [channelMina],
      oauthClientId: "482913650221-demo.apps.googleusercontent.com",
      oauthProjectId: "channelpilot-studio",
      connectedAt: new Date(now - 3 * 86400000).toISOString(),
      quotaUsed: 4853,
      quotaLimit: 10000,
      uploadsUsed: 12,
      uploadLimit: 100,
    },
  ];

  const uploading = makeJob({
    id: "job-uploading",
    channelId: channelMaya.id,
    channelTitle: channelMaya.title,
    accountEmail: accounts[0].email,
    fileName: "studio-tour-final.mp4",
    fileSize: 384 * 1024 * 1024,
    status: "uploading",
    progress: 64.4,
    bytesUploaded: Math.round(384 * 1024 * 1024 * 0.644),
    startedAt: new Date(now - 52000).toISOString(),
    metadata: { title: "Studio tour — every corner explained".replace("—", "-"), privacy: "scheduled" },
  });

  const queue: Job[] = [
    uploading,
    makeJob({
      id: "job-q2",
      channelId: channelAtlas.id,
      channelTitle: channelAtlas.title,
      accountEmail: accounts[0].email,
      fileName: "night-trains-essay.mp4",
      fileSize: 512 * 1024 * 1024,
      status: "queued",
      metadata: { title: "Why night trains still matter", privacy: "public" },
    }),
    makeJob({
      id: "job-q3",
      channelId: channelMina.id,
      channelTitle: channelMina.title,
      accountEmail: accounts[1].email,
      fileName: "episode-13-starting-over.mp4",
      fileSize: 268 * 1024 * 1024,
      status: "queued",
      accountId: "acct-mina",
      metadata: { title: "Episode 13: Starting over, quietly", privacy: "private", publishAt: null },
    }),
  ];

  const history: Job[] = [
    makeJob({
      id: "job-h1",
      channelId: channelMaya.id,
      channelTitle: channelMaya.title,
      accountEmail: accounts[0].email,
      fileName: "five-tools-i-love.mp4",
      fileSize: 214 * 1024 * 1024,
      status: "completed",
      progress: 100,
      bytesUploaded: 214 * 1024 * 1024,
      videoId: "vidmaya2",
      completedAt: new Date(now - 3600000).toISOString(),
      metadata: { title: "5 tools that changed how I work", privacy: "public", publishAt: null },
    }),
    makeJob({
      id: "job-h2",
      channelId: channelAtlas.id,
      channelTitle: channelAtlas.title,
      accountEmail: accounts[0].email,
      fileName: "city-erased-river.mp4",
      fileSize: 448 * 1024 * 1024,
      status: "completed",
      progress: 100,
      bytesUploaded: 448 * 1024 * 1024,
      videoId: "vidatlas2",
      completedAt: new Date(now - 5 * 3600000).toISOString(),
      metadata: { title: "The city that erased its river", privacy: "public", publishAt: null },
      warnings: ["Thumbnail wasn't set: the image must be 1280×720 or larger."],
    }),
    makeJob({
      id: "job-h3",
      channelId: channelMina.id,
      channelTitle: channelMina.title,
      accountEmail: accounts[1].email,
      fileName: "q-and-a-raw-cut.mp4",
      fileSize: 198 * 1024 * 1024,
      status: "failed",
      progress: 12.5,
      completedAt: new Date(now - 26 * 3600000).toISOString(),
      error: "Upload failed after several retries. The request to Google timed out. Check your connection and try again.",
      accountId: "acct-mina",
      metadata: { title: "Q&A: the raw cut", privacy: "unlisted", publishAt: null },
    }),
  ];

  return {
    appVersion: "1.0.0",
    dataDir: "C:\\Users\\Demo\\AppData\\Roaming\\ChannelPilot",
    settings: {
      oauthClientId: "482913650221-demo.apps.googleusercontent.com",
      hasClientSecret: true,
      oauthProjectId: "channelpilot-studio",
      cooldownSecs: 120,
      quotaLimit: 10000,
    },
    accounts,
    queue,
    history,
    cooldownUntil: new Date(now + 68000).toISOString(),
    quota: [{ clientId: "482913650221-demo.apps.googleusercontent.com", projectId: "channelpilot-studio", units: 4853, limit: 10000, uploads: 12, uploadLimit: 100, date: today }],
  };
}

const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
let state: StateView = freshState(params?.get("demo") === "empty");
let mockLibraries: Record<string, LibraryView> = {};
let uploadCounter = 0;
let nextVideoCounter = 1;
const cooldownTask = setTimeout(() => undefined, 0);
void cooldownTask;

function delay<T>(value: T, ms = 220): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function fail(message: string): never {
  throw new Error(message);
}

function snapshot(): StateView {
  return clone(state);
}

function refreshQuota(): void {
  const today = new Date().toISOString().slice(0, 10);
  for (const usage of state.quota) {
    if (usage.date !== today) {
      usage.date = today;
      usage.units = 0;
      usage.uploads = 0;
    }
  }
  for (const account of state.accounts) {
    const usage = state.quota.find((q) => q.clientId === account.oauthClientId);
    account.quotaUsed = usage?.units ?? 0;
    account.quotaLimit = state.settings.quotaLimit;
    account.uploadsUsed = usage?.uploads ?? 0;
    account.uploadLimit = usage?.uploadLimit ?? 100;
  }
}

function addHistory(job: Job): void {
  state.queue = state.queue.filter((j) => j.id !== job.id);
  state.history.unshift(job);
  state.history = state.history.slice(0, 120);
}

function findChannel(channelId: string): { account: AccountView; channel: Channel } | null {
  for (const account of state.accounts) {
    const channel = account.channels.find((c) => c.id === channelId);
    if (channel) return { account, channel };
  }
  return null;
}

function libraryFor(channelId: string, refresh: boolean): LibraryView {
  if (!refresh && mockLibraries[channelId]) return clone(mockLibraries[channelId]);
  const view: LibraryView = {
    channelId,
    videos: clone(getInitialVideoLibrary(channelId)),
    fetchedAt: new Date().toISOString(),
    truncated: false,
  };
  mockLibraries[channelId] = view;
  return clone(view);
}

function makePickedFiles(prefix = "new-upload"): PickedFile[] {
  uploadCounter += 1;
  const names = ["workshop-reset-final.mp4", "tools-i-actually-use.mp4", "behind-the-scenes-cut.mp4"];
  return names.map((name, i) => ({
    path: `C:\\Users\\Demo\\Videos\\${prefix}-${uploadCounter}-${name}`,
    name,
    size: (180 + i * 96 + uploadCounter * 7) * 1024 * 1024,
  }));
}

function sampleClientFile(): OAuthClientFile {
  return {
    clientId: `739201554812-demo${Math.floor(Math.random() * 900 + 100)}.apps.googleusercontent.com`,
    clientSecret: "GOCSPX-demo-secret-not-real",
    projectId: "channelpilot-new-project",
    clientType: "installed",
  };
}

function resolveMetadata(template: UploadMetadata, fileName: string): UploadMetadata {
  const stem = fileStem(fileName);
  const meta: UploadMetadata = { ...template, title: expandTitle(template.title, fileName) };
  if (meta.title.length > 100) fail("Title must be 100 characters or fewer.");
  if (meta.title.includes("<") || meta.title.includes(">")) fail("Title can't contain < or >.");
  if (meta.description.length > 5000) fail("Description must be 5000 characters or fewer.");
  if (meta.description.includes("<") || meta.description.includes(">")) fail("Description can't contain < or >.");
  const tags = [...new Set(meta.tags.map((t) => t.trim().replace(/^#/, "").trim()).filter(Boolean))];
  const tagChars = tags.reduce((sum, tag) => sum + tag.length + 3, 0);
  if (tags.some((t) => t.length > 100)) fail("Each tag must be 100 characters or fewer.");
  if (tagChars > 500) fail(`Tags are too long (${tagChars} characters including separators). YouTube allows about 500.`);
  meta.tags = tags;
  if (meta.privacy === "scheduled") {
    if (!meta.publishAt) fail("Pick a date and time for scheduled publishing.");
    if (new Date(meta.publishAt).getTime() <= Date.now() + 60000) fail("Scheduled publish time must be at least a minute in the future.");
    meta.publishAt = new Date(new Date(meta.publishAt).setMilliseconds(0)).toISOString().replace(".000Z", "Z");
  } else {
    meta.publishAt = null;
  }
  if (meta.captionFile && !meta.captionLanguage) fail("Add a language code (for example 'en') for the subtitle file.");
  if (!meta.captionFile) {
    meta.captionLanguage = null;
    meta.captionName = null;
  }
  meta.defaultLanguage = meta.defaultLanguage || null;
  meta.defaultAudioLanguage = meta.defaultAudioLanguage || null;
  meta.playlistId = meta.playlistId || null;
  meta.thumbnailPath = meta.thumbnailPath || null;
  meta.captionFile = meta.captionFile || null;
  void stem;
  return meta;
}

function simulateUploadCompletion(job: Job, video: LibraryVideo): void {
  job.status = "completed";
  job.progress = 100;
  job.bytesUploaded = job.fileSize;
  job.videoId = video.id;
  job.completedAt = new Date().toISOString();
  job.updatedAt = job.completedAt;
  job.sessionUrl = null;
  addHistory(job);
  // Uploads count in their own daily bucket, not in the general quota units.
  state.quota.forEach((q) => (q.uploads += 1));
  refreshQuota();
  const existing = mockLibraries[job.channelId]?.videos ?? clone(getInitialVideoLibrary(job.channelId));
  mockLibraries[job.channelId] = {
    channelId: job.channelId,
    videos: [video, ...existing],
    fetchedAt: new Date().toISOString(),
    truncated: false,
  };
}

const handlers: Record<string, (args: Record<string, unknown>) => Promise<unknown> | unknown> = {
  get_app_state: () => {
    refreshQuota();
    return snapshot();
  },
  save_oauth_settings: (args) => {
    const clientId = String(args.clientId ?? "").trim();
    const clientSecret = String(args.clientSecret ?? "").trim();
    const projectId = String(args.projectId ?? "").trim();
    if (!clientId.endsWith(".apps.googleusercontent.com")) fail("That doesn't look like a Google OAuth client ID. It should end with .apps.googleusercontent.com.");
    if (clientId !== state.settings.oauthClientId && !clientSecret) fail("You changed the client ID, so enter its OAuth client secret as well.");
    if (!state.settings.hasClientSecret && !clientSecret) fail("Enter the OAuth client secret that Google gave you.");
    state.settings.oauthClientId = clientId;
    if (clientSecret) state.settings.hasClientSecret = true;
    state.settings.oauthProjectId = projectId || null;
    return snapshot();
  },
  save_general_settings: (args) => {
    const cooldown = Number(args.cooldownSecs);
    const limit = Number(args.quotaLimit);
    if (cooldown < 120 || cooldown > 3600) fail("The gap between uploads must be between 120 seconds and 3600 seconds.");
    if (limit < 1000 || limit > 100000000) fail("Daily quota limit should be between 1,000 and 100,000,000 units.");
    state.settings.cooldownSecs = cooldown;
    state.settings.quotaLimit = limit;
    refreshQuota();
    return snapshot();
  },
  pick_oauth_client_file: () => delay(sampleClientFile(), 300),
  pick_video_files: (args) => delay(makePickedFiles(String(args.prefix ?? "new-upload")), 350),
  pick_single_file: (args) => {
    const kind = String(args.kind ?? "");
    if (kind === "thumbnail") return delay("C:\\Users\\Demo\\Videos\\thumbnails\\new-cover.jpg", 250);
    return delay("C:\\Users\\Demo\\Videos\\captions\\new-episode-en.srt", 250);
  },
  connect_google_account: () => {
    if (!state.settings.hasClientSecret) fail("Add your Google OAuth client ID and secret in Settings before connecting an account.");
    return delay(snapshot(), 650).then(() => {
      uploadCounter += 1;
      const n = state.accounts.length + 1;
      const channel = makeChannel(`UCdemo${n}`, `New Creator ${n}`, `@newcreator${n}`, "#f0abfc", "#7c3aed", 3, 120, 840, `UUdemo${n}`);
      const account: AccountView = {
        id: `acct-demo-${n}`,
        email: `creator.account.${n}@gmail.com`,
        name: `Creator ${n}`,
        picture: avatar(`Creator ${n}`, "#f0abfc", "#7c3aed"),
        channels: [channel],
        oauthClientId: state.settings.oauthClientId,
        oauthProjectId: state.settings.oauthProjectId,
        connectedAt: new Date().toISOString(),
        quotaUsed: 0,
        quotaLimit: state.settings.quotaLimit,
        uploadsUsed: 0,
        uploadLimit: 100,
      };
      state.accounts.push(account);
      refreshQuota();
      return snapshot();
    });
  },
  sync_account_channels: () => delay(snapshot(), 400),
  disconnect_account: (args) => {
    const id = String(args.accountId);
    state.accounts = state.accounts.filter((a) => a.id !== id);
    for (const job of state.queue.filter((j) => j.accountId === id)) {
      addHistory({ ...job, status: "cancelled", error: "Cancelled because the Google account was disconnected.", completedAt: new Date().toISOString() });
    }
    return snapshot();
  },
  disconnect_channel: (args) => {
    const id = String(args.channelId);
    for (const account of state.accounts) {
      account.channels = account.channels.filter((c) => c.id !== id);
      for (const job of state.queue.filter((j) => j.channelId === id)) {
        addHistory({ ...job, status: "cancelled", error: "Cancelled because the channel was disconnected.", completedAt: new Date().toISOString() });
      }
    }
    state.accounts = state.accounts.filter((a) => a.channels.length > 0);
    return snapshot();
  },
  add_to_queue: (args) => {
    const channelId = String(args.channelId);
    const files = args.files as string[];
    const metadata = args.metadata as UploadMetadata;
    const found = findChannel(channelId);
    if (!found) fail("That channel is no longer connected. Pick another channel.");
    if (!files?.length) fail("Choose at least one video file to upload.");
    const jobs: Job[] = files.map((path) => {
      const fileName = path.replace(/^.*[\\/]/, "");
      const meta = resolveMetadata(metadata, fileName);
      const now = new Date().toISOString();
      const size = Math.round((160 + Math.random() * 420) * 1024 * 1024);
      return {
        id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        channelId,
        channelTitle: found.channel.title,
        accountId: found.account.id,
        accountEmail: found.account.email,
        filePath: path,
        fileName,
        fileSize: size,
        metadata: meta,
        status: "queued",
        progress: 0,
        bytesUploaded: 0,
        sessionUrl: null,
        videoId: null,
        error: null,
        warnings: [],
        createdAt: now,
        updatedAt: now,
        startedAt: null,
        completedAt: null,
      };
    });
    state.queue.push(...jobs);
    return snapshot();
  },
  update_job: (args) => {
    const job = state.queue.find((j) => j.id === args.jobId);
    if (!job) fail("That upload is no longer in the active queue.");
    if (job.status !== "queued") fail("This upload is already in progress. Cancel it before editing.");
    job.metadata = resolveMetadata(args.metadata as UploadMetadata, job.fileName);
    job.updatedAt = new Date().toISOString();
    return snapshot();
  },
  remove_job: (args) => {
    const job = state.queue.find((j) => j.id === args.jobId);
    if (!job) fail("That upload is no longer in the queue.");
    if (job.status === "uploading") fail("This upload is in progress. Cancel it instead of removing it.");
    state.queue = state.queue.filter((j) => j.id !== args.jobId);
    return snapshot();
  },
  move_job: (args) => {
    const index = state.queue.findIndex((j) => j.id === args.jobId);
    if (index < 0) fail("That upload is no longer in the queue.");
    if (state.queue[index].status !== "queued") fail("An upload in progress can't be reordered.");
    const target = args.direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= state.queue.length) return snapshot();
    if (state.queue[target].status !== "queued") fail("You can't move an upload ahead of the one currently uploading.");
    [state.queue[index], state.queue[target]] = [state.queue[target], state.queue[index]];
    return snapshot();
  },
  cancel_job: (args) => {
    const job = state.queue.find((j) => j.id === args.jobId);
    if (!job) fail("That upload is no longer in the active queue.");
    addHistory({ ...job, status: "cancelled", error: "Cancelled by you.", completedAt: new Date().toISOString() });
    return snapshot();
  },
  retry_job: (args) => {
    const previous = state.history.find((j) => j.id === args.jobId);
    if (!previous) fail("That history entry no longer exists.");
    const found = findChannel(previous.channelId);
    if (!found) fail("That channel is no longer connected. Reconnect it, then add the video again.");
    const now = new Date().toISOString();
    state.queue.push({
      ...clone(previous),
      id: `job-retry-${Date.now()}`,
      accountId: found.account.id,
      accountEmail: found.account.email,
      channelTitle: found.channel.title,
      status: "queued",
      progress: 0,
      bytesUploaded: 0,
      videoId: null,
      error: null,
      warnings: [],
      sessionUrl: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
    });
    return snapshot();
  },
  clear_history: () => {
    state.history = [];
    return snapshot();
  },
  get_channel_videos: (args) => {
    const channelId = String(args.channelId);
    if (!findChannel(channelId)) fail("That channel is no longer connected. Pick another channel.");
    return delay(libraryFor(channelId, Boolean(args.refresh)), 420);
  },
  list_playlists: (args) => {
    const channelId = String(args.channelId);
    if (channelId === "UCmaya01") {
      return delay([
        { id: "PLmayaWorkshop", title: "Workshop builds", itemCount: 12 },
        { id: "PLmayaFavourites", title: "Favourite tools", itemCount: 7 },
      ]);
    }
    if (channelId === "UCatlas02") return delay([{ id: "PLatlasEssays", title: "Video essays", itemCount: 21 }]);
    return delay([]);
  },
  update_video: (args) => {
    const found = findChannel(String(args.channelId));
    if (!found) fail("That channel is no longer connected.");
    const view = libraryFor(String(args.channelId), false);
    const index = view.videos.findIndex((v) => v.id === args.videoId);
    if (index < 0) fail("YouTube couldn't find that resource: video not found.");
    const meta = resolveMetadata(args.metadata as UploadMetadata, "video");
    const current = view.videos[index];
    const updated: LibraryVideo = {
      ...current,
      title: meta.title,
      description: meta.description,
      tags: meta.tags,
      categoryId: meta.categoryId,
      privacyStatus: meta.privacy === "unlisted" ? "unlisted" : meta.privacy === "public" ? "public" : "private",
      publishAt: meta.privacy === "scheduled" ? meta.publishAt ?? null : null,
      madeForKids: meta.madeForKids,
      license: meta.license,
      embeddable: meta.embeddable,
      publicStatsViewable: meta.publicStatsViewable,
      defaultLanguage: meta.defaultLanguage ?? null,
      defaultAudioLanguage: meta.defaultAudioLanguage ?? null,
    };
    view.videos[index] = updated;
    view.fetchedAt = new Date().toISOString();
    mockLibraries[String(args.channelId)] = view;
    state.quota.forEach((q) => (q.units += (meta.thumbnailPath ? 50 : 0) + (meta.captionFile ? 400 : 0) + 50));
    refreshQuota();
    return delay(clone(updated), 500);
  },
  delete_video: (args) => {
    const channelId = String(args.channelId);
    const view = libraryFor(channelId, false);
    view.videos = view.videos.filter((v) => v.id !== args.videoId);
    mockLibraries[channelId] = view;
    state.quota.forEach((q) => (q.units += 50));
    refreshQuota();
    return delay(snapshot(), 400);
  },
  open_external: (args) => {
    window.open(String(args.url), "_blank", "noopener,noreferrer");
    return null;
  },
  open_data_folder: () => {
    console.info("[demo] open data folder");
    return null;
  },
};

export async function mockInvoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const handler = handlers[cmd];
  if (!handler) throw new Error(`Demo mode doesn't implement '${cmd}'.`);
  try {
    return (await handler(args)) as T;
  } catch (error) {
    throw error instanceof Error ? error.message : String(error);
  }
}

// Exported for QA scripts and unit-style checks; not used by the production Tauri path.
export const __mock = {
  nextVideoId: () => `mockvid${nextVideoCounter++}`,
  completeUpload(jobId: string, libraryOverride?: Partial<LibraryVideo>): StateView {
    const job = state.queue.find((j) => j.id === jobId);
    if (!job) fail("Job not found");
    const video: LibraryVideo = {
      id: `vid${Math.random().toString(36).slice(2, 10)}`,
      channelId: job.channelId,
      title: job.metadata.title,
      description: job.metadata.description,
      tags: job.metadata.tags,
      categoryId: job.metadata.categoryId,
      publishedAt: new Date().toISOString(),
      thumbnail: thumb(job.metadata.title, "NEW UPLOAD", "#0f2f33", "#134e4a", "#5eead4"),
      privacyStatus: job.metadata.privacy === "unlisted" ? "unlisted" : job.metadata.privacy === "public" ? "public" : "private",
      uploadStatus: "processed",
      madeForKids: job.metadata.madeForKids,
      license: job.metadata.license,
      embeddable: job.metadata.embeddable,
      publicStatsViewable: job.metadata.publicStatsViewable,
      publishAt: job.metadata.privacy === "scheduled" ? job.metadata.publishAt ?? null : null,
      views: 0,
      likes: 0,
      comments: 0,
      duration: "PT0M00S",
      defaultLanguage: job.metadata.defaultLanguage ?? null,
      defaultAudioLanguage: job.metadata.defaultAudioLanguage ?? null,
      liveBroadcastContent: "none",
      ...libraryOverride,
    };
    simulateUploadCompletion(job, video);
    return snapshot();
  },
  snapshot: () => snapshot(),
  fail,
};
