import { For } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import "./ContextTabs.css";

export interface ContextTabItem {
  id: string;
  label: string;
  icon: IconName;
  badge?: number | string;
  shortcut?: string;
  dirty?: boolean;
  tone?: "neutral" | "pending" | "success" | "danger";
}

export interface ContextTabsProps {
  tabs: ContextTabItem[];
  active: string | null;
  onChange: (id: string) => void;
  onClose?: (id: string) => void;
  showClose?: boolean;
  label: string;
  class?: string;
}

/** Rounded context tabs shared by suite sources, queues, and query editors. */
export function ContextTabs(props: ContextTabsProps) {
  let list!: HTMLDivElement;
  function focusTab(index: number) {
    const tab = props.tabs[(index + props.tabs.length) % props.tabs.length];
    if (!tab) return;
    props.onChange(tab.id);
    list.querySelector<HTMLButtonElement>(`[data-context-tab="${tab.id}"]`)?.focus();
  }
  return (
    <div ref={list} class={cx("context-tabs", props.class)} role="tablist" aria-label={props.label}
      onKeyDown={(event) => {
        const current = props.tabs.findIndex((tab) => tab.id === props.active);
        if (event.key === "ArrowRight") { event.preventDefault(); focusTab(current + 1); }
        else if (event.key === "ArrowLeft") { event.preventDefault(); focusTab(current - 1); }
        else if (event.key === "Delete" && props.active && props.onClose) { event.preventDefault(); props.onClose(props.active); }
      }}>
      <For each={props.tabs}>{(tab) => (
        <div class={cx("context-tab", tab.id === props.active && "context-tab-active")}
          onAuxClick={(event) => { if (event.button === 1) props.onClose?.(tab.id); }}>
          <button type="button" role="tab" data-context-tab={tab.id} tabIndex={tab.id === props.active ? 0 : -1}
            aria-selected={tab.id === props.active} class="context-tab-select"
            title={props.onClose ? "Middle-click or press Delete to close" : undefined}
            onClick={() => props.onChange(tab.id)}>
            <Icon name={tab.icon} size={14} />
            {tab.shortcut && <span class="context-tab-shortcut">{tab.shortcut}</span>}
            <span class="context-tab-label">{tab.label}</span>
            {tab.dirty && <span class="context-tab-dirty" aria-label="Unsaved changes" />}
            {tab.badge !== undefined && <span class={cx("context-tab-badge", `context-tab-badge-${tab.tone ?? "neutral"}`)}>{tab.badge}</span>}
          </button>
          {props.showClose && props.onClose && <button type="button" class="context-tab-close" aria-label={`Close ${tab.label}`}
            onClick={() => props.onClose?.(tab.id)}><Icon name="close" size={12} /></button>}
        </div>
      )}</For>
    </div>
  );
}
