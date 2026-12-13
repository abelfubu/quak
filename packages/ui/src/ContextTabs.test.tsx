// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextTabs } from "./ContextTabs";

afterEach(cleanup);

describe("ContextTabs", () => {
  it("selects sources with click and arrow keys and renders status badges", () => {
    const onChange = vi.fn();
    render(() => <ContextTabs label="Sources" active="repo" onChange={onChange} tabs={[
      { id: "repo", label: "quak/review#42", icon: "pullRequest", badge: "Pending", tone: "pending" },
      { id: "agent", label: "rex://agent-04", icon: "terminal", badge: 3 },
    ]} />);
    const repo = screen.getByRole("tab", { name: /quak\/review#42/ });
    expect(repo.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(repo, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("agent");
    fireEvent.click(screen.getByRole("tab", { name: /rex:\/\/agent-04/ }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Pending").className).toContain("pending");
  });
});
