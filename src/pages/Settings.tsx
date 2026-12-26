import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  FolderOpen,
  Info,
  KeyRound,
  Palette,
  Save,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { OAUTH_SETUP_LINKS } from "../lib/constants";
import { useActions } from "../lib/context";
import { formatNumber } from "../lib/format";
import type { OAuthClientFile } from "../types";
import { ThemeGallery } from "../components/ThemePicker";

interface SettingsProps {
  onOpenGuide: () => void;
  theme: string;
  onChangeTheme: (id: string) => void;
}

export function Settings({ onOpenGuide, theme, onChangeTheme }: SettingsProps) {
  const actions = useActions();
  const { state } = actions;
  const [clientId, setClientId] = useState(state.settings.oauthClientId);
  const [clientSecret, setClientSecret] = useState("");
  const [projectId, setProjectId] = useState(state.settings.oauthProjectId ?? "");
  const [showSecret, setShowSecret] = useState(false);
  const [savingOauth, setSavingOauth] = useState(false);
  const [importing, setImporting] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const [cooldownInput, setCooldownInput] = useState(String(state.settings.cooldownSecs));
  const [quotaInput, setQuotaInput] = useState(String(state.settings.quotaLimit));
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    setClientId(state.settings.oauthClientId);
    setProjectId(state.settings.oauthProjectId ?? "");
  }, [state.settings.oauthClientId, state.settings.oauthProjectId]);

  useEffect(() => {
    setCooldownInput(String(state.settings.cooldownSecs));
    setQuotaInput(String(state.settings.quotaLimit));
  }, [state.settings.cooldownSecs, state.settings.quotaLimit]);

  const cooldown = Number(cooldownInput);
  const quota = Number(quotaInput);
  const cooldownValid = Number.isFinite(cooldown) && cooldown >= 120 && cooldown <= 3600 && Number.isInteger(cooldown);
  const quotaValid = Number.isFinite(quota) && quota >= 1000 && quota <= 100000000 && Number.isInteger(quota);
  const generalDirty = cooldownInput !== String(state.settings.cooldownSecs) || quotaInput !== String(state.settings.quotaLimit);
  const oauthDirty = clientId !== state.settings.oauthClientId || projectId !== (state.settings.oauthProjectId ?? "") || clientSecret.trim() !== "";

  const importJson = async () => {
    setImporting(true);
    setOauthError(null);
    try {
      const file = await actions.invoke<OAuthClientFile | null>("pick_oauth_client_file", {}, { toastErrors: false });
      if (!file) return;
      setClientId(file.clientId);
      setClientSecret(file.clientSecret);
      setProjectId(file.projectId ?? "");
      actions.notify("info", "OAuth client JSON loaded.", "Review the details below, then press Save credentials.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setOauthError(message);
      actions.notify("error", "Couldn't use that JSON file.", message);
    } finally {
      setImporting(false);
    }
  };

  const saveOauth = async () => {
    setOauthError(null);
    if (!clientId.trim().endsWith(".apps.googleusercontent.com")) {
      setOauthError("That doesn't look like a Google OAuth client ID. It should end with .apps.googleusercontent.com.");
      return;
    }
    if (clientId.trim() !== state.settings.oauthClientId && !clientSecret.trim()) {
      setOauthError("You changed the client ID, so enter its OAuth client secret as well.");
      return;
    }
    if (!state.settings.hasClientSecret && !clientSecret.trim()) {
      setOauthError("Enter the OAuth client secret that Google gave you.");
      return;
    }
    setSavingOauth(true);
    try {
      const result = await actions.invoke(
        "save_oauth_settings",
        {
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim() || null,
          projectId: projectId.trim() || null,
        },
        { toastErrors: false },
      );
      if (result === undefined) return;
      setClientSecret("");
      actions.notify("success", "Google OAuth credentials saved.", "You can now add Google accounts from Channels.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setOauthError(message);
    } finally {
      setSavingOauth(false);
    }
  };

  const saveGeneral = async () => {
    setGeneralError(null);
    if (!cooldownValid) {
      setGeneralError("The gap must be a whole number of seconds between 120 (2 minutes) and 3,600 (60 minutes).");
      return;
    }
    if (!quotaValid) {
      setGeneralError("Daily quota limit must be a whole number between 1,000 and 100,000,000.");
      return;
    }
    setSavingGeneral(true);
    try {
      const result = await actions.invoke(
        "save_general_settings",
        { cooldownSecs: cooldown, quotaLimit: quota },
        { toastErrors: false },
      );
      if (result === undefined) return;
      actions.notify("success", "Upload settings saved.", `ChannelPilot now waits at least ${cooldown} seconds between uploads.`);
    } catch (error) {
      setGeneralError(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingGeneral(false);
    }
  };

  const setPreset = (seconds: number) => {
    setCooldownInput(String(seconds));
    setGeneralError(null);
  };

  const setupChecklist = [
    { title: "Create or pick a Google Cloud project", link: "https://console.cloud.google.com/projectcreate", linkLabel: "Open Google Cloud" },
    { title: "Enable YouTube Data API v3", link: OAUTH_SETUP_LINKS.library, linkLabel: "API Library" },
    { title: "Configure the OAuth consent screen", link: OAUTH_SETUP_LINKS.consent, linkLabel: "Audience & consent" },
    { title: "Create a Desktop app OAuth client and import its JSON", link: OAUTH_SETUP_LINKS.credentials, linkLabel: "Credentials" },
  ];

  return (
    <div className="page-stack">
      <section className="card settings-hero">
        <div className="settings-hero-main">
          <div className="eyebrow">Settings</div>
          <h2>Connect your Google Cloud project.</h2>
          <div className="hero-actions">
            <button className="btn btn-primary" onClick={onOpenGuide}>
              <BookOpen size={16} /> Setup guide
            </button>
          </div>
        </div>
        <div className="settings-hero-side">
          <div className="oauth-status">
            <div className={`oauth-status-icon ${state.settings.oauthClientId ? "is-ok" : ""}`}>
              <KeyRound size={20} />
            </div>
            <div>
              <div className="oauth-status-title">Current OAuth client</div>
              <div className="oauth-status-value">
                {state.settings.oauthClientId || "Not configured yet"}
              </div>
              <div className="oauth-status-sub">
                {state.settings.hasClientSecret ? "Client secret saved securely for your Windows user" : "No secret saved yet"}
                {state.settings.oauthProjectId ? ` · Project ${state.settings.oauthProjectId}` : ""}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="card settings-card appearance-card">
        <div className="panel-head">
          <div>
            <h3>
              <Palette size={18} /> Appearance
            </h3>

          </div>
        </div>
        <ThemeGallery theme={theme} onChange={onChangeTheme} />
      </section>

      <div className="settings-grid">
        {/* OAuth client ------------------------------------------------------------------- */}
        <section className="card settings-card">
          <div className="panel-head">
            <div>
              <h3>
                <KeyRound size={18} /> Google OAuth client
              </h3>
            </div>
          </div>

          <ol className="setup-checklist">
            {setupChecklist.map((item, index) => (
              <li key={item.title}>
                <span className="checklist-num">{index + 1}</span>
                <span className="checklist-text">{item.title}</span>
                <button className="link-btn" onClick={() => actions.openExternal(item.link)}>
                  {item.linkLabel} <ArrowUpRight size={13} />
                </button>
              </li>
            ))}
          </ol>

          {oauthError && (
            <div className="inline-error" role="alert">
              {oauthError}
            </div>
          )}

          <div className="field">
            <div className="field-head">
              <label htmlFor="oauth-client-id">OAuth client ID</label>
            </div>
            <input
              id="oauth-client-id"
              className="text-input mono-input"
              type="text"
              spellCheck={false}
              autoComplete="off"
              placeholder="1234567890-xxxxxxxxxxxxxxxx.apps.googleusercontent.com"
              value={clientId}
              onChange={(event) => {
                setClientId(event.target.value);
                setOauthError(null);
              }}
            />
            <div className="field-hint">Found in the downloaded JSON as <span className="mono">installed.client_id</span>.</div>
          </div>

          <div className="field">
            <div className="field-head">
              <label htmlFor="oauth-client-secret">OAuth client secret</label>
              {state.settings.hasClientSecret && (
                <span className="saved-pill">
                  <CheckCircle2 size={13} /> Saved
                </span>
              )}
            </div>
            <div className="input-with-action">
              <input
                id="oauth-client-secret"
                className="text-input mono-input"
                type={showSecret ? "text" : "password"}
                spellCheck={false}
                autoComplete="new-password"
                placeholder={state.settings.hasClientSecret ? "Leave blank to keep the saved secret" : "GOCSPX-…"}
                value={clientSecret}
                onChange={(event) => {
                  setClientSecret(event.target.value);
                  setOauthError(null);
                }}
              />
              <button
                type="button"
                className="icon-btn icon-btn-bordered input-action"
                aria-label={showSecret ? "Hide client secret" : "Show client secret"}
                title={showSecret ? "Hide" : "Show"}
                onClick={() => setShowSecret((visible) => !visible)}
              >
                {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <div className="field-hint">
              Encrypted with Windows DPAPI before it's written to disk. It is only shown when you paste or import it.
            </div>
          </div>

          <div className="field">
            <div className="field-head">
              <label htmlFor="oauth-project-id">Google Cloud project name or ID (optional)</label>
            </div>
            <input
              id="oauth-project-id"
              className="text-input"
              type="text"
              spellCheck={false}
              placeholder="my-youtube-publisher"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
            />
          </div>

          <div className="settings-card-foot">
            <button className="btn btn-soft" onClick={() => void importJson()} disabled={importing || savingOauth}>
              <FileJson size={16} /> {importing ? "Opening…" : "Import client JSON"}
            </button>
            <button className="btn btn-primary" onClick={() => void saveOauth()} disabled={savingOauth || (!oauthDirty && state.settings.oauthClientId !== "")}>
              <Save size={16} /> {savingOauth ? "Saving…" : "Save credentials"}
            </button>
          </div>
        </section>

        {/* Pacing & quota ----------------------------------------------------------------- */}
        <div className="settings-side">
          <section className="card settings-card">
            <div className="panel-head">
              <div>
                <h3>
                  <Timer size={18} /> Upload pacing
                </h3>
              </div>
            </div>

            {generalError && (
              <div className="inline-error" role="alert">
                {generalError}
              </div>
            )}

            <div className="field">
              <div className="field-head">
                <label htmlFor="cooldown-input">Gap between uploads (seconds)</label>
                <span className={`field-counter ${!cooldownValid ? "is-over" : ""}`}>
                  {cooldownValid ? `${(cooldown / 60).toFixed(cooldown % 60 === 0 ? 0 : 1)} min` : "invalid"}
                </span>
              </div>
              <input
                id="cooldown-input"
                type="number"
                min={120}
                max={3600}
                step={1}
                className={`text-input ${!cooldownValid ? "has-error" : ""}`}
                value={cooldownInput}
                onChange={(event) => {
                  setCooldownInput(event.target.value);
                  setGeneralError(null);
                }}
              />
              <div className="preset-row">
                {[120, 180, 300, 600].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`chip-filter ${cooldown === preset ? "is-active" : ""}`}
                    onClick={() => setPreset(preset)}
                  >
                    {preset / 60} min
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="field-head">
                <label htmlFor="quota-input">General API quota per day (units)</label>
              </div>
              <input
                id="quota-input"
                type="number"
                min={1000}
                max={100000000}
                step={1000}
                className={`text-input ${!quotaValid ? "has-error" : ""}`}
                value={quotaInput}
                onChange={(event) => {
                  setQuotaInput(event.target.value);
                  setGeneralError(null);
                }}
              />
              <div className="field-hint">
                {quotaValid ? "Default 10,000 units/day per project." : "Enter a whole number between 1,000 and 100,000,000."}
              </div>
            </div>

            <div className="settings-card-foot">
              <button className="btn btn-primary" onClick={() => void saveGeneral()} disabled={savingGeneral || !generalDirty}>
                <Save size={16} /> {savingGeneral ? "Saving…" : generalDirty ? "Save upload settings" : "Saved"}
              </button>
            </div>
          </section>

          <section className="card settings-card">
            <div className="panel-head">
              <div>
                <h3>
                  <Clock3 size={18} /> Quota today
                </h3>
              </div>
            </div>
            {state.quota.length === 0 ? (
              <div className="empty-inline">
                <Info size={17} />
                <span>No API calls tracked yet.</span>
              </div>
            ) : (
              <div className="quota-table">
                {state.quota.map((quotaRow) => {
                  const pct = Math.min(100, (quotaRow.units / Math.max(1, quotaRow.limit)) * 100);
                  const uploadPct = Math.min(100, (quotaRow.uploads / Math.max(1, quotaRow.uploadLimit)) * 100);
                  return (
                    <div key={quotaRow.clientId} className="quota-row">
                      <div className="quota-row-head">
                        <div>
                          <strong>{quotaRow.projectId ?? "Google Cloud project"}</strong>
                          <span className="mono">{quotaRow.clientId}</span>
                        </div>
                        <span className="mono">
                          {formatNumber(quotaRow.units)} / {formatNumber(quotaRow.limit)} units
                        </span>
                      </div>
                      <div className="progress">
                        <span className={`progress-fill ${pct > 85 ? "is-danger" : pct > 65 ? "is-warm" : "is-ok"}`} style={{ width: `${Math.max(2, pct)}%` }} />
                      </div>
                      <div className="quota-row-head quota-row-uploads">
                        <span>Uploads</span>
                        <span className="mono">
                          {formatNumber(quotaRow.uploads)} / {formatNumber(quotaRow.uploadLimit)} videos
                        </span>
                      </div>
                      <div className="progress">
                        <span className={`progress-fill ${uploadPct > 85 ? "is-danger" : uploadPct > 65 ? "is-warm" : "is-ok"}`} style={{ width: `${Math.max(2, uploadPct)}%` }} />
                      </div>
                      <div className="quota-row-foot">
                        <span>Resets at midnight Pacific Time ({quotaRow.date} in use)</span>
                        <button className="link-btn" onClick={() => actions.openExternal(OAUTH_SETUP_LINKS.quota)}>
                          Request more quota <ArrowUpRight size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="quota-costs">
              <div><span>Video upload (own daily bucket)</span><strong>1 of 100 uploads/day</strong></div>
              <div><span>Captions</span><strong>400 units each</strong></div>
              <div><span>Edit details / thumbnail / playlist item</span><strong>50 units each</strong></div>
              <div><span>List channels, videos or playlists</span><strong>1 unit each</strong></div>
            </div>
          </section>
        </div>
      </div>

      {/* Data & privacy -------------------------------------------------------------------- */}
      <section className="card settings-card">
        <div className="panel-head">
          <div>
            <h3>
              <ShieldCheck size={18} /> Data &amp; privacy
            </h3>
          </div>
          <button className="btn btn-soft btn-sm" onClick={() => void actions.invoke("open_data_folder")}>
            <FolderOpen size={15} /> Open data folder
          </button>
        </div>
        <div className="data-grid">
          <div className="data-item">
            <span>Data folder</span>
            <strong className="mono">{state.dataDir}</strong>
          </div>
          <div className="data-item">
            <span>App version</span>
            <strong>ChannelPilot {state.appVersion}</strong>
          </div>
          <div className="data-item">
            <span>OAuth client secret &amp; refresh tokens</span>
            <strong>Encrypted with Windows DPAPI</strong>
          </div>
          <div className="data-item">
            <span>Video files</span>
            <strong>Streamed from their original location</strong>
          </div>
          <div className="data-item">
            <span>Servers operated by ChannelPilot</span>
            <strong>None — direct to Google over HTTPS</strong>
          </div>
          <div className="data-item">
            <span>Telemetry / analytics</span>
            <strong>None</strong>
          </div>
        </div>
        <button className="link-btn" onClick={() => actions.openExternal(OAUTH_SETUP_LINKS.permissions)}>
          See which apps can access your Google Account <ExternalLink size={13} />
        </button>
      </section>
    </div>
  );
}
