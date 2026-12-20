// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { KeybindSheet, type KeybindCommand } from "./KeybindSheet";

const commands: KeybindCommand[] = [
  { id: "files", title: "Focus files", group: "Navigation", keys: "1" },
  { id: "help", title: "Show help", group: "Global", keys: "?" },
];

describe("KeybindSheet", () => {
  it("filters commands and runs the selected command", async () => {
    const run = vi.fn();
    const onClose = vi.fn();
    render(() => <KeybindSheet open onClose={onClose} commands={() => commands} run={run} groups={["Navigation", "Global"]} />);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.input(screen.getByRole("searchbox", { name: "Filter keybindings" }), { target: { value: "files" } });
    const row = screen.getByRole("button", { name: /Focus files/ });
    fireEvent.click(row);
    expect(run).toHaveBeenCalledWith("files");
    expect(onClose).toHaveBeenCalled();
    cleanup();
  });
});
