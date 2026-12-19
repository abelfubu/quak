import { For } from "solid-js";
import type { JSX } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import { Spinner } from "./Spinner";
import "./Tree.css";

/** One row in a flattened tree. Parents precompute the visible list. */
export interface TreeNode {
  id: string;
  label: string;
  icon?: IconName;
  /** Optional custom inline icon, such as a file-type SVG. */
  iconNode?: JSX.Element;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Optional secondary text below the label. */
  detail?: string;
  /** Dimmed trailing text (e.g. column type). */
  meta?: string;
  /** Leading key marker (e.g. primary key columns). */
  key?: boolean;
  loading?: boolean;
  class?: string;
  metaClass?: string;
  title?: string;
}

export interface TreeProps {
  nodes: TreeNode[];
  selectedId?: string | null;
  onSelect: (node: TreeNode) => void;
  onToggle: (node: TreeNode) => void;
  /** Double-click / Enter / `o` / click on a leaf. */
  onActivate?: (node: TreeNode) => void;
  /** `h` on a root-level node with nothing to collapse (e.g. go back a level). */
  onBack?: (node: TreeNode) => void;
  onContextMenu?: (node: TreeNode, x: number, y: number) => void;
  class?: string;
  /** Access the scrollable container (e.g. to focus it programmatically). */
  ref?: (el: HTMLDivElement) => void;
}

/**
 * Flattened tree with roving selection and full keyboard nav
 * (↑↓ move, → expand, ← collapse, Enter activate).
 */
export function Tree(props: TreeProps) {
  let list!: HTMLDivElement;
  let pendingG = false;
  let gTimer: ReturnType<typeof setTimeout> | undefined;

  const select = (node: TreeNode) => {
    props.onSelect(node);
    list.querySelector<HTMLElement>(`[data-node="${CSS.escape(node.id)}"]`)?.scrollIntoView?.({
      block: "nearest",
    });
  };

  const move = (fromId: string | null | undefined, delta: number) => {
    const idx = props.nodes.findIndex((n) => n.id === fromId);
    const next = props.nodes[Math.min(Math.max(idx + delta, 0), props.nodes.length - 1)];
    if (next) select(next);
  };

  /** Nearest visible ancestor (previous row with depth - 1). */
  const parentOf = (node: TreeNode): TreeNode | undefined => {
    const idx = props.nodes.findIndex((n) => n.id === node.id);
    for (let i = idx - 1; i >= 0; i--) {
      if (props.nodes[i].depth === node.depth - 1) return props.nodes[i];
    }
    return undefined;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const selected = props.nodes.find((n) => n.id === props.selectedId);
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };

    // gg chord (jump to first row)
    if (pendingG) {
      pendingG = false;
      clearTimeout(gTimer);
      if (e.key === "g") {
        handled();
        const first = props.nodes[0];
        if (first) select(first);
        return;
      }
    }

    switch (e.key) {
      case "ArrowDown":
        handled();
        move(props.selectedId, 1);
        break;
      case "j":
        if (!plain) return;
        handled();
        move(props.selectedId, 1);
        break;
      case "ArrowUp":
        handled();
        move(props.selectedId, -1);
        break;
      case "k":
        if (!plain) return;
        handled();
        move(props.selectedId, -1);
        break;
      case "ArrowRight":
        handled();
        if (selected?.hasChildren && !selected.expanded) props.onToggle(selected);
        break;
      case "l":
        if (!plain || !selected) return;
        handled();
        if (selected.hasChildren && !selected.expanded) props.onToggle(selected);
        else if (!selected.hasChildren) props.onActivate?.(selected);
        break;
      case "ArrowLeft":
        handled();
        if (selected?.hasChildren && selected.expanded) props.onToggle(selected);
        break;
      case "h":
        if (!plain || !selected) return;
        handled();
        if (selected.hasChildren && selected.expanded) props.onToggle(selected);
        else {
          const parent = parentOf(selected);
          if (parent) select(parent);
          else props.onBack?.(selected);
        }
        break;
      case "g":
        if (!plain) return;
        handled();
        pendingG = true;
        gTimer = setTimeout(() => (pendingG = false), 600);
        break;
      case "G":
        if (!plain || props.nodes.length === 0) return;
        handled();
        select(props.nodes[props.nodes.length - 1]);
        break;
      case "Enter":
        if (!selected) return;
        handled();
        props.onActivate?.(selected);
        break;
      case "o":
        if (!plain || !selected) return;
        handled();
        props.onActivate?.(selected);
        break;
    }
  };

  return (
    <div
      class={cx("tree", props.class)}
      role="tree"
      tabIndex={0}
      onKeyDown={onKeyDown}
      ref={(el) => {
        list = el;
        props.ref?.(el);
      }}
    >
      <For each={props.nodes}>
        {(node) => (
          <div
            role="treeitem"
            data-node={node.id}
            aria-selected={node.id === props.selectedId}
            aria-expanded={node.hasChildren ? node.expanded : undefined}
            class={cx("tree-row", node.id === props.selectedId && "tree-row-selected", node.class)}
            title={node.title}
            style={{ "padding-left": `${node.depth * 8 + 4}px` }}
            onClick={() => {
              list.focus();
              props.onSelect(node);
              if (node.hasChildren) props.onToggle(node);
              else props.onActivate?.(node);
            }}
            onDblClick={() => props.onActivate?.(node)}
            onContextMenu={(e) => {
              if (!props.onContextMenu) return;
              e.preventDefault();
              props.onSelect(node);
              props.onContextMenu(node, e.clientX, e.clientY);
            }}
          >
            <span class="tree-chevron">
              {node.loading ? (
                <Spinner size={10} />
              ) : (
                node.hasChildren && (
                  <Icon name={node.expanded ? "chevron-down" : "chevron-right"} size={12} />
                )
              )}
            </span>
            {node.iconNode ?? (node.icon && <Icon name={node.icon} size={14} class="tree-icon" />)}
            {node.key && <Icon name="key" size={11} class="tree-key" />}
            <span class="tree-label">
              <span class="tree-label-text">{node.label}</span>
              {node.detail && <span class="tree-label-detail">{node.detail}</span>}
            </span>
            {node.meta && <span class={cx("tree-meta mono", node.metaClass)}>{node.meta}</span>}
          </div>
        )}
      </For>
    </div>
  );
}
