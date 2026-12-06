import { cx } from "./cx";
import "./StatusDot.css";

/** Connection/activity status indicator. */
export function StatusDot(props: {
  active: boolean;
  size?: "sm" | "md";
  class?: string;
  label?: string;
}) {
  return (
    <span
      class={cx(
        "status-dot",
        props.active && "status-dot-on",
        props.size === "md" && "status-dot-md",
        props.class,
      )}
      role="img"
      aria-label={props.label ?? (props.active ? "Connected" : "Disconnected")}
    />
  );
}
