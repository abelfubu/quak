import { For } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import "./Tabs.css";

export interface TabItem {
  id: string;
  label: string;
  icon?: IconName;
  /** Count pill (e.g. number of columns). */
  badge?: number | string;
}

export interface TabsProps {
  tabs: TabItem[];
  active: string;
  onChange: (id: string) => void;
  size?: "md" | "sm";
  class?: string;
  label?: string;
}

/** Underline tabs (editor area, inspector sections). Arrow keys move focus. */
export function Tabs(props: TabsProps) {
  let list!: HTMLDivElement;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const idx = props.tabs.findIndex((t) => t.id === props.active);
    const next =
      e.key === "ArrowRight"
        ? props.tabs[(idx + 1) % props.tabs.length]
        : props.tabs[(idx - 1 + props.tabs.length) % props.tabs.length];
    props.onChange(next.id);
    list.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus();
  };

  return (
    <div
      ref={list}
      class={cx("tabs", props.size === "sm" && "tabs-sm", props.class)}
      role="tablist"
      aria-label={props.label ?? "Sections"}
      onKeyDown={onKeyDown}
    >
      <For each={props.tabs}>
        {(tab) => (
          <button
            type="button"
            role="tab"
            data-tab={tab.id}
            aria-selected={tab.id === props.active}
            class={cx("tab", tab.id === props.active && "tab-active")}
            onClick={() => props.onChange(tab.id)}
          >
            {tab.icon && <Icon name={tab.icon} size={14} />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && <span class="tab-badge">{tab.badge}</span>}
          </button>
        )}
      </For>
    </div>
  );
}
