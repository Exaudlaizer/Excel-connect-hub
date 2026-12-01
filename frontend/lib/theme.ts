export type ThemeName = "midnight" | "light" | "ocean" | "forest";

export const THEMES: Array<{ id: ThemeName; name: string; description: string; swatch: [string, string, string] }> = [
  {
    id: "midnight",
    name: "Midnight",
    description: "Charcoal surfaces with a warm gold accent.",
    swatch: ["#0b0d11", "#14171d", "#f0a03c"]
  },
  {
    id: "light",
    name: "Light",
    description: "White and light grey with dark text.",
    swatch: ["#f6f7fa", "#ffffff", "#b07c20"]
  },
  {
    id: "ocean",
    name: "Ocean",
    description: "Deep navy with a cool cyan accent.",
    swatch: ["#071018", "#0e1c27", "#38bde0"]
  },
  {
    id: "forest",
    name: "Forest",
    description: "Dark green with a warm amber accent.",
    swatch: ["#08120d", "#101f17", "#e0a940"]
  }
];

export const THEME_STORAGE_KEY = "excel_connect_theme";
export const DEFAULT_THEME: ThemeName = "midnight";

const THEME_IDS = THEMES.map((theme) => theme.id);

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === "string" && THEME_IDS.includes(value as ThemeName);
}

/**
 * Runs before first paint, injected into <head> by the root layout.
 *
 * Without it the page paints the default theme and then swaps once React
 * hydrates, which is a visible flash of the wrong colours on every load. Reading
 * localStorage synchronously here is the only way to avoid that.
 */
export const themeBootstrapScript = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var allowed=${JSON.stringify(
  THEME_IDS
)};document.documentElement.setAttribute("data-theme",allowed.indexOf(t)>-1?t:"${DEFAULT_THEME}");}catch(e){document.documentElement.setAttribute("data-theme","${DEFAULT_THEME}");}})();`;
