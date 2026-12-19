import { For, Show } from "solid-js";
import { Button } from "./Button";
import { Select } from "./Select";
import { COLOR_THEMES, colorThemeLabel, type Appearance, type ColorTheme, type ResolvedAppearance } from "./appearance";
import "./AppearanceSettings.css";

export interface AppearanceSettingsValue {
  theme: Appearance;
  colorTheme: ColorTheme;
  primaryColor: string | null;
}

const APPEARANCES: Array<{ id: Appearance; label: string }> = [
  { id: "system", label: "System" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

/** Identical suite appearance form. Persistence stays in each app's store. */
export function AppearanceSettings(props: {
  value: AppearanceSettingsValue;
  resolved: ResolvedAppearance;
  onChange: (patch: Partial<AppearanceSettingsValue>) => void;
}) {
  const defaultColor = () =>
    getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() ||
    (props.resolved === "light" ? "#c2410c" : "#fb923c");

  return (
    <div class="appearance-settings">
      <section class="appearance-settings-section">
        <span class="appearance-settings-label">Appearance</span>
        <div class="appearance-settings-segments" role="group" aria-label="Appearance">
          <For each={APPEARANCES}>
            {(appearance) => (
              <button
                type="button"
                aria-pressed={props.value.theme === appearance.id}
                onClick={() => props.onChange({ theme: appearance.id })}
              >
                {appearance.label}
              </button>
            )}
          </For>
        </div>
        <Show when={props.value.theme === "system"}>
          <p>System currently uses {colorThemeLabel(props.value.colorTheme, props.resolved)}.</p>
        </Show>
      </section>

      <section class="appearance-settings-section">
        <Select
          label="Theme"
          value={props.value.colorTheme}
          options={COLOR_THEMES.map((theme) => ({ value: theme.id, label: theme.label }))}
          onChange={(value) => props.onChange({ colorTheme: value as ColorTheme })}
        />
        <p>Each theme family provides a dark and light variant that follows Appearance.</p>
      </section>

      <section class="appearance-settings-section appearance-settings-accent">
        <div>
          <span class="appearance-settings-label">Accent color</span>
          <p>Accent for tabs, active cells, actions, and focus.</p>
        </div>
        <div class="appearance-settings-color">
          <input
            type="color"
            aria-label="Accent color"
            value={props.value.primaryColor ?? defaultColor()}
            onInput={(event) => props.onChange({ primaryColor: event.currentTarget.value })}
          />
          <code>{props.value.primaryColor ?? "Theme default"}</code>
          <Show when={props.value.primaryColor}>
            <Button size="sm" variant="ghost" onClick={() => props.onChange({ primaryColor: null })}>
              Reset
            </Button>
          </Show>
        </div>
      </section>
    </div>
  );
}
