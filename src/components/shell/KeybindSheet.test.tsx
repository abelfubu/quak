// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandProvider, useRegisterCommands } from "../../lib/commands/registry";
import { KeybindSheet } from "./KeybindSheet";

function Fixture(props: { onClose: () => void; runs: string[] }) {
  useRegisterCommands(
    { id: "nav.next", title: "Next row", group: "Navigation", keys: "j", run: () => { props.runs.push("next"); } },
    { id: "nav.prev", title: "Previous row", group: "Navigation", keys: "k", run: () => { props.runs.push("prev"); } },
    { id: "edit.delete", title: "Delete query", group: "Editing", keys: "d", run: () => { props.runs.push("delete"); } },
    { id: "sql.run", title: "Run query", group: "SQL", keys: "Cmd+Enter", run: () => { props.runs.push("run"); } },
    { id: "palette.open", title: "Open palette", group: "Global", keys: "Cmd+P", run: () => { props.runs.push("palette"); } },
  );
  return <KeybindSheet open={true} onClose={props.onClose} />;
}

function setup() {
  const runs: string[] = [];
  const onClose = vi.fn();
  render(() => <CommandProvider><Fixture onClose={onClose} runs={runs} /></CommandProvider>);
  return { runs, onClose };
}

function expectGroup(name: string) {
  expect(screen.getByRole("tab", { name }).getAttribute("aria-selected")).toBe("true");
}

function expectFocused(id: string) {
  expect((document.activeElement as HTMLElement | null)?.getAttribute("data-keybind-id")).toBe(id);
}

afterEach(cleanup);

describe("KeybindSheet", () => {
  it("owns Tab and Shift+Tab without triggering the modal focus trap", async () => {
    setup();
    const search = screen.getByLabelText("Filter keybindings");
    await waitFor(() => expect(document.activeElement).toBe(search));

    fireEvent.keyDown(search, { key: "Tab" });
    await waitFor(() => expectGroup("Navigation"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Navigation" })));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expectFocused("nav.next");

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab" });
    await waitFor(() => expectGroup("Editing"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Editing" })));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab", shiftKey: true });
    await waitFor(() => expectGroup("Navigation"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Navigation" })));
    expect((document.activeElement as HTMLElement).getAttribute("aria-label")).not.toBe("Close");
  });

  it("navigates rows with arrows and Ctrl+J/K", async () => {
    setup();
    const search = screen.getByLabelText("Filter keybindings");
    await waitFor(() => expect(document.activeElement).toBe(search));
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expectFocused("nav.next");
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expectFocused("nav.prev");
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "k", ctrlKey: true });
    expectFocused("nav.next");
  });

  it("filters commands, runs one, and closes", async () => {
    const { runs, onClose } = setup();
    const search = screen.getByLabelText("Filter keybindings");
    fireEvent.input(search, { target: { value: "delete" } });
    await screen.findByRole("button", { name: /Delete query/ });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(runs).toEqual(["delete"]));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps focus in search for empty groups and closes with Escape", async () => {
    const { onClose } = setup();
    const search = screen.getByLabelText("Filter keybindings");
    fireEvent.input(search, { target: { value: "no matching command" } });
    await waitFor(() => expect(screen.getByText("No matching keybindings.")).not.toBeNull());
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
