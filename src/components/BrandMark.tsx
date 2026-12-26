type BrandMarkProps = {
  /** Rendered square size in pixels. The mark is authored on a 64-unit grid. */
  size?: number;
  /** Unique per instance so gradient ids never collide when two marks are mounted. */
  idPrefix: string;
};

/**
 * ChannelPilot brand mark: a midnight glass tile holding a folded play plane,
 * a rising teal-to-lime orbit arc and the warm "pilot" dot at its tip.
 * Keep geometry in sync with scripts/make_icon.py (app icon + favicon).
 */
export function BrandMark({ size = 32, idPrefix }: BrandMarkProps) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={id("tile")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d3654" />
          <stop offset="0.55" stopColor="#101f34" />
          <stop offset="1" stopColor="#070c15" />
        </linearGradient>
        <radialGradient id={id("sheen")} cx="0.24" cy="0.1" r="0.9">
          <stop offset="0" stopColor="#8be9e0" stopOpacity="0.34" />
          <stop offset="0.55" stopColor="#4fa8c9" stopOpacity="0.08" />
          <stop offset="1" stopColor="#4fa8c9" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("arc")} x1="0.1" y1="0.85" x2="0.85" y2="0.15">
          <stop offset="0" stopColor="#22c7b8" />
          <stop offset="0.5" stopColor="#5eead4" />
          <stop offset="1" stopColor="#d9f99d" />
        </linearGradient>
        <linearGradient id={id("plane")} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#f2f8f6" />
          <stop offset="1" stopColor="#cfe3df" />
        </linearGradient>
        <radialGradient id={id("pilot")} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffc08f" />
          <stop offset="0.55" stopColor="#ff8a4c" />
          <stop offset="1" stopColor="#f0602a" />
        </radialGradient>
        <linearGradient id={id("edge")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.24" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.12" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id("tile")})`} />
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id("sheen")})`} />
      <path
        d="M 11.6 41.24 A 22 22 0 0 1 46.72 16.65"
        fill="none"
        stroke={`url(#${id("arc")})`}
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <path
        d="M 20.5 21.66 L 20.5 42.34 Q 20.5 49.5 26.6 45.75 L 43.43 35.42 Q 49 32 43.43 28.58 L 26.6 18.25 Q 20.5 14.5 20.5 21.66 Z"
        fill={`url(#${id("plane")})`}
      />
      <circle cx="46.72" cy="16.65" r="3.5" fill="#0a1422" />
      <circle cx="46.72" cy="16.65" r="3" fill={`url(#${id("pilot")})`} />
      <rect
        x="2.6"
        y="2.6"
        width="58.8"
        height="58.8"
        rx="16.4"
        fill="none"
        stroke={`url(#${id("edge")})`}
        strokeWidth="1.2"
      />
    </svg>
  );
}
