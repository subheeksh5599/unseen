# Architecture

Unseen has three parts. None of them holds a user's keys.

| Part | Where | Holds |
|---|---|---|
| Contracts | `contracts/src/` | nothing between transactions; no owner, no fee, no upgrade path |
| Core library | `packages/core/src/` | runs in the user's browser (or agent process); keys stay there |
| Relayer | `apps/relayer/src/` | one hot key that pays gas in tQDAY; never takes user keys, never holds tUSD8 |

```mermaid
flowchart TB
  subgraph People["People and agents"]
    direction LR
    P["Payer<br/>any wallet with tUSD8"]
    R["Recipient<br/>a person or an ERC-8004 agent"]
    A["Accountant<br/>gets one disclosure file"]
  end
  subgraph Client["Client: packages/core (in the browser or agent)"]
    direction LR
    K["keys.ts<br/>wallet signature to ERC-8441 keys"]
    E["erc8441.ts<br/>one-time address, scan, spend key"]
    G["leakguard.ts<br/>refuses linking withdrawals"]
    AU["authorization.ts<br/>EIP-3009 signatures + commitment"]
    D["disclosure.ts<br/>per-payment proofs"]
    S["scan.ts + chain.ts<br/>1,000-block log reads"]
  end
  subgraph Relay["Relayer: apps/relayer"]
    direction LR
    V["validate.ts<br/>shape, signature, commitment"]
    SE["sender.ts<br/>simulate, queue, legacy tx, receipt"]
  end
  subgraph Aevum["Aevum testnet (chain 44005)"]
    direction LR
    UP["UnseenPay<br/>pay + announce, atomically"]
    AN["ERC5564Announcer"]
    RG["ERC6538Registry"]
    T["tUSD8<br/>EIP-3009"]
    ID["ERC-8004 identity<br/>(QDay's deployment)"]
  end
  P -->|signed ReceiveWithAuthorization| V
  R -->|signed TransferWithAuthorization| V
  R -->|signed registry entry| V
  SE --> UP
  SE --> T
  SE --> RG
  UP --> T
  UP --> AN
  S -->|eth_getLogs| AN
  S --> ID
  S --> RG
  D -->|file| A
  A -->|checks against| AN
```

Only signatures cross from the client to the relayer. Only transactions cross from the relayer to the chain, and each one is something a user signed; the relayer can choose *whether* to submit, never *what*.

## Keys

`keys.ts` asks the wallet to sign one fixed message (`keyMessage(chainId)`) and stretches the 65-byte signature with HKDF-SHA256 into the 128-byte ERC-8441 seed:

```
seed = HKDF-SHA256(ikm = signature, salt = "unseen/keys/v1", info = "erc8441-seed/0", L = 128)
seed = spending_seed (32) || viewing_ec_seed (32) || d (32) || z (32)
```

`keygen` (ERC-8441 Section 2.1) turns that into:

| Key | Size | Who has it | What it can do |
|---|---|---|---|
| `master` (spending key) | 32 B | the recipient only | together with a payment's `ss`, spends that payment |
| `tracking` = viewing_ec, d, z | 96 B | the recipient's scanner | finds every payment; cannot spend |
| `meta` = spending_pk, viewing_pk_ec, ek | 1,250 B | public, in the registry | lets anyone pay privately |

The same wallet rebuilds the same keys on any device. That needs deterministic ECDSA (RFC 6979); `assertDeterministic` checks it by signing twice.

## Flow 1: register (gasless)

1. The client derives the keys and builds `meta`.
2. The wallet signs the ERC-6538 EIP-712 entry `Erc6538RegistryEntry(uint256 schemeId, bytes stealthMetaAddress, uint256 nonce)` with domain `ERC6538Registry` / `1.0` / chain / registry.
3. `POST /v1/register`. The relayer validates `meta` with the full ERC-8441 decode (point checks and the FIPS 203 modulus check on `ek`), checks the signature against the registry's current nonce, then submits `registerKeysOnBehalf`.

For an ERC-8004 agent, the registrant is the agent's wallet (`getAgentWallet(agentId)`, falling back to `ownerOf`), so "pay agent #N" resolves with no extra registry.

