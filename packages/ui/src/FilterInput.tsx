import { Show } from "solid-js";
import { Icon } from "./Icon";
import { Kbd } from "./Kbd";
import "./FilterInput.css";

/**
 * FilterInput — the shared filter field (search icon + input + key hint).
 * Design: connection list sidebar + table list sidebar filter field.
 * Spacing comes from the parent via `class`; behavior via callbacks.
 */
export function FilterInput(props: {
  value: string;
  onInput: (value: string) => void;
  onSubmit?: () => void;
  onEscape?: () => void;
  /** Extra key handling (e.g. ArrowUp/Down list navigation). */
  onKeyDown?: (e: KeyboardEvent) => void;
  placeholder: string;
  /** Keycap hint shown on the right (e.g. "/"); omit to hide. */
  kbd?: string;
  ref?: (el: HTMLInputElement) => void;
  class?: string;
}) {
  return (
    <div class={`filter-input ${props.class ?? ""}`}>
      <Icon name="search" size={14} class="filter-input-icon" />
      <input
        ref={props.ref}
        class="filter-input-field"
        type="text"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="off"
        spellcheck={false}
        placeholder={props.placeholder}
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            props.onSubmit?.();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            props.onEscape?.();
          }
          props.onKeyDown?.(e);
        }}
      />
      <Show when={props.kbd}>
        <Kbd keys={props.kbd!} size="sm" class="filter-input-kbd" />
      </Show>
    </div>
  );
}
