/**
 * Settings modal — vim keybinds, appearance, and query/grid preferences.
 *
 * Two-pane layout: category rail (240px) + content. Keybinds come live
 * from the command registry, so a remap updates every view. Changes
 * persist immediately; Save only confirms and closes.
 */
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import {
  Button,
  Input,
  Kbd,
  Modal,
  SearchInput,
  Select,
  Switch,
} from "@quak/ui";
import { useCommands, type Command } from "../../lib/commands/registry";
import { normalizeStroke } from "../../lib/keybinds/engine";
import { ROW_LIMITS, usePreferences, type Theme } from "../../stores/preferences";
import { toast } from "../../lib/toast";
import "./SettingsModal.css";

type Category = "vim" | "themes" | "grid";

const CATEGORIES: { id: Category; label: string; key: string }[] = [
  { id: "vim", label: "Vim Keybinds", key: "1" },
  { id: "themes", label: "Appearance & Themes", key: "2" },
  { id: "grid", label: "Query & Grid", key: "3" },
];

const META: Record<Category, { title: string; subtitle: string }> = {
  vim: {
    title: "Vim Keybinds",
    subtitle:
      "Modal navigation, cell editing, and clipboard chords active across grids, schemas, and query results.",
  },
  themes: {
    title: "Appearance & Themes",
    subtitle: "Switch between GitHub Dark and GitHub Light polarity and typography presets.",
  },
  grid: {
    title: "Query & Grid",
    subtitle: "Configure default row limits, transaction wrapping, and export formatting.",
  },
};

