import { createEffect, createMemo, createSignal, on, Show } from "solid-js";
import { Button, Kbd, Menu, Tree, type MenuEntry, type TreeNode } from "@quak/ui";
import { formatUptime } from "../../lib/format";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useConnections, type ConnectionState } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useWorkspace } from "../../stores/workspace";
import "./SidebarConnections.css";

/**
 * Sidebar, connections view (design: connection_manager). Lists every known
 * connection; selecting one switches the sidebar to its tables
 * (SidebarExplorer). Keyboard: j/k move, Enter/o/h select, n new.
 */
export function SidebarConnections() {
  const conns = useConnections();
  const explorer = useExplorer();
  const ws = useWorkspace();
  const [menu, setMenu] = createSignal<{ x: number; y: number; conn: ConnectionState } | null>(
    null,
  );
  let treeEl: HTMLDivElement | undefined;

  const nodes = createMemo<TreeNode[]>(() =>
    conns.state.connections.map((c) => ({
      id: c.config.id,
      label: c.config.name,
      icon: "plug",
      depth: 0,
      hasChildren: false,
      expanded: false,
      meta:
        c.status === "connected"
          ? formatUptime(c.connectedAt ?? Date.now())
          : c.status === "connecting"
            ? "…"
            : "offline",
    })),
  );

  const open = (node: TreeNode) => explorer.select(node.id);

  // Status bar: "Connection i/n".
  createEffect(() => {
    const list = conns.state.connections;
    const idx = list.findIndex((c) => c.config.id === explorer.state.selection.connId);
    ws.setStatus({ position: idx >= 0 ? `Connection ${idx + 1}/${list.length}` : "" });
  });

  // Forget caches if the selected connection is removed.
  createEffect(() => {
    const sel = explorer.state.selection.connId;
    if (sel && !conns.state.connections.some((c) => c.config.id === sel)) {
      explorer.forgetConnection(sel);
    }
  });

  // Shared focus command → focus the list.
  createEffect(
    on(() => ws.state.focusRequest.id, () => {
      if (ws.state.focusRequest.section === "sidebar") {
        (treeEl ?? document.querySelector<HTMLElement>(".sidebar button"))?.focus();
      }
    }, { defer: true }),
  );

  const menuItems = (conn: ConnectionState): MenuEntry[] => [
    {
      label: "Edit",
      icon: "pencil",
      action: () => conns.openModal(conn.config),
    },
    {
      label: "Disconnect",
      icon: "plug",
      danger: true,
      disabled: conn.status !== "connected",
      action: () => {
        explorer.forgetConnection(conn.config.id);
        void conns.disconnect(conn.config.id);
      },
    },
  ];

  useRegisterCommands({
    id: "connections.new",
    title: "New connection",
    group: "Connections",
    keys: "n",
    scope: "sidebar",
    hint: true,
    run: () => conns.openModal(),
  });

  return (
    <Show
      when={conns.state.connections.length > 0}
      fallback={
        <div class="sconn-empty">
          <div class="sconn-empty-card">
            <p class="sconn-empty-title">No active connection</p>
            <p class="sconn-empty-body">
              Establish a secure session to a database to start querying.
            </p>
            <Button variant="primary" icon="plus" onClick={() => conns.openModal()}>
              New Connection
            </Button>
            <span class="sconn-empty-hint">
              <Kbd keys="n" size="sm" /> to connect
            </span>
          </div>
        </div>
      }
    >
      <div class="sconn-header">
        <span class="sconn-title">Connections</span>
        <span class="sconn-count mono">{conns.state.connections.length}</span>
      </div>
      <Tree
        ref={(el) => (treeEl = el)}
        nodes={nodes()}
        selectedId={explorer.state.selection.connId}
        onSelect={() => setMenu(null)}
        onToggle={() => {}}
        onActivate={open}
        onContextMenu={(node, x, y) => {
          const conn = conns.state.connections.find((c) => c.config.id === node.id);
          if (conn) setMenu({ x, y, conn });
        }}
      />
      <Show when={menu()}>
        {(m) => <Menu items={menuItems(m().conn)} x={m().x} y={m().y} onClose={() => setMenu(null)} />}
      </Show>
    </Show>
  );
}
