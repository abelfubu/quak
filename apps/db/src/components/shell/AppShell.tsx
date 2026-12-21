import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { SplitPane, ToastHost, UpdateNotice, ConfirmModal, betaChannelVersion } from "@quak/ui";
import { getVersion } from "@tauri-apps/api/app";
import { toast } from "../../lib/toast";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useWorkspace, type FocusSection } from "../../stores/workspace";
import { useExplorer } from "../../stores/explorer";
import { useEdits } from "../../stores/edits";
import { useConnections } from "../../stores/connections";
import { useQueries } from "../../stores/queries";
import { DB_DEEP_LINK_EVENT, parseDbDeepLink } from "../../lib/deepLinks";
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
  const connections = useConnections();
  const queries = useQueries();
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [closeTabId, setCloseTabId] = createSignal<string | null>(null);
 const [appVersion, setAppVersion] = createSignal("0.1.0-beta.0");
  let paletteReturnFocus: HTMLElement | null = null;
  let deepLinkQueue = Promise.resolve();

  function requestCloseTab(id: string) {
    const tab = ws.state.tabs.find((item) => item.id === id);
    if (tab?.kind === "editor" && tab.dirty) setCloseTabId(id);
    else ws.closeTab(id);
  }

  function confirmCloseTab() {
    const id = closeTabId();
    setCloseTabId(null);
    if (id) ws.closeTab(id);
  }

  async function openDeepLink(raw: string) {
    const target = parseDbDeepLink(raw);
    const saved = target.savedQueryId ? queries.saved.find((query) => query.id === target.savedQueryId) : undefined;
    if (target.savedQueryId && !saved) throw new Error(`Saved query not found: ${target.savedQueryId}`);
    if (saved?.scope.kind === "connection" && saved.scope.connectionId !== target.connectionId) {
      throw new Error(`${saved.name} belongs to another connection`);
    }

    let connection = connections.find(target.connectionId);
    if (!connection) {
      // File-managed connections load asynchronously during a cold start.
      await connections.loadConfig();
      connection = connections.find(target.connectionId);
    }
    if (!connection) throw new Error(`Connection not found: ${target.connectionId}`);
    if (connection.status !== "connected") {
      await connections.connect(connection.config);
      connection = connections.find(target.connectionId);
    }
    if (connection?.status !== "connected") {
      throw new Error(connection?.error ?? `Could not connect to ${target.connectionId}`);
    }

    explorer.select(target.connectionId);
    if (saved) {
      ws.openTab("editor", saved.name, undefined, {
        sql: saved.sql,
        connId: target.connectionId,
        savedId: saved.id,
      });
      ws.requestFocus("editor");
      keys.setScope("editor");
      ws.setStatus({ feedback: `Opened ${saved.name} — not executed` });
      toast.show(`Opened ${saved.name}. Query was not executed.`);
    } else {
      queueMicrotask(() => {
        ws.requestFocus("sidebar");
        keys.setScope("sidebar");
      });
      ws.setStatus({ feedback: `Opened ${connection.config.name}` });
    }
  }

  function queueDeepLink(raw: string) {
    deepLinkQueue = deepLinkQueue.then(() => openDeepLink(raw)).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      ws.setStatus({ feedback: message });
      toast.error(message);
    });
  }

  onMount(() => {
    void getVersion().then((version) => setAppVersion(betaChannelVersion(version))).catch(() => undefined);
    const onLocalDeepLink = (event: Event) => {
      const url = (event as CustomEvent<unknown>).detail;
      if (typeof url === "string") queueDeepLink(url);
    };
    window.addEventListener(DB_DEEP_LINK_EVENT, onLocalDeepLink);
    let unlisten: (() => void) | undefined;
    let disposed = false;

    if (!window.__QUAK_E2E__ && "__TAURI_INTERNALS__" in window) {
      void (async () => {
        const { getCurrent, onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
        if (disposed) return;
        unlisten = await onOpenUrl((urls) => urls.forEach(queueDeepLink));
        if (disposed) {
          unlisten();
          return;
        }
        const initial = await getCurrent();
        initial?.forEach(queueDeepLink);
      })().catch((error: unknown) => toast.error(`Deep link setup: ${String(error)}`));
    }

    onCleanup(() => {
      disposed = true;
      window.removeEventListener(DB_DEEP_LINK_EVENT, onLocalDeepLink);
      unlisten?.();
    });
  });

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
        if (ws.state.activeTabId) requestCloseTab(ws.state.activeTabId);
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
                        <EditorTabs onClose={requestCloseTab} />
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
  <SettingsModal open={settingsOpen()} onClose={() => setSettingsOpen(false)} currentVersion={appVersion()} />
 <ConfirmModal
 open={closeTabId() !== null}
 title="Close unsaved query?"
 message="This query has unsaved changes. Close it without saving?"
 confirmLabel="Close without saving"
 danger
 onClose={() => setCloseTabId(null)}
 onConfirm={confirmCloseTab}
 />
 <UpdateNotice currentVersion={appVersion()} />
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
