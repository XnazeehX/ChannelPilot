import { Check } from "lucide-react";
import { Modal } from "./Modal";
import { THEMES, themeById } from "../lib/themes";

interface ThemeGalleryProps {
  theme: string;
  onChange: (id: string) => void;
}

/** Grid of all ten themes. Each tile carries its own `data-theme`, so the miniature
 *  preview is painted with that theme's real colour tokens. */
export function ThemeGallery({ theme, onChange }: ThemeGalleryProps) {
  return (
    <div className="theme-gallery" role="radiogroup" aria-label="Themes">
      {THEMES.map((item) => {
        const active = item.id === theme;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={active}
            className={`theme-tile ${active ? "is-active" : ""}`}
            data-theme={item.id}
            onClick={() => onChange(item.id)}
          >
            <span className="theme-preview" aria-hidden="true">
              <span className="tp-side">
                <span className="tp-logo" />
                <span className="tp-nav is-active" />
                <span className="tp-nav" />
                <span className="tp-nav" />
                <span className="tp-nav is-short" />
              </span>
              <span className="tp-main">
                <span className="tp-row">
                  <span className="tp-title" />
                  <span className="tp-pill" />
                </span>
                <span className="tp-cards">
                  <span className="tp-card" />
                  <span className="tp-card is-accent" />
                </span>
                <span className="tp-row">
                  <span className="tp-bar" />
                  <span className="tp-dot" />
                </span>
              </span>
            </span>
            <span className="theme-tile-meta">
              <span className="theme-tile-copy">
                <span className="theme-tile-name">{item.name}</span>
                <span className="theme-tile-mood">
                  {item.group} · {item.mood}
                </span>
              </span>
              <span className="theme-tile-check" aria-hidden="true">
                <Check size={12} strokeWidth={3} />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface ThemeModalProps {
  open: boolean;
  theme: string;
  onChange: (id: string) => void;
  onClose: () => void;
}

export function ThemeModal({ open, theme, onChange, onClose }: ThemeModalProps) {
  const current = themeById(theme);
  return (
    <Modal
      open={open}
      eyebrow="Appearance"
      title="Choose a theme"
      description={`${current.name} is active. Pick any of the ten looks — it applies everywhere instantly.`}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-soft" onClick={() => onChange("emerald")}>
            Reset to default
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <ThemeGallery theme={theme} onChange={onChange} />
    </Modal>
  );
}
