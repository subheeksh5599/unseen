// Mint one ERC-8004 agent that Unseen controls, register its private payment address, and
// pay it by agent number on Aevum testnet through the production relayer.
//   node --env-file=contracts/.env --env-file=contracts/.env.faucet apps/relayer/scripts/demo-agent.ts [api]
// The agent wallet is the key in contracts/.env.faucet (FAUCET_PRIVATE_KEY, gitignored); it pays
// the one mint transaction itself. Re-running reuses the agent recorded in the output file.
// Output: contracts/deployments/demo-agent.json

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createWalletClient, decodeEventLog, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  aevumTestnet,
  bytesToHex,
  explorerTx,
  generateStealthAddress,
  keyMessage,
  keysFromSignature,
  makeClient,
  metaAddressOf,
  paymentCommitment,
  registryAbi,
  resolveAgent,
  scanForPayments,
  signAuthorization,
  decodeMeta,
  hexToBytes,
  type UnseenConfig,
} from "@unseen/core";
import deployment from "../../../contracts/deployments/aevum-testnet.json" with { type: "json" };
import { registryDomain, registryEntryTypes } from "../src/validate.ts";

const API = process.argv[2] ?? "https://unseen-xi-five.vercel.app";
const agentKey = process.env.FAUCET_PRIVATE_KEY as Hex;
const payerKey = process.env.DEPLOYER_PRIVATE_KEY as Hex;
if (!agentKey || !payerKey) throw new Error("load contracts/.env and contracts/.env.faucet");

const out = resolve(import.meta.dirname, "../../../contracts/deployments/demo-agent.json");
const cfg: UnseenConfig = {
  chainId: deployment.chainId,
  rpcUrl: "https://rpc-test.qday.info",
  explorer: "https://explorer-test.qday.info",
  token: deployment.token as Hex,
  announcer: deployment.announcer as Hex,
  registry: deployment.registry as Hex,
  unseenPay: deployment.unseenPay as Hex,
  identity: deployment.identity as Hex,
  fromBlock: BigInt(deployment.startBlock),
} as UnseenConfig;
const pub = makeClient(cfg);
const AGENT = privateKeyToAccount(agentKey);
const PAYER = privateKeyToAccount(payerKey);

/** The registered meta-address as bytes, or null when there is none or it doesn't decode. */
function usableMeta(meta: Hex): Uint8Array | null {
  if (!meta || meta === "0x") return null;
  try {
    const bytes = hexToBytes(meta);
    decodeMeta(bytes);
    return bytes;
  } catch {
    return null;
  }
}

const identityWrite = parseAbi([
  "function register(string tokenURI) returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
]);

