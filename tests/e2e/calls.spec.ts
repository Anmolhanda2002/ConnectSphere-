import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Real WebRTC between two browsers: Socket.IO signalling, then media over a
 * peer connection (Chromium's fake camera/microphone).
 */

test.skip(({ isMobile }) => isMobile, "Runs once on desktop");

const stamp = Date.now().toString(36);

async function registerIn(browser: Browser, name: string): Promise<{ page: Page; username: string; close: () => Promise<void> }> {
  const context = await browser.newContext({ permissions: ["camera", "microphone"] });
  const page = await context.newPage();
  const username = `${name.toLowerCase()}${stamp}`;
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`${name} Caller`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("E-mail").fill(`${username}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill("Passw0rd!x");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  return { page, username, close: () => context.close() };
}

test("video call: ring, answer, connect media, hang up", async ({ baseURL }) => {
  const browser = await chromium.launch({
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });
  try {
    // Contexts from this dedicated browser need the configured base URL.
    const browserWithBase = { newContext: (o: object) => browser.newContext({ baseURL, ...o }) } as unknown as Browser;
    const caller = await registerIn(browserWithBase, "Cora");
    const callee = await registerIn(browserWithBase, "Dev");

    await caller.page.getByRole("button", { name: "New chat" }).first().click();
    await caller.page.getByLabel("Search people").fill(callee.username);
    await caller.page.getByRole("button", { name: /Dev Caller/ }).click();
    await expect(caller.page).toHaveURL(/\/chat\/[a-f0-9]{24}$/);

    await caller.page.getByRole("button", { name: "Video call" }).click();
    const incoming = callee.page.getByRole("alertdialog", { name: /Incoming call from Cora Caller/ });
    await expect(incoming).toBeVisible();
    await incoming.getByRole("button", { name: "Accept" }).click();

    // Both sides reach "connected": the status shows a running duration.
    const callerDialog = caller.page.getByRole("dialog", { name: /Call with Dev Caller/ });
    const calleeDialog = callee.page.getByRole("dialog", { name: /Call with Cora Caller/ });
    await expect(callerDialog.getByText(/^\d+:\d{2}$/)).toBeVisible({ timeout: 20_000 });
    await expect(calleeDialog.getByText(/^\d+:\d{2}$/)).toBeVisible({ timeout: 20_000 });

    // Remote video is actually flowing on the caller's side.
    const remoteVideo = callerDialog.locator("video").first();
    await expect.poll(() => remoteVideo.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);

    await callerDialog.getByRole("button", { name: "Mute" }).click();
    await expect(calleeDialog.getByText(/muted/)).toBeVisible();

    await calleeDialog.getByRole("button", { name: "End call" }).click();
    await expect(callerDialog.getByText("Call ended")).toBeVisible();

    await caller.page.goto("/calls");
    await expect(caller.page.getByText(/Video ·/)).toBeVisible();
    await caller.close();
    await callee.close();
  } finally {
    await browser.close();
  }
});
