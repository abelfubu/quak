// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette, type CommandPaletteItem } from "./CommandPalette";

afterEach(cleanup);
beforeEach(() => { Element.prototype.scrollIntoView = () => {}; });

const scopes = [{ id: "all", label: "All" }, { id: "actions", label: "Actions" }, { id: "tables", label: "Tables" }];
const items = (run: () => void): CommandPaletteItem[] => [
  { id: "refresh", scope: "actions", icon: "refresh", title: "Refresh inbox", meta: "Actions", run },
  { id: "users", scope: "tables", icon: "table", title: "Open users", meta: "public", run },
];

describe("CommandPalette", () => {
  it("filters, wraps keyboard selection, and executes the selected action", async () => {
    const run = vi.fn();
    const [open, setOpen] = createSignal(true);
    render(() => <CommandPalette open={open()} onClose={() => setOpen(false)} items={items(run)} scopes={scopes} />);
    const input = await screen.findByRole("textbox", { name: "Search commands" });
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(screen.getAllByRole("option")).toHaveLength(2);

    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(screen.getByRole("option", { name: /Open users/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: /Refresh inbox/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("supports scope selection, empty results, and pointer execution", async () => {
    const run = vi.fn();
    const [open, setOpen] = createSignal(true);
    render(() => <CommandPalette open={open()} onClose={() => setOpen(false)} items={items(run)} scopes={scopes} />);
    const input = await screen.findByRole("textbox", { name: "Search commands" });
    fireEvent.click(screen.getByRole("button", { name: "Tables" }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.input(input, { target: { value: "does-not-exist" } });
    expect(screen.getByText("No matching commands")).not.toBeNull();
    expect(input.getAttribute("aria-activedescendant")).toBeNull();
    fireEvent.input(input, { target: { value: "users" } });
    fireEvent.click(screen.getByRole("option", { name: /Open users/ }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
  });

  it("keeps the GH visual variant distinct", async () => {
    render(() => <CommandPalette open variant="gh" onClose={() => {}} items={items(() => {})} scopes={scopes} />);
    await screen.findByRole("textbox", { name: "Search commands" });
    const dialog = document.querySelector<HTMLElement>(".command-palette-gh");
    expect(dialog).not.toBeNull();
    expect(dialog!.style.width).toBe("560px");
  });
});
