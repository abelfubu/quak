import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import {
  FilterInput,
  IconButton,
  Menu,
  SectionHeader,
  Tree,
  type MenuEntry,
  type TreeNode,
} from "@quak/ui";
import { formatRows } from "../../lib/format";
import { getDialect } from "../../lib/dialect";
import { toast } from "../../lib/toast";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useConnections, type TableInfo } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useWorkspace } from "../../stores/workspace";
import { useKeybinds } from "../../lib/keybinds/manager";
import "./SidebarExplorer.css";

/**
 * Sidebar, explorer view (design: table_list_sidebar). Shows ONLY the tables
 * of the selected connection: header with connection name, filter input,
 * "SCHEMA: PUBLIC" label, flat table list. `h`/Esc goes back to the
 * connections list, `/` focuses the filter, `r` refreshes.
 */
export function SidebarExplorer() {
  const conns = useConnections();
  const explorer = useExplorer();
  const ws = useWorkspace();
  const keys = useKeybinds();
  const [filter, setFilter] = createSignal("");
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [menu, setMenu] = createSignal<{ x: number; y: number; table: TableInfo } | null>(null);
  let filterEl: HTMLInputElement | undefined;
  let treeEl: HTMLDivElement | undefined;
  let focusedConn: string | null = null;

  const connId = () => explorer.state.selection.connId;
  const conn = createMemo(() =>
    conns.state.connections.find((c) => c.config.id === connId()),
  );
  const schemaName = () => {
    const connection = conn();
    if (connection && !getDialect(connection.config.engine).supportsSchemas) return connection.config.database;
    const c = connId();
    const list = c ? (explorer.state.schemas[c] ?? []) : [];
    return (list.find((s) => s.name === "public") ?? list[0])?.name ?? "public";
  };

  // Load tables once schemas are known.
  createEffect(() => {
    const c = connId();
    if (!c || !explorer.state.schemas[c]) return;
    void explorer.loadTables(c, schemaName());
  });

  const loading = () => {
    const c = connId();
    return !!c && (!!explorer.state.loading[c] || !!explorer.state.loading[`${c}:${schemaName()}`]);
  };

  const visible = createMemo<TableInfo[]>(() => {
    const c = connId();
    const tables = c ? (explorer.state.tables[`${c}:${schemaName()}`] ?? []) : [];
    const q = filter().trim().toLowerCase();
    return q ? tables.filter((t) => t.name.toLowerCase().includes(q)) : tables;
  });

  const nodes = createMemo<TreeNode[]>(() =>
    visible().map((t) => ({
      id: t.name,
      label: t.name,
      icon: t.kind === "table" ? "table" : "eye",
      depth: 0,
      hasChildren: false,
      expanded: false,
      meta: (t.rowEstimate ?? 0) > 0 ? formatRows(t.rowEstimate) : undefined,
    })),
  );

  const focusTree = (direction: 1 | -1) => {
    const tables = visible();
    if (!tables.length) return;
    const current = tables.findIndex((table) => table.name === selectedId());
    const index = current === -1
      ? (direction === 1 ? 0 : tables.length - 1)
      : Math.min(Math.max(current + direction, 0), tables.length - 1);
    setSelectedId(tables[index].name);
    treeEl?.querySelector<HTMLElement>(`[data-node="${CSS.escape(tables[index].name)}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const openTable = (node: TreeNode) => {
    const c = connId();
    if (!c) return;
    const table = visible().find((t) => t.name === node.id);
    if (!table) return;
    ws.openTab("table", `${schemaName()}.${table.name}`, {
      connId: c,
      schema: schemaName(),
      table: table.name,
    });
  };

  const back = () => explorer.select(null);
  const refresh = () => {
    const c = connId();
    if (!c) return;
    explorer.refreshConnection(c);
    toast.show("Explorer refreshed");
  };

  const menuItems = (table: TableInfo): MenuEntry[] => [
    {
      label: "View data",
      icon: "table",
      action: () => openTable({ id: table.name } as TreeNode),
    },
    {
      label: "Copy name",
      icon: "copy",
      action: () => {
        const text = `${schemaName()}.${table.name}`;
        void navigator.clipboard.writeText(text).then(() => toast.success(`Copied ${text}`));
      },
    },
    { type: "separator" },
    { label: "Refresh", icon: "refresh", keys: "r", action: refresh },
  ];

  // Entering an explorer leaves focus on the removed connection form.
  // Focus the table tree once its rows arrive so `/` is a sidebar command.
  createEffect(() => {
    const id = connId();
    if (!id || focusedConn === id || loading() || nodes().length === 0) return;
    focusedConn = id;
    queueMicrotask(() => treeEl?.focus());
  });

  // Shared focus command → the table tree (filter when no tree exists).
  createEffect(
    on(
      () => ws.state.focusRequest.id,
      () => {
        if (ws.state.focusRequest.section === "sidebar") (treeEl ?? filterEl)?.focus();
      },
      { defer: true },
    ),
  );

  useRegisterCommands(
    {
      id: "explorer.back",
      title: "Back to connections",
      group: "Explorer",
      keys: "escape",
      scope: "sidebar",
      run: back,
    },
    {
      id: "explorer.refresh",
      title: "Refresh explorer",
      group: "Explorer",
      keys: "r",
      scope: "sidebar",
      hint: true,
      run: refresh,
    },
    {
      id: "explorer.filter",
      title: "Filter tables",
      group: "Explorer",
      keys: "/",
      scope: "sidebar",
      hint: true,
      run: () => filterEl?.focus(),
    },
  );

  return (
    <div class="sexplorer" onFocusIn={() => keys.setScope("sidebar")}>
      <header class="sexplorer-header">
        <span class="sexplorer-title">Explorer</span>
        <Show when={conn()}>
          {(c) => <span class="sexplorer-conn mono">{c().config.name}</span>}
        </Show>
      </header>

      <FilterInput
        class="sexplorer-filter"
        ref={(el) => (filterEl = el)}
        placeholder="Filter tables..."
        kbd="/"
        value={filter()}
        onInput={(value) => {
          setFilter(value);
          setSelectedId(null);
        }}
        onSubmit={() => {
          const table = visible().find((item) => item.name === selectedId()) ?? visible()[0];
          if (table) openTable({ id: table.name } as TreeNode);
        }}
        onEscape={() => {
          setFilter("");
          filterEl?.blur();
          treeEl?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            focusTree(e.key === "ArrowDown" ? 1 : -1);
            return;
          }
          e.stopPropagation();
        }}
      />

      <SectionHeader
        class="sexplorer-schema"
        title={`SCHEMA: ${schemaName().toUpperCase()}`}
      >
        <IconButton
          icon="refresh"
          size="sm"
          label="Refresh explorer (r)"
          onClick={refresh}
        />
      </SectionHeader>

      <Show
        when={!conn()?.tablesError}
        fallback={<div class="sexplorer-status"><span class="sexplorer-status-text">{conn()?.tablesError}</span></div>}
      >
      <Show
        when={!loading()}
        fallback={
          <div class="sexplorer-status">
            <span class="sexplorer-status-text">Loading tables…</span>
          </div>
        }
      >
        <Show
          when={visible().length > 0}
          fallback={
            <div class="sexplorer-status">
              <span class="sexplorer-status-text">
                {filter() ? `No tables match "${filter()}"` : "No tables in this schema"}
              </span>
            </div>
          }
        >
          <Tree
            ref={(el) => (treeEl = el)}
            nodes={nodes()}
            selectedId={selectedId()}
            onSelect={(n) => setSelectedId(n.id)}
            onToggle={() => {}}
            onActivate={openTable}
            onBack={back}
            onContextMenu={(node, x, y) => {
              const table = visible().find((t) => t.name === node.id);
              if (table) setMenu({ x, y, table });
            }}
          />
        </Show>
      </Show>
      </Show>

      <Show when={menu()}>
        {(m) => (
          <Menu items={menuItems(m().table)} x={m().x} y={m().y} onClose={() => setMenu(null)} />
        )}
      </Show>
    </div>
  );
}
