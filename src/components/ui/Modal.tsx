import { createEffect, onCleanup, Show, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { cx } from "./cx";
import { Button } from "./Button";
import "./Modal.css";

export interface ModalProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  width?: number;
  /** Footer content (actions). */
  footer?: JSX.Element;
  /** Hide the header close button (confirm dialogs). */
  hideClose?: boolean;
  class?: string;
  children: JSX.Element;
}

/** Dialog shell: backdrop, Esc to close, Tab focus trap. */
export function Modal(props: ModalProps) {
  let dialog!: HTMLDivElement;

  createEffect(() => {
    if (!props.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        props.onClose();
        return;
      }
      if (e.key !== "Tab") return;
      // Minimal focus trap
      const focusables = dialog.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    onCleanup(() => document.removeEventListener("keydown", onKeyDown, true));
    // Focus first control on open
    queueMicrotask(() => {
      dialog.querySelector<HTMLElement>("input, button:not([aria-label])")?.focus();
    });
  });

  return (
    <Show when={props.open}>
      <Portal>
        <div
          class="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) props.onClose();
          }}
        >
          <div
            ref={dialog}
            class={cx("modal", props.class)}
            style={{ width: `${props.width ?? 480}px` }}
            role="dialog"
            aria-modal="true"
            aria-label={props.title}
          >
            <Show when={props.title || !props.hideClose}>
              <header class="modal-header">
                <h2 class="modal-title">{props.title}</h2>
                {!props.hideClose && (
                  <Button variant="ghost" icon="close" label="Close" size="sm" onClick={props.onClose} />
                )}
              </header>
            </Show>
            <div class="modal-body">{props.children}</div>
            {props.footer && <footer class="modal-footer">{props.footer}</footer>}
          </div>
        </div>
      </Portal>
    </Show>
  );
}

/** Confirm dialog preset (dangerous or blocking questions). */
export function ConfirmModal(props: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={props.open}
      title={props.title}
      onClose={props.onClose}
      width={400}
      hideClose
      footer={
        <>
          <Button variant="ghost" onClick={props.onClose}>
            Cancel
          </Button>
          <Button variant={props.danger ? "danger" : "primary"} onClick={props.onConfirm}>
            {props.confirmLabel ?? "Confirm"}
          </Button>
        </>
      }
    >
      <p class="modal-message">{props.message}</p>
    </Modal>
  );
}

