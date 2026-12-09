import { chromium } from "playwright";
import { walletContext } from "./wallet.mjs";
const BASE = "https://unseen-xi-five.vercel.app/dashboard/";
const b = await chromium.launch({ channel: "chrome" });
for (const vw of [{ width: 1440, height: 900 }, { width: 1100, height: 800 }, { width: 760, height: 900 }]) {
  const r = await walletContext(b, process.env.FAUCET_PRIVATE_KEY, "agent");
  const p = r.page;
  await p.setViewportSize(vw);
  await p.goto(BASE + "#/overview");
  await p.waitForTimeout(2000);
  const navVisible = await p.getByTestId("nav-receive").isVisible().catch(() => false);
  console.log(vw.width, "Payments nav visible:", navVisible);
  await p.screenshot({ path: `e2e/shots/agent-${vw.width}.png` });
  if (vw.width === 1440) {
    await p.getByTestId("connect").click();
    await p.getByTestId("account").waitFor();
    await p.getByTestId("nav-receive").click();
    await p.waitForTimeout(1500);
    await p.screenshot({ path: "e2e/shots/agent-payments-1.png" });
    await p.getByTestId("unlock").click();
    await p.getByTestId("busy").waitFor({ state: "detached", timeout: 120000 }).catch(() => {});
    await p.waitForTimeout(6000);
    await p.screenshot({ path: "e2e/shots/agent-payments-2.png", fullPage: true });
    console.log((await p.locator("main, body").first().innerText()).slice(0, 900));
  }
  console.log("errors", r.errors);
  await r.page.context().close();
}
await b.close();
