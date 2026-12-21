// @vitest-environment jsdom
import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { Kbd } from "./Kbd";

afterEach(cleanup);

describe("Kbd shortcuts", () => {
  it("separates Shift from the letter in modified shortcuts", async () => {
    render(() => <Kbd keys="Shift+V" />);
    expect(await screen.findByText("Shift")).toBeTruthy();
    expect(screen.getByText("V")).toBeTruthy();
  });

  it("keeps unmodified letters unchanged", async () => {
    render(() => <Kbd keys="v" />);
    expect(await screen.findByText("v")).toBeTruthy();
    expect(screen.queryByText("Shift")).toBeNull();
  });
});
