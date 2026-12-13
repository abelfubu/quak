import { splitProps, type JSX } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import "./Input.css";

export interface InputProps extends JSX.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  icon?: IconName;
  /** Monospace value (hosts, SQL fragments). */
  mono?: boolean;
  /** Rendered after the input inside the field (e.g. a unit or Kbd). */
  suffix?: JSX.Element;
}

let nextId = 0;

export function Input(props: InputProps) {
  const [local, rest] = splitProps(props, [
    "label",
    "error",
    "hint",
    "icon",
    "mono",
    "suffix",
    "class",
    "id",
  ]);
  const id = local.id ?? `input-${++nextId}`;

  return (
    <div class={cx("field", local.error && "field-error", local.class)}>
      {local.label && (
        <label class="field-label" for={id}>
          {local.label}
        </label>
      )}
      <div class="field-box">
        {local.icon && <Icon name={local.icon} size={14} class="field-icon" />}
        <input
          {...rest}
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck={false}
          id={id}
          class={cx("field-input", local.mono && "mono")}
          aria-invalid={local.error ? true : undefined}
        />
        {local.suffix && <span class="field-suffix">{local.suffix}</span>}
      </div>
      {local.error ? (
        <p class="field-msg field-msg-error">{local.error}</p>
      ) : (
        local.hint && <p class="field-msg">{local.hint}</p>
      )}
    </div>
  );
}

/** Input preset with a search icon. */
export function SearchInput(props: Omit<InputProps, "icon">) {
  return <Input {...props} icon="search" />;
}
