import { useId, useState } from "react";
import {
  CalendarClock,
  Captions,
  FileText,
  Globe2,
  Image as ImageIcon,
  Link2,
  Lock,
  RefreshCw,
  X,
} from "lucide-react";
import type { PlaylistOption, Privacy, UploadMetadata } from "../types";
import {
  ACCEPTED_VIDEO_EXTENSIONS,
  CATEGORIES,
  LANGUAGES,
  LICENSE_OPTIONS,
} from "../lib/constants";
import { baseName, expandTitle, parseTags, toLocalInputValue } from "../lib/format";
import { firstError, validateMetadata, type MetadataErrors } from "../lib/validation";
import { Toggle } from "./ui";

interface MetadataFormProps {
  value: UploadMetadata;
  onPatch: (patch: Partial<UploadMetadata>) => void;
  /** template = title may use {filename}; fixed = editing one existing video. */
  mode: "template" | "fixed";
  sampleFileName?: string | null;
  channelId?: string | null;
  playlists?: PlaylistOption[];
  playlistsLoading?: boolean;
  onRefreshPlaylists?: () => void;
  onPickFile: (kind: "thumbnail" | "captions") => Promise<string | null>;
  onNotifyError?: (message: string) => void;
  disabled?: boolean;
  showErrors?: boolean;
}

const PRIVACY_ICONS: Record<Privacy, React.ComponentType<{ size?: number }>> = {
  private: Lock,
  unlisted: Link2,
  public: Globe2,
  scheduled: CalendarClock,
};

const PRIVACY_TITLES: Record<Privacy, string> = {
  private: "Only you can watch",
  unlisted: "Anyone with the link",
  public: "Everyone can watch",
  scheduled: "Go public at a set time",
};

function languageOptions(current?: string | null): { code: string; label: string }[] {
  const options = LANGUAGES.filter((lang) => lang.code !== "");
  if (current && !options.some((lang) => lang.code === current)) {
    return [{ code: current, label: current }, ...options];
  }
  return options;
}

