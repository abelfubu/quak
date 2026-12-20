// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { FileTypeIcon, fileTypeFor } from "./FileTypeIcon";

afterEach(cleanup);

describe("file type icons", () => {
  it("maps common extensions, special filenames, and fallbacks", () => {
    expect(fileTypeFor("src/App.tsx")).toBe("react");
    expect(fileTypeFor("src/types.d.ts")).toBe("typescript-def");
    expect(fileTypeFor("scripts/build.js")).toBe("javascript");
    expect(fileTypeFor("Cargo.toml")).toBe("rust");
    expect(fileTypeFor("pnpm-lock.yaml")).toBe("pnpm");
    expect(fileTypeFor("assets/logo.svg")).toBe("image");
    expect(fileTypeFor("requests/health.http")).toBe("http");
    expect(fileTypeFor("requests/health.rest")).toBe("http");
    expect(fileTypeFor("README.md")).toBe("readme");
    expect(fileTypeFor("LICENSE")).toBe("file");
  });

  it("renders a decorative inline SVG with the detected type", () => {
    const { container } = render(() => <FileTypeIcon path="src/App.tsx" />);
    const icon = container.querySelector("img");
    expect(icon?.getAttribute("data-file-type")).toBe("react");
    expect(icon?.getAttribute("src")).toContain("data:image/svg+xml");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
  });
});
