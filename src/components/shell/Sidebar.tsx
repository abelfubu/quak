import { Show } from "solid-js";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useExplorer } from "../../stores/explorer";
import { SidebarConnections } from "../explorer/SidebarConnections";
import { SidebarExplorer } from "../explorer/SidebarExplorer";
import "./Sidebar.css";

/**
 * Left sidebar (design: aside). Two views:
 * - connections list (no connection selected)
 * - tables of the selected connection (explorer)
 */
export function Sidebar() {
  const keys = useKeybinds();
  const explorer = useExplorer();

  return (
    <aside class="sidebar" onClick={() => keys.setScope("sidebar")} aria-label="Explorer">
      <div class="sidebar-body">
        <Show when={explorer.state.selection.connId} fallback={<SidebarConnections />}>
          <SidebarExplorer />
        </Show>
      </div>
    </aside>
  );
}
