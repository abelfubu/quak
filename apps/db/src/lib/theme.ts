export type Theme = "system" | "dark" | "light";
export type ResolvedTheme = Exclude<Theme, "system">;

const STORAGE_KEY = "quak-db.theme.v1";
let stopSystemListener: (() => void) | undefined;

function systemTheme(): ResolvedTheme {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function applyTheme(theme: Theme) {
  stopSystemListener?.();
  stopSystemListener = undefined;

  const apply = () => {
    document.documentElement.dataset.theme = theme === "system" ? systemTheme() : theme;
  };
  apply();

  if (theme === "system" && typeof window.matchMedia === "function") {
    const query = window.matchMedia("(prefers-color-scheme: light)");
    query.addEventListener("change", apply);
    stopSystemListener = () => query.removeEventListener("change", apply);
  }

  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Theme still applies when storage is unavailable.
  }
}

export function initTheme() {
  let theme: Theme = "system";
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light" || stored === "system") theme = stored;
  } catch {
    // Use the system theme.
  }
  applyTheme(theme);
}
