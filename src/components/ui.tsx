import { useEffect, useState } from "react";
import { ChevronDown, Timer, Zap } from "lucide-react";
import type { AccountView, StateView } from "../types";
import { channelInitials, formatCountdown, formatDateTime, isUploadingNow } from "../lib/format";

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: number;
  square?: boolean;
  className?: string;
}

export function Avatar({ src, name, size = 40, square = false, className = "" }: AvatarProps) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  const showImage = Boolean(src) && !broken;
  return (
    <span
      className={`avatar ${square ? "avatar-square" : ""} ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.34) }}
      aria-hidden="true"
    >
      <span className="avatar-fallback">{initialsOf(name)}</span>
      {showImage && (
        <img
          src={src ?? undefined}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      )}
    </span>
  );
}

interface ChannelSelectProps {
  accounts: AccountView[];
  value: string;
  onChange: (channelId: string) => void;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
}

export function ChannelSelect({ accounts, value, onChange, disabled, placeholder, id }: ChannelSelectProps) {
  return (
    <div className={`select-wrap ${disabled ? "is-disabled" : ""}`}>
      <select
        id={id}
        className="select-input"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {accounts.map((account) => (
          <optgroup key={account.id} label={account.email}>
            {account.channels.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.title}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <ChevronDown size={16} className="select-chevron" aria-hidden="true" />
    </div>
  );
}

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, description, disabled }: ToggleProps) {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? "is-on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
  if (!label && !description) return control;
  return (
    <div className="toggle-row">
      <div className="toggle-copy">
        {label && <div className="toggle-label">{label}</div>}
        {description && <div className="toggle-desc">{description}</div>}
      </div>
      {control}
    </div>
  );
}

export interface CooldownInfo {
  active: boolean;
  uploading: boolean;
  remainingMs: number;
  chip: string;
  chipDetail: string;
}

export function cooldownInfo(state: StateView, now: number): CooldownInfo {
  const uploading = isUploadingNow(state);
  const until = state.cooldownUntil ? new Date(state.cooldownUntil).getTime() : 0;
  const remainingMs = Number.isFinite(until) ? Math.max(0, until - now) : 0;
  if (uploading) {
    return {
      active: false,
      uploading: true,
      remainingMs,
      chip: "Uploading now",
      chipDetail: "An upload is in progress.",
    };
  }
  if (remainingMs > 0) {
    return {
      active: true,
      uploading: false,
      remainingMs,
      chip: formatCountdown(remainingMs),
      chipDetail: `Next upload starts in ${formatCountdown(remainingMs)}. The 2-minute gap is active.`,
    };
  }
  const queued = state.queue.some((job) => job.status === "queued");
  return {
    active: false,
    uploading: false,
    remainingMs: 0,
    chip: queued ? "Starting next upload" : "Gap ready",
    chipDetail: queued
      ? "The worker is starting the next queued upload."
      : `No active gap. After the next upload, ChannelPilot waits ${state.settings.cooldownSecs >= 60 ? `${Math.round(state.settings.cooldownSecs / 60)} min` : `${state.settings.cooldownSecs}s`}.`,
  };
}

export function CooldownChip({ state, now }: { state: StateView; now: number }) {
  const info = cooldownInfo(state, now);
  return (
    <div className={`cooldown-chip ${info.uploading ? "is-uploading" : info.active ? "is-cooling" : ""}`} title={info.chipDetail}>
      {info.uploading ? <Zap size={15} /> : <Timer size={15} />}
      <span className="cooldown-chip-label">{info.uploading ? "Uploading" : "Next upload"}</span>
      <span className="cooldown-chip-value mono">{info.uploading ? "Live" : info.chip}</span>
    </div>
  );
}

export function PrivacyBadge({ privacy, scheduled }: { privacy: string; scheduled?: boolean }) {
  const label = scheduled ? "Scheduled" : privacy.charAt(0).toUpperCase() + privacy.slice(1);
  return <span className={`badge badge-privacy badge-${scheduled ? "scheduled" : privacy}`}>{label}</span>;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function formatPublishAt(publishAt?: string | null): string {
  return publishAt ? formatDateTime(publishAt) : "";
}

export function ChannelIdentity({
  title,
  handle,
  email,
  size = 36,
}: {
  title: string;
  handle?: string | null;
  email?: string | null;
  size?: number;
}) {
  return (
    <div className="channel-identity">
      <Avatar name={title} size={size} square />
      <div className="channel-identity-copy">
        <span className="channel-identity-title">{title}</span>
        <span className="channel-identity-sub">
          {handle ? (handle.startsWith("@") ? handle : `@${handle}`) : email ?? "YouTube channel"}
        </span>
      </div>
    </div>
  );
}

export { channelInitials };
