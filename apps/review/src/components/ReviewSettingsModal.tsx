import { AppearanceSettings, Modal, UpdateSettings, type AppearanceSettingsValue, type ResolvedAppearance } from "@quak/ui";

export function ReviewSettingsModal(props: {
  open: boolean;
  onClose: () => void;
  settings: () => AppearanceSettingsValue;
  resolved: () => ResolvedAppearance;
  onUpdate: (patch: Partial<AppearanceSettingsValue>) => void;
  currentVersion: string;
}) {
  return (
    <Modal open={props.open} title="Settings" onClose={props.onClose} width={440}>
      <div class="review-settings">
        <AppearanceSettings value={props.settings()} resolved={props.resolved()} onChange={props.onUpdate} />
        <UpdateSettings currentVersion={props.currentVersion} />
        <footer>Saved to ~/.config/quak/global.yml</footer>
      </div>
    </Modal>
  );
}
