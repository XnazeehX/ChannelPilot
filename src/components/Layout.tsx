import {
  History,
  LayoutDashboard,
  ListVideo,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Tv,
  UploadCloud,
} from "lucide-react";
import type { PageKey, StateView } from "../types";
import { CooldownChip } from "./ui";
import { BrandMark } from "./BrandMark";

export const PAGE_META: Record<PageKey, { title: string }> = {
  overview: { title: "Overview" },
  channels: { title: "Channels" },
  compose: { title: "New upload" },
  queue: { title: "Upload queue" },
  library: { title: "Library" },
  history: { title: "History" },
  settings: { title: "Settings" },
};

interface SidebarProps {
  page: PageKey;
  onNavigate: (page: PageKey) => void;
  state: StateView;
  collapsed: boolean;
  onToggle: () => void;
  themeName: string;
  onOpenThemes: () => void;
}

export function Sidebar({ page, onNavigate, state, collapsed, onToggle, themeName, onOpenThemes }: SidebarProps) {
  const channelCount = state.accounts.reduce((sum, account) => sum + account.channels.length, 0);
  const queueCount = state.queue.length;
  const uploading = state.queue.some((job) => job.status === "uploading");
  const active = state.queue.length > 0 || state.history.length > 0;
  const gapSeconds = state.settings.cooldownSecs;
  const gapLabel = gapSeconds % 60 === 0 ? `${gapSeconds / 60} min` : `${gapSeconds} sec`;

  const primary: { key: PageKey; label: string; icon: React.ComponentType<{ size?: number }>; badge?: number; accent?: boolean; hot?: boolean }[] = [
    { key: "overview", label: "Overview", icon: LayoutDashboard },
    { key: "channels", label: "Channels", icon: Tv, badge: channelCount },
    { key: "compose", label: "New upload", icon: Plus, accent: true },
    { key: "queue", label: "Upload queue", icon: UploadCloud, badge: queueCount, hot: uploading },
    { key: "library", label: "Library", icon: ListVideo },
    { key: "history", label: "History", icon: History },
  ];

  return (
    <aside className={`sidebar ${collapsed ? "is-collapsed" : ""}`} aria-label="Main navigation">
      <div className="brand-block">
        <div className="brand-mark" aria-hidden="true">
          <BrandMark size={32} idPrefix="brand" />
        </div>
        {!collapsed && (
          <div className="brand-copy">
            <div className="brand-name">ChannelPilot</div>
            <div className="brand-tag">Publishing studio</div>
          </div>
        )}
      </div>

      <nav className="nav">
        {!collapsed && <div className="nav-label">Workspace</div>}
        {primary.map((item) => {
          const Icon = item.icon;
          const isActive = page === item.key;
          return (
            <button
              key={item.key}
              className={`nav-item ${isActive ? "is-active" : ""} ${item.accent ? "is-accent" : ""} ${item.hot ? "is-hot" : ""}`}
              onClick={() => onNavigate(item.key)}
              title={collapsed ? item.label : undefined}
              aria-current={isActive ? "page" : undefined}
            >
              <span className="nav-icon">
                <Icon size={18} />
              </span>
              {!collapsed && <span className="nav-text">{item.label}</span>}
              {!collapsed && item.badge !== undefined && item.badge > 0 && (
                <span className={`nav-badge ${item.hot ? "is-hot" : ""}`}>{item.badge}</span>
              )}
              {collapsed && item.badge !== undefined && item.badge > 0 && <span className="nav-dot" />}
            </button>
          );
        })}

        {!collapsed && <div className="nav-label nav-label-spaced">System</div>}
        <button
          className="nav-item"
          onClick={onOpenThemes}
          title={collapsed ? `Theme · ${themeName}` : undefined}
        >
          <span className="nav-icon">
            <Palette size={18} />
          </span>
          {!collapsed && (
            <>
              <span className="nav-text">Themes</span>
              <span className="nav-theme-dot" aria-hidden="true" />
            </>
          )}
        </button>
        <button
          className={`nav-item ${page === "settings" ? "is-active" : ""}`}
          onClick={() => onNavigate("settings")}
          title={collapsed ? "Settings" : undefined}
          aria-current={page === "settings" ? "page" : undefined}
        >
          <span className="nav-icon">
            <Settings size={18} />
          </span>
          {!collapsed && <span className="nav-text">Settings</span>}
        </button>
      </nav>

      <div className="sidebar-spacer" />

      {!collapsed && (
        <div className="side-status">
          <div className="side-status-head">
            <span className={`pulse-dot ${active ? "is-on" : ""}`} />
            {uploading ? "Publisher is uploading" : queueCount > 0 ? "Publisher is waiting" : "Publisher is ready"}
          </div>
          <div className="side-status-grid">
            <div>
              <span>Gap between uploads</span>
              <strong>≥ {gapLabel}</strong>
            </div>
            <div>
              <span>In active queue</span>
              <strong>{queueCount}</strong>
            </div>
          </div>
        </div>
      )}

      <div className="sidebar-foot">
        {!collapsed && <span className="sidebar-version">v{state.appVersion}</span>}
        <button
          className="icon-btn sidebar-toggle"
          onClick={onToggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
    </aside>
  );
}

interface TopbarProps {
  page: PageKey;
  state: StateView;
  now: number;
  demo: boolean;
  connecting: boolean;
  hasCredentials: boolean;
  onNewUpload: () => void;
  onConnectGoogle: () => void;
  onOpenSettings: () => void;
  onOpenThemes: () => void;
}

export function Topbar({
  page,
  state,
  now,
  demo,
  connecting,
  hasCredentials,
  onNewUpload,
  onConnectGoogle,
  onOpenSettings,
  onOpenThemes,
}: TopbarProps) {
  const meta = PAGE_META[page];
  const onChannels = page === "channels";
  return (
    <header className="topbar">
      <div className="topbar-copy">
        <h1>{meta.title}</h1>
      </div>
      <div className="topbar-actions">
        {demo && <span className="demo-badge">Demo</span>}
        <button className="icon-btn topbar-icon" onClick={onOpenThemes} aria-label="Themes" title="Themes">
          <Palette size={18} />
        </button>
        {onChannels ? (
          <button
            className="btn btn-primary"
            onClick={() => (hasCredentials ? onConnectGoogle() : onOpenSettings())}
            disabled={connecting}
          >
            <Plus size={17} />
            {hasCredentials ? (connecting ? "Waiting for your browser…" : "Add channel") : "Set up Google"}
          </button>
        ) : (
          <>
            <CooldownChip state={state} now={now} />
            <button className="btn btn-primary" onClick={onNewUpload}>
              <Plus size={17} />
              New upload
            </button>
          </>
        )}
      </div>
    </header>
  );
}
