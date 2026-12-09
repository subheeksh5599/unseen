import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { keccak256, encodeAbiParameters, type Hex } from "viem";
import {
  authorizationDigest,
  bytesToHex,
  checkSweep,
  computeStealthKey,
  decodeMeta,
  buildDisclosure,
  disclosureFromJson,
  disclosureToJson,
  expandTracking,
  generateStealthAddress,
  isRefused,
  keyMessage,
  keysFromSignature,
  assertDeterministic,
  matchAnnouncements,
  PAY_TAG,
  paymentCommitment,
  recoverAuthorizer,
  signAuthorization,
  sweepAuthorization,
  tokenDomain,
  TUSD8,
  verifyDisclosedPayment,
  parseAgentCard,
  chunks,
  type LeakContext,
  type OnChainAnnouncement,
} from "../src/index.ts";
import { hashDomain } from "viem";

function strangerSeedBytes(): Uint8Array {
  const b = new Uint8Array(128);
  for (let i = 0; i < 128; i++) b[i] = (i * 37 + 11) & 0xff;
  return b;
}

const OWNER_PK = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
const owner = privateKeyToAccount(OWNER_PK);

async function myKeys() {
  const sig = await owner.signMessage({ message: keyMessage(44005) });
  return keysFromSignature(sig);
}

function annOf(p: ReturnType<typeof generateStealthAddress>, tx = 1): OnChainAnnouncement {
  return {
    schemeId: 3,
    stealthAddress: p.stealthAddress,
    caller: "0x00000000000000000000000000000000000000aa",
    ephemeralPubKey: bytesToHex(p.ephemeralPubKey),
    metadata: bytesToHex(p.metadata),
    txHash: ("0x" + tx.toString(16).padStart(64, "0")) as Hex,
    blockNumber: BigInt(tx),
  };
}

describe("keys from one wallet signature", () => {
  it("the same wallet always rebuilds the same keys", async () => {
    const a = await myKeys();
    const b = await myKeys();
    expect(bytesToHex(a.meta)).toBe(bytesToHex(b.meta));
    expect(a.meta.length).toBe(1250);
  });
  it("a different chain id gives different keys", async () => {
    const s1 = await owner.signMessage({ message: keyMessage(44005) });
    const s2 = await owner.signMessage({ message: keyMessage(1) });
    expect(bytesToHex(keysFromSignature(s1).meta)).not.toBe(bytesToHex(keysFromSignature(s2).meta));
  });
  it("a wallet that signs non-deterministically is refused", () => {
    expect(() => assertDeterministic("0x" + "11".repeat(65), "0x" + "22".repeat(65))).toThrow(/deterministic/);
  });
  it("the message warns what the signature controls", () => {
    expect(keyMessage(44005)).toMatch(/Only sign this on the Unseen app/);
  });
});

describe("EIP-3009 authorizations for tUSD8", () => {
  it("the domain hashes to the separator read from the live contract", () => {
    expect(hashDomain({ domain: { ...tokenDomain(), chainId: 44005n } as any, types: { EIP712Domain: [
      { name: "name", type: "string" },
      { name: "version", type: "string" },
      { name: "chainId", type: "uint256" },
      { name: "verifyingContract", type: "address" },
    ] } })).toBe(TUSD8.domainSeparator);
  });
  it("the payment commitment equals UnseenPay.commitment()", () => {
    const stealth = "0x0000000000000000000000000000000000005ea1" as const;
    const epk = new Uint8Array(1121).fill(0x11);
    epk[0] = 2;
    const md = Uint8Array.of(0x7c);
    const expected = keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "address" }, { type: "bytes32" }, { type: "bytes32" }],
        [keccak256(new TextEncoder().encode("unseen.pay.v1")), stealth, keccak256(bytesToHex(epk)), keccak256(bytesToHex(md))],
      ),
    );
    expect(PAY_TAG).toBe(keccak256(new TextEncoder().encode("unseen.pay.v1")));
    expect(paymentCommitment(stealth, epk, md)).toBe(expected);
  });
  it("a one-time key signs its sweep, and an edited recipient recovers to someone else", async () => {
    const keys = await myKeys();
    const pay = generateStealthAddress(keys.meta);
    const sk = bytesToHex(computeStealthKey(keys.master, pay.ss, pay.stealthAddress));
    const auth = sweepAuthorization(pay.stealthAddress, "0x000000000000000000000000000000000000beef", 5_000_000n, 1_800_000_000);
    const signed = await signAuthorization(sk, "TransferWithAuthorization", auth);
    expect((await recoverAuthorizer(signed)).toLowerCase()).toBe(pay.stealthAddress.toLowerCase());
    const tampered = { ...signed, to: "0x0000000000000000000000000000000000000bad" as const };
    expect((await recoverAuthorizer(tampered)).toLowerCase()).not.toBe(pay.stealthAddress.toLowerCase());
    expect(authorizationDigest("TransferWithAuthorization", auth)).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("refuses to sign with a key that does not control `from`", async () => {
    const auth = sweepAuthorization("0x000000000000000000000000000000000000dead", "0x000000000000000000000000000000000000beef", 1n, 0);
    await expect(signAuthorization(OWNER_PK, "TransferWithAuthorization", auth)).rejects.toThrow(/does not control/);
  });
});