const record: any = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : { chainId: cfg.chainId, identity: cfg.identity, wallet: AGENT.address, steps: [] };
const step = (name: string, data: Record<string, unknown>) => {
  const row = { name, at: new Date().toISOString(), ...data, ...(data.txHash ? { explorer: explorerTx(cfg, String(data.txHash)) } : {}) };
  record.steps.push(row);
  console.log("•", name, JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
};
const post = async (path: string, body: unknown) => {
  const r = await fetch(API + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as any };
};

try {
  // 1. Mint the agent (once).
  if (!record.agentId) {
    const card = {
      type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
      name: "Unseen Demo Desk",
      description: "Demo agent run by the Unseen project. It takes tUSD8 privately: pay it by its agent number and the payment lands at a one-time address only it can find.",
      image: "",
      services: [{ name: "web", endpoint: "https://unseen-xi-five.vercel.app" }],
      x402Support: false,
      active: true,
      registrations: [] as unknown[],
      supportedTrust: [] as string[],
    };
    const uri = "data:application/json;base64," + Buffer.from(JSON.stringify(card)).toString("base64");
    const wallet = createWalletClient({ account: AGENT, chain: aevumTestnet, transport: http(cfg.rpcUrl) });
    const hash = await wallet.writeContract({ address: cfg.identity, abi: identityWrite, functionName: "register", args: [uri], type: "legacy" } as any);
    const rcpt = await pub.waitForTransactionReceipt({ hash });
    if (rcpt.status !== "success") throw new Error("register reverted " + hash);
    const minted = rcpt.logs
      .filter((l) => l.address.toLowerCase() === cfg.identity.toLowerCase())
      .map((l) => { try { return decodeEventLog({ abi: identityWrite, ...l }); } catch { return null; } })
      .find((e) => e?.eventName === "Transfer");
    record.agentId = String((minted!.args as any).tokenId);
    step("mint ERC-8004 agent", { txHash: hash, agentId: record.agentId, gasUsed: rcpt.gasUsed });
  }
  const agentId = BigInt(record.agentId);

  // 2. Its Unseen keys from one wallet signature; registered gaslessly through the relayer.
  const keys = keysFromSignature(await AGENT.signMessage({ message: keyMessage(cfg.chainId) }));
  if (!usableMeta(await metaAddressOf(pub, cfg.registry, AGENT.address))) {
    const nonce = await pub.readContract({ address: cfg.registry, abi: registryAbi, functionName: "nonceOf", args: [AGENT.address] });
    const sig = await AGENT.signTypedData({ domain: registryDomain(cfg.chainId, cfg.registry), types: registryEntryTypes, primaryType: "Erc6538RegistryEntry", message: { schemeId: 3n, stealthMetaAddress: bytesToHex(keys.meta), nonce } });
    const r = await post("/v1/register", { registrant: AGENT.address, metaAddress: bytesToHex(keys.meta), signature: sig });
    if (r.status !== 200 || r.json.status !== "success") throw new Error("register keys " + JSON.stringify(r.json));
    step("register the agent's private payment address (relayer paid gas)", { txHash: r.json.txHash, gasUsed: r.json.gasUsed });
  }

  // 3. What a payer sees: the agent by number, through the public API and on chain.
  const view = await (await fetch(`${API}/v1/agents/${agentId}`)).json();
  step("look up the agent by number", { agentId: String(agentId), name: view.name, wallet: view.wallet, acceptsPrivatePayments: view.acceptsPrivatePayments });
  if (!view.acceptsPrivatePayments) throw new Error("agent does not show as accepting private payments");

  // 4. Pay it 0.25 tUSD8 by number.
  const agent = await resolveAgent(pub, cfg.identity, agentId);
  const meta = usableMeta(await metaAddressOf(pub, cfg.registry, agent.wallet))!;
  const p = generateStealthAddress(meta);
  const now = Number((await pub.getBlock()).timestamp);
  const value = 250_000n;
  const s = await signAuthorization(payerKey, "ReceiveWithAuthorization", { from: PAYER.address, to: cfg.unseenPay, value, validAfter: 0n, validBefore: BigInt(now + 3600), nonce: paymentCommitment(p.stealthAddress, p.ephemeralPubKey, p.metadata) });
  const pay = await post("/v1/pay", { from: PAYER.address, value: value.toString(), validAfter: "0", validBefore: String(now + 3600), stealthAddress: p.stealthAddress, ephemeralPubKey: bytesToHex(p.ephemeralPubKey), metadata: bytesToHex(p.metadata), signature: s.signature });
  if (pay.status !== 200 || pay.json.status !== "success") throw new Error("pay " + JSON.stringify(pay.json));
  step(`pay agent #${agentId} 0.25 tUSD8 by number`, { txHash: pay.json.txHash, gasUsed: pay.json.gasUsed, oneTimeAddress: p.stealthAddress });

  // 5. The agent finds it with its own keys.
  const scan = await scanForPayments(pub as any, cfg, keys.tracking, keys.meta);
  const found = scan.payments.find((x) => x.stealthAddress.toLowerCase() === p.stealthAddress.toLowerCase());
  if (!found) throw new Error("the agent's scan did not find the payment");
  step("agent scans and finds it", { amount: found.amount.toString(), payments: scan.payments.length, ms: Math.round(scan.stats.ms) });
  record.ok = true;
} catch (e) {
  record.ok = false;
  record.error = String(e);
  console.error(e);
} finally {
  writeFileSync(out, JSON.stringify(record, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
}
