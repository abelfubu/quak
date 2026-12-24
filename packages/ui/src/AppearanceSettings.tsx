import { For, Show } from "solid-js";
import { Button } from "./Button";
import { Select } from "./Select";
import {
  accentColorsFor,
  COLOR_THEMES,
  colorThemeLabel,
  DEFAULT_ACCENT_COLORS,
  type AccentColorPreference,
  type Appearance,
  type ColorTheme,
  type ResolvedAppearance,
} from "./appearance";
import "./AppearanceSettings.css";

export interface AppearanceSettingsValue extends AccentColorPreference {
  theme: Appearance;
  colorTheme: ColorTheme;
}

const APPEARANCES: Array<{ id: Appearance; label: string }> = [
  { id: "system", label: "System" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

const ACCENTS = [
  { id: "light", field: "primaryColorLight", label: "Light accent", description: "Used by every light theme variant." },
  { id: "dark", field: "primaryColorDark", label: "Dark accent", description: "Used by every dark theme variant." },
] as const;

/** Identical suite appearance form. Persistence stays in each app's store. */
export function AppearanceSettings(props: {
  value: AppearanceSettingsValue;
  resolved: ResolvedAppearance;
  onChange: (patch: Partial<AppearanceSettingsValue>) => void;
}) {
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

      <For each={ACCENTS}>
        {(accent) => {
          const color = () => accentColorsFor(props.value)[accent.id];
          return (
            <section class="appearance-settings-section appearance-settings-accent">
              <div>
                <span class="appearance-settings-label">{accent.label}</span>
                <p>{accent.description}</p>
              </div>
              <div class="appearance-settings-color">
                <input
                  type="color"
                  aria-label={`${accent.label} color`}
                  value={color()}
                  onInput={(event) => props.onChange({ [accent.field]: event.currentTarget.value })}
                />
                <code>{color()}</code>
                <Show when={color() !== DEFAULT_ACCENT_COLORS[accent.id]}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => props.onChange({ [accent.field]: DEFAULT_ACCENT_COLORS[accent.id] })}
                  >
                    Reset
                  </Button>
                </Show>
              </div>
            </section>
          );
        }}
      </For>
    </div>
  );
}
