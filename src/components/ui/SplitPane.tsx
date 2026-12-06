import { createSignal, type JSX } from "solid-js";
import { cx } from "./cx";
import "./SplitPane.css";

export interface SplitPaneProps {
  /** horizontal = panes side by side (default), vertical = stacked. */
  orientation?: "horizontal" | "vertical";
  /** Which pane has the fixed size (default "first"). Use "second" for trailing panels (inspector). */
  side?: "first" | "second";
  /** Initial size (px) of the sized pane. */
  initial?: number;
  min?: number;
  max?: number;
  first: JSX.Element;
  second: JSX.Element;
  /** Collapse the sized pane entirely (e.g. sidebar hidden). */
  collapsed?: boolean;
  class?: string;
  onResize?: (size: number) => void;
}

/** Two panes with a draggable, keyboard-accessible divider. */
export function SplitPane(props: SplitPaneProps) {
  const horizontal = () => props.orientation !== "vertical";
  const trailing = () => props.side === "second";
  const [size, setSize] = createSignal(props.initial ?? 260);
  let container!: HTMLDivElement;

  const clamp = (px: number) =>
    Math.min(Math.max(px, props.min ?? 120), props.max ?? Number.POSITIVE_INFINITY);

  const resize = (px: number) => {
    const next = clamp(px);
    setSize(next);
    props.onResize?.(next);
  };

  const onPointerDown = (e: PointerEvent) => {
    e.preventDefault();
    const divider = e.currentTarget as HTMLElement;
    divider.setPointerCapture(e.pointerId);
    const rect = container.getBoundingClientRect();

    const onMove = (ev: PointerEvent) => {
      const px = horizontal()
        ? trailing()
          ? rect.right - ev.clientX
          : ev.clientX - rect.left
        : trailing()
          ? rect.bottom - ev.clientY
          : ev.clientY - rect.top;
      resize(px);
    };
    const onUp = () => {
      divider.removeEventListener("pointermove", onMove);
      divider.removeEventListener("pointerup", onUp);
    };
    divider.addEventListener("pointermove", onMove);
    divider.addEventListener("pointerup", onUp);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const step = (e.shiftKey ? 48 : 16) * (trailing() ? -1 : 1);
    const dec = horizontal() ? "ArrowLeft" : "ArrowUp";
    const inc = horizontal() ? "ArrowRight" : "ArrowDown";
    if (e.key === dec) {
      e.preventDefault();
      resize(size() - step);
    } else if (e.key === inc) {
      e.preventDefault();
      resize(size() + step);
    }
  };

  const sizedStyle = () => ({
    flex: props.collapsed ? "0 0 0px" : `0 0 ${size()}px`,
    overflow: props.collapsed ? ("hidden" as const) : undefined,
  });

  const divider = () => (
    <div
      class="split-divider"
      role="separator"
      aria-orientation={horizontal() ? "vertical" : "horizontal"}
      aria-valuenow={size()}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );

  return (
    <div
      ref={container}
      class={cx("split", horizontal() ? "split-h" : "split-v", props.class)}
    >
      {trailing() ? (
        <>
          <div class="split-pane split-second">{props.first}</div>
          {!props.collapsed && divider()}
          <div class="split-pane split-first" style={sizedStyle()}>
            {props.second}
          </div>
        </>
      ) : (
        <>
          <div class="split-pane split-first" style={sizedStyle()}>
            {props.first}
          </div>
          {!props.collapsed && divider()}
          <div class="split-pane split-second">{props.second}</div>
        </>
      )}
    </div>
  );
}
