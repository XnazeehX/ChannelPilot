import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Clapperboard,
  Clock3,
  Eye,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  ThumbsUp,
  Trash2,
  TriangleAlert,
  Tv,
  X,
} from "lucide-react";
import type { LibraryVideo, LibraryView, PlaylistOption, UploadMetadata } from "../types";
import { useActions } from "../lib/context";
import { describeError } from "../lib/api";
import {
  formatCompact,
  formatDate,
  formatDateTime,
  privacyLabel,
  privacyOfVideo,
  truncate,
} from "../lib/format";
import { firstError, validateMetadata } from "../lib/validation";
import { Avatar, ChannelSelect, PrivacyBadge } from "../components/ui";
import { MetadataForm } from "../components/MetadataForm";
import { Modal } from "../components/Modal";

type SortKey = "newest" | "oldest" | "views";
type FilterKey = "all" | "public" | "unlisted" | "private" | "scheduled";

function videoToMetadata(video: LibraryVideo): UploadMetadata {
  const privacy = privacyOfVideo(video);
  return {
    title: video.title,
    description: video.description,
    tags: video.tags,
    categoryId: video.categoryId || "22",
    privacy,
    publishAt: privacy === "scheduled" ? video.publishAt ?? null : null,
    madeForKids: video.madeForKids ?? false,
    license: video.license === "creativeCommon" ? "creativeCommon" : "youtube",
    embeddable: video.embeddable ?? true,
    publicStatsViewable: video.publicStatsViewable ?? true,
    thumbnailPath: null,
    playlistId: null,
    defaultLanguage: video.defaultLanguage ?? null,
    defaultAudioLanguage: video.defaultAudioLanguage ?? null,
    captionFile: null,
    captionLanguage: null,
    captionName: null,
  };
}