const THEMES: { id: Theme; name: string; description: string }[] = [
  {
    id: "system",
    name: "System (Default)",
    description: "Follow macOS appearance and change immediately with system settings.",
  },
  {
    id: "dark",
    name: "GitHub Dark",
    description: "Obsidian neutrals with vibrant orange focus accents.",
  },
  {
    id: "light",
    name: "GitHub Light",
    description: "Crisp daylight surfaces for high-ambient rooms.",
  },
];

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal(props: SettingsModalProps) {
  const commands = useCommands();
  const prefs = usePreferences();

  const [category, setCategory] = createSignal<Category>("vim");
  const [filter, setFilter] = createSignal("");
  const [recordingId, setRecordingId] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal("");
  const [recordError, setRecordError] = createSignal<string | undefined>();
  // The first keystroke replaces the prefilled value; later printable
  // strokes append so chords like "yy" stay typable.
  let touched = false;

  let filterInput: HTMLInputElement | undefined;

  const visibleCommands = createMemo(() =>
    commands.search(filter()).filter((cmd) => cmd.keys),
  );

  const isCustom = (cmd: Command) =>
    cmd.defaultKeys !== undefined && cmd.keys !== cmd.defaultKeys;

  const stopRecording = () => {
    setRecordingId(null);
    setRecordError(undefined);
    touched = false;
  };

  const startRecording = (cmd: Command) => {
    setRecordingId(cmd.id);
    setDraft(cmd.keys ?? "");
    setRecordError(undefined);
    touched = false;
  };

  const applyDraft = (id: string) => {
    const error = commands.remap(id, draft().trim());
    if (error) {
      // Conflict or invalid notation — keep recording so the user can retry.
      setRecordError(error);
      return;
    }
    stopRecording();
    toast.success("Keybind updated");
  };

  const onRecordKeyDown = (e: KeyboardEvent, cmd: Command) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      applyDraft(cmd.id);
      return;
    }
    if (e.key === "Escape") {
      // Cancel the recording only — the modal stays open.
      e.preventDefault();
      e.stopPropagation();
      stopRecording();
      return;
    }
    e.preventDefault();

    if (e.key === "Backspace" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      touched = true;
      setDraft((d) => d.slice(0, -1));
      setRecordError(undefined);
      return;
    }

    const stroke = normalizeStroke(e);
    if (!stroke) return;
    const wasTouched = touched;
    touched = true;
    setRecordError(undefined);

    if (!stroke.includes("+") && stroke.length === 1) {
      // Plain printable stroke — append for chords ("yy", "gg").
      setDraft((d) => (wasTouched ? d : "") + stroke);
    } else {
      // Modifier/named key ("Cmd+K", "Esc", "F5") — single-stroke binding.
      setDraft(stroke);
    }
  };

  const switchCategory = (next: Category) => {
    stopRecording();
    setCategory(next);
  };

  const save = () => {
    toast.success("Preferences saved");
    props.onClose();
  };

  const resetAll = () => {
    commands.resetKeys();
    prefs.reset();
    stopRecording();
    toast.success("Defaults restored");
  };

  /** Root shortcuts: 1/2/3 category, / filter, s save, r reset. */
  const onRootKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const editable =
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (recordingId() && target instanceof HTMLInputElement && target !== filterInput) return;
    if (editable) {
      // Esc leaves the field without closing the modal.
      if (e.key === "Escape") {
        target.blur();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Recording inputs and other fields keep normal text input. The settings
      // filter reserves only 1/2/3 and / for the documented global shortcuts.
      if (target !== filterInput || !["1", "2", "3", "/"].includes(e.key)) return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case "1":
      case "2":
      case "3":
        e.preventDefault();
        e.stopPropagation();
        switchCategory(e.key === "1" ? "vim" : e.key === "2" ? "themes" : "grid");
        break;
      case "/":
        e.preventDefault();
        e.stopPropagation();
        filterInput?.focus();
        break;
      case "s":
        e.preventDefault();
        save();
        break;
      case "r":
        e.preventDefault();
        resetAll();
        break;
    }
  };

  createEffect(() => {
    if (!props.open) return;
    // Native capture is reliable in both Chromium and Tauri's WKWebView.
    // Solid's delegated modal events can be preempted by global key handling.
    document.addEventListener("keydown", onRootKeyDown, true);
    onCleanup(() => document.removeEventListener("keydown", onRootKeyDown, true));
  });

  const meta = () => META[category()];

  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title="Settings"
      width={920}
      class="settings-modal"
    >
      <div class="settings-root">
        <div class="settings-body">
          <aside class="settings-nav">
            <SearchInput
              ref={(el) => (filterInput = el)}
              aria-label="Filter settings"
              placeholder="Filter keybinds..."
              value={filter()}
              onInput={(e) => setFilter(e.currentTarget.value)}
            />
            <span class="settings-nav-label">Preferences</span>
            <div class="settings-cats" role="tablist" aria-label="Settings sections">
              <For each={CATEGORIES}>
                {(cat) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={category() === cat.id}
                    class="settings-cat"
                    onClick={() => switchCategory(cat.id)}
                  >
                    <span>{cat.label}</span>
                    <span class="settings-cat-key">{cat.key}</span>
                  </button>
                )}
              </For>
            </div>
          </aside>

          <section class="settings-content">
            <div class="settings-content-inner">
              <header class="settings-header">
                <div>
                  <h3 class="settings-title">{meta().title}</h3>
                  <p class="settings-subtitle">{meta().subtitle}</p>
                </div>
                <div class="settings-actions">
                  <Button size="sm" variant="secondary" onClick={resetAll}>
                    Reset defaults <Kbd keys="r" size="sm" />
                  </Button>
                  <Button size="sm" variant="primary" onClick={save}>
                    Save <Kbd keys="s" size="sm" variant="inverted" />
                  </Button>
                </div>
              </header>

              <Show when={category() === "vim"}>
                <div class="settings-card">
                  <div class="settings-row">
                    <Switch
                      class="settings-switch"
                      checked={prefs.state.vimNavigation}
                      onChange={(v) => prefs.update({ vimNavigation: v })}
                      label="Modal Vim navigation"
                      hint="Use NORMAL, INSERT, and VISUAL modes in data grids and inspectors."
                    />
                  </div>
                  <div class="settings-row">
                    <Switch
                      class="settings-switch"
                      checked={prefs.state.escapeCancels}
                      onChange={(v) => prefs.update({ escapeCancels: v })}
                      label="Escape exits cell editing"
                      hint="Return to NORMAL mode immediately on Esc without committing to Postgres."
                    />
                  </div>
                  <div class="settings-row">
                    <Switch
                      class="settings-switch"
                      checked={prefs.state.relativeRows}
                      onChange={(v) => prefs.update({ relativeRows: v })}
                      label="Relative row numbers"
                      hint="Show distance from the active row for count-prefixed motions (e.g. 5j)."
                    />
                  </div>
                </div>

                <div class="settings-card">
                  <table class="settings-table">
                    <thead>
                      <tr>
                        <th scope="col">Action</th>
                        <th scope="col">Context</th>
                        <th scope="col" class="settings-keycell">
                          Keybind
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <For
                        each={visibleCommands()}
                        fallback={
                          <tr>
                            <td colspan={3} class="settings-empty">
                              No keybinds match “{filter()}”.
                            </td>
                          </tr>
                        }
                      >
                        {(cmd) => (
                          <tr>
                            <td class="settings-action">{cmd.title}</td>
                            <td class="settings-context">{cmd.group}</td>
                            <td class="settings-keycell">
                              <Show
                                when={recordingId() === cmd.id}
                                fallback={
                                  <button
                                    type="button"
                                    class="settings-keybtn"
                                    aria-label={`Remap keybind for ${cmd.title}`}
                                    title="Click to remap"
                                    onClick={() => startRecording(cmd)}
                                  >
                                    <Kbd keys={cmd.keys!} size="sm" />
                                    {isCustom(cmd) && (
                                      <span
                                        class="settings-custom"
                                        title="Custom keybind"
                                        aria-label="Custom keybind"
                                      />
                                    )}
                                  </button>
                                }
                              >
                                <Input
                                  class="settings-record"
                                  mono
                                  label={`Keybind for ${cmd.title}`}
                                  value={draft()}
                                  error={recordError()}
                                  hint="Enter applies · Esc cancels"
                                  ref={(el: HTMLInputElement) =>
                                    queueMicrotask(() => {
                                      el.focus();
                                      el.select();
                                    })
                                  }
                                  onKeyDown={(e) => onRecordKeyDown(e, cmd)}
                                  onInput={(e) => {
                                    touched = true;
                                    setRecordError(undefined);
                                    setDraft(e.currentTarget.value);
                                  }}
                                />
                              </Show>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>

              <Show when={category() === "themes"}>
                <div class="settings-themes">
                  <For each={THEMES}>
                    {(theme) => (
                      <button
                        type="button"
                        class="settings-theme-card"
                        aria-pressed={prefs.state.theme === theme.id}
                        onClick={() => prefs.update({ theme: theme.id })}
                      >
                        <span class="settings-theme-name">{theme.name}</span>
                        <span class="settings-theme-desc">{theme.description}</span>
                      </button>
                    )}
                  </For>
                </div>

                <div class="settings-card">
                  <div class="settings-row">
                    <div class="settings-row-text">
                      <span class="settings-row-label">Primary color</span>
                      <span class="settings-row-hint">Accent for tabs, active cells, actions, and focus.</span>
                    </div>
                    <div class="settings-color-control">
                      <input
                        type="color"
                        aria-label="Primary color"
                        value={prefs.state.primaryColor ?? (document.documentElement.dataset.theme === "light" ? "#c2410c" : "#fb923c")}
                        onInput={(event) => prefs.update({ primaryColor: event.currentTarget.value })}
                      />
                      <code>{prefs.state.primaryColor ?? "Theme default"}</code>
                      <Show when={prefs.state.primaryColor}>
                        <Button size="sm" variant="ghost" onClick={() => prefs.update({ primaryColor: null })}>Reset</Button>
                      </Show>
                    </div>
                  </div>
                </div>
              </Show>

              <Show when={category() === "grid"}>
                <div class="settings-card">
                  <div class="settings-row">
                    <div class="settings-row-text">
                      <span class="settings-row-label">Default row limit</span>
                      <span class="settings-row-hint">
                        Applied automatically when previewing large tables.
                      </span>
                    </div>
                    <Select
                      aria-label="Default row limit"
                      class="settings-rowlimit"
                      options={ROW_LIMITS.map((n) => ({
                        value: String(n),
                        label: `${n} rows`,
                      }))}
                      value={String(prefs.state.rowLimit)}
                      onChange={(v) => prefs.update({ rowLimit: Number(v) })}
                    />
                  </div>
                  <div class="settings-row">
                    <div class="settings-row-text">
                      <span class="settings-row-label">Wrap staged edits in transaction</span>
                      <span class="settings-row-hint">
                        Execute cell updates inside BEGIN / COMMIT so partial failures roll back.
                      </span>
                    </div>
                    <span class="settings-status-ok">Enabled</span>
                  </div>
                </div>
              </Show>
            </div>
          </section>
        </div>
      </div>
    </Modal>
  );
}
