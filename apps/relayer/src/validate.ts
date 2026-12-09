// Request validation. Everything here is checked before the relayer spends any gas:
// shapes, lengths, the signature itself, and the payment commitment.
// Pure apart from signature recovery, so it is unit-tested without a chain.

import { getAddress, isAddress, isHex, recoverTypedDataAddress, type Address, type Hex } from "viem";
import {
  AUTH_TYPES,
  decodeMeta,
  hexToBytes,
  paymentCommitment,
  tokenDomain,
  StealthError,
  LEN,
  withSplit,
  type SignedAuthorization,
} from "@unseen/core";

export class BadRequest extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const FORBIDDEN_FIELD = /priv|secret|seed|mnemonic|tracking|spendingKey|viewingKey|stealthKey|\bsk\b/i;

/** The relayer never takes keys. A request that tries to send one is refused outright. */
export function refuseKeyMaterial(body: unknown): void {
  const walk = (v: unknown, depth: number): void => {
    if (depth > 4 || v === null || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (FORBIDDEN_FIELD.test(k)) {
        throw new BadRequest(
          "KEY_MATERIAL_REFUSED",
          "This relayer never accepts keys or seeds. Sign in your browser and send only the signature.",
        );
      }
      walk(x, depth + 1);
    }
  };
  walk(body, 0);
}

function addr(v: unknown, field: string): Address {
  if (typeof v !== "string" || !isAddress(v, { strict: false })) throw new BadRequest("BAD_FIELD", `${field} must be an address`);
  return getAddress(v);
}

function hex(v: unknown, field: string, bytes?: number): Hex {
  if (typeof v !== "string" || !isHex(v, { strict: true })) throw new BadRequest("BAD_FIELD", `${field} must be 0x-prefixed hex`);
  if (bytes !== undefined && (v.length - 2) / 2 !== bytes) throw new BadRequest("BAD_FIELD", `${field} must be ${bytes} bytes`);
  return v as Hex;
}

function uint(v: unknown, field: string): bigint {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === "string" && /^(0|[1-9][0-9]{0,77})$/.test(v)) return BigInt(v);
  throw new BadRequest("BAD_FIELD", `${field} must be a non-negative integer (string or number)`);
}

export interface PayRequest {
  auth: SignedAuthorization;
  stealthAddress: Address;
  ephemeralPubKey: Hex;
  metadata: Hex;
}

export interface SweepRequest {
  auth: SignedAuthorization;
}

export interface RegisterRequest {
  registrant: Address;
  metaAddress: Hex;
  signature: Hex;
}

interface Ctx {
  chainId: number;
  token: Address;
  unseenPay: Address;
  maxPayment: bigint;
  nowSeconds: number;
}

function window(validAfter: bigint, validBefore: bigint, now: number): void {
  if (validBefore <= BigInt(now + 15)) throw new BadRequest("EXPIRED", "This signature has expired or is about to. Sign again.");
  if (validAfter >= BigInt(now)) throw new BadRequest("NOT_YET_VALID", "This signature is not valid yet.");
  if (validBefore > BigInt(now + 7 * 24 * 3600)) throw new BadRequest("WINDOW_TOO_LONG", "Signatures may be valid for at most 7 days.");
}

export async function parsePay(body: any, c: Ctx): Promise<PayRequest> {
  refuseKeyMaterial(body);
  const from = addr(body?.from, "from");
  const value = uint(body?.value, "value");
  const validAfter = uint(body?.validAfter ?? "0", "validAfter");
  const validBefore = uint(body?.validBefore, "validBefore");
  const stealthAddress = addr(body?.stealthAddress, "stealthAddress");
  const ephemeralPubKey = hex(body?.ephemeralPubKey, "ephemeralPubKey", LEN.ephemeralPubKey);
  const metadata = hex(body?.metadata, "metadata");
  const signature = hex(body?.signature, "signature", 65);
  if (metadata.length < 4) throw new BadRequest("BAD_FIELD", "metadata must hold at least the view tag");
  if (value === 0n) throw new BadRequest("ZERO_AMOUNT", "Enter an amount above zero.");
  if (value > c.maxPayment) throw new BadRequest("OVER_LIMIT", "This relayer takes payments up to its configured limit.");
  window(validAfter, validBefore, c.nowSeconds);
  if (stealthAddress === from) throw new BadRequest("BAD_FIELD", "a payment cannot go to the payer's own address");

  const nonce = paymentCommitment(stealthAddress, ephemeralPubKey, metadata);
  const message = { from, to: c.unseenPay, value, validAfter, validBefore, nonce };
  const signer = await recoverTypedDataAddress({
    domain: tokenDomain(c.chainId, c.token),
    types: AUTH_TYPES,
    primaryType: "ReceiveWithAuthorization",
    message,
    signature,
  });
  if (signer !== from) {
    throw new BadRequest(
      "SIGNATURE_MISMATCH",
      "The signature does not match this payment. It must be signed for this exact one-time address, amount and announcement.",
    );
  }
  return { auth: withSplit("ReceiveWithAuthorization", message, signature), stealthAddress, ephemeralPubKey, metadata };
}

export async function parseSweep(body: any, c: Ctx): Promise<SweepRequest> {
  refuseKeyMaterial(body);
  const from = addr(body?.from, "from");
  const to = addr(body?.to, "to");
  const value = uint(body?.value, "value");
  const validAfter = uint(body?.validAfter ?? "0", "validAfter");
  const validBefore = uint(body?.validBefore, "validBefore");
  const nonce = hex(body?.nonce, "nonce", 32);
  const signature = hex(body?.signature, "signature", 65);
  if (value === 0n) throw new BadRequest("ZERO_AMOUNT", "There is nothing to withdraw.");
  window(validAfter, validBefore, c.nowSeconds);
  if (to === from) throw new BadRequest("BAD_FIELD", "from and to are the same address");
  const message = { from, to, value, validAfter, validBefore, nonce };
  const signer = await recoverTypedDataAddress({
    domain: tokenDomain(c.chainId, c.token),
    types: AUTH_TYPES,
    primaryType: "TransferWithAuthorization",
    message,
    signature,
  });
  if (signer !== from) throw new BadRequest("SIGNATURE_MISMATCH", "The signature was not made by the one-time address for this exact withdrawal.");
  return { auth: withSplit("TransferWithAuthorization", message, signature) };
}

export function parseRegister(body: any): RegisterRequest {
  refuseKeyMaterial(body);
  const registrant = addr(body?.registrant, "registrant");
  const metaAddress = hex(body?.metaAddress, "metaAddress", LEN.meta);
  const signature = hex(body?.signature, "signature", 65);
  try {
    decodeMeta(hexToBytes(metaAddress));
  } catch (e) {
    const msg = e instanceof StealthError ? e.message : "invalid meta-address";
    throw new BadRequest("BAD_META", `The payment address failed validation: ${msg}`);
  }
  return { registrant, metaAddress, signature };
}

export const registryEntryTypes = {
  Erc6538RegistryEntry: [
    { name: "schemeId", type: "uint256" },
    { name: "stealthMetaAddress", type: "bytes" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export function registryDomain(chainId: number, registry: Address) {
  return { name: "ERC6538Registry", version: "1.0", chainId, verifyingContract: registry } as const;
}
