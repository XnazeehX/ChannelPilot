// Browser QA for ChannelPilot's demo mode. Run with the preview server on :4173.
// Usage: node scripts/qa-ui.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const outDir = process.argv[2] ?? "qa";
mkdirSync(outDir, { recursive: true });
const base = "http://localhost:4173/";
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const browser = await chromium.launch({ executablePath: edge, headless: true });
const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const issues = [];
page.on("console", (msg) => {
  if (msg.type() === "error" || msg.type() === "warning") issues.push(`[${msg.type()}] ${msg.text()}`);
});
page.on("pageerror", (err) => issues.push(`[pageerror] ${err.message}`));

const shot = async (name) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: false });
  console.log("shot", name);
};

await page.goto(base + "?demo=populated", { waitUntil: "networkidle" });
await page.waitForSelector(".app-shell", { timeout: 15000 });
await shot("01-overview");

const navTo = async (label) => {
  await page.locator(".sidebar .nav-item", { hasText: label }).first().click();
  await page.waitForTimeout(400);
};

await navTo("Channels");
await shot("02-channels");

await navTo("New upload");
await shot("03-compose");

await navTo("Upload queue");
await shot("04-queue");

await navTo("Library");
await page.waitForTimeout(900);
await shot("05-library");

await navTo("History");
await shot("06-history");

await navTo("Settings");
await shot("07-settings");

// Setup guide modal
await page.locator("button", { hasText: /setup guide|google cloud guide/i }).first().click().catch(() => {});
await page.waitForTimeout(400);
await shot("08-guide");
await page.keyboard.press("Escape");

// Empty onboarding (fresh session so no stored page leaks in)
const emptyContext = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
const emptyPage = await emptyContext.newPage();
await emptyPage.goto(base + "?demo=empty", { waitUntil: "networkidle" });
await emptyPage.waitForSelector(".app-shell", { timeout: 15000 });
await emptyPage.waitForTimeout(350);
await emptyPage.screenshot({ path: join(outDir, "09-onboarding-empty.png") });
console.log("shot 09-onboarding-empty");
await emptyContext.close();

console.log("issues:", issues.length ? "\n" + issues.join("\n") : "none");
await browser.close();
