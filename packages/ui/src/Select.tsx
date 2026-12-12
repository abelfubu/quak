import { createUniqueId } from "solid-js";
import { Select as KobalteSelect } from "@kobalte/core/select";
import { cx } from "./cx";
import "./Select.css";

export interface SelectOption {
  value: string;
  label: string;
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
  autoFocus?: boolean;
  triggerRef?: (element: HTMLButtonElement) => void;
}

/** Accessible single select. Kobalte owns behavior; this wrapper owns design. */
export function Select(props: SelectProps) {
  const id = `select-${createUniqueId()}`;
  const selectedOption = () => props.options.find((option) => option.value === props.value) ?? null;
  const setTriggerRef = (element: HTMLButtonElement) => {
    props.triggerRef?.(element);
    // Kobalte appends trigger/value ids after mount. The wrapper exposes a
    // stable control name through aria-label; the value remains visible text.
    queueMicrotask(() => {
      element.removeAttribute("aria-labelledby");
      if (props.autoFocus) element.focus();
    });
  };

  return (
    <KobalteSelect<SelectOption>
      class={cx("field", "select", props.class, props.disabled && "select-disabled")}
      id={id}
      options={props.options}
      optionValue="value"
      optionTextValue="label"
      value={selectedOption()}
      onChange={(option) => { if (option) props.onChange(option.value); }}
      placeholder={props.placeholder ?? "Select…"}
      disabled={props.disabled}
      disallowEmptySelection
      placement="bottom-start"
      gutter={4}
      sameWidth
      itemComponent={(itemProps) => (
        <KobalteSelect.Item item={itemProps.item} class="select-option">
          <KobalteSelect.ItemLabel>{itemProps.item.rawValue.label}</KobalteSelect.ItemLabel>
        </KobalteSelect.Item>
      )}
    >
      {props.label && <KobalteSelect.Label id={`${id}-label`} class="field-label">{props.label}</KobalteSelect.Label>}
      <KobalteSelect.Trigger
        ref={setTriggerRef}
        data-autofocus={props.autoFocus || undefined}
        aria-label={props["aria-label"] ?? props.label}
        role="combobox"
        class={cx("select-trigger", props.mono && "mono")}
      >
        <KobalteSelect.Value<SelectOption> class="select-value">
          {(state) => state.selectedOption().label}
        </KobalteSelect.Value>
        <KobalteSelect.Icon class="select-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </KobalteSelect.Icon>
      </KobalteSelect.Trigger>
      <KobalteSelect.Portal>
        <KobalteSelect.Content class="select-content" onKeyDown={(event) => event.stopPropagation()}>
          <KobalteSelect.Listbox class="select-listbox" />
        </KobalteSelect.Content>
      </KobalteSelect.Portal>
    </KobalteSelect>
  );
}
