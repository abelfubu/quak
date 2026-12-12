import { cx } from "./cx";
import "./Switch.css";

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  /** Secondary line under the label. */
  hint?: string;
  disabled?: boolean;
  class?: string;
}

export function Switch(props: SwitchProps) {
  return (
    <label class={cx("switch-wrap", props.disabled && "switch-disabled", props.class)}>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        disabled={props.disabled}
        class={cx("switch", props.checked && "switch-on")}
        onClick={() => props.onChange(!props.checked)}
      >
        <span class="switch-thumb" />
      </button>
      {(props.label || props.hint) && (
        <span class="switch-text">
          {props.label && <span class="switch-label">{props.label}</span>}
          {props.hint && <span class="switch-hint">{props.hint}</span>}
        </span>
      )}
    </label>
  );
}
