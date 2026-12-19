import { describe, expect, it } from "vitest";
import { filterWorkspaceTree, flattenWorkspaceFiles, flattenWorkspaceTree, workspaceDirectoryIds, type WorkspaceNode } from "./tree";

const nodes: WorkspaceNode[] = [{
  id: "directory:src", name: "src", path: "src", kind: "directory", children: [
    { id: "file:src/app.http", name: "app.http", path: "src/app.http", kind: "file" },
    { id: "directory:src/auth", name: "auth", path: "src/auth", kind: "directory", children: [
      { id: "file:src/auth/login.http", name: "login.http", path: "src/auth/login.http", kind: "file" },
    ] },
  ],
}];

describe("workspace tree", () => {
  it("filters files and preserves ancestors", () => {
    const result = filterWorkspaceTree(nodes, "login");
    expect(result[0].children?.[0].children?.[0].path).toBe("src/auth/login.http");
  });

  it("keeps a matching directory subtree", () => {
    const result = filterWorkspaceTree(nodes, "auth");
    expect(flattenWorkspaceFiles(result).map((node) => node.path)).toEqual(["src/auth/login.http"]);
  });

  it("flattens only expanded directories", () => {
    expect(flattenWorkspaceTree(nodes, new Set(["directory:src"])).map((entry) => entry.node.id)).toEqual([
      "directory:src", "file:src/app.http", "directory:src/auth",
    ]);
  });

  it("collects directory ids and files", () => {
    expect(workspaceDirectoryIds(nodes)).toEqual(["directory:src", "directory:src/auth"]);
    expect(flattenWorkspaceFiles(nodes)).toHaveLength(2);
  });
});
