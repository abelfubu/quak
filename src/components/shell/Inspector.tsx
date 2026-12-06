import { For, Show } from "solid-js";
import { Badge, EmptyState, Tabs } from "../ui";
import { formatCell } from "../../lib/sql";
import { useWorkspace, type InspectorTab } from "../../stores/workspace";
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

/** Right panel: selected row detail, DDL viewer, table info. */
export function Inspector() {
  const ws = useWorkspace();

  return (
    <aside class="inspector" aria-label="Inspector">
      <header class="inspector-header">
        <span class="inspector-title">Inspector</span>
      </header>
      <Tabs
        size="sm"
        tabs={TABS}
        active={ws.state.inspectorTab}
        onChange={(id) => ws.setInspectorTab(id as InspectorTab)}
      />
      <div class="inspector-body">
        <Show when={ws.state.inspectorTab === "row"} fallback={<EmptyState icon="info" title="Coming next" description="Table DDL and information are the next inspector slice." />}>
          <RowPreview />
        </Show>
      </div>
    </aside>
  );
}
