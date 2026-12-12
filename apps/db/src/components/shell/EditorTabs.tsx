import { For } from "solid-js";
import { cx, Icon, Tooltip } from "@quak/ui";
import { useWorkspace, type WorkspaceTab } from "../../stores/workspace";
import "./EditorTabs.css";

function tabIcon(tab: WorkspaceTab) {
  return tab.kind === "editor" ? "terminal" : tab.kind === "schema" ? "columns" : "table";
}

/** Tab strip for open documents (query editors, table viewers). */
export function EditorTabs() {
  const ws = useWorkspace();

  return (
    <div class="editor-tabs">
      <div class="editor-tabs-list" role="tablist" aria-label="Open editors">
        <For each={ws.state.tabs}>
          {(tab) => (
            <div
              role="tab"
              aria-selected={tab.id === ws.state.activeTabId}
              class={cx("editor-tab", tab.id === ws.state.activeTabId && "editor-tab-active")}
              onClick={() => ws.setActiveTab(tab.id)}
              onAuxClick={(e) => {
                // Middle-click closes.
                if (e.button === 1) ws.closeTab(tab.id);
              }}
            >
              <Icon name={tabIcon(tab)} size={13} />
              <span class="editor-tab-title">{tab.title}</span>
              {tab.dirty && <span class="editor-tab-dirty" aria-label="Unsaved changes" />}
              <button
                type="button"
                class="editor-tab-close"
                aria-label={`Close ${tab.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  ws.closeTab(tab.id);
                }}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          )}
        </For>
      </div>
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
