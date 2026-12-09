// ERC-8441 schemeId 3: hybrid ML-KEM-768 + secp256k1 stealth addresses.
// Every rule here is checked against the standard's own conformance vectors
// (test/vectors/section-1.json and section-2.json).

import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { sha3_256, keccak_256 } from "@noble/hashes/sha3.js";
import { randomBytes } from "@noble/hashes/utils.js";
import { bigIntTo32, bytesToBigInt, bytesToHex, concat, equalBytes, utf8, type Hex } from "./bytes.ts";

export const SCHEME_ID = 3;
export const DS_HYBRID = "pq-stealth/hybrid-payment/v1";
export const DS_OFFSET = "pq-stealth/offset/v1";
export const DS_VIEW_TAG = "pq-stealth/view-tag/v1";

export const LEN = {
  seed: 128,
  scalar: 32,
  point: 33,
  ek: 1184,
  ct: 1088,
  meta: 1250,
  tracking: 96,
  ephemeralPubKey: 1121,
} as const;

const Point = secp256k1.Point;
const N = Point.CURVE().n;

export class StealthError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "StealthError";
  }
}

// ---------------------------------------------------------------- scalars and points

export function isValidScalar(b: Uint8Array): boolean {
  if (b.length !== 32) return false;
  const k = bytesToBigInt(b);
  return k > 0n && k < N;
}

/** Decode a 33-byte SEC1 compressed point. Only tags 0x02 and 0x03 are accepted. */
export function decodeCompressedPoint(b: Uint8Array) {
  if (b.length !== 33 || (b[0] !== 0x02 && b[0] !== 0x03)) {
    throw new StealthError("BAD_POINT", "point must be 33-byte SEC1 compressed with tag 02 or 03");
  }
  try {
    return Point.fromBytes(b);
  } catch {
    throw new StealthError("BAD_POINT", "bytes do not decode to a point on secp256k1");
  }
}

export function publicKeyOf(sk: Uint8Array): Uint8Array {
  return Point.BASE.multiply(bytesToBigInt(sk)).toBytes(true);
}

/** ECDH(k, P).x: the 32-byte x-coordinate alone. */
export function ecdhX(sk: Uint8Array, pub: Uint8Array): Uint8Array {
  const P = decodeCompressedPoint(pub);
  return P.multiply(bytesToBigInt(sk)).toBytes(true).slice(1);
}

/** Compare two 20-byte addresses given as hex, with or without 0x, any case. */
export function sameAddress(a: string, b: string): boolean {
  const n = (x: string) => (x.startsWith("0x") || x.startsWith("0X") ? x.slice(2) : x).toLowerCase();
  return n(a).length === 40 && n(a) === n(b);
}

export function addressOfPoint(compressed: Uint8Array): Hex {
  const P = decodeCompressedPoint(compressed);
  const uncompressed = P.toBytes(false);
  return bytesToHex(keccak_256(uncompressed.slice(1)).slice(12));
}

// ---------------------------------------------------------------- Section 1

/** base = SHA256(DS_OFFSET || ss). */
export function offsetBase(ss: Uint8Array): Uint8Array {
  return sha256(concat(utf8(DS_OFFSET), ss));
}

/** H(ss): the range-checked offset. Returns null when the check fails (never reduce mod n). */
export function offsetFromBase(base: Uint8Array): bigint | null {
  const x = bytesToBigInt(base);
  return x > 0n && x < N ? x : null;
}

export function offset(ss: Uint8Array): bigint | null {
  return offsetFromBase(offsetBase(ss));
}

export function viewTag(ss: Uint8Array): number {
  return sha256(concat(utf8(DS_VIEW_TAG), ss))[0];
}

/** SHA3-256(DS || ss_ec || ss_pq || epk || ct || viewing_pk_ec || ek). */
export function hybridCombine(
  ssEc: Uint8Array,
  ssPq: Uint8Array,
  epk: Uint8Array,
  ct: Uint8Array,
  viewingPkEc: Uint8Array,
  ek: Uint8Array,
): Uint8Array {
  if (ssEc.length !== 32 || ssPq.length !== 32) throw new StealthError("BAD_SECRET", "shared secrets are 32 bytes");
  if (epk.length !== 33 || viewingPkEc.length !== 33) throw new StealthError("BAD_POINT", "points are 33 bytes");
  if (ct.length !== LEN.ct) throw new StealthError("BAD_CT", "ciphertext is 1088 bytes");
  if (ek.length !== LEN.ek) throw new StealthError("BAD_EK", "encapsulation key is 1184 bytes");
  return sha3_256(concat(utf8(DS_HYBRID), ssEc, ssPq, epk, ct, viewingPkEc, ek));
}

// ---------------------------------------------------------------- Section 2.1 keys

export interface KeySet {
  /** spending_sk: never leaves the owner. */
  master: Uint8Array;
  /** viewing_ec || d || z: may be handed to a scanner, and lets it see every payment. */
  tracking: Uint8Array;
  meta: Uint8Array;
  spendingPk: Uint8Array;
  viewingPkEc: Uint8Array;
  ek: Uint8Array;
}

