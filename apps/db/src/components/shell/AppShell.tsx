import { createEffect, createSignal, on, Show } from "solid-js";
import { SplitPane, ToastHost } from "@quak/ui";
import { toast } from "../../lib/toast";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useWorkspace, type FocusSection } from "../../stores/workspace";
import { useExplorer } from "../../stores/explorer";
import { useEdits } from "../../stores/edits";
import { EditorArea } from "./EditorArea";
import { EditorTabs } from "./EditorTabs";
import { Inspector } from "./Inspector";
import { ConnectionManager } from "../connections/ConnectionManager";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { CommandPalette } from "./CommandPalette";
import { KeybindSheet } from "./KeybindSheet";
import { SettingsModal } from "../settings/SettingsModal";
import "./AppShell.css";

/** Full application layout + global shell commands. */
export function AppShell() {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const explorer = useExplorer();
  const edits = useEdits();
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  let paletteReturnFocus: HTMLElement | null = null;

  function openPalette() {
    paletteReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPaletteOpen(true);
  }

  function closePalette() {
    setPaletteOpen(false);
    queueMicrotask(() => {
      if (paletteReturnFocus?.isConnected) paletteReturnFocus.focus();
    });
  }

  function openPendingReview() {
    const active = ws.state.tabs.find((tab) => tab.id === ws.state.activeTabId);
    const ref = active?.tableRef;
    const target =
      edits.state.find(
        (edit) =>
          edit.connId === ref?.connId && edit.schema === ref?.schema && edit.table === ref?.table,
      ) ?? edits.state[0];
    if (!target) {
      toast.show("No pending edits");
      return;
    }
    ws.openTab(
      "edits",
      `${target.schema}.${target.table} • ${edits.forTable(target).length} edits`,
      target,
    );
  }

  // Connection manager is a full-width page until a connection is selected.
  const inManager = () => !explorer.state.selection.connId;

  // Leaving insert mode (Esc) returns focus scope to the editor surface.
  createEffect(
    on(keys.mode, (mode, prev) => {
      if (prev === "insert" && mode === "normal") keys.setScope("editor");
    }),
  );

  // Entering the manager page activates its keybind scope.
  createEffect(
    on(inManager, (manager) => {
      if (manager) keys.setScope("connections");
    }),
  );

  function focusSection(section: FocusSection) {
    if (section === "inspector") ws.setInspectorTab(ws.state.inspectorTab);
    ws.requestFocus(section);
  }

  function focusSidebar() {
    if (!ws.state.sidebarVisible) ws.toggleSidebar();
    ws.syncSidebar();
    ws.requestFocus("sidebar");
    keys.setScope("sidebar");
  }

  function focusMain() {
    if (ws.state.activeTabId) focusSection("editor");
  }

  useRegisterCommands(
    {
      id: "help.open",
      title: "Show keybindings",
      group: "Global",
      keys: "?",
      run: () => {
        setHelpOpen(true);
      },
    },
    {
      id: "settings.open",
      title: "Open settings",
      group: "Global",
      keys: "Cmd+,",
      modes: ["normal", "insert", "visual"],
      run: () => {
        setSettingsOpen(true);
      },
    },
    {
      id: "palette.open",
      title: "Open command palette",
      group: "Global",
      keys: "Cmd+P",
      modes: ["normal", "insert", "visual"],
      run: openPalette,
    },
    {
      id: "edits.review-global",
      title: "Review pending edits",
      group: "Edits",
      keys: "Cmd+Shift+E",
      modes: ["normal", "insert", "visual"],
      run: openPendingReview,
    },
    {
      id: "sidebar.toggle",
      title: "Toggle sidebar",
      group: "Global",
      keys: "Cmd+B",
      modes: ["normal", "insert", "visual"],
      run: () => {
        ws.toggleSidebar();
        // Keyboard flow: opening the sidebar focuses it; closing returns to the editor.
        if (ws.state.sidebarVisible) {
          ws.requestFocus("sidebar");
          keys.setScope("sidebar");
        } else {
          keys.setScope("editor");
        }
      },
    },
    {
      id: "sidebar.focus",
      title: "Focus current sidebar",
      group: "Global",
      keys: "Cmd+Shift+B",
      modes: ["normal", "insert", "visual"],
      run: focusSidebar,
    },
    {
      id: "navigation.sidebar",
      title: "Focus sidebar",
      group: "Focus",
      keys: "Ctrl+H",
      modes: ["normal", "insert", "visual"],
      run: focusSidebar,
    },
    {
      id: "navigation.main",
      title: "Focus main tab view",
      group: "Focus",
      keys: "Ctrl+L",
      modes: ["normal", "insert", "visual"],
      run: focusMain,
    },
    {
      id: "editor.focus",
      title: "Focus editor or grid",
      group: "Focus",
      keys: "Cmd+1",
      modes: ["normal", "insert", "visual"],
      run: () => focusSection("editor"),
    },
    {
      id: "results.focus",
      title: "Focus query results",
      group: "Focus",
      keys: "Cmd+2",
      modes: ["normal", "insert", "visual"],
      run: () => focusSection("results"),
    },
    {
      id: "inspector.focus",
      title: "Focus row inspector",
      group: "Focus",
      keys: "Cmd+3",
      modes: ["normal", "insert", "visual"],
      run: () => focusSection("inspector"),
    },
    {
      id: "inspector.toggle",
      title: "Toggle inspector",
      group: "Global",
      keys: "Cmd+I",
      modes: ["normal", "insert", "visual"],
      run: () => ws.toggleInspector(),
    },
    {
      id: "tab.new",
      title: "New query tab",
      group: "Global",
      keys: "Cmd+T",
      modes: ["normal", "insert", "visual"],
      run: () => ws.openTab("editor"),
    },
    {
      id: "tab.close",
      title: "Close current tab",
      group: "Global",
      keys: "Cmd+W",
      modes: ["normal", "insert", "visual"],
      run: () => {
        if (ws.state.activeTabId) ws.closeTab(ws.state.activeTabId);
      },
    },
    {
      id: "tab.next",
      title: "Next tab",
      group: "Global",
      keys: "Shift+L",
      modes: ["normal", "visual"],
      run: () => ws.stepTab(1),
    },
    {
      id: "tab.prev",
      title: "Previous tab",
      group: "Global",
      keys: "Shift+H",
      modes: ["normal", "visual"],
      run: () => ws.stepTab(-1),
    },
    {
      id: "connections.home",
      title: "Back to connections",
      group: "Connections",
      keys: "Cmd+N",
      modes: ["normal", "insert", "visual"],
      run: () => explorer.select(null),
    },
  );

  return (
    <div class="app-shell">
      <TopBar />
      <div class="app-shell-main">
        <Show when={!inManager()} fallback={<ConnectionManager />}>
          <div class="app-shell-content">
            <SplitPane
              initial={280}
              min={180}
              max={480}
              collapsed={!ws.state.sidebarVisible}
              first={<Sidebar />}
              second={
                <SplitPane
                  side="second"
                  initial={320}
                  min={220}
                  max={520}
                  collapsed={!ws.state.inspectorVisible}
                  first={
                    <div class="app-shell-editor">
                      <Show when={ws.state.openedAnything} fallback={<WelcomeBack />}>
                        <EditorTabs />
                        <EditorArea />
                      </Show>
                    </div>
                  }
                  second={<Inspector />}
                />
              }
            />
          </div>
        </Show>
      </div>
      <StatusBar />
      <ToastHost toaster={toast} />
      <KeybindSheet open={helpOpen()} onClose={() => setHelpOpen(false)} />
      <CommandPalette open={paletteOpen()} onClose={closePalette} />
  <SettingsModal open={settingsOpen()} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

/** Center shown when a connection is selected but no tab is open yet. */
function WelcomeBack() {
  const ws = useWorkspace();
  return (
    <div class="welcome">
      <div class="welcome-logo">quak db</div>
      <p class="welcome-tagline">Keyboard-first PostgreSQL client</p>
      <p class="welcome-tagline">
        Pick a table in the explorer, or <a onClick={() => ws.openTab("editor")}>open a query</a>.
      </p>
    </div>
  );
}
