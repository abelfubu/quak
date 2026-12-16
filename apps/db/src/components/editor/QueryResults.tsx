import { createEffect, createSignal, on, Show } from "solid-js";
import { Badge, EmptyState, Spinner } from "@quak/ui";
import { DataGrid } from "../grid/DataGrid";
import { RowTypeModal } from "../grid/RowTypeModal";
import { QueryPlan } from "./QueryPlan";
import type { QueryPlan as QueryPlanData } from "../../lib/queryPlan";
import { formatCell, rowToObject, rowToTsv, type QueryResult } from "../../lib/sql";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useWorkspace } from "../../stores/workspace";
import { usePreferences } from "../../stores/preferences";
import { toast } from "../../lib/toast";
import "./QueryResults.css";

export interface QueryResultsProps {
  result: QueryResult | null;
  plan?: QueryPlanData | null;
  onRerun?: () => void;
  loading: boolean;
  error: string;
  onActive: (row: number, col: number) => void;
  onBack?: () => void;
  ref?: (handle: { focus: () => void; copyRow: () => void; copyJson: () => void }) => void;
}

/** Read-only query results with Vim navigation and row copy actions. */
export function QueryResults(props: QueryResultsProps) {
  const keys = useKeybinds();
  const ws = useWorkspace();
  const preferences = usePreferences();
  const [row, setRow] = createSignal(0);
  const [col, setCol] = createSignal(0);
  const [typeOpen, setTypeOpen] = createSignal(false);
  let grid: HTMLDivElement | undefined;
  let planResults: { focus: () => void } | undefined;

  const result = () => props.result;
  const currentRow = () => result()?.rows[row()];
  const focus = () => {
    if (props.plan) planResults?.focus();
    else grid?.focus();
    keys.setMode("normal");
    keys.setScope(props.plan ? "query-plan" : "query-results");
  };

  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      const section = ws.state.focusRequest.section;
      if (section === "editor") props.onBack?.();
      if (section === "results") focus();
    },
    { defer: true },
  ));

  function select(nextRow: number, nextCol: number, force = false) {
    const result = props.result;
    if (!result?.rows.length || !result.columns.length) return;
    const safeRow = Math.max(0, Math.min(nextRow, result.rows.length - 1));
    const safeCol = Math.max(0, Math.min(nextCol, result.columns.length - 1));
    if (!force && safeRow === row() && safeCol === col()) return;
    setRow(safeRow);
    setCol(safeCol);
    props.onActive(safeRow, safeCol);
    ws.selectRow({ columns: result.columns, values: result.rows[safeRow] });
  }

  async function copyCell() {
  const values = currentRow();
  if (!values) return;
  try {
   await navigator.clipboard.writeText(formatCell(values[col()] ?? null));
   toast.success("Copied cell");
  } catch {
   toast.error("Clipboard is unavailable");
  }
 }

 async function copyRow(json = false) {
    const result = props.result;
    const values = currentRow();
    if (!result || !values) return;
    try {
      await navigator.clipboard.writeText(
        json ? JSON.stringify(rowToObject(result.columns, values), null, 2) : rowToTsv(values),
      );
      ws.setStatus({ feedback: json ? "Copied row as JSON" : "Copied row" });
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  props.ref?.({ focus, copyRow: () => void copyRow(), copyJson: () => void copyRow(true) });

  function preview() {
    if (ws.state.inspectorVisible) {
      ws.toggleInspector();
      return;
    }
    ws.setInspectorTab("row");
    ws.requestFocus("inspector");
  }

  useRegisterCommands(
    { id: "query-results.down", title: "Next result row", group: "Query results", keys: "j", scope: "query-results", hint: false, run: () => select(row() + 1, col()) },
    { id: "query-results.up", title: "Previous result row", group: "Query results", keys: "k", scope: "query-results", hint: false, run: () => select(row() - 1, col()) },
    { id: "query-results.left", title: "Previous result column", group: "Query results", keys: "h", scope: "query-results", hint: false, run: () => select(row(), col() - 1) },
    { id: "query-results.right", title: "Next result column", group: "Query results", keys: "l", scope: "query-results", hint: false, run: () => select(row(), col() + 1) },
    { id: "query-results.arrow-down", title: "Next result row (arrow)", group: "Query results", keys: "ArrowDown", scope: "query-results", hint: false, run: () => select(row() + 1, col()) },
    { id: "query-results.arrow-up", title: "Previous result row (arrow)", group: "Query results", keys: "ArrowUp", scope: "query-results", hint: false, run: () => select(row() - 1, col()) },
    { id: "query-results.arrow-left", title: "Previous result column (arrow)", group: "Query results", keys: "ArrowLeft", scope: "query-results", hint: false, run: () => select(row(), col() - 1) },
    { id: "query-results.arrow-right", title: "Next result column (arrow)", group: "Query results", keys: "ArrowRight", scope: "query-results", hint: false, run: () => select(row(), col() + 1) },
    { id: "query-results.first", title: "First result row", group: "Query results", keys: "g", scope: "query-results", hint: false, run: () => select(0, col()) },
    { id: "query-results.last", title: "Last result row", group: "Query results", keys: "G", scope: "query-results", hint: false, run: () => select((result()?.rows.length ?? 1) - 1, col()) },
    { id: "query-results.copy-cell", title: "Copy result cell", group: "Query results", keys: "yc", scope: "query-results", hint: true, run: () => copyCell() },
  { id: "query-results.copy", title: "Copy result row", group: "Query results", keys: "yy", scope: "query-results", run: () => copyRow() },
    { id: "query-results.copy-json", title: "Copy result row as JSON", group: "Query results", keys: "yj", scope: "query-results", run: () => copyRow(true) },
    { id: "query-results.copy-type", title: "Copy result row as type", group: "Query results", keys: "yt", scope: "query-results", run: () => { if (result() && currentRow()) setTypeOpen(true); } },
    { id: "query-results.preview", title: "Toggle row preview", group: "Query results", keys: "p", scope: "query-results", run: preview },
    { id: "query-results.back", title: "Back to SQL editor", group: "Query results", keys: "Escape", scope: "query-results", run: () => ws.requestFocus("editor") },
  );

  return (
    <section
      class="query-results"
      aria-label="Query results"
      onFocusIn={() => keys.setScope("query-results")}
      onClick={(event) => {
        keys.setScope(props.plan ? "query-plan" : "query-results");
        event.stopPropagation();
      }}
    >
      <header class="query-results-header">
        <div>
          <span>{props.plan ? "Execution plan" : "Query results"}</span>
          <Show when={props.plan}><Badge mono>{props.plan!.nodes.length} nodes</Badge></Show>
          <Show when={!props.plan && result()}><Badge mono>{result()!.rows.length} rows</Badge></Show>
        </div>
        <Show when={props.plan?.executionTimeMs !== undefined}><span>{props.plan!.executionTimeMs!.toFixed(2)} ms</span></Show>
        <Show when={!props.plan && result()}><span>{result()!.durationMs.toFixed(1)} ms</span></Show>
      </header>
      <Show when={!props.loading} fallback={<div class="query-results-state"><Spinner /> Running query…</div>}>
        <Show when={!props.error} fallback={<pre class="query-results-error" role="alert">{props.error}</pre>}>
          <Show
            when={props.plan}
            fallback={
              <Show
                when={result()}
                fallback={<EmptyState icon="terminal" title="Run a query" description="Cmd+Enter runs the selected SQL, or the whole editor when nothing is selected." />}
              >
                {(value) => (
                  <Show
                    when={value().rows.length}
                    fallback={<EmptyState icon="check" title="Query completed" description="The statement returned no rows." />}
                  >
                    <DataGrid
                      ref={(element) => { grid = element; }}
                      columns={value().columns}
                      rows={value().rows}
                      activeRow={Math.min(row(), Math.max(0, value().rows.length - 1))}
                      activeCol={col()}
                      relativeRows={preferences.state.relativeRows}
                      onActive={(nextRow, nextCol) => select(nextRow, nextCol, true)}
                    />
                  </Show>
                )}
              </Show>
            }
          >
            {(value) => (
              <QueryPlan
                ref={(handle) => { planResults = handle; }}
                plan={value()}
                onRerun={() => props.onRerun?.()}
                onBack={() => props.onBack?.()}
              />
            )}
          </Show>
        </Show>
      </Show>
      <RowTypeModal
        open={typeOpen()}
        title="Query"
        columns={result()?.columns ?? []}
        values={currentRow() ?? []}
        onClose={() => setTypeOpen(false)}
      />
    </section>
  );
}
