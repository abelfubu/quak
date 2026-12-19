import { createEffect, createMemo, createSignal, on } from "solid-js";
import {
  buildReviewFileTree,
  type ReviewDirectoryNode,
  type ReviewFile,
  type ReviewTreeNode,
} from "@quak/review-core";
import { Icon } from "@quak/ui";
import { WorkspaceFileTree, type WorkspaceNode } from "@quak/workspace";
import { FileTypeIcon } from "@quak/workspace";
import "./ReviewFileTree.css";

const STATUS_LABEL = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  "type-changed": "T",
} as const;

export interface ReviewFileTreeProps {
  reviewId: string;
  files: ReviewFile[];
  filter?: string;
  flat?: boolean;
  viewedPaths?: ReadonlySet<string>;
  selectedPath?: string | null;
  expandedIds?: ReadonlySet<string>;
  onExpandedChange?: (ids: ReadonlySet<string>) => void;
  onSelectFile?: (file: ReviewFile) => void;
  onActivateFile?: (file: ReviewFile) => void;
  onSelectNode?: (node: ReviewTreeNode) => void;
  ref?: (element: HTMLDivElement) => void;
}

function compactDirectory(node: ReviewDirectoryNode): ReviewDirectoryNode {
  let current = node;
  let name = node.name;
  while (current.children.length === 1 && current.children[0].kind === "directory") {
    current = current.children[0];
    name += `/${current.name}`;
  }
  return {
    ...current,
    name,
    children: current.children.map((child) => child.kind === "directory" ? compactDirectory(child) : child),
  };
}

/** Review-specific presentation over the shared workspace tree behavior. */
export function ReviewFileTree(props: ReviewFileTreeProps) {
  const [selected, setSelected] = createSignal<string | null>(null);
  const tree = createMemo(() => buildReviewFileTree(props.files));
  const compactTree = createMemo(() => tree().map((node) => node.kind === "directory" ? compactDirectory(node) : node));

  createEffect(on(() => props.reviewId, () => {
    setSelected(props.selectedPath ? `file:${props.selectedPath}` : null);
  }));
  createEffect(() => {
    if (props.selectedPath !== undefined) setSelected(props.selectedPath ? `file:${props.selectedPath}` : null);
  });

  const nodes = createMemo<WorkspaceNode[]>(() => {
    const mapNode = (node: ReviewTreeNode): WorkspaceNode => {
      const viewed = node.kind === "file" && props.viewedPaths?.has(node.path);
      return {
        id: node.id,
        name: node.name,
        path: node.path,
        kind: node.kind,
        children: node.kind === "directory" ? node.children.map(mapNode) : undefined,
        iconNode: node.kind === "file" ? viewed
          ? <span class="review-tree-reviewed review-file-type-icon" role="img" aria-label="Reviewed"><Icon name="checkCircle" size={14} /></span>
          : <FileTypeIcon path={node.path} /> : undefined,
        meta: node.kind === "directory"
          ? `${node.stats.fileCount} ${node.stats.fileCount === 1 ? "file" : "files"}`
          : `${STATUS_LABEL[node.file.status]}  +${node.file.additions} −${node.file.deletions}`,
        metaClass: node.kind === "file" ? `review-tree-${node.file.status}` : undefined,
        class: node.kind === "file"
          ? `review-tree-file review-tree-${node.file.status} ${viewed ? "review-tree-viewed" : ""} ${props.flat ? "review-tree-file-flat" : ""}`
          : "review-tree-directory",
        searchText: node.kind === "file" ? node.file.oldPath : undefined,
        title: node.kind === "file" && node.file.oldPath
          ? `${node.file.oldPath} → ${node.path}${viewed ? " · Viewed" : ""}`
          : `${node.path}${viewed ? " · Viewed" : ""}`,
      };
    };
    return compactTree().map(mapNode);
  });

  function domainNode(id: string): ReviewTreeNode | undefined {
    const visit = (entries: ReviewTreeNode[]): ReviewTreeNode | undefined => {
      for (const node of entries) {
        if (node.id === id) return node;
        if (node.kind === "directory") {
          const match = visit(node.children);
          if (match) return match;
        }
      }
      return undefined;
    };
    return visit(tree());
  }

  function select(node: WorkspaceNode) {
    setSelected(node.id);
    const domain = domainNode(node.id);
    if (!domain) return;
    props.onSelectNode?.(domain);
    if (domain.kind === "file") props.onSelectFile?.(domain.file);
  }

  function activate(node: WorkspaceNode) {
    const domain = domainNode(node.id);
    if (domain?.kind === "file") props.onActivateFile?.(domain.file);
  }

  return <WorkspaceFileTree
    class="review-file-tree"
    nodes={nodes()}
    filter={props.filter}
    flat={props.flat}
    selectedId={selected()}
    expandedIds={props.expandedIds}
    resetKey={props.reviewId}
    onExpandedChange={props.onExpandedChange}
    onSelect={select}
    onActivate={activate}
    ref={props.ref}
  />;
}
