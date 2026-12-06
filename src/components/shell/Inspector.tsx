import { createEffect, For, on, Show } from "solid-js";
import { Badge, EmptyState, Tabs } from "../ui";
import { formatCell } from "../../lib/sql";
import { formatBuffers, formatPlanMs } from "../../lib/queryPlan";
import { useWorkspace, type InspectorTab } from "../../stores/workspace";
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
                <pre class="inspector-field-value">{formatCell(selected().values[index()])}</pre>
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

/** Right panel: selected row detail, query-plan node, DDL viewer, table info. */
export function Inspector() {
  const ws = useWorkspace();
  const keys = useKeybinds();
  let root: HTMLElement | undefined;

  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      if (ws.state.focusRequest.section === "inspector" && ws.state.inspectorVisible) root?.focus();
    },
    { defer: true },
  ));

  useRegisterCommands({
    id: "inspector.back",
    title: "Back to editor",
    group: "Focus",
    keys: "Escape",
    scope: "inspector",
    run: () => ws.requestFocus("editor"),
  });

  return (
    <aside
      ref={root}
      class="inspector"
      aria-label="Inspector"
      tabIndex={-1}
      onFocusIn={() => keys.setScope("inspector")}
    >
      <header class="inspector-header">
        <span class="inspector-title">{ws.state.inspectorTab === "plan" ? "Node Inspector" : "Inspector"}</span>
      </header>
      <Tabs
        size="sm"
        tabs={ws.state.selectedPlanNode ? [{ id: "plan", label: "Plan", icon: "list" as const }, ...TABS] : TABS}
        active={ws.state.inspectorTab}
        onChange={(id) => ws.setInspectorTab(id as InspectorTab)}
      />
      <div class="inspector-body">
        <Show when={ws.state.inspectorTab !== "plan"} fallback={<PlanNodePreview />}>
          <Show when={ws.state.inspectorTab === "row"} fallback={<EmptyState icon="info" title="Coming next" description="Table DDL and information are the next inspector slice." />}>
            <RowPreview />
          </Show>
        </Show>
      </div>
    </aside>
  );
}
