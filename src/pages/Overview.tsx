import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock3,
  HardDrive,
  Info,
  Plus,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  XCircle,
  Zap,
} from "lucide-react";
import type { Job, PageKey, StateView } from "../types";
import {
  DEFAULT_UPLOAD_LIMIT,
  OAUTH_SETUP_LINKS,
} from "../lib/constants";
import {
  formatBytes,
  formatCompact,
  formatCountdown,
  formatDateTime,
  formatEta,
  formatNumber,
  jobStatusLabel,
  relativeTime,
  truncate,
} from "../lib/format";
import { Avatar, ChannelIdentity, cooldownInfo, PrivacyBadge } from "../components/ui";

interface OverviewProps {
  state: StateView;
  now: number;
  onNavigate: (page: PageKey) => void;
  onSelectChannel: (channelId: string, page?: PageKey) => void;
  onConnect: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
  onOpenExternal: (url: string) => void;
  connecting: boolean;
}

export function Overview({
  state,
  now,
  onNavigate,
  onSelectChannel,
  onConnect,
  onOpenGuide,
  onOpenSettings,
  onOpenExternal,
  connecting,
}: OverviewProps) {
  const channels = state.accounts.flatMap((account) =>
    account.channels.map((channel) => ({ account, channel })),
  );
  const hasCredentials = state.settings.oauthClientId !== "" && state.settings.hasClientSecret;

  if (channels.length === 0) {
    return (
      <div className="page-stack">
        <Onboarding
          hasCredentials={hasCredentials}
          onConnect={onConnect}
          onOpenGuide={onOpenGuide}
          onOpenSettings={onOpenSettings}
          onOpenExternal={onOpenExternal}
          connecting={connecting}
        />
      </div>
    );
  }

  const uploading = state.queue.find((job) => job.status === "uploading");
  const queued = state.queue.filter((job) => job.status === "queued");
  const nextUp = uploading ?? queued[0];
  const cooldown = cooldownInfo(state, now);
  const completed = state.history.filter((job) => job.status === "completed");
  const failed = state.history.filter((job) => job.status === "failed").length;
  const cooldownTotalMs = Math.max(1, state.settings.cooldownSecs * 1000);
  const cooldownProgress = cooldown.active ? 1 - Math.min(1, cooldown.remainingMs / cooldownTotalMs) : 0;

  const quotaUsed = state.quota.reduce((sum, q) => sum + q.units, 0);
  const quotaLimit = state.settings.quotaLimit;
  const quotaPct = quotaLimit > 0 ? Math.min(100, (quotaUsed / quotaLimit) * 100) : 0;
  // Uploads live in their own daily bucket (100/day by default) and never spend the units above.
  const uploadsUsed = state.quota.reduce((sum, q) => sum + q.uploads, 0);
  const uploadsLimit = state.quota[0]?.uploadLimit ?? DEFAULT_UPLOAD_LIMIT;
  const uploadsPct = uploadsLimit > 0 ? Math.min(100, (uploadsUsed / uploadsLimit) * 100) : 0;
  const remainingUploads = Math.max(0, uploadsLimit - uploadsUsed);

  const headline = uploading
    ? "Uploading right now"
    : cooldown.active
      ? "Holding the two-minute gap"
      : queued.length > 0
        ? "Queue is ready for the next video"
        : "You're all caught up";

  const activeChannel = nextUp
    ? { title: nextUp.channelTitle, handle: channels.find((c) => c.channel.id === nextUp.channelId)?.channel.handle }
    : null;

  return (
    <div className="page-stack">
      {/* Pipeline hero ------------------------------------------------------------------- */}
      <section className="card hero-card">
        <div className="hero-main">
          <div className="eyebrow">
            <span className={`live-dot ${uploading ? "is-live" : cooldown.active ? "is-warm" : ""}`} />
            Publishing pipeline
          </div>
          <h2>{headline}</h2>
          {uploading ? (
            <>
              <p className="hero-copy">
                <strong>{uploading.channelTitle}</strong> · {truncate(uploading.metadata.title, 72)}
              </p>
              <div className="hero-progress">
                <div className="hero-progress-head">
                  <span className="mono hero-pct">{uploading.progress.toFixed(1)}%</span>
                  <span>
                    {formatBytes(uploading.bytesUploaded)} of {formatBytes(uploading.fileSize)}
                    {formatEta(uploading.progress, uploading.startedAt) && (
                      <> · {formatEta(uploading.progress, uploading.startedAt)}</>
                    )}
                  </span>
                </div>
                <div className="progress progress-lg" role="progressbar" aria-valuenow={Math.round(uploading.progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Current upload progress">
                  <span className="progress-fill is-live" style={{ width: `${Math.max(2, uploading.progress)}%` }} />
                </div>
              </div>
              <div className="hero-meta">
                <span>
                  <PrivacyBadge privacy={uploading.metadata.privacy} scheduled={uploading.metadata.privacy === "scheduled"} />
                  {uploading.metadata.privacy === "scheduled" && uploading.metadata.publishAt && (
                    <> goes public {formatDateTime(uploading.metadata.publishAt)}</>
                  )}
                </span>
                <span>Next gap: ≥ {Math.round(state.settings.cooldownSecs / 60)} min</span>
              </div>
            </>
          ) : cooldown.active ? (
            <>
              <p className="hero-copy">
                Next upload starts in{" "}
                <strong className="mono hero-inline-count">{formatCountdown(cooldown.remainingMs)}</strong>.
              </p>
              <div className="hero-progress">
                <div className="progress progress-lg" role="progressbar" aria-valuenow={Math.round(cooldownProgress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Cooldown progress">
                  <span className="progress-fill is-warm" style={{ width: `${Math.max(3, cooldownProgress * 100)}%` }} />
                </div>
              </div>
              <div className="hero-meta">
                <span>
                  <Clock3 size={14} /> Gap: ≥ {Math.round(state.settings.cooldownSecs / 60)} min
                </span>
                <span>
                  {queued.length > 0
                    ? `${queued.length} video${queued.length === 1 ? "" : "s"} queued`
                    : "Queue is empty"}
                </span>
              </div>
            </>
          ) : queued.length > 0 ? (
            <>
              <p className="hero-copy">
                {queued.length === 1 ? "1 video" : `${queued.length} videos`} ready. First starts automatically, then every ≥ {Math.round(state.settings.cooldownSecs / 60)} min.
              </p>
              <div className="hero-actions">
                <button className="btn btn-primary" onClick={() => onNavigate("queue")}>
                  <UploadCloud size={16} /> Open upload queue
                </button>
                <button className="btn btn-secondary" onClick={() => onNavigate("compose")}>
                  <Plus size={16} /> Add more videos
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="hero-copy">
                Nothing waiting. Queue your next batch.
              </p>
              <div className="hero-actions">
                <button className="btn btn-primary" onClick={() => onNavigate("compose")}>
                  <Plus size={16} /> Queue a new upload
                </button>
                {completed.length > 0 && (
                  <button className="btn btn-secondary" onClick={() => onNavigate("history")}>
                    View history
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className="hero-side">
          <div className="next-card">
            <div className="next-label">{uploading ? "On the wire" : "Next up"}</div>
            {nextUp && activeChannel ? (
              <>
                <div className="next-channel">
                  <Avatar name={activeChannel.title} size={28} square />
                  <div>
                    <strong>{activeChannel.title}</strong>
                    <span>{nextUp.accountEmail}</span>
                  </div>
                </div>
                <div className="next-title">{uploading ? nextUp.metadata.title : truncate(nextUp.metadata.title, 70)}</div>
                <div className="next-meta">
                  <span>{formatBytes(nextUp.fileSize)}</span>
                  <span className="dot-sep">·</span>
                  <PrivacyBadge privacy={nextUp.metadata.privacy} scheduled={nextUp.metadata.privacy === "scheduled"} />
                </div>
                {uploading ? (
                  <div className="next-progress">
                    <span className="mono">{uploading.progress.toFixed(0)}%</span>
                    <div className="progress">
                      <span className="progress-fill is-live" style={{ width: `${Math.max(3, uploading.progress)}%` }} />
                    </div>
                  </div>
                ) : (
                  <div className="next-foot">
                    <Clock3 size={14} />
                    {cooldown.active ? `Starts after the gap · ${formatCountdown(cooldown.remainingMs)}` : "Starts as soon as the worker is free"}
                  </div>
                )}
              </>
            ) : (
              <div className="next-empty">
                <div className="next-empty-icon">
                  <UploadCloud size={20} />
                </div>
                <div>
                  <strong>Queue is empty</strong>
                  <span>Nothing scheduled</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Stats ---------------------------------------------------------------------------- */}
      <section className="stat-grid" aria-label="Workspace stats">
        <StatCard
          icon={<Zap size={18} />}
          tone="mint"
          label="Connected channels"
          value={String(channels.length)}
          sub={`${state.accounts.length} Google account${state.accounts.length === 1 ? "" : "s"}`}
          onClick={() => onNavigate("channels")}
        />
        <StatCard
          icon={<UploadCloud size={18} />}
          tone="amber"
          label="Active queue"
          value={String(state.queue.length)}
          sub={uploading ? `1 uploading · ${queued.length} waiting` : queued.length > 0 ? `${queued.length} waiting to start` : "Nothing waiting"}
          onClick={() => onNavigate("queue")}
        />
        <StatCard
          icon={<CheckCircle2 size={18} />}
          tone="blue"
          label="Published from app"
          value={String(completed.length)}
          sub={failed > 0 ? `${failed} failed in history` : "No failed uploads in history"}
          onClick={() => onNavigate("history")}
        />
        <div className="card stat-card">
          <div className="stat-top">
            <span className="stat-icon tone-rose">
              <HardDrive size={18} />
            </span>
            <span className="stat-label">Uploads today</span>
          </div>
          <div className="stat-value">
            {formatNumber(uploadsUsed)} <span className="stat-unit">/ {formatNumber(uploadsLimit)} videos</span>
          </div>
          <div className="progress">
            <span className={`progress-fill ${uploadsPct > 85 ? "is-danger" : uploadsPct > 65 ? "is-warm" : "is-ok"}`} style={{ width: `${Math.max(2, uploadsPct)}%` }} />
          </div>
          <div className="stat-sub">{remainingUploads} upload{remainingUploads === 1 ? "" : "s"} left today · general quota {formatNumber(quotaUsed)} / {formatNumber(quotaLimit)} units</div>
        </div>
      </section>

      {/* Lower grid ----------------------------------------------------------------------- */}
      <section className="overview-grid">
        <div className="card panel channels-panel">
          <div className="panel-head">
            <div>
              <h3>Your channels</h3>
            </div>
            <button className="link-btn" onClick={() => onNavigate("channels")}>
              Manage channels <ArrowRight size={15} />
            </button>
          </div>
          <div className="channel-list">
            {channels.slice(0, 5).map(({ account, channel }) => {
              const channelQueue = state.queue.filter((job) => job.channelId === channel.id).length;
              return (
                <div key={channel.id} className="channel-row">
                  <ChannelIdentity title={channel.title} handle={channel.handle} email={account.email} size={42} />
                  <div className="channel-row-stats">
                    <div>
                      <strong>{formatCompact(channel.subscriberCount)}</strong>
                      <span>subscribers</span>
                    </div>
                    <div>
                      <strong>{formatNumber(channel.videoCount)}</strong>
                      <span>videos</span>
                    </div>
                    <div>
                      <strong>{channelQueue}</strong>
                      <span>queued</span>
                    </div>
                  </div>
                  <div className="channel-row-actions">
                    <button className="btn btn-soft btn-sm" onClick={() => onSelectChannel(channel.id, "library")}>
                      Library
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => onSelectChannel(channel.id, "compose")}>
                      <Plus size={14} /> Upload
                    </button>
                  </div>
                </div>
              );
            })}
            {channels.length > 5 && (
              <button className="channel-more link-btn" onClick={() => onNavigate("channels")}>
                View all {channels.length} channels <ArrowRight size={15} />
              </button>
            )}
          </div>
        </div>

        <div className="overview-side">
          <div className="card panel quota-panel">
            <div className="panel-head">
              <div>
                <h3>Quota guard</h3>
              </div>
              <span className={`badge ${quotaPct > 85 ? "badge-failed" : quotaPct > 65 ? "badge-scheduled" : "badge-completed"}`}>
                {Math.round(quotaPct)}% used
              </span>
            </div>
            <div className="quota-big">
              <span className="mono">{formatNumber(quotaUsed)}</span>
              <span>of {formatNumber(quotaLimit)} units</span>
            </div>
            <div className="progress progress-xl">
              <span className={`progress-fill ${quotaPct > 85 ? "is-danger" : quotaPct > 65 ? "is-warm" : "is-ok"}`} style={{ width: `${Math.max(2, quotaPct)}%` }} />
            </div>
            <div className="quota-facts">
              <div>
                <span>Uploads today</span>
                <strong>{uploadsUsed} / {uploadsLimit}</strong>
              </div>
              <div>
                <span>Uploads left today</span>
                <strong>{remainingUploads}</strong>
              </div>
              <div>
                <span>Quota resets</span>
                <strong>Midnight PT</strong>
              </div>
            </div>
            <div className="info-note">
              <Info size={15} />
              <span>Uploads: 100/day per Google Cloud project. Units cover reads, thumbnails, playlists and captions.</span>
            </div>
            <button className="link-btn" onClick={onOpenSettings}>
              Quota &amp; Google setup <ArrowUpRight size={15} />
            </button>
          </div>
        </div>
      </section>

      <section className="card panel">
        <div className="panel-head">
          <div>
            <h3>Recent activity</h3>
          </div>
          <button className="link-btn" onClick={() => onNavigate("history")}>
            View history <ArrowRight size={15} />
          </button>
        </div>
        {state.history.length === 0 ? (
          <div className="empty-inline">
            <Sparkles size={18} />
            <span>Nothing published yet.</span>
          </div>
        ) : (
          <div className="activity-list">
            {state.history.slice(0, 4).map((job) => (
              <ActivityRow key={job.id} job={job} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
  onClick,
}: {
  icon: React.ReactNode;
  tone: string;
  label: string;
  value: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button className="card stat-card stat-button" onClick={onClick}>
      <div className="stat-top">
        <span className={`stat-icon tone-${tone}`}>{icon}</span>
        <span className="stat-label">{label}</span>
        <ArrowUpRight size={16} className="stat-arrow" />
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </button>
  );
}

export function ActivityRow({ job }: { job: Job }) {
  const icon =
    job.status === "completed" ? (
      <CheckCircle2 size={18} />
    ) : job.status === "failed" ? (
      <XCircle size={18} />
    ) : job.status === "cancelled" ? (
      <CircleAlert size={18} />
    ) : (
      <Clock3 size={18} />
    );
  return (
    <div className="activity-row">
      <span className={`activity-icon status-${job.status}`}>{icon}</span>
      <div className="activity-copy">
        <div className="activity-title">{job.metadata.title}</div>
        <div className="activity-meta">
          <span>{job.channelTitle}</span>
          <span className="dot-sep">·</span>
          <span>{formatBytes(job.fileSize)}</span>
          <span className="dot-sep">·</span>
          <span>{relativeTime(job.completedAt ?? job.updatedAt)}</span>
        </div>
        {job.error && job.status !== "cancelled" && <div className="activity-error">{truncate(job.error, 150)}</div>}
        {job.warnings.length > 0 && job.status === "completed" && (
          <div className="activity-warning">
            Uploaded, with {job.warnings.length} warning{job.warnings.length === 1 ? "" : "s"}: {truncate(job.warnings[0], 110)}
          </div>
        )}
      </div>
      <span className={`badge badge-${job.status}`}>{jobStatusLabel(job)}</span>
    </div>
  );
}

function Onboarding({
  hasCredentials,
  onConnect,
  onOpenGuide,
  onOpenSettings,
  onOpenExternal,
  connecting,
}: {
  hasCredentials: boolean;
  onConnect: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
  onOpenExternal: (url: string) => void;
  connecting: boolean;
}) {
  const steps = [
    {
      n: 1,
      title: "Create your Google OAuth client",
      copy: "Enable YouTube Data API v3, then create a Desktop app OAuth client and paste its ID and secret.",
      done: hasCredentials,
      action: hasCredentials ? "Credentials saved" : "Open Settings",
      onClick: onOpenSettings,
    },
    {
      n: 2,
      title: "Add your Google accounts",
      copy: "Pick a Gmail account or Brand Account in Google's chooser. Repeat to add more channels.",
      done: false,
      action: "Setup guide",
      onClick: onOpenGuide,
    },
    {
      n: 3,
      title: "Queue videos per channel",
      copy: "Queue videos per channel. Each upload can have its own title, thumbnail, subtitles and schedule.",
      done: false,
      action: null,
      onClick: undefined,
    },
  ];

  return (
    <>
      <section className="card onboarding-hero">
        <div className="onboarding-mark" aria-hidden="true">
          <Sparkles size={26} />
        </div>
        <div className="eyebrow">Setup</div>
        <h2>Publish to every channel from one place.</h2>
        <p>
          Connect unlimited YouTube channels and publish on autopilot with a guaranteed gap between uploads.
        </p>
        <div className="onboarding-actions">
          {hasCredentials ? (
            <button className="btn btn-primary btn-lg" onClick={onConnect} disabled={connecting}>
              {connecting ? "Waiting for your browser…" : "Add a Google account"}
            </button>
          ) : (
            <button className="btn btn-primary btn-lg" onClick={onOpenSettings}>
              <ShieldCheck size={18} /> Start Google Cloud setup
            </button>
          )}
          <button className="btn btn-secondary btn-lg" onClick={onOpenGuide}>
            Read the setup guide
          </button>
        </div>
        <div className="onboarding-links">
          <button className="link-btn" onClick={() => onOpenExternal(OAUTH_SETUP_LINKS.credentials)}>
            Google Cloud credentials <ArrowUpRight size={14} />
          </button>
          <button className="link-btn" onClick={() => onOpenExternal(OAUTH_SETUP_LINKS.library)}>
            Enable YouTube Data API v3 <ArrowUpRight size={14} />
          </button>
        </div>
      </section>

      <section className="onboarding-steps">
        {steps.map((step) => (
          <div key={step.n} className={`card step-card ${step.done ? "is-done" : ""}`}>
            <div className="step-head">
              <span className="step-number">{step.done ? <Check size={16} /> : step.n}</span>
              <h3>{step.title}</h3>
            </div>
            <p>{step.copy}</p>
            {step.action && (
              <button className="link-btn" onClick={step.onClick}>
                {step.action} <ArrowRight size={15} />
              </button>
            )}
          </div>
        ))}
      </section>

      <section className="card onboarding-note">
        <ShieldCheck size={20} />
        <div>
          <strong>Private by design.</strong>
          <span>Tokens and client secret are encrypted on this PC. Videos stream straight to YouTube.</span>
        </div>
      </section>
    </>
  );
}
