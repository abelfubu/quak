import type { JSX } from "solid-js";
import { cx } from "./cx";
import { Kbd } from "./Kbd";
import "./Tooltip.css";

export interface TooltipProps {
  content: string;
  /** Optional keybind shown as keycaps next to the text. */
  keys?: string;
  position?: "top" | "bottom" | "left" | "right";
  children: JSX.Element;
  class?: string;
}

/** CSS-only tooltip (hover + focus-within, 400ms delay). */
export function Tooltip(props: TooltipProps) {
  return (
    <span class={cx("tooltip-wrap", `tooltip-${props.position ?? "top"}`, props.class)}>
      {props.children}
      <span class="tooltip" role="tooltip">
        {props.content}
        {props.keys && <Kbd keys={props.keys} size="sm" />}
      </span>
    </span>
  );
}
