// Payment keys derived from one wallet signature, so nothing has to be stored.
//
// The wallet signs a fixed message once. HKDF-SHA256 stretches that signature into the
// 128-byte ERC-8441 keygen seed. Same wallet + same message = same keys on any device.
// This needs a deterministic signer (RFC 6979), which every mainstream EVM wallet uses;
// `assertDeterministic` checks it by asking for the signature twice.

import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes, hexToBytes, utf8 } from "./bytes.ts";
import { keygen, StealthError, type KeySet } from "./erc8441.ts";

export const KEY_MESSAGE_VERSION = "v1";

export function keyMessage(chainId: number): string {
  return [
    "Unseen private payment keys",
    "",
    "Signing this creates the keys that find and spend payments sent to you privately.",
    "It does not send a transaction and costs nothing.",
    "Only sign this on the Unseen app. Anyone holding this signature can spend your private payments.",
    "",
    `Chain: ${chainId}`,
    `Version: ${KEY_MESSAGE_VERSION}`,
  ].join("\n");
}

const SALT = utf8("unseen/keys/" + KEY_MESSAGE_VERSION);

/** Turn a 65-byte personal_sign signature into the ERC-8441 key set. */
export function keysFromSignature(signatureHex: string): KeySet {
  const sig = hexToBytes(signatureHex);
  if (sig.length !== 65) throw new StealthError("BAD_SIGNATURE", "expected a 65-byte wallet signature");
  // A valid seed fails only if a 32-byte half lands outside [1, n-1] (about 2^-128),
  // so the counter almost never moves past 0. It is part of the format all the same.
  for (let counter = 0; counter < 16; counter++) {
    const seed = hkdf(sha256, sig, SALT, utf8(`erc8441-seed/${counter}`), 128);
    try {
      return keygen(seed);
    } catch (e) {
      if (e instanceof StealthError && e.code === "BAD_SEED") continue;
      throw e;
    }
  }
  throw new StealthError("BAD_SEED", "could not derive a valid seed");
}

export function assertDeterministic(sigA: string, sigB: string): void {
  if (!equalBytes(hexToBytes(sigA), hexToBytes(sigB))) {
    throw new StealthError(
      "NON_DETERMINISTIC_WALLET",
      "This wallet gave two different signatures for the same message, so it can't rebuild your keys later. Use a wallet with deterministic signing.",
    );
  }
}
