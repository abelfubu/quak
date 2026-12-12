import { Show } from "solid-js";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useExplorer } from "../../stores/explorer";
import { useWorkspace } from "../../stores/workspace";
import { SidebarConnections } from "../explorer/SidebarConnections";
import { SidebarExplorer } from "../explorer/SidebarExplorer";
import { SavedQueriesSidebar } from "../editor/SavedQueriesSidebar";
import "./Sidebar.css";

/**
 * Left sidebar (design: aside). Two views:
 * - connections list (no connection selected)
 * - tables of the selected connection (explorer)
 */
export function Sidebar() {
  const keys = useKeybinds();
  const explorer = useExplorer();
  const ws = useWorkspace();
  const editingSql = () =>
    ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId)?.kind === "editor";

  return (
    <aside class="sidebar" onClick={() => keys.setScope("sidebar")} aria-label="Workspace sidebar">
      <div class="sidebar-body">
        <Show when={explorer.state.selection.connId} fallback={<SidebarConnections />}>
          <Show when={editingSql() || ws.state.sidebarView === "history"} fallback={<SidebarExplorer />}>
            <SavedQueriesSidebar />
          </Show>
        </Show>
      </div>
    </aside>
  );
}
