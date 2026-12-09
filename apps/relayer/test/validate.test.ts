import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { bytesToHex, generateStealthAddress, keygen, paymentCommitment, signAuthorization, TUSD8 } from "@unseen/core";
import { BadRequest, parsePay, parseRegister, parseSweep, refuseKeyMaterial } from "../src/validate.ts";
import { RateLimiter } from "../src/server.ts";
import { isNonceClash } from "../src/sender.ts";

const PK = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as Hex;
const payer = privateKeyToAccount(PK);
const UNSEEN_PAY = "0x00000000000000000000000000000000000000a1" as const;
const NOW = 1_900_000_000;
const ctx = { chainId: 44005, token: TUSD8.address, unseenPay: UNSEEN_PAY, maxPayment: 1_000_000_000n, nowSeconds: NOW } as const;

function seed() {
  const b = new Uint8Array(128);
  for (let i = 0; i < 128; i++) b[i] = (i * 29 + 3) & 0xff;
  return b;
}
const meta = keygen(seed()).meta;

async function signedPay(value = 5_000_000n) {
  const p = generateStealthAddress(meta);
  const nonce = paymentCommitment(p.stealthAddress, p.ephemeralPubKey, p.metadata);
  const s = await signAuthorization(PK, "ReceiveWithAuthorization", {
    from: payer.address, to: UNSEEN_PAY, value, validAfter: 0n, validBefore: BigInt(NOW + 3600), nonce,
  });
  return {
    from: payer.address, value: value.toString(), validAfter: "0", validBefore: String(NOW + 3600),
    stealthAddress: p.stealthAddress, ephemeralPubKey: bytesToHex(p.ephemeralPubKey), metadata: bytesToHex(p.metadata),
    signature: s.signature,
  };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e instanceof BadRequest ? e.code : String(e);
  }
};

describe("pay validation", () => {
  it("accepts a correctly signed private payment", async () => {
    const r = await parsePay(await signedPay(), ctx);
    expect(r.auth.from).toBe(payer.address);
    expect(r.auth.to).toBe(UNSEEN_PAY);
  });
  it("rejects a swapped one-time address before spending gas", async () => {
    const b = await signedPay();
    expect(await code(parsePay({ ...b, stealthAddress: "0x000000000000000000000000000000000000beef" }, ctx))).toBe("SIGNATURE_MISMATCH");
  });
  it("rejects a changed amount", async () => {
    const b = await signedPay();
    expect(await code(parsePay({ ...b, value: "5000001" }, ctx))).toBe("SIGNATURE_MISMATCH");
  });
  it("rejects an expired or far-future window", async () => {
    const b = await signedPay();
    expect(await code(parsePay(b, { ...ctx, nowSeconds: NOW + 3600 }))).toBe("EXPIRED");
    expect(await code(parsePay({ ...b, validBefore: String(NOW + 30 * 24 * 3600) }, ctx))).toBe("WINDOW_TOO_LONG");
  });
  it("rejects amounts over the relayer limit, and zero", async () => {
    expect(await code(parsePay(await signedPay(2_000_000_000n), ctx))).toBe("OVER_LIMIT");
    expect(await code(parsePay({ ...(await signedPay()), value: "0" }, ctx))).toBe("ZERO_AMOUNT");
  });
  it("rejects a wrong-length announcement", async () => {
    const b = await signedPay();
    expect(await code(parsePay({ ...b, ephemeralPubKey: "0x02" + "11".repeat(32) }, ctx))).toBe("BAD_FIELD");
  });
});

describe("sweep validation", () => {
  it("accepts a signature from the one-time key and rejects an edited recipient", async () => {
    const s = await signAuthorization(PK, "TransferWithAuthorization", {
      from: payer.address, to: "0x000000000000000000000000000000000000beef", value: 7n, validAfter: 0n, validBefore: BigInt(NOW + 600),
      nonce: ("0x" + "ab".repeat(32)) as Hex,
    });
    const body = { from: s.from, to: s.to, value: "7", validAfter: "0", validBefore: String(NOW + 600), nonce: s.nonce, signature: s.signature };
    expect(await code(parseSweep(body, ctx))).toBe("OK");
    expect(await code(parseSweep({ ...body, to: "0x0000000000000000000000000000000000000bad" }, ctx))).toBe("SIGNATURE_MISMATCH");
  });
});

describe("register validation", () => {
  it("accepts a valid 1250-byte payment address and rejects a corrupted one", () => {
    const sig = ("0x" + "11".repeat(65)) as Hex;
    expect(() => parseRegister({ registrant: payer.address, metaAddress: bytesToHex(meta), signature: sig })).not.toThrow();
    const bad = new Uint8Array(meta);
    bad[33] = 0x05;
    expect(() => parseRegister({ registrant: payer.address, metaAddress: bytesToHex(bad), signature: sig })).toThrow(/failed validation/);
  });
});

describe("the relayer never takes keys", () => {
  it.each(["privateKey", "seed", "trackingKey", "mnemonic", "spendingKey", "stealthKey"])("refuses a body with %s", (k) => {
    expect(() => refuseKeyMaterial({ [k]: "x" })).toThrow(/never accepts keys/);
    expect(() => refuseKeyMaterial({ nested: { [k]: "x" } })).toThrow(/never accepts keys/);
  });
  it("lets normal fields through", () => {
    expect(() => refuseKeyMaterial({ from: "0x", signature: "0x", stealthAddress: "0x" })).not.toThrow();
  });
});

describe("rate limiter", () => {
  it("allows N per minute per client, then refuses, then recovers", () => {
    const r = new RateLimiter(2);
    expect(r.allow("a", 0)).toBe(true);
    expect(r.allow("a", 1)).toBe(true);
    expect(r.allow("a", 2)).toBe(false);
    expect(r.allow("b", 2)).toBe(true);
    expect(r.allow("a", 61_000)).toBe(true);
  });
});

describe("nonce races between relayer instances", () => {
  it("retries only when another sender took the nonce", () => {
    for (const m of ["nonce too low", "Nonce provided for the transaction is lower than the current nonce", "already known", "replacement transaction underpriced"]) {
      expect(isNonceClash(new Error(m)), m).toBe(true);
    }
    for (const m of ["execution reverted: FiatTokenV2: invalid signature", "insufficient funds for gas * price + value", "timeout"]) {
      expect(isNonceClash(new Error(m)), m).toBe(false);
    }
  });
});
