// EIP-3009 authorizations for tUSD8, and the commitment that binds a private payment.
//
// Two flows:
//
// 1. Private payment (payer -> one-time address). The payer signs
//    receiveWithAuthorization(from=payer, to=UnseenPay, value, ..., nonce).
//    tUSD8 only lets `to` itself execute a receiveWithAuthorization, so nobody can front-run
//    it into a bare transfer. The nonce IS the commitment
//        keccak256(abi.encode(PAY_TAG, stealthAddress, keccak256(ephemeralPubKey), keccak256(metadata)))
//    so UnseenPay can only forward the money to the one-time address the payer chose, and only
//    while announcing it. A relayer that swaps the destination makes the commitment check fail.
//
// 2. Withdrawal (one-time address -> anywhere). The one-time key signs
//    transferWithAuthorization(from=stealth, to=destination, value=whole balance, ...).
//    The recipient is inside the signature; a relayer that edits it gets an invalid-signature
//    revert from tUSD8 itself.

import {
  encodeAbiParameters,
  hashTypedData,
  keccak256,
  parseSignature,
  recoverTypedDataAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bytesToHex } from "./bytes.ts";

export const TUSD8 = {
  address: "0x456569838f1d43009A91ebA4263147Afd7233483" as Address,
  name: "tUSD8",
  version: "2",
  decimals: 6,
  /** Read from the live contract; the domain below must hash to this. */
  domainSeparator: "0x7838e6c46f8f9874236c9747d9896552a03d22c7c3e701b198879de2cb658022" as Hex,
} as const;

export const AEVUM_CHAIN_ID = 44005;

export function tokenDomain(chainId = AEVUM_CHAIN_ID, token: Address = TUSD8.address) {
  return { name: TUSD8.name, version: TUSD8.version, chainId, verifyingContract: token } as const;
}

const AUTH_FIELDS = [
  { name: "from", type: "address" },
  { name: "to", type: "address" },
  { name: "value", type: "uint256" },
  { name: "validAfter", type: "uint256" },
  { name: "validBefore", type: "uint256" },
  { name: "nonce", type: "bytes32" },
] as const;

export const AUTH_TYPES = {
  TransferWithAuthorization: AUTH_FIELDS,
  ReceiveWithAuthorization: AUTH_FIELDS,
} as const;

export type AuthKind = "TransferWithAuthorization" | "ReceiveWithAuthorization";

export interface Authorization {
  from: Address;
  to: Address;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: Hex;
}

export interface SignedAuthorization extends Authorization {
  kind: AuthKind;
  signature: Hex;
  v: number;
  r: Hex;
  s: Hex;
}

/** keccak256("unseen.pay.v1"). Mirrored as PAY_TAG in UnseenPay.sol. */
export const PAY_TAG = keccak256(new TextEncoder().encode("unseen.pay.v1"));

export function paymentCommitment(stealthAddress: Address, ephemeralPubKey: Uint8Array | Hex, metadata: Uint8Array | Hex): Hex {
  const e = typeof ephemeralPubKey === "string" ? ephemeralPubKey : bytesToHex(ephemeralPubKey);
  const m = typeof metadata === "string" ? metadata : bytesToHex(metadata);
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "address" }, { type: "bytes32" }, { type: "bytes32" }],
      [PAY_TAG, stealthAddress, keccak256(e), keccak256(m)],
    ),
  );
}

export function authorizationDigest(kind: AuthKind, auth: Authorization, chainId = AEVUM_CHAIN_ID, token: Address = TUSD8.address): Hex {
  return hashTypedData({ domain: tokenDomain(chainId, token), types: AUTH_TYPES, primaryType: kind, message: auth });
}

export function typedData(kind: AuthKind, auth: Authorization, chainId = AEVUM_CHAIN_ID, token: Address = TUSD8.address) {
  return { domain: tokenDomain(chainId, token), types: { [kind]: AUTH_FIELDS }, primaryType: kind, message: auth } as const;
}

export async function signAuthorization(
  privateKey: Hex,
  kind: AuthKind,
  auth: Authorization,
  chainId = AEVUM_CHAIN_ID,
  token: Address = TUSD8.address,
): Promise<SignedAuthorization> {
  const account = privateKeyToAccount(privateKey);
  if (account.address.toLowerCase() !== auth.from.toLowerCase()) {
    throw new Error("signing key does not control `from`");
  }
  const signature = await account.signTypedData({ domain: tokenDomain(chainId, token), types: AUTH_TYPES, primaryType: kind, message: auth });
  return withSplit(kind, auth, signature);
}

export function withSplit(kind: AuthKind, auth: Authorization, signature: Hex): SignedAuthorization {
  const { r, s, v, yParity } = parseSignature(signature);
  const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);
  return { ...auth, kind, signature, v: vNum, r, s };
}

export async function recoverAuthorizer(a: SignedAuthorization, chainId = AEVUM_CHAIN_ID, token: Address = TUSD8.address): Promise<Address> {
  const { kind, signature, v: _v, r: _r, s: _s, ...message } = a;
  return recoverTypedDataAddress({ domain: tokenDomain(chainId, token), types: AUTH_TYPES, primaryType: kind, message, signature });
}

/** A fresh random bytes32 nonce for withdrawals. */
export function randomNonce(): Hex {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return bytesToHex(b);
}

/** Build the whole-balance withdrawal for a one-time key. Run the leak guard before signing. */
export function sweepAuthorization(from: Address, to: Address, balance: bigint, nowSeconds: number, ttlSeconds = 3600): Authorization {
  return {
    from,
    to,
    value: balance,
    validAfter: 0n,
    validBefore: BigInt(nowSeconds + ttlSeconds),
    nonce: randomNonce(),
  };
}
