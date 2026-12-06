import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import { Kbd } from "./Kbd";
import "./Menu.css";

export type MenuEntry =
  | {
      type?: "item";
      label: string;
      icon?: IconName;
      /** Chord shown at the right edge ("Cmd+C"). */
      keys?: string;
      danger?: boolean;
      disabled?: boolean;
      action: () => void;
    }
  | { type: "separator" };

export interface MenuProps {
  items: MenuEntry[];
  /** Viewport coordinates (context menus: e.clientX/clientY). */
  x: number;
  y: number;
  onClose: () => void;
}

/** Floating menu (context menus, dropdowns). Closes on Esc / click-outside. */
export function Menu(props: MenuProps) {
  const [active, setActive] = createSignal(0);
  let menu!: HTMLDivElement;

  const selectable = () =>
    props.items.map((it, i) => ({ it, i })).filter((x) => x.it.type !== "separator" && !x.it.disabled);

  const move = (dir: 1 | -1) => {
    const list = selectable();
    if (list.length === 0) return;
    const pos = list.findIndex((x) => x.i === active());
    const next = list[(pos + dir + list.length) % list.length];
    setActive(next.i);
  };

  const activate = (index: number) => {
    const entry = props.items[index];
    if (entry.type === "separator" || entry.disabled) return;
    props.onClose();
    entry.action();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      props.onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      activate(active());
    }
  };

  createEffect(() => {
    // Clamp into viewport
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) menu.style.left = `${window.innerWidth - rect.width - 8}px`;
    if (rect.bottom > window.innerHeight - 8) menu.style.top = `${window.innerHeight - rect.height - 8}px`;
    menu.focus();

    const onDocMousedown = (e: MouseEvent) => {
      if (!menu.contains(e.target as Node)) props.onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("mousedown", onDocMousedown);
    onCleanup(() => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onDocMousedown);
    });
  });

  return (
    <Portal>
      <div
        ref={menu}
        class="menu"
        role="menu"
        tabIndex={-1}
        style={{ left: `${props.x}px`, top: `${props.y}px` }}
      >
        <For each={props.items}>
          {(entry, i) => (
            <Show
              when={entry.type !== "separator"}
              fallback={<div class="menu-separator" role="separator" />}
            >
              <button
                type="button"
                role="menuitem"
                disabled={entry.type !== "separator" && entry.disabled}
                class={cx(
                  "menu-item",
                  i() === active() && "menu-item-active",
                  entry.type !== "separator" && entry.danger && "menu-item-danger",
                )}
                onMouseEnter={() => setActive(i())}
                onClick={() => activate(i())}
              >
                {entry.type !== "separator" && entry.icon && (
                  <Icon name={entry.icon} size={14} class="menu-icon" />
                )}
                <span class="menu-label">{entry.type !== "separator" ? entry.label : ""}</span>
                {entry.type !== "separator" && entry.keys && <Kbd keys={entry.keys} size="sm" />}
              </button>
            </Show>
          )}
        </For>
      </div>
    </Portal>
  );
}
