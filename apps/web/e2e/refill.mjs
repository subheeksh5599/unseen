// Return leftover test tUSD8 (supplier + spare destinations from earlier runs) to the payer,
// each with one gasless whole-balance signature through the relayer at BASE.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http } from "viem";
import { aevumTestnet, signAuthorization, sweepAuthorization, tokenAbi, TUSD8 } from "@unseen/core";

const BASE = process.argv[2];
const payer = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY).address;
const keys = JSON.parse(readFileSync(resolve(import.meta.dirname, ".keys.json"), "utf8"));
const pub = createPublicClient({ chain: aevumTestnet, transport: http() });
for (const k of [keys.supplier, ...(keys.spare ?? [])]) {
  const a = privateKeyToAccount(k);
  const bal = await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [a.address] });
  if (bal === 0n) continue;
  const now = Number((await pub.getBlock()).timestamp);
  const s = await signAuthorization(k, "TransferWithAuthorization", sweepAuthorization(a.address, payer, bal, now));
  const r = await fetch(BASE + "/v1/sweep", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: s.from, to: s.to, value: s.value.toString(), validAfter: "0", validBefore: s.validBefore.toString(), nonce: s.nonce, signature: s.signature }) });
  console.log(a.address, bal, r.status, JSON.stringify(await r.json()).slice(0, 160));
}
console.log("payer now", await pub.readContract({ address: TUSD8.address, abi: tokenAbi, functionName: "balanceOf", args: [payer] }));
