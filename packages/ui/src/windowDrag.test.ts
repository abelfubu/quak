// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { startWindowDrag } from "./windowDrag";

describe("startWindowDrag", () => {
  afterEach(() => {
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("starts dragging from header content but not interactive controls", () => {
    const invoke = vi.fn(() => Promise.resolve());
    (window as unknown as { __TAURI_INTERNALS__: { invoke: typeof invoke } }).__TAURI_INTERNALS__ = { invoke };
    const header = document.createElement("header");
    const brand = document.createElement("span");
    const button = document.createElement("button");
    header.append(brand, button);
    header.addEventListener("mousedown", startWindowDrag);
    document.body.append(header);

    brand.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(invoke).toHaveBeenCalledWith("plugin:window|start_dragging");

    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(invoke).toHaveBeenCalledTimes(1);
    header.remove();
  });
});
