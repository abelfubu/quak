import type { JSX } from "solid-js";
import { cx } from "./cx";
import "./SectionHeader.css";

/** Small section label with optional metadata and actions on the right. */
export function SectionHeader(props: {
  title: string;
  meta?: JSX.Element;
  children?: JSX.Element;
  class?: string;
}) {
  return (
    <div class={cx("section-header", props.class)}>
      <span class="section-header-title mono">{props.title}</span>
      <div class="section-header-end">
        {props.meta && <span class="section-header-meta mono tabular">{props.meta}</span>}
        {props.children}
      </div>
    </div>
  );
}