## Flow 2: pay privately

```mermaid
sequenceDiagram
  participant P as Payer (browser)
  participant RL as Relayer
  participant UP as UnseenPay
  participant T as tUSD8
  participant AN as Announcer
  P->>P: resolve agent #N -> wallet -> meta (registry)
  P->>P: generateStealthAddress(meta): one-time address, epk||ct (1121 B), view tag
  P->>P: nonce = keccak256(PAY_TAG, oneTime, keccak(epk||ct), keccak(viewTag))
  P->>P: sign ReceiveWithAuthorization(from=P, to=UnseenPay, value, window, nonce)
  P->>RL: POST /v1/pay
  RL->>RL: recompute nonce, recover signer == from (else 400, no gas spent)
  RL->>UP: pay(...)  [simulated first]
  UP->>UP: recompute nonce from its own arguments
  UP->>T: receiveWithAuthorization(P -> UnseenPay)
  UP->>T: transfer(UnseenPay -> oneTime)
  UP->>AN: announce(3, oneTime, epk||ct, viewTag)
  RL-->>P: txHash + explorer link
```

Why `receiveWithAuthorization` and not `transferWithAuthorization`: tUSD8 lets only `to` execute a receive-authorization (it reverts `FiatTokenV2: caller must be the payee` for anyone else). If the payer signed a plain transfer to the one-time address, anyone watching the mempool could submit it without the announcement, and the money would land where the recipient can never find it. With a receive-authorization addressed to UnseenPay, the payment and the announcement are inseparable.

Why the nonce is a commitment: EIP-3009 lets the signer pick any `bytes32` nonce. Unseen sets it to a hash of the one-time address and the announcement bytes, and UnseenPay recomputes it from its own arguments. A relayer that swaps the destination, the ciphertext or the view tag changes the nonce, the signature stops matching, and tUSD8 reverts. Both cases are tested against the live tUSD8 bytecode (`test_fork_payAndSweepWithRealTUSD8`).

## Flow 3: find payments

`scanForPayments` reads `Announcement` logs from the announcer in 1,000-block chunks, filtered on `schemeId = 3` **and** `caller = UnseenPay`. The caller filter matters: anyone can call `announce`, and each announcement costs a scanner one ML-KEM decapsulation, so ignoring announcements that did not move money keeps spam from slowing scans.

For each announcement, ERC-8441 Section 2.5:

