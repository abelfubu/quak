import { cx } from "./cx";
import "./Spinner.css";

export function Spinner(props: { size?: number; class?: string; label?: string }) {
  return (
    <span
      class={cx("spinner", props.class)}
      style={{ width: `${props.size ?? 16}px`, height: `${props.size ?? 16}px` }}
      role="status"
      aria-label={props.label ?? "Loading"}
    />
  );
}