describe("leak guard (the four published linking heuristics as refusals)", () => {
  const me = "0x1111111111111111111111111111111111111111";
  const s1 = "0xaaaa000000000000000000000000000000000001";
  const s2 = "0xaaaa000000000000000000000000000000000002";
  const payer = "0xbbbb000000000000000000000000000000000001";
  const fresh = "0xcccc000000000000000000000000000000000001";
  const ctx: LeakContext = {
    registrant: me,
    publicWallets: [],
    payersByStealth: { [s1]: [payer] },
    destinationsUsed: {},
    spent: [],
  };
  const plan = (to: string, over: Partial<{ amount: bigint; balance: bigint; from: string }> = {}) => ({
    from: over.from ?? s1,
    to,
    amount: over.amount ?? 10n,
    balance: over.balance ?? 10n,
    now: 2_000_000_000,
  });
  const codes = (f: ReturnType<typeof checkSweep>) => f.map((x) => x.code);

  it("a fresh destination with the whole balance passes", () => {
    expect(checkSweep(plan(fresh), ctx)).toEqual([]);
  });
  it("5.1: the registrant wallet is refused, in any letter case", () => {
    expect(codes(checkSweep(plan(me.toUpperCase().replace("0X", "0x")), ctx))).toContain("REFUSE_REGISTRANT");
  });
  it("5.2: paying the payer back is refused", () => {
    expect(codes(checkSweep(plan(payer), ctx))).toContain("REFUSE_SENDER_ROUNDTRIP");
  });
  it("5.3: a second one-time address paying the same place is refused", () => {
    const c = { ...ctx, destinationsUsed: { [fresh]: [s2] } };
    expect(codes(checkSweep(plan(fresh), c))).toContain("REFUSE_COLLECTOR");
  });
  it("a partial withdrawal is refused (one signature per one-time key)", () => {
    expect(codes(checkSweep(plan(fresh, { amount: 4n }), ctx))).toContain("REFUSE_PARTIAL_SWEEP");
  });
  it("an already-spent one-time key is refused", () => {
    expect(codes(checkSweep(plan(fresh), { ...ctx, spent: [s1] }))).toContain("REFUSE_ALREADY_SPENT");
  });
  it("a quick exit is a warning, not a refusal", () => {
    const f = checkSweep(plan(fresh), { ...ctx, receivedAt: 2_000_000_000 - 120 });
    expect(codes(f)).toEqual(["WARN_QUICK_EXIT"]);
    expect(isRefused(f)).toBe(false);
    expect(f[0].message).toMatch(/2 min ago/);
  });
  it("every refusal has a plain-language message", () => {
    const f = checkSweep(plan(me, { amount: 1n }), { ...ctx, spent: [s1] });
    expect(isRefused(f)).toBe(true);
    for (const x of f) expect(x.message.length).toBeGreaterThan(30);
  });
});

