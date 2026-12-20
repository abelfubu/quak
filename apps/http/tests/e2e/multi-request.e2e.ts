import { expect, test } from "@playwright/test";

test("executes only the request under the cursor in a ### document", async ({ page }) => {
  let method = "";
  let url = "";
  await page.route("https://api.example.com/**", async (route) => {
    method = route.request().method();
    url = route.request().url();
    await route.fulfill({ json: { deleted: true } });
  });
  await page.goto("/");
  await page.getByRole("textbox", { name: "Filter files…" }).fill("multi.http");
  await page.getByRole("treeitem", { name: "multi.http", exact: true }).click();
  await page.locator(".http-monaco textarea").focus();
  await page.locator(".http-monaco .view-line").last().click();
  await expect(page.locator(".http-monaco")).toHaveAttribute("data-cursor-line", "5");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".http-response-content")).toContainText("deleted");
  expect(method).toBe("DELETE");
  expect(url).toBe("https://api.example.com/v1/users/1");
});
