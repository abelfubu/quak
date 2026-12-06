import { Match, Show, Switch } from "solid-js";
import { Button, EmptyState, KbdHint } from "../ui";
import { useWorkspace } from "../../stores/workspace";
import { useKeybinds } from "../../lib/keybinds/manager";
import "./EditorArea.css";

const WELCOME_SHORTCUTS = [
  { keys: "Cmd+T", label: "New query tab" },
  { keys: "Cmd+K", label: "Command palette" },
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

function EditorPlaceholder() {
  return (
    <EmptyState
      icon="terminal"
      title="SQL editor"
      description="Monaco with vim keybinds and Cmd+K autocomplete lands here (slice 5)."
    />
  );
}

function TablePlaceholder(props: { title: string }) {
  return (
    <EmptyState
      icon="table"
      title={props.title}
      description="The data grid lands here (slice 4)."
    />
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
              <EditorPlaceholder />
            </Match>
            <Match when={tab().kind === "table"}>
              <TablePlaceholder title={tab().title} />
            </Match>
          </Switch>
        )}
      </Show>
    </div>
  );
}
