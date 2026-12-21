import { ContextTabs, Icon, Tooltip } from "@quak/ui";
import { useWorkspace, type WorkspaceTab } from "../../stores/workspace";
import "./EditorTabs.css";

function tabIcon(tab: WorkspaceTab) {
  return tab.kind === "editor" ? "terminal" : tab.kind === "schema" ? "columns" : "table";
}

/** Tab strip for open documents (query editors, table viewers). */
export function EditorTabs(props: { onClose?: (id: string) => void }) {
  const ws = useWorkspace();

  return (
    <div class="editor-tabs">
      <ContextTabs
        class="editor-tabs-list"
        label="Open editors"
        tabs={ws.state.tabs.map((tab) => ({
          id: tab.id,
          label: tab.title,
          icon: tabIcon(tab),
          dirty: tab.dirty,
        }))}
        active={ws.state.activeTabId}
        onChange={ws.setActiveTab}
        onClose={props.onClose ?? ws.closeTab}
        showClose
      />
      <Tooltip content="New query tab" keys="Cmd+T">
        <button
          type="button"
          class="editor-tabs-new"
          aria-label="New query tab"
          onClick={() => ws.openTab("editor")}
        >
          <Icon name="plus" size={14} />
        </button>
      </Tooltip>
    </div>
  );
}
