import { createMemo, createSignal, For, Show } from "solid-js";
import { useCommands } from "../../lib/commands/registry";
import { Kbd, Modal } from "@quak/ui";
import "./KeybindSheet.css";

const GROUPS = ["Navigation", "Editing", "SQL", "Global"] as const;
type Group = (typeof GROUPS)[number];

function category(group: string): Group {
  if (["Navigation", "Focus", "Explorer", "Results", "Query", "Schema"].includes(group)) return "Navigation";
  if (["Editing", "Edits"].includes(group)) return "Editing";
  if (group === "SQL") return "SQL";
  return "Global";
}

/** Live keybinding reference. New command registry entries appear automatically. */
export function KeybindSheet(props: { open: boolean; onClose: () => void }) {
  const registry = useCommands();
  const [query, setQuery] = createSignal("");
  const [group, setGroup] = createSignal<Group>("Global");
  let inputRef!: HTMLInputElement;
  let rootRef!: HTMLDivElement;

  const commands = createMemo(() => registry.commands().filter((command) => command.keys));
  const groupCommands = createMemo(() =>
    commands().filter((command) => category(command.group) === group()),
  );
  const globalCommands = createMemo(() =>
    commands().filter((command) => category(command.group) !== "Global"),
  );
  const visibleCommands = createMemo(() => {
    const needle = query().trim().toLowerCase();
    // Search is global: a key such as Cmd+P must remain discoverable even
    // though the unfiltered Global tab summarizes the other command groups.
    const source = needle ? commands() : group() === "Global" ? globalCommands() : groupCommands();
    return needle
      ? source.filter((command) =>
          `${command.keys ?? ""} ${command.title}`.toLowerCase().includes(needle),
        )
      : source;
  });
  const grouped = () => {
    const names = [...new Set(visibleCommands().map((command) => command.group))];
    return names.map((name) => ({
      name,
      items: visibleCommands().filter((command) => command.group === name),
    }));
  };

  function focusGroup() {
    queueMicrotask(() => {
      rootRef?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
  }

  function move(direction: number) {
    const items = Array.from(rootRef?.querySelectorAll<HTMLButtonElement>("[data-keybind-id]") ?? []);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + direction + items.length) % items.length]?.focus();
  }

  function switchGroup(direction: number) {
    const next = (GROUPS.indexOf(group()) + direction + GROUPS.length) % GROUPS.length;
    setQuery("");
    setGroup(GROUPS[next]);
    focusGroup();
  }

  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title="Keybindings"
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
      <div
        ref={rootRef}
        class="keybind-sheet"
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || (event.ctrlKey && event.key.toLowerCase() === "j")) {
            event.preventDefault();
            event.stopPropagation();
            move(1);
          } else if (event.key === "ArrowUp" || (event.ctrlKey && event.key.toLowerCase() === "k")) {
            event.preventDefault();
            event.stopPropagation();
            move(-1);
          } else if (event.key === "Tab") {
            event.preventDefault();
            event.stopPropagation();
            switchGroup(event.shiftKey ? -1 : 1);
          }
        }}
      >
        <div class="keybind-search">
          <input
            ref={inputRef}
            type="search"
            aria-label="Filter keybindings"
            placeholder="Filter keys…"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                const command = visibleCommands()[0];
                if (command) {
                  props.onClose();
                  void registry.run(command.id);
                }
              }
            }}
          />
          <Kbd keys="esc" size="sm" />
        </div>
        <div class="keybind-groups" role="tablist" aria-label="Keybinding groups">
          <For each={GROUPS}>
            {(name) => (
              <button
                type="button"
                role="tab"
                aria-selected={group() === name}
                class={`keybind-group ${group() === name ? "active" : ""}`}
                onClick={() => {
                  setQuery("");
                  setGroup(name);
                }}
              >
                {name}
              </button>
            )}
          </For>
        </div>
        <div class="keybind-grid" aria-live="polite">
          <For each={grouped()}>
            {(section) => (
              <section class="keybind-section">
                <h3>{section.name}</h3>
                <For each={section.items}>
                  {(command) => (
                    <button
                      type="button"
                      data-keybind-id={command.id}
                      class="keybind-row"
                      onClick={() => {
                        props.onClose();
                        void registry.run(command.id);
                      }}
                    >
                      <span>{command.title}</span>
                      <Kbd keys={command.keys ?? ""} size="sm" />
                    </button>
                  )}
                </For>
              </section>
            )}
          </For>
          <Show when={visibleCommands().length === 0}>
            <p class="keybind-empty">No matching keybindings.</p>
          </Show>
        </div>
        <div class="keybind-footer">
          <span>↑↓ navigate · Tab sections · Enter run</span>
          <span>+ hold Shift for reverse</span>
        </div>
      </div>
    </Modal>
  );
}
