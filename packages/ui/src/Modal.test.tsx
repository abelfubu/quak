// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmModal } from "./Modal";

afterEach(cleanup);

describe("ConfirmModal multiline confirmation", () => {
  it("allows textarea newlines and confirms only with a command modifier", async () => {
    const confirm = vi.fn();
    render(() => (
      <ConfirmModal open title="Approve" confirmLabel="Approve" confirmKeys="Cmd+Enter" onConfirm={confirm} onClose={() => {}}>
        <textarea aria-label="Approval message" />
      </ConfirmModal>
    ));
    const textarea = await screen.findByRole("textbox", { name: "Approval message" });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(confirm).toHaveBeenCalledTimes(0);
    fireEvent.keyDown(textarea, { key: "Enter", metaKey: true });
    expect(confirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});
