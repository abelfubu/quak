import { Match, Show, Switch } from "solid-js";
import { Button, KbdHint } from "@quak/ui";
import { TableWorkspace } from "../grid/TableWorkspace";
import { PendingEditsReview } from "../edits/PendingEditsReview";
import { QueryEditor } from "../editor/QueryEditor";
import { SchemaWorkspace } from "../schema/SchemaWorkspace";
import { useWorkspace } from "../../stores/workspace";
import { useKeybinds } from "../../lib/keybinds/manager";
import "./EditorArea.css";

const WELCOME_SHORTCUTS = [
  { keys: "Cmd+T", label: "New query tab" },
  { keys: "Cmd+P", label: "Command palette" },
  { keys: "Cmd+B", label: "Toggle sidebar" },
  { keys: "?", label: "All shortcuts" },
];

function WelcomeScreen() {
  const ws = useWorkspace();
  return (
    <div class="welcome">
      <div class="welcome-logo">quak db</div>
      <p class="welcome-tagline">Keyboard-first PostgreSQL client</p>
      <Button variant="primary" icon="plus" onClick={() => ws.openTab("editor")}>
        New query
      </Button>
      <ul class="welcome-shortcuts">
        {WELCOME_SHORTCUTS.map((s) => (
          <li>
            <KbdHint keys={s.keys} /> {s.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Content of the active tab. */
export function EditorArea() {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const activeTab = () => ws.state.tabs.find((t) => t.id === ws.state.activeTabId);

  return (
    <div class="editor-area" onClick={() => keys.setScope("editor")}>
      <Show when={activeTab()} fallback={<WelcomeScreen />}>
        {(tab) => (
          <Switch>
            <Match when={tab().kind === "editor"}>
              <QueryEditor tabId={tab().id} />
            </Match>
            <Match when={tab().kind === "table"}>
              <Show when={tab().tableRef}>
                {(ref) => (
                  <TableWorkspace
                    tabId={tab().id}
                    connId={ref().connId}
                    schema={ref().schema}
                    table={ref().table}
                  />
                )}
              </Show>
            </Match>
            <Match when={tab().kind === "schema"}>
              <Show when={tab().tableRef}>
                {(ref) => (
                  <SchemaWorkspace
                    tabId={tab().id}
                    connId={ref().connId}
                    schema={ref().schema}
                    table={ref().table}
                  />
                )}
              </Show>
            </Match>
            <Match when={tab().kind === "edits"}>
              <Show when={tab().tableRef}>
                {(ref) => (
                  <PendingEditsReview
                    tabId={tab().id}
                    connId={ref().connId}
                    schema={ref().schema}
                    table={ref().table}
                  />
                )}
              </Show>
            </Match>
          </Switch>
        )}
      </Show>
    </div>
  );
}