export function keygen(seed: Uint8Array): KeySet {
  if (seed.length !== LEN.seed) throw new StealthError("BAD_SEED", "keygen seed must be exactly 128 bytes");
  const spending = seed.slice(0, 32);
  const viewing = seed.slice(32, 64);
  const d = seed.slice(64, 96);
  const z = seed.slice(96, 128);
  if (!isValidScalar(spending)) throw new StealthError("BAD_SEED", "spending_seed is not a valid secp256k1 scalar");
  if (!isValidScalar(viewing)) throw new StealthError("BAD_SEED", "viewing_ec_seed is not a valid secp256k1 scalar");
  if (equalBytes(spending, viewing) || equalBytes(spending, d) || equalBytes(spending, z)) {
    throw new StealthError("BAD_SEED", "spending_seed must differ from viewing_ec_seed, d and z");
  }
  const { publicKey: ek } = ml_kem768.keygen(concat(d, z));
  const spendingPk = publicKeyOf(spending);
  const viewingPkEc = publicKeyOf(viewing);
  return {
    master: spending,
    tracking: concat(viewing, d, z),
    meta: concat(spendingPk, viewingPkEc, ek),
    spendingPk,
    viewingPkEc,
    ek,
  };
}

// ---------------------------------------------------------------- Section 2.2 meta-address

export interface MetaAddress {
  spendingPk: Uint8Array;
  viewingPkEc: Uint8Array;
  ek: Uint8Array;
}

/**
 * FIPS 203 section 7.2 encapsulation key check: every 12-bit coefficient in the
 * first 1152 bytes must be below q = 3329.
 */
export function ekPassesModulusCheck(ek: Uint8Array): boolean {
  if (ek.length !== LEN.ek) return false;
  for (let i = 0; i < 1152; i += 3) {
    const c0 = ek[i] | ((ek[i + 1] & 0x0f) << 8);
    const c1 = (ek[i + 1] >> 4) | (ek[i + 2] << 4);
    if (c0 >= 3329 || c1 >= 3329) return false;
  }
  return true;
}

export function decodeMeta(meta: Uint8Array, opts: { checkEk?: boolean } = {}): MetaAddress {
  if (meta.length !== LEN.meta) throw new StealthError("BAD_META", "meta-address must be exactly 1250 bytes");
  const spendingPk = meta.slice(0, 33);
  const viewingPkEc = meta.slice(33, 66);
  const ek = meta.slice(66);
  decodeCompressedPoint(spendingPk);
  decodeCompressedPoint(viewingPkEc);
  if (opts.checkEk !== false && !ekPassesModulusCheck(ek)) {
    throw new StealthError("BAD_EK", "encapsulation key fails the FIPS 203 modulus check");
  }
  return { spendingPk, viewingPkEc, ek };
}

/** ERC-5564 text form: st:eth:0x followed by 2500 hex digits. */
export function metaToText(meta: Uint8Array): string {
  if (meta.length !== LEN.meta) throw new StealthError("BAD_META", "meta-address must be exactly 1250 bytes");
  return "st:eth:" + bytesToHex(meta);
}

// ---------------------------------------------------------------- Section 2.4 sender

export interface Announcement {
  stealthAddress: Hex;
  /** epk || ct, exactly 1121 bytes. */
  ephemeralPubKey: Uint8Array;
  /** view tag, then optional token metadata. */
  metadata: Uint8Array;
}

export interface GeneratedStealth extends Announcement {
  ss: Uint8Array;
  stealthPk: Uint8Array;
  viewTag: number;
}

export interface SenderRandomness {
  /** Ephemeral secp256k1 scalar. Test vectors only; production draws fresh. */
  esk?: Uint8Array;
  /** ML-KEM encapsulation message m. Test vectors only; production draws fresh. */
  m?: Uint8Array;
}

export function deriveFromSecret(meta: MetaAddress, ss: Uint8Array) {
  const h = offset(ss);
  if (h === null) return null;
  const S = decodeCompressedPoint(meta.spendingPk);
  const stealth = S.add(Point.BASE.multiply(h));
  const stealthPk = stealth.toBytes(true);
  return { h, stealthPk, stealthAddress: addressOfPoint(stealthPk) };
}

