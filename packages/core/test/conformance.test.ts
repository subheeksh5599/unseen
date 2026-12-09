// Conformance against ERC-8441's published vectors (assets/eip-8441/vectors/*.json).
// Each `it` names the vector id it pins.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { hexToBytes, toPlainHex, concat } from "../src/bytes.ts";
import {
  addressOfPoint,
  computeStealthKey,
  decideFromSecret,
  decodeMeta,
  deriveFromSecret,
  ecdhX,
  expandTracking,
  generateStealthAddress,
  hybridCombine,
  keygen,
  offset,
  offsetBase,
  offsetFromBase,
  publicKeyOf,
  scanAnnouncement,
  StealthError,
  viewTag,
} from "../src/erc8441.ts";

const load = (f: string) =>
  JSON.parse(readFileSync(new URL(`./vectors/${f}`, import.meta.url), "utf8")).vectors as Record<string, any>;
const s1 = load("section-1.json");
const s2 = load("section-2.json");
const h = hexToBytes;

describe("ERC-8441 section 1: offset and view tag", () => {
  it("V1-01 H(ss) = SHA256(DS_offset || ss), range-checked", () => {
    const v = s1["V1-01"];
    expect(toPlainHex(offsetBase(h(v.given.ss)))).toBe(v.expect.base);
    expect(offset(h(v.given.ss))!.toString(16).padStart(64, "0")).toBe(v.expect.offset);
  });
  it("V1-02 every digest is read big-endian", () => {
    const v = s1["V1-02"];
    expect(offsetFromBase(h(v.given.base))!.toString(16).padStart(64, "0")).toBe(v.expect.offset_big_endian);
  });
  it("V1-03 base = 0 fails, never becomes offset 0", () => {
    expect(offsetFromBase(h(s1["V1-03"].given.base))).toBeNull();
  });
  it("V1-04 base = n fails, never reduced mod n", () => {
    expect(offsetFromBase(h(s1["V1-04"].given.base))).toBeNull();
  });
  it("V1-05 base = n - 1 is valid", () => {
    const v = s1["V1-05"];
    expect(offsetFromBase(h(v.given.base))!.toString(16)).toBe(v.expect.offset);
  });
  it("V1-07 view_tag = SHA256(DS_viewtag || ss)[0], one byte", () => {
    const v = s1["V1-07"];
    expect(viewTag(h(v.given.ss)).toString(16).padStart(2, "0")).toBe(v.expect.view_tag);
  });
});

describe("ERC-8441 section 2.1: keys and seeds", () => {
  it("V3-01 a keygen seed is exactly 128 bytes", () => {
    const v = s2["V3-01"];
    expect(() => keygen(h(v.given.seeds["128"]))).not.toThrow();
    expect(() => keygen(h(v.given.seeds["96"]))).toThrow(StealthError);
    expect(() => keygen(h(v.given.seeds["127"]))).toThrow(StealthError);
  });
  it("V3-02 spending_seed equal to viewing_ec_seed, d or z is rejected", () => {
    const v = s2["V3-02"];
    for (const rest of Object.values<string>(v.given.delegated_objects_by_component)) {
      expect(() => keygen(concat(h(v.given.spending_seed), h(rest)))).toThrow(StealthError);
    }
  });
  it("V3-02a a seed with no equal component is accepted", () => {
    const v = s2["V3-02a"];
    expect(() => keygen(concat(h(v.given.spending_seed), h(v.given.delegated)))).not.toThrow();
  });
  it("V3-09 keygen is deterministic and produces the published outputs", () => {
    const v = s2["V3-09"];
    const a = keygen(h(v.given.keygen_seed));
    const b = keygen(h(v.given.keygen_seed));
    expect(toPlainHex(a.meta)).toBe(v.expect.meta_address);
    expect(a.meta.length).toBe(1250);
    expect(toPlainHex(a.spendingPk)).toBe(v.expect.spending_pk);
    expect(toPlainHex(a.viewingPkEc)).toBe(v.expect.viewing_pk_ec);
    expect(toPlainHex(a.tracking)).toBe(v.expect.tracking);
    expect(toPlainHex(a.master)).toBe(v.expect.master);
    expect(toPlainHex(b.meta)).toBe(toPlainHex(a.meta));
  });
  it("V3-10 both EC seeds must be valid scalars: 0 and n fail, n-1 passes", () => {
    const seeds = s2["V3-10"].given.seeds;
    expect(() => keygen(h(seeds.spending_seed_0))).toThrow(StealthError);
    expect(() => keygen(h(seeds.spending_seed_n))).toThrow(StealthError);
    expect(() => keygen(h(seeds.spending_seed_n_minus_1))).not.toThrow();
    expect(() => keygen(h(seeds.viewing_ec_seed_0))).toThrow(StealthError);
  });
});

