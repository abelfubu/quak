import { createEffect, createSignal, For, on, Show } from "solid-js";
import { ConfirmModal, FilterInput, Icon, IconButton, SectionHeader } from "../ui";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useQueries, type SavedQuery } from "../../stores/queries";
import { useWorkspace } from "../../stores/workspace";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useRegisterCommands } from "../../lib/commands/registry";
import { QueryNameModal } from "./QueryNameModal";
import "./SavedQueriesSidebar.css";

/** SQL-editor sidebar: saved SQL and a compact schema reference. */
export function SavedQueriesSidebar() {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const queries = useQueries();
  const connections = useConnections();
  const explorer = useExplorer();
  const [filter, setFilter] = createSignal("");
  const [deleting, setDeleting] = createSignal<SavedQuery | null>(null);
  const [renaming, setRenaming] = createSignal<SavedQuery | null>(null);
  let filterEl: HTMLInputElement | undefined;
  let root: HTMLDivElement | undefined;

  const activeQueryId = () => ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId)?.query?.savedId;
  const visibleQueries = () => {
    const needle = filter().toLowerCase();
    return queries.saved.filter((query) => query.name.toLowerCase().includes(needle));
  };
  const connection = () => connections.find(explorer.state.selection.connId ?? "");
  const visibleTables = () => {
    const needle = filter().toLowerCase();
    return (connection()?.tables ?? []).filter((table) => table.name.toLowerCase().includes(needle));
  };

  const focusedQueryId = () =>
    (document.activeElement as HTMLElement | null)
      ?.closest<HTMLElement>("[data-query-id]")?.dataset.queryId;
  const focusQuery = (id: string) => {
    root?.querySelector<HTMLElement>(`[data-query-id="${CSS.escape(id)}"] .saved-query-item`)?.focus();
  };
  const focusQueryAt = (index: number) => {
    const list = visibleQueries();
    const query = list[Math.min(Math.max(index, 0), list.length - 1)];
    if (query) focusQuery(query.id);
    else filterEl?.focus();
  };
  const moveQuery = (delta: number, fromId = focusedQueryId() ?? activeQueryId()) => {
    const list = visibleQueries();
    const index = list.findIndex((query) => query.id === fromId);
    focusQueryAt(index + delta);
  };
  const focusedQuery = () =>
    visibleQueries().find((query) => query.id === focusedQueryId()) ?? visibleQueries()[0];

  useRegisterCommands(
    { id: "saved-query.next", title: "Next query", group: "Saved queries", keys: "j", scope: "sidebar", hint: true, hintLabel: "jk", run: () => moveQuery(1) },
    { id: "saved-query.prev", title: "Previous query", group: "Saved queries", keys: "k", scope: "sidebar", run: () => moveQuery(-1) },
    { id: "saved-query.delete", title: "Delete query", group: "Saved queries", keys: "d", scope: "sidebar", hint: true, run: () => { const query = focusedQuery(); if (query) setDeleting(query); } },
    { id: "saved-query.rename", title: "Rename query", group: "Saved queries", keys: "c", scope: "sidebar", hint: true, run: () => { const query = focusedQuery(); if (query) setRenaming(query); } },
  );

  createEffect(
    on(
      () => ws.state.focusRequest.id,
      () => {
        if (ws.state.focusRequest.section !== "sidebar") return;
        queueMicrotask(() => {
          const active = activeQueryId();
          if (active && visibleQueries().some((query) => query.id === active)) focusQuery(active);
          else focusQueryAt(0);
        });
      },
      { defer: true },
    ),
  );

  return (
    <div ref={(element) => { root = element; }} class="saved-queries-sidebar" onFocusIn={() => keys.setScope("sidebar")}>
      <div class="saved-queries-filter">
        <FilterInput
          ref={(element) => { filterEl = element; }}
          value={filter()}
          placeholder="Filter queries…"
          onInput={setFilter}
          onEscape={() => filterEl?.blur()}
          onKeyDown={(event) => {
            if (event.key === "/") return;
            event.stopPropagation();
          }}
        />
      </div>

      <div class="saved-queries-scroll">
        <SectionHeader title="Saved queries" meta={queries.saved.length} />
        <Show
          when={queries.saved.length}
          fallback={<p class="saved-queries-empty">Press <kbd>⌘S</kbd> in the editor to save a query.</p>}
        >
          <ul class="saved-query-list" aria-label="Saved SQL queries">
            <For each={visibleQueries()}>
              {(query) => (
                <li class="saved-query-row" data-query-id={query.id}>
                  <button
                    class="saved-query-item"
                    classList={{ "saved-query-active": activeQueryId() === query.id }}
                    onClick={() =>
                      ws.openTab("editor", query.name, undefined, {
                        sql: query.sql,
                        connId: explorer.state.selection.connId ?? "",
                        savedId: query.id,
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Delete" || event.key === "Backspace") {
                        event.preventDefault();
                        event.stopPropagation();
                        setDeleting(query);
                      } else if (event.key === "F2") {
                        event.preventDefault();
                        event.stopPropagation();
                        setRenaming(query);
                      } else if (!event.metaKey && !event.ctrlKey && !event.altKey) {
                        if (event.key === "j" || event.key === "k") {
                          event.preventDefault();
                          event.stopPropagation();
                          moveQuery(event.key === "j" ? 1 : -1, query.id);
                        } else if (event.key === "d") {
                          event.preventDefault();
                          event.stopPropagation();
                          setDeleting(query);
                        } else if (event.key === "c") {
                          event.preventDefault();
                          event.stopPropagation();
                          setRenaming(query);
                        }
                      }
                    }}
                  >
                    <Icon name="code" size={14} />
                    <span>{query.name}</span>
                    <Show when={query.durationMs !== undefined}>
                      <small>{query.durationMs?.toFixed(1)}ms</small>
                    </Show>
                  </button>
                  <IconButton
                    class="saved-query-action saved-query-rename"
                    icon="pencil"
                    size="sm"
                    label={`Rename ${query.name}`}
                    onClick={() => setRenaming(query)}
                  />
                  <IconButton
                    class="saved-query-action saved-query-delete"
                    icon="trash"
                    size="sm"
                    label={`Delete ${query.name}`}
                    onClick={() => setDeleting(query)}
                  />
                </li>
              )}
            </For>
          </ul>
        </Show>

        <SectionHeader
          title={`Schema • ${connection()?.tables?.[0]?.schema ?? "public"}`}
          meta={visibleTables().length}
        />
        <ul class="saved-query-schema">
          <For each={visibleTables()}>
            {(table) => (
              <li title={`${table.schema}.${table.name}`}>
                <span>{table.name}</span>
                <span>{table.columnCount} cols</span>
              </li>
            )}
          </For>
        </ul>
      </div>
      <QueryNameModal
        open={Boolean(renaming())}
        title="Rename query"
        initialName={renaming()?.name ?? "query"}
        confirmLabel="Rename"
        onClose={() => {
          const id = renaming()?.id;
          setRenaming(null);
          if (id) queueMicrotask(() => focusQuery(id));
        }}
        onSubmit={(name) => {
          const query = renaming();
          if (!query) return;
          queries.rename(query.id, name);
          const saved = queries.saved.find((item) => item.id === query.id);
          if (saved) ws.renameSavedQuery(saved.id, saved.name);
          ws.setStatus({ feedback: `Renamed ${query.name} to ${saved?.name ?? name}` });
          setRenaming(null);
          queueMicrotask(() => focusQuery(query.id));
        }}
      />
      <ConfirmModal
        open={Boolean(deleting())}
        title="Delete saved query"
        message={`Delete ${deleting()?.name ?? "this query"}? Open tabs keep their SQL.`}
        confirmLabel="Delete"
        danger
        onClose={() => {
          const id = deleting()?.id;
          setDeleting(null);
          if (id) queueMicrotask(() => focusQuery(id));
        }}
        onConfirm={() => {
          const query = deleting();
          const index = query ? visibleQueries().findIndex((item) => item.id === query.id) : 0;
          if (query) queries.remove(query.id);
          setDeleting(null);
          queueMicrotask(() => focusQueryAt(index));
          ws.setStatus({ feedback: `Deleted ${query?.name ?? "query"}` });
        }}
      />
    </div>
  );
}
