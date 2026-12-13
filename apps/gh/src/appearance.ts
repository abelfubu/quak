import { createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import {
  applyAccentColor,
  applyAppearance,
  resolveAppearance,
  type Appearance,
  type ColorTheme,
} from "@quak/ui";

export interface GhGlobalSettings {
  theme: Appearance;
  colorTheme: ColorTheme;
  primaryColor: string | null;
}

const DEFAULTS: GhGlobalSettings = { theme: "system", colorTheme: "github", primaryColor: null };

/** Suite appearance loaded from ~/.config/quak/global.yml. */
export function createGhAppearance() {
  const [settings, setSettings] = createSignal<GhGlobalSettings>(DEFAULTS);
  const resolved = createMemo(() => resolveAppearance(settings().theme));
  let revision = 0;
  let pendingWrites = 0;
  let writeQueue: Promise<void> = Promise.resolve();

  const apply = (next: GhGlobalSettings) => {
    setSettings(next);
    applyAppearance({ appearance: next.theme, theme: next.colorTheme });
    applyAccentColor(next.primaryColor);
  };
  apply(DEFAULTS);

  const load = async () => {
    const requestedAt = revision;
    try {
      const next = await invoke<GhGlobalSettings>("load_appearance_settings");
      if (revision === requestedAt && pendingWrites === 0) apply(next);
    } catch {
      // Browser development retains the current session settings.
    }
  };

  const update = (patch: Partial<GhGlobalSettings>) => {
    revision++;
    const next = { ...settings(), ...patch };
    apply(next);
    const requestedAt = revision;
    pendingWrites++;
    writeQueue = writeQueue.then(async () => {
      try {
        const saved = await invoke<GhGlobalSettings>("save_appearance_settings", { settings: next });
        if (revision === requestedAt) apply(saved);
      } catch {
        // Keep the optimistic session value when native config is unavailable.
      } finally {
        pendingWrites--;
      }
    });
  };

  let timer: number | undefined;
  onMount(() => {
    void load();
    window.addEventListener("focus", load);
    timer = window.setInterval(() => void load(), 2000);
  });
  onCleanup(() => {
    window.removeEventListener("focus", load);
    if (timer !== undefined) window.clearInterval(timer);
  });

  return { settings, resolved, update };
}