export function generateStealthAddress(metaBytes: Uint8Array, rnd: SenderRandomness = {}): GeneratedStealth {
  const meta = decodeMeta(metaBytes);
  for (let attempt = 0; attempt < 8; attempt++) {
    let esk = rnd.esk ?? randomBytes(32);
    while (!isValidScalar(esk)) {
      if (rnd.esk) throw new StealthError("BAD_ESK", "supplied esk is not a valid scalar");
      esk = randomBytes(32);
    }
    const epk = publicKeyOf(esk);
    const ssEc = ecdhX(esk, meta.viewingPkEc);
    const { cipherText: ct, sharedSecret: ssPq } = ml_kem768.encapsulate(meta.ek, rnd.m);
    const ss = hybridCombine(ssEc, ssPq, epk, ct, meta.viewingPkEc, meta.ek);
    const derived = deriveFromSecret(meta, ss);
    if (derived === null) {
      if (rnd.esk || rnd.m) throw new StealthError("OFFSET_FAIL", "H(ss) failed its range check");
      continue; // draw again, as Section 2.4 requires
    }
    const tag = viewTag(ss);
    return {
      stealthAddress: derived.stealthAddress,
      ephemeralPubKey: concat(epk, ct),
      metadata: Uint8Array.of(tag),
      ss,
      stealthPk: derived.stealthPk,
      viewTag: tag,
    };
  }
  throw new StealthError("OFFSET_FAIL", "could not draw a valid offset");
}

// ---------------------------------------------------------------- Section 2.5 scanner

export interface Tracking {
  viewingEc: Uint8Array;
  dk: Uint8Array;
}

/** Expand a 96-byte tracking key once; the expanded dk can be reused for every announcement. */
export function expandTracking(tracking: Uint8Array): Tracking {
  if (tracking.length !== LEN.tracking) throw new StealthError("BAD_TRACKING", "tracking key must be 96 bytes");
  const viewingEc = tracking.slice(0, 32);
  if (!isValidScalar(viewingEc)) throw new StealthError("BAD_TRACKING", "viewing_ec is not a valid scalar");
  const { secretKey: dk } = ml_kem768.keygen(tracking.slice(32, 96));
  return { viewingEc, dk };
}

/** Section 2.5: compare a tracking key with the registered meta-address once, before scanning. */
export function trackingMatchesMeta(tracking: Uint8Array, meta: MetaAddress): boolean {
  const viewingPk = publicKeyOf(tracking.slice(0, 32));
  const { publicKey: ek } = ml_kem768.keygen(tracking.slice(32, 96));
  return equalBytes(viewingPk, meta.viewingPkEc) && equalBytes(ek, meta.ek);
}

export type ScanResult =
  | { outcome: "match"; stealthAddress: Hex; ss: Uint8Array }
  | { outcome: "skip"; reason: "SCHEME" | "LENGTH" | "BAD_EPK" | "VIEW_TAG" | "OFFSET" | "ADDRESS" };

export function scanAnnouncement(
  t: Tracking,
  meta: MetaAddress,
  a: { schemeId?: number; stealthAddress: string; ephemeralPubKey: Uint8Array; metadata: Uint8Array },
): ScanResult {
  if (a.schemeId !== undefined && a.schemeId !== SCHEME_ID) return { outcome: "skip", reason: "SCHEME" };
  if (a.ephemeralPubKey.length !== LEN.ephemeralPubKey || a.metadata.length < 1) {
    return { outcome: "skip", reason: "LENGTH" };
  }
  const epk = a.ephemeralPubKey.slice(0, 33);
  const ct = a.ephemeralPubKey.slice(33);
  let ssEc: Uint8Array;
  try {
    ssEc = ecdhX(t.viewingEc, epk);
  } catch {
    return { outcome: "skip", reason: "BAD_EPK" };
  }
  const ssPq = ml_kem768.decapsulate(ct, t.dk);
  const ss = hybridCombine(ssEc, ssPq, epk, ct, meta.viewingPkEc, meta.ek);
  return decideFromSecret(meta, a, ss);
}

/** The part of the scan that follows the payment secret: view tag, offset, then the address decides. */
export function decideFromSecret(
  meta: MetaAddress,
  a: { stealthAddress: string; metadata: Uint8Array },
  ss: Uint8Array,
): ScanResult {
  if (viewTag(ss) !== a.metadata[0]) return { outcome: "skip", reason: "VIEW_TAG" };
  const derived = deriveFromSecret(meta, ss);
  if (derived === null) return { outcome: "skip", reason: "OFFSET" };
  if (!sameAddress(derived.stealthAddress, a.stealthAddress)) {
    return { outcome: "skip", reason: "ADDRESS" };
  }
  return { outcome: "match", stealthAddress: derived.stealthAddress, ss };
}

// ---------------------------------------------------------------- Section 2.6 recipient

/** stealth_sk = (spending_sk + H(ss)) mod n, checked against the address before it is returned. */
export function computeStealthKey(spendingSk: Uint8Array, ss: Uint8Array, expectedAddress: string): Uint8Array {
  if (!isValidScalar(spendingSk)) throw new StealthError("BAD_KEY", "spending key is not a valid scalar");
  const h = offset(ss);
  if (h === null) throw new StealthError("OFFSET_FAIL", "H(ss) failed its range check");
  const sk = bigIntTo32((bytesToBigInt(spendingSk) + h) % N);
  const addr = addressOfPoint(publicKeyOf(sk));
  if (!sameAddress(addr, expectedAddress)) {
    throw new StealthError("ADDRESS_MISMATCH", "derived key does not control the expected stealth address");
  }
  return sk;
}
