export type Theme = "dark" | "light";

const STORAGE_KEY = "quak-db.theme.v1";

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Theme still applies when storage is unavailable.
  }
}

export function initTheme() {
  let theme: Theme = "dark";
  try {
    if (localStorage.getItem(STORAGE_KEY) === "light") theme = "light";
  } catch {
    // Use the default dark theme.
  }
  applyTheme(theme);
}
