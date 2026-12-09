// One full run on Aevum testnet through the relayer's HTTP API, recording every tx hash.
//   node --env-file=apps/relayer/.env --env-file=contracts/.env apps/relayer/scripts/live-run.ts
// Payer = the deployer wallet (DEPLOYER_PRIVATE_KEY). Recipient and supplier keys are created
// fresh per run and kept only in apps/relayer/.live-run-keys.json (gitignored).
// Output: contracts/deployments/live-run.json

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { createWalletClient, http, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  aevumTestnet,
  announcementInTx,
  buildDisclosure,
  bytesToHex,
  checkSweep,
  computeStealthKey,
  explorerTx,
  generateStealthAddress,
  hexToBytes,
  isRefused,
  keyMessage,
  keysFromSignature,
  paymentCommitment,
  scanForPayments,
  signAuthorization,
  sweepAuthorization,
  tokenAbi,
  verifyDisclosedPayment,
  type UnseenConfig,
} from "@unseen/core";
import { loadConfig } from "../src/config.ts";
import { createApp } from "../src/server.ts";
import { Sender } from "../src/sender.ts";
import { registryDomain, registryEntryTypes } from "../src/validate.ts";

const payerKey = process.env.DEPLOYER_PRIVATE_KEY as Hex;
if (!payerKey) throw new Error("DEPLOYER_PRIVATE_KEY missing (load contracts/.env)");

const keyFile = resolve(import.meta.dirname, "../.live-run-keys.json");
const keys0 = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, "utf8")) : { recipient: generatePrivateKey(), supplier: generatePrivateKey() };
writeFileSync(keyFile, JSON.stringify(keys0, null, 2), { mode: 0o600 });

const cfg = loadConfig();
const sender = new Sender(cfg);
const pub = sender.pub;
const server = createApp(cfg, sender);
await new Promise<void>((r) => server.listen(0, r));
const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const ucfg: UnseenConfig = { ...cfg };
const PAYER = privateKeyToAccount(payerKey);
const RECIPIENT = privateKeyToAccount(keys0.recipient);
const SUPPLIER = privateKeyToAccount(keys0.supplier);

