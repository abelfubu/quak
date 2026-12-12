import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { Icon, Kbd, Modal } from "@quak/ui";
import type { IconName } from "@quak/ui";
import { useCommands } from "../../lib/commands/registry";
import { type Theme } from "../../lib/theme";
import { usePreferences } from "../../stores/preferences";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useQueries } from "../../stores/queries";
import { useWorkspace } from "../../stores/workspace";
import "./CommandPalette.css";

type Scope = "all" | "table" | "query" | "action" | "theme" | "connection";
interface PaletteItem {
  id: string;
  scope: Exclude<Scope, "all">;
  icon: IconName;
  title: string;
  meta: string;
  keys?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
}

const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "table", label: "Tables" },
  { id: "query", label: "Queries" },
  { id: "action", label: "Actions" },
  { id: "theme", label: "Themes" },
  { id: "connection", label: "Connections" },
];

const formatRows = (count: number) =>
  count < 0 ? "unknown rows" : `${new Intl.NumberFormat().format(count)} rows`;

export function CommandPalette(props: { open: boolean; onClose: () => void }) {
  const registry = useCommands();
  const connections = useConnections();
  const explorer = useExplorer();
  const queries = useQueries();
  const preferences = usePreferences();
  const ws = useWorkspace();
  const [query, setQuery] = createSignal("");
  const [scope, setScope] = createSignal<Scope>("all");
  const [active, setActive] = createSignal(0);
  let input!: HTMLInputElement;

  const items = createMemo<PaletteItem[]>(() => [
    ...connections.state.connections.flatMap((connection) =>
      (connection.tables ?? []).map<PaletteItem>((table) => ({
        id: `table:${connection.config.id}:${table.schema}.${table.name}`,
        scope: "table" as const,
        icon: table.kind.includes("view") ? "view" : "table",
        title: `${table.schema}.${table.name}`,
        meta: formatRows(table.rowEstimate),
        run: () => {
          explorer.select(connection.config.id);
          ws.openTab("table", table.name, {
            connId: connection.config.id,
            schema: table.schema,
            table: table.name,
          });
        },
      })),
    ),
    ...queries.saved.map<PaletteItem>((savedQuery) => {
      const targetId = savedQuery.scope.kind === "connection" ? savedQuery.scope.connectionId : explorer.state.selection.connId ?? "";
      const target = targetId ? connections.find(targetId) : undefined;
      const incompatible = target ? target.config.engine !== savedQuery.engine : false;
      return {
        id: `query:${savedQuery.id}`,
        scope: "query",
        icon: "code",
        title: savedQuery.name,
        meta: savedQuery.scope.kind === "global"
          ? `Global · ${savedQuery.engine}`
          : target?.config.name ?? "Unavailable connection",
        disabled: incompatible || (savedQuery.scope.kind === "connection" && !target),
        run: async () => {
          if (target && connections.find(target.config.id)?.status !== "connected") await connections.connect(target.config);
          if (target && connections.find(target.config.id)?.status !== "connected") return;
          if (targetId) explorer.select(targetId);
          ws.openTab("editor", savedQuery.name, undefined, { sql: savedQuery.sql, connId: targetId, savedId: savedQuery.id });
        },
      };
    }),
    ...registry.commands().map<PaletteItem>((command) => ({
      id: `action:${command.id}`,
      scope: "action" as const,
      icon: "bolt",
      title: command.title,
      meta: command.group,
      keys: command.keys,
      disabled: command.when ? !command.when() : false,
      run: () => registry.run(command.id),
    })),
    ...(["system", "dark", "light"] as Theme[]).map<PaletteItem>((theme) => ({
      id: `theme:${theme}`,
      scope: "theme" as const,
      icon: theme === "dark" ? "moon" : "sun",
      title: `Theme: ${theme === "system" ? "System" : theme === "dark" ? "GitHub Dark" : "GitHub Light"}`,
      meta: "Theme",
      run: () => preferences.update({ theme }),
    })),
    ...connections.state.connections.map<PaletteItem>((connection) => ({
      id: `connection:${connection.config.id}`,
      scope: "connection" as const,
      icon: "database",
      title: `Switch connection: ${connection.config.name}`,
      meta: `${connection.config.host}/${connection.config.database}`,
      run: async () => {
        await connections.connect(connection.config);
        if (connections.find(connection.config.id)?.status === "connected") {
          explorer.select(connection.config.id);
        }
      },
    })),
  ]);

  const filtered = createMemo(() => {
    const needle = query().trim().toLowerCase();
    return items().filter((item) =>
      (scope() === "all" || item.scope === scope()) &&
      (!needle || `${item.title} ${item.meta}`.toLowerCase().includes(needle)),
    );
  });

  createEffect(() => {
    if (!props.open) return;
    setQuery("");
    setScope("all");
    setActive(0);
    queueMicrotask(() => input?.focus());
  });

  function move(next: number) {
    setActive(next);
    queueMicrotask(() =>
      document.getElementById(`palette-option-${next}`)?.scrollIntoView({ block: "nearest" }),
    );
  }

  async function execute(item: PaletteItem | undefined) {
    if (!item || item.disabled) return;
    props.onClose();
    await item.run();
  }

  function onKeyDown(event: KeyboardEvent) {
    const list = filtered();
    if (event.key === "ArrowDown" || (event.ctrlKey && event.key.toLowerCase() === "j")) {
      event.preventDefault();
      if (list.length) move((active() + 1) % list.length);
    } else if (event.key === "ArrowUp" || (event.ctrlKey && event.key.toLowerCase() === "k")) {
      event.preventDefault();
      if (list.length) move((active() - 1 + list.length) % list.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      void execute(list[active()]);
    } else if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const index = SCOPES.findIndex((item) => item.id === scope());
      const next = SCOPES[(index + (event.shiftKey ? -1 : 1) + SCOPES.length) % SCOPES.length];
      setScope(next.id);
      setActive(0);
      input.focus();
    }
  }

  return (
    <Modal
      open={props.open}
      title="Command Palette"
      hideTitle
      onClose={props.onClose}
      hideClose
      width={672}
      class="command-palette"
    >
      <div class="palette-search">
        <Icon name="search" size={18} />
        <input
          ref={input}
          value={query()}
          onInput={(event) => { setQuery(event.currentTarget.value); setActive(0); }}
          onKeyDown={onKeyDown}
          placeholder="Jump to table, run action, or switch theme..."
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
      <div class="palette-scopes" aria-label="Command scopes">
        <For each={SCOPES}>
          {(item) => (
            <button
              type="button"
              classList={{ active: scope() === item.id }}
              aria-pressed={scope() === item.id}
              onClick={() => { setScope(item.id); setActive(0); input.focus(); }}
            >
              {item.label}
            </button>
          )}
        </For>
      </div>
      <div id="palette-results" class="palette-results" role="listbox" aria-label="Command palette results">
        <Show when={filtered().length} fallback={<div class="palette-empty">No matching commands</div>}>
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
        <span>{filtered().length} {filtered().length === 1 ? "command" : "commands"}</span>
        <div>
          <span><Kbd keys="↑↓" size="sm" /> navigate</span>
          <span><Kbd keys="Enter" size="sm" /> run</span>
          <span><Kbd keys="Tab" size="sm" /> scope</span>
        </div>
      </footer>
    </Modal>
  );
}
