import { expect, test } from "@playwright/test";

test.describe("application shell", () => {
  test("renders the landing page for end users", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/ConnectSphere/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /Create your free account/ })).toHaveAttribute("href", "/register");
    // No infrastructure details on the public page.
    await expect(page.getByText(/MongoDB|Redis|Socket\.IO/)).toHaveCount(0);
  });

  test("server health stays available to operators", async ({ request }) => {
    const res = await request.get("/readyz");
    expect(res.ok()).toBe(true);
    expect((await res.json()).checks.mongodb.ok).toBe(true);
  });

  test("theme choice applies immediately and survives a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/dark/);

    // The toggle cycles system → light → dark.
    const toggle = page.getByRole("button", { name: /theme/i });
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect(toggle).toHaveAccessibleName(/light theme/i);
    await toggle.click();
    await expect(html).toHaveClass(/dark/);

    await page.reload();
    await expect(html).toHaveClass(/dark/);
  });

  test("has no horizontal overflow", async ({ page }) => {
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("serves baseline security headers", async ({ request }) => {
    const response = await request.get("/");
    const headers = response.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("shows a branded 404 page", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });
});

test.describe("realtime gateway", () => {
  test("refuses an anonymous Socket.IO connection from the browser", async ({ page }) => {
    await page.goto("/");
    // Raw Engine.IO handshake + Socket.IO CONNECT packet, as the client library would send.
    const result = await page.evaluate(async () => {
      const open = await fetch("/socket.io/?EIO=4&transport=polling").then((r) => r.text());
      const sid = JSON.parse(open.slice(1)).sid as string;
      await fetch(`/socket.io/?EIO=4&transport=polling&sid=${sid}`, { method: "POST", body: "40" });
      return fetch(`/socket.io/?EIO=4&transport=polling&sid=${sid}`).then((r) => r.text());
    });
    // "44" = CONNECT_ERROR packet
    expect(result).toContain('44{"message":"Authentication required","data":{"code":"UNAUTHORIZED"}}');
  });

  test("liveness and readiness endpoints respond", async ({ request }) => {
    expect((await request.get("/healthz")).status()).toBe(200);
    const ready = await request.get("/readyz");
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toMatchObject({ status: "ready" });
  });
});
