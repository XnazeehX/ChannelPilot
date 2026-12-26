/**
 * ChannelPilot's ten built-in themes. The colour tokens for every id live in
 * src/styles/themes.css under `[data-theme="<id>"]`; this file only carries the metadata
 * used by the picker and the tiny persistence helpers.
 */
export interface Theme {
  id: string;
  name: string;
  /** Short descriptor shown under the name in the picker. */
  mood: string;
  group: "Dark" | "Light";
  /** Preview colours: [backdrop, surface, accent, highlight]. */
  swatch: [string, string, string, string];
}

export const THEMES: Theme[] = [
  { id: "emerald", name: "Midnight Emerald", mood: "Mint on ink", group: "Dark", swatch: ["#090b10", "#151b26", "#5eead4", "#d9f99d"] },
  { id: "obsidian", name: "Obsidian Gold", mood: "Champagne on black", group: "Dark", swatch: ["#07070a", "#16161d", "#e8c47a", "#f6e2b2"] },
  { id: "sapphire", name: "Midnight Sapphire", mood: "Electric blue", group: "Dark", swatch: ["#050a17", "#11203e", "#6ea8ff", "#7de2ff"] },
  { id: "amethyst", name: "Royal Amethyst", mood: "Violet haze", group: "Dark", swatch: ["#0a0614", "#1f1638", "#b18cff", "#f4a4ff"] },
  { id: "rose", name: "Rose Noir", mood: "Blush on velvet", group: "Dark", swatch: ["#11070b", "#2a1520", "#ff8098", "#ffbe96"] },
  { id: "ocean", name: "Deep Ocean", mood: "Teal depths", group: "Dark", swatch: ["#041014", "#0c2d38", "#2dd4bf", "#7dd3fc"] },
  { id: "sunset", name: "Copper Sunset", mood: "Warm amber glow", group: "Dark", swatch: ["#120b08", "#2c1a13", "#ff8a4c", "#ffc56e"] },
  { id: "forest", name: "Alpine Forest", mood: "Moss and sage", group: "Dark", swatch: ["#06100b", "#122b20", "#86efac", "#bef264"] },
  { id: "daylight", name: "Daylight Porcelain", mood: "Crisp studio white", group: "Light", swatch: ["#f2f0ec", "#ffffff", "#0d9488", "#65a30d"] },
  { id: "ivory", name: "Ivory Champagne", mood: "Warm paper light", group: "Light", swatch: ["#f6f1e8", "#fffdf9", "#b45309", "#ca8a04"] },
];

export const DEFAULT_THEME_ID = "emerald";
export const THEME_STORAGE_KEY = "channelpilot.theme";

export function themeById(id: string | null | undefined): Theme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function loadStoredTheme(): string {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored && THEMES.some((theme) => theme.id === stored)) return stored;
  } catch {
    // localStorage can be unavailable in hardened webviews; fall back to the default theme.
  }
  return DEFAULT_THEME_ID;
}

/** Applies a theme to the whole document and remembers it for the next launch. */
export function applyTheme(id: string): void {
  const theme = themeById(id);
  document.documentElement.setAttribute("data-theme", theme.id);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme.id);
  } catch {
    // Not fatal: the theme still applies for this session.
  }
}
