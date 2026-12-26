// Interaction QA for ChannelPilot demo mode (preview server on :4173).
// Usage: node scripts/qa-flows.mjs [outDir]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const outDir = process.argv[2] ?? "qa";
mkdirSync(outDir, { recursive: true });
const base = "http://localhost:4173/";
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const browser = await chromium.launch({ executablePath: edge, headless: true });
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await context.newPage();
const issues = [];
const log = (...a) => console.log(...a);
const check = (cond, label) => {
  if (cond) log("  PASS", label);
  else {
    log("  FAIL", label);
    issues.push("FAIL: " + label);
  }
};
page.on("console", (msg) => {
  if (msg.type() === "error") issues.push(`[console.error] ${msg.text()}`);
});
page.on("pageerror", (err) => issues.push(`[pageerror] ${err.message}`));

const shot = async (name) => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  log("  shot", name);
};
const navTo = async (label) => {
  await page.locator(".sidebar .nav-item", { hasText: label }).first().click();
  await page.waitForTimeout(350);
};
const toastText = async () => {
  await page.waitForSelector(".toast", { timeout: 6000 });
  return page.locator(".toast").last().innerText();
};
const waitToast = async (pattern, timeout = 8000) => {
  await page.locator(".toast").filter({ hasText: pattern }).last().waitFor({ timeout });
  return page.locator(".toast").filter({ hasText: pattern }).last().innerText();
};
const closeModalIfAny = async () => {
  const cancel = page.locator(".modal-foot button", { hasText: /^Cancel$/ });
  if (await cancel.count()) await cancel.last().click();
  await page.waitForTimeout(200);
};

await page.goto(base + "?demo=populated", { waitUntil: "networkidle" });
await page.waitForSelector(".app-shell", { timeout: 15000 });

// 1. Compose -> pick files -> customize one -> queue batch ------------------------------------------------
log("Flow: compose & queue batch");
await navTo("New upload");
await page.locator("button", { hasText: "Choose videos" }).click();
await page.waitForSelector(".file-row", { timeout: 5000 });
const fileCount = await page.locator(".file-row").count();
check(fileCount >= 1, `mock picker added files (${fileCount})`);
await shot("f01-compose-with-files");

await page.locator(".file-row .file-edit").first().click();
await page.waitForSelector(".modal", { timeout: 4000 });
await shot("f02-compose-customize-modal");
const modalInput = page.locator(".modal .field").filter({ hasText: /^Title/ }).locator("input").first();
await modalInput.fill("Custom title for the first video");
await page.locator(".modal-foot .btn-primary").click();
await page.waitForSelector(".modal", { state: "detached", timeout: 4000 });
check((await page.locator(".file-sub").first().innerText()).includes("Custom title"), "per-file title override shown in file list");

// fill a batch title template so validation passes
const titleInput = page.locator(".meta-form .field").filter({ hasText: "Title template" }).locator("input").first();
await titleInput.fill("Demo batch — {filename}");
await shot("f03-compose-ready");
await page.locator(".summary-cta").click();
let toast = await toastText();
log("  toast:", toast.replace(/\n/g, " | "));
check(/queue/i.test(toast), "queueing shows success toast");
await page.waitForTimeout(500);
await shot("f04-after-queue");
const heading = await page.locator(".topbar h1").innerText().catch(() => "");
log("  current page heading:", heading);

// 2. Queue: cancel the first queued job (with confirm dialog) ----------------------------------------------
if (await page.locator(".topbar h1", { hasText: /upload queue/i }).count() === 0) await navTo("Upload queue");
log("Flow: queue cancel");
const rowsBefore = await page.locator(".queue-row").count();
// Cancelling a queued job happens immediately.
const cancelBtn = page.locator(".queue-row:not(.is-uploading) .queue-actions button").filter({ hasText: "Cancel" }).first();
await cancelBtn.click();
toast = await toastText();
log("  toast:", toast.replace(/\n/g, " | "));
check(/cancelled/i.test(toast), "queued job cancel shows toast");
await page.waitForTimeout(400);
const rowsAfter = await page.locator(".queue-row").count();
check(rowsAfter === rowsBefore - 1, `cancel removed a queue row (${rowsBefore} -> ${rowsAfter})`);

// Cancelling the active upload asks for confirmation first.
await page.locator(".queue-row.is-uploading .queue-actions button", { hasText: "Cancel upload" }).click();
await page.waitForSelector(".modal", { timeout: 4000 });
await shot("f05-confirm-cancel-upload");
check((await page.locator(".modal").innerText()).includes("Stop uploading"), "active upload cancel opens confirm dialog");
await page.locator(".modal-foot button", { hasText: "Keep it" }).click();
await page.waitForSelector(".modal", { state: "detached", timeout: 3000 });
check((await page.locator(".queue-row.is-uploading").count()) === 1, "dismissing confirm keeps the active upload");

