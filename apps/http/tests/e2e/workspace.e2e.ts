import { expect, test } from "@playwright/test";

test("opens a project, edits and sends a request, and renders JSON", async ({ page }) => {
  await page.route("https://api.example.com/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", request: route.request().method() }) });
  });
  await page.goto("/");
  await expect(page.locator(".workspace-file-tree")).toBeVisible();
  const toggle = page.getByRole("button", { name: "Show flat file list" });
  await expect(toggle).toHaveCSS("width", "24px");
  await expect(toggle).toHaveCSS("height", "24px");
  await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await page.getByRole("textbox", { name: "Filter files…" }).fill("list.http");
  await page.locator(".workspace-file-tree").getByRole("treeitem", { name: /list\.http/ }).click();
  await expect(page.locator(".monaco-editor")).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("200 OK")).toBeVisible();
  await expect(page.locator(".http-response-content .monaco-editor")).toContainText("status");
  await expect(page.locator(".http-response-content .monaco-editor")).toContainText("ok");
  await page.locator(".http-response-content").focus();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keybindings" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("opens the command palette with Cmd+P and keeps Cmd+K as an alias", async ({ page }) => {
await page.goto("/");
await page.keyboard.press("Control+p");
await expect(page.getByRole("dialog", { name: "Quak HTTP commands" })).toBeVisible();
await page.keyboard.press("Escape");
await page.keyboard.press("Control+k");
await expect(page.getByRole("dialog", { name: "Quak HTTP commands" })).toBeVisible();
});

test("creates a new HTTP file in the open project", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".workspace-file-tree")).toBeVisible();
  await page.keyboard.press("Control+n");
  await expect(page.getByRole("dialog", { name: "New project file" })).toBeVisible();
  await page.getByRole("textbox", { name: "Path" }).fill("requests/new.http");
  await page.getByRole("button", { name: "Create file" }).click();
  await expect(page.getByRole("tab", { name: /new\.http/ })).toBeVisible();
  await expect(page.locator(".workspace-file-tree")).toContainText("new.http");
});
