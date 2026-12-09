// End-to-end through the real UI on Aevum testnet: two browsers, a recipient and a payer,
// each with an injected EIP-1193 wallet whose key stays in this Node process.
//
//   node --env-file=../../contracts/.env e2e/flow.mjs [baseUrl]
//
// Payer key: DEPLOYER_PRIVATE_KEY (needs tUSD8). Recipient and supplier keys are made once and
// kept in e2e/.keys.json (gitignored). Writes screenshots to e2e/shots and every tx hash to
// e2e/last-run.json. Exits non-zero on the first failed step or page error.

import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const BASE = process.argv[2] ?? "http://127.0.0.1:5173/dashboard/";
const RPC = "https://rpc-test.qday.info";
const here = import.meta.dirname;
const shots = resolve(here, "shots");
mkdirSync(shots, { recursive: true });

const keyFile = resolve(here, ".keys.json");
const keys = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")) : { recipient: generatePrivateKey(), supplier: generatePrivateKey() };
writeFileSync(keyFile, JSON.stringify(keys, null, 2), { mode: 0o600 });
if (!process.env.DEPLOYER_PRIVATE_KEY) throw new Error("load contracts/.env (payer key)");

const log = { startedAt: new Date().toISOString(), base: BASE, steps: [] };
const step = (name, extra = {}) => {
  log.steps.push({ name, at: new Date().toISOString(), ...extra });
  console.log("✓", name, Object.keys(extra).length ? JSON.stringify(extra) : "");
};

const SHIM = `(() => {
  const listeners = {};
  const provider = {
    isUnseenTest: true,
    request: ({ method, params }) => window.__bridge(method, JSON.stringify(params ?? [])).then((r) => {
      const v = JSON.parse(r);
      if (v && v.__error) { const e = new Error(v.__error.message); e.code = v.__error.code; throw e; }
      return v;
    }),
    on: (ev, fn) => { (listeners[ev] ??= []).push(fn); },
    removeListener: (ev, fn) => { listeners[ev] = (listeners[ev] ?? []).filter((f) => f !== fn); },
  };
  const info = { uuid: "unseen-test", name: "Test wallet", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", rdns: "dev.unseen.test" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
})();`;

