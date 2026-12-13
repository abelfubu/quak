import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import { Button } from "./Button";
import { Kbd } from "./Kbd";
import { ConfirmModal } from "./Modal";

let nextId = 0;

export interface MultiSelectDialogProps {
  open: boolean;
  title: string;
  options: string[];
  selected: string[];
  onToggle: (option: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  searchLabel: string;
  placeholder?: string;
  emptyText?: string;
  loading?: boolean;
  busy?: boolean;
  error?: string;
}

export function normalizeOption(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().split(/\s+/).join(" ");
}

export function filterOptions(options: string[], query: string) {
  const needle = normalizeOption(query);
  return needle ? options.filter((option) => normalizeOption(option).includes(needle)) : options;
}

export function shouldInsertOptionSpace(options: string[], query: string) {
  if (!query || /\s$/.test(query)) return false;
  const continuation = `${normalizeOption(query)} `;
  return options.some((option) => normalizeOption(option).includes(continuation));
}

/** Shared old-gh-inbox style searchable multi-select form. */
export function MultiSelectDialog(props: MultiSelectDialogProps) {
  const id = `quak-multi-select-${++nextId}`;
  const [query, setQuery] = createSignal("");
  const [active, setActive] = createSignal(0);
  const filtered = createMemo(() => filterOptions(props.options, query()));
  const selected = (option: string) => props.selected.includes(option);
  const optionId = (index: number) => `${id}-option-${index}`;

  createEffect(on(() => props.open, (open) => {
    if (open) { setQuery(""); setActive(0); }
  }));
  createEffect(() => {
    const option = filtered()[active()];
    if (option) queueMicrotask(() => document.getElementById(optionId(active()))?.scrollIntoView({ block: "nearest" }));
  });

  function toggleActive() {
    const option = filtered()[active()];
    if (option && !props.busy) props.onToggle(option);
  }

  return (
    <ConfirmModal
      open={props.open}
      title={props.title}
      onClose={props.onClose}
      onConfirm={() => { if (!props.busy) props.onConfirm(); }}
      dismissible={!props.busy}
      showClose
      width={480}
      busy={props.busy}
      confirmLabel={props.confirmLabel}
      confirmKeys="Enter"
      footer={
        <>
          <span class="multi-select-count">{props.selected.length} selected</span>
          <Button variant="secondary" onClick={props.onClose} disabled={props.busy}>Cancel <Kbd keys="Esc" size="sm" /></Button>
          <Button onClick={props.onConfirm} loading={props.busy} disabled={!props.selected.length || props.busy}>
            {props.confirmLabel} <Kbd keys="Enter" size="sm" />
          </Button>
        </>
      }
    >
      <div class="multi-select">
        <label class="multi-select-label" for={`${id}-search`}>{props.searchLabel}</label>
        <input
          id={`${id}-search`}
          class="multi-select-search"
          autofocus
          value={query()}
          placeholder={props.placeholder ?? "Filter options..."}
          aria-controls={`${id}-listbox`}
          aria-activedescendant={filtered().length ? optionId(active()) : undefined}
          disabled={props.busy}
          onInput={(event) => { setQuery(event.currentTarget.value); setActive(0); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const count = filtered().length;
              if (count) setActive((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
            } else if (event.key === " " && !shouldInsertOptionSpace(props.options, query())) {
              event.preventDefault();
              toggleActive();
            }
          }}
        />
        <Show when={props.error}><div class="multi-select-error" role="alert">{props.error}</div></Show>
        <div class="multi-select-options" id={`${id}-listbox`} role="listbox" aria-multiselectable="true" aria-busy={props.loading || props.busy}>
          <Show when={!props.loading} fallback={<div class="multi-select-empty">Loading options…</div>}>
            <Show when={filtered().length} fallback={<div class="multi-select-empty">{props.emptyText ?? "No matching options."}</div>}>
              <For each={filtered()}>
                {(option, index) => (
                  <button
                    type="button"
                    role="option"
                    id={optionId(index())}
                    aria-selected={selected(option)}
                    class={`multi-select-option ${active() === index() ? "active" : ""}`}
                    disabled={props.busy}
                    onClick={() => { setActive(index()); props.onToggle(option); }}
                  >
                    <span class={`multi-select-check ${selected(option) ? "selected" : ""}`} aria-hidden="true">{selected(option) ? "✓" : ""}</span>
                    <span>{option}</span>
                    <Show when={active() === index()}><Kbd keys="Space" size="sm" /></Show>
                  </button>
                )}
              </For>
            </Show>
          </Show>
        </div>
      </div>
    </ConfirmModal>
  );
}
