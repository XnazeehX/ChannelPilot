import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Info,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import type { Job, JobStatus } from "../types";
import { useActions } from "../lib/context";
import {
  formatBytes,
  formatDateTime,
  formatNumber,
  formatDuration,
  jobStatusLabel,
  relativeTime,
  truncate,
} from "../lib/format";
import { PrivacyBadge } from "../components/ui";

type HistoryFilter = "all" | "completed" | "failed" | "notPublished";

function matchesFilter(job: Job, filter: HistoryFilter): boolean {
  if (filter === "all") return true;
  if (filter === "notPublished") return job.status !== "completed";
  return job.status === filter;
}

export function History() {
  const actions = useActions();
  const { state } = actions;
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const counts = useMemo(() => {
    const base: Record<HistoryFilter, number> = { all: state.history.length, completed: 0, failed: 0, notPublished: 0 };
    for (const job of state.history) {
      if (job.status === "completed") base.completed += 1;
      else base.notPublished += 1;
      if (job.status === "failed") base.failed += 1;
    }
    return base;
  }, [state.history]);

  const visible = state.history.filter((job) => matchesFilter(job, filter));

  const retry = async (job: Job) => {
    setBusyId(job.id);
    await actions.invoke("retry_job", { jobId: job.id }, {
      success: `“${truncate(job.metadata.title, 50)}” is back in the queue.`,
    });
    setBusyId(null);
  };

  const clear = async () => {
    const ok = await actions.confirm({
      title: "Clear upload history?",
      message: "This removes the history list from ChannelPilot. Videos already on YouTube and the active queue are not affected.",
      confirmLabel: "Clear history",
      danger: true,
    });
    if (!ok) return;
    await actions.invoke("clear_history", {}, { success: "Upload history cleared." });
  };

  if (state.history.length === 0) {
    return (
      <div className="page-stack">
        <section className="card empty-state">
          <div className="empty-icon">
            <Clock3 size={26} />
          </div>
          <h3>No finished uploads yet</h3>
          
          <button className="btn btn-primary" onClick={() => actions.navigate("compose")}>
            <Plus size={16} /> Queue a video
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <section className="history-toolbar">
        <div className="history-filters" role="group" aria-label="Filter history">
          {(
            [
              ["all", "All"],
              ["completed", "Published"],
              ["failed", "Failed"],
              ["notPublished", "Not published"],
            ] as [HistoryFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              className={`chip-filter ${filter === key ? "is-active" : ""}`}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label} <span className="chip-count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <button className="btn btn-ghost btn-sm btn-ghost-danger" onClick={() => void clear()}>
          <Trash2 size={14} /> Clear history
        </button>
      </section>

      {visible.length === 0 ? (
        <section className="card empty-state">
          <div className="empty-icon">
            <Info size={24} />
          </div>
          <h3>Nothing in this view</h3>
          <p>No history entries match this filter.</p>
          <button className="btn btn-secondary" onClick={() => setFilter("all")}>
            Show all history
          </button>
        </section>
      ) : (
        <div className="history-list">
          {visible.map((job) => {
            const channelExists = state.accounts.some((account) => account.channels.some((c) => c.id === job.channelId));
            const isOpen = expanded === job.id;
            return (
              <article key={job.id} className={`card history-card history-${job.status}`}>
                <div className="history-main">
                  <span className={`history-icon status-${job.status}`}>
                    {job.status === "completed" ? (
                      <CheckCircle2 size={20} />
                    ) : job.status === "failed" ? (
                      <XCircle size={20} />
                    ) : (
                      <CircleAlert size={20} />
                    )}
                  </span>
                  <div className="history-copy">
                    <div className="history-title-line">
                      <h3>{job.metadata.title}</h3>
                      <span className={`badge badge-${job.status}`}>{jobStatusLabel(job)}</span>
                      <PrivacyBadge privacy={job.metadata.privacy} scheduled={job.metadata.privacy === "scheduled"} />
                    </div>
                    <div className="history-meta">
                      <span className="history-channel">{job.channelTitle}</span>
                      <span className="dot-sep">·</span>
                      <span>{job.accountEmail}</span>
                      <span className="dot-sep">·</span>
                      <span>{job.fileName}</span>
                      <span className="dot-sep">·</span>
                      <span>{formatBytes(job.fileSize)}</span>
                      <span className="dot-sep">·</span>
                      <span title={formatDateTime(job.completedAt ?? job.updatedAt)}>{relativeTime(job.completedAt ?? job.updatedAt)}</span>
                    </div>

                    {job.status === "completed" && (
                      <div className="history-details-line">
                        <span>
                          Published {formatDateTime(job.completedAt)}
                        </span>
                        {job.startedAt && job.completedAt && (
                          <span>
                            Took {formatDuration(Math.max(0, (new Date(job.completedAt).getTime() - new Date(job.startedAt).getTime()) / 1000))}
                          </span>
                        )}
                        {job.metadata.privacy === "scheduled" && job.metadata.publishAt && (
                          <span>Goes public {formatDateTime(job.metadata.publishAt)}</span>
                        )}
                        {job.videoId && <span className="mono">Video ID {job.videoId}</span>}
                      </div>
                    )}

                    {job.error && (
                      <div className={`history-message ${job.status === "failed" ? "is-error" : "is-muted"}`}>
                        {job.status === "failed" ? <TriangleAlert size={15} /> : <Info size={15} />}
                        <span>{job.error}</span>
                      </div>
                    )}

                    {job.warnings.length > 0 && (
                      <div className="history-message is-warning">
                        <TriangleAlert size={15} />
                        <div>
                          <strong>
                            Uploaded{job.videoId ? " successfully" : ""}, with {job.warnings.length} warning{job.warnings.length === 1 ? "" : "s"}:
                          </strong>
                          <ul>
                            {job.warnings.map((warning, index) => (
                              <li key={index}>{warning}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}

                    {isOpen && (
                      <div className="history-expanded">
                        <div className="history-expanded-grid">
                          <div>
                            <span>File location</span>
                            <strong className="mono">{job.filePath}</strong>
                          </div>
                          <div>
                            <span>Queued</span>
                            <strong>{formatDateTime(job.createdAt)}</strong>
                          </div>
                          <div>
                            <span>Started</span>
                            <strong>{formatDateTime(job.startedAt)}</strong>
                          </div>
                          <div>
                            <span>Finished</span>
                            <strong>{formatDateTime(job.completedAt)}</strong>
                          </div>
                          <div>
                            <span>Category ID</span>
                            <strong>{job.metadata.categoryId}</strong>
                          </div>
                          <div>
                            <span>Tags</span>
                            <strong>{job.metadata.tags.length > 0 ? job.metadata.tags.map((tag) => `#${tag}`).join(" ") : "None"}</strong>
                          </div>
                          <div>
                            <span>Made for kids</span>
                            <strong>{job.metadata.madeForKids ? "Yes" : "No"}</strong>
                          </div>
                          <div>
                            <span>License</span>
                            <strong>{job.metadata.license === "creativeCommon" ? "Creative Commons" : "Standard YouTube"}</strong>
                          </div>
                        </div>
                        {job.metadata.description && (
                          <div className="history-description">
                            <span>Description</span>
                            <p>{job.metadata.description}</p>
                          </div>
                        )}
                        <div className="history-extras">
                          <span>Thumbnail: {job.metadata.thumbnailPath ?? "none"}</span>
                          <span>Subtitles: {job.metadata.captionFile ? `${job.metadata.captionFile} (${job.metadata.captionLanguage ?? "en"})` : "none"}</span>
                          <span>Playlist: {job.metadata.playlistId ?? "none"}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="history-actions">
                  {job.status === "completed" && job.videoId && (
                    <button className="btn btn-soft btn-sm" onClick={() => actions.openExternal(`https://www.youtube.com/watch?v=${job.videoId}`)}>
                      <ArrowUpRight size={14} /> Watch on YouTube
                    </button>
                  )}
                  {job.status === "completed" && channelExists && (
                    <button className="btn btn-ghost btn-sm" onClick={() => actions.selectChannel(job.channelId, "library")}>
                      Open library
                    </button>
                  )}
                  {job.status !== "completed" && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => void retry(job)}
                      disabled={busyId === job.id || !channelExists}
                      title={channelExists ? "Add this file to the queue again with the same details" : "Disconnect and re-add this channel before retrying"}
                    >
                      <RotateCcw size={14} /> {busyId === job.id ? "Adding…" : "Retry upload"}
                    </button>
                  )}
                  <button className="btn btn-ghost btn-sm" onClick={() => setExpanded(isOpen ? null : job.id)} aria-expanded={isOpen}>
                    {isOpen ? "Hide details" : "Details"}
                  </button>
                </div>
                {!channelExists && job.status !== "completed" && (
                  <div className="history-orphan-note">
                    <Info size={14} /> This channel is no longer connected. Add its Google account again on Channels, then queue {job.fileName} again from New upload.
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <div className="history-total">
        Showing {formatNumber(visible.length)} of {formatNumber(state.history.length)} history entries. History keeps the latest 120 uploads.
      </div>
    </div>
  );
}
