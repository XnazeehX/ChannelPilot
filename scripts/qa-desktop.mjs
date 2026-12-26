// Inspects the running desktop app through WebView2 remote debugging.
// Launch the app first with:  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9222'
// Usage: node scripts/qa-desktop.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const outDir = process.argv[2] ?? "qa";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const context = browser.contexts()[0];
const page = context.pages().find((p) => p.url().startsWith("http://tauri.localhost")) ?? context.pages()[0];
const issues = [];
page.on("console", (msg) => {
  if (msg.type() === "error") issues.push(`[console.error] ${msg.text()}`);
});
page.on("pageerror", (err) => issues.push(`[pageerror] ${err.message}`));

console.log("url:", page.url());
await page.waitForSelector(".app-shell, .splash-card", { timeout: 20000 });
await page.waitForTimeout(1200);

const shell = await page.locator(".app-shell").count();
console.log("shell rendered:", shell === 1);
if (shell === 1) {
  const state = await page.evaluate(async () => {
    const s = await window.__TAURI_INTERNALS__.invoke("get_app_state");
    return {
      appVersion: s.appVersion,
      dataDir: s.dataDir,
      accounts: s.accounts.length,
      queue: s.queue.length,
      history: s.history.length,
      cooldownSecs: s.settings.cooldownSecs,
      quotaLimit: s.settings.quotaLimit,
      hasOauthClient: Boolean(s.settings.oauthClientId),
      hasClientSecret: s.settings.hasClientSecret,
    };
  });
  console.log("ipc get_app_state:", JSON.stringify(state));

  const invokeCheck = await page.evaluate(async () => {
    try {
      // Safe read-only command through the real Tauri bridge.
      const list = await window.__TAURI_INTERNALS__.invoke("list_playlists", { channelId: "does-not-exist" });
      return { ok: true, list };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  });
  console.log("ipc error-path check:", JSON.stringify(invokeCheck).slice(0, 260));

  for (const [label, name] of [
    ["Overview", "d01-overview"],
    ["Channels", "d02-channels"],
    ["New upload", "d03-compose"],
    ["Upload queue", "d04-queue"],
    ["Library", "d05-library"],
    ["History", "d06-history"],
    ["Settings", "d07-settings"],
  ]) {
    await page.locator(".sidebar .nav-item", { hasText: label }).first().click();
    await page.waitForTimeout(450);
    await page.screenshot({ path: join(outDir, `${name}.png`) });
    const heading = await page.locator(".topbar h1").innerText();
    console.log("page:", label, "->", heading.trim());
  }

  // Setup guide modal through the real app.
  await page.locator("button", { hasText: "Open the step-by-step setup guide" }).click();
  await page.waitForSelector(".modal", { timeout: 5000 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(outDir, "d08-guide.png") });
  console.log("guide modal:", (await page.locator(".modal h2").innerText()).trim());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // Settings: confirm the form shows the persisted/default values from Rust.
  await page.locator(".sidebar .nav-item", { hasText: "Settings" }).first().click();
  await page.waitForTimeout(400);
  const gap = await page.locator(".field").filter({ hasText: "Gap between uploads (seconds)" }).locator("input").first().inputValue();
  const quota = await page.locator(".field").filter({ hasText: "YouTube API daily quota" }).locator("input").first().inputValue();
  console.log("settings inputs:", JSON.stringify({ gap, quota }));
  console.log("shell after IPC:", await page.evaluate(() => typeof window.__TAURI__ === "object" || typeof window.__TAURI_INTERNALS__ === "object"));
}

console.log("issues:", issues.length ? "\n" + issues.join("\n") : "none");
await browser.close();
