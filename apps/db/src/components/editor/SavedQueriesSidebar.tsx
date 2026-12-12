import { createEffect, createSignal, For, on, Show, type JSX } from "solid-js";
import { ConfirmModal, FilterInput, Icon, IconButton, SectionHeader } from "@quak/ui";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useHistory, type QueryHistoryEntry } from "../../stores/history";
import { useQueries, type SavedQuery } from "../../stores/queries";
import { useWorkspace } from "../../stores/workspace";
import { useKeybinds } from "../../lib/keybinds/manager";
import { createDbDeepLink } from "../../lib/deepLinks";
import { useRegisterCommands } from "../../lib/commands/registry";
import { QueryNameModal } from "./QueryNameModal";
import "./SavedQueriesSidebar.css";

type SidebarMode = "saved" | "history";
interface SidebarItem {
  id: string;
  name: string;
  sql: string;
  durationMs?: number;
  error?: string;
  unavailable?: boolean;
  saved?: SavedQuery;
  history?: QueryHistoryEntry;
}

/** SQL sidebar with saved queries, execution history, and schema reference. */
export function SavedQueriesSidebar() {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const queries = useQueries();
  const history = useHistory();
  const connections = useConnections();
  const explorer = useExplorer();
  const [mode, setMode] = createSignal<SidebarMode>("saved");
  const [filter, setFilter] = createSignal("");
  const [deleting, setDeleting] = createSignal<SavedQuery | null>(null);
  const [renaming, setRenaming] = createSignal<SavedQuery | null>(null);
  let filterEl: HTMLInputElement | undefined;
  let root: HTMLDivElement | undefined;

  const activeQueryId = () => mode() === "saved" ? ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId)?.query?.savedId : undefined;
  const connectionId = () => explorer.state.selection.connId ?? "";
  const visibleItems = (): SidebarItem[] => {
    const needle = filter().toLowerCase();
    if (mode() === "history") {
      return history.forConnection(connectionId())
        .filter((entry) => entry.sql.toLowerCase().includes(needle))
        .map((entry) => ({
          id: entry.id,
          name: entry.sql.replace(/\s+/g, " ").trim(),
          sql: entry.sql,
          durationMs: entry.durationMs,
          error: entry.error,
          history: entry,
        }));
    }
    return [...savedItems("connection"), ...savedItems("global"), ...orphanedItems()];
  };
  const savedItems = (kind: "connection" | "global"): SidebarItem[] => {
    const needle = filter().toLowerCase();
    return queries.saved.filter((query) =>
      query.name.toLowerCase().includes(needle) &&
      (kind === "global" ? query.scope.kind === "global" : query.scope.kind === "connection" && query.scope.connectionId === connectionId()),
    ).map((query) => ({
      id: query.id, name: query.name, sql: query.sql, durationMs: query.durationMs, saved: query,
    }));
  };
  const orphanedItems = (): SidebarItem[] => {
    const needle = filter().toLowerCase();
    return queries.saved.filter((query) =>
      query.name.toLowerCase().includes(needle) && query.scope.kind === "connection" && !connections.find(query.scope.connectionId),
    ).map((query) => ({ id: query.id, name: query.name, sql: query.sql, saved: query, unavailable: true }));
  };
  const connection = () => connections.find(connectionId());
  const visibleTables = () => {
    const needle = filter().toLowerCase();
    return (connection()?.tables ?? []).filter((table) => table.name.toLowerCase().includes(needle));
  };

  const focusedItemId = () =>
    (document.activeElement as HTMLElement | null)
      ?.closest<HTMLElement>("[data-query-id]")?.dataset.queryId;
  const focusItem = (id: string) => {
    root?.querySelector<HTMLElement>(`[data-query-id="${CSS.escape(id)}"] .saved-query-item`)?.focus();
  };
  const focusItemAt = (index: number) => {
    const list = visibleItems();
    const item = list[Math.min(Math.max(index, 0), list.length - 1)];
    if (item) focusItem(item.id);
    else filterEl?.focus();
  };
  const moveItem = (delta: number, fromId = focusedItemId() ?? activeQueryId()) => {
    const list = visibleItems();
    const index = list.findIndex((item) => item.id === fromId);
    focusItemAt(index + delta);
  };
  const focusedItem = () => visibleItems().find((item) => item.id === focusedItemId()) ?? visibleItems()[0];

  function removeItem(item = focusedItem()) {
    if (!item) return;
    if (item.saved) setDeleting(item.saved);
    else if (item.history) {
      const index = visibleItems().findIndex((entry) => entry.id === item.id);
      history.remove(item.id);
      queueMicrotask(() => focusItemAt(index));
      ws.setStatus({ feedback: "Deleted history entry" });
    }
  }

  function renameItem(item = focusedItem()) {
    if (item?.saved) setRenaming(item.saved);
  }

  function switchMode(next: SidebarMode) {
    setMode(next);
    queueMicrotask(() => focusItemAt(0));
  }

  function moveScope(item = focusedItem()) {
    if (!item?.saved) return;
    const index = visibleItems().findIndex((entry) => entry.id === item.id);
    if (item.saved.scope.kind === "connection") {
      queries.setScope(item.id, { kind: "global" });
      ws.setStatus({ feedback: `${item.name} is now global` });
    } else if (connectionId()) {
      queries.setScope(item.id, { kind: "connection", connectionId: connectionId() });
      ws.setStatus({ feedback: `${item.name} moved to this connection` });
    }
    queueMicrotask(() => focusItemAt(index));
  }

  async function copyDeepLink(item = focusedItem()) {
    if (!item?.saved || item.unavailable) return;
    const targetConnectionId = item.saved.scope.kind === "connection" ? item.saved.scope.connectionId : connectionId();
    if (!targetConnectionId) return;
    await navigator.clipboard.writeText(createDbDeepLink({ connectionId: targetConnectionId, savedQueryId: item.id }));
    ws.setStatus({ feedback: `Deep link copied: ${item.name}` });
  }

  function openItem(item: SidebarItem) {
    if (item.unavailable) {
      ws.setStatus({ feedback: "Connection unavailable. Recreate it or move the query to global." });
      return;
    }
    if (item.saved) {
      ws.openTab("editor", item.name, undefined, { sql: item.sql, connId: connectionId(), savedId: item.id });
    } else {
      const time = item.history ? new Date(item.history.executedAt).toLocaleTimeString() : "query";
      ws.openTab("editor", `History · ${time}`, undefined, { sql: item.sql, connId: connectionId() });
    }
  }

  useRegisterCommands(
    { id: "saved-query.copy-link", title: "Copy saved-query deep link", group: "Saved queries", keys: "yl", scope: "sidebar", hint: true, run: () => void copyDeepLink() },
    { id: "saved-query.next", title: "Next query or history entry", group: "Saved queries", keys: "j", scope: "sidebar", hint: true, hintLabel: "jk", run: () => moveItem(1) },
    { id: "saved-query.prev", title: "Previous query or history entry", group: "Saved queries", keys: "k", scope: "sidebar", run: () => moveItem(-1) },
    { id: "saved-query.delete", title: "Delete query or history entry", group: "Saved queries", keys: "d", scope: "sidebar", hint: true, run: () => removeItem() },
    { id: "saved-query.rename", title: "Rename saved query", group: "Saved queries", keys: "c", scope: "sidebar", hint: true, run: () => renameItem() },
    { id: "saved-query.scope", title: "Move query between this connection and global", group: "Saved queries", keys: "m", scope: "sidebar", hint: true, run: () => moveScope() },
    { id: "saved-query.saved", title: "Show saved queries", group: "Saved queries", keys: "1", scope: "sidebar", run: () => switchMode("saved") },
    { id: "saved-query.history", title: "Show query history", group: "Saved queries", keys: "2", scope: "sidebar", hint: true, run: () => switchMode("history") },
  );

  createEffect(on(() => ws.state.focusRequest.id, () => {
    if (ws.state.focusRequest.section !== "sidebar") return;
    queueMicrotask(() => {
      const active = activeQueryId();
      if (active && visibleItems().some((item) => item.id === active)) focusItem(active);
      else focusItemAt(0);
    });
  }, { defer: true }));

  function itemKeyDown(event: KeyboardEvent, item: SidebarItem) {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault(); event.stopPropagation(); removeItem(item);
    } else if (event.key === "F2") {
      event.preventDefault(); event.stopPropagation(); renameItem(item);
    } else if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      const key = event.key;
      if (key === "j" || key === "k") {
        event.preventDefault(); event.stopPropagation(); moveItem(key === "j" ? 1 : -1, item.id);
      } else if (key === "d") {
        event.preventDefault(); event.stopPropagation(); removeItem(item);
      } else if (key === "c") {
        event.preventDefault(); event.stopPropagation(); renameItem(item);
      } else if (key === "m") {
        event.preventDefault(); event.stopPropagation(); moveScope(item);
      } else if (key === "1" || key === "2") {
        event.preventDefault(); event.stopPropagation(); switchMode(key === "1" ? "saved" : "history");
      }
    }
  }

  function renderList(items: SidebarItem[] = visibleItems()): JSX.Element {
    return (
      <ul class="saved-query-list" aria-label={mode() === "saved" ? "Saved SQL queries" : "Query history"}>
        <For each={items}>
          {(item) => (
            <li class="saved-query-row" data-query-id={item.id}>
              <button
                class="saved-query-item"
                classList={{ "saved-query-active": activeQueryId() === item.id, "saved-query-error": Boolean(item.error || item.unavailable) }}
                title={item.unavailable ? `Connection unavailable · ${item.sql}` : item.sql}
                aria-disabled={item.unavailable}
                onClick={() => openItem(item)}
                onKeyDown={(event) => itemKeyDown(event, item)}
              >
                <Icon name={item.history ? "play" : "code"} size={14} />
                <span>{item.name}</span>
                <small>{item.error ? "error" : item.unavailable ? "connection unavailable" : item.durationMs !== undefined ? `${item.durationMs.toFixed(1)}ms` : ""}</small>
              </button>
              <Show when={item.saved}>
                <IconButton class="saved-query-action saved-query-rename" icon="pencil" size="sm" label={`Rename ${item.name}`} onClick={() => renameItem(item)} />
              </Show>
              <IconButton class="saved-query-action saved-query-delete" icon="trash" size="sm" label={`Delete ${item.name}`} onClick={() => removeItem(item)} />
            </li>
          )}
        </For>
      </ul>
    );
  }

  return (
    <div ref={(element) => { root = element; }} class="saved-queries-sidebar" onFocusIn={() => keys.setScope("sidebar")}>
      <div class="saved-queries-filter">
        <FilterInput
          ref={(element) => { filterEl = element; }}
          value={filter()}
          placeholder={mode() === "saved" ? "Filter queries…" : "Filter history…"}
          onInput={setFilter}
          onEscape={() => filterEl?.blur()}
          onKeyDown={(event) => { if (event.key !== "/") event.stopPropagation(); }}
        />
      </div>
      <div class="saved-query-modes" role="tablist" aria-label="SQL sidebar">
        <button role="tab" aria-selected={mode() === "saved"} onClick={() => switchMode("saved")}>Saved <kbd>1</kbd></button>
        <button role="tab" aria-selected={mode() === "history"} onClick={() => switchMode("history")}>History <kbd>2</kbd></button>
      </div>

      <div class="saved-queries-scroll">
        <Show when={mode() === "saved"} fallback={
          <>
            <SectionHeader title="Query history" meta={history.forConnection(connectionId()).length} />
            <Show when={history.forConnection(connectionId()).length} fallback={<p class="saved-queries-empty">Run a query to record its history.</p>}>
              {renderList()}
            </Show>
          </>
        }>
          <Show when={savedItems("connection").length}>
            <SectionHeader title="This connection" meta={savedItems("connection").length} />
            {renderList(savedItems("connection"))}
          </Show>
          <Show when={savedItems("global").length}>
            <SectionHeader title="Global" meta={savedItems("global").length} />
            {renderList(savedItems("global"))}
          </Show>
          <Show when={orphanedItems().length}>
            <SectionHeader title="Connection unavailable" meta={orphanedItems().length} />
            {renderList(orphanedItems())}
          </Show>
          <Show when={!visibleItems().length}>
            <SectionHeader title="Saved queries" meta={0} />
            <p class="saved-queries-empty">Press <kbd>⌘S</kbd> in the editor to save a query.</p>
          </Show>
          <SectionHeader title={`Schema • ${connection()?.tables?.[0]?.schema ?? "public"}`} meta={visibleTables().length} />
          <ul class="saved-query-schema">
            <For each={visibleTables()}>
              {(table) => <li title={`${table.schema}.${table.name}`}><span>{table.name}</span><span>{table.columnCount} cols</span></li>}
            </For>
          </ul>
        </Show>
      </div>
      <QueryNameModal
        open={Boolean(renaming())}
        title="Rename query"
        initialName={renaming()?.name ?? "query"}
        confirmLabel="Rename"
        onClose={() => { const id = renaming()?.id; setRenaming(null); if (id) queueMicrotask(() => focusItem(id)); }}
        onSubmit={(name) => {
          const query = renaming();
          if (!query) return;
          queries.rename(query.id, name);
          const saved = queries.saved.find((item) => item.id === query.id);
          if (saved) ws.renameSavedQuery(saved.id, saved.name);
          ws.setStatus({ feedback: `Renamed ${query.name} to ${saved?.name ?? name}` });
          setRenaming(null);
          queueMicrotask(() => focusItem(query.id));
        }}
      />
      <ConfirmModal
        open={Boolean(deleting())}
        title="Delete saved query"
        message={`Delete ${deleting()?.name ?? "this query"}? Open tabs keep their SQL.`}
        confirmLabel="Delete"
        danger
        onClose={() => { const id = deleting()?.id; setDeleting(null); if (id) queueMicrotask(() => focusItem(id)); }}
        onConfirm={() => {
          const query = deleting();
          const index = query ? visibleItems().findIndex((item) => item.id === query.id) : 0;
          if (query) queries.remove(query.id);
          setDeleting(null);
          queueMicrotask(() => focusItemAt(index));
          ws.setStatus({ feedback: `Deleted ${query?.name ?? "query"}` });
        }}
      />
    </div>
  );
}
