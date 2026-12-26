import { useEffect, useState } from "react";
import {
  CalendarClock,
  Captions,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileVideo2,
  Image as ImageIcon,
  Info,
  ListVideo,
  Pencil,
  Plus,
  Timer,
  Trash2,
  TriangleAlert,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import type { Job, PlaylistOption, UploadMetadata } from "../types";
import { useActions } from "../lib/context";
import {
  formatBytes,
  formatCountdown,
  formatDateTime,
  formatEta,
  jobStatusLabel,
  truncate,
} from "../lib/format";
import { firstError, validateMetadata } from "../lib/validation";
import { ChannelIdentity, cooldownInfo, PrivacyBadge } from "../components/ui";
import { Modal } from "../components/Modal";
import { MetadataForm } from "../components/MetadataForm";

interface QueueProps {
  initialChannelId: string | null;
}

export function Queue({ initialChannelId }: QueueProps) {
  const actions = useActions();
  const { state } = actions;
  const [filterChannel, setFilterChannel] = useState<string>(initialChannelId ?? "all");
  const [editing, setEditing] = useState<Job | null>(null);
  const [busyJob, setBusyJob] = useState<string | null>(null);

  const channels = state.accounts.flatMap((account) =>
    account.channels.map((channel) => ({ ...channel, accountEmail: account.email })),
  );

  useEffect(() => {
    if (filterChannel !== "all" && !channels.some((c) => c.id === filterChannel)) {
      setFilterChannel("all");
    }
  }, [channels, filterChannel]);

  const uploading = state.queue.find((job) => job.status === "uploading");
  const queued = state.queue.filter((job) => job.status === "queued");
  const visibleQueue = state.queue
    .map((job, index) => ({ job, index }))
    .filter(({ job }) => filterChannel === "all" || job.channelId === filterChannel);
  const cooldown = cooldownInfo(state, Date.now());
  const gapSeconds = state.settings.cooldownSecs;
  const gapLabel = gapSeconds % 60 === 0 ? `${gapSeconds / 60} minute${gapSeconds === 60 ? "" : "s"}` : `${gapSeconds} seconds`;

  const move = async (job: Job, direction: "up" | "down") => {
    setBusyJob(job.id);
    await actions.invoke("move_job", { jobId: job.id, direction });
    setBusyJob(null);
  };

  const remove = async (job: Job) => {
    setBusyJob(job.id);
    await actions.invoke("remove_job", { jobId: job.id }, {
      success: `Removed “${truncate(job.metadata.title, 50)}” from the queue.`,
    });
    setBusyJob(null);
  };

  const cancel = async (job: Job) => {
    if (job.status === "uploading") {
      const ok = await actions.confirm({
        title: "Cancel this upload?",
        message: `ChannelPilot will stop sending “${job.metadata.title}”. YouTube may keep the part already sent as a private draft in YouTube Studio — delete it there if you don't want it. The ${gapLabel} gap still applies before the next upload.`,
        confirmLabel: "Stop uploading",
        danger: true,
      });
      if (!ok) return;
    }
    setBusyJob(job.id);
    await actions.invoke("cancel_job", { jobId: job.id }, {
      success: job.status === "uploading" ? "Upload cancelled." : `Cancelled “${truncate(job.metadata.title, 50)}”.`,
    });
    setBusyJob(null);
  };

  if (state.queue.length === 0) {
    return (
      <div className="page-stack">
        <section className="card empty-state">
          <div className="empty-icon">
            <UploadCloud size={26} />
          </div>
          <h3>Queue is empty</h3>
          <div className="empty-actions">
            <button className="btn btn-primary" onClick={() => actions.navigate("compose")}>
              <Plus size={16} /> Queue your first upload
            </button>
            {state.accounts.length === 0 && (
              <button className="btn btn-secondary" onClick={() => actions.navigate("channels")}>
                Connect a channel
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page-stack">
      {/* Pipeline state -------------------------------------------------------------------- */}
      <section className={`card pipeline-card ${uploading ? "is-live" : cooldown.active ? "is-cooling" : "is-ready"}`}>
        <div className="pipeline-main">
          <div className="pipeline-status">
            <span className={`pipeline-pill ${uploading ? "is-live" : cooldown.active ? "is-cooling" : "is-ready"}`}>
              {uploading ? <Zap size={15} /> : cooldown.active ? <Timer size={15} /> : <Clock3 size={15} />}
              {uploading ? "Uploading now" : cooldown.active ? "Two-minute gap" : "Queue ready"}
            </span>
            <span className="pipeline-gap-note">
              Gap between uploads: <strong>{gapLabel}</strong> · {queued.length} waiting · {state.history.filter((j) => j.status === "completed").length} completed
            </span>
          </div>

          {uploading ? (
            <>
              <div className="pipeline-title-row">
                <div>
                  <div className="eyebrow">On the wire · job #{uploading ? state.queue.findIndex((j) => j.id === uploading.id) + 1 : 1}</div>
                  <h2>{uploading.metadata.title}</h2>
                  <p>
                    {uploading.channelTitle} · {uploading.accountEmail}
                  </p>
                </div>
                <div className="pipeline-pct mono">{uploading.progress.toFixed(1)}%</div>
              </div>
              <div className="progress progress-xl">
                <span className="progress-fill is-live" style={{ width: `${Math.max(2, uploading.progress)}%` }} />
              </div>
              <div className="pipeline-facts">
                <span>
                  {formatBytes(uploading.bytesUploaded)} of {formatBytes(uploading.fileSize)} sent
                </span>
                <span>{formatEta(uploading.progress, uploading.startedAt) || "Estimating time left…"}</span>
                <span>
                  <PrivacyBadge privacy={uploading.metadata.privacy} scheduled={uploading.metadata.privacy === "scheduled"} />
                  {uploading.metadata.privacy === "scheduled" && uploading.metadata.publishAt
                    ? ` goes public ${formatDateTime(uploading.metadata.publishAt)}`
                    : ""}
                </span>
              </div>
            </>
          ) : cooldown.active ? (
            <>
              <div className="pipeline-cooling-row">
                <div className="countdown-ring" aria-hidden="true">
                  <svg viewBox="0 0 64 64" width="76" height="76">
                    <circle cx="32" cy="32" r="27" fill="none" stroke="rgb(var(--tint-rgb) / 0.1)" strokeWidth="6" />
                    <circle
                      cx="32"
                      cy="32"
                      r="27"
                      fill="none"
                      stroke="rgb(var(--warm-rgb))"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={`${2 * Math.PI * 27}`}
                      strokeDashoffset={`${2 * Math.PI * 27 * (cooldown.remainingMs / Math.max(1, gapSeconds * 1000))}`}
                      transform="rotate(-90 32 32)"
                    />
                  </svg>
                  <span className="mono">{formatCountdown(cooldown.remainingMs)}</span>
                </div>
                <div>
                  <div className="eyebrow">Cooling down</div>
                  <h2>
                    {queued.length > 0
                      ? `Next video starts in ${formatCountdown(cooldown.remainingMs)}`
                      : "Gap before any future upload"}
                  </h2>
                  <p>
                    {queued.length > 0
                      ? <>Up next: <strong>{queued[0].metadata.title}</strong> on {queued[0].channelTitle}</>
                      : "Queue is empty"}
                  </p>
                </div>
              </div>
              {queued.length > 0 && (
                <div className="progress progress-xl">
                  <span className="progress-fill is-warm" style={{ width: `${Math.max(2, (1 - cooldown.remainingMs / Math.max(1, gapSeconds * 1000)) * 100)}%` }} />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="pipeline-ready-row">
                <span className="ready-icon">
                  <UploadCloud size={22} />
                </span>
                <div>
                  <div className="eyebrow">All set</div>
                  <h2>{queued[0] ? "Starting the first queued upload…" : "Ready for the next batch"}</h2>
                  <p>
                    {queued[0]
                      ? <>Up next: <strong>{queued[0].metadata.title}</strong> on {queued[0].channelTitle}</>
                      : "Add videos to start publishing"}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Queue list ------------------------------------------------------------------------ */}
      <section className="card panel queue-panel">
        <div className="panel-head">
          <div>
            <h3>Up next</h3>
          </div>
          <div className="queue-head-actions">
            {channels.length > 1 && (
              <div className="select-wrap">
                <select
                  className="select-input"
                  aria-label="Filter queue by channel"
                  value={filterChannel}
                  onChange={(event) => setFilterChannel(event.target.value)}
                >
                  <option value="all">All channels ({state.queue.length})</option>
                  {channels.map((channel) => {
                    const count = state.queue.filter((job) => job.channelId === channel.id).length;
                    return (
                      <option key={channel.id} value={channel.id}>
                        {channel.title} ({count})
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => actions.navigate("compose")}>
              <Plus size={15} /> Add videos
            </button>
          </div>
        </div>

        {visibleQueue.length === 0 ? (
          <div className="empty-inline">
            <Info size={18} />
            <span>No queued uploads for this channel.</span>
          </div>
        ) : (
          <ol className="queue-list">
            {visibleQueue.map(({ job, index }, visibleIndex) => {
              const isUploading = job.status === "uploading";
              const isBusy = busyJob === job.id;
              const prev = state.queue[index - 1];
              const next = state.queue[index + 1];
              const canMoveUp = job.status === "queued" && index > 0 && prev?.status === "queued";
              const canMoveDown = job.status === "queued" && index < state.queue.length - 1 && next?.status === "queued";
              const extras = [
                job.metadata.thumbnailPath ? { icon: <ImageIcon size={13} />, label: "Thumbnail" } : null,
                job.metadata.captionFile ? { icon: <Captions size={13} />, label: `Subtitles ${job.metadata.captionLanguage ?? ""}`.trim() } : null,
                job.metadata.playlistId ? { icon: <ListVideo size={13} />, label: "Playlist" } : null,
              ].filter(Boolean) as { icon: React.ReactNode; label: string }[];

              return (
                <li key={job.id} className={`queue-row ${isUploading ? "is-uploading" : ""}`}>
                  <div className="queue-order">
                    <span className="queue-index mono">{String(index + 1).padStart(2, "0")}</span>
                    <div className="queue-move">
                      <button
                        className="icon-btn icon-btn-xs"
                        aria-label="Move up"
                        title={canMoveUp ? "Move up" : index === 0 ? "Already first" : "Can't move ahead of the active upload"}
                        disabled={!canMoveUp || isBusy}
                        onClick={() => void move(job, "up")}
                      >
                        <ChevronUp size={15} />
                      </button>
                      <button
                        className="icon-btn icon-btn-xs"
                        aria-label="Move down"
                        title={canMoveDown ? "Move down" : "Can't move down"}
                        disabled={!canMoveDown || isBusy}
                        onClick={() => void move(job, "down")}
                      >
                        <ChevronDown size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="queue-file-icon">
                    {isUploading ? <UploadCloud size={21} /> : <FileVideo2 size={21} />}
                  </div>

                  <div className="queue-info">
                    <div className="queue-title-line">
                      <h4 title={job.metadata.title}>{job.metadata.title}</h4>
                      <PrivacyBadge privacy={job.metadata.privacy} scheduled={job.metadata.privacy === "scheduled"} />
                      {isUploading && <span className="badge badge-uploading"><span className="status-dot" /> {jobStatusLabel(job)}</span>}
                    </div>
                    <div className="queue-channel-line">
                      <ChannelIdentity title={job.channelTitle} email={job.accountEmail} size={22} />
                    </div>
                    <div className="queue-meta-line">
                      <span>{job.fileName}</span>
                      <span className="dot-sep">·</span>
                      <span>{formatBytes(job.fileSize)}</span>
                      {job.metadata.privacy === "scheduled" && job.metadata.publishAt && (
                        <>
                          <span className="dot-sep">·</span>
                          <span className="queue-schedule">
                            <CalendarClock size={13} /> Public {formatDateTime(job.metadata.publishAt)}
                          </span>
                        </>
                      )}
                      {extras.map((extra) => (
                        <span key={extra.label} className="queue-extra">
                          {extra.icon} {extra.label}
                        </span>
                      ))}
                    </div>

                    {isUploading && (
                      <div className="queue-progress">
                        <div className="progress">
                          <span className="progress-fill is-live" style={{ width: `${Math.max(2, job.progress)}%` }} />
                        </div>
                        <div className="queue-progress-meta">
                          <span className="mono">{job.progress.toFixed(1)}%</span>
                          <span>
                            {formatBytes(job.bytesUploaded)} / {formatBytes(job.fileSize)}
                          </span>
                          <span>{formatEta(job.progress, job.startedAt)}</span>
                        </div>
                      </div>
                    )}
                    {job.metadata.description && !isUploading && (
                      <p className="queue-desc">{truncate(job.metadata.description.replace(/\s+/g, " "), 140)}</p>
                    )}
                  </div>

                  <div className="queue-actions">
                    {isUploading ? (
                      <button className="btn btn-danger btn-sm" onClick={() => void cancel(job)} disabled={isBusy}>
                        <X size={15} /> {isBusy ? "Stopping…" : "Cancel upload"}
                      </button>
                    ) : (
                      <>
                        <button className="btn btn-soft btn-sm" onClick={() => setEditing(job)} disabled={isBusy}>
                          <Pencil size={14} /> Edit
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => void cancel(job)} disabled={isBusy}>
                          <X size={14} /> Cancel
                        </button>
                        <button
                          className="icon-btn icon-btn-bordered btn-remove"
                          aria-label={`Remove ${job.metadata.title} from the queue`}
                          title="Remove from queue"
                          onClick={() => void remove(job)}
                          disabled={isBusy}
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="card queue-footnote">
        <TriangleAlert size={18} />
        <div>
          <strong>Keep the app running.</strong>
          <span>
            Uploads only move forward while ChannelPilot is open. If you close it during an upload, the queue pauses and the partial upload resumes from where it stopped the next time you launch the app. Your PC must stay awake for uploads to finish.
          </span>
        </div>
      </section>

      {editing && (
        <QueueEditModal
          key={editing.id}
          job={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function QueueEditModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const actions = useActions();
  const { state } = actions;
  const [meta, setMeta] = useState<UploadMetadata>(() => ({ ...job.metadata }));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistOption[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(true);

  useEffect(() => {
    // If the channel is still connected, load its playlists for the selector; ignore errors.
    const exists = state.accounts.some((account) => account.channels.some((channel) => channel.id === job.channelId));
    if (!exists) {
      setPlaylistsLoading(false);
      return;
    }
    let cancelled = false;
    setPlaylistsLoading(true);
    actions
      .invoke<PlaylistOption[]>("list_playlists", { channelId: job.channelId }, { toastErrors: false })
      .then((result) => {
        if (!cancelled) setPlaylists(result ?? []);
      })
      .catch(() => {
        if (!cancelled) setPlaylists([]);
      })
      .finally(() => {
        if (!cancelled) setPlaylistsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Playlists only need loading once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = (next: Partial<UploadMetadata>) => {
    setServerError(null);
    setMeta((current) => ({ ...current, ...next }));
  };

  const pickFile = async (kind: "thumbnail" | "captions"): Promise<string | null> => {
    const path = await actions.pickFile(kind);
    if (!path) return null;
    if (kind === "thumbnail" && !/\.(jpe?g|png)$/i.test(path)) throw new Error("Choose a JPG or PNG image for the thumbnail.");
    if (kind === "captions" && !/\.(srt|vtt|sbv)$/i.test(path)) throw new Error("Choose an SRT, VTT or SBV caption file.");
    return path;
  };

  const save = async () => {
    setShowErrors(true);
    setServerError(null);
    const errors = validateMetadata(meta, { template: false });
    if (firstError(errors)) return;
    setSaving(true);
    try {
      const result = await actions.invoke("update_job", { jobId: job.id, metadata: meta }, { toastErrors: false });
      if (result === undefined) return;
      actions.notify("success", "Queued upload updated.", `“${truncate(meta.title, 60)}” will use the new details when its turn comes.`);
      onClose();
    } catch (error) {
      setServerError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title="Edit queued upload"
      eyebrow={`${job.channelTitle} · ${job.fileName}`}
      description="Changes apply before the upload starts."
      size="xl"
      onClose={() => {
        if (!saving) onClose();
      }}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      {serverError && (
        <div className="inline-error" role="alert">
          {serverError}
        </div>
      )}
      <MetadataForm
        value={meta}
        onPatch={patch}
        mode="fixed"
        sampleFileName={job.fileName}
        channelId={job.channelId}
        playlists={playlists}
        playlistsLoading={playlistsLoading}
        onRefreshPlaylists={async () => {
          setPlaylistsLoading(true);
          try {
            setPlaylists((await actions.invoke<PlaylistOption[]>("list_playlists", { channelId: job.channelId }, { toastErrors: false })) ?? []);
          } catch {
            setPlaylists([]);
          } finally {
            setPlaylistsLoading(false);
          }
        }}
        onPickFile={pickFile}
        onNotifyError={(message) => actions.notify("error", message)}
        disabled={saving}
        showErrors={showErrors}
      />
    </Modal>
  );
}
