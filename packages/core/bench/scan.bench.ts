// Scan speed: how long one tracking key takes to check N announcements.
// Run: pnpm --filter @unseen/core bench   (writes bench/results/scan.json at the repo root)
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { cpus } from "node:os";
import { bytesToHex, generateStealthAddress, keygen, matchAnnouncements, type OnChainAnnouncement } from "../src/index.ts";

const N = Number(process.argv[2] ?? 1000);
const seed = (k: number) => Uint8Array.from({ length: 128 }, (_, i) => (i * 31 + k * 7 + 1) & 0xff);
const me = keygen(seed(1));
const others = keygen(seed(2));

const anns: OnChainAnnouncement[] = [];
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const p = generateStealthAddress(i % 100 === 0 ? me.meta : others.meta);
  anns.push({
    schemeId: 3,
    stealthAddress: p.stealthAddress,
    caller: "0x0000000000000000000000000000000000000001",
    ephemeralPubKey: bytesToHex(p.ephemeralPubKey),
    metadata: bytesToHex(p.metadata),
    txHash: ("0x" + i.toString(16).padStart(64, "0")) as `0x${string}`,
    blockNumber: BigInt(i),
  });
}
const genMs = performance.now() - t0;
const { stats } = matchAnnouncements(me.tracking, me.meta, anns);
const result = {
  announcements: N,
  matches: stats.matches,
  viewTagSkips: stats.viewTagSkips,
  scanMs: Math.round(stats.ms),
  perAnnouncementMs: +(stats.ms / N).toFixed(3),
  senderMsPerPayment: +(genMs / N).toFixed(3),
  machine: `${cpus()[0]?.model ?? "unknown"} x${cpus().length}, node ${process.version}`,
};
console.log(result);
const out = resolve(import.meta.dirname, "../../../bench/results");
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "scan.json"), JSON.stringify(result, null, 2));
