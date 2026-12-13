import { invoke } from "@tauri-apps/api/core";
import { createSyncedAppearance, type AppearanceSettingsValue } from "@quak/ui";

/** Suite appearance loaded from ~/.config/quak/global.yml. */
export function createReviewAppearance() {
  return createSyncedAppearance({
    load: () => invoke<AppearanceSettingsValue>("load_appearance_settings"),
    save: (settings) => invoke<AppearanceSettingsValue>("save_appearance_settings", { settings }),
  });
}
