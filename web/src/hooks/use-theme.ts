import { useLayoutEffect, useState } from "react";

export type Theme = "system" | "light" | "dark";

export type AccentTheme =
  | "oranye" | "terakota" | "teal" | "biru"
  | "hijau" | "ungu" | "merah" | "kuning";

export interface AccentThemeOption {
  id: AccentTheme;
  labelKey: string;
  swatchLight: string;
  swatchDark: string;
}

/** Solid swatches: light main color and dark main color per accent theme. Orange is the andikadev identity and the default. */
export const ACCENT_THEMES: readonly AccentThemeOption[] = [
  { id: "oranye", labelKey: "themeOranye", swatchLight: "#F97316", swatchDark: "#FB923C" },
  { id: "terakota", labelKey: "themeTerakota", swatchLight: "#B4472B", swatchDark: "#E8836A" },
  { id: "teal", labelKey: "themeTeal", swatchLight: "#0F766E", swatchDark: "#5CC8BE" },
  { id: "biru", labelKey: "themeBiru", swatchLight: "#1D4ED8", swatchDark: "#8AB4FF" },
  { id: "hijau", labelKey: "themeHijau", swatchLight: "#15803D", swatchDark: "#6FD08C" },
  { id: "ungu", labelKey: "themeUngu", swatchLight: "#6D28D9", swatchDark: "#B9A2FF" },
  { id: "merah", labelKey: "themeMerah", swatchLight: "#C62828", swatchDark: "#FF8A80" },
  { id: "kuning", labelKey: "themeKuning", swatchLight: "#966400", swatchDark: "#FACC15" },
];

export const DEFAULT_ACCENT: AccentTheme = "oranye";

const themeKey = "muse_connect_theme";
const legacyThemeKey = "muse2gate_theme";
const accentKey = "muse_connect_accent";

function readPreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked. Keep the selection for this session.
  }
}

function isAccentTheme(value: string | null): value is AccentTheme {
  return ACCENT_THEMES.some((option) => option.id === value);
}

/** Page background per mode and accent, mirrored in the prepaint script. */
export function themeBackground(_accent: AccentTheme, dark: boolean): string {
  return dark ? "#09090B" : "#FAFAFA";
}

function applyThemeColor(accent: AccentTheme, dark: boolean) {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = themeBackground(accent, dark);
}

/** Light / dark / system mode plus one of eight accent themes. A saved gold choice from the previous identity migrates to orange. */
export function useTheme() {
  const [theme, updateTheme] = useState<Theme>(() => {
    const saved = readPreference(themeKey) ?? readPreference(legacyThemeKey);
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  const [accent, updateAccent] = useState<AccentTheme>(() => {
    const saved = readPreference(accentKey);
    return isAccentTheme(saved) ? saved : DEFAULT_ACCENT;
  });
  const [scheme] = useState(() => matchMedia("(prefers-color-scheme: dark)"));
  const [systemDark, setSystemDark] = useState(scheme.matches);
  const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useLayoutEffect(() => {
    const onChange = () => setSystemDark(scheme.matches);
    scheme.addEventListener("change", onChange);
    return () => scheme.removeEventListener("change", onChange);
  }, [scheme]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const dark = resolvedTheme === "dark";
    root.classList.toggle("dark", dark);
    root.dataset.accent = accent;
    root.style.colorScheme = resolvedTheme;
    applyThemeColor(accent, dark);
  }, [resolvedTheme, accent]);

  function setTheme(next: Theme) {
    updateTheme(next);
    savePreference(themeKey, next);
  }

  function setAccent(next: AccentTheme) {
    updateAccent(next);
    savePreference(accentKey, next);
  }

  return {
    theme, setTheme, resolvedTheme,
    accent, setAccent,
    toggleDarkMode: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
  };
}
