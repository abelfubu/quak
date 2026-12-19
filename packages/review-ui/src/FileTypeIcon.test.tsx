// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { FileTypeIcon, fileTypeFor } from "./FileTypeIcon";

afterEach(cleanup);

describe("file type icons", () => {
  it("maps common extensions, special filenames, and fallbacks", () => {
    expect(fileTypeFor("src/App.tsx")).toBe("typescript");
    expect(fileTypeFor("src/types.d.ts")).toBe("typescript");
    expect(fileTypeFor("scripts/build.js")).toBe("javascript");
    expect(fileTypeFor("Cargo.toml")).toBe("rust");
    expect(fileTypeFor("pnpm-lock.yaml")).toBe("lock");
    expect(fileTypeFor("assets/logo.svg")).toBe("image");
    expect(fileTypeFor("README.md")).toBe("markdown");
    expect(fileTypeFor("LICENSE")).toBe("file");
  });

  it("renders a decorative inline SVG with the detected type", () => {
    const { container } = render(() => <FileTypeIcon path="src/App.tsx" />);
    const icon = container.querySelector("svg");
    expect(icon?.getAttribute("data-file-type")).toBe("typescript");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.textContent).toContain("TS");
  });
});
