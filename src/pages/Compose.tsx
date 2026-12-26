import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  FileVideo2,
  Info,
  Layers,
  Plus,
  Trash2,
  Tv,
  UploadCloud,
  X,
} from "lucide-react";
import type { PlaylistOption, UploadMetadata, PickedFile } from "../types";
import { ACCEPTED_VIDEO_EXTENSIONS, EST_CAPTION_QUOTA, EST_WRITE_QUOTA } from "../lib/constants";
import { useActions } from "../lib/context";
import {
  defaultUploadMetadata,
  expandTitle,
  fileStem,
  formatBytes,
  formatDateTime,
  truncate,
} from "../lib/format";
import { firstError, validateMetadata } from "../lib/validation";
import { ChannelSelect, PrivacyBadge } from "../components/ui";
import { MetadataForm } from "../components/MetadataForm";
import { Modal } from "../components/Modal";

interface ComposeProps {
  channelId: string | null;
  onSelectChannel: (channelId: string) => void;
}

export function Compose({ channelId, onSelectChannel }: ComposeProps) {
  const actions = useActions();
  // `invoke` is stable across renders; the full `actions` object changes with every state
  // publish. Depending on `actions` here would restart the playlist effect whenever
  // `list_playlists` updates the quota ledger - an endless loop of YouTube API calls.
  const { state, invoke } = actions;
  const activeChannelId = channelId && actions.fallbackChannelId === channelId ? channelId : actions.fallbackChannelId;

  const [meta, setMeta] = useState<UploadMetadata>(() => defaultUploadMetadata());
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistOption[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState(false);
  const [pickingFiles, setPickingFiles] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [editingFile, setEditingFile] = useState<PickedFile | null>(null);
  const playlistRequest = useRef(0);

  const selectedChannel = useMemo(() => {
    for (const account of state.accounts) {
      const channel = account.channels.find((c) => c.id === activeChannelId);
      if (channel) return { account, channel };
    }
    return null;
  }, [state.accounts, activeChannelId]);

  const loadPlaylists = useCallback(
    async (forChannel: string) => {
      const requestId = ++playlistRequest.current;
      setPlaylistsLoading(true);
      setPlaylistError(false);
      setPlaylists([]);
      try {
        const result = await invoke<PlaylistOption[]>(
          "list_playlists",
          { channelId: forChannel },
          { toastErrors: false },
        );
        if (requestId !== playlistRequest.current) return;
        setPlaylists(result ?? []);
      } catch {
        if (requestId !== playlistRequest.current) return;
        setPlaylists([]);
        setPlaylistError(true);
      } finally {
        if (requestId === playlistRequest.current) setPlaylistsLoading(false);
      }
    },
    [invoke],
  );

  useEffect(() => {
    if (!activeChannelId) {
      setPlaylists([]);
      return;
    }
    setMeta((current) => (current.playlistId ? { ...current, playlistId: null } : current));
    void loadPlaylists(activeChannelId);
  }, [activeChannelId, loadPlaylists]);

  const patch = (next: Partial<UploadMetadata>) => {
    setServerError(null);
    setMeta((current) => ({ ...current, ...next }));
  };

  const errors = showErrors ? validateMetadata(meta, { template: true, sampleFileName: files[0]?.name }) : {};

  const chooseFiles = async () => {
    setPickingFiles(true);
    try {
      const picked = await actions.pickFiles();
      if (!picked || picked.length === 0) return;
      const unsupported = picked.filter((file) => {
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        return !ACCEPTED_VIDEO_EXTENSIONS.includes(ext);
      });
      if (unsupported.length > 0) {
        actions.notify(
          "error",
          "Some files aren't supported videos.",
          `Skipped: ${unsupported.map((f) => f.name).join(", ")}. Use ${ACCEPTED_VIDEO_EXTENSIONS.join(", ")}.`,
        );
      }
      const valid = picked.filter((file) => !unsupported.includes(file));
      setFiles((current) => {
        const existing = new Set(current.map((file) => file.path.toLowerCase()));
        const fresh = valid.filter((file) => !existing.has(file.path.toLowerCase()));
        const skipped = valid.length - fresh.length;
        if (skipped > 0) {
          actions.notify("info", `${skipped} file${skipped === 1 ? " was" : "s were"} already added.`, "Each file can appear once in this batch.");
        }
        const next = [...current, ...fresh];
        if (next.length > 50) {
          actions.notify("info", "Batches are limited to 50 videos.", "Only the first 50 files were kept.");
          return next.slice(0, 50);
        }
        return next;
      });
      setServerError(null);
    } catch (error) {
      actions.notify("error", "Couldn't open the file picker.", error instanceof Error ? error.message : String(error));
    } finally {
      setPickingFiles(false);
    }
  };

  const pickSingleFile = async (kind: "thumbnail" | "captions"): Promise<string | null> => {
    const path = await actions.pickFile(kind);
    if (!path) return null;
    if (kind === "thumbnail" && !/\.(jpe?g|png)$/i.test(path)) {
      throw new Error("Choose a JPG or PNG image for the thumbnail.");
    }
    if (kind === "captions" && !/\.(srt|vtt|sbv)$/i.test(path)) {
      throw new Error("Choose an SRT, VTT or SBV caption file.");
    }
    return path;
  };

  const removeFile = (path: string) => {
    setFiles((current) => current.filter((file) => file.path !== path));
  };

  const submit = async () => {
    setShowErrors(true);
    setServerError(null);
    const validation = validateMetadata(meta, { template: true, sampleFileName: files[0]?.name });
    const first = firstError(validation);
    if (first) {
      actions.notify("error", "Check the form before continuing.", first);
      document.querySelector(".meta-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!activeChannelId) {
      actions.notify("error", "Choose a channel first.", "Pick the channel that should receive these uploads.");
      return;
    }
    if (files.length === 0) {
      actions.notify("error", "Add at least one video file.", "Use “Choose videos” to pick what should be uploaded.");
      return;
    }
    const invalid = files.find((file) => file.name.split(".").pop()?.toLowerCase() === "" || file.size === 0);
    if (invalid) {
      actions.notify("error", `Can't upload ${invalid.name}.`, "The file is empty or has no extension.");
      return;
    }
    const normalized: UploadMetadata = {
      ...meta,
      title: meta.title.trim() || "{filename}",
      defaultLanguage: meta.defaultLanguage || null,
      defaultAudioLanguage: meta.defaultAudioLanguage || null,
      playlistId: meta.playlistId || null,
    };
    setSubmitting(true);
    let queuedCount = 0;
    try {
      // Queue in visible file order. Files without overrides that sit next to each other share one
      // batch call; files with one-off details are sent as individual jobs in their own position.
      let index = 0;
      while (index < files.length) {
        const file = files[index];
        if (file.override) {
          const result = await actions.invoke(
            "add_to_queue",
            { channelId: activeChannelId, files: [file.path], metadata: file.override },
            { toastErrors: false },
          );
          if (result === undefined) throw new Error(`Couldn't queue ${file.name}.`);
          queuedCount += 1;
          index += 1;
        } else {
          const group: PickedFile[] = [];
          while (index < files.length && !files[index].override) {
            group.push(files[index]);
            index += 1;
          }
          const result = await actions.invoke(
            "add_to_queue",
            { channelId: activeChannelId, files: group.map((f) => f.path), metadata: normalized },
            { toastErrors: false },
          );
          if (result === undefined) throw new Error(`Couldn't queue ${group.map((f) => f.name).join(", ")}.`);
          queuedCount += group.length;
        }
      }
      actions.notify(
        "success",
        `${queuedCount} video${queuedCount === 1 ? "" : "s"} added to the queue.`,
        selectedChannel
          ? `Queued for ${selectedChannel.channel.title}. ChannelPilot will publish them one after another with at least ${Math.round(state.settings.cooldownSecs / 60)} min between uploads.`
          : undefined,
      );
      setMeta(defaultUploadMetadata());
      setFiles([]);
      setShowErrors(false);
      actions.navigate("queue");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setServerError(queuedCount > 0 ? `${queuedCount} of ${files.length} videos were queued before this error: ${message}` : message);
      actions.notify(
        "error",
        queuedCount > 0 ? `Queued ${queuedCount} of ${files.length} videos, then stopped.` : "Couldn't add these uploads to the queue.",
        message,
      );
      if (queuedCount > 0) {
        setFiles((current) => {
          const remaining = current.slice(queuedCount);
          return remaining;
        });
        actions.navigate("queue");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  const channelQueued = state.queue.filter((job) => job.channelId === activeChannelId).length;
  // Each video is one call in the separate daily upload bucket (100/day by default); only the
  // extras (thumbnail, captions, playlist) spend the general quota units.
  const batchUploads = files.length;
  const uploadsRemaining = selectedChannel
    ? Math.max(0, selectedChannel.account.uploadLimit - selectedChannel.account.uploadsUsed)
    : Math.max(0, 100 - state.quota.reduce((sum, q) => sum + q.uploads, 0));
  const estimatedUnits = (meta.thumbnailPath ? EST_WRITE_QUOTA : 0) + (meta.captionFile ? EST_CAPTION_QUOTA : 0) + (meta.playlistId ? EST_WRITE_QUOTA : 0);
  const quotaRemaining = selectedChannel
    ? Math.max(0, selectedChannel.account.quotaLimit - selectedChannel.account.quotaUsed)
    : Math.max(0, state.settings.quotaLimit - state.quota.reduce((sum, q) => sum + q.units, 0));
  const quotaTight = batchUploads > uploadsRemaining || estimatedUnits > quotaRemaining;

  if (state.accounts.length === 0) {
    return (
      <div className="page-stack">
        <section className="card empty-state">
          <div className="empty-icon">
            <Tv size={26} />
          </div>
          <h3>No channel connected</h3>
          <button className="btn btn-primary" onClick={() => actions.navigate("channels")}>
            Go to Channels
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="page-stack compose-layout">
      <div className="compose-main">
        {/* Target channel + files --------------------------------------------------------- */}
        <section className="card panel">
          <div className="panel-head">
            <h3>Channel &amp; videos</h3>
          </div>

          <div className="compose-channel-row">
            <div className="field grow">
              <div className="field-head">
                <label htmlFor="compose-channel">Publish to channel</label>
              </div>
              <ChannelSelect
                id="compose-channel"
                accounts={state.accounts}
                value={activeChannelId ?? ""}
                onChange={(value) => {
                  setServerError(null);
                  onSelectChannel(value);
                }}
              />
            </div>
            {selectedChannel && channelQueued > 0 && (
              <div className="compose-queued-pill" title={`${channelQueued} video${channelQueued === 1 ? "" : "s"} already queued for ${selectedChannel.channel.title}`}>
                <Layers size={14} />
                {channelQueued} already queued
              </div>
            )}
          </div>

          <div className="field">
            <div className={`dropzone ${files.length > 0 ? "has-files" : ""}`}>
              {files.length === 0 ? (
                <div className="dropzone-empty">
                  <span className="dropzone-icon">
                    <UploadCloud size={26} />
                  </span>
                  <div>
                    <strong>Add videos</strong>
                  </div>
                  <button className="btn btn-primary" onClick={() => void chooseFiles()} disabled={pickingFiles}>
                    <Plus size={16} /> {pickingFiles ? "Opening…" : "Choose videos"}
                  </button>
                </div>
              ) : (
                <>
                  <div className="file-list-head">
                    <span>
                      <Layers size={15} /> {files.length} video{files.length === 1 ? "" : "s"} · {formatBytes(totalSize)}
                    </span>
                    <div className="file-list-head-actions">
                      <button className="btn btn-soft btn-sm" onClick={() => void chooseFiles()} disabled={pickingFiles || files.length >= 50}>
                        <Plus size={14} /> Add more
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setFiles([])}>
                        Clear all
                      </button>
                    </div>
                  </div>
                  <ul className="file-list">
                    {files.map((file, index) => (
                      <li key={file.path} className="file-row">
                        <span className="file-index mono">{String(index + 1).padStart(2, "0")}</span>
                        <span className="file-icon">
                          <FileVideo2 size={18} />
                        </span>
                        <div className="file-copy">
                          <div className="file-name" title={file.path}>
                            {file.name}
                          </div>
                          <div className="file-sub">
                            {formatBytes(file.size)} · will be titled{" "}
                            <strong>{truncate(file.override ? expandTitle(file.override.title, file.name) : expandTitle(meta.title, file.name), 72) || "(empty)"}</strong>
                            {file.override && <span className="file-override-tag"> · custom details</span>}
                          </div>
                        </div>
                        <button
                          className="btn btn-ghost btn-sm file-edit"
                          onClick={() => setEditingFile(file)}
                          title="Customize title, description and settings for this file only"
                        >
                          Customize
                        </button>
                        <button className="icon-btn" aria-label={`Remove ${file.name}`} title="Remove from batch" onClick={() => removeFile(file.path)}>
                          <X size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            {showErrors && files.length === 0 && <div className="field-error">Add at least one video file to the batch.</div>}
          </div>
        </section>

        {serverError && (
          <div className="inline-error" role="alert">
            {serverError}
          </div>
        )}

        <section className="card panel">
          <div className="panel-head">
            <h3>Upload details</h3>
          </div>
          <MetadataForm
            value={meta}
            onPatch={patch}
            mode="template"
            sampleFileName={files[0]?.name ?? null}
            channelId={activeChannelId}
            playlists={playlists}
            playlistsLoading={playlistsLoading}
            onRefreshPlaylists={() => {
              if (activeChannelId) void loadPlaylists(activeChannelId);
            }}
            onPickFile={pickSingleFile}
            onNotifyError={(message) => actions.notify("error", message)}
            disabled={submitting}
            showErrors={showErrors}
          />
          {playlistError && (
            <div className="field-hint playlist-error">
              <Info size={14} /> Playlists couldn't be loaded.
            </div>
          )}
        </section>
      </div>

      {/* Summary sidebar ------------------------------------------------------------------ */}
      <aside className="compose-side">
        <div className="card panel batch-summary">
          <div className="summary-head">
            <h3>Summary</h3>
            <PrivacyBadge privacy={meta.privacy} scheduled={meta.privacy === "scheduled"} />
          </div>

          <div className="summary-channel">
            <div className="summary-channel-label">Publishing to</div>
            {selectedChannel ? (
              <div className="summary-channel-value">
                <strong>{selectedChannel.channel.title}</strong>
                <span>{selectedChannel.channel.handle ?? selectedChannel.account.email}</span>
              </div>
            ) : (
              <div className="summary-channel-value is-muted">Choose a channel</div>
            )}
          </div>

          <div className="summary-grid">
            <div>
              <span>Videos</span>
              <strong>{files.length}</strong>
            </div>
            <div>
              <span>Total size</span>
              <strong>{formatBytes(totalSize)}</strong>
            </div>
            <div>
              <span>Gap</span>
              <strong>≥ {Math.round(state.settings.cooldownSecs / 60)} min</strong>
            </div>
            <div>
              <span>Queued</span>
              <strong>{channelQueued}</strong>
            </div>
          </div>

          {files.length > 0 && (
            <div className="summary-first">
              <div className="summary-first-label">First up</div>
              <div className="summary-first-title">{truncate(expandTitle(meta.title, files[0].name), 80)}</div>
              {meta.privacy === "scheduled" && meta.publishAt && (
                <div className="summary-first-meta">Public {formatDateTime(meta.publishAt)}</div>
              )}
            </div>
          )}

          <div className={`quota-estimate ${quotaTight ? "is-tight" : ""}`}>
            <div className="quota-estimate-head">
              <span>Uploads left today</span>
              <strong>{uploadsRemaining} of {selectedChannel ? selectedChannel.account.uploadLimit : 100}</strong>
            </div>
            {quotaTight && (
              <div className="quota-estimate-sub">
                Not enough uploads left for this batch today. Extra videos will fail until midnight Pacific Time.
              </div>
            )}
          </div>

          <button className="btn btn-primary btn-lg summary-cta" onClick={() => void submit()} disabled={submitting}>
            {submitting ? "Adding to queue…" : files.length > 1 ? `Queue ${files.length} videos` : "Add to upload queue"}
            {!submitting && <ArrowRight size={17} />}
          </button>
        </div>
      </aside>

      {editingFile && (
        <FileOverrideModal
          key={editingFile.path}
          file={editingFile}
          base={meta}
          channelId={activeChannelId}
          playlists={playlists}
          playlistsLoading={playlistsLoading}
          onRefreshPlaylists={() => activeChannelId && void loadPlaylists(activeChannelId)}
          onPickFile={pickSingleFile}
          onNotifyError={(message) => actions.notify("error", message)}
          onClose={() => setEditingFile(null)}
          onSave={(override) => {
            const replaced = files.map((file) => (file.path === editingFile.path ? { ...file, override } : file));
            setFiles(replaced);
            setEditingFile(null);
            actions.notify("info", "One-off details saved for this file.", `${editingFile.name} will be queued with its own settings when you press Queue.`);
          }}
          onReset={() => {
            setFiles(files.map((file) => (file.path === editingFile.path ? { path: file.path, name: file.name, size: file.size } : file)));
            setEditingFile(null);
            actions.notify("info", "Custom details cleared.", `${editingFile.name} will use the batch settings.`);
          }}
        />
      )}
    </div>
  );
}

interface OverrideModalProps {
  file: PickedFile;
  base: UploadMetadata;
  channelId: string | null;
  playlists: PlaylistOption[];
  playlistsLoading: boolean;
  onRefreshPlaylists: () => void;
  onPickFile: (kind: "thumbnail" | "captions") => Promise<string | null>;
  onNotifyError: (message: string) => void;
  onClose: () => void;
  onSave: (override: UploadMetadata) => void;
  onReset: () => void;
}

/** Per-file overrides are resolved into a concrete title immediately, so the batch template stays
 * untouched for other files. They are queued as separate jobs before the batch on submit. */
function FileOverrideModal({
  file,
  base,
  channelId,
  playlists,
  playlistsLoading,
  onRefreshPlaylists,
  onPickFile,
  onNotifyError,
  onClose,
  onSave,
  onReset,
}: OverrideModalProps) {
  const [meta, setMeta] = useState<UploadMetadata>(() => ({
    ...base,
    title: expandTitle(base.title, file.name),
  }));
  const [showErrors, setShowErrors] = useState(false);
  const errors = showErrors ? validateMetadata(meta, { template: false, sampleFileName: file.name }) : {};

  const patch = (next: Partial<UploadMetadata>) => setMeta((current) => ({ ...current, ...next }));

  return (
    <Modal
      open
      title="Customize this video"
      eyebrow={file.name}
      description={`Custom details for ${fileStem(file.name)}`}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost modal-foot-left" onClick={onReset}>
            <Trash2 size={14} /> Use batch settings instead
          </button>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              setShowErrors(true);
              if (firstError(errors)) return;
              onSave({ ...meta, title: meta.title.trim() });
            }}
          >
            Save custom details
          </button>
        </>
      }
    >
      <MetadataForm
        value={meta}
        onPatch={patch}
        mode="fixed"
        sampleFileName={file.name}
        channelId={channelId}
        playlists={playlists}
        playlistsLoading={playlistsLoading}
        onRefreshPlaylists={onRefreshPlaylists}
        onPickFile={onPickFile}
        onNotifyError={onNotifyError}
        showErrors={showErrors}
      />
    </Modal>
  );
}
