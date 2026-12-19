// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewFileTree } from "./ReviewFileTree";

afterEach(cleanup);

const files = [
  { path: "src/components/Review.tsx", status: "added" as const, additions: 40, deletions: 0 },
  { path: "src/App.tsx", status: "modified" as const, additions: 4, deletions: 2 },
  { path: "README.md", status: "modified" as const, additions: 1, deletions: 1 },
];

describe("ReviewFileTree", () => {
  it("renders nested directories and activates files", () => {
    const activate = vi.fn();
    render(() => <ReviewFileTree reviewId="review-1" files={files} onActivateFile={activate} />);

    expect(screen.getByText("components")).toBeTruthy();
    expect(screen.getByText("Review.tsx")).toBeTruthy();
    fireEvent.click(screen.getByText("Review.tsx"));
    expect(activate).toHaveBeenCalledWith(files[0]);
  });

  it("uses file-type SVGs for files and keeps directory icons", () => {
    const { container } = render(() => <ReviewFileTree reviewId="review-icons" files={files} />);
    expect(container.querySelector('[data-file-path="src/App.tsx"]')?.getAttribute("data-file-type")).toBe("react");
    expect(container.querySelector('[data-file-path="README.md"]')?.getAttribute("data-file-type")).toBe("readme");
    expect(container.querySelectorAll(".tree-icon").length).toBeGreaterThan(0);
  });

  it("collapses and expands real directory nodes with h/l", () => {
    render(() => <ReviewFileTree reviewId="review-1" files={files} />);
    const tree = screen.getByRole("tree");
    fireEvent.click(screen.getByText("src"));
    expect(screen.queryByText("Review.tsx")).toBeNull();

    fireEvent.keyDown(tree, { key: "l" });
    expect(screen.getByText("Review.tsx")).toBeTruthy();
    fireEvent.keyDown(tree, { key: "h" });
    expect(screen.queryByText("Review.tsx")).toBeNull();
  });

  it("reports expansion so a review tab can persist it", () => {
    const expanded = vi.fn();
    render(() => <ReviewFileTree reviewId="review-1" files={files} onExpandedChange={expanded} />);
    fireEvent.click(screen.getByText("src"));
    const ids = expanded.mock.calls.at(-1)?.[0] as ReadonlySet<string>;
    expect(ids.has("directory:src")).toBe(false);
    expect(ids.has("directory:src/components")).toBe(true);
  });

  it("compacts single-child directory chains and preserves real branches", () => {
    const nested = ["some-folder/another-one/dev/1.md", "some-folder/another-one/dev/2.md", "some-folder/another-one/prod/3.md"]
      .map((path) => ({ path, status: "added" as const, additions: 1, deletions: 0 }));
    render(() => <ReviewFileTree reviewId="review-1" files={nested} />);

    expect(screen.getByText("some-folder/another-one")).toBeTruthy();
    expect(screen.queryByText("some-folder")).toBeNull();
    expect(screen.queryByText("another-one")).toBeNull();
    expect(screen.getByText("dev")).toBeTruthy();
    expect(screen.getByText("prod")).toBeTruthy();
    expect(screen.getByText("1.md")).toBeTruthy();
    fireEvent.click(screen.getByText("some-folder/another-one"));
    expect(screen.queryByText("1.md")).toBeNull();
    expect(screen.queryByText("dev")).toBeNull();
  });

  it("marks viewed files in tree and flat modes", () => {
    const viewed = new Set(["src/App.tsx"]);
    render(() => <ReviewFileTree reviewId="review-1" files={files} viewedPaths={viewed} />);
    let row = screen.getByText("App.tsx").closest("[role=treeitem]");
    expect(row?.classList.contains("review-tree-viewed")).toBe(true);
    expect(row?.querySelector(".review-tree-reviewed")?.getAttribute("aria-label")).toBe("Reviewed");
expect(row?.querySelector("img.review-file-type-icon")).toBeNull();
expect(row?.getAttribute("title")).toContain("Viewed");
    cleanup();
    render(() => <ReviewFileTree reviewId="review-1" files={files} viewedPaths={viewed} flat />);
    row = screen.getByText("App.tsx").closest("[role=treeitem]");
    expect(row?.classList.contains("review-tree-viewed")).toBe(true);
    expect(row?.classList.contains("review-tree-file-flat")).toBe(true);
expect(row?.querySelector(".review-tree-reviewed")).not.toBeNull();
  });

  it("shows readable filenames and directories in one aligned, sorted flat list", () => {
    render(() => <ReviewFileTree reviewId="review-1" files={files} flat />);
    const rows = screen.getAllByRole("treeitem");
    expect(rows.map((row) => row.getAttribute("data-node"))).toEqual([
      "file:README.md", "file:src/App.tsx", "file:src/components/Review.tsx",
    ]);
    expect(screen.queryByText("components")).toBeNull();
    expect(screen.getByText("Review.tsx")).toBeTruthy();
    expect(screen.getByText("src/components")).toBeTruthy();
    rows.forEach((row) => expect(row.getAttribute("style")).toContain("padding-left: 4px"));
  });
});