const record: any = { chainId: cfg.chainId, startedAt: new Date().toISOString(), contracts: { announcer: cfg.announcer, registry: cfg.registry, unseenPay: cfg.unseenPay, token: cfg.token }, payer: PAYER.address, recipientRegistrant: RECIPIENT.address, steps: [] as any[] };
const step = (name: string, data: Record<string, unknown>) => {
  const row = { name, ...data, ...(data.txHash ? { explorer: explorerTx(cfg, String(data.txHash)) } : {}) };
  record.steps.push(row);
  console.log("•", name, JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
};
const post = async (path: string, body: unknown) => {
  const r = await fetch(api + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as any };
};
const bal = (a: Address) => pub.readContract({ address: cfg.token, abi: tokenAbi, functionName: "balanceOf", args: [a] });
const nowS = async () => Number((await pub.getBlock({ blockTag: "latest" })).timestamp);

async function payPrivately(fromKey: Hex, from: Address, meta: Uint8Array, value: bigint) {
  const p = generateStealthAddress(meta);
  const now = await nowS();
  const nonce = paymentCommitment(p.stealthAddress, p.ephemeralPubKey, p.metadata);
  const s = await signAuthorization(fromKey, "ReceiveWithAuthorization", { from, to: cfg.unseenPay, value, validAfter: 0n, validBefore: BigInt(now + 3600), nonce });
  const body = { from, value: value.toString(), validAfter: "0", validBefore: String(now + 3600), stealthAddress: p.stealthAddress, ephemeralPubKey: bytesToHex(p.ephemeralPubKey), metadata: bytesToHex(p.metadata), signature: s.signature };
  return { p, body };
}

try {
  // 1. Recipient keys from one signature, registered gaslessly.
  const keys = keysFromSignature(await RECIPIENT.signMessage({ message: keyMessage(cfg.chainId) }));
  const supplierKeys = keysFromSignature(await SUPPLIER.signMessage({ message: keyMessage(cfg.chainId) }));
  for (const [who, acct, k] of [["recipient", RECIPIENT, keys], ["supplier", SUPPLIER, supplierKeys]] as const) {
    const nonce = await pub.readContract({ address: cfg.registry, abi: (await import("@unseen/core")).registryAbi, functionName: "nonceOf", args: [acct.address] });
    const sig = await acct.signTypedData({ domain: registryDomain(cfg.chainId, cfg.registry), types: registryEntryTypes, primaryType: "Erc6538RegistryEntry", message: { schemeId: 3n, stealthMetaAddress: bytesToHex(k.meta), nonce } });
    const r = await post("/v1/register", { registrant: acct.address, metaAddress: bytesToHex(k.meta), signature: sig });
    if (r.status !== 200) throw new Error(`register ${who}: ${JSON.stringify(r.json)}`);
    step(`register ${who} (relayer paid gas)`, { txHash: r.json.txHash, gasUsed: r.json.gasUsed, registrant: acct.address, holdsGas: (await pub.getBalance({ address: acct.address })).toString() });
  }

  // 2. Private payment: 2 tUSD8. First a relayer-swap attempt, refused before gas.
  const pay1 = await payPrivately(payerKey, PAYER.address, keys.meta, 2_000_000n);
  const swapped = await post("/v1/pay", { ...pay1.body, stealthAddress: SUPPLIER.address });
  step("relayer swaps the one-time address (refused, no gas)", { status: swapped.status, code: swapped.json.error?.code });
  const r1 = await post("/v1/pay", pay1.body);
  if (r1.status !== 200 || r1.json.status !== "success") throw new Error("pay1 " + JSON.stringify(r1.json));
  step("private payment 2 tUSD8", { txHash: r1.json.txHash, gasUsed: r1.json.gasUsed, oneTimeAddress: pay1.p.stealthAddress, oneTimeBalance: (await bal(pay1.p.stealthAddress)).toString() });

  // 3. Scan from the tracking key only.
  const scan = await scanForPayments(pub as any, ucfg, keys.tracking, keys.meta);
  const found = scan.payments.find((x) => x.stealthAddress.toLowerCase() === pay1.p.stealthAddress.toLowerCase());
  if (!found) throw new Error("scan did not find the payment");
  step("recipient scans and finds it", { announcements: scan.stats.announcements, matches: scan.stats.matches, amount: found.amount.toString(), ms: Math.round(scan.stats.ms) });

  // 4. Leak guard.
  const ctx = { registrant: RECIPIENT.address, publicWallets: [], payersByStealth: { [found.stealthAddress]: [found.payer!] }, destinationsUsed: {}, spent: [] };
  const plan = (to: string) => ({ from: found.stealthAddress, to, amount: found.amount, balance: found.amount, now: (Date.now() / 1000) | 0 });
  step("leak guard", {
    toOwnWallet: checkSweep(plan(RECIPIENT.address), ctx).filter((f) => f.severity === "refuse").map((f) => f.code),
    backToPayer: checkSweep(plan(PAYER.address), ctx).filter((f) => f.severity === "refuse").map((f) => f.code),
    toSupplierRefused: isRefused(checkSweep(plan(SUPPLIER.address), ctx)),
  });

  // 5. Rogue relayer edits a withdrawal and forces it on chain: tUSD8 reverts it.
  const sk1 = bytesToHex(computeStealthKey(keys.master, hexToBytes(found.ss), found.stealthAddress));
  const now = await nowS();
  const sweep = await signAuthorization(sk1, "TransferWithAuthorization", sweepAuthorization(found.stealthAddress, SUPPLIER.address, found.amount, now));
  const rogue = createWalletClient({ account: sender.account, chain: { ...aevumTestnet, id: cfg.chainId }, transport: http(cfg.rpcUrl) });
  const rogueHash = await rogue.writeContract({
    address: cfg.token, abi: tokenAbi, functionName: "transferWithAuthorization",
    args: [sweep.from, sender.account.address, sweep.value, 0n, sweep.validBefore, sweep.nonce, sweep.v, sweep.r, sweep.s],
    type: "legacy", gas: 120_000n,
  } as any);
  const rogueRcpt = await pub.waitForTransactionReceipt({ hash: rogueHash });
  step("rogue relayer redirects a withdrawal to itself (tUSD8 reverts on chain)", { txHash: rogueHash, status: rogueRcpt.status, oneTimeBalanceAfter: (await bal(found.stealthAddress)).toString() });

  // 6. Honest withdrawal, zero gas held by the one-time address.
  const sw = await post("/v1/sweep", { from: sweep.from, to: sweep.to, value: sweep.value.toString(), validAfter: "0", validBefore: sweep.validBefore.toString(), nonce: sweep.nonce, signature: sweep.signature });
  if (sw.status !== 200 || sw.json.status !== "success") throw new Error("sweep " + JSON.stringify(sw.json));
  step("withdraw to supplier, one signature", { txHash: sw.json.txHash, gasUsed: sw.json.gasUsed, oneTimeGasHeld: (await pub.getBalance({ address: found.stealthAddress })).toString(), oneTimeBalanceAfter: (await bal(found.stealthAddress)).toString() });

  // 7. Disclosure of that payment, verified against the chain.
  const disc = buildDisclosure({ chainId: cfg.chainId, announcer: cfg.announcer, token: cfg.token, recipient: { registrant: RECIPIENT.address, spendingPk: bytesToHex(keys.spendingPk) }, label: "live run", payments: [{ txHash: found.txHash, stealthAddress: found.stealthAddress, ss: found.ss, memo: "INV-0001" }] });
  const ann = await announcementInTx(pub as any, cfg, found.txHash, found.stealthAddress);
  step("accountant verifies the disclosed payment", { result: verifyDisclosedPayment(disc.recipient.spendingPk, disc.payments[0], ann) });

  // 8. Pay onward: a second payment's one-time address pays the supplier's own one-time address.
  const pay2 = await payPrivately(payerKey, PAYER.address, keys.meta, 1_000_000n);
  const r2 = await post("/v1/pay", pay2.body);
  if (r2.json.status !== "success") throw new Error("pay2 " + JSON.stringify(r2.json));
  step("private payment 1 tUSD8", { txHash: r2.json.txHash, oneTimeAddress: pay2.p.stealthAddress });
  const sk2 = bytesToHex(computeStealthKey(keys.master, pay2.p.ss, pay2.p.stealthAddress));
  const onward = await payPrivately(sk2, pay2.p.stealthAddress, supplierKeys.meta, 1_000_000n);
  const r3 = await post("/v1/pay", onward.body);
  if (r3.json.status !== "success") throw new Error("onward " + JSON.stringify(r3.json));
  const sscan = await scanForPayments(pub as any, ucfg, supplierKeys.tracking, supplierKeys.meta);
  step("pay onward: one-time address -> supplier's one-time address", { txHash: r3.json.txHash, from: pay2.p.stealthAddress, to: onward.p.stealthAddress, supplierFinds: sscan.payments.length });

  record.finishedAt = new Date().toISOString();
  record.ok = true;
} catch (e) {
  record.ok = false;
  record.error = String(e);
  console.error(e);
} finally {
  writeFileSync(resolve(import.meta.dirname, "../../../contracts/deployments/live-run.json"), JSON.stringify(record, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  server.close();
}
