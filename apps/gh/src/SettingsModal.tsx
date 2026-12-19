import { AppearanceSettings, Modal, UpdateSettings } from "@quak/ui";
import type { ResolvedAppearance } from "@quak/ui";
import type { GhGlobalSettings } from "./appearance";

export function SettingsModal(props: {
  open: boolean;
  onClose: () => void;
  settings: () => GhGlobalSettings;
  resolved: () => ResolvedAppearance;
  onUpdate: (patch: Partial<GhGlobalSettings>) => void;
  currentVersion: string;
}) {
  return (
    <Modal open={props.open} title="Settings" onClose={props.onClose} width={440}>
      <div class="gh-settings">
        <AppearanceSettings
          value={props.settings()}
          resolved={props.resolved()}
          onChange={props.onUpdate}
        />
        <UpdateSettings currentVersion={props.currentVersion} />
        <footer>Saved to ~/.config/quak/global.yml</footer>
      </div>
    </Modal>
  );
}
