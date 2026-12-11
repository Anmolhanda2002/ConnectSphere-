import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import sharp from "sharp";

/**
 * Two (and three) real users in separate browser contexts, exercising the
 * end-to-end acceptance flow against a running server.
 */

const stamp = Date.now().toString(36);
let n = 0;

interface User {
  name: string;
  username: string;
  email: string;
  password: string;
}

function newUser(name: string): User {
  n += 1;
  const username = `${name.toLowerCase()}${stamp}${n}`;
  return { name: `${name} Tester`, username, email: `${username}@example.test`, password: "Passw0rd!x" };
}

async function register(browser: Browser, user: User): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/register");
  await page.getByLabel("Full name").fill(user.name);
  await page.getByLabel("Username").fill(user.username);
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole("heading", { name: "Chats" })).toBeVisible();
  return { context, page };
}

async function startChat(page: Page, other: User) {
  await page.getByRole("button", { name: "New chat" }).first().click();
  await page.getByLabel("Search people").fill(other.username);
  await page.getByRole("button", { name: new RegExp(other.name) }).click();
  await expect(page).toHaveURL(/\/chat\/[a-f0-9]{24}$/);
}

async function send(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(text);
  await box.press("Enter");
}

function bubble(page: Page, text: string) {
  return page.locator("[data-seq]").filter({ hasText: text });
}

test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Multi-user flow runs on desktop; mobile layout is covered separately");

let alice: User;
let bob: User;
let a: { context: BrowserContext; page: Page };
let b: { context: BrowserContext; page: Page };
let conversationUrl = "";

test.beforeAll(async ({ browser }) => {
  alice = newUser("Alice");
  bob = newUser("Bob");
  a = await register(browser, alice);
  b = await register(browser, bob);
});

test.afterAll(async () => {
  await a?.context.close();
  await b?.context.close();
});

test("Alice starts a chat and Bob receives the message instantly", async () => {
  await startChat(a.page, bob);
  conversationUrl = a.page.url();
  await send(a.page, "Hi Bob 👋");
  await expect(bubble(a.page, "Hi Bob 👋").getByLabel(/Sent|Delivered/)).toBeVisible();

  // Bob sees it in his list (with an unread badge) without reloading.
  const item = b.page.getByRole("link", { name: new RegExp(alice.name) });
  await expect(item).toContainText("Hi Bob 👋");
  await expect(item.getByLabel("1 unread")).toBeVisible();
});

test("delivery and read receipts reach the sender", async () => {
  await expect(bubble(a.page, "Hi Bob 👋").getByLabel("Delivered")).toBeVisible();
  await b.page.getByRole("link", { name: new RegExp(alice.name) }).click();
  await expect(bubble(b.page, "Hi Bob 👋")).toBeVisible();
  await expect(bubble(a.page, "Hi Bob 👋").getByLabel("Read")).toBeVisible();
});

test("typing indicator and replies", async () => {
  await b.page.getByRole("textbox", { name: "Message" }).pressSequentially("Hey", { delay: 30 });
  await expect(a.page.getByRole("button", { name: /typing…/ })).toBeVisible();
  await b.page.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(bubble(a.page, "Hey")).toBeVisible();
});

test("a double-submitted message appears only once", async () => {
  const box = a.page.getByRole("textbox", { name: "Message" });
  await box.fill("only once please");
  await box.press("Enter");
  await box.press("Enter");
  await expect(bubble(b.page, "only once please")).toHaveCount(1);
  await a.page.waitForTimeout(500);
  await expect(bubble(b.page, "only once please")).toHaveCount(1);
});

test("media sharing: an image travels through storage to the other side", async () => {
  const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#06b6d4" } }).png().toBuffer();
  await a.page.getByRole("button", { name: "Attach" }).click();
  const chooser = a.page.waitForEvent("filechooser");
  await a.page.getByRole("menuitem", { name: "Photos & videos" }).click();
  await (await chooser).setFiles({ name: "lagoon.png", mimeType: "image/png", buffer: png });
  await expect(a.page.getByRole("button", { name: "Send" })).toBeEnabled({ timeout: 15_000 });
  await a.page.getByRole("button", { name: "Send" }).click();
  const image = b.page.getByRole("button", { name: "Open image lagoon.png" });
  await expect(image).toBeVisible();
  await expect(image.locator("img")).toHaveJSProperty("complete", true);
  expect(await image.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test("offline recipient catches up after reconnecting", async () => {
  await b.context.setOffline(true);
  await send(a.page, "sent while you were offline");
  await expect(bubble(a.page, "sent while you were offline").getByLabel("Sent")).toBeVisible();
  await b.context.setOffline(false);
  await expect(bubble(b.page, "sent while you were offline")).toBeVisible({ timeout: 30_000 });
  await expect(bubble(a.page, "sent while you were offline").getByLabel("Read")).toBeVisible({ timeout: 15_000 });
});

test("presence: online across tabs, last seen when every tab closes", async ({ browser }) => {
  // Bob opens a second tab, then closes the first.
  const secondTab = await b.context.newPage();
  await secondTab.goto(conversationUrl);
  await expect(a.page.getByText("online", { exact: true })).toBeVisible();
  await b.page.close();
  await a.page.waitForTimeout(1_000);
  await expect(a.page.getByText("online", { exact: true })).toBeVisible();
  await secondTab.close();
  await expect(a.page.getByText(/last seen/)).toBeVisible({ timeout: 10_000 });
  b.page = await b.context.newPage();
  await b.page.goto(conversationUrl);
  await expect(a.page.getByText("online", { exact: true })).toBeVisible();
  void browser;
});

test("a stranger can't open someone else's conversation", async ({ browser }) => {
  const mallory = await register(browser, newUser("Mallory"));
  await mallory.page.goto(conversationUrl);
  await expect(mallory.page.getByText("Conversation not found")).toBeVisible();
  await expect(mallory.page.getByText("Hi Bob 👋")).toHaveCount(0);
  await mallory.context.close();
});

test("group chat: create, exchange messages", async () => {
  await a.page.goto("/chat");
  await a.page.getByRole("button", { name: "New group" }).first().click();
  await a.page.getByLabel("Search people").fill(bob.username);
  await a.page.getByRole("button", { name: new RegExp(bob.name) }).click();
  await a.page.getByRole("button", { name: "Next" }).click();
  await a.page.getByLabel("Group name").fill("Road trip");
  await a.page.getByRole("button", { name: "Create group" }).click();
  await expect(a.page).toHaveURL(/\/chat\/[a-f0-9]{24}$/);
  await expect(a.page.getByText(/created the group "Road trip"/)).toBeVisible();

  await b.page.goto("/chat");
  await b.page.getByRole("link", { name: /Road trip/ }).click();
  await send(b.page, "I'll bring snacks");
  await expect(bubble(a.page, "I'll bring snacks")).toBeVisible();
  await send(a.page, "Perfect!");
  await expect(bubble(b.page, "Perfect!")).toBeVisible();
});

test("blocking stops the conversation", async () => {
  await a.page.goto(conversationUrl);
  await a.page.getByRole("button", { name: "Conversation info" }).click();
  await a.page.getByRole("button", { name: `Block ${bob.name}` }).click();
  await a.page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(a.page.getByText("You can't message this person.")).toBeVisible();

  await b.page.goto(conversationUrl);
  await expect(b.page.getByText("You can't message this person.")).toBeVisible();
});
