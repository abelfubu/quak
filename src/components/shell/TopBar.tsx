import { createMemo, Show } from "solid-js";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import "./TopBar.css";

/**
 * Top bar (design: header h-10): Quak db wordmark + selected connection
 * indicator. Logo path from .ai/design/active_table_workspace.
 */
export function TopBar() {
  const conns = useConnections();
  const explorer = useExplorer();

  const selected = createMemo(() =>
    conns.state.connections.find((c) => c.config.id === explorer.state.selection.connId),
  );

  return (
    <header class="topbar" data-tauri-drag-region>
      <div class="topbar-brand">
        <svg
          class="topbar-logo"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M18.5 9.5H21.5L19.5 11.5C18.8 12.2 17.5 12.3 16.5 12C16.2 14.5 14.5 19 9.5 19C5 19 2.5 16.5 2.5 12.5C2.5 11.2 3.2 10.5 4.2 11.2C5.2 11.9 6.5 12 7.8 11.5C8.5 11.2 9 10.5 9.2 9.5C9.4 7.2 11.2 5 14 5C16.5 5 18.2 6.8 18.5 9.5Z" />
          <path d="M7.5 15C9.5 15.5 11.5 14.8 12.5 13.5" />
          <circle cx="15" cy="8.5" r="0.8" fill="currentColor" stroke="none" />
        </svg>
        <span class="topbar-wordmark">Quak db</span>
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
