// Per-payment disclosure: show an accountant chosen payments, and nothing else.
//
// For each disclosed payment the recipient hands over that payment's shared secret `ss`.
// Anyone can then check, using only public data:
//   1. the announcement exists on chain under scheme 3 and names this one-time address,
//   2. its view tag equals view_tag(ss),
//   3. spending_pk + H(ss)*G hashes to that one-time address.
// Step 3 is what proves ownership: producing an `ss` that maps an arbitrary address onto
// someone's spending key would mean solving a discrete log. And `ss` is fresh per payment,
// so it says nothing about any other payment. The tracking key, which would reveal all of
// them, is never shared.
//
// What it costs: the accountant can follow the disclosed one-time addresses forward, so they
// also see where those particular payments were withdrawn to.

import { bytesToHex, hexToBytes, type Hex } from "./bytes.ts";
import { decodeCompressedPoint, deriveFromSecret, sameAddress, SCHEME_ID, viewTag, LEN } from "./erc8441.ts";

export const DISCLOSURE_FORMAT = "unseen.disclosure.v1";

export interface DisclosedPayment {
  txHash: Hex;
  stealthAddress: Hex;
  /** The 32-byte per-payment shared secret. */
  ss: Hex;
  /** Optional reference the recipient attaches, e.g. an invoice number. Not verified. */
  memo?: string;
}

export interface DisclosurePackage {
  format: typeof DISCLOSURE_FORMAT;
  chainId: number;
  announcer: Hex;
  token: Hex;
  /** Who the payments belong to. The spending key is checked against the registry. */
  recipient: { registrant: Hex; spendingPk: Hex; agentId?: string };
  label: string;
  createdAt: string;
  payments: DisclosedPayment[];
}

export interface OnChainAnnouncement {
  schemeId: number;
  stealthAddress: string;
  caller: string;
  ephemeralPubKey: Hex;
  metadata: Hex;
  txHash: Hex;
  blockNumber: bigint;
}

export type DisclosureCheck =
  | { ok: true }
  | { ok: false; reason: "NO_ANNOUNCEMENT" | "WRONG_SCHEME" | "ADDRESS_MISMATCH" | "VIEW_TAG" | "NOT_THIS_RECIPIENT" | "BAD_SECRET" | "MALFORMED" };

export function buildDisclosure(args: Omit<DisclosurePackage, "format" | "createdAt"> & { createdAt?: string }): DisclosurePackage {
  for (const p of args.payments) {
    if (hexToBytes(p.ss).length !== 32) throw new Error("each shared secret is 32 bytes");
  }
  return { format: DISCLOSURE_FORMAT, createdAt: args.createdAt ?? new Date().toISOString(), ...args };
}

/** Check one disclosed payment against the announcement read from chain. Pure: no network. */
export function verifyDisclosedPayment(spendingPk: Hex, p: DisclosedPayment, ann: OnChainAnnouncement | undefined): DisclosureCheck {
  if (!ann) return { ok: false, reason: "NO_ANNOUNCEMENT" };
  if (ann.schemeId !== SCHEME_ID) return { ok: false, reason: "WRONG_SCHEME" };
  if (!sameAddress(ann.stealthAddress, p.stealthAddress)) return { ok: false, reason: "ADDRESS_MISMATCH" };
  let ss: Uint8Array;
  let spk: Uint8Array;
  let md: Uint8Array;
  try {
    ss = hexToBytes(p.ss);
    spk = hexToBytes(spendingPk);
    md = hexToBytes(ann.metadata);
    decodeCompressedPoint(spk);
    if (hexToBytes(ann.ephemeralPubKey).length !== LEN.ephemeralPubKey || md.length < 1) return { ok: false, reason: "MALFORMED" };
  } catch {
    return { ok: false, reason: "MALFORMED" };
  }
  if (ss.length !== 32) return { ok: false, reason: "BAD_SECRET" };
  if (viewTag(ss) !== md[0]) return { ok: false, reason: "VIEW_TAG" };
  const derived = deriveFromSecret({ spendingPk: spk, viewingPkEc: spk, ek: new Uint8Array(0) }, ss);
  if (!derived || !sameAddress(derived.stealthAddress, p.stealthAddress)) return { ok: false, reason: "NOT_THIS_RECIPIENT" };
  return { ok: true };
}

export function disclosureToJson(d: DisclosurePackage): string {
  return JSON.stringify(d, null, 2);
}

export function disclosureFromJson(s: string): DisclosurePackage {
  const d = JSON.parse(s);
  if (d?.format !== DISCLOSURE_FORMAT) throw new Error("not an Unseen disclosure file");
  if (!Array.isArray(d.payments)) throw new Error("disclosure has no payments");
  return d as DisclosurePackage;
}

export { bytesToHex };
