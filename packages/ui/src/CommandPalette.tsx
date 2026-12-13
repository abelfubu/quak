import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Icon, type IconName } from "./Icon";
import { Kbd } from "./Kbd";
import { Modal } from "./Modal";
import "./CommandPalette.css";

/** Application-owned action rendered by the shared suite command palette. */
export interface CommandPaletteItem {
  id: string;
  scope: string;
  icon: IconName;
  title: string;
  meta: string;
  keys?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
}

export interface CommandPaletteScope {
  id: string;
  label: string;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
  scopes: CommandPaletteScope[];
  initialScope?: string;
  searchable?: boolean;
  vimNavigation?: boolean;
  width?: number;
  title?: string;
  placeholder?: string;
  emptyLabel?: string;
  /** Visual layout variant; both variants share the same behavior. */
  variant?: "default" | "gh";
}

/** Shared, data-driven command palette. Apps supply items and actions. */
export function CommandPalette(props: CommandPaletteProps) {
  const [query, setQuery] = createSignal("");
  const [scope, setScope] = createSignal("all");
  const [active, setActive] = createSignal(0);
  let input: HTMLInputElement | undefined;

  const parsedQuery = createMemo(() => {
    const raw = query();
    const prefix = raw.trimStart()[0];
    const candidates = prefix === ">" ? ["action", "command"] : prefix === "@" ? ["queue", "table"] : prefix === "#" ? ["pull-request", "query", "table"] : [];
    const prefixedScope = candidates.find((candidate) => props.scopes.some((item) => item.id === candidate));
    return { scope: prefixedScope, needle: (prefixedScope ? raw.trimStart().slice(1) : raw).trim().toLowerCase() };
  });

  const filtered = createMemo(() => {
    const parsed = parsedQuery();
    const activeScope = parsed.scope ?? scope();
    return props.items.filter((item) =>
      (activeScope === "all" || item.scope === activeScope) &&
      (!parsed.needle || `${item.title} ${item.meta}`.toLowerCase().includes(parsed.needle)),
    );
  });

  createEffect(() => {
    if (!props.open) return;
    setQuery("");
    setScope(props.scopes.some((item) => item.id === props.initialScope) ? props.initialScope! : "all");
    setActive(0);
    queueMicrotask(() => {
      if (props.searchable !== false) input?.focus();
      else document.getElementById("palette-option-0")?.focus();
    });
  });

  function move(next: number) {
    setActive(next);
    queueMicrotask(() => document.getElementById(`palette-option-${next}`)?.scrollIntoView({ block: "nearest" }));
  }

  async function execute(item: CommandPaletteItem | undefined) {
    if (!item || item.disabled) return;
    props.onClose();
    await item.run();
  }

  function onKeyDown(event: KeyboardEvent) {
    const list = filtered();
    if (event.key === "ArrowDown" || (event.ctrlKey && event.key.toLowerCase() === "j") || (props.vimNavigation && event.key === "j")) {
      event.preventDefault();
      if (list.length) move((active() + 1) % list.length);
    } else if (event.key === "ArrowUp" || (event.ctrlKey && event.key.toLowerCase() === "k") || (props.vimNavigation && event.key === "k")) {
      event.preventDefault();
      if (list.length) move((active() - 1 + list.length) % list.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      void execute(list[active()]);
    } else if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const index = props.scopes.findIndex((item) => item.id === scope());
      const next = props.scopes[(index + (event.shiftKey ? -1 : 1) + props.scopes.length) % props.scopes.length];
      if (next) setScope(next.id);
      setActive(0);
      input?.focus();
    }
  }

  return (
    <Modal
      open={props.open}
      title={props.title ?? "Command Palette"}
      hideTitle
      onClose={props.onClose}
      hideClose
      width={props.width ?? (props.variant === "gh" ? 560 : 672)}
      class={`command-palette ${props.variant === "gh" ? "command-palette-gh" : ""}`}
    >
      <Show when={props.searchable !== false}>
      <div class="palette-search">
        <Icon name="search" size={18} />
        <input
          ref={input}
          value={query()}
          onInput={(event) => { setQuery(event.currentTarget.value); setActive(0); }}
          onKeyDown={onKeyDown}
          placeholder={props.placeholder ?? "Search commands..."}
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck={false}
          aria-label="Search commands"
          aria-controls="palette-results"
          aria-activedescendant={filtered().length ? `palette-option-${active()}` : undefined}
        />
        <Kbd keys="Esc" size="sm" />
      </div>
      </Show>
      <div class="palette-scopes" aria-label="Command scopes" onKeyDown={onKeyDown}>
        <For each={props.scopes}>
          {(item) => (
            <button
              type="button"
              classList={{ active: (parsedQuery().scope ?? scope()) === item.id }}
              aria-pressed={(parsedQuery().scope ?? scope()) === item.id}
              onClick={() => { setScope(item.id); setActive(0); input?.focus(); }}
            >
              {item.label}
            </button>
          )}
        </For>
      </div>
      <div id="palette-results" class="palette-results" role="listbox" aria-label="Command palette results" onKeyDown={onKeyDown}>
        <Show when={filtered().length} fallback={<div class="palette-empty">{props.emptyLabel ?? "No matching commands"}</div>}>
          <For each={filtered()}>
            {(item, index) => (
              <button
                id={`palette-option-${index()}`}
                type="button"
                role="option"
                aria-selected={active() === index()}
                aria-disabled={item.disabled}
                disabled={item.disabled}
                classList={{ active: active() === index() }}
                onMouseEnter={() => setActive(index())}
                onClick={() => void execute(item)}
              >
                <span class="palette-item-main">
                  <Icon name={item.icon} size={16} />
                  <span class="palette-item-title">{item.title}</span>
                  <span class="palette-item-meta">{item.meta}</span>
                </span>
                <Show when={item.keys}><Kbd keys={item.keys!} size="sm" /></Show>
              </button>
            )}
          </For>
        </Show>
      </div>
      <footer class="palette-footer">
        <span>{filtered().length} {filtered().length === 1 ? "result" : "results"}</span>
        <div>
          <span><Kbd keys="↑↓" size="sm" /> navigate</span>
          <span><Kbd keys="Enter" size="sm" /> run</span>
          <span><Kbd keys="Tab" size="sm" /> scope</span>
        </div>
      </footer>
    </Modal>
  );
}
