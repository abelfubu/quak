// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { RowTypeModal } from "./RowTypeModal";

const columns = [{ name: "id", dataType: "int8" }];
const values = [1];
const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(cleanup);

function Harness() {
  const [open, setOpen] = createSignal(true);
  return (
    <RowTypeModal
      open={open()}
      title="public.users"
      columns={columns}
      values={values}
      onClose={() => setOpen(false)}
    />
  );
}

describe("RowTypeModal", () => {
  it("focuses the language and exposes all ten choices including Zod", async () => {
    render(() => <Harness />);
    const language = await screen.findByRole("combobox", { name: "Language" });
    await waitFor(() => expect(document.activeElement).toBe(language));
    fireEvent.pointerDown(language, { button: 0, pointerType: "mouse" });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(10));
    expect(screen.getByRole("option", { name: "Zod schema" })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "Swift" }));
    expect(language.textContent).toContain("Swift");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("copies with y and Enter and cancels with Escape or x", async () => {
    render(() => <Harness />);
    const language = await screen.findByRole("combobox", { name: "Language" });
    await waitFor(() => expect(document.activeElement).toBe(language));
    const copyButton = () => screen.getByRole("button", { name: /Copy type/ });
    await waitFor(() => expect(copyButton().hasAttribute("disabled")).toBe(false));

    fireEvent.keyDown(document, { key: "t" });
    expect(document.activeElement).toBe(language);
    fireEvent.pointerDown(language, { button: 0, pointerType: "mouse" });
    fireEvent.click(screen.getByRole("option", { name: "Zod schema" }));
    expect(language.textContent).toContain("Zod schema");
    await waitFor(() => expect(copyButton().hasAttribute("disabled")).toBe(false));
    fireEvent.keyDown(document, { key: "y" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("z.object"));

    cleanup();
    render(() => <Harness />);
    await screen.findByRole("combobox", { name: "Language" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    cleanup();
    render(() => <Harness />);
    await screen.findByRole("combobox", { name: "Language" });
    fireEvent.keyDown(document, { key: "x" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    cleanup();
    render(() => <Harness />);
    await screen.findByRole("combobox", { name: "Language" });
    await waitFor(() => expect(screen.getByRole("button", { name: /Copy type/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.keyDown(document, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
