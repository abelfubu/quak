// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataGrid } from "./DataGrid";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

describe("DataGrid sticky offsets", () => {
  it("fully reveals the first data column instead of leaving it under the sticky row numbers", async () => {
    const [col, setCol] = createSignal(0);
    const view = render(() => (
      <DataGrid
        columns={[{ name: "id", dataType: "int8" }, { name: "email", dataType: "text" }]}
        rows={[[1, "alice@example.com"]]}
        activeRow={0}
        activeCol={col()}
        onActive={() => {}}
      />
    ));
    const grid = view.getByRole("grid");

    setCol(1);
    await Promise.resolve();
    grid.scrollLeft = 120;
    setCol(0);
    await Promise.resolve();

    expect(grid.scrollLeft).toBe(0);
  });

  it("keeps the first row below the sticky header after scrolling back up", async () => {
    const [row, setRow] = createSignal(0);
    const rows = Array.from({ length: 20 }, (_, index) => [index + 1]);
    const view = render(() => (
      <DataGrid
        columns={[{ name: "id", dataType: "int8" }]}
        rows={rows}
        activeRow={row()}
        activeCol={0}
        onActive={() => {}}
      />
    ));
    const grid = view.getByRole("grid");
    const bodyRows = grid.querySelectorAll<HTMLElement>("tbody tr");
    bodyRows.forEach((element, index) => {
      Object.defineProperty(element, "offsetTop", { value: 32 + index * 32 });
      Object.defineProperty(element, "offsetHeight", { value: 32 });
    });
    Object.defineProperty(grid, "clientHeight", { value: 160 });
    Object.defineProperty(grid.querySelector("thead"), "getBoundingClientRect", {
      value: () => ({ height: 32 }),
    });

    setRow(10);
    await Promise.resolve();
    grid.scrollTop = 256;
    setRow(0);
    await Promise.resolve();

    expect(grid.scrollTop).toBe(0);
  });
});
