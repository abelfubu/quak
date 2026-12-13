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
});