describe("ERC-8441 section 2.2: the meta-address", () => {
  it("V3-03 a point with tag 0x05 is rejected at decode", () => {
    expect(() => decodeMeta(h(s2["V3-03"].given.meta_address))).toThrow(StealthError);
  });
  it("V3-11 only 1250 bytes decode", () => {
    const m = s2["V3-11"].given.meta_addresses;
    expect(() => decodeMeta(h(m["1249"]))).toThrow(StealthError);
    expect(() => decodeMeta(h(m["1250"]))).not.toThrow();
    expect(() => decodeMeta(h(m["1251"]))).toThrow(StealthError);
  });
  it("V3-12 33 bytes that are not a curve point are rejected", () => {
    const v = s2["V3-12"].given;
    expect(() => decodeMeta(h(v.meta_address_nonpoint))).toThrow(StealthError);
    expect(() => decodeMeta(h(v.meta_address_valid))).not.toThrow();
  });
  it("V3-19 an ek failing the FIPS 203 modulus check is an error before any announcement", () => {
    const v = s2["V3-19"].given;
    expect(() => decodeMeta(h(v.meta_address_invalid_ek))).toThrow(StealthError);
    expect(() => generateStealthAddress(h(v.meta_address_invalid_ek))).toThrow(StealthError);
    expect(() => decodeMeta(h(v.meta_address_valid_ek))).not.toThrow();
  });
});

describe("ERC-8441 sections 1.1 and 2.4: the combiner and the sender", () => {
  const p = s2["V3-06"].given.parts;
  const parts = () => ({
    ssEc: h(p.ss_ec),
    ssPq: h(p.ss_pq),
    epk: h(p.epk),
    ct: h(p.ct),
    vpk: h(p.viewing_pk_ec),
    ek: h(p.ek),
  });
  const combine = (x: ReturnType<typeof parts>) => toPlainHex(hybridCombine(x.ssEc, x.ssPq, x.epk, x.ct, x.vpk, x.ek));

  it("V3-04 ss_ec is the 32-byte x-coordinate alone", () => {
    const v = s2["V3-04"];
    const x = ecdhX(h(v.given.esk), h(v.given.viewing_pk_ec));
    expect(toPlainHex(x)).toBe(v.expect.ss_ec);
    expect(x.length).toBe(32);
  });
  it("V3-05 the IKM is the exact concatenation, hashed with the domain separator", () => {
    const x = parts();
    expect(toPlainHex(concat(x.ssEc, x.ssPq, x.epk, x.ct, x.vpk, x.ek))).toBe(s2["V3-05"].given.ikm);
  });
  it("V3-05 / V3-06 the combiner input order is exact", () => {
    expect(combine(parts())).toBe(s2["V3-06"].expect.ss);
    expect(combine(parts())).toBe(s2["V3-05"].expect.ss);
  });
  it("V3-06 epk and ss_pq are reproduced from esk and the ACVP encapsulation", () => {
    const g = s2["V3-06"].given;
    expect(toPlainHex(publicKeyOf(h(g.esk)))).toBe(p.epk);
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(h(p.ek), h(g.m));
    expect(toPlainHex(cipherText)).toBe(p.ct);
    expect(toPlainHex(sharedSecret)).toBe(p.ss_pq);
  });
  it("V3-06a ct is bound in", () => {
    const v = s2["V3-06a"];
    const x = parts();
    x.ct = h(v.given.ct_b);
    expect(combine(x)).toBe(v.expect.ss_b);
    expect(v.expect.ss_b).not.toBe(v.expect.ss_a);
  });
  it("V3-06b viewing_pk_ec is bound in", () => {
    const v = s2["V3-06b"];
    const x = parts();
    x.vpk = h(v.given.viewing_pk_ec_b);
    expect(combine(x)).toBe(v.expect.ss_b);
  });
  it("V3-07 epk is bound in", () => {
    const v = s2["V3-07"];
    const x = parts();
    x.epk = h(v.given.epk_parity_flipped);
    expect(combine(x)).toBe(v.expect.ss_b);
  });
  it("V3-08 wire shape: ephemeralPubKey = epk || ct (1121 B), metadata[0] = view tag", () => {
    const v = s2["V3-08"];
    const epkCt = concat(h(v.given.epk), h(v.given.ct));
    expect(toPlainHex(epkCt)).toBe(v.expect.ephemeralPubKey);
    expect(epkCt.length).toBe(1121);
    expect(v.given.view_tag).toBe(v.expect.metadata);
  });
  it("sender: the vector's esk and m reproduce the vector's ss and address", () => {
    // V3-06 uses the ACVP encapsulation key, so the meta-address pairs V3-09's points with that ek.
    const g = s2["V3-06"].given;
    const k9 = keygen(h(s2["V3-09"].given.keygen_seed));
    const meta = concat(k9.spendingPk, k9.viewingPkEc, h(g.parts.ek));
    const out = generateStealthAddress(meta, { esk: h(g.esk), m: h(g.m) });
    expect(toPlainHex(out.ss)).toBe(s2["V3-06"].expect.ss);
    expect(out.stealthAddress.slice(2)).toBe(s2["V3-16"].expect.address);
    expect(out.ephemeralPubKey.length).toBe(1121);
  });
});

