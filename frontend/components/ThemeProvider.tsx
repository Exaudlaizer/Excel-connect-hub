"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { DEFAULT_THEME, isThemeName, THEME_STORAGE_KEY, type ThemeName } from "@/lib/theme";
export { THEMES, isThemeName, type ThemeName } from "@/lib/theme";

type ThemeContextValue = {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  /** Adopt a theme that came from the server without echoing it straight back. */
  adoptRemoteTheme: (theme: ThemeName) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Initialised from the attribute the bootstrap script already set, so the
  // first React render agrees with what is on screen.
  const [theme, setThemeState] = useState<ThemeName>(() => {
    if (typeof document === "undefined") return DEFAULT_THEME;
    const applied = document.documentElement.getAttribute("data-theme");
    return isThemeName(applied) ? applied : DEFAULT_THEME;
  });

  const apply = useCallback((next: ThemeName) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Private browsing with storage disabled: the theme still applies for
      // this session, it just will not survive a reload.
    }
  }, []);

  const setTheme = useCallback(
    (next: ThemeName) => {
      setThemeState(next);
      apply(next);
    },
    [apply]
  );

  // Same as setTheme from the UI's point of view. It exists as a separate entry
  // point so the auth layer can push the account's saved theme in without the
  // sync effect immediately writing that value back to the server.
  const adoptRemoteTheme = useCallback(
    (next: ThemeName) => {
      setThemeState(next);
      apply(next);
    },
    [apply]
  );

  // Keeps other tabs in step: changing the theme in one tab updates the rest.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === THEME_STORAGE_KEY && isThemeName(event.newValue)) {
        setThemeState(event.newValue);
        document.documentElement.setAttribute("data-theme", event.newValue);
      }
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo(() => ({ theme, setTheme, adoptRemoteTheme }), [theme, setTheme, adoptRemoteTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}
