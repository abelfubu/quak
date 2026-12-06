import { splitProps, type JSX } from "solid-js";
import { cx } from "./cx";
import "./Badge.css";

export interface BadgeProps extends JSX.HTMLAttributes<HTMLSpanElement> {
  /** neutral: type chips (INT, TEXT) · primary: active states ·
      success/warning/error: status · outline: constraint tags (PRIMARY, FK) */
  variant?: "neutral" | "primary" | "success" | "warning" | "error" | "outline";
  mono?: boolean;
}

export function Badge(props: BadgeProps) {
  const [local, rest] = splitProps(props, ["variant", "mono", "class", "children"]);
  return (
    <span
      {...rest}
      class={cx("badge", `badge-${local.variant ?? "neutral"}`, local.mono && "badge-mono", local.class)}
    >
      {local.children}
    </span>
  );
}