// 3. History: filter + retry ---------------------------------------------------------------------------------
log("Flow: history retry");
await navTo("History");
await page.locator(".chip-filter", { hasText: "Failed" }).click();
await page.waitForTimeout(250);
await shot("f06-history-failed");
const retry = page.locator(".history-card button", { hasText: "Retry upload" }).first();
await retry.click();
toast = await toastText();
log("  toast:", toast.replace(/\n/g, " | "));
check(/queue|retry/i.test(toast), "retry shows feedback toast");

// 4. Library: edit video details ------------------------------------------------------------------------------
log("Flow: library edit video");
await navTo("Library");
await page.waitForSelector(".video-card", { timeout: 8000 });
const titleBefore = await page.locator(".video-card h3").first().innerText();
await page.locator(".video-card .video-card-foot button", { hasText: /Edit details/i }).first().click();
await page.waitForSelector(".modal", { timeout: 4000 });
await shot("f07-library-edit-modal");
const editTitle = page.locator(".modal .meta-form .field").filter({ hasText: /^Title/ }).locator("input").first();
await editTitle.fill("Edited in QA — " + titleBefore.slice(0, 30));
await page.locator(".modal-foot .btn-primary").click();
toast = await waitToast(/updated on|Changes saved/i);
log("  toast:", toast.replace(/\n/g, " | "));
check(/updated on|Changes saved/i.test(toast), "library edit shows success toast");
await page.waitForTimeout(900);
const titlesAfter = await page.locator(".video-card h3").allInnerTexts();
check(titlesAfter.some((t) => t.includes("Edited in QA")), "library card reflects edited title");
await shot("f08-library-after-edit");

// 5. Channels: connect another Google account (demo) -----------------------------------------------------------
log("Flow: connect Google account (demo)");
await navTo("Channels");
const accountsBefore = await page.locator(".channel-card").count();
await page.locator("button", { hasText: "Add channel" }).first().click();
toast = await waitToast(/Google account added/i);
log("  toast:", toast.replace(/\n/g, " | "));
await page.waitForTimeout(600);
const accountsAfter = await page.locator(".channel-card").count();
check(accountsAfter === accountsBefore + 1, `account added (${accountsBefore} -> ${accountsAfter})`);
await shot("f09-channels-after-connect");

// 6. Settings: change upload gap & save ------------------------------------------------------------------------
log("Flow: settings save");
await navTo("Settings");
const gapInput = page.locator(".field").filter({ hasText: "Gap between uploads (seconds)" }).locator("input").first();
await gapInput.fill("180");
const saveBtn = page.locator("button", { hasText: "Save upload settings" }).first();
await saveBtn.click();
toast = await waitToast(/upload settings|Saved|saved/i);
log("  toast:", toast.replace(/\n/g, " | "));
check(/saved/i.test(toast), "settings save toast");
check((await page.locator(".side-status").innerText()).includes("≥ 3 min"), "sidebar gap updates after saving 180s");

// 7. Empty demo: onboarding buttons ------------------------------------------------------------------------------
log("Flow: onboarding (empty)");
const emptyContext = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const p2 = await emptyContext.newPage();
p2.on("pageerror", (err) => issues.push(`[empty pageerror] ${err.message}`));
await p2.goto(base + "?demo=empty", { waitUntil: "networkidle" });
await p2.waitForSelector(".onboarding-hero", { timeout: 8000 });
await p2.locator("button", { hasText: "Start Google Cloud setup" }).click();
await p2.waitForTimeout(400);
check((await p2.locator(".topbar h1").innerText()).toLowerCase().includes("settings"), "onboarding CTA opens Settings");
await p2.locator("button", { hasText: "Read the setup guide" }).count();
await p2.goto(base + "?demo=empty", { waitUntil: "networkidle" });
await p2.evaluate(() => sessionStorage.clear());
await p2.reload({ waitUntil: "networkidle" });
await p2.waitForSelector(".onboarding-hero", { timeout: 8000 });
await p2.locator("button", { hasText: "Read the setup guide" }).click();
await p2.waitForSelector(".modal", { timeout: 4000 });
await p2.screenshot({ path: join(outDir, "f10-onboarding-guide.png") });
check(true, "onboarding setup guide modal opens");
await emptyContext.close();

log("issues:", issues.length ? "\n" + issues.join("\n") : "none");
await browser.close();
