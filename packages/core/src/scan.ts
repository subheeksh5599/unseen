// Client-side scanning: the tracking key never leaves the device that runs this.

import type { Address, Hex, PublicClient } from "viem";
import { hexToBytes } from "./bytes.ts";
import { decodeMeta, expandTracking, scanAnnouncement, type MetaAddress } from "./erc8441.ts";
import { fetchAnnouncements, paymentDetails, type UnseenConfig } from "./chain.ts";
import type { OnChainAnnouncement } from "./disclosure.ts";

export interface FoundPayment {
  stealthAddress: Address;
  ss: Hex;
  txHash: Hex;
  blockNumber: bigint;
  amount: bigint;
  payer?: Address;
  timestamp: number;
}

export interface ScanStats {
  announcements: number;
  decapsulations: number;
  viewTagSkips: number;
  matches: number;
  ms: number;
}

/** Match announcements offline. Pure apart from the clock; used by the browser and by tests. */
export function matchAnnouncements(
  tracking: Uint8Array,
  meta: MetaAddress | Uint8Array,
  anns: OnChainAnnouncement[],
): { matches: { ann: OnChainAnnouncement; ss: Uint8Array }[]; stats: ScanStats } {
  const t0 = performance.now();
  const m = meta instanceof Uint8Array ? decodeMeta(meta) : meta;
  const t = expandTracking(tracking);
  const matches: { ann: OnChainAnnouncement; ss: Uint8Array }[] = [];
  let viewTagSkips = 0;
  let decapsulations = 0;
  for (const ann of anns) {
    const r = scanAnnouncement(t, m, {
      schemeId: ann.schemeId,
      stealthAddress: ann.stealthAddress,
      ephemeralPubKey: hexToBytes(ann.ephemeralPubKey),
      metadata: hexToBytes(ann.metadata),
    });
    if (r.outcome === "skip" && r.reason === "LENGTH") continue;
    decapsulations++;
    if (r.outcome === "match") matches.push({ ann, ss: r.ss });
    else if (r.reason === "VIEW_TAG") viewTagSkips++;
  }
  return {
    matches,
    stats: { announcements: anns.length, decapsulations, viewTagSkips, matches: matches.length, ms: performance.now() - t0 },
  };
}

/** Fetch, match, and price every payment addressed to this key set. */
export async function scanForPayments(
  client: PublicClient,
  cfg: UnseenConfig,
  tracking: Uint8Array,
  meta: Uint8Array,
  opts: { fromBlock?: bigint; toBlock?: bigint; onProgress?: (done: bigint, total: bigint) => void } = {},
): Promise<{ payments: FoundPayment[]; stats: ScanStats; scannedTo: bigint }> {
  // cacheTime 0: viem caches the block number for ~4 s by default, which makes a scan run right
  // after a payment stop one block short of it.
  const toBlock = opts.toBlock ?? (await client.getBlockNumber({ cacheTime: 0 }));
  const anns = await fetchAnnouncements(client, cfg, opts.fromBlock ?? cfg.fromBlock, toBlock, opts.onProgress);
  const { matches, stats } = matchAnnouncements(tracking, meta, anns);
  const payments: FoundPayment[] = [];
  for (const { ann, ss } of matches) {
    const d = await paymentDetails(client, cfg, ann.txHash, ann.stealthAddress as Address);
    payments.push({
      stealthAddress: ann.stealthAddress as Address,
      ss: ("0x" + Array.from(ss, (b) => b.toString(16).padStart(2, "0")).join("")) as Hex,
      txHash: ann.txHash,
      blockNumber: ann.blockNumber,
      amount: d.amount,
      payer: d.payer,
      timestamp: d.timestamp,
    });
  }
  return { payments, stats, scannedTo: toBlock };
}