describe("scanning and per-payment disclosure", () => {
  it("finds only my payments among strangers' and keeps the view tag doing its job", async () => {
    const keys = await myKeys();
    const strangerSeed = strangerSeedBytes();
    const { keygen } = await import("../src/erc8441.ts");
    const stranger = keygen(strangerSeed);
    const mine = [generateStealthAddress(keys.meta), generateStealthAddress(keys.meta)];
    const theirs = Array.from({ length: 6 }, () => generateStealthAddress(stranger.meta));
    const anns = [...mine, ...theirs].map((p, i) => annOf(p, i + 1));
    const { matches, stats } = matchAnnouncements(keys.tracking, keys.meta, anns);
    expect(matches.map((m) => m.ann.stealthAddress).sort()).toEqual(mine.map((m) => m.stealthAddress).sort());
    expect(stats.announcements).toBe(8);
    expect(stats.matches).toBe(2);
  });

  it("a disclosed payment verifies from public data; a different recipient's key does not", async () => {
    const keys = await myKeys();
    const p = generateStealthAddress(keys.meta);
    const ann = annOf(p);
    const disc = buildDisclosure({
      chainId: 44005,
      announcer: "0x00000000000000000000000000000000000000a1",
      token: TUSD8.address,
      recipient: { registrant: owner.address, spendingPk: bytesToHex(keys.spendingPk) },
      label: "March",
      payments: [{ txHash: ann.txHash, stealthAddress: p.stealthAddress, ss: bytesToHex(p.ss), memo: "INV-0042" }],
    });
    const round = disclosureFromJson(disclosureToJson(disc));
    expect(verifyDisclosedPayment(round.recipient.spendingPk, round.payments[0], ann)).toEqual({ ok: true });

    const other = (await import("../src/erc8441.ts")).keygen(strangerSeedBytes());
    expect(verifyDisclosedPayment(bytesToHex(other.spendingPk), round.payments[0], ann)).toEqual({ ok: false, reason: "NOT_THIS_RECIPIENT" });
    const wrongSecret = { ...round.payments[0], ss: ("0x" + "00".repeat(32)) as Hex };
    expect(verifyDisclosedPayment(round.recipient.spendingPk, wrongSecret, ann).ok).toBe(false);
    expect(verifyDisclosedPayment(round.recipient.spendingPk, round.payments[0], undefined)).toEqual({ ok: false, reason: "NO_ANNOUNCEMENT" });
  });

  it("one payment's secret says nothing about another: it does not verify the other", async () => {
    const keys = await myKeys();
    const a = generateStealthAddress(keys.meta);
    const b = generateStealthAddress(keys.meta);
    const r = verifyDisclosedPayment(bytesToHex(keys.spendingPk), { txHash: "0x01", stealthAddress: b.stealthAddress, ss: bytesToHex(a.ss) }, annOf(b));
    expect(r.ok).toBe(false);
  });

  it("the tracking key alone never yields a spending key", async () => {
    const keys = await myKeys();
    const t = expandTracking(keys.tracking);
    expect(t.viewingEc.length).toBe(32);
    expect(bytesToHex(t.viewingEc)).not.toBe(bytesToHex(keys.master));
    expect(decodeMeta(keys.meta).spendingPk.length).toBe(33);
  });
});

describe("chain helpers", () => {
  it("log ranges never exceed 1,000 blocks", () => {
    const r = [...chunks(10n, 2509n)];
    expect(r[0]).toEqual([10n, 1009n]);
    expect(r.at(-1)).toEqual([2010n, 2509n]);
    for (const [a, b] of r) expect(b - a + 1n <= 1000n).toBe(true);
  });
  it("reads an ERC-8004 agent card from a data URI", () => {
    const uri = "data:application/json;base64," + btoa(JSON.stringify({ name: "Ledger Bot", description: "books" }));
    expect(parseAgentCard(uri)).toEqual({ name: "Ledger Bot", description: "books", image: undefined });
    expect(parseAgentCard("ipfs://x")).toBeUndefined();
  });
});
