import {
  createContext,
  useContext,
  type JSX,
} from "solid-js";
import { createStore } from "solid-js/store";
import type { CellValue, QueryColumn } from "../lib/sql";
import type { SelectedColumn } from "../lib/schema";
import type { PlanNode } from "../lib/queryPlan";

export type TabKind = "editor" | "table" | "edits" | "schema";
export type SidebarView = "explorer" | "connections" | "history";
export type InspectorTab = "row" | "column" | "ddl" | "info" | "plan";
export type FocusSection = "sidebar" | "editor" | "results" | "inspector";

export interface WorkspaceTab {
  id: string;
  kind: TabKind;
  title: string;
  dirty: boolean;
  /** Table tabs: qualified name for the grid slice. */
  tableRef?: { connId: string; schema: string; table: string };
  /** Editor tabs keep their SQL while the component unmounts between tabs. */
  query?: { connId: string; sql: string; savedId?: string };
}

export interface WorkspaceState {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  sidebarVisible: boolean;
  sidebarView: SidebarView;
  inspectorVisible: boolean;
  inspectorTab: InspectorTab;
  /** True once any tab has been opened — center switches from connection overview to tabs. */
  openedAnything: boolean;
  /** Cross-feature focus requests use one command-aware mechanism. */
  focusRequest: { id: number; section: FocusSection };
  /** Increment after committing edits so the data tab reloads. */
  tableRefreshRequest: number;
  /** Active grid row, shared with the row inspector. */
  selectedRow: { columns: QueryColumn[]; values: CellValue[] } | null;
  /** Active EXPLAIN operator, shared with the node inspector. */
  selectedPlanNode: PlanNode | null;
  /** Active table column, shared with the schema inspector. */
  selectedColumn: SelectedColumn | null;
  /** Active Monaco Vim mode; other sections display the keybind manager mode. */
  vimMode: string;
  /** Status bar: cursor/row position + transient feedback ("Ready", "Copied…"). */
  status: { position: string; feedback: string };
}

