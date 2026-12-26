import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StateView, PageKey, PickedFile, ToastMessage } from "./types";
import { command, demoMode, describeError, errorMessage, isDesktop } from "./lib/api";
import { ActionsContext } from "./lib/context";
import type { ActionOptions, AppActions, ConfirmOptions } from "./lib/actions";
import { useNow } from "./lib/hooks";
import { Sidebar, Topbar } from "./components/Layout";
import { Toasts } from "./components/Toasts";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Overview } from "./pages/Overview";
import { Channels } from "./pages/Channels";
import { Compose } from "./pages/Compose";
import { Queue } from "./pages/Queue";
import { Library } from "./pages/Library";
import { History } from "./pages/History";
import { Settings } from "./pages/Settings";
import { SetupGuide } from "./pages/SetupGuide";
import { ThemeModal } from "./components/ThemePicker";
import { BrandMark } from "./components/BrandMark";
import { applyTheme, loadStoredTheme, themeById } from "./lib/themes";

const PAGES: PageKey[] = ["overview", "channels", "compose", "queue", "library", "history", "settings"];

function loadStoredPage(): PageKey {
  try {
    const stored = sessionStorage.getItem("channelpilot.page") as PageKey | null;
    if (stored && PAGES.includes(stored)) return stored;
  } catch {
    // sessionStorage can be unavailable in hardened webviews; fall back to Overview.
  }
  return "overview";
}

function loadStoredChannel(): string | null {
  try {
    return sessionStorage.getItem("channelpilot.channel");
  } catch {
    return null;
  }
}

function isStateView(value: unknown): value is StateView {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<StateView>;
  return typeof candidate.appVersion === "string" && Array.isArray(candidate.accounts) && Array.isArray(candidate.queue) && !!candidate.settings;
}

