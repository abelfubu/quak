export type Theme = "system" | "dark" | "light";
export type ResolvedTheme = Exclude<Theme, "system">;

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

}

export function initTheme() {
  applyTheme("system");
}