function createWorkspaceStore() {
  let counter = 0;
  const [state, setState] = createStore<WorkspaceState>({
    tabs: [],
    activeTabId: null,
    sidebarVisible: true,
    sidebarView: "explorer",
    inspectorVisible: false,
    inspectorTab: "row",
    openedAnything: false,
    focusRequest: { id: 0, section: "editor" },
    tableRefreshRequest: 0,
    selectedRow: null,
    selectedPlanNode: null,
    selectedColumn: null,
    vimMode: "normal",
    status: { position: "", feedback: "Ready" },
  });

  const resetPreview = () => {
    const hadPreview = Boolean(state.selectedRow || state.selectedPlanNode || state.selectedColumn);
    setState("selectedRow", null);
    setState("selectedPlanNode", null);
    setState("selectedColumn", null);
    if (hadPreview) {
      setState("inspectorTab", "row");
      setState("inspectorVisible", false);
    }
  };

  const openTab = (
    kind: TabKind,
    title?: string,
    tableRef?: WorkspaceTab["tableRef"],
    query?: WorkspaceTab["query"],
  ) => {
    // Re-focus an already-open table tab instead of duplicating it.
    if (tableRef) {
      const existing = state.tabs.find(
        (t) =>
          t.kind === kind &&
          t.tableRef?.connId === tableRef.connId &&
          t.tableRef?.schema === tableRef.schema &&
          t.tableRef?.table === tableRef.table,
      );
      if (existing) {
        resetPreview();
        setState("activeTabId", existing.id);
        return;
      }
    }
    const id = `tab-${++counter}`;
    const tab: WorkspaceTab = {
      id,
      kind,
      title: title ?? (kind === "editor" ? `Query ${counter}` : "table"),
      dirty: false,
      tableRef,
      query: kind === "editor" ? query ?? { connId: "", sql: "" } : undefined,
    };
    setState("tabs", state.tabs.length, tab);
    resetPreview();
    setState("activeTabId", id);
    setState("openedAnything", true);
    setState("sidebarView", kind === "editor" ? "history" : "explorer");
  };

  const closeTab = (id: string) => {
    const idx = state.tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const wasActive = state.activeTabId === id;
    if (wasActive) resetPreview();
    setState("tabs", (tabs) => tabs.filter((t) => t.id !== id));
    if (wasActive) {
      const neighbor = state.tabs[Math.min(idx, state.tabs.length - 1)];
      setState("activeTabId", neighbor?.id ?? null);
      setState("sidebarView", neighbor?.kind === "editor" ? "history" : "explorer");
    }
  };

  const stepTab = (delta: 1 | -1) => {
    if (state.tabs.length === 0) return;
    const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
    const next = state.tabs[(idx + delta + state.tabs.length) % state.tabs.length];
    resetPreview();
    setState("activeTabId", next.id);
    setState("sidebarView", next.kind === "editor" ? "history" : "explorer");
    const section: FocusSection = next.kind === "table" ? "results" : "editor";
    setState("focusRequest", (request) => ({ id: request.id + 1, section }));
  };

  const setActiveTab = (id: string) => {
    resetPreview();
    setState("activeTabId", id);
    const tab = state.tabs.find((tab) => tab.id === id);
    if (tab) setState("sidebarView", tab.kind === "editor" ? "history" : "explorer");
  };
  const markDirty = (id: string, dirty: boolean) => {
    const idx = state.tabs.findIndex((t) => t.id === id);
    if (idx !== -1) setState("tabs", idx, "dirty", dirty);
  };

  const updateQuery = (id: string, patch: Partial<NonNullable<WorkspaceTab["query"]>>) => {
    const idx = state.tabs.findIndex((tab) => tab.id === id && tab.kind === "editor");
    if (idx === -1) return;
    setState("tabs", idx, "query", (query) => ({ connId: "", sql: "", ...query, ...patch }));
  };

  const renameTab = (id: string, title: string) => {
    const idx = state.tabs.findIndex((tab) => tab.id === id);
    if (idx !== -1) setState("tabs", idx, "title", title);
  };

  const toggleSidebar = (view?: SidebarView) => {
    if (view && (state.sidebarView !== view || !state.sidebarVisible)) {
      setState("sidebarView", view);
      setState("sidebarVisible", true);
    } else {
      setState("sidebarVisible", !state.sidebarVisible);
    }
  };

  const toggleInspector = () => setState("inspectorVisible", !state.inspectorVisible);
  const setInspectorTab = (tab: InspectorTab) => {
    setState("inspectorTab", tab);
    setState("inspectorVisible", true);
  };

  return {
    state,
    openTab,
    closeTab,
    stepTab,
    setActiveTab,
    markDirty,
    updateQuery,
    renameTab,
    toggleSidebar,
    setSidebarView(view: SidebarView) {
      setState("sidebarView", view);
    },
    toggleInspector,
    setInspectorTab,
    selectRow(row: WorkspaceState["selectedRow"]) {
      setState("selectedRow", row);
      if (row) {
        setState("selectedPlanNode", null);
        setState("selectedColumn", null);
        if (state.inspectorTab === "plan" || state.inspectorTab === "column") setState("inspectorTab", "row");
      }
    },
    selectPlanNode(node: PlanNode | null) {
      // Solid stores merge replacements into the previous object. Clone domain
      // nodes so selection never mutates the parsed plan's preorder list.
      setState("selectedPlanNode", node ? { ...node } : null);
      if (node) {
        setState("selectedRow", null);
        setState("selectedColumn", null);
        if (state.inspectorTab === "column") setState("inspectorTab", "plan");
      }
    },
    selectColumn(column: SelectedColumn | null) {
      setState("selectedColumn", column ? { ...column, column: { ...column.column }, indexes: [...column.indexes] } : null);
      if (column) {
        setState("selectedRow", null);
        setState("selectedPlanNode", null);
        setState("inspectorTab", "column");
        setState("inspectorVisible", true);
      }
    },
    requestFocus(section: FocusSection) {
      setState("focusRequest", (request) => ({ id: request.id + 1, section }));
    },
    requestTableRefresh() {
      setState("tableRefreshRequest", (n) => n + 1);
    },
    setStatus(status: Partial<WorkspaceState["status"]>) {
      setState("status", status);
    },
    setVimMode(mode: string) {
      setState("vimMode", mode);
    },
    renameSavedQuery(savedId: string, name: string) {
      setState(
        "tabs",
        (tab) => tab.query?.savedId === savedId,
        "title",
        name,
      );
    },
  };
}

export type Workspace = ReturnType<typeof createWorkspaceStore>;

const WorkspaceContext = createContext<Workspace>();

export function WorkspaceProvider(props: { children: JSX.Element }) {
  const ws = createWorkspaceStore();
  return <WorkspaceContext.Provider value={ws}>{props.children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): Workspace {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ws;
}