export default function App() {
  const [state, setState] = useState<StateView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState<PageKey>(loadStoredPage);
  const [channelId, setChannelId] = useState<string | null>(loadStoredChannel);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("channelpilot.sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [guideOpen, setGuideOpen] = useState(false);
  const [theme, setTheme] = useState<string>(() => loadStoredTheme());
  const [themesOpen, setThemesOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{ options: ConfirmOptions; resolve: (value: boolean) => void } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const toastId = useRef(0);
  const now = useNow(1000);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const changeTheme = useCallback((next: string) => {
    const applied = themeById(next);
    applyTheme(applied.id);
    setTheme(applied.id);
  }, []);

  const notify = useCallback(
    (kind: ToastMessage["kind"], title: string, detail?: string) => {
      const id = ++toastId.current;
      setToasts((current) => [...current.slice(-4), { id, kind, title, detail }]);
      window.setTimeout(() => dismissToast(id), kind === "error" ? 9500 : 5000);
    },
    [dismissToast],
  );

  const loadState = useCallback(async () => {
    setLoadError(null);
    try {
      const loaded = await command<StateView>("get_app_state");
      setState(loaded);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // The background upload worker emits `state-changed`; follow it live while the app is open.
  useEffect(() => {
    if (!isDesktop) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<StateView>("state-changed", (event) => {
          if (!disposed && isStateView(event.payload)) setState(event.payload);
        }),
      )
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Live events are an enhancement; commands still return fresh state after each action.
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // Keep the selected channel valid when accounts are disconnected.
  const allChannels = useMemo(
    () => (state ? state.accounts.flatMap((account) => account.channels) : []),
    [state],
  );
  const fallbackChannelId = useMemo(() => {
    if (channelId && allChannels.some((channel) => channel.id === channelId)) return channelId;
    return allChannels[0]?.id ?? null;
  }, [allChannels, channelId]);

  useEffect(() => {
    if (!state) return;
    if (channelId && !allChannels.some((channel) => channel.id === channelId)) {
      const next = allChannels[0]?.id ?? null;
      setChannelId(next);
      try {
        if (next) sessionStorage.setItem("channelpilot.channel", next);
        else sessionStorage.removeItem("channelpilot.channel");
      } catch {
        // ignore storage errors
      }
    }
  }, [state, channelId, allChannels]);

  const navigate = useCallback((next: PageKey) => {
    setPage(next);
    try {
      sessionStorage.setItem("channelpilot.page", next);
    } catch {
      // ignore
    }
  }, []);

  const persistChannel = useCallback((next: string | null) => {
    setChannelId(next);
    try {
      if (next) sessionStorage.setItem("channelpilot.channel", next);
      else sessionStorage.removeItem("channelpilot.channel");
    } catch {
      // ignore
    }
  }, []);

  const selectChannel = useCallback(
    (next: string, targetPage: PageKey = "library") => {
      persistChannel(next);
      navigate(targetPage);
    },
    [persistChannel, navigate],
  );

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setConfirmState({ options, resolve });
      }),
    [],
  );
  const resolveConfirm = (value: boolean) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };

  const openExternal = useCallback(
    (url: string) => {
      if (!/^https:\/\//i.test(url)) {
        notify("error", "That link can't be opened.");
        return;
      }
      void command("open_external", { url }).catch((error) => {
        const { title, detail } = describeError(error);
        notify("error", title || "Couldn't open the link.", detail || undefined);
      });
    },
    [notify],
  );

  const invoke = useCallback(
    async <T,>(name: string, args?: Record<string, unknown>, options?: ActionOptions<T>): Promise<T | undefined> => {
      try {
        const result = await command<T>(name, args);
        if (isStateView(result)) setState(result);
        if (options?.success) {
          const message = typeof options.success === "function" ? options.success(result) : options.success;
          notify("success", message);
        }
        return result;
      } catch (error) {
        const { title, detail } = describeError(error);
        if (options?.toastErrors === false) {
          throw new Error(detail ? `${title} — ${detail}` : title);
        }
        notify("error", title, detail || undefined);
        return undefined;
      }
    },
    [notify],
  );

  const refreshState = useCallback(async () => {
    try {
      const loaded = await command<StateView>("get_app_state");
      if (isStateView(loaded)) setState(loaded);
    } catch {
      // Silent: the visible data is still valid and the next explicit action will retry.
    }
  }, []);

  const pickFiles = useCallback(async (): Promise<PickedFile[]> => {
    try {
      const files = await command<PickedFile[]>("pick_video_files");
      return Array.isArray(files) ? files : [];
    } catch (error) {
      const { title, detail } = describeError(error);
      notify("error", title || "Couldn't open the file picker.", detail || undefined);
      return [];
    }
  }, [notify]);

  const pickFile = useCallback(
    async (kind: "thumbnail" | "captions"): Promise<string | null> => {
      try {
        const path = await command<string | null>("pick_single_file", { kind });
        return path ?? null;
      } catch (error) {
        const { title, detail } = describeError(error);
        notify("error", title || "Couldn't open the file picker.", detail || undefined);
        return null;
      }
    },
    [notify],
  );

  const connectGoogle = useCallback(async (): Promise<StateView | undefined> => {
    if (connecting) return undefined;
    setConnecting(true);
    const before = new Set(state?.accounts.flatMap((account) => account.channels.map((channel) => channel.id)) ?? []);
    try {
      const result = await invoke<StateView>("connect_google_account", {}, { toastErrors: false });
      if (!result) return undefined;
      const added = result.accounts
        .flatMap((account) => account.channels)
        .filter((channel) => !before.has(channel.id));
      const accountCount = result.accounts.length;
      notify(
        "success",
        "Google account added.",
        added.length > 0
          ? `${added.map((channel) => channel.title).join(", ")} ${added.length === 1 ? "is" : "are"} ready. ${accountCount} channel${accountCount === 1 ? "" : "s"} connected in total.${
              added.length === 1
                ? " To add a Brand Account channel under the same Gmail address, click Add Google account again and pick that Brand Account in Google's chooser."
                : ""
            }`
          : "These channels were already connected; their authorization and channel list were refreshed.",
      );
      if (added.length > 0) {
        const firstNew = added[0].id;
        persistChannel(firstNew);
        navigate("channels");
      }
      return result;
    } catch (error) {
      const { title, detail } = describeError(error);
      notify("error", title || "Google sign-in didn't finish.", detail || undefined);
      return undefined;
    } finally {
      setConnecting(false);
    }
  }, [connecting, invoke, navigate, notify, persistChannel, state]);

  const actions: AppActions | null = useMemo(() => {
    if (!state) return null;
    return {
      state,
      invoke,
      notify,
      refreshState,
      confirm,
      openExternal,
      navigate,
      selectChannel,
      pickFiles,
      pickFile,
      fallbackChannelId,
      connecting,
      connectGoogle,
    };
  }, [state, invoke, notify, refreshState, confirm, openExternal, navigate, selectChannel, pickFiles, pickFile, fallbackChannelId, connecting, connectGoogle]);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem("channelpilot.sidebar", next ? "collapsed" : "expanded");
      } catch {
        // ignore
      }
      return next;
    });
  };

  if (!state || !actions) {
    return (
      <div className="splash">
        <div className="splash-card">
          <div className="splash-mark" aria-hidden="true">
            <BrandMark size={72} idPrefix="splash" />
          </div>
          <div className="splash-brand">ChannelPilot</div>
          {loadError ? (
            <>
              <p className="splash-error">ChannelPilot couldn't load its local data.</p>
              <p className="splash-detail">{loadError}</p>
              <button className="btn btn-primary" onClick={() => void loadState()}>
                Try again
              </button>
            </>
          ) : (
            <p className="splash-loading">Opening your publishing studio…</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <ActionsContext.Provider value={actions}>
      <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
        <Sidebar
          page={page}
          onNavigate={navigate}
          state={state}
          collapsed={collapsed}
          onToggle={toggleCollapsed}
          themeName={themeById(theme).name}
          onOpenThemes={() => setThemesOpen(true)}
        />
        <div className="app-main">
          <Topbar
            page={page}
            state={state}
            now={now}
            demo={demoMode}
            connecting={connecting}
            hasCredentials={state.settings.oauthClientId !== "" && state.settings.hasClientSecret}
            onNewUpload={() => navigate("compose")}
            onConnectGoogle={() => void connectGoogle()}
            onOpenSettings={() => navigate("settings")}
            onOpenThemes={() => setThemesOpen(true)}
          />
          <main className="content" id="main-content">
            {page === "overview" && (
              <Overview
                state={state}
                now={now}
                onNavigate={navigate}
                onSelectChannel={selectChannel}
                onConnect={() => void connectGoogle()}
                onOpenGuide={() => setGuideOpen(true)}
                onOpenSettings={() => navigate("settings")}
                onOpenExternal={openExternal}
                connecting={connecting}
              />
            )}
            {page === "channels" && <Channels />}
            {page === "compose" && (
              <Compose channelId={fallbackChannelId} onSelectChannel={(id) => persistChannel(id)} />
            )}
            {page === "queue" && <Queue initialChannelId={null} />}
            {page === "library" && <Library initialChannelId={fallbackChannelId} />}
            {page === "history" && <History />}
            {page === "settings" && (
              <Settings onOpenGuide={() => setGuideOpen(true)} theme={theme} onChangeTheme={changeTheme} />
            )}
          </main>
        </div>
      </div>

      <Toasts toasts={toasts} onDismiss={dismissToast} />

      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.options.title ?? ""}
        message={confirmState?.options.message ?? ""}
        confirmLabel={confirmState?.options.confirmLabel}
        danger={confirmState?.options.danger ?? true}
        onConfirm={() => resolveConfirm(true)}
        onCancel={() => resolveConfirm(false)}
      />

      <SetupGuide open={guideOpen} onClose={() => setGuideOpen(false)} onOpenExternal={openExternal} />

      <ThemeModal open={themesOpen} theme={theme} onChange={changeTheme} onClose={() => setThemesOpen(false)} />
    </ActionsContext.Provider>
  );
}
