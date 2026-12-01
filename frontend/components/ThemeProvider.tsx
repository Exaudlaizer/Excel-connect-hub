"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";

import { DEFAULT_THEME, isThemeName, THEME_STORAGE_KEY, type ThemeName } from "@/lib/theme";
export { THEMES, isThemeName, type ThemeName } from "@/lib/theme";

type ThemeContextValue = {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  /** Adopt a theme that came from the server without echoing it straight back. */
  adoptRemoteTheme: (theme: ThemeName) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function subscribe(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === THEME_STORAGE_KEY && isThemeName(event.newValue)) {
      document.documentElement.setAttribute("data-theme", event.newValue);
      notify();
    }
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener("excel-theme-change", notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("excel-theme-change", notify);
  };
}

function readTheme() {
  const applied = document.documentElement.getAttribute("data-theme");
  return isThemeName(applied) ? applied : DEFAULT_THEME;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => DEFAULT_THEME);
  const apply = useCallback((next: ThemeName) => {
    document.documentElement.setAttribute("data-theme", next);
    window.dispatchEvent(new Event("excel-theme-change"));
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Private browsing with storage disabled: the theme still applies for
      // this session, it just will not survive a reload.
    }
  }, []);

  const value = useMemo(() => ({ theme, setTheme: apply, adoptRemoteTheme: apply }), [theme, apply]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}
