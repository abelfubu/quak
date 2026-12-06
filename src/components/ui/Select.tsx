import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import "./Select.css";

export interface SelectOption {
  value: string;
  label: string;
  icon?: IconName;
}

export interface SelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  "aria-label"?: string;
  placeholder?: string;
  disabled?: boolean;
  mono?: boolean;
  class?: string;
}

/** Custom listbox — native <select> cannot be themed to the token system. */
export function Select(props: SelectProps) {
  const [open, setOpen] = createSignal(false);
  const [active, setActive] = createSignal(0);
  let root!: HTMLDivElement;

  const selected = () => props.options.find((o) => o.value === props.value);

  const choose = (value: string) => {
    props.onChange(value);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open()) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        setActive(Math.max(0, props.options.findIndex((o) => o.value === props.value)));
        setOpen(true);
      }
      return;
    }
    if (["Escape", "ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
      e.stopPropagation();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, props.options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = props.options[active()];
      if (opt) choose(opt.value);
    }
  };

  createEffect(() => {
    if (!open()) return;
    const onDocClick = (e: MouseEvent) => {
      if (!root.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    onCleanup(() => document.removeEventListener("mousedown", onDocClick));
  });

  return (
    <div class={cx("field", props.class)} ref={root}>
      {props.label && <span class="field-label">{props.label}</span>}
      <div class={cx("select", props.disabled && "select-disabled", open() && "select-open")}>
        <button
          type="button"
          role="combobox"
          aria-label={props["aria-label"] ?? props.label}
          class={cx("select-trigger", props.mono && "mono")}
          disabled={props.disabled}
          aria-haspopup="listbox"
          aria-expanded={open()}
          onKeyDown={onKeyDown}
          onClick={() => setOpen(!open())}
        >
          <Show when={selected()?.icon}>
            <Icon name={selected()!.icon!} size={14} class="field-icon" />
          </Show>
          <span class={cx("select-value", !selected() && "select-placeholder")}>
            {selected()?.label ?? props.placeholder ?? "Select…"}
          </span>
          <Icon name="chevron-down" size={14} class="select-chevron" />
        </button>
        <Show when={open()}>
          <div class="select-listbox" role="listbox">
            <For each={props.options}>
              {(opt, i) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={opt.value === props.value}
                  class={cx(
                    "select-option",
                    i() === active() && "select-option-active",
                    opt.value === props.value && "select-option-selected",
                  )}
                  onMouseEnter={() => setActive(i())}
                  onClick={() => choose(opt.value)}
                >
                  {opt.icon && <Icon name={opt.icon} size={14} class="field-icon" />}
                  <span>{opt.label}</span>
                  {opt.value === props.value && <Icon name="check" size={14} class="select-check" />}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}
