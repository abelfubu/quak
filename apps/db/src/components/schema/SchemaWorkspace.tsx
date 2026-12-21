import { createEffect, createSignal, For, on, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { Badge, Button, EmptyState, Kbd, Tabs } from "@quak/ui";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { formatRows } from "../../lib/format";
import {
  constraintLabel,
  formatBytes,
  formatBytes as formatIndexBytes,
  indexColumns,
  indexesForColumn,
  type ColumnInfo,
  type ConstraintInfo,
  type IndexInfo,
  type TableSchema,
} from "../../lib/schema";
import { toast } from "../../lib/toast";
import { useConnections } from "../../stores/connections";
import { useWorkspace } from "../../stores/workspace";
import "./SchemaWorkspace.css";

type Section = "columns" | "indexes" | "constraints" | "ddl";

export interface SchemaWorkspaceProps {
  tabId: string;
  connId: string;
  schema: string;
  table: string;
}

/** Real PostgreSQL columns, indexes, constraints, and reconstructed DDL. */
export function SchemaWorkspace(props: SchemaWorkspaceProps) {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const connections = useConnections();
  const [data, setData] = createSignal<TableSchema>();
  const [section, setSection] = createSignal<Section>("columns");
  const [activeColumn, setActiveColumn] = createSignal(0);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);
  let root: HTMLElement | undefined;
  let request = 0;

  const tableMeta = () => connections.state.connections
    .find((connection) => connection.config.id === props.connId)?.tables
    ?.find((table) => table.schema === props.schema && table.name === props.table);

  function selectColumn(index: number, revealInspector = false) {
    const columns = data()?.columns ?? [];
    if (!columns.length) return;
    const next = Math.max(0, Math.min(columns.length - 1, index));
    setActiveColumn(next);
    const schema = data();
    const column = columns[next];
    if (schema && column) ws.selectColumn({ column, indexes: indexesForColumn(schema, column) });
    if (revealInspector) ws.setInspectorTab("column");
    ws.setStatus({
      position: `Column ${next + 1}/${columns.length} • ${props.schema}.${props.table}`,
    });
  }

  async function load() {
    const current = ++request;
    setLoading(true);
    setError(null);
    const args = { id: props.connId, schema: props.schema, table: props.table };
    try {
      const [columns, indexes, constraints, ddl] = await Promise.all([
        invoke<ColumnInfo[]>("list_columns", args),
        invoke<IndexInfo[]>("list_indexes", args),
        invoke<ConstraintInfo[]>("list_constraints", args),
        invoke<string>("get_ddl", args),
      ]);
      if (current !== request) return;
      setData({ columns, indexes, constraints, ddl });
      selectColumn(0);
    } catch (err) {
      if (current !== request) return;
      setData(undefined);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (current === request) {
        setLoading(false);
        queueMicrotask(() => root?.focus());
      }
    }
  }

  function switchSection(next: Section) {
    setSection(next);
    ws.setStatus({ feedback: `Viewing ${next}` });
  }

  async function copyDdl() {
    const ddl = data()?.ddl;
    if (!ddl) return;
    try {
      await navigator.clipboard.writeText(ddl);
      toast.success("Copied CREATE TABLE DDL");
      ws.setStatus({ feedback: "Copied CREATE TABLE DDL" });
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  function toggleInspector() {
    if (!ws.state.inspectorVisible) ws.setInspectorTab("column");
    else ws.toggleInspector();
  }

  createEffect(on(
    () => [props.tabId, props.connId, props.schema, props.table] as const,
    () => {
      setData(undefined);
      setSection("columns");
      void load();
    },
  ));

  createEffect(on(
    () => ws.state.activeTabId,
    (tabId) => {
      if (tabId === props.tabId && data() && !ws.state.selectedColumn) selectColumn(activeColumn());
    },
    { defer: true },
  ));

  createEffect(on(
    () => ws.state.activeTabId,
    (tabId) => {
      if (tabId === props.tabId) queueMicrotask(() => root?.focus());
    },
  ));

  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      if (ws.state.activeTabId === props.tabId && ws.state.focusRequest.section === "editor") root?.focus();
    },
  ));

  createEffect(on(
    () => [activeColumn(), section()] as const,
    ([index, currentSection]) => {
      if (currentSection !== "columns") return;
      queueMicrotask(() => root?.querySelector<HTMLElement>(`[data-column-index="${index}"]`)?.scrollIntoView?.({ block: "nearest" }));
    },
  ));

  useRegisterCommands(
    { id: "schema.next", title: "Next schema column", group: "Schema", keys: "j", scope: "schema", run: () => selectColumn(activeColumn() + 1) },
    { id: "schema.previous", title: "Previous schema column", group: "Schema", keys: "k", scope: "schema", run: () => selectColumn(activeColumn() - 1) },
    { id: "schema.first", title: "First schema column", group: "Schema", keys: "gg", scope: "schema", run: () => selectColumn(0) },
    { id: "schema.last", title: "Last schema column", group: "Schema", keys: "G", scope: "schema", run: () => selectColumn(Number.MAX_SAFE_INTEGER) },
    { id: "schema.columns", title: "Schema columns", group: "Schema", keys: "1", scope: "schema", run: () => switchSection("columns") },
    { id: "schema.indexes", title: "Table indexes", group: "Schema", keys: "2", scope: "schema", run: () => switchSection("indexes") },
    { id: "schema.constraints", title: "Table constraints", group: "Schema", keys: "3", scope: "schema", run: () => switchSection("constraints") },
    { id: "schema.ddl", title: "Table DDL", group: "Schema", keys: "4", scope: "schema", run: () => switchSection("ddl") },
    { id: "schema.copy-ddl", title: "Copy table DDL", group: "Schema", keys: "yd", scope: "schema", run: copyDdl },
    { id: "schema.inspector", title: "Toggle column inspector", group: "Schema", keys: "p", scope: "schema", run: toggleInspector },
    { id: "schema.refresh", title: "Refresh table schema", group: "Schema", keys: "r", scope: "schema", hint: false, run: load },
  );

  const tabs = () => [
    { id: "columns", label: "Columns", badge: data()?.columns.length ?? 0 },
    { id: "indexes", label: "Indexes", badge: data()?.indexes.length ?? 0 },
    { id: "constraints", label: "Constraints", badge: data()?.constraints.length ?? 0 },
    { id: "ddl", label: "DDL" },
  ];

  return (
    <section
      ref={root}
      class="schema-workspace"
      aria-label={`${props.schema}.${props.table} schema`}
      tabIndex={-1}
      onFocusIn={() => keys.setScope("schema")}
      onClick={(event) => event.stopPropagation()}
    >
      <div class="schema-toolbar">
        <Tabs
          label="Schema sections"
          size="sm"
          tabs={tabs()}
          active={section()}
          onChange={(id) => switchSection(id as Section)}
        />
        <div class="schema-actions">
          <Button variant="secondary" size="sm" icon="copy" onClick={copyDdl} disabled={!data()}>
            Copy DDL <Kbd keys="yd" />
          </Button>
          <Button variant="secondary" size="sm" onClick={toggleInspector} aria-pressed={ws.state.inspectorVisible}>
            Inspector <Kbd keys="p" />
          </Button>
        </div>
      </div>

      <div class="schema-meta mono">
        <span>{props.schema}.{props.table}</span>
        <span>{formatRows(tableMeta()?.rowEstimate)} rows • {formatBytes(tableMeta()?.totalBytes ?? 0)}</span>
      </div>

      <Show
        when={data()}
        fallback={
          <EmptyState
            icon="columns"
            title={loading() ? "Loading schema…" : "Schema unavailable"}
            description={loading() ? `Reading ${props.schema}.${props.table}` : (error() ?? "Unable to load schema")}
          >
            {!loading() && <Button variant="secondary" size="sm" onClick={load}>Retry</Button>}
          </EmptyState>
        }
      >
        {(schema) => (
          <div class="schema-section">
            <Show when={section() === "columns"}>
              <table class="schema-table" aria-label="Schema columns">
                <thead><tr><th>#</th><th>Column</th><th>Type</th><th>Nullable</th><th>Default</th><th>Key</th></tr></thead>
                <tbody>
                  <For each={schema().columns}>
                    {(column, index) => (
                      <tr
                        class={index() === activeColumn() ? "schema-row-active" : ""}
                        data-column-index={index()}
                        onClick={() => selectColumn(index(), true)}
                      >
                        <td class="schema-row-number">{index() + 1}</td>
                        <td class="schema-column-name">{column.name}</td>
                        <td class="schema-type">{column.dataType}</td>
                        <td>{column.nullable ? "YES" : "NO"}</td>
                        <td class="schema-default">{column.default ?? "—"}</td>
                        <td>
                          <Show when={column.isPk || column.isFk} fallback="—">
                            <Badge variant={column.isPk ? "primary" : "neutral"} mono>{column.isPk ? "PK" : "FK"}</Badge>
                          </Show>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>

            <Show when={section() === "indexes"}>
              <table class="schema-table" aria-label="Table indexes">
                <thead><tr><th>Index name</th><th>Method</th><th>Columns</th><th>Unique</th><th>Size</th></tr></thead>
                <tbody>
                  <For each={schema().indexes} fallback={<tr><td colSpan={5} class="schema-empty">No indexes</td></tr>}>
                    {(index) => <tr><td class="schema-column-name">{index.name}</td><td class="schema-type">{index.method}</td><td>{indexColumns(index.definition)}</td><td>{String(index.unique)}</td><td>{formatIndexBytes(index.sizeBytes)}</td></tr>}
                  </For>
                </tbody>
              </table>
            </Show>

            <Show when={section() === "constraints"}>
              <table class="schema-table" aria-label="Table constraints">
                <thead><tr><th>Name</th><th>Type</th><th>Definition</th></tr></thead>
                <tbody>
                  <For each={schema().constraints} fallback={<tr><td colSpan={3} class="schema-empty">No constraints</td></tr>}>
                    {(constraint) => <tr><td class="schema-column-name">{constraint.name}</td><td class="schema-type">{constraintLabel(constraint.kind)}</td><td>{constraint.definition}</td></tr>}
                  </For>
                </tbody>
              </table>
            </Show>

            <Show when={section() === "ddl"}>
              <pre class="schema-ddl" aria-label="Table DDL">{schema().ddl}</pre>
            </Show>
          </div>
        )}
      </Show>
    </section>
  );
}
