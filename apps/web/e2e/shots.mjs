// Screenshot every page as a connected, unlocked recipient (desktop and phone).
//   node e2e/shots.mjs [baseUrl]
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { walletContext } from "./wallet.mjs";

const BASE = process.argv[2] ?? "http://127.0.0.1:5173/dashboard/";
const out = resolve(import.meta.dirname, "shots");
mkdirSync(out, { recursive: true });
const keys = JSON.parse(readFileSync(resolve(import.meta.dirname, ".keys.json"), "utf8"));
const browser = await chromium.launch({ channel: "chrome" });
const r = await walletContext(browser, keys.recipient, "recipient");
const p = r.page;
// Charts re-measure on resize, so grow the window to the page instead of using fullPage capture.
async function cap(name) {
  const vw = p.viewportSize();
  const h = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.setViewportSize({ width: vw.width, height: Math.max(vw.height, h) });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: resolve(out, name) });
  await p.setViewportSize(vw);
}
await p.goto(BASE + "#/overview");
await p.waitForTimeout(1500);
await cap("p0-overview-locked.png");
await p.getByTestId("connect").click();
await p.getByTestId("account").waitFor();
await p.getByTestId("unlock").click();
await p.getByTestId("busy").waitFor({ state: "detached", timeout: 120_000 });
await p.getByText("Ready to move").waitFor({ timeout: 120_000 });
await p.waitForTimeout(2500);
for (const route of ["overview", "receive", "pay", "disclose", "verify"]) {
  await p.goto(BASE + "#/" + route);
  await p.waitForTimeout(2500);
  await cap(`p-${route}.png`);
}
await p.setViewportSize({ width: 390, height: 844 });
await p.goto(BASE + "#/overview");
await p.waitForTimeout(1500);
await cap("p-overview-phone.png");
console.log(JSON.stringify({ errors: r.errors, scrollWidth: await p.evaluate(() => document.documentElement.scrollWidth) }));
await browser.close();
