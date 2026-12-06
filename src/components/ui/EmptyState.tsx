import type { JSX } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import "./EmptyState.css";

export interface EmptyStateProps {
  icon?: IconName;
  title: string;
  description?: string;
  /** Actions (buttons) rendered under the text. */
  children?: JSX.Element;
  class?: string;
}

export function EmptyState(props: EmptyStateProps) {
  return (
    <div class={cx("empty-state", props.class)}>
      {props.icon && <Icon name={props.icon} size={32} class="empty-state-icon" />}
      <p class="empty-state-title">{props.title}</p>
      {props.description && <p class="empty-state-desc">{props.description}</p>}
      {props.children && <div class="empty-state-actions">{props.children}</div>}
    </div>
  );
}
