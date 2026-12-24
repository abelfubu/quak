import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { Badge, Button, EmptyState, Icon, Kbd } from "@quak/ui";
import { DataGrid } from "./DataGrid";
import { RowTypeModal } from "./RowTypeModal";
import {
  buildTableQuery,
  formatCell,
  rowToObject,
  rowToTsv,
  type CellValue,
  type ColumnInfo,
  type QueryResult,
} from "../../lib/sql";
import {
  applyPendingEdits,
  initialInsertValues,
  parseCellInput,
  sameCell,
} from "../../lib/edits";
import { toast } from "../../lib/toast";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useWorkspace } from "../../stores/workspace";
import { usePreferences } from "../../stores/preferences";
import { useConnections } from "../../stores/connections";
import { getDialect } from "../../lib/dialect";
import { columnCompletionItems, type SqlCompletionItem } from "../../lib/sqlCompletion";
import { SqlEditor, type SqlEditorHandle } from "../editor/SqlEditor";
import { useEdits } from "../../stores/edits";
import "./TableWorkspace.css";


export interface TableWorkspaceProps {
  tabId: string;
  connId: string;
  schema: string;
  table: string;
}

/** Active table workspace: bounded reads, SQL filter, and keyboard grid. */
export function TableWorkspace(props: TableWorkspaceProps) {
  const ws = useWorkspace();
  const preferences = usePreferences();
  const keys = useKeybinds();
  const edits = useEdits();
  const connections = useConnections();
  const dialect = () => getDialect(connections.find(props.connId)?.config.engine);
  const [result, setResult] = createSignal<QueryResult>();
  const [columnInfo, setColumnInfo] = createSignal<ColumnInfo[]>([]);
  const [filter, setFilter] = createSignal("");
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);
  const [activeRow, setActiveRow] = createSignal(0);
  const [activeCol, setActiveCol] = createSignal(0);
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [editOriginal, setEditOriginal] = createSignal<CellValue>(null);
  const [typeOpen, setTypeOpen] = createSignal(false);
  let gridEl: HTMLDivElement | undefined;
  let filterEditor: SqlEditorHandle | undefined;
  let filterFocusRequested = false;
  let request = 0;

  function focusFilter() {
    if (filterEditor) {
      filterFocusRequested = false;
      filterEditor.focus();
    } else filterFocusRequested = true;
  }

  async function filterCompletions(): Promise<SqlCompletionItem[]> {
    const columns = await columnCompletionItems(props.connId, props.schema, [props.table], dialect());
    const operators = ["AND", "OR", "NOT", "NULL", "IS NULL", "IS NOT NULL", "LIKE", "ILIKE", "IN", "BETWEEN", "ORDER BY", "ASC", "DESC"]
      .map((label) => ({ label, kind: "Keyword" as const }));
    return [...columns, ...operators];
  }

  const tableRef = () => ({ connId: props.connId, schema: props.schema, table: props.table });
  const tableEdits = createMemo(() => edits.forTable(tableRef()));
  const tableDeletions = createMemo(() => edits.deletionsForTable(tableRef()));
  const tableInsertions = createMemo(() => edits.insertionsForTable(tableRef()));
  const pendingCount = () => tableEdits().length + tableDeletions().length + tableInsertions().length;
  const tableEditable = createMemo(() => {
    const data = result();
    const connection = connections.state.connections.find((item) => item.config.id === props.connId);
    return Boolean(
      data &&
      !connection?.config.readOnly &&
      data.columns.filter((column) => column.isPk).length === 1,
    );
  });
  const canInsert = createMemo(() => Boolean(
    result() && !connections.state.connections.find((item) => item.config.id === props.connId)?.config.readOnly,
  ));
  const displayRows = createMemo(() => {
    const data = result();
    if (!data) return [];
    const existing = applyPendingEdits(data.rows, data.columns, tableEdits());
    return [...existing, ...tableInsertions().map((insert) => data.columns.map((column) =>
      insert.values.find((value) => value.column === column.name)?.value ?? null,
    ))];
  });
  const modifiedCells = createMemo(() => {
    const data = result();
    const modified = new Set<string>();
    if (!data) return modified;
    for (const edit of tableEdits()) {
      const pkIndex = data.columns.findIndex((column) => column.name === edit.pkColumn);
      const valueIndex = data.columns.findIndex((column) => column.name === edit.column);
      const rowIndex = data.rows.findIndex((row) => sameCell(row[pkIndex], edit.pkValue));
      if (rowIndex >= 0 && valueIndex >= 0) modified.add(`${rowIndex}:${valueIndex}`);
    }
    return modified;
  });
  const insertedRows = createMemo(() => {
    const count = result()?.rows.length ?? 0;
    return new Set(tableInsertions().map((_, index) => count + index));
  });
  const defaultCells = createMemo(() => {
    const data = result();
    const cells = new Set<string>();
    if (!data) return cells;
    tableInsertions().forEach((insert, rowIndex) => {
      data.columns.forEach((column, colIndex) => {
        if (!insert.values.some((value) => value.column === column.name)) cells.add(`${data.rows.length + rowIndex}:${colIndex}`);
      });
    });
    return cells;
  });
  const activeInsert = () => {
    const data = result();
    if (!data) return undefined;
    return tableInsertions()[activeRow() - data.rows.length];
  };
  const deletedRows = createMemo(() => {
    const data = result();
    const deleted = new Set<number>();
    if (!data) return deleted;
    for (const input of tableDeletions()) {
      const pkIndex = data.columns.findIndex((column) => column.name === input.pkColumn);
      const rowIndex = data.rows.findIndex((row) => sameCell(row[pkIndex], input.pkValue));
      if (rowIndex >= 0) deleted.add(rowIndex);
    }
    return deleted;
  });
  const activeValues = () => displayRows()[activeRow()];

  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      if (ws.state.activeTabId === props.tabId && ["editor", "results"].includes(ws.state.focusRequest.section)) {
        gridEl?.focus();
      }
    },
  ));

  async function load() {
    const current = ++request;
    setEditing(false);
    setLoading(true);
    setError(null);
    try {
      const [data, columnInfo] = await Promise.all([
        invoke<QueryResult>("run_query", {
          id: props.connId,
          sql: buildTableQuery(props.schema, props.table, filter(), dialect()),
          limit: preferences.state.rowLimit,
        }),
        invoke<ColumnInfo[]>("list_columns", {
          id: props.connId,
          schema: props.schema,
          table: props.table,
        }),
      ]);
      if (current !== request) return;
      const primaryKeys = new Map(columnInfo.map((column) => [column.name, column.isPk]));
      setColumnInfo(columnInfo);
      setResult({
        ...data,
        columns: data.columns.map((column) => ({
          ...column,
          isPk: primaryKeys.get(column.name) ?? false,
          isGenerated: columnInfo.find((info) => info.name === column.name)?.isGenerated ?? false,
        })),
      });
      setActiveRow(0);
      setActiveCol(0);
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement && active.closest(".table-where-field"))) gridEl?.focus();
      });
    } catch (err) {
      if (current !== request) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      if (result()) toast.error(message);
    } finally {
      if (current === request) setLoading(false);
    }
  }

  function move(rowDelta: number, colDelta: number) {
    const data = result();
    if (!data || displayRows().length === 0 || data.columns.length === 0) return;
    setActiveRow((row) => Math.max(0, Math.min(displayRows().length - 1, row + rowDelta)));
    setActiveCol((col) => Math.max(0, Math.min(data.columns.length - 1, col + colDelta)));
  }

  function jump(row: number) {
    const count = displayRows().length;
    if (count) setActiveRow(Math.max(0, Math.min(count - 1, row)));
  }

  function beginEdit() {
    if (deletedRows().has(activeRow())) {
      toast.error("Row is staged for deletion");
      return;
    }
    const data = result();
    const column = data?.columns[activeCol()];
    const row = activeValues();
    if (!data || !column || !row) return;
    const connection = connections.state.connections.find((item) => item.config.id === props.connId);
    if (connection?.config.readOnly) {
      toast.error("Connection is read-only");
      return;
    }
    const pendingInsert = activeInsert();
    if (pendingInsert) {
      if (column.isGenerated) {
        toast.error("Generated columns use database values");
        return;
      }
      const existing = pendingInsert.values.find((value) => value.column === column.name);
      setEditOriginal(existing?.value ?? null);
      setDraft(existing && existing.value !== null ? formatCell(existing.value) : "");
      setEditing(true);
      return;
    }
    const primaryKeys = data.columns.filter((candidate) => candidate.isPk);
    if (primaryKeys.length !== 1) {
      toast.error(primaryKeys.length ? "Composite primary keys are read-only" : "Editing requires a primary key");
      return;
    }
    const primaryKey = primaryKeys[0];
    if (primaryKey.name === column.name) {
      toast.error("Primary-key columns are read-only");
      return;
    }
    const pkIndex = data.columns.findIndex((candidate) => candidate.name === primaryKey.name);
    const existing = tableEdits().find(
      (edit) => edit.column === column.name && sameCell(edit.pkValue, row[pkIndex]),
    );
    const current = row[activeCol()] ?? null;
    setEditOriginal(existing ? existing.original : current);
    setDraft(existing ? formatCell(existing.value) : current === null ? "" : formatCell(current));
    setEditing(true);
  }

  function commitEdit() {
    const data = result();
    const column = data?.columns[activeCol()];
    const row = activeValues();
    if (!data || !column || !row) return;
    try {
      const value = parseCellInput(draft(), column.dataType);
      const pendingInsert = activeInsert();
      if (pendingInsert) {
        edits.stageInsertValue(pendingInsert.id, { column: column.name, dataType: column.dataType, value });
        setEditing(false);
        ws.setStatus({ feedback: `Updated new row ${column.name}` });
        queueMicrotask(() => gridEl?.focus());
        return;
      }
      const primaryKey = data.columns.find((candidate) => candidate.isPk);
      if (!primaryKey) return;
      const pkIndex = data.columns.findIndex((candidate) => candidate.name === primaryKey.name);
      edits.stage({
        connId: props.connId,
        schema: props.schema,
        table: props.table,
        pkColumn: primaryKey.name,
        pkValue: row[pkIndex] ?? null,
        column: column.name,
        dataType: column.dataType,
        original: editOriginal(),
        value,
      });
      setEditing(false);
      ws.setStatus({ feedback: `Updated ${column.name}` });
      queueMicrotask(() => gridEl?.focus());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  function cancelEdit() {
    setEditing(false);
    ws.setStatus({ feedback: "Edit cancelled" });
    queueMicrotask(() => gridEl?.focus());
  }

  function addRow(duplicate = false) {
    const data = result();
    if (!data) return;
    if (!canInsert()) {
      toast.error("Connection is read-only");
      return;
    }
    const source = duplicate ? activeValues() : undefined;
    if (duplicate && !source) return;
    const id = edits.stageInsert({
      connId: props.connId,
      schema: props.schema,
      table: props.table,
      values: initialInsertValues(columnInfo(), source),
    });
    setEditing(false);
    setActiveRow(data.rows.length + tableInsertions().findIndex((insert) => insert.id === id));
    const firstValue = columnInfo().find((column) => !column.isGenerated && column.default === null && (!duplicate || !column.isPk));
    setActiveCol(Math.max(0, data.columns.findIndex((column) => column.name === firstValue?.name)));
    ws.setStatus({ feedback: `${duplicate ? "Duplicated" : "New"} row staged · c to review` });
  }

  function stageDelete() {
    const pendingInsert = activeInsert();
    if (pendingInsert) {
      edits.discard(pendingInsert.id);
      setEditing(false);
      setActiveRow((row) => Math.max(0, row - 1));
      ws.setStatus({ feedback: "New row discarded" });
      return;
    }
    const data = result();
    const row = data?.rows[activeRow()];
    if (!data || !row) return;
    if (!tableEditable()) {
      const count = data.columns.filter((column) => column.isPk).length;
      toast.error(count === 1 ? "Connection is read-only" : "Row deletion requires one primary key");
      return;
    }
    const primaryKey = data.columns.find((column) => column.isPk)!;
    const pkIndex = data.columns.findIndex((column) => column.name === primaryKey.name);
    const input = {
      connId: props.connId,
      schema: props.schema,
      table: props.table,
      pkColumn: primaryKey.name,
      pkValue: row[pkIndex] ?? null,
    };
    if (tableDeletions().some((item) => sameCell(item.pkValue, input.pkValue))) {
      toast.show("Row deletion is already staged");
      return;
    }
    edits.stageDelete(input);
    setEditing(false);
    ws.setStatus({ feedback: `Delete staged for ${primaryKey.name} = ${formatCell(input.pkValue)} · c to review` });
  }

  function openReview() {
    if (!pendingCount()) {
      toast.show("No pending edits");
      return;
    }
    ws.openTab("edits", `${props.schema}.${props.table} • pending`, tableRef());
  }

  async function copyCell() {
    const row = activeValues();
    const data = result();
    if (!row || !data) return;
    try {
      await navigator.clipboard.writeText(formatCell(row[activeCol()] ?? null));
      toast.success(`Copied ${data.columns[activeCol()]?.name ?? "cell"}`);
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  async function copyRow() {
    const row = activeValues();
    if (!row) return;
    try {
      await navigator.clipboard.writeText(rowToTsv(row));
      toast.success("Copied row");
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  async function copyJson() {
    const data = result();
    const row = activeValues();
    if (!data || !row) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(rowToObject(data.columns, row), null, 2));
      toast.success("Copied row as JSON");
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  function openSchema() {
    ws.openTab("schema", `${props.schema}.${props.table} • schema`, tableRef());
    ws.setInspectorTab("column");
  }

  function preview() {
    if (ws.state.inspectorVisible && ws.state.inspectorTab === "row") {
      ws.toggleInspector();
      return;
    }
    ws.setInspectorTab("row");
    ws.requestFocus("inspector");
  }

  createEffect(
    on(
      () => [props.tabId, props.connId, props.schema, props.table, ws.state.tableRefreshRequest] as const,
      () => {
        setFilter("");
        setResult(undefined);
        void load();
      },
    ),
  );

  createEffect(() => {
    keys.setMode(editing() ? "insert" : "normal");
  });
  onCleanup(() => keys.setMode("normal"));

  // Inspector, tab dirty state, and status bar share the active grid state.
  createEffect(() => {
    const data = result();
    const row = displayRows()[activeRow()];
    ws.selectRow(data && row ? { columns: data.columns, values: row } : null);
    ws.markDirty(props.tabId, pendingCount() > 0);
    if (data) {
      ws.setStatus({
        feedback: `${data.rowCount} row${data.rowCount === 1 ? "" : "s"} · ${data.durationMs.toFixed(1)} ms${data.truncated ? ` · first ${preferences.state.rowLimit}` : ""}`,
        position: `${displayRows().length ? `Row ${activeRow() + 1}/${displayRows().length} · Col ${activeCol() + 1}/${data.columns.length}` : "No rows"}${pendingCount() ? ` · ${pendingCount()} pending` : ""}`,
      });
    }
  });

  useRegisterCommands(
    { id: "grid.left", title: "Move left", group: "Grid", keys: "h", scope: "grid", run: () => move(0, -1) },
    { id: "grid.right", title: "Move right", group: "Grid", keys: "l", scope: "grid", run: () => move(0, 1) },
    { id: "grid.down", title: "Next row", group: "Grid", keys: "j", scope: "grid", run: () => move(1, 0) },
    { id: "grid.up", title: "Previous row", group: "Grid", keys: "k", scope: "grid", run: () => move(-1, 0) },
    { id: "grid.first", title: "First row", group: "Grid", keys: "gg", scope: "grid", run: () => jump(0) },
    { id: "grid.last", title: "Last row", group: "Grid", keys: "G", scope: "grid", run: () => jump(Number.MAX_SAFE_INTEGER) },
    { id: "grid.edit", title: "Edit cell", group: "Grid", keys: "i", scope: "grid", run: beginEdit },
    { id: "grid.edit-enter", title: "Edit cell (Enter)", group: "Grid", keys: "Enter", scope: "grid", hint: false, run: beginEdit },
    { id: "grid.add-row", title: "Add row", group: "Grid", keys: "a", scope: "grid", run: () => addRow() },
    { id: "grid.duplicate-row", title: "Duplicate row", group: "Grid", keys: "Shift+A", scope: "grid", run: () => addRow(true) },
    { id: "grid.review", title: "Review pending edits", group: "Grid", keys: "c", scope: "grid", run: openReview },
    { id: "grid.copy-cell", title: "Copy cell", group: "Grid", keys: "yc", scope: "grid", hint: true, run: copyCell },
    { id: "grid.copy", title: "Copy row", group: "Grid", keys: "yy", scope: "grid", run: copyRow },
    { id: "grid.copy-json", title: "Copy row as JSON", group: "Grid", keys: "yj", scope: "grid", run: copyJson },
    { id: "grid.copy-type", title: "Copy row as type", group: "Grid", keys: "yt", scope: "grid", run: () => { if (activeValues()) setTypeOpen(true); } },
    { id: "grid.filter", title: "Filter rows", group: "Grid", keys: "/", scope: "grid", run: focusFilter },
    { id: "grid.refresh", title: "Refresh rows", group: "Grid", keys: "r", scope: "grid", run: load },
    { id: "grid.preview", title: "Row preview", group: "Grid", keys: "p", scope: "grid", run: preview },
    { id: "grid.schema", title: "Open table schema", group: "Grid", keys: "s", scope: "grid", run: openSchema },
    { id: "grid.delete-row", title: "Stage row deletion", group: "Grid", keys: "dd", scope: "grid", run: stageDelete },
    { id: "grid.ddl", title: "Table DDL", group: "Grid", keys: "Shift+D", scope: "grid", run: () => ws.setInspectorTab("ddl") },
    { id: "grid.arrow-left", title: "Move left (arrow)", group: "Grid", keys: "ArrowLeft", scope: "grid", hint: false, run: () => move(0, -1) },
    { id: "grid.arrow-right", title: "Move right (arrow)", group: "Grid", keys: "ArrowRight", scope: "grid", hint: false, run: () => move(0, 1) },
    { id: "grid.arrow-down", title: "Next row (arrow)", group: "Grid", keys: "ArrowDown", scope: "grid", hint: false, run: () => move(1, 0) },
    { id: "grid.arrow-up", title: "Previous row (arrow)", group: "Grid", keys: "ArrowUp", scope: "grid", hint: false, run: () => move(-1, 0) },
  );

  return (
    <section
      class="table-workspace"
      aria-label={`${props.schema}.${props.table} data`}
      onFocusIn={() => keys.setScope("grid")}
      onClick={(event) => {
        keys.setScope("grid");
        event.stopPropagation();
      }}
    >
      <form
        class="table-filter-bar"
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <div class="table-where-field">
          <span class="table-where-prefix">WHERE</span>
          <SqlEditor
            ref={(handle) => {
              filterEditor = handle;
              if (filterFocusRequested) {
                queueMicrotask(() => {
                  if (filterFocusRequested) {
                    filterFocusRequested = false;
                    handle.focus();
                  }
                });
              }
            }}
            compact
            autoFocus={false}
            value={filter()}
            placeholder="status = 'active' ORDER BY created_at DESC"
            ariaLabel="SQL WHERE clause"
            onChange={setFilter}
            onSubmit={() => {
              queueMicrotask(() => gridEl?.focus());
              void load();
            }}
            onEscape={() => queueMicrotask(() => gridEl?.focus())}
            onFocus={() => keys.setScope("grid")}
            onModeChange={(mode) => {
              ws.setVimMode(mode);
              if (mode === "normal" || mode === "insert" || mode === "visual") keys.setMode(mode);
            }}
            onCursor={(line, column) => ws.setStatus({ position: `Filter ${line}:${column}` })}
            getCompletions={filterCompletions}
          />
        </div>
        <Button type="submit" variant="primary" disabled={loading()}>
          Run <Kbd keys="Cmd+Enter" />
        </Button>
        <Show when={loading()}>
          <span class="table-running">Running…</span>
        </Show>
      </form>

      <div class="table-grid-toolbar">
        <Button variant="ghost" size="sm" onClick={() => addRow()} disabled={!canInsert()}>Add row <Kbd keys="a" /></Button>
        <Button variant="ghost" size="sm" onClick={() => addRow(true)} disabled={!canInsert() || !activeValues()}>Duplicate row <Kbd keys="Shift+A" /></Button>
        <Button variant="ghost" size="sm" onClick={copyCell}>Copy cell <Kbd keys="yc" /></Button>
        <Button variant="ghost" size="sm" onClick={copyRow}>Copy row <Kbd keys="yy" /></Button>
        <Button variant="ghost" size="sm" onClick={copyJson}>Copy as JSON <Kbd keys="yj" /></Button>
        <Button variant="ghost" size="sm" onClick={() => { if (activeValues()) setTypeOpen(true); }}>Copy type <Kbd keys="yt" /></Button>
        <Show when={pendingCount()}>
          <Badge variant="warning" mono class="table-pending-badge">
            {pendingCount()} pending change{pendingCount() === 1 ? "" : "s"}
          </Badge>
        </Show>
        <span class="table-toolbar-spacer" />
        <Button variant="ghost" size="sm" onClick={preview}>Preview <Kbd keys="p" /></Button>
        <Button variant="ghost" size="sm" onClick={openSchema}>Schema <Kbd keys="s" /></Button>
        <Button variant="ghost" size="sm" onClick={() => ws.setInspectorTab("ddl")}>DDL <Kbd keys="Shift+D" /></Button>
      </div>

      <Show
        when={result()}
        fallback={
          <EmptyState
            icon="table"
            title={loading() ? "Loading rows…" : "Query failed"}
            description={loading() ? `Reading ${props.schema}.${props.table}` : (error() ?? "Unable to load this table")}
          >
            {!loading() && (
              <Button variant="secondary" size="sm" onClick={load}>
                <Icon name="refresh" size={14} /> Retry
              </Button>
            )}
          </EmptyState>
        }
      >
        {(data) => (
          <Show
            when={displayRows().length > 0}
            fallback={<EmptyState icon="table" title="No rows" description="The query returned no matching rows." />}
          >
            <DataGrid
              ref={(el) => (gridEl = el)}
              columns={data().columns}
              rows={displayRows()}
              activeRow={activeRow()}
              activeCol={activeCol()}
              editable={tableEditable() || tableInsertions().length > 0}
              relativeRows={preferences.state.relativeRows}
              escapeCancels={preferences.state.escapeCancels}
              modifiedCells={modifiedCells()}
              defaultCells={defaultCells()}
              deletedRows={deletedRows()}
              insertedRows={insertedRows()}
              editing={editing()}
              editValue={draft()}
              onEditStart={beginEdit}
              onEditInput={setDraft}
              onEditCommit={commitEdit}
              onEditCancel={cancelEdit}
              onActive={(row, col) => {
                if (editing()) cancelEdit();
                setActiveRow(row);
                setActiveCol(col);
              }}
            />
          </Show>
        )}
      </Show>
      <RowTypeModal
        open={typeOpen()}
        title={`${props.schema}.${props.table}`}
        columns={result()?.columns ?? []}
        values={activeValues() ?? []}
        onClose={() => setTypeOpen(false)}
      />
    </section>
  );
}
