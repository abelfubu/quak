import { describe, expect, it } from "vitest";
import { parseGlobalAppearance } from "./appearance";

describe("parseGlobalAppearance", () => {
  it("reads nested and flat suite appearance values", () => {
    expect(parseGlobalAppearance("appearance:\n  theme: dark\n  colorTheme: catppuccin\n  primaryColor: '#ff6600'\n")).toEqual({ theme: "dark", colorTheme: "catppuccin", primaryColor: "#ff6600" });
    expect(parseGlobalAppearance("theme: light\ncolorTheme: tokyo-night\nprimaryColor: null\n")).toEqual({ theme: "light", colorTheme: "tokyo-night", primaryColor: null });
  });

  it("parses dedicated light and dark accent colors", () => {
    expect(parseGlobalAppearance("primaryColorLight: '#000000'\nprimaryColorDark: '#ffffff'\n")).toEqual({ primaryColorLight: "#000000", primaryColorDark: "#ffffff" });
  });

  it("ignores unrelated or invalid values", () => {
    expect(parseGlobalAppearance("vim: false\ntheme: invalid\n")).toEqual({});
  });
});