function Field({
  label,
  htmlFor,
  error,
  counter,
  counterOver,
  children,
  className = "",
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  counter?: string;
  counterOver?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`field ${className}`}>
      <div className="field-head">
        <label htmlFor={htmlFor}>{label}</label>
        {counter && <span className={`field-counter ${counterOver ? "is-over" : ""}`}>{counter}</span>}
      </div>
      {children}
      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function MetadataForm({
  value,
  onPatch,
  mode,
  sampleFileName,
  channelId,
  playlists,
  playlistsLoading = false,
  onRefreshPlaylists,
  onPickFile,
  onNotifyError,
  disabled = false,
  showErrors = false,
}: MetadataFormProps) {
  const uid = useId();
  const [tagsText, setTagsText] = useState(() => value.tags.join(", "));
  const [picking, setPicking] = useState<"thumbnail" | "captions" | null>(null);
  const errors: MetadataErrors = showErrors ? validateMetadata(value, { template: mode === "template", sampleFileName }) : {};

  const titleLen = value.title.length;
  const hasPlaceholder = value.title.includes("{filename}");
  const previewTitle = mode === "template" && sampleFileName ? expandTitle(value.title, sampleFileName) : null;
  const tagChars = value.tags.reduce((sum, tag) => sum + tag.length + 3, 0);
  const tagPreview = parseTags(tagsText);

  const pick = async (kind: "thumbnail" | "captions") => {
    setPicking(kind);
    try {
      const path = await onPickFile(kind);
      if (!path) return;
      if (kind === "thumbnail") {
        onPatch({ thumbnailPath: path });
      } else {
        onPatch({
          captionFile: path,
          captionLanguage: value.captionLanguage ?? "en",
          captionName: value.captionName ?? "English",
        });
      }
    } catch (error) {
      onNotifyError?.(error instanceof Error ? error.message : String(error));
    } finally {
      setPicking(null);
    }
  };

  const insertPlaceholder = () => {
    const next = value.title.includes("{filename}")
      ? value.title
      : value.title.trim()
        ? `${value.title} {filename}`
        : "{filename}";
    onPatch({ title: next.slice(0, 100) });
  };

  return (
    <div className="meta-form">
      {/* Basics -------------------------------------------------------------------------- */}
      <section className="form-section">
        <h3 className="form-section-title">Basics</h3>

        <Field
          label={mode === "template" ? "Title template" : "Title"}
          htmlFor={`${uid}-title`}
          error={errors.title}
          counter={`${titleLen}/100`}
          counterOver={titleLen > 100}
        >
          <div className="input-with-action">
            <input
              id={`${uid}-title`}
              className={`text-input ${errors.title ? "has-error" : ""}`}
              type="text"
              value={value.title}
              disabled={disabled}
              maxLength={mode === "template" ? undefined : 100}
              placeholder={mode === "template" ? "{filename} — my new series" : "Video title"}
              onChange={(event) => onPatch({ title: event.target.value })}
            />
            {mode === "template" && (
              <button type="button" className="btn btn-soft btn-sm input-action" onClick={insertPlaceholder} disabled={disabled}>
                <FileText size={14} /> {"{filename}"}
              </button>
            )}
          </div>
          {mode === "template" && hasPlaceholder && previewTitle && (
            <div className="title-preview">
              <strong>{previewTitle}</strong>
            </div>
          )}
        </Field>

        <Field
          label="Description"
          htmlFor={`${uid}-description`}
          error={errors.description}
          counter={`${value.description.length}/5000`}
          counterOver={value.description.length > 5000}
        >
          <textarea
            id={`${uid}-description`}
            className={`text-area ${errors.description ? "has-error" : ""}`}
            rows={5}
            value={value.description}
            disabled={disabled}
            placeholder="Description"
            onChange={(event) => onPatch({ description: event.target.value })}
          />
        </Field>

        <div className="two-col">
          <Field
            label="Tags"
            htmlFor={`${uid}-tags`}
            error={errors.tags}
            counter={`${tagChars}/500`}
            counterOver={tagChars > 500}
          >
            <input
              id={`${uid}-tags`}
              className={`text-input ${errors.tags ? "has-error" : ""}`}
              type="text"
              value={tagsText}
              disabled={disabled}
              placeholder="tutorial, behind the scenes, studio"
              onChange={(event) => {
                setTagsText(event.target.value);
                onPatch({ tags: parseTags(event.target.value) });
              }}
            />
            {tagPreview.length > 0 && (
              <div className="tag-preview" aria-label="Parsed tags">
                {tagPreview.slice(0, 8).map((tag) => (
                  <span key={tag} className="tag-chip">
                    #{tag}
                  </span>
                ))}
                {tagPreview.length > 8 && <span className="tag-more">+{tagPreview.length - 8} more</span>}
              </div>
            )}
          </Field>

          <Field label="Category" htmlFor={`${uid}-category`} error={errors.category}>
            <div className="select-wrap">
              <select
                id={`${uid}-category`}
                className="select-input"
                value={value.categoryId}
                disabled={disabled}
                onChange={(event) => onPatch({ categoryId: event.target.value })}
              >
                {CATEGORIES.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            </div>
          </Field>
        </div>
      </section>

      {/* Visibility ---------------------------------------------------------------------- */}
      <section className="form-section">
        <h3 className="form-section-title">Visibility</h3>
        <div className="privacy-grid" role="radiogroup" aria-label="Visibility">
          {(Object.keys(PRIVACY_ICONS) as Privacy[]).map((privacy) => {
            const Icon = PRIVACY_ICONS[privacy];
            const active = value.privacy === privacy;
            return (
              <button
                key={privacy}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                title={PRIVACY_TITLES[privacy]}
                className={`privacy-option ${active ? "is-active" : ""}`}
                onClick={() => onPatch({ privacy })}
              >
                <span className="privacy-icon">
                  <Icon size={17} />
                </span>
                <span className="privacy-copy">
                  <span className="privacy-name">{privacy.charAt(0).toUpperCase() + privacy.slice(1)}</span>
                </span>
              </button>
            );
          })}
        </div>

        {value.privacy === "scheduled" && (
          <div className={`schedule-box ${errors.publishAt ? "has-error" : ""}`}>
            <div className="schedule-head">
              <CalendarClock size={17} />
              <div className="schedule-title">Go public at</div>
            </div>
            <input
              type="datetime-local"
              className="text-input schedule-input"
              aria-label="Scheduled publish date and time"
              disabled={disabled}
              value={toLocalInputValue(value.publishAt)}
              min={toLocalInputValue(new Date(Date.now() + 2 * 60000).toISOString())}
              onChange={(event) => {
                const date = new Date(event.target.value);
                onPatch({ publishAt: event.target.value && !Number.isNaN(date.getTime()) ? date.toISOString() : null });
              }}
            />
            {errors.publishAt && (
              <div className="field-error" role="alert">
                {errors.publishAt}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Thumbnail and playlist ----------------------------------------------------------- */}
      <section className="form-section">
        <h3 className="form-section-title">Thumbnail &amp; playlist</h3>

        <div className="file-field">
          <div className="file-field-head">
            <span className="file-field-icon">
              <ImageIcon size={18} />
            </span>
            <div className="file-field-copy">
              <div className="file-field-label">Custom thumbnail</div>
            </div>
            <div className="file-field-actions">
              {value.thumbnailPath && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove thumbnail"
                  title="Remove thumbnail"
                  disabled={disabled}
                  onClick={() => onPatch({ thumbnailPath: null })}
                >
                  <X size={15} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={disabled || picking !== null}
                onClick={() => pick("thumbnail")}
              >
                {picking === "thumbnail" ? "Opening…" : value.thumbnailPath ? "Replace" : "Choose image"}
              </button>
            </div>
          </div>
          {value.thumbnailPath && (
            <div className="file-field-selected">
              <ImageIcon size={14} />
              <span className="mono">{baseName(value.thumbnailPath)}</span>
              <span className="file-path" title={value.thumbnailPath}>
                {value.thumbnailPath}
              </span>
            </div>
          )}
        </div>

        {onRefreshPlaylists && (
          <Field label="Playlist" htmlFor={`${uid}-playlist`}>
            <div className="input-with-action">
              <div className={`select-wrap grow ${!channelId || disabled ? "is-disabled" : ""}`}>
                <select
                  id={`${uid}-playlist`}
                  className="select-input"
                  value={value.playlistId ?? ""}
                  disabled={!channelId || disabled || playlistsLoading}
                  onChange={(event) => onPatch({ playlistId: event.target.value || null })}
                >
                  <option value="">{playlistsLoading ? "Loading playlists…" : "No playlist"}</option>
                  {(playlists ?? []).map((playlist) => (
                    <option key={playlist.id} value={playlist.id}>
                      {playlist.title}
                      {playlist.itemCount !== null && playlist.itemCount !== undefined ? ` (${playlist.itemCount})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-bordered"
                title="Reload playlists"
                aria-label="Reload playlists"
                disabled={!channelId || disabled || playlistsLoading}
                onClick={onRefreshPlaylists}
              >
                <RefreshCw size={15} className={playlistsLoading ? "spin" : ""} />
              </button>
            </div>
          </Field>
        )}
      </section>

      {/* Language and subtitles ---------------------------------------------------------- */}
      <section className="form-section">
        <h3 className="form-section-title">Language &amp; subtitles</h3>

        <div className="two-col">
          <Field label="Video language" htmlFor={`${uid}-lang`} error={errors.language}>
            <div className="select-wrap">
              <select
                id={`${uid}-lang`}
                className="select-input"
                value={value.defaultLanguage ?? ""}
                disabled={disabled}
                onChange={(event) => onPatch({ defaultLanguage: event.target.value || null })}
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </Field>
          <Field label="Audio language" htmlFor={`${uid}-audio-lang`}>
            <div className="select-wrap">
              <select
                id={`${uid}-audio-lang`}
                className="select-input"
                value={value.defaultAudioLanguage ?? ""}
                disabled={disabled}
                onChange={(event) => onPatch({ defaultAudioLanguage: event.target.value || null })}
              >
                <option value="">Same as video language</option>
                {languageOptions(value.defaultAudioLanguage).map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </Field>
        </div>

        <div className="file-field">
          <div className="file-field-head">
            <span className="file-field-icon">
              <Captions size={18} />
            </span>
            <div className="file-field-copy">
              <div className="file-field-label">Subtitle file</div>
            </div>
            <div className="file-field-actions">
              {value.captionFile && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove subtitle file"
                  title="Remove subtitle file"
                  disabled={disabled}
                  onClick={() => onPatch({ captionFile: null, captionLanguage: null, captionName: null })}
                >
                  <X size={15} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={disabled || picking !== null}
                onClick={() => pick("captions")}
              >
                {picking === "captions" ? "Opening…" : value.captionFile ? "Replace" : "Choose subtitles"}
              </button>
            </div>
          </div>
          {value.captionFile && (
            <>
              <div className="file-field-selected">
                <Captions size={14} />
                <span className="mono">{baseName(value.captionFile)}</span>
                <span className="file-path" title={value.captionFile}>
                  {value.captionFile}
                </span>
              </div>
              <div className="two-col caption-fields">
                <Field label="Subtitle language" htmlFor={`${uid}-cap-lang`} error={errors.caption}>
                  <div className="select-wrap">
                    <select
                      id={`${uid}-cap-lang`}
                      className="select-input"
                      value={value.captionLanguage ?? "en"}
                      disabled={disabled}
                      onChange={(event) => onPatch({ captionLanguage: event.target.value })}
                    >
                      {languageOptions(value.captionLanguage ?? "en").map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label} ({lang.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </Field>
                <Field label="Track name" htmlFor={`${uid}-cap-name`}>
                  <input
                    id={`${uid}-cap-name`}
                    className="text-input"
                    type="text"
                    value={value.captionName ?? ""}
                    disabled={disabled}
                    maxLength={150}
                    placeholder="English"
                    onChange={(event) => onPatch({ captionName: event.target.value })}
                  />
                </Field>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Audience ------------------------------------------------------------------------ */}
      <section className="form-section">
        <h3 className="form-section-title">Audience &amp; license</h3>
        <div className="toggle-panel">
          <Toggle
            checked={value.madeForKids}
            disabled={disabled}
            onChange={(checked) => onPatch({ madeForKids: checked })}
            label="Made for kids"
          />
          <div className="divider" />
          <div className="field">
            <div className="field-head">
              <label htmlFor={`${uid}-license`}>License</label>
            </div>
            <div className="select-wrap">
              <select
                id={`${uid}-license`}
                className="select-input"
                value={value.license}
                disabled={disabled}
                onChange={(event) => onPatch({ license: event.target.value })}
              >
                {LICENSE_OPTIONS.map((license) => (
                  <option key={license.value} value={license.value}>
                    {license.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="divider" />
          <Toggle
            checked={value.embeddable}
            disabled={disabled}
            onChange={(checked) => onPatch({ embeddable: checked })}
            label="Allow embedding"
          />
          <div className="divider" />
          <Toggle
            checked={value.publicStatsViewable}
            disabled={disabled}
            onChange={(checked) => onPatch({ publicStatsViewable: checked })}
            label="Show like counts publicly"
          />
        </div>
      </section>

      {showErrors && firstError(errors) && (
        <div className="inline-error" role="alert">
          {firstError(errors)}
        </div>
      )}
      <span className="sr-only">{ACCEPTED_VIDEO_EXTENSIONS.join(", ")}</span>
    </div>
  );
}
