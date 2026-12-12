import { describe, expect, it } from "vitest";
import {
  createEngine,
  normalizeStroke,
  parseKeys,
  type Binding,
  type KeyEventLike,
} from "./engine";

function ev(key: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  };
}

const NORMAL = { mode: "normal" as const, scope: "grid" };

describe("normalizeStroke", () => {
  it("normalizes plain keys", () => {
    expect(normalizeStroke(ev("j"))).toBe("j");
    expect(normalizeStroke(ev("?"))).toBe("?");
    expect(normalizeStroke(ev("/"))).toBe("/");
    expect(normalizeStroke(ev("Enter"))).toBe("Enter");
    expect(normalizeStroke(ev("Escape"))).toBe("Esc");
  });

  it("collapses Cmd and Ctrl to Cmd", () => {
    expect(normalizeStroke(ev("k", { metaKey: true }))).toBe("Cmd+K");
    expect(normalizeStroke(ev("k", { ctrlKey: true }))).toBe("Cmd+K");
    expect(parseKeys("Ctrl+H")).toEqual(parseKeys("Cmd+H"));
    expect(parseKeys("ctrl+shift+l")).toEqual(["Cmd+Shift+L"]);
  });

  it("keeps Shift for named keys and modified printable chords", () => {
    expect(normalizeStroke(ev("Tab", { shiftKey: true }))).toBe("Shift+Tab");
    expect(normalizeStroke(ev("?", { shiftKey: true }))).toBe("?");
    expect(normalizeStroke(ev("e", { metaKey: true, shiftKey: true }))).toBe("Cmd+Shift+E");
  });

  it("distinguishes shifted uppercase Vim keys", () => {
    expect(normalizeStroke(ev("G", { shiftKey: true }))).toBe("G");
    expect(normalizeStroke(ev("L", { shiftKey: true }))).toBe("L");
    expect(normalizeStroke(ev("g"))).toBe("g");
  });

  it("ignores bare modifier presses", () => {
    expect(normalizeStroke(ev("Shift", { shiftKey: true }))).toBeNull();
    expect(normalizeStroke(ev("Meta", { metaKey: true }))).toBeNull();
  });
});

describe("parseKeys", () => {
  it("splits chords per character", () => {
    expect(parseKeys("yy")).toEqual(["y", "y"]);
    expect(parseKeys("gg")).toEqual(["g", "g"]);
  });
  it("keeps modifier chords as one stroke", () => {
    expect(parseKeys("Cmd+K")).toEqual(["Cmd+K"]);
  });
  it("treats named keys as one canonical stroke", () => {
    expect(parseKeys("enter")).toEqual(["Enter"]);
    expect(parseKeys("Enter")).toEqual(["Enter"]);
    expect(parseKeys("escape")).toEqual(["Esc"]);
    expect(parseKeys("Esc")).toEqual(["Esc"]);
    expect(parseKeys("tab")).toEqual(["Tab"]);
    expect(parseKeys("ArrowDown")).toEqual(["ArrowDown"]);
    expect(parseKeys("f5")).toEqual(["F5"]);
  });
  it("canonicalizes the key inside modifier chords", () => {
    expect(parseKeys("Cmd+enter")).toEqual(["Cmd+Enter"]);
    expect(parseKeys("Shift+tab")).toEqual(["Shift+Tab"]);
    expect(parseKeys("Shift+L")).toEqual(["L"]);
    expect(parseKeys("Shift+H")).toEqual(["H"]);
  });
  it("matches a named-key binding against the real event", () => {
    const engine = createEngine({
      bindings: [{ keys: "enter", command: "connect", scope: "connections" }],
    });
    expect(engine.handle(ev("Enter"), { mode: "normal", scope: "connections" })).toEqual({
      type: "matched",
      command: "connect",
    });
  });
});

describe("engine", () => {
  const bindings: Binding[] = [
    { keys: "j", command: "grid.down", scope: "grid" },
    { keys: "yy", command: "grid.copyRow", scope: "grid" },
    { keys: "yj", command: "grid.copyJson", scope: "grid" },
    { keys: "Esc", command: "mode.normal", modes: ["insert", "visual"] },
    { keys: "Cmd+K", command: "palette.open", modes: ["normal", "insert", "visual"] },
    { keys: "h", command: "global.help" }, // global scope
  ];

  function make(nowRef = { t: 0 }) {
    return createEngine({
      bindings: [...bindings],
      now: () => nowRef.t,
    });
  }

  it("matches single-stroke bindings in scope", () => {
    const engine = make();
    expect(engine.handle(ev("j"), NORMAL)).toEqual({
      type: "matched",
      command: "grid.down",
    });
  });

  it("resolves two-stroke chords", () => {
    const engine = make();
    expect(engine.handle(ev("y"), NORMAL)).toEqual({
      type: "pending",
      buffer: "y",
    });
    expect(engine.handle(ev("y"), NORMAL)).toEqual({
      type: "matched",
      command: "grid.copyRow",
    });
    expect(engine.pending()).toBe("");
  });

  it("expires chords after the timeout", () => {
    const nowRef = { t: 0 };
    const engine = make(nowRef);
    engine.handle(ev("y"), NORMAL);
    nowRef.t = 401;
    // Second "y" arrives too late: buffer cleared, so "y" alone is pending again.
    expect(engine.handle(ev("y"), NORMAL)).toEqual({
      type: "pending",
      buffer: "y",
    });
  });

  it("drops the buffer on a non-matching follow-up", () => {
    const engine = make();
    engine.handle(ev("y"), NORMAL);
    expect(engine.handle(ev("z"), NORMAL)).toEqual({ type: "unmatched" });
    expect(engine.pending()).toBe("");
  });

  it("does not fire normal-mode bindings in insert mode", () => {
    const engine = make();
    const insert = { mode: "insert" as const, scope: "grid" };
    expect(engine.handle(ev("j"), insert)).toEqual({ type: "unmatched" });
    expect(engine.handle(ev("Escape"), insert)).toEqual({
      type: "matched",
      command: "mode.normal",
    });
  });

  it("fires global modifier chords in any mode", () => {
    const engine = make();
    const insert = { mode: "insert" as const, scope: "editor" };
    expect(engine.handle(ev("k", { metaKey: true }), insert)).toEqual({
      type: "matched",
      command: "palette.open",
    });
  });

  it("applies global-scope bindings in any scope", () => {
    const engine = make();
    expect(engine.handle(ev("h"), { mode: "normal", scope: "list" })).toEqual({
      type: "matched",
      command: "global.help",
    });
  });

  it("prefers scope-specific bindings over global on conflict", () => {
    const engine = createEngine({
      bindings: [
        { keys: "p", command: "global.preview" },
        { keys: "p", command: "explain.inspector", scope: "explain" },
      ],
    });
    expect(engine.handle(ev("p"), { mode: "normal", scope: "explain" })).toEqual({
      type: "matched",
      command: "explain.inspector",
    });
    expect(engine.handle(ev("p"), { mode: "normal", scope: "grid" })).toEqual({
      type: "matched",
      command: "global.preview",
    });
  });
});
