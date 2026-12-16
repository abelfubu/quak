import { createMemo, Show } from "solid-js";
import { QuakLogo, ProductLabel, startWindowDrag } from "@quak/ui";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import "./TopBar.css";

/**
 * Top bar (design: header h-10): Quak db wordmark + selected connection
 * indicator. Uses the shared quak suite wordmark.
 */
export function TopBar() {
  const conns = useConnections();
  const explorer = useExplorer();

  const selected = createMemo(() =>
    conns.state.connections.find((c) => c.config.id === explorer.state.selection.connId),
  );

  return (
    <header class="topbar" onMouseDown={startWindowDrag}>
      <div class="topbar-brand">
        <QuakLogo class="topbar-logo" label="quak db" /><ProductLabel>db</ProductLabel>
      </div>
      <Show when={!selected()}>
        <span class="topbar-sep" aria-hidden="true">
          /
        </span>
        <span class="topbar-breadcrumb mono">Connections</span>
      </Show>
      <Show when={selected()}>
        {(conn) => (
          <>
            <span class="topbar-sep" aria-hidden="true">
              /
            </span>
            <div class="topbar-connection">
              <span
                class={
                  conn().status === "connected" ? "topbar-dot topbar-dot-on" : "topbar-dot"
                }
                role="status"
                aria-label={conn().status === "connected" ? "Database connected" : "Disconnected"}
              />
              <span class="topbar-conn-name">{conn().config.name}</span>
              <Show when={conn().status !== "connected"}>
                <span class="topbar-conn-off">{conn().status}</span>
              </Show>
            </div>
          </>
        )}
      </Show>
    </header>
  );
}