async function walletContext(browser, pk, name) {
  const account = privateKeyToAccount(pk);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const sent = [];
  await ctx.exposeFunction("__bridge", async (method, paramsJson) => {
    const params = JSON.parse(paramsJson);
    try {
      switch (method) {
        case "eth_accounts":
        case "eth_requestAccounts":
          return JSON.stringify([account.address]);
        case "eth_chainId":
          return JSON.stringify("0xabe5");
        case "wallet_switchEthereumChain":
        case "wallet_addEthereumChain":
          return JSON.stringify(null);
        case "personal_sign":
          return JSON.stringify(await account.signMessage({ message: { raw: params[0] } }));
        case "eth_signTypedData_v4": {
          const td = JSON.parse(params[1]);
          delete td.types.EIP712Domain;
          sent.push({ kind: "typed", primaryType: td.primaryType });
          return JSON.stringify(await account.signTypedData(td));
        }
        default: {
          const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
          const j = await r.json();
          if (j.error) return JSON.stringify({ __error: j.error });
          return JSON.stringify(j.result);
        }
      }
    } catch (e) {
      return JSON.stringify({ __error: { code: e.code ?? -32603, message: e.message } });
    }
  });
  await ctx.addInitScript(SHIM);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`${name} pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.text()) && errors.push(`${name} console: ${m.text()}`));
  page.on("response", (r) => r.status() >= 400 && !r.url().includes("/v1/") && errors.push(`${name} ${r.status()} ${r.url()}`));
  return { ctx, page, account, errors, sent };
}

const browser = await chromium.launch({ headless: true, channel: "chrome" });
const fail = (msg) => {
  throw new Error(msg);
};
const shot = (page, n) => page.screenshot({ path: resolve(shots, `${n}.png`), fullPage: true });
const waitText = async (loc, re, timeout = 120_000) => {
  const t = Date.now();
  while (Date.now() - t < timeout) {
    const s = (await loc.innerText().catch(() => "")) ?? "";
    if (re.test(s)) return s;
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`timed out waiting for ${re}`);
};
const waitIdle = (page) => page.getByTestId("busy").waitFor({ state: "detached", timeout: 180_000 });
const noError = async (page, where) => {
  if (await page.getByTestId("error").count()) fail(`${where}: ${await page.getByTestId("error").innerText()}`);
};

let recipient, payer;
try {
  recipient = await walletContext(browser, keys.recipient, "recipient");
  payer = await walletContext(browser, process.env.DEPLOYER_PRIVATE_KEY, "payer");
  const R = recipient.page;
  const P = payer.page;

  // 1. Recipient: connect, unlock, register.
  await R.goto(BASE + "#/receive");
  await waitText(R.getByTestId("block"), /Block \d/);
  await shot(R, "01-receive-disconnected");
  await R.getByTestId("connect").click();
  await R.getByTestId("account").waitFor();
  step("recipient connected", { address: recipient.account.address });
  await R.getByTestId("unlock").click();
  await waitIdle(R);
  await noError(R, "unlock");
  if (await R.getByTestId("register").count()) {
    await shot(R, "02-receive-register");
    await R.getByTestId("register").click();
    await waitIdle(R);
    await noError(R, "register");
    step("recipient registered through the relayer");
    await R.getByTestId("unlock").count(); // no-op
    await R.reload();
    await R.getByTestId("connect").click().catch(() => undefined);
    await R.getByTestId("account").waitFor();
    await R.getByTestId("unlock").click();
    await waitIdle(R);
  }
  await R.getByTestId("private-balance").waitFor({ timeout: 120_000 });
  const before = await R.getByTestId("payments").locator("tbody tr").count().catch(() => 0);
  step("recipient inbox open", { paymentsBefore: before });

  // 2. Payer: look up the recipient by wallet, pay 0.5 tUSD8.
  await P.goto(BASE + "#/pay");
  await P.getByTestId("connect").click();
  await P.getByTestId("account").waitFor();
  await waitText(P.getByTestId("wallet-balance"), /\d/);
  await P.getByTestId("pay-to").fill(recipient.account.address);
  await P.getByTestId("lookup").click();
  await waitText(P.getByTestId("target"), /Set up for private payments/);
  await P.getByTestId("amount").fill("0.5");
  await shot(P, "03-pay-ready");
  await P.getByTestId("pay").click();
  await waitIdle(P);
  await noError(P, "pay");
  const payLink = await P.getByRole("link", { name: "View transaction" }).getAttribute("href");
  step("payer paid 0.50 tUSD8 privately", { tx: payLink });
  await shot(P, "04-pay-done");

  // 3. Recipient: scan, find it, try the leaky withdrawals, then withdraw to a fresh address.
  await R.getByTestId("rescan").click();
  await waitIdle(R);
  const rows = R.getByTestId("payments").locator("tbody tr");
  if ((await rows.count()) !== before + 1) fail(`expected ${before + 1} payments, saw ${await rows.count()}`);
  step("recipient found the payment", { privateBalance: await R.getByTestId("private-balance").innerText() });
  await shot(R, "05-receive-inbox");
  await R.getByTestId("withdraw").first().click();
  await R.getByRole("tab", { name: "To an address" }).click();
  await R.getByTestId("destination").fill(recipient.account.address);
  await waitText(R.getByTestId("leak-findings"), /That's your public wallet/);
  step("leak guard refused the recipient's own wallet");
  await R.getByTestId("destination").fill(payer.account.address);
  await waitText(R.getByTestId("leak-findings"), /paid you privately before/);
  step("leak guard refused paying the payer back");
  await shot(R, "06-leak-guard");
  const supplier = privateKeyToAccount(keys.supplier).address;
  if (before > 0) {
    // An earlier run already emptied a payment into this supplier: a second one there is refused.
    await R.getByTestId("destination").fill(supplier);
    await waitText(R.getByTestId("leak-findings"), /Another of your private payments already went/);
    step("leak guard refused a second payment into the same wallet");
  }
  // Fresh destinations get their key saved too, so test funds are never stranded.
  let fresh = supplier;
  if (before > 0) {
    const k = generatePrivateKey();
    (keys.spare ??= []).push(k);
    writeFileSync(keyFile, JSON.stringify(keys, null, 2), { mode: 0o600 });
    fresh = privateKeyToAccount(k).address;
  }
  log.destination = fresh;
  await R.getByTestId("destination").fill(fresh);
  if (await R.getByTestId("confirm-withdraw").isDisabled()) fail("withdraw to a fresh address is disabled");
  await R.getByTestId("confirm-withdraw").click();
  await waitIdle(R);
  await noError(R, "withdraw");
  const wLink = await R.getByRole("dialog").getByRole("link", { name: "View transaction" }).getAttribute("href");
  step("recipient withdrew with one signature and no gas", { tx: wLink });
  await R.keyboard.press("Escape");

  // 4. Recipient: disclose this month. Payer (as the accountant): verify the file.
  await R.getByTestId("nav-disclose").click();
  await R.getByRole("button", { name: /\d{4}$/ }).first().click();
  const [dl] = await Promise.all([R.waitForEvent("download"), R.getByTestId("download-disclosure").click()]);
  const file = resolve(here, "shots", "disclosure.json");
  await dl.saveAs(file);
  await shot(R, "07-disclose");
  step("recipient downloaded a disclosure", { payments: JSON.parse(readFileSync(file, "utf8")).payments.length });
  await P.getByTestId("nav-verify").click();
  await P.getByTestId("verify-file").setInputFiles(file);
  const verdict = await waitText(P.getByTestId("verdict"), /payments verified/);
  if (!/published, so these payments belong to them/.test(verdict)) fail(`verdict: ${verdict}`);
  const [okN, allN] = verdict.match(/(\d+) of (\d+) payments verified/).slice(1);
  if (okN !== allN) fail(`verdict: ${verdict}`);
  step("accountant verified the disclosure", { verified: `${okN}/${allN}` });
  await shot(P, "08-verify");

  // 5. Every route renders without errors.
  for (const r of ["receive", "pay", "disclose", "verify"]) {
    await R.goto(BASE + "#/" + r);
    await R.locator("h1").waitFor();
  }
  const errs = [...recipient.errors, ...payer.errors];
  if (errs.length) fail("page errors:\n" + errs.join("\n"));
  log.ok = true;
} catch (e) {
  log.ok = false;
  log.error = String(e?.message ?? e);
  console.error("✗", log.error);
  if (recipient) await shot(recipient.page, "zz-recipient-fail").catch(() => undefined);
  if (payer) await shot(payer.page, "zz-payer-fail").catch(() => undefined);
  process.exitCode = 1;
} finally {
  log.finishedAt = new Date().toISOString();
  writeFileSync(resolve(here, "last-run.json"), JSON.stringify(log, null, 2));
  await browser.close();
}
