import { For, Show } from "solid-js";
import { Kbd } from "@quak/ui";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useCommands } from "../../lib/commands/registry";
import { useWorkspace } from "../../stores/workspace";
import "./StatusBar.css";

/**
 * Bottom status bar (design: footer h-8).
 * Left: vim mode pill, pending chord, position, feedback.
 * Right: keybind hints for the active scope (registry-driven) + globals.
 */
export function StatusBar() {
  const keys = useKeybinds();
  const ws = useWorkspace();
  const registry = useCommands();

  const mode = () => {
    const tab = ws.state.tabs.find((t) => t.id === ws.state.activeTabId);
    return tab?.kind === "editor" && keys.scope() === "editor" ? ws.state.vimMode : keys.mode();
  };

  const hints = () => {
    const scope = keys.scope();
    return registry
      .commands()
      .filter((c) => c.hint && c.keys && (c.scope === scope || !c.scope || c.scope === "global"))
      .slice(0, 5);
  };

  return (
    <footer class="statusbar">
      <span class={`mode-pill mode-${mode()}`} aria-live="polite" aria-label="Vim mode">
        {mode().toUpperCase()}
      </span>
      <Show when={keys.pending()}>
        <span class="mono pending-chord">{keys.pending()}…</span>
      </Show>
      <Show when={ws.state.status.position}>
        <span class="statusbar-item statusbar-position">{ws.state.status.position}</span>
      </Show>
      <span class="statusbar-item statusbar-feedback">{ws.state.status.feedback}</span>
      <span class="spacer" />
      <For each={hints()}>
        {(c) => (
          <span class="statusbar-item hint">
            {c.hintLabel ? (
              <span class="kbd kbd-sm">
                <kbd>{c.hintLabel}</kbd>
              </span>
            ) : (
              <Kbd keys={c.keys!} size="sm" />
            )}{" "}
            {c.title.toLowerCase()}
          </span>
        )}
      </For>
      <span class="statusbar-item hint">
        <Kbd keys="Cmd+P" size="sm" /> palette
      </span>
      <span class="statusbar-item hint">
        <Kbd keys="?" size="sm" /> help
      </span>
    </footer>
  );
}
