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
import { createEngine, type VimMode } from "./engine";
import { useCommands } from "../commands/registry";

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

  onMount(() => window.addEventListener("keydown", onKeydown));
  onCleanup(() => window.removeEventListener("keydown", onKeydown));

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
