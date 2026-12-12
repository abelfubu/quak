import { createEffect, createSignal, on, onMount, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { format } from "sql-formatter";
import { Badge, Button, Kbd, SplitPane } from "@quak/ui";
import { SqlEditor, type SqlEditorHandle } from "./SqlEditor";
import { QueryResults } from "./QueryResults";
import { QueryNameModal } from "./QueryNameModal";
import { type QueryResult } from "../../lib/sql";
import { getDialect } from "../../lib/dialect";
import { parseQueryPlan, type QueryPlan } from "../../lib/queryPlan";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useQueries, type QueryScope } from "../../stores/queries";
import { useHistory } from "../../stores/history";
import { usePreferences } from "../../stores/preferences";
import { useWorkspace } from "../../stores/workspace";
import { toast } from "../../lib/toast";
import { columnCompletionItems, referencedTables, SQL_KEYWORDS, type SqlCompletionItem } from "../../lib/sqlCompletion";
import { statementAtCursor } from "../../lib/sqlStatements";
import "./QueryEditor.css";

export function QueryEditor(props: { tabId: string }) {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const connections = useConnections();
  const explorer = useExplorer();
  const queries = useQueries();
  const history = useHistory();
  const preferences = usePreferences();
  let editor: SqlEditorHandle | undefined;
  let results: { focus: () => void; copyRow: () => void; copyJson: () => void } | undefined;
  let runSequence = 0;
  const [result, setResult] = createSignal<QueryResult | null>(null);
  const [plan, setPlan] = createSignal<QueryPlan | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [saveOpen, setSaveOpen] = createSignal(false);

  const tab = () => ws.state.tabs.find((item) => item.id === props.tabId);
  const sql = () => tab()?.query?.sql ?? "";
  const connId = () => tab()?.query?.connId || explorer.state.selection.connId || "";
  const connection = () => connections.find(connId());
  const dialect = () => getDialect(connection()?.config.engine);

  function executableSql() {
    return editor?.selectedSql().trim() || editor?.currentStatement().trim() || statementAtCursor(sql(), 0).trim();
  }

  async function runQuery(explain = false) {
    if (explain && !dialect().supportsTransactionalExplainAnalyze) {
      toast.error(`${dialect().id} does not support the safe EXPLAIN ANALYZE workflow`);
      return;
    }
    const statement = executableSql();
    if (!statement) {
      toast.show(sql().trim() ? "Place the cursor inside a SQL statement" : "Write a SQL query first");
      editor?.focus();
      return;
    }
    if (connection()?.status !== "connected") {
      toast.error("Select a connected database");
      return;
    }
    const sequence = ++runSequence;
    setLoading(true);
    setError("");
    ws.setStatus({ feedback: explain ? "Planning query…" : "Running query…" });
    try {
      if (explain) {
        const raw = await invoke<unknown>("explain", { id: connId(), sql: statement, analyze: true });
        if (sequence !== runSequence) return;
        const value = parseQueryPlan(raw);
        setResult(null);
        setPlan(value);
        ws.selectPlanNode(value.nodes[0] ?? null);
        ws.setInspectorTab("plan");
        history.record({ connId: connId(), sql: statement, kind: "explain", durationMs: value.executionTimeMs ?? undefined });
        ws.setStatus({ feedback: `Explained · ${value.executionTimeMs?.toFixed(2) ?? "—"} ms execution` });
      } else {
        const value = await invoke<QueryResult>("run_query", { id: connId(), sql: statement, limit: preferences.state.rowLimit });
        if (sequence !== runSequence) return;
        setPlan(null);
        setResult(value);
        queries.recordRun(tab()?.query?.savedId, value.durationMs);
        history.record({ connId: connId(), sql: statement, kind: "query", durationMs: value.durationMs, rowCount: value.rows.length });
        const firstRow = value.rows[0];
        ws.selectRow(firstRow ? { columns: value.columns, values: firstRow } : null);
        ws.setStatus({
          feedback: `Executed · ${value.rows.length} rows in ${value.durationMs.toFixed(1)} ms`,
        });
      }
      queueMicrotask(() => results?.focus());
    } catch (cause) {
      if (sequence !== runSequence) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      history.record({ connId: connId(), sql: statement, kind: explain ? "explain" : "query", error: message });
      ws.setStatus({ feedback: "Query failed" });
    } finally {
      if (sequence === runSequence) setLoading(false);
    }
  }

  function saveQuery() {
    if (!sql().trim()) {
      toast.show("Nothing to save");
      return;
    }
    // Existing saved queries keep quick-save. The first save asks for a name.
    if (tab()?.query?.savedId) commitSave(tab()?.title ?? "query");
    else setSaveOpen(true);
  }

  function commitSave(name: string, scope?: QueryScope) {
    const saved = queries.save(name, sql(), tab()?.query?.savedId, scope, connection()?.config.engine ?? "postgres");
    ws.updateQuery(props.tabId, { savedId: saved.id });
    ws.renameTab(props.tabId, saved.name);
    ws.markDirty(props.tabId, false);
    ws.setStatus({ feedback: `Saved ${saved.name}` });
    setSaveOpen(false);
  }

  function formatQuery() {
    if (!sql().trim()) return;
    try {
      const formatted = format(sql(), { language: dialect().formatterLanguage, keywordCase: "upper", tabWidth: 2 });
      ws.updateQuery(props.tabId, { sql: formatted });
      ws.markDirty(props.tabId, true);
      ws.setStatus({ feedback: "Formatted SQL" });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function completions(currentSql = sql()): Promise<SqlCompletionItem[]> {
    const tables = connection()?.tables ?? [];
    const tableItems: SqlCompletionItem[] = tables.map((table) => ({
    label: table.name,
    kind: table.kind.includes("view") ? "View" : "Table",
    detail: `${table.schema} · ${table.kind.replace(/_/g, " ")}`,
    insertText: dialect().quoteIdentifier(table.name),
  }));
    const names = referencedTables(currentSql, dialect()).filter((name) => tables.some((table) => table.name === name));
    const schema = (dialect().supportsSchemas ? "public" : connection()?.config.database) ?? "public";
  const columns = await columnCompletionItems(connId(), schema, names, dialect(), (table) => connections.getCachedColumns(connId(), schema, table));
    return [
      ...columns,
      ...tableItems,
      ...SQL_KEYWORDS,
    ];
  }

  function reset() {
    runSequence++;
    setResult(null);
    setPlan(null);
    ws.selectPlanNode(null);
    setError("");
    setLoading(false);
    if (!tab()?.query?.connId) ws.updateQuery(props.tabId, { connId: explorer.state.selection.connId ?? "" });
  }

  onMount(reset);
  createEffect(on(() => props.tabId, reset));
  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      if (ws.state.activeTabId !== props.tabId) return;
      const section = ws.state.focusRequest.section;
      if (section === "editor") {
        editor?.focus();
        keys.setScope("editor");
      }
      if (section === "results") results?.focus();
    },
    { defer: true },
  ));

  useRegisterCommands(
    { id: "query.run", title: "Run query or selection", group: "SQL", keys: "Cmd+Enter", modes: ["normal", "insert", "visual"], run: () => runQuery() },
    { id: "query.save", title: "Save query", group: "SQL", keys: "Cmd+S", modes: ["normal", "insert", "visual"], run: saveQuery },
    { id: "query.format", title: "Format SQL", group: "SQL", keys: "Cmd+F", scope: "editor", modes: ["normal", "insert", "visual"], run: formatQuery },
    { id: "query.explain", title: "Explain SQL", group: "SQL", keys: "Cmd+E", scope: "editor", modes: ["normal", "insert", "visual"], run: () => runQuery(true) },
  );

  return (
    <div class="query-editor-workspace">
      <div class="query-editor-toolbar">
        <div class="query-toolbar-group">
          <Button variant="primary" size="sm" icon="play" loading={loading()} onClick={() => runQuery()}>
            Run query <Kbd keys="Cmd+Enter" />
          </Button>
          <Button variant="secondary" size="sm" onClick={formatQuery}>Format <Kbd keys="Cmd+F" /></Button>
          <Show when={dialect().supportsTransactionalExplainAnalyze}><Button variant="secondary" size="sm" onClick={() => runQuery(true)}>Explain <Kbd keys="Cmd+E" /></Button></Show>
          <Button variant="secondary" size="sm" icon="save" onClick={saveQuery}>Save <Kbd keys="Cmd+S" /></Button>
        </div>
        <div class="query-toolbar-group">
          <Button variant="secondary" size="sm" icon="copy" onClick={() => results?.copyRow()}>Copy row <Kbd keys="yy" /></Button>
          <Button variant="secondary" size="sm" onClick={() => results?.copyJson()}>Copy as JSON <Kbd keys="yj" /></Button>
          <Button
            variant={ws.state.inspectorVisible ? "tonal" : "secondary"}
            size="sm"
            aria-pressed={ws.state.inspectorVisible}
            onClick={ws.toggleInspector}
          >
            Preview <Kbd keys="p" />
          </Button>
        </div>
      </div>

      <Show when={connection()?.config.readOnly}>
        <div class="query-readonly-banner"><Badge variant="warning">READ ONLY</Badge> PostgreSQL rejects writes on this connection.</div>
      </Show>

      <div class="query-editor-split">
        <SplitPane
          orientation="vertical"
          initial={240}
          min={120}
          max={520}
          first={
            <SqlEditor
              ref={(handle) => { editor = handle; }}
              value={sql()}
              onChange={(value) => {
                ws.updateQuery(props.tabId, { sql: value, connId: connId() });
                ws.markDirty(props.tabId, true);
              }}
              onFocus={() => keys.setScope("editor")}
              onModeChange={(mode) => {
                ws.setVimMode(mode);
                if (mode === "normal" || mode === "insert" || mode === "visual") keys.setMode(mode);
              }}
              onCursor={(line, column) => ws.setStatus({ position: `Ln ${line}, Col ${column}` })}
              getCompletions={completions}
            />
          }
          second={
            <QueryResults
              ref={(handle) => { results = handle; }}
              result={result()}
              plan={plan()}
              onRerun={() => runQuery(true)}
              loading={loading()}
              error={error()}
              onActive={(row) => ws.setStatus({ position: `Row ${row + 1}/${result()?.rows.length ?? 0}` })}
              onBack={() => {
                editor?.focus();
                keys.setScope("editor");
              }}
            />
          }
        />
      </div>
      <QueryNameModal
        open={saveOpen()}
        title="Save query"
        initialName={tab()?.title ?? "query"}
        confirmLabel="Save"
        connection={connection() ? { id: connection()!.config.id, name: connection()!.config.name } : undefined}
      initialScope={queries.saved.find((query) => query.id === tab()?.query?.savedId)?.scope ?? (connId() ? { kind: "connection", connectionId: connId() } : { kind: "global" })}
      onClose={() => setSaveOpen(false)}
        onSubmit={commitSave}
      />
    </div>
  );
}