describe("ERC-8441 sections 2.5 to 2.7: scanner and recipient", () => {
  const keys = keygen(h(s2["V3-09"].given.keygen_seed));
  const meta = decodeMeta(keys.meta);
  const t = expandTracking(keys.tracking);

  it("V3-13 address = keccak256(uncompressed pk without 0x04)[12..32]", () => {
    const v = s2["V3-13"];
    expect(addressOfPoint(h(v.given.stealth_pk_compressed)).slice(2)).toBe(v.expect.address);
  });
  it("V3-16 stealth_pk and stealth_sk are one key pair, including near n", () => {
    const v = s2["V3-16"];
    const ss = h(v.given.ss);
    const d = deriveFromSecret(decodeMeta(keys.meta), ss)!;
    expect(d.h.toString(16).padStart(64, "0")).toBe(v.expect.H_ss);
    expect(toPlainHex(d.stealthPk)).toBe(v.expect.stealth_pk);
    const sk = computeStealthKey(h(v.given.spending_sk), ss, "0x" + v.expect.address);
    expect(toPlainHex(sk)).toBe(v.expect.stealth_sk);
    const nearN = h(v.given.spending_sk_near_n);
    const pkNear = publicKeyOf(nearN);
    const dNear = deriveFromSecret({ ...meta, spendingPk: pkNear }, ss)!;
    expect(toPlainHex(dNear.stealthPk)).toBe(v.expect.near_n.stealth_pk);
    expect(toPlainHex(computeStealthKey(nearN, ss, dNear.stealthAddress))).toBe(v.expect.near_n.stealth_sk);
  });
  it("V3-14 a view-tag mismatch is a skip; the derived tag would match", () => {
    const v = s2["V3-14"];
    const g = v.given;
    const epk = h(g.announcement.ephemeralPubKey).slice(0, 33);
    const ct = h(g.announcement.ephemeralPubKey).slice(33);
    expect(toPlainHex(ecdhX(h(g.viewing_ec), epk))).toBe(v.expect.ss_ec);
    const ss = hybridCombine(h(v.expect.ss_ec), h(v.expect.ss_pq), epk, ct, h(g.viewing_pk_ec), h(g.ek));
    expect(toPlainHex(ss)).toBe(v.expect.ss);
    expect(viewTag(ss).toString(16).padStart(2, "0")).toBe(v.expect.derived_view_tag);
    const m = { spendingPk: h(g.spending_pk), viewingPkEc: h(g.viewing_pk_ec), ek: h(g.ek) };
    const a = { stealthAddress: g.announcement.stealthAddress, metadata: h(g.announcement.metadata) };
    expect(decideFromSecret(m, a, ss)).toEqual({ outcome: "skip", reason: "VIEW_TAG" });
    const withTag = decideFromSecret(m, { ...a, metadata: h(v.expect.derived_view_tag) }, ss);
    expect(withTag.outcome).toBe("match");
  });
  it("V3-15 malformed lengths are skips, not errors", () => {
    const v = s2["V3-15"].given;
    for (const len of v.ephemeralPubKey_lengths) {
      for (const ml of v.metadata_lengths) {
        const r = scanAnnouncement(t, meta, {
          stealthAddress: "0x" + "00".repeat(20),
          ephemeralPubKey: h(v.ephemeralPubKeys[String(len)]),
          metadata: h(v.metadatas[String(ml)]),
        });
        if (len !== 1121 || ml === 0) expect(r).toEqual({ outcome: "skip", reason: "LENGTH" });
        else expect(r.outcome).toBe("skip"); // well-formed, but not addressed to this zero address
      }
    }
  });
  it("V3-17 the announced address decides: honest matches, a lie skips", () => {
    const v = s2["V3-17"];
    const g = v.given;
    const epk = h(g.announcement.ephemeralPubKey).slice(0, 33);
    const ct = h(g.announcement.ephemeralPubKey).slice(33);
    const ss = hybridCombine(h(v.expect.ss_ec), h(v.expect.ss_pq), epk, ct, h(g.viewing_pk_ec), h(g.ek));
    expect(toPlainHex(ss)).toBe(v.expect.ss);
    const m = { spendingPk: h(g.spending_pk), viewingPkEc: h(g.viewing_pk_ec), ek: h(g.ek) };
    const md = h(g.announcement.metadata);
    const honest = decideFromSecret(m, { stealthAddress: g.stealthAddress_honest, metadata: md }, ss);
    expect(honest.outcome).toBe("match");
    const lie = decideFromSecret(m, { stealthAddress: g.stealthAddress_lie, metadata: md }, ss);
    expect(lie).toEqual({ outcome: "skip", reason: "ADDRESS" });
  });
  it("V3-18 an invalid epk inside a 1121-byte field is a skip", () => {
    const v = s2["V3-18"].given;
    for (const epk of Object.values<string>(v.ephemeralPubKeys)) {
      const r = scanAnnouncement(t, meta, { stealthAddress: "0x" + "00".repeat(20), ephemeralPubKey: h(epk), metadata: h(v.metadata) });
      expect(r).toEqual({ outcome: "skip", reason: "BAD_EPK" });
    }
  });
});

describe("round trip with fresh randomness", () => {
  it("a recipient finds a fresh payment, derives the key, and a stranger does not", () => {
    const seed = new Uint8Array(128);
    crypto.getRandomValues(seed);
    const me = keygen(seed);
    const other = new Uint8Array(128);
    crypto.getRandomValues(other);
    const stranger = keygen(other);
    const pay = generateStealthAddress(me.meta);
    const ann = { schemeId: 3, stealthAddress: pay.stealthAddress, ephemeralPubKey: pay.ephemeralPubKey, metadata: pay.metadata };
    const mine = scanAnnouncement(expandTracking(me.tracking), decodeMeta(me.meta), ann);
    expect(mine.outcome).toBe("match");
    if (mine.outcome === "match") {
      const sk = computeStealthKey(me.master, mine.ss, pay.stealthAddress);
      expect(addressOfPoint(publicKeyOf(sk))).toBe(pay.stealthAddress);
    }
    const theirs = scanAnnouncement(expandTracking(stranger.tracking), decodeMeta(stranger.meta), ann);
    expect(theirs.outcome).toBe("skip");
  });
});
