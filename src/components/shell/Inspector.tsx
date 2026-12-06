import { EmptyState, Tabs } from "../ui";
import { useWorkspace, type InspectorTab } from "../../stores/workspace";
import "./Inspector.css";

const TABS = [
  { id: "row", label: "Row", icon: "columns" as const },
  { id: "ddl", label: "DDL", icon: "code" as const },
  { id: "info", label: "Info", icon: "info" as const },
];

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
        <EmptyState
          icon="info"
          title="Nothing selected"
          description="Select a row in the grid or a table in the explorer to inspect it here."
        />
      </div>
    </aside>
  );
}
