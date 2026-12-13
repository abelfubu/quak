import { describe, expect, it } from "vitest";
import { languageForPath, parseDiff } from "./diff";

const patch = `@@ -1,4 +1,4 @@
 const one = 1;
-const oldName = 2;
+const newName = 2;
 const three = 3;`;

describe("review diff", () => {
  it("pairs changed lines and preserves line numbers", () => {
    const rows = parseDiff(patch);
    expect(rows[0].kind).toBe("hunk");
    expect(rows[2].left).toMatchObject({ line: 2, text: "const oldName = 2;" });
    expect(rows[2].right).toMatchObject({ line: 2, text: "const newName = 2;" });
  });

  it("separates deletion and addition rows in unified mode", () => {
    const rows = parseDiff(patch, "unified");
    const changes = rows.filter((row) => row.kind === "change");
    expect(changes).toHaveLength(2);
    expect(changes[0].left?.line).toBe(2);
    expect(changes[1].right?.line).toBe(2);
  });

  it("handles new files and no-newline markers", () => {
    const rows = parseDiff("@@ -0,0 +1,2 @@\n+first\n+second\n\\ No newline at end of file");
    expect(rows.filter((row) => row.kind === "change")).toHaveLength(2);
    expect(rows[1].right?.line).toBe(1);
  });

  it("can hide whitespace-only edits", () => {
    const rows = parseDiff("@@ -1 +1 @@\n-const value = 1;\n+const   value = 1;", "split", true);
    expect(rows.filter((row) => row.kind === "change")).toHaveLength(0);
  });

  it("maps common filename extensions to Shiki languages", () => {
    expect(languageForPath("src/App.tsx")).toBe("tsx");
    expect(languageForPath("src-tauri/src/lib.rs")).toBe("rust");
    expect(languageForPath("review.yml")).toBe("yaml");
  });
});
