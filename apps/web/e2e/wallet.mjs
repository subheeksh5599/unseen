// An injected EIP-1193 wallet for Playwright: the page sees a normal EIP-6963 wallet, every
// signature is made here in Node, so the key never enters the page.
import { privateKeyToAccount } from "viem/accounts";

const RPC = "https://rpc-test.qday.info";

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

export async function walletContext(browser, pk, name) {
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

