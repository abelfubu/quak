import { splitProps, type JSX } from "solid-js";
import { cx } from "./cx";
import "./Input.css";

export interface TextareaProps extends JSX.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

let nextId = 0;

export function Textarea(props: TextareaProps) {
  const [local, rest] = splitProps(props, ["label", "error", "hint", "class", "id"]);
  const id = local.id ?? `textarea-${++nextId}`;
  return (
    <div class={cx("field", local.error && "field-error", local.class)}>
      {local.label && <label class="field-label" for={id}>{local.label}</label>}
      <div class="field-box field-box-textarea">
        <textarea
          {...rest}
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck={false}
          id={id}
          rows={props.rows ?? 3}
          class="field-input field-textarea"
          aria-invalid={local.error ? true : undefined}
        />
      </div>
      {local.error ? <p class="field-msg field-msg-error">{local.error}</p> : local.hint && <p class="field-msg">{local.hint}</p>}
    </div>
  );
}
