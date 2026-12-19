# @quak/workspace

Application-neutral project and file-tree infrastructure.

## Tree component

`WorkspaceFileTree` provides filtering, flat/nested rendering, expansion, selection, and keyboard navigation. Applications map their domain files to `WorkspaceNode` objects and keep domain actions in their own adapters.

```tsx
import { WorkspaceFileTree, type WorkspaceNode } from "@quak/workspace";

const nodes: WorkspaceNode[] = [{
  id: "file:requests/login.http",
  name: "login.http",
  path: "requests/login.http",
  kind: "file",
}];

<WorkspaceFileTree
  nodes={nodes}
  filter={filter()}
  onActivate={(node) => openFile(node.path)}
/>;
```

`@quak/ui` owns the lower-level `Tree` primitive. `@quak/review-ui` maps review metadata, file-type icons, and viewed status onto this package. Quak HTTP should use the same package rather than copying the sidebar.

## Filesystem boundary

`WorkspaceFileSystem` defines the native/browser adapter boundary for listing, reading, writing, creating directories, renaming, and removing files. A Tauri implementation can call Rust commands; browser tests can use an in-memory implementation.

Selection, expansion, review state, and HTTP request state remain application-owned. The package does not prescribe a global store or cross-application file selection.
