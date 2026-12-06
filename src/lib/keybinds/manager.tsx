/**
 * Solid integration for the keybind engine.
 *
 * Provides: current vim mode, active scope, pending chord buffer, and a
 * global keydown listener that dispatches to the command registry.
 *
 * Text-input rule: when the event target is editable (input, textarea,
 * contenteditable, Monaco), plain keys pass through — only bindings with
 * modifiers or Esc are considered.
 */
import {
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  useContext,
  type JSX,
} from "solid-js";
import { createEngine, normalizeStroke, parseKeys, type VimMode } from "./engine";
import { useCommands } from "../commands/registry";
import { usePreferences } from "../../stores/preferences";

interface KeybindApi {
  mode: () => VimMode;
  setMode: (mode: VimMode) => void;
  scope: () => string;
  setScope: (scope: string) => void;
  /** Chord buffer for the status bar, e.g. "y". */
  pending: () => string;
}

const KeybindContext = createContext<KeybindApi>();

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable ||
    target.closest(".monaco-editor") !== null
  );
}

export function KeybindProvider(props: { children: JSX.Element }) {
  const commands = useCommands();
  const preferences = usePreferences();
  const [mode, setModeSignal] = createSignal<VimMode>("normal");
  const [scope, setScopeSignal] = createSignal("global");
  const [pending, setPending] = createSignal("");

  const engine = createEngine({ bindings: [] });
  // Bindings derive live from the command registry (remap = every view updates).
  createEffect(() => engine.setBindings(commands.bindings()));

  const setMode = (m: VimMode) => {
    engine.reset();
    setPending("");
    setModeSignal(m);
  };
  const setScope = (s: string) => {
    engine.reset();
    setPending("");
    setScopeSignal(s);
  };

  function onKeydown(e: KeyboardEvent) {
    if (!preferences.state.vimNavigation && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) return;
    // In editable targets, only modifier chords and Esc reach the engine.
    if (isEditableTarget(e.target)) {
      const hasMod = e.metaKey || e.ctrlKey || e.altKey;
      if (!hasMod && e.key !== "Escape") return;
    }

    const result = engine.handle(e, { mode: mode(), scope: scope() });
    setPending(engine.pending());

    if (result.type === "matched") {
      const cmd = commands.get(result.command);
      if (cmd && (!cmd.when || cmd.when())) {
        e.preventDefault();
        void commands.run(result.command);
      }
      return;
    }
    if (result.type === "pending") {
      e.preventDefault();
    }
  }

  function blockOverriddenDefault(e: KeyboardEvent) {
    if (isEditableTarget(e.target) || !(e.target instanceof HTMLElement)) return;
    if (!e.target.closest(".data-grid, .schema-workspace, .query-plan, .edits-review, .saved-queries")) return;
    const stroke = normalizeStroke(e);
    if (!stroke) return;
    const currentScope = scope();
    const currentMode = mode();
    const replaced = commands.commands().find((command) => {
      if (!command.defaultKeys || command.keys === command.defaultKeys) return false;
      const commandScope = command.scope ?? "global";
      if (commandScope !== "global" && commandScope !== currentScope) return false;
      if (!(command.modes ?? ["normal", "visual"]).includes(currentMode)) return false;
      return parseKeys(command.defaultKeys)[0] === stroke;
    });
    if (replaced) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  function disableLocalVim(e: KeyboardEvent) {
    if (preferences.state.vimNavigation || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    if (isEditableTarget(e.target) || !(e.target instanceof HTMLElement)) return;
    if (e.target.closest("button, [role='tab']") && (e.key === " " || e.key === "Enter")) return;
    if (e.target.closest(".data-grid, .schema-workspace, .query-plan, .edits-review, .saved-queries")) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  onMount(() => {
    window.addEventListener("keydown", blockOverriddenDefault, true);
    window.addEventListener("keydown", disableLocalVim, true);
    window.addEventListener("keydown", onKeydown);
  });
  onCleanup(() => {
    window.removeEventListener("keydown", blockOverriddenDefault, true);
    window.removeEventListener("keydown", disableLocalVim, true);
    window.removeEventListener("keydown", onKeydown);
  });

  return (
    <KeybindContext.Provider
      value={{ mode, setMode, scope, setScope, pending }}
    >
      {props.children}
    </KeybindContext.Provider>
  );
}

export function useKeybinds(): KeybindApi {
  const ctx = useContext(KeybindContext);
  if (!ctx) throw new Error("useKeybinds must be used inside KeybindProvider");
  return ctx;
}
