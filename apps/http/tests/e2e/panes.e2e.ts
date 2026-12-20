import { expect, test } from "@playwright/test";

test("navigates sidebar, editor, and read-only response with Ctrl+H/L", async ({ page }) => {
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok" }) });
  });
  await page.goto("/");
  await expect(page.locator(".workspace-file-tree")).toBeVisible();
  await page.getByRole("tree").focus();
  await page.keyboard.press("Control+l");
  await expect(page.locator(".http-monaco textarea")).toBeFocused();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("200 OK")).toBeVisible();
  await page.keyboard.press("Control+l");
  const response = page.locator(".http-response-content");
  await expect(response.locator(".monaco-editor")).toBeVisible();
  await expect(response.locator("textarea")).toBeFocused();
  await page.keyboard.press("Control+h");
  await expect(page.locator(".http-monaco textarea")).toBeFocused();
  await page.keyboard.press("Control+h");
  await expect(page.getByRole("tree")).toBeFocused();
});

test("keeps response content read-only while Vim visual selection and yank remain available", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok" }) });
  });
  await page.goto("/");
  await page.getByRole("tree").focus();
  await page.keyboard.press("Control+l");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("200 OK")).toBeVisible();
  await page.keyboard.press("Control+l");
  const response = page.locator(".http-response-content");
  await expect(response.locator(".monaco-editor")).toBeVisible();
  await response.locator("textarea").focus();
  await expect(response.locator("textarea")).toBeFocused();
  await response.locator("textarea").focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("g");
  await page.keyboard.press("g");
  await page.keyboard.press("0");
  const before = await response.locator(".view-lines").textContent();
  await page.keyboard.press("i");
  await expect(response.locator(".view-lines")).toHaveText(before ?? "");
  await page.keyboard.press("v");
  await expect(page.getByText("VISUAL", { exact: true })).toBeVisible();
  await page.keyboard.press("a");
  await page.keyboard.press("{");
  await page.keyboard.press("y");
  await expect(page.getByText("NORMAL", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("status");
});

test("highlights JSON response syntax", async ({ page }) => {
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ json: { status: "ok", count: 1 } });
  });
  await page.goto("/");
  await page.keyboard.press("Control+Enter");
  const response = page.locator(".http-response-content");
  await expect(response.locator(".monaco-editor")).toBeVisible();
  await expect.poll(() => response.locator(".view-lines span").evaluateAll((spans) => spans.some((span) => /mtk[2-9]/.test(span.className)))).toBe(true);
});

test("supports bracket text objects in the read-only response", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ json: [{ status: "ok" }] });
  });
  await page.goto("/");
  await page.keyboard.press("Control+Enter");
  const response = page.locator(".http-response-content");
  await expect(response.locator(".monaco-editor")).toBeVisible();
  await response.locator("textarea").focus();
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.keyboard.press("y");
  await page.keyboard.press("a");
  await page.keyboard.press("[");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("status");
});

test("supports Vim object yanks in the read-only response", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ json: { status: "ok" } });
  });
  await page.goto("/");
  await page.keyboard.press("Control+Enter");
  const response = page.locator(".http-response-content");
  await expect(response.locator(".monaco-editor")).toBeVisible();
  await response.locator("textarea").focus();
  await page.keyboard.press("y");
  await page.keyboard.press("a");
  await page.keyboard.press("{");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("status");
});
