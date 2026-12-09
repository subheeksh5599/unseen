// End-to-end on a local fork of Aevum: real tUSD8 and ERC-8004 bytecode, our contracts
// deployed fresh, the relayer running in-process, every step through its HTTP API.
// Runs when anvil is on PATH and AEVUM_RPC_URL is set (it is in CI and the README command).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { AddressInfo } from "node:net";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  aevumTestnet,
  announcementInTx,
  buildDisclosure,
  bytesToHex,
  checkSweep,
  computeStealthKey,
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
  TUSD8,
  type UnseenConfig,
} from "@unseen/core";
import { createApp } from "../src/server.ts";
import { registryDomain, registryEntryTypes } from "../src/validate.ts";
import type { RelayerConfig } from "../src/config.ts";

const RPC = process.env.AEVUM_RPC_URL;
const hasAnvil = (() => {
  try {
    execFileSync("anvil", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const run = RPC && hasAnvil ? describe : describe.skip;

const PORT = 18545 + Math.floor(Math.random() * 1000);
const LOCAL = `http://127.0.0.1:${PORT}`;
// anvil's well-known dev keys (public; local fork only)
const DEPLOYER = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const RELAYER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
const PAYER_PK = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as Hex;
const PAYER = privateKeyToAccount(PAYER_PK);
const SUPPLIER_PK = "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a" as Hex;
const RECIPIENT = privateKeyToAccount("0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6");
const SUPPLIER = "0x00000000000000000000000000000000005011e5" as Address;

const artifact = (name: string) =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, `../../../contracts/out/${name}.sol/${name}.json`), "utf8"));

run("end to end on an Aevum fork", () => {
  let anvil: ChildProcess;
  let server: ReturnType<typeof createApp>;
  let api: string;
  let cfg: RelayerConfig;
  const chain = { ...aevumTestnet, rpcUrls: { default: { http: [LOCAL] } } };
  const pub = createPublicClient({ chain, transport: http(LOCAL) });
  const test = createTestClient({ chain, mode: "anvil", transport: http(LOCAL) });
  const deployer = createWalletClient({ account: DEPLOYER, chain, transport: http(LOCAL) });

  const post = async (path: string, body: unknown) => {
    const r = await fetch(api + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as any };
  };

  async function deploy(name: string, args: unknown[] = []): Promise<Address> {
    const a = artifact(name);
    const hash = await deployer.deployContract({ abi: a.abi, bytecode: a.bytecode.object, args, type: "legacy" } as any);
    const r = await pub.waitForTransactionReceipt({ hash });
    return r.contractAddress!;
  }

  async function dealToken(who: Address, amount: bigint) {
    const before = await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [who] });
    for (let slot = 0n; slot < 64n; slot++) {
      const key = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [who, slot]));
      const prev = await pub.getStorageAt({ address: TUSD8.address, slot: key });
      await test.setStorageAt({ address: TUSD8.address, index: key, value: toHex(amount, { size: 32 }) });
      const now = await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [who] });
      if (now === amount) return;
      await test.setStorageAt({ address: TUSD8.address, index: key, value: prev ?? toHex(0n, { size: 32 }) });
    }
    throw new Error(`could not locate tUSD8 balance slot (balance was ${before})`);
  }

  beforeAll(async () => {
    execFileSync("forge", ["build"], { cwd: resolve(import.meta.dirname, "../../../contracts"), stdio: "ignore" });
    anvil = spawn("anvil", ["--fork-url", RPC!, "--port", String(PORT), "--silent", "--hardfork", "shanghai"], { stdio: "ignore" });
    for (let i = 0; i < 120; i++) {
      try {
        await pub.getBlockNumber();
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    const announcer = await deploy("ERC5564Announcer");
    const registry = await deploy("ERC6538Registry");
    const unseenPay = await deploy("UnseenPay", [TUSD8.address, announcer]);
    const startBlock = await pub.getBlockNumber();

    // Fund the payer: find tUSD8's balance mapping slot by probing, then set it on the fork
    // (the same thing forge's `deal` does). Real token code still runs every transfer.
    await dealToken(PAYER.address, 50_000_000n);
    await test.setBalance({ address: privateKeyToAccount(RELAYER_KEY).address, value: 10n ** 18n });

    cfg = {
      port: 0,
      rpcUrl: LOCAL,
      chainId: 44005,
      relayerKey: RELAYER_KEY,
      token: TUSD8.address,
      announcer,
      registry,
      unseenPay,
      identity: "0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b",
      fromBlock: startBlock,
      explorer: "https://explorer-test.qday.info",
      maxPayment: 1_000_000_000n,
      corsOrigins: ["*"],
      rateLimitPerMinute: 1000,
      receiptTimeoutMs: 30_000,
    };
    server = createApp(cfg);
    await new Promise<void>((r) => server.listen(0, r));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(() => {
    server?.close();
    anvil?.kill();
  });

  it("register -> pay -> scan -> leak guard -> withdraw -> tampered withdraw -> disclose -> pay onward", async () => {
    // 1. Recipient derives keys from one signature and registers them gaslessly.
    const keys = keysFromSignature(await RECIPIENT.signMessage({ message: keyMessage(44005) }));
    const meta = bytesToHex(keys.meta);
    const regSig = await RECIPIENT.signTypedData({
      domain: registryDomain(44005, cfg.registry),
      types: registryEntryTypes,
      primaryType: "Erc6538RegistryEntry",
      message: { schemeId: 3n, stealthMetaAddress: meta, nonce: 0n },
    });
    const reg = await post("/v1/register", { registrant: RECIPIENT.address, metaAddress: meta, signature: regSig });
    expect(reg.status, JSON.stringify(reg.json)).toBe(200);
    expect(reg.json.status).toBe("success");

    // 2. Payer reads the registry, makes a one-time address, signs, and the relayer submits.
    const stealth = generateStealthAddress(hexToBytes(meta));
    const now = Number((await pub.getBlock()).timestamp);
    const nonce = paymentCommitment(stealth.stealthAddress, stealth.ephemeralPubKey, stealth.metadata);
    const value = 12_500_000n;
    const signed = await signAuthorization(
      PAYER_PK,
      "ReceiveWithAuthorization",
      { from: PAYER.address, to: cfg.unseenPay, value, validAfter: 0n, validBefore: BigInt(now + 3600), nonce },
    );
    const payBody = {
      from: PAYER.address,
      value: value.toString(),
      validAfter: "0",
      validBefore: String(now + 3600),
      stealthAddress: stealth.stealthAddress,
      ephemeralPubKey: bytesToHex(stealth.ephemeralPubKey),
      metadata: bytesToHex(stealth.metadata),
      signature: signed.signature,
    };

    // 2a. A relayer request that swaps the destination is refused before any gas is spent.
    const swapped = await post("/v1/pay", { ...payBody, stealthAddress: SUPPLIER });
    expect(swapped.status).toBe(400);
    expect(swapped.json.error.code).toBe("SIGNATURE_MISMATCH");

    // 2b. Keys are never accepted.
    const leaky = await post("/v1/pay", { ...payBody, privateKey: "0x01" });
    expect(leaky.json.error.code).toBe("KEY_MATERIAL_REFUSED");

    const paid = await post("/v1/pay", payBody);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json.status).toBe("success");
    const again = await post("/v1/pay", payBody);
    expect([409, 200]).toContain(again.status); // double submit never pays twice
    expect(await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [stealth.stealthAddress] })).toBe(value);

    // 3. The recipient scans from its tracking key alone and finds exactly this payment.
    const ucfg: UnseenConfig = { ...cfg, rpcUrl: LOCAL };
    const { payments, stats } = await scanForPayments(pub as any, ucfg, keys.tracking, keys.meta);
    expect(payments).toHaveLength(1); // scanned before the second payment below
    expect(payments[0].stealthAddress.toLowerCase()).toBe(stealth.stealthAddress.toLowerCase());
    expect(payments[0].amount).toBe(value);
    expect(payments[0].payer?.toLowerCase()).toBe(PAYER.address.toLowerCase());
    expect(stats.matches).toBe(1);

    // 4. Leak guard: withdrawing to the registered wallet or back to the payer is refused.
    const found = payments[0];
    const ctx = {
      registrant: RECIPIENT.address,
      publicWallets: [],
      payersByStealth: { [found.stealthAddress]: [found.payer!] },
      destinationsUsed: {},
      spent: [],
    };
    const plan = (to: string) => ({ from: found.stealthAddress, to, amount: value, balance: value, now: now + 7200 });
    expect(checkSweep(plan(RECIPIENT.address), ctx).map((f) => f.code)).toContain("REFUSE_REGISTRANT");
    expect(checkSweep(plan(PAYER.address), ctx).map((f) => f.code)).toContain("REFUSE_SENDER_ROUNDTRIP");
    expect(isRefused(checkSweep(plan(SUPPLIER), ctx))).toBe(false);

    // 5. Withdraw to a supplier. The one-time address holds no gas and never needs any.
    const sk = bytesToHex(computeStealthKey(keys.master, hexToBytes(found.ss), found.stealthAddress));
    expect(await pub.getBalance({ address: found.stealthAddress })).toBe(0n);
    const sweep = await signAuthorization(sk, "TransferWithAuthorization", sweepAuthorization(found.stealthAddress, SUPPLIER, value, now));
    const sweepBody = {
      from: sweep.from, to: sweep.to, value: sweep.value.toString(), validAfter: "0",
      validBefore: sweep.validBefore.toString(), nonce: sweep.nonce, signature: sweep.signature,
    };

    // 5a. A compromised relayer edits the recipient and submits straight to the chain: tUSD8 rejects it.
    const rogue = createWalletClient({ account: privateKeyToAccount(RELAYER_KEY), chain, transport: http(LOCAL) });
    await expect(
      rogue.writeContract({
        address: TUSD8.address, abi: tokenAbi, functionName: "transferWithAuthorization",
        args: [sweep.from, rogue.account.address, sweep.value, 0n, sweep.validBefore, sweep.nonce, sweep.v, sweep.r, sweep.s],
        type: "legacy",
      } as any),
    ).rejects.toThrow(/invalid signature/i);

    // 5b. The partial-withdrawal rule holds at the relayer too.
    const partial = await signAuthorization(sk, "TransferWithAuthorization", sweepAuthorization(found.stealthAddress, SUPPLIER, value - 1n, now));
    const pr = await post("/v1/sweep", { ...sweepBody, value: partial.value.toString(), nonce: partial.nonce, signature: partial.signature, validBefore: partial.validBefore.toString() });
    expect(pr.json.error.code).toBe("PARTIAL_SWEEP");

    const swept = await post("/v1/sweep", sweepBody);
    expect(swept.status, JSON.stringify(swept.json)).toBe(200);
    expect(swept.json.status).toBe("success");
    expect(await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [SUPPLIER] })).toBe(value);
    expect(await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [found.stealthAddress] })).toBe(0n);

    // 6. Disclose this one payment to an accountant, who checks it against the chain.
    const disc = buildDisclosure({
      chainId: 44005, announcer: cfg.announcer, token: TUSD8.address,
      recipient: { registrant: RECIPIENT.address, spendingPk: bytesToHex(keys.spendingPk) },
      label: "E2E", payments: [{ txHash: found.txHash, stealthAddress: found.stealthAddress, ss: found.ss }],
    });
    const ann = await announcementInTx(pub as any, cfg, disc.payments[0].txHash, disc.payments[0].stealthAddress);
    expect(verifyDisclosedPayment(disc.recipient.spendingPk, disc.payments[0], ann)).toEqual({ ok: true });

    // 7. Pay onward without pooling: a second payment's one-time address pays a supplier's own
    //    one-time address through UnseenPay. On chain it is one stranger paying another.
    const supplierKeys = keysFromSignature(await privateKeyToAccount(SUPPLIER_PK).signMessage({ message: keyMessage(44005) }));
    const p2 = generateStealthAddress(keys.meta);
    const n2 = paymentCommitment(p2.stealthAddress, p2.ephemeralPubKey, p2.metadata);
    const v2 = 3_000_000n;
    const s2 = await signAuthorization(PAYER_PK, "ReceiveWithAuthorization", { from: PAYER.address, to: cfg.unseenPay, value: v2, validAfter: 0n, validBefore: BigInt(now + 3600), nonce: n2 });
    const paid2 = await post("/v1/pay", {
      from: PAYER.address, value: v2.toString(), validAfter: "0", validBefore: String(now + 3600),
      stealthAddress: p2.stealthAddress, ephemeralPubKey: bytesToHex(p2.ephemeralPubKey), metadata: bytesToHex(p2.metadata), signature: s2.signature,
    });
    expect(paid2.json.status).toBe("success");
    const oneTime2 = bytesToHex(computeStealthKey(keys.master, p2.ss, p2.stealthAddress));
    const onward = generateStealthAddress(supplierKeys.meta);
    const n3 = paymentCommitment(onward.stealthAddress, onward.ephemeralPubKey, onward.metadata);
    const s3 = await signAuthorization(oneTime2, "ReceiveWithAuthorization", { from: p2.stealthAddress, to: cfg.unseenPay, value: v2, validAfter: 0n, validBefore: BigInt(now + 3600), nonce: n3 });
    const onwardRes = await post("/v1/pay", {
      from: p2.stealthAddress, value: v2.toString(), validAfter: "0", validBefore: String(now + 3600),
      stealthAddress: onward.stealthAddress, ephemeralPubKey: bytesToHex(onward.ephemeralPubKey), metadata: bytesToHex(onward.metadata), signature: s3.signature,
    });
    expect(onwardRes.status, JSON.stringify(onwardRes.json)).toBe(200);
    expect(onwardRes.json.status).toBe("success");
    expect(await pub.getBalance({ address: p2.stealthAddress })).toBe(0n);
    const supplierScan = await scanForPayments(pub as any, ucfg, supplierKeys.tracking, supplierKeys.meta);
    expect(supplierScan.payments).toHaveLength(1);
    expect(supplierScan.payments[0].amount).toBe(v2);
    expect(supplierScan.payments[0].payer?.toLowerCase()).toBe(p2.stealthAddress.toLowerCase());

    // Record measured gas and scan numbers for docs/EVIDENCE.md.
    // Only on request (RECORD_RESULTS=1), so routine test runs never change committed numbers.
    if (!process.env.RECORD_RESULTS) return;
    const out = resolve(import.meta.dirname, "../../../bench/results");
    mkdirSync(out, { recursive: true });
    writeFileSync(
      resolve(out, "fork-e2e.json"),
      JSON.stringify(
        {
          note: "Measured on a local anvil fork of Aevum testnet (real tUSD8 bytecode). Testnet numbers are in deployments/.",
          forkedAtBlock: cfg.fromBlock.toString(),
          gasUsed: { registerKeysOnBehalf: reg.json.gasUsed, pay: paid.json.gasUsed, sweep: swept.json.gasUsed },
          scan: { ...stats, ms: Math.round(stats.ms) },
          announcementBytes: { ephemeralPubKey: 1121, metadata: 1 },
        },
        null,
        2,
      ),
    );
  }, 240_000);

  it("two relayer instances sharing one key both land their transactions (Vercel runs several)", async () => {
    // A second, independent instance: its own queue, same signer, so their nonces race.
    const second = createApp(cfg);
    await new Promise<void>((r) => second.listen(0, r));
    const api2 = `http://127.0.0.1:${(second.address() as AddressInfo).port}`;
    try {
      const keys = [0x51n, 0x52n, 0x53n, 0x54n].map((n) => toHex(n * 10n ** 70n + 7n, { size: 32 }) as Hex);
      for (const k of keys) await dealToken(privateKeyToAccount(k).address, 250_000n);
      const now = Number((await pub.getBlock()).timestamp);
      const bodies = await Promise.all(
        keys.map(async (k) => {
          const a = privateKeyToAccount(k);
          const s = await signAuthorization(k, "TransferWithAuthorization", sweepAuthorization(a.address, SUPPLIER, 250_000n, now));
          return JSON.stringify({ from: s.from, to: s.to, value: s.value.toString(), validAfter: "0", validBefore: s.validBefore.toString(), nonce: s.nonce, signature: s.signature });
        }),
      );
      const before = (await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [SUPPLIER] })) as bigint;
      const results = await Promise.all(
        bodies.map((body, i) =>
          fetch((i % 2 ? api2 : api) + "/v1/sweep", { method: "POST", headers: { "content-type": "application/json" }, body }).then(async (r) => ({ status: r.status, json: (await r.json()) as any })),
        ),
      );
      for (const r of results) {
        expect(r.status, JSON.stringify(r.json)).toBe(200);
        expect(r.json.status).toBe("success");
      }
      expect(new Set(results.map((r) => r.json.txHash)).size).toBe(4);
      const after = (await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [SUPPLIER] })) as bigint;
      expect(after - before).toBe(1_000_000n);
    } finally {
      second.close();
    }
  }, 120_000);

  it("resolves a live ERC-8004 agent and reports whether it takes private payments", async () => {
    const r = await fetch(api + "/v1/agents/1");
    const j = (await r.json()) as any;
    expect(r.status).toBe(200);
    expect(j.wallet).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(typeof j.acceptsPrivatePayments).toBe("boolean");
    const missing = await fetch(api + "/v1/agents/999999999");
    expect(missing.status).toBe(404);
  }, 60_000);
});
