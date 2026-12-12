/**
 * Pure modal keybind engine. No DOM, no Solid — fully testable.
 *
 * Model:
 * - Modes: vim modes (normal / insert / visual).
 * - Scopes: which UI region is active ("grid", "editor", "list", "modal"…).
 *   Bindings with a scope only fire there; "global" bindings fire anywhere.
 *   Scope-specific bindings win over global ones on conflict.
 * - Chords: multi-stroke sequences ("yy", "gg") buffered with a timeout.
 * - Insert mode: only bindings that explicitly list "insert" fire (Esc,
 *   Cmd+K, Cmd+Enter). Everything else passes through to the text input.
 */

export type VimMode = "normal" | "insert" | "visual";

export interface Binding {
  /** Stroke sequence, e.g. "yy", "gg", "Cmd+K", "/", "Esc". */
  keys: string;
  /** Command id to dispatch. */
  command: string;
  /** Active scope required. Default "global". */
  scope?: string;
  /** Modes where this fires. Default ["normal", "visual"]. */
  modes?: VimMode[];
}

export interface KeyContext {
  mode: VimMode;
  scope: string;
}

export type EngineResult =
  | { type: "matched"; command: string }
  | { type: "pending"; buffer: string }
  | { type: "unmatched" };

/** A keydown event reduced to its essentials (matches KeyboardEvent). */
export interface KeyEventLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  Escape: "Esc",
  " ": "Space",
};

/**
 * Normalize an event to a stroke string.
 * Cmd and Ctrl collapse to "Cmd" (the palette handler accepts both).
 * Shift is folded into printable characters ("?" stays "?") and only kept
 * as a modifier for named keys (Shift+Tab).
 */
export function normalizeStroke(e: KeyEventLike): string | null {
  let key = KEY_ALIASES[e.key] ?? e.key;
  if (key === "Shift" || key === "Meta" || key === "Control" || key === "Alt")
    return null;

  const mod = e.metaKey || e.ctrlKey;
  const printable = key.length === 1;

  const parts: string[] = [];
  if (mod) parts.push("Cmd");
  if (e.altKey) parts.push("Alt");
  // Shift+G is a different Vim key from g. Keep Shift explicit when a
  // modifier chord needs to distinguish Cmd+E from Cmd+Shift+E.
  if (e.shiftKey && (!printable || mod || e.altKey)) parts.push("Shift");

  key = printable ? (mod || e.altKey ? key.toUpperCase() : key) : key;
  parts.push(key);
  return parts.join("+");
}

/** Named keys, canonicalized to DOM KeyboardEvent.key form (after aliases). */
const NAMED_KEYS: Record<string, string> = {
  enter: "Enter",
  return: "Enter",
  esc: "Esc",
  escape: "Esc",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, `F${i + 1}`]),
  ),
};

const canonicalKey = (key: string): string => NAMED_KEYS[key.toLowerCase()] ?? key;

/**
 * Parse "Cmd+K" / "yy" / "Esc" / "enter" into strokes.
 * Chords are plain lowercase sequences ("yy", "gg", "yd") split per
 * character; named keys ("enter", "esc", "F5") and modifier chords are
 * one stroke, canonicalized to DOM key names so they match normalizeStroke.
 */
export function parseKeys(keys: string): string[] {
  if (keys.includes("+")) {
    const parts = keys.split("+").map((part, index, all) => {
      if (index === all.length - 1) return canonicalKey(part);
      const modifier = part.toLowerCase();
      if (modifier === "cmd" || modifier === "ctrl") return "Cmd";
      if (modifier === "shift") return "Shift";
      if (modifier === "alt") return "Alt";
      return part;
    });
    if (parts[parts.length - 1].length === 1) {
      parts[parts.length - 1] = parts[parts.length - 1].toUpperCase();
    }
    // Shift+H is represented by KeyboardEvent.key === "H". Normalize the
    // printable chord to that same form; named keys keep Shift+Key.
    if (parts.length === 2 && parts[0] === "Shift" && parts[1].length === 1) {
      return [parts[1].toUpperCase()];
    }
    return [parts.join("+")];
  }
  const named = NAMED_KEYS[keys.toLowerCase()];
  if (named) return [named];
  if (keys.length > 1 && /^[a-z0-9]+$/.test(keys)) return [...keys];
  return [keys];
}

interface CompiledBinding {
  strokes: string[];
  command: string;
  scope: string;
  modes: VimMode[];
}

export interface EngineOptions {
  bindings: Binding[];
  /** Chord timeout in ms (design spec: 400). */
  chordTimeoutMs?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

export interface Engine {
  handle(e: KeyEventLike, ctx: KeyContext): EngineResult;
  /** Clear the chord buffer (call on mode/scope change). */
  reset(): void;
  /** Current chord buffer, for the status bar ("y…"). */
  pending(): string;
  setBindings(bindings: Binding[]): void;
}

const DEFAULT_MODES: VimMode[] = ["normal", "visual"];

export function createEngine(opts: EngineOptions): Engine {
  const chordTimeout = opts.chordTimeoutMs ?? 400;
  const now = opts.now ?? Date.now;

  let bindings: CompiledBinding[] = [];
  let buffer: string[] = [];
  let lastStrokeAt = 0;

  function setBindings(next: Binding[]): void {
    bindings = next.map((b) => ({
      strokes: parseKeys(b.keys),
      command: b.command,
      scope: b.scope ?? "global",
      modes: b.modes ?? DEFAULT_MODES,
    }));
  }
  setBindings(opts.bindings);

  function candidates(ctx: KeyContext): CompiledBinding[] {
    return bindings.filter(
      (b) =>
        (b.scope === "global" || b.scope === ctx.scope) &&
        b.modes.includes(ctx.mode),
    );
  }

  function reset(): void {
    buffer = [];
  }

  function handle(e: KeyEventLike, ctx: KeyContext): EngineResult {
    const stroke = normalizeStroke(e);
    if (!stroke) return { type: "unmatched" };

    if (buffer.length > 0 && now() - lastStrokeAt > chordTimeout) {
      buffer = [];
    }

    const attempt = [...buffer, stroke];
    const pool = candidates(ctx);

    const exact = pool.filter(
      (b) =>
        b.strokes.length === attempt.length &&
        b.strokes.every((s, i) => s === attempt[i]),
    );
    const longer = pool.some(
      (b) =>
        b.strokes.length > attempt.length &&
        attempt.every((s, i) => b.strokes[i] === s),
    );

    if (exact.length > 0) {
      // Scope-specific beats global.
      const winner =
        exact.find((b) => b.scope === ctx.scope) ?? exact[0];
      if (longer) {
        // Ambiguous prefix (e.g. "y" vs "yy"): wait for timeout. Rare —
        // avoid by not binding a key that prefixes a chord.
        buffer = attempt;
        lastStrokeAt = now();
        return { type: "pending", buffer: attempt.join("") };
      }
      reset();
      return { type: "matched", command: winner.command };
    }

    if (longer) {
      buffer = attempt;
      lastStrokeAt = now();
      return { type: "pending", buffer: attempt.join("") };
    }

    reset();
    return { type: "unmatched" };
  }

  return { handle, reset, pending: () => buffer.join(""), setBindings };
}
