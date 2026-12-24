export type Appearance = "system" | "dark" | "light";
export type ResolvedAppearance = Exclude<Appearance, "system">;

export const COLOR_THEMES = [
  { id: "github", label: "GitHub", dark: "GitHub Dark", light: "GitHub Light" },
  { id: "tokyo-night", label: "Tokyo Night", dark: "Tokyo Night", light: "Tokyo Day" },
  { id: "catppuccin", label: "Catppuccin", dark: "Catppuccin Mocha", light: "Catppuccin Latte" },
  { id: "gruvbox", label: "Gruvbox", dark: "Gruvbox Dark", light: "Gruvbox Light" },
] as const;
export type ColorTheme = (typeof COLOR_THEMES)[number]["id"];

export function isColorTheme(value: unknown): value is ColorTheme {
  return typeof value === "string" && COLOR_THEMES.some((theme) => theme.id === value);
}

export function colorThemeLabel(theme: ColorTheme, resolved: ResolvedAppearance): string {
  return COLOR_THEMES.find((item) => item.id === theme)?.[resolved] ?? theme;
}

export interface SuiteAppearance {
  appearance: Appearance;
  theme: ColorTheme;
}

export interface AccentColors {
  light: string | null;
  dark: string | null;
}

export interface AccentColorPreference {
  /** Legacy shared accent, used when a variant is absent. */
  primaryColor: string | null;
  primaryColorLight?: string | null;
  primaryColorDark?: string | null;
}

export const DEFAULT_ACCENT_COLORS = { light: "#000000", dark: "#ffffff" } as const;

export function withAppearanceDefaults<T extends AccentColorPreference>(defaults: T, settings: Partial<T>): T {
  return {
    ...defaults,
    ...settings,
    // Keep missing variants missing so a legacy primaryColor can migrate to both.
    primaryColorLight: settings.primaryColorLight,
    primaryColorDark: settings.primaryColorDark,
  };
}

export function accentColorsFor(settings: AccentColorPreference): { light: string; dark: string } {
  const legacy = settings.primaryColorLight == null && settings.primaryColorDark == null
    ? settings.primaryColor
    : null;
  const light = settings.primaryColorLight ?? legacy;
  const dark = settings.primaryColorDark ?? legacy;
  return { light: light ?? DEFAULT_ACCENT_COLORS.light, dark: dark ?? DEFAULT_ACCENT_COLORS.dark };
}

let stopSystemListener: (() => void) | undefined;
let currentAccent: AccentColors | undefined;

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
    paintAccent();
  };
  apply();

  if (settings.appearance === "system" && typeof window.matchMedia === "function") {
    const query = window.matchMedia("(prefers-color-scheme: light)");
    query.addEventListener("change", apply);
    stopSystemListener = () => query.removeEventListener("change", apply);
  }
}

/** Apply dedicated light/dark accents and keep them synchronized with Appearance. */
export function applyAccentColor(colors: AccentColors | string | null): void {
  currentAccent = typeof colors === "string" || colors === null ? { light: colors, dark: colors } : colors;
  paintAccent();
}

function paintAccent(): void {
  if (!currentAccent) return;
  const resolved = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  const color = currentAccent[resolved] ?? DEFAULT_ACCENT_COLORS[resolved];
  const style = document.documentElement.style;
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  const luminance = channels.map((channel) => channel / 255).map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  ).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const container = `#${channels.map((channel) => Math.round(channel * 0.72).toString(16).padStart(2, "0")).join("")}`;
  const foreground = luminance > 0.35 ? "#000000" : "#ffffff";
  style.setProperty("--primary", color);
  style.setProperty("--on-primary", foreground);
  style.setProperty("--primary-container", container);
  style.setProperty("--on-primary-container", foreground);
  style.setProperty("--inverse-primary", color);
}
