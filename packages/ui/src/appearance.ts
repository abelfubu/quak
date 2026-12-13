export type Appearance = "system" | "dark" | "light";
export type ResolvedAppearance = Exclude<Appearance, "system">;
export type ColorTheme = "github";

export interface SuiteAppearance {
  appearance: Appearance;
  theme: ColorTheme;
}

let stopSystemListener: (() => void) | undefined;

export function systemAppearance(): ResolvedAppearance {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function resolveAppearance(appearance: Appearance): ResolvedAppearance {
  return appearance === "system" ? systemAppearance() : appearance;
}

/** Apply one suite theme family and its selected polarity to the document. */
export function applyAppearance(settings: SuiteAppearance) {
  stopSystemListener?.();
  stopSystemListener = undefined;
  document.documentElement.dataset.colorTheme = settings.theme;

  const apply = () => {
    document.documentElement.dataset.theme = resolveAppearance(settings.appearance);
  };
  apply();

  if (settings.appearance === "system" && typeof window.matchMedia === "function") {
    const query = window.matchMedia("(prefers-color-scheme: light)");
    query.addEventListener("change", apply);
    stopSystemListener = () => query.removeEventListener("change", apply);
  }
}

/** Shared accent from global.yml. Null restores the active theme's accent. */
export function applyAccentColor(color: string | null): void {
  const style = document.documentElement.style;
  if (!color) {
    for (const token of ["--primary", "--on-primary", "--primary-container", "--inverse-primary"]) {
      style.removeProperty(token);
    }
    return;
  }
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  const luminance = channels.map((channel) => channel / 255).map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  ).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const container = `#${channels.map((channel) => Math.round(channel * 0.72).toString(16).padStart(2, "0")).join("")}`;
  style.setProperty("--primary", color);
  style.setProperty("--on-primary", luminance > 0.35 ? "#1a0900" : "#ffffff");
  style.setProperty("--primary-container", container);
  style.setProperty("--inverse-primary", color);
}
