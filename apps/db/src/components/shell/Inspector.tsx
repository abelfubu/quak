import { createEffect, createSignal, For, on, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { Badge, EmptyState, JsonPreview, Tabs } from "@quak/ui";
import { formatCell } from "../../lib/sql";
import { formatBuffers, formatPlanMs } from "../../lib/queryPlan";
import { useWorkspace, type InspectorTab } from "../../stores/workspace";
import { useConnections } from "../../stores/connections";
import { formatRows } from "../../lib/format";
import { formatBytes, indexColumns } from "../../lib/schema";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useRegisterCommands } from "../../lib/commands/registry";
import "./Inspector.css";

const TABS = [
  { id: "row", label: "Row", icon: "columns" as const },
  { id: "ddl", label: "DDL", icon: "code" as const },
  { id: "info", label: "Info", icon: "info" as const },
];

function RowPreview() {
  const ws = useWorkspace();
  return (
    <Show
      when={ws.state.selectedRow}
      fallback={
        <EmptyState
          icon="table"
          title="No row selected"
          description="Open a table and select a row to inspect its values."
        />
      }
    >
      {(selected) => (
        <div class="inspector-row-preview">
          <For each={selected().columns}>
            {(column, index) => (
              <section class="inspector-field">
                <header class="inspector-field-header">
                  <span class="inspector-field-name">{column.name}</span>
                  <Badge mono>{column.dataType.toUpperCase()}</Badge>
                </header>
                <Show
                  when={/^(json|jsonb)$/i.test(column.dataType)}
                  fallback={<pre class="inspector-field-value">{formatCell(selected().values[index()])}</pre>}
                >
                  <JsonPreview value={selected().values[index()]} />
                </Show>
              </section>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}

function PlanNodePreview() {
  const ws = useWorkspace();
  return (
    <Show when={ws.state.selectedPlanNode} fallback={<EmptyState icon="info" title="No plan node selected" />}>
      {(node) => (
        <div class="plan-node-preview">
          <div class="plan-node-metrics">
            <section class="inspector-field">
              <span class="inspector-field-name">EXCLUSIVE</span>
              <strong class="plan-node-primary">{formatPlanMs(node().exclusiveMs)}</strong>
            </section>
            <section class="inspector-field">
              <span class="inspector-field-name">INCLUSIVE</span>
              <strong>{formatPlanMs(node().actualMs)}</strong>
            </section>
            <section class="inspector-field">
              <span class="inspector-field-name">ACTUAL ROWS</span>
              <strong>{node().actualRows?.toLocaleString("en-US") ?? "—"}</strong>
            </section>
            <section class="inspector-field">
              <span class="inspector-field-name">PLANNED ROWS</span>
              <strong>{node().plannedRows?.toLocaleString("en-US") ?? "—"}</strong>
            </section>
          </div>
          <section class="inspector-field">
            <span class="inspector-field-name">NODE DETAILS</span>
            <Show when={node().details.length} fallback={<span class="inspector-field-value">none</span>}>
              <For each={node().details}>{(detail) => <pre class="inspector-field-value">{detail}</pre>}</For>
            </Show>
          </section>
          <section class="inspector-field">
            <span class="inspector-field-name">BUFFERS</span>
            <span class="inspector-field-value">{formatBuffers(node().buffers)}</span>
          </section>
          <section class="plan-node-note">
            <span class="inspector-field-name">PLANNER NOTE</span>
            <p>
              {node().percent !== null && node().percent! >= 50
                ? `This operator accounts for ${Math.round(node().percent!)}% of measured execution time.`
                : `This operator accounts for ${node().percent === null ? "an unmeasured" : `${Math.round(node().percent!)}%`} share of execution time.`}
            </p>
          </section>
        </div>
      )}
    </Show>
  );
}

function ColumnPreview() {
  const ws = useWorkspace();
  return (
    <Show when={ws.state.selectedColumn} fallback={<EmptyState icon="columns" title="No column selected" />}>
      {(selected) => (
        <div class="column-preview">
          <section class="inspector-field">
            <span class="inspector-field-name">DATA TYPE</span>
            <strong class="column-preview-type">{selected().column.dataType} {selected().column.nullable ? "NULL" : "NOT NULL"}</strong>
          </section>
          <section class="inspector-field">
            <span class="inspector-field-name">DEFAULT VALUE</span>
            <pre class="inspector-field-value">{selected().column.default ?? "—"}</pre>
          </section>
          <section class="inspector-field">
            <span class="inspector-field-name">INDEX COVERAGE</span>
            <Show when={selected().indexes.length} fallback={<span class="inspector-field-value">none</span>}>
              <For each={selected().indexes}>
                {(index) => <pre class="inspector-field-value">{index.name} ({index.method}) {indexColumns(index.definition)}</pre>}
              </For>
            </Show>
          </section>
          <section class="inspector-field">
            <span class="inspector-field-name">KEY</span>
            <span class="inspector-field-value">{selected().column.isPk ? "Primary key" : selected().column.isFk ? "Foreign key" : "none"}</span>
          </section>
        </div>
      )}
    </Show>
  );
}

function TableDdl() {
  const ws = useWorkspace();
  const [ddl, setDdl] = createSignal("");
  const [error, setError] = createSignal("");
  createEffect(on(
    () => ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId)?.tableRef,
    (ref) => {
      setDdl("");
      setError("");
      if (!ref) return;
      invoke<string>("get_ddl", { id: ref.connId, schema: ref.schema, table: ref.table })
        .then(setDdl)
        .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    },
  ));
  return <Show when={!error()} fallback={<EmptyState icon="code" title="DDL unavailable" description={error()} />}>
    <pre class="inspector-ddl">{ddl() || "Loading DDL…"}</pre>
  </Show>;
}

function TableInfo() {
  const ws = useWorkspace();
  const connections = useConnections();
  const active = () => {
    const ref = ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId)?.tableRef;
    const connection = connections.state.connections.find((item) => item.config.id === ref?.connId);
    const table = connection?.tables?.find((item) => item.schema === ref?.schema && item.name === ref.table);
    return { ref, connection, table };
  };
  return <Show when={active().ref} fallback={<EmptyState icon="info" title="No table selected" />}>
    {(ref) => <dl class="table-info-list">
      <div><dt>Qualified name</dt><dd>{ref().schema}.{ref().table}</dd></div>
      <div><dt>Connection</dt><dd>{active().connection?.config.name ?? "—"}</dd></div>
      <div><dt>Type</dt><dd>{active().table?.kind ?? "table"}</dd></div>
      <div><dt>Estimated rows</dt><dd>{formatRows(active().table?.rowEstimate)}</dd></div>
      <div><dt>Total size</dt><dd>{active().table ? formatBytes(active().table!.totalBytes) : "—"}</dd></div>
      <div><dt>Columns</dt><dd>{active().table?.columnCount ?? "—"}</dd></div>
    </dl>}
  </Show>;
}

/** Right panel: selected row/column, query-plan node, DDL viewer, table info. */
export function Inspector() {
  const ws = useWorkspace();
  const keys = useKeybinds();
  let root: HTMLElement | undefined;
  let body: HTMLDivElement | undefined;

  function scrollPreview(delta: number) {
    if (!body) return;
    const top = Math.max(0, Math.min(body.scrollTop + delta * 40, body.scrollHeight - body.clientHeight));
    body.scrollTop = top;
  }

  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      if (ws.state.focusRequest.section === "inspector" && ws.state.inspectorVisible) root?.focus();
    },
    { defer: true },
  ));

  useRegisterCommands(
    {
      id: "inspector.toggle-preview",
      title: "Toggle row preview",
      group: "Focus",
      keys: "p",
      scope: "inspector",
      hint: true,
      run: () => {
        if (ws.state.inspectorVisible && ws.state.inspectorTab === "row") {
          ws.toggleInspector();
          const kind = ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId)?.kind;
          ws.requestFocus(kind === "schema" ? "editor" : "results");
        } else {
          ws.setInspectorTab("row");
          ws.requestFocus("inspector");
        }
      },
    },
    {
      id: "inspector.scroll-next",
      title: "Scroll preview down",
      group: "Preview",
      keys: "j",
      scope: "inspector",
      hint: true,
      hintLabel: "jk",
      run: () => scrollPreview(1),
    },
    {
      id: "inspector.scroll-prev",
      title: "Scroll preview up",
      group: "Preview",
      keys: "k",
      scope: "inspector",
      run: () => scrollPreview(-1),
    },
    {
      id: "inspector.back",
      title: "Back to editor",
      group: "Focus",
      keys: "Escape",
      scope: "inspector",
      run: () => ws.requestFocus("editor"),
    },
  );

  return (
    <aside
      ref={root}
      class="inspector"
      aria-label="Inspector"
      tabIndex={-1}
      onFocusIn={() => keys.setScope("inspector")}
    >
      <header class="inspector-header">
        <span class="inspector-title">
          {ws.state.inspectorTab === "plan" ? "Node Inspector" : ws.state.inspectorTab === "column" ? `Column • ${ws.state.selectedColumn?.column.name ?? ""}` : "Inspector"}
        </span>
      </header>
      <Tabs
        size="sm"
        tabs={[
          ...(ws.state.selectedPlanNode ? [{ id: "plan", label: "Plan", icon: "list" as const }] : []),
          ...(ws.state.selectedColumn ? [{ id: "column", label: "Column", icon: "columns" as const }] : []),
          ...TABS,
        ]}
        active={ws.state.inspectorTab}
        onChange={(id) => ws.setInspectorTab(id as InspectorTab)}
      />
      <div ref={(element) => { body = element; }} class="inspector-body">
        <Show when={ws.state.inspectorTab !== "plan"} fallback={<PlanNodePreview />}>
          <Show when={ws.state.inspectorTab === "row"}><RowPreview /></Show>
          <Show when={ws.state.inspectorTab === "column"}><ColumnPreview /></Show>
          <Show when={ws.state.inspectorTab === "ddl"}><TableDdl /></Show>
          <Show when={ws.state.inspectorTab === "info"}><TableInfo /></Show>
        </Show>
      </div>
    </aside>
  );
}
