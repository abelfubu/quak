import { For, Show } from "solid-js";
import type { JSX } from "solid-js";
import { cx } from "./cx";
import { Kbd } from "./Kbd";
import "./StatusBar.css";

export interface StatusBarHint { keys: string; label: string }
export interface StatusBarProps {
  mode?: string;
  position?: string;
  feedback?: string;
  hints?: StatusBarHint[];
  right?: JSX.Element;
  class?: string;
}

/** Shared bottom status strip for keyboard-first workspaces. */
export function StatusBar(props: StatusBarProps) {
  return <footer class={cx("quak-statusbar", props.class)} aria-label="Workspace status">
    <Show when={props.mode}><span class={`quak-statusbar-mode quak-statusbar-mode-${props.mode}`} aria-label="Vim mode" aria-live="polite">{props.mode!.toUpperCase()}</span></Show>
    <Show when={props.position}><span class="quak-statusbar-position">{props.position}</span></Show>
    <Show when={props.feedback}><span class="quak-statusbar-feedback">{props.feedback}</span></Show>
    <span class="quak-statusbar-spacer" />
    <For each={props.hints ?? []}>{(hint) => <span class="quak-statusbar-hint"><Kbd keys={hint.keys} size="sm" /> {hint.label}</span>}</For>
    {props.right}
  </footer>;
}