export function Library({ initialChannelId }: { initialChannelId: string | null }) {
  const actions = useActions();
  // `invoke` is stable across renders; the full `actions` object changes with every state
  // publish. Depending on `actions` here would restart the load effect on each state update,
  // which the load itself triggers (it updates the quota ledger) - an endless reload loop.
  const { state, invoke } = actions;
  const channelId = initialChannelId && actions.fallbackChannelId === initialChannelId
    ? initialChannelId
    : actions.fallbackChannelId;

  const channel = useMemo(() => {
    for (const account of state.accounts) {
      const found = account.channels.find((c) => c.id === channelId);
      if (found) return { account, channel: found };
    }
    return null;
  }, [state.accounts, channelId]);

  const [library, setLibrary] = useState<LibraryView | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [editing, setEditing] = useState<LibraryVideo | null>(null);

  const requestRef = useRef(0);
  const load = useCallback(
    async (refresh: boolean) => {
      if (!channelId) return;
      const requestId = ++requestRef.current;
      if (refresh) setRefreshing(true);
      else {
        setLoading(true);
        setLibrary(null);
      }
      setError(null);
      try {
        const view = await invoke<LibraryView>(
          "get_channel_videos",
          { channelId, refresh },
          { toastErrors: false },
        );
        if (requestId !== requestRef.current) return;
        if (view) setLibrary(view);
        else setError("YouTube didn't return this channel's videos.");
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setError(describeError(err).detail || describeError(err).title);
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [invoke, channelId],
  );

  useEffect(() => {
    setQuery("");
    setFilter("all");
    setSort("newest");
    setEditing(null);
    void load(false);
    // Refresh when YouTube account changes should reload; load handles request ordering.
  }, [channelId, load, state.accounts.length]);

  // When a new upload finishes for this channel, silently refresh the library.
  const latestCompleted = state.history[0];
  const lastSeenCompleted = useRef<string | null>(null);
  useEffect(() => {
    const marker = latestCompleted && latestCompleted.status === "completed" ? `${latestCompleted.id}:${latestCompleted.channelId}` : null;
    if (marker && marker !== lastSeenCompleted.current) {
      lastSeenCompleted.current = marker;
      if (latestCompleted?.channelId === channelId) void load(true);
    }
    if (!marker) lastSeenCompleted.current = null;
  }, [latestCompleted, channelId, load]);

  const videos = useMemo(() => {
    if (!library) return [];
    const needle = query.trim().toLowerCase();
    const filtered = library.videos.filter((video) => {
      if (filter !== "all") {
        const privacy = privacyOfVideo(video);
        if (filter === "scheduled") {
          if (privacy !== "scheduled") return false;
        } else if (privacy !== filter) {
          return false;
        }
      }
      if (!needle) return true;
      return (
        video.title.toLowerCase().includes(needle) ||
        video.description.toLowerCase().includes(needle) ||
        video.tags.some((tag) => tag.toLowerCase().includes(needle))
      );
    });
    return filtered.sort((a, b) => {
      if (sort === "views") return (b.views ?? 0) - (a.views ?? 0);
      const diff = new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      return sort === "oldest" ? -diff : diff;
    });
  }, [library, query, filter, sort]);

  if (!channel || !channelId) {
    return (
      <div className="page-stack">
        <section className="card empty-state">
          <div className="empty-icon">
            <Tv size={26} />
          </div>
          <h3>No channel to browse yet</h3>
          
          <button className="btn btn-primary" onClick={() => actions.navigate("channels")}>
            Go to Channels
          </button>
        </section>
      </div>
    );
  }

  const { account, channel: activeChannel } = channel;
  const totalOnYoutube = activeChannel.videoCount;

  return (
    <div className="page-stack">
      <section className="card library-toolbar">
        <div className="library-channel">
          <Avatar src={activeChannel.thumbnail} name={activeChannel.title} size={48} square />
          <div>
            <div className="eyebrow">Browsing library for</div>
            <h2>{activeChannel.title}</h2>
            <span className="library-channel-sub">
              {activeChannel.handle ?? "YouTube channel"} · {account.email}
            </span>
          </div>
        </div>
        <div className="library-controls">
          <ChannelSelect
            accounts={state.accounts}
            value={channelId}
            onChange={(next) => actions.selectChannel(next)}
          />
          <button
            className="btn btn-secondary"
            onClick={() => void load(true)}
            disabled={loading || refreshing}
          >
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => actions.selectChannel(channelId, "compose")}
          >
            <Plus size={16} /> Upload to this channel
          </button>
        </div>
      </section>

      <section className="library-bar">
        <div className="library-search">
          <Search size={16} />
          <input
            type="search"
            className="text-input"
            placeholder="Search titles, descriptions and tags on this channel…"
            aria-label="Search this channel's videos"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button className="icon-btn" aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={15} />
            </button>
          )}
        </div>
        <div className="library-filters" role="group" aria-label="Filter by visibility">
          {(["all", "public", "unlisted", "private", "scheduled"] as FilterKey[]).map((key) => (
            <button
              key={key}
              className={`chip-filter ${filter === key ? "is-active" : ""}`}
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
            >
              {key === "all" ? "All" : privacyLabel(key)}
            </button>
          ))}
        </div>
        <div className="select-wrap library-sort">
          <select
            className="select-input"
            aria-label="Sort videos"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="views">Most viewed</option>
          </select>
          <svg className="select-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
        </div>
      </section>

      <div className="library-summary">
        <span>
          {library ? (
            <>
              Showing <strong>{videos.length}</strong> of <strong>{library.videos.length}</strong> loaded upload{library.videos.length === 1 ? "" : "s"}
              {totalOnYoutube > library.videos.length ? ` · channel reports ${totalOnYoutube.toLocaleString()} videos on YouTube` : ""}
            </>
          ) : loading ? (
            "Loading videos from YouTube…"
          ) : (
            "Channel videos"
          )}
        </span>
        {library && <span className="library-fetched">Updated {formatDateTime(library.fetchedAt)}</span>}
      </div>

      {error && (
        <section className="card error-panel" role="alert">
          <div className="error-icon">
            <TriangleAlert size={20} />
          </div>
          <div>
            <h3>Couldn't load this channel's videos</h3>
            <p>{error}</p>
          </div>
          <button className="btn btn-secondary" onClick={() => void load(true)}>
            <RefreshCw size={15} /> Try again
          </button>
        </section>
      )}

      {loading && !library && (
        <section className="video-grid" aria-label="Loading videos">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="video-card skeleton-card">
              <div className="skeleton skeleton-thumb" />
              <div className="video-card-body">
                <div className="skeleton skeleton-line w-80" />
                <div className="skeleton skeleton-line w-55" />
                <div className="skeleton skeleton-line w-40" />
              </div>
            </div>
          ))}
        </section>
      )}

      {library && videos.length === 0 && (
        <section className="card empty-state">
          <div className="empty-icon">
            <Clapperboard size={26} />
          </div>
          <h3>{library.videos.length === 0 ? "No videos on this channel yet" : "Nothing matches those filters"}</h3>
          <p>
            {library.videos.length === 0
              ? "Upload your first video and it will appear here with everything else on the channel."
              : "Try clearing the search or choosing a different visibility filter."}
          </p>
          {library.videos.length === 0 ? (
            <button className="btn btn-primary" onClick={() => actions.selectChannel(channelId, "compose")}>
              <Plus size={16} /> Upload a video
            </button>
          ) : (
            <button
              className="btn btn-secondary"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Clear filters
            </button>
          )}
        </section>
      )}

      {library && videos.length > 0 && (
        <section className="video-grid">
          {videos.map((video) => {
            const privacy = privacyOfVideo(video);
            return (
              <article key={video.id} className="card video-card">
                <div className="video-thumb-wrap">
                  {video.thumbnail ? (
                    <img src={video.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="video-thumb" />
                  ) : (
                    <div className="video-thumb video-thumb-fallback">
                      <Play size={28} />
                    </div>
                  )}
                  {video.duration && <span className="video-duration mono">{formatPlaybackDuration(video.duration)}</span>}
                  <span className="video-privacy-overlay">
                    <PrivacyBadge privacy={privacy} scheduled={privacy === "scheduled"} />
                  </span>
                </div>
                <div className="video-card-body">
                  <h3 title={video.title}>{video.title}</h3>
                  <div className="video-card-meta">
                    <span>
                      {privacy === "scheduled" && video.publishAt
                        ? `Goes public ${formatDateTime(video.publishAt)}`
                        : `Published ${formatDate(video.publishedAt)}`}
                    </span>
                    {video.uploadStatus !== "processed" && (
                      <span className="badge badge-uploading">{video.uploadStatus}</span>
                    )}
                  </div>
                  <div className="video-stats">
                    <span title="Views"><Eye size={14} /> {formatCompact(video.views)}</span>
                    <span title="Likes"><ThumbsUp size={14} /> {formatCompact(video.likes)}</span>
                    <span title="Comments"><MessageSquare size={14} /> {formatCompact(video.comments)}</span>
                    {video.tags.length > 0 && <span className="video-tag-count">{video.tags.length} tag{video.tags.length === 1 ? "" : "s"}</span>}
                  </div>
                  {video.description && <p className="video-desc">{truncate(video.description.replace(/\s+/g, " "), 110)}</p>}
                </div>
                <footer className="video-card-foot">
                  <button className="btn btn-soft btn-sm grow" onClick={() => setEditing(video)}>
                    <Pencil size={14} /> Edit details
                  </button>
                  <button
                    className="icon-btn icon-btn-bordered"
                    title="Open on YouTube"
                    aria-label={`Open ${video.title} on YouTube`}
                    onClick={() => actions.openExternal(`https://www.youtube.com/watch?v=${video.id}`)}
                  >
                    <ArrowUpRight size={16} />
                  </button>
                </footer>
              </article>
            );
          })}
        </section>
      )}

      {editing && (
        <VideoEditorModal
          key={editing.id}
          channelId={channelId}
          channelTitle={activeChannel.title}
          video={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            setLibrary((current) =>
              current
                ? { ...current, videos: current.videos.map((v) => (v.id === updated.id ? updated : v)) }
                : current,
            );
            setEditing(null);
          }}
          onDeleted={(videoId) => {
            setLibrary((current) =>
              current ? { ...current, videos: current.videos.filter((v) => v.id !== videoId) } : current,
            );
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function formatPlaybackDuration(iso: string): string {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return iso;
  const h = Number(match[1] ?? 0);
  const m = Number(match[2] ?? 0);
  const s = Number(match[3] ?? 0);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface EditorProps {
  channelId: string;
  channelTitle: string;
  video: LibraryVideo;
  onClose: () => void;
  onSaved: (video: LibraryVideo) => void;
  onDeleted: (videoId: string) => void;
}

function VideoEditorModal({ channelId, channelTitle, video, onClose, onSaved, onDeleted }: EditorProps) {
  const actions = useActions();
  const [meta, setMeta] = useState<UploadMetadata>(() => videoToMetadata(video));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const dirtyRef = useRef(false);

  const patch = (next: Partial<UploadMetadata>) => {
    dirtyRef.current = true;
    setMeta((current) => ({ ...current, ...next }));
  };

  const requestClose = async () => {
    if (saving || deleting) return;
    if (dirtyRef.current) {
      const ok = await actions.confirm({
        title: "Discard your changes?",
        message: "Edits to this video's title, description or settings haven't been saved to YouTube.",
        confirmLabel: "Discard changes",
        danger: true,
      });
      if (!ok) return;
    }
    onClose();
  };

  const pickFile = async (kind: "thumbnail" | "captions"): Promise<string | null> => {
    const path = await actions.pickFile(kind);
    if (!path) return null;
    if (kind === "thumbnail" && !/\.(jpe?g|png)$/i.test(path)) {
      throw new Error("Choose a JPG or PNG image for the thumbnail.");
    }
    if (kind === "captions" && !/\.(srt|vtt|sbv)$/i.test(path)) {
      throw new Error("Choose an SRT, VTT or SBV subtitle file.");
    }
    return path;
  };

  const save = async () => {
    setShowErrors(true);
    setServerError(null);
    const errors = validateMetadata(meta, { template: false });
    if (firstError(errors)) return;
    setSaving(true);
    try {
      const updated = await actions.invoke<LibraryVideo>(
        "update_video",
        { channelId, videoId: video.id, metadata: meta },
        { toastErrors: false },
      );
      if (!updated) return;
      const patched: LibraryVideo = {
        ...video,
        ...updated,
        thumbnail: updated.thumbnail || video.thumbnail,
        views: updated.views ?? video.views,
        likes: updated.likes ?? video.likes,
        comments: updated.comments ?? video.comments,
        duration: updated.duration ?? video.duration,
      };
      void actions.refreshState();
      actions.notify("success", "Changes saved to YouTube.", `${meta.title} is updated on ${channelTitle}.`);
      onSaved(patched);
    } catch (err) {
      const { title, detail } = describeError(err);
      setServerError(detail ? `${title} — ${detail}` : title);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const ok = await actions.confirm({
      title: "Delete this video from YouTube?",
      message: `“${video.title}” will be permanently deleted from ${channelTitle}. This can't be undone — views, comments and the video itself are removed.`,
      confirmLabel: "Delete permanently",
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    setServerError(null);
    try {
      const result = await actions.invoke(
        "delete_video",
        { channelId, videoId: video.id },
        { toastErrors: false },
      );
      if (result === undefined) return;
      actions.notify("success", "Video deleted from YouTube.", `${video.title} was removed from ${channelTitle}.`);
      onDeleted(video.id);
    } catch (err) {
      const { title, detail } = describeError(err);
      setServerError(detail ? `${title} — ${detail}` : title);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open
      title="Edit video on YouTube"
      eyebrow={`${channelTitle} · ${video.id}`}
      description="Changes are saved straight to YouTube."
      size="xl"
      onClose={() => void requestClose()}
      footer={
        <>
          <button
            className="btn btn-ghost btn-ghost-danger modal-foot-left"
            onClick={() => void remove()}
            disabled={saving || deleting}
          >
            <Trash2 size={15} /> {deleting ? "Deleting…" : "Delete from YouTube"}
          </button>
          <button className="btn btn-ghost" onClick={() => void requestClose()} disabled={saving || deleting}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving || deleting}>
            {saving ? "Saving to YouTube…" : "Save changes"}
          </button>
        </>
      }
    >
      {serverError && (
        <div className="inline-error" role="alert">
          {serverError}
        </div>
      )}
      <div className="editor-banner">
        <img src={video.thumbnail ?? undefined} alt="" className="editor-thumb" referrerPolicy="no-referrer" />
        <div>
          <div className="editor-banner-title">{video.title}</div>
          <div className="editor-banner-meta">
            <span>{privacyLabel(privacyOfVideo(video))}</span>
            <span className="dot-sep">·</span>
            <span>{formatCompact(video.views)} views</span>
            <span className="dot-sep">·</span>
            <span>{formatDate(video.publishedAt)}</span>
          </div>
        </div>
      </div>
      <MetadataForm
        value={meta}
        onPatch={patch}
        mode="fixed"
        onPickFile={pickFile}
        onNotifyError={(message) => actions.notify("error", message)}
        disabled={saving || deleting}
        showErrors={showErrors}
      />
    </Modal>
  );
}

