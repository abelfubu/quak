import { createSignal, For } from "solid-js";
import { Portal } from "solid-js/web";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import "./Toast.css";

export type ToastKind = "info" | "success" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

/** App-wide toast queue. Create once at the root, pass to <Toaster/>. */
export function createToaster(timeoutMs = 3000) {
  const [toasts, setToasts] = createSignal<Toast[]>([]);
  let nextId = 1;

  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  const show = (message: string, kind: ToastKind = "info") => {
    const id = nextId++;
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => dismiss(id), timeoutMs);
  };

  return {
    toasts,
    dismiss,
    show,
    success: (m: string) => show(m, "success"),
    error: (m: string) => show(m, "error"),
  };
}

export type Toaster = ReturnType<typeof createToaster>;

const KIND_ICON: Record<ToastKind, IconName> = {
  info: "info",
  success: "check",
  error: "warning",
};

/** Renders the toast stack (bottom-right). Mount once near the app root. */
export function ToastHost(props: { toaster: Toaster }) {
  return (
    <Portal>
      <div class="toast-host" aria-live="polite">
        <For each={props.toaster.toasts()}>
          {(toast) => (
            <div class={cx("toast", `toast-${toast.kind}`)} role="status">
              <Icon name={KIND_ICON[toast.kind]} size={14} />
              <span class="toast-message">{toast.message}</span>
            </div>
          )}
        </For>
      </div>
    </Portal>
  );
}
