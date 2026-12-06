/**
 * Command registry — the single source of truth for every action.
 *
 * The command palette, keybind cheat sheet, status-bar hints, and the
 * keybind engine all read from here. A command carries its default key,
 * scope, vim modes, and grouping; features register their commands on
 * mount. Remapping a key = updating `keys`, and every view follows.
 */
import {
  createContext,
  createSignal,
  onCleanup,
  useContext,
  type Accessor,
  type JSX,
} from "solid-js";
import { parseKeys, type Binding, type VimMode } from "../keybinds/engine";

export interface Command {
  id: string;
  title: string;
  /** Cheat-sheet / palette group, e.g. "Navigation", "Editing & Grid". */
  group: string;
  /** Key notation: "yy", "Cmd+K", "/", "Esc". Absent = palette-only. */
  keys?: string;
  /** Original binding before a user override. */
  defaultKeys?: string;
  /** Scope required for the keybinding. Default "global". */
  scope?: string;
  /** Vim modes where the key fires. Default ["normal", "visual"]. */
  modes?: VimMode[];
  /** Shown as a hint in the status bar for the active scope. */
  hint?: boolean;
  /** Display label for the hint when it differs from `keys` (e.g. "jk" for j/k). */
  hintLabel?: string;
  run: () => void | Promise<void>;
  /** Enablement guard (palette greys it out, keybind skips). */
  when?: () => boolean;
}

export interface CommandRegistry {
  register: (...cmds: Command[]) => () => void;
  get: (id: string) => Command | undefined;
  run: (id: string) => Promise<void>;
  commands: Accessor<Command[]>;
  /** Live bindings derived from commands that declare keys. */
  bindings: Accessor<Binding[]>;
  /** Commands grouped for the cheat sheet, filtered by query. */
  search: (query: string) => Command[];
  /** Persist a binding override. Returns a conflict/validation error. */
  remap: (id: string, keys: string) => string | undefined;
  /** Restore every registered command and clear persisted overrides. */
  resetKeys: () => void;
}

export function createCommandRegistry(): CommandRegistry {
  // The Map is replaced (not mutated) on every change, so `commands` alone
  // is reactive.
  const [commands, setCommands] = createSignal(new Map<string, Command>());
  const storageKey = "quak-db.keybinds.v1";
  let overrides: Record<string, string> = {};
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      overrides = Object.fromEntries(
        Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
      );
    }
  } catch {
    // Invalid or unavailable storage falls back to defaults.
  }

  const persistOverrides = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(overrides));
    } catch {
      // Remaps still apply for this session when storage is unavailable.
    }
  };

  const register: CommandRegistry["register"] = (...cmds) => {
    setCommands((m) => {
      const next = new Map(m);
      for (const c of cmds) {
        next.set(c.id, { ...c, defaultKeys: c.defaultKeys ?? c.keys, keys: overrides[c.id] ?? c.keys });
      }
      return next;
    });
    return () => {
      setCommands((m) => {
        const next = new Map(m);
        for (const c of cmds) next.delete(c.id);
        return next;
      });
    };
  };

  const all = (): Command[] => [...commands().values()];

  const bindings = (): Binding[] =>
    all()
      .filter((c) => c.keys)
      .map((c) => ({
        keys: c.keys!,
        command: c.id,
        scope: c.scope,
        modes: c.modes,
      }));

  const search = (query: string): Command[] => {
    const q = query.trim().toLowerCase();
    const list = all();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        c.keys?.toLowerCase().includes(q),
    );
  };

  return {
    register,
    get: (id) => commands().get(id),
    run: async (id) => {
      const cmd = commands().get(id);
      if (cmd && (!cmd.when || cmd.when())) await cmd.run();
    },
    commands: all,
    bindings,
    search,
    remap: (id, notation) => {
      const keys = notation.trim();
      const command = commands().get(id);
      if (!command) return "Command is not available";
      if (!keys) return "Enter a keybinding";
      const normalized = parseKeys(keys).join("\u0000");
      const scope = command.scope ?? "global";
      const conflict = all().find((other) =>
        other.id !== id &&
        other.keys &&
        (other.scope ?? "global") === scope &&
        parseKeys(other.keys).join("\u0000") === normalized
      );
      if (conflict) return `Already assigned to ${conflict.title}`;
      overrides = { ...overrides, [id]: keys };
      persistOverrides();
      setCommands((current) => {
        const next = new Map(current);
        const existing = next.get(id);
        if (existing) next.set(id, { ...existing, keys });
        return next;
      });
      return undefined;
    },
    resetKeys: () => {
      overrides = {};
      persistOverrides();
      setCommands((current) => new Map(
        [...current].map(([id, command]) => [id, { ...command, keys: command.defaultKeys }]),
      ));
    },
  };
}

const CommandContext = createContext<CommandRegistry>();

export function CommandProvider(props: { children: JSX.Element }) {
  return (
    <CommandContext.Provider value={createCommandRegistry()}>
      {props.children}
    </CommandContext.Provider>
  );
}

export function useCommands(): CommandRegistry {
  const ctx = useContext(CommandContext);
  if (!ctx) throw new Error("useCommands must be used inside CommandProvider");
  return ctx;
}

/** Register commands for the lifetime of a component. */
export function useRegisterCommands(...cmds: Command[]): void {
  const registry = useCommands();
  onCleanup(registry.register(...cmds));
}
