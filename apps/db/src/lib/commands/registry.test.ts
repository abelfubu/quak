// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createCommandRegistry, type Command } from "./registry";

const command: Command = { id: "grid.next", title: "Next row", group: "Grid", keys: "j", scope: "grid", run() {} };

beforeEach(() => localStorage.clear());

describe("command key overrides", () => {
  it("updates live bindings and persists a remap", () => {
    const registry = createCommandRegistry();
    registry.register(command);
    expect(registry.remap("grid.next", "x")).toBeUndefined();
    expect(registry.get("grid.next")?.keys).toBe("x");
    expect(registry.get("grid.next")?.defaultKeys).toBe("j");
    expect(registry.bindings()[0]?.keys).toBe("x");
    expect(localStorage.getItem("quak-db.keybinds.v1")).toContain('"grid.next":"x"');
  });

  it("rejects conflicts in one scope but allows another scope", () => {
    const registry = createCommandRegistry();
    registry.register(command, { ...command, id: "grid.down", title: "Move down", keys: "k" });
    expect(registry.remap("grid.down", "j")).toContain("Next row");
    registry.register({ ...command, id: "editor.save", title: "Save", keys: "s", scope: "editor" });
    expect(registry.remap("editor.save", "j")).toBeUndefined();
  });

  it("restores overrides on re-registration and resets defaults", () => {
    const registry = createCommandRegistry();
    const unregister = registry.register(command);
    registry.remap("grid.next", "x");
    unregister();
    registry.register(command);
    expect(registry.get("grid.next")?.keys).toBe("x");
    registry.resetKeys();
    expect(registry.get("grid.next")?.keys).toBe("j");
    expect(localStorage.getItem("quak-db.keybinds.v1")).toBe("{}");
  });
});
