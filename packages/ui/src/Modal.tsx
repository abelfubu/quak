import { createEffect, onCleanup, Show, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { cx } from "./cx";
import { Button } from "./Button";
import { Kbd } from "./Kbd";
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
  /** Hide the visible title while retaining it as the accessible dialog name. */
  hideTitle?: boolean;
  /** Enter accepts confirmation dialogs, regardless of the focused button. */
  onConfirm?: () => void;
  class?: string;
  /** Prevent Escape/backdrop dismissal while an action is pending. */
  dismissible?: boolean;
  /** Optional explicit heading id. */
  labelledBy?: string;
  /** Disable automatic focus for components that own their initial focus. */
  focus?: boolean;
  onOpen?: () => void;
  children: JSX.Element;
}

/** Dialog shell: backdrop, Esc to close, Tab focus trap. */
export function Modal(props: ModalProps) {
  let dialog!: HTMLDivElement;
  let returnFocus: HTMLElement | null = null;

  createEffect(() => {
    if (!props.open) return;
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.stopPropagation();
        if (props.dismissible !== false) props.onClose();
        return;
      }
      if (e.key.toLowerCase() === "x" && !e.metaKey && !e.ctrlKey && !e.altKey
        && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        e.stopPropagation();
        if (props.dismissible !== false) props.onClose();
        return;
      }
      if (e.key === "Enter" && props.onConfirm) {
        if (e.target instanceof HTMLTextAreaElement && !e.metaKey && !e.ctrlKey) return;
        e.preventDefault();
        e.stopPropagation();
        props.onConfirm();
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
    // Bubble phase lets dialog content own keys such as Tab before the
    // generic focus trap sees them.
    document.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      document.removeEventListener("keydown", onKeyDown);
      queueMicrotask(() => {
        if (returnFocus?.isConnected) returnFocus.focus();
      });
    });
    props.onOpen?.();
    if (props.focus !== false) {
      queueMicrotask(() => {
        const target = dialog.querySelector<HTMLElement>("[data-autofocus], [autofocus]")
          ?? dialog.querySelector<HTMLElement>("input, button:not([aria-label])");
        target?.focus();
      });
    }
  });

  return (
    <Show when={props.open}>
      <Portal>
        <div
          class="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && props.dismissible !== false) props.onClose();
          }}
          onKeyDown={(e) => {
            // Preserve Modal's document-level focus trap and Escape handling.
            // Unhandled keys must not reach the workspace behind the modal.
            if (e.key !== "Tab" && e.key !== "Escape") e.stopPropagation();
          }}
        >
          <div
            ref={dialog}
            class={cx("modal", props.class)}
            style={{ width: `${props.width ?? 480}px` }}
            role="dialog"
            aria-modal="true"
            aria-label={props.labelledBy ? undefined : props.title}
          aria-labelledby={props.labelledBy}
          >
            <Show when={(props.title && !props.hideTitle) || !props.hideClose}>
              <header class="modal-header">
                <h2 id={props.labelledBy} class="modal-title">{props.title}</h2>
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
  message?: string;
  children?: JSX.Element;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  showClose?: boolean;
  confirmKeys?: string;
  confirmDisabled?: boolean;
  footer?: JSX.Element;
  width?: number;
  dismissible?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={props.open}
      title={props.title}
      class="modal-confirm"
      onClose={props.onClose}
      width={props.width ?? 400}
      hideClose={!props.showClose}
      dismissible={props.dismissible ?? !props.busy}
      onConfirm={() => { if (!props.busy) props.onConfirm(); }}
      footer={props.footer ?? (
        <>
          <Button variant="ghost" onClick={props.onClose} disabled={props.busy}>
            Cancel <Kbd keys="Esc" size="sm" />
          </Button>
          <Button variant={props.danger ? "danger" : "primary"} onClick={props.onConfirm} loading={props.busy} disabled={props.confirmDisabled || props.busy}>
            {props.confirmLabel ?? "Confirm"} <Kbd keys={props.confirmKeys ?? "Enter"} size="sm" variant="inverted" />
          </Button>
        </>
      )}
    >
      <Show when={props.children} fallback={<p class="modal-message">{props.message}</p>}>
        {props.children}
      </Show>
    </Modal>
  );
}

