import { Show } from "solid-js";
import { Kbd } from "@quak/ui";

export interface ReviewStatusBarProps {
  mode: "normal" | "insert" | "visual";
  pendingChord: boolean;
  position: string;
  viewed: number;
  files: number;
  pendingComments: number;
  commenting: boolean;
}

export function ReviewStatusBar(props: ReviewStatusBarProps) {
  return (
    <footer class="review-statusbar" aria-label="Review status">
      <div class="review-status-left">
        <span class={`review-mode review-mode-${props.mode}`} aria-label="Vim mode" aria-live="polite">{props.mode.toUpperCase()}</span>
        <Show when={props.pendingChord}><span class="review-pending-chord">g…</span></Show>
        <span class="review-status-position">{props.position}</span>
        <span>{props.viewed}/{props.files} files</span>
        <span class="review-status-pending">{props.pendingComments} pending</span>
      </div>
      <div class="review-status-hints" aria-label="Keyboard shortcuts">
        <Show when={props.commenting} fallback={
          <>
            <span><Kbd keys="j/k" size="sm" /> lines</span>
            <span><Kbd keys="h/l" size="sm" /> side</span>
            <span><Kbd keys="v" size="sm" /> visual</span>
            <span><Kbd keys="c" size="sm" /> comment</span>
            <span><Kbd keys="x" size="sm" /> viewed</span>
            <span><Kbd keys="Shift+Enter" size="sm" /> review</span>
            <span><Kbd keys="Cmd+P" size="sm" /> palette</span>
            <span><Kbd keys="?" size="sm" /> help</span>
          </>
        }>
          <span><Kbd keys="Cmd+Enter" size="sm" /> save</span>
          <span><Kbd keys="Escape" size="sm" /> cancel</span>
        </Show>
      </div>
    </footer>
  );
}
