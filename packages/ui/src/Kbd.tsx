import { For, Show } from "solid-js";
import { parseKeys } from "@quak/keybinds";
import { cx } from "./cx";
import "./Kbd.css";

const SYMBOLS: Record<string, string> = {
  cmd: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  option: "⌥",
  shift: "⇧",
  enter: "⏎",
  backspace: "⌫",
  delete: "⌦",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  space: "Space",
};

function keyLabel(token: string): string {
  const normalized = token.toLowerCase();
  if (normalized === "shift") return "Shift";
  const symbol = SYMBOLS[normalized];
  if (symbol) return symbol;
  return token;
}

/** Split one stroke ("Cmd+K" or "y") into display tokens. */
function strokeTokens(stroke: string): string[] {
  return stroke.includes("+") ? stroke.split("+") : [stroke];
}

export interface KbdProps {
  /** Chord string in binding notation: "Cmd+K", "yy", "?", "{2,}". */
  keys: string;
  size?: "sm" | "md";
  /** "inverted" for keycaps inside a primary (accent) button. */
  variant?: "default" | "inverted";
  class?: string;
}

/** Renders a keybind as keycaps: <Kbd keys="Cmd+K" /> → ⌘ K */
export function Kbd(props: KbdProps) {
  const strokes = () => props.keys.trim().split(/\s+/).flatMap((part) => part.includes("+") ? [part] : parseKeys(part));

  return (
    <span
      class={cx(
        "kbd",
        props.size === "sm" && "kbd-sm",
        props.variant === "inverted" && "kbd-inverted",
        props.class,
      )}
    >
      <For each={strokes()}>
        {(stroke, i) => (
          <>
            <Show when={i() > 0}>
              <span class="kbd-sep">then</span>
            </Show>
            <For each={strokeTokens(stroke)}>
              {(token) =>
                token.toLowerCase() === "enter" ? (
                  <kbd>
                    {/* Design: Material Symbols keyboard_return icon. */}
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="9 10 4 15 9 20" />
                      <path d="M20 4v7a4 4 0 0 1-4 4H4" />
                    </svg>
                  </kbd>
                ) : (
                  <kbd>{keyLabel(token)}</kbd>
                )
              }
            </For>
          </>
        )}
      </For>
    </span>
  );
}

/** Compact inline hint: icon-less "Cmd+K" for status bars. */
export function KbdHint(props: KbdProps) {
  return <Kbd {...props} size="sm" />;
}
