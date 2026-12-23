import { getGhTransport } from "./transport";
import { createSyncedAppearance, type AppearanceSettingsValue } from "@quak/ui";

export type GhGlobalSettings = AppearanceSettingsValue;

/** Suite appearance loaded from ~/.config/quak/global.yml. */
export function createGhAppearance() {
  return createSyncedAppearance({
    load: () => getGhTransport().invoke<GhGlobalSettings>("load_appearance_settings"),
    save: (settings) => getGhTransport().invoke<GhGlobalSettings>("save_appearance_settings", { settings }),
  });
}
