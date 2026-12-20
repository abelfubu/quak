import { createMemo, createSignal, For, Show } from "solid-js";
import { Kbd } from "./Kbd";
import { Modal } from "./Modal";
import "./KeybindSheet.css";

export interface KeybindCommand {
  id: string;
  title: string;
  group: string;
  keys?: string;
}

export interface KeybindSheetProps {
  open: boolean;
  onClose: () => void;
  commands: () => KeybindCommand[];
  run: (id: string) => void | Promise<void>;
  groups?: readonly string[];
  category?: (group: string) => string;
  title?: string;
}

/** Searchable, keyboard-navigable command reference for any application. */
export function KeybindSheet(props: KeybindSheetProps) {
  const [query, setQuery] = createSignal("");
  const [group, setGroup] = createSignal("Global");
  let inputRef!: HTMLInputElement;
  let rootRef!: HTMLDivElement;
  const groups = () => props.groups ?? ["Global"] as const;
  const category = (name: string) => props.category?.(name) ?? name;
  const commands = createMemo(() => props.commands().filter((command) => command.keys));
  const groupCommands = createMemo(() => commands().filter((command) => category(command.group) === group()));
  const globalCommands = createMemo(() => commands().filter((command) => category(command.group) !== "Global"));
  const visibleCommands = createMemo(() => {
    const needle = query().trim().toLowerCase();
    const source = needle ? commands() : group() === "Global" ? globalCommands() : groupCommands();
    return needle
      ? source.filter((command) => `${command.keys ?? ""} ${command.title}`.toLowerCase().includes(needle))
      : source;
  });
  const grouped = () => {
    const names = [...new Set(visibleCommands().map((command) => command.group))];
    return names.map((name) => ({ name, items: visibleCommands().filter((command) => command.group === name) }));
  };

  function focusGroup() {
    queueMicrotask(() => rootRef?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus());
  }
  function move(direction: number) {
    const items = Array.from(rootRef?.querySelectorAll<HTMLButtonElement>("[data-keybind-id]") ?? []);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + direction + items.length) % items.length]?.focus();
  }
  function switchGroup(direction: number) {
    const list = groups();
    const next = (list.indexOf(group()) + direction + list.length) % list.length;
    setQuery("");
    setGroup(list[next]);
    focusGroup();
  }
  function run(command: KeybindCommand) {
    props.onClose();
    void props.run(command.id);
  }

  return <Modal
    open={props.open}
    onClose={props.onClose}
    title={props.title ?? "Keybindings"}
    width={960}
    labelledBy="keybind-sheet-title"
    class="keybind-modal"
    focus={false}
    onOpen={() => {
      setQuery("");
      setGroup("Global");
      queueMicrotask(() => inputRef?.focus());
    }}
  >
    <div ref={rootRef} class="keybind-sheet" onKeyDown={(event) => {
      if (event.key === "ArrowDown" || (event.ctrlKey && event.key.toLowerCase() === "j")) {
        event.preventDefault(); event.stopPropagation(); move(1);
      } else if (event.key === "ArrowUp" || (event.ctrlKey && event.key.toLowerCase() === "k")) {
        event.preventDefault(); event.stopPropagation(); move(-1);
      } else if (event.key === "Tab") {
        event.preventDefault(); event.stopPropagation(); switchGroup(event.shiftKey ? -1 : 1);
      }
    }}>
      <div class="keybind-search">
        <input ref={inputRef} type="search" aria-label="Filter keybindings" placeholder="Filter keys…" value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault(); event.stopPropagation();
              const command = visibleCommands()[0];
              if (command) run(command);
            }
          }} />
        <Kbd keys="esc" size="sm" />
      </div>
      <div class="keybind-groups" role="tablist" aria-label="Keybinding groups">
        <For each={groups()}>{(name) => <button type="button" role="tab" aria-selected={group() === name}
          class={`keybind-group ${group() === name ? "active" : ""}`}
          onClick={() => { setQuery(""); setGroup(name); }}>{name}</button>}</For>
      </div>
      <div class="keybind-grid" aria-live="polite">
        <For each={grouped()}>{(section) => <section class="keybind-section"><h3>{section.name}</h3>
          <For each={section.items}>{(command) => <button type="button" data-keybind-id={command.id} class="keybind-row"
            onClick={() => run(command)}><span>{command.title}</span><Kbd keys={command.keys ?? ""} size="sm" /></button>}</For>
        </section>}</For>
        <Show when={visibleCommands().length === 0}><p class="keybind-empty">No matching keybindings.</p></Show>
      </div>
      <div class="keybind-footer"><span>↑↓ navigate · Tab sections · Enter run</span><span>+ hold Shift for reverse</span></div>
    </div>
  </Modal>;
}