1. `ss_ec = ECDH(viewing_ec, epk).x`, `ss_pq = ML-KEM.Decaps(dk, ct)`
2. `ss = SHA3-256("pq-stealth/hybrid-payment/v1" || ss_ec || ss_pq || epk || ct || viewing_pk_ec || ek)`
3. view tag mismatch: skip (255 of 256 strangers' payments stop here)
4. `spending_pk + H(ss)·G` must hash to the announced address, or skip

Matches are priced from the same transaction's tUSD8 `Transfer` logs. The parser matches the Transfer topic exactly, because tUSD8 also emits `AuthorizationUsed` with three topics and no data (the fork end-to-end test caught that).

Measured: 1.54 ms per announcement on an Apple M5 in Node (`bench/results/scan.json`).

## Flow 4: withdraw (no gas, one signature)

1. `computeStealthKey(master, ss, oneTime)` gives `stealth_sk = (spending_sk + H(ss)) mod n`, checked against the address before it is returned.
2. `checkSweep` runs the leak guard (below). Any `refuse` finding stops here.
3. The one-time key signs `TransferWithAuthorization(from=oneTime, to=destination, value=whole balance, ...)` with a random nonce.
4. `POST /v1/sweep`. The relayer re-checks the signature and that `value` equals the live balance, then submits.

The one-time address never holds tQDAY and never sends a transaction of its own.

### The leak guard

A 2023 study (arXiv:2308.01703) of the largest stealth-address deployment on Ethereum linked 48.5% of its payments with four heuristics. None broke the cryptography; all exploited how people withdrew. `leakguard.ts` turns each into a refusal:

| Study heuristic | Unseen rule | Severity |
|---|---|---|
| 5.1 withdrawing to the wallet that registered the keys | `REFUSE_REGISTRANT` (also any wallet the user has used publicly) | refuse |
| 5.2 paying back the address that paid you | `REFUSE_SENDER_ROUNDTRIP` | refuse |
| 5.3 several one-time addresses emptying into one wallet | `REFUSE_COLLECTOR` | refuse |
| 5.4 a personal gas-price habit across transactions | cannot occur: one-time addresses never submit transactions | n/a |
| (Unseen) withdrawing only part of a balance | `REFUSE_PARTIAL_SWEEP` | refuse |
| (Unseen) a second signature from a spent one-time key | `REFUSE_ALREADY_SPENT` | refuse |
| (Unseen) leaving within minutes of being paid | `WARN_QUICK_EXIT` | warn |

The partial-sweep rule is also enforced by the relayer (`PARTIAL_SWEEP`), so a modified client cannot get around it through our relayer.

### Pay onward without pooling

A withdrawal can go straight to a supplier's own one-time address through `UnseenPay.pay`, signed by the one-time key as the payer. When both sides use Unseen, the chain shows one stranger paying another.

## Flow 5: show an accountant one month

`buildDisclosure` packages, for each chosen payment, its transaction hash, one-time address and `ss`. `verifyDisclosedPayment` checks each one using only public data:

1. the announcement exists in that transaction, scheme 3, from UnseenPay;
2. `view_tag(ss)` equals the announced tag;
3. `spending_pk + H(ss)·G` hashes to the one-time address, where `spending_pk` is the first 33 bytes of the registrant's meta-address in the registry.

Step 3 proves ownership: finding an `ss` that maps someone's spending key onto an address they don't own means solving a discrete log. `ss` is fresh per payment, so a disclosed one reveals nothing about the rest. The tracking key, which would reveal everything, is never part of a disclosure.

## Contracts

| Contract | Purpose | Notes |
|---|---|---|
| `ERC5564Announcer` | the announcement log | interface and event exactly per ERC-5564 |
| `ERC6538Registry` | address to meta-address, per scheme | ERC-6538 names, events, type hash and domain; EOA (low-s) and ERC-1271 signatures; nonce cancel |
| `UnseenPay` | pay + announce in one transaction | immutable token and announcer; no owner; no balance between transactions |

Compiled with solc 0.8.28 for the Shanghai rule set (Aevum rejects Cancun opcodes) and deployed with legacy (type 0) transactions.

Measured gas on a fork of Aevum (`bench/results/fork-e2e.json`): `pay` 155,132 · `sweep` 98,214 · `registerKeysOnBehalf` 996,446 (it stores 1,250 bytes). Payment and withdrawal gas move by a few dozen units per run, because calldata cost depends on how many zero bytes the random ciphertext has. Deploying all three contracts simulates at 1,978,787 gas.

## Hosting

One Vercel project serves everything from one origin, so the app never needs CORS:

| Path | What | Built from |
|---|---|---|
| `/` | landing page (static) | `site/` |
| `/dashboard/` | the web app (static; client-side routes fall back to its `index.html`) | `apps/web`, built into `site/dashboard` |
| `/v1/*` | the relayer, as one Node function | `apps/relayer/src/vercel.ts`, bundled with esbuild |

`scripts/vercel/build.mjs` writes Vercel's Build Output API tree (`.vercel/output`), and `vercel.json` makes Git deploys run the same script, so a push and a local `pnpm deploy:vercel` produce identical deployments. Contract addresses come from the committed `contracts/deployments/aevum-testnet.json`; the only secret is `RELAYER_PRIVATE_KEY`, stored as a sensitive Vercel environment variable. The function is the same request handler as `pnpm relayer`; only the wrapper differs.

## What is post-quantum and what is not

| Part | Security |
|---|---|
| Who was paid (linking a one-time address to a recipient) | hybrid: secure if **either** ML-KEM-768 or secp256k1 ECDH holds |
| Payment amounts and payers | public, as with any tUSD8 transfer |
| Spending from a one-time address | secp256k1 ECDSA. Each one-time key signs once and that signature moves the whole balance, so a public key harvested afterwards guards nothing. |
| The recipient's registry entry | signed with the wallet's ECDSA key |
