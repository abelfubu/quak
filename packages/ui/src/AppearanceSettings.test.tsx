// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppearanceSettings } from "./AppearanceSettings";

afterEach(cleanup);

describe("AppearanceSettings", () => {
  it("renders the suite appearance, theme, and accent rows", () => {
    const onChange = vi.fn();
    render(() => (
      <AppearanceSettings
        value={{ theme: "system", colorTheme: "github", primaryColor: null }}
        resolved="dark"
        onChange={onChange}
      />
    ));

    const group = screen.getByRole("group", { name: "Appearance" });
    expect(Array.from(group.querySelectorAll("button")).map((button) => button.textContent)).toEqual([
      "System", "Dark", "Light",
    ]);
    expect(screen.getByRole("combobox", { name: /Theme/ }).textContent).toContain("GitHub");
    expect((screen.getByLabelText("Accent color") as HTMLInputElement).value).toBe("#fb923c");

    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(onChange).toHaveBeenCalledWith({ theme: "dark" });
    fireEvent.input(screen.getByLabelText("Accent color"), { target: { value: "#3b82f6" } });
    expect(onChange).toHaveBeenCalledWith({ primaryColor: "#3b82f6" });
  });
});
