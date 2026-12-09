<div align="center">

# UNSEEN

### Get paid in tUSD8 by your agent number. The payer sees your verified name; the chain sees a stranger.

[![CI](https://github.com/subheeksh5599/unseen/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/subheeksh5599/unseen/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-95%20passing-2ecc71)
![Network](https://img.shields.io/badge/network-QDay%20Aevum%20testnet%2044005-6c5ce7)
![Crypto](https://img.shields.io/badge/ERC--8441-ML--KEM--768%20%2B%20secp256k1-0b7285)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
![Stack](https://img.shields.io/badge/Solidity%200.8.28%20·%20TypeScript%20·%20viem%20·%20Foundry-14151a)

**[ Demo video ↗ ](https://youtu.be/QtsdY-NC6QM)** · **[ Live app ↗ ](https://unseen-xi-five.vercel.app/dashboard/)** · **[ Run it ↓ ](#-see-it-in-one-command)** · **[ Architecture ↓ ](#architecture)** · **[ Honesty table ↓ ](#whats-real-and-whats-pending-the-honesty-table)** · **[ Relayer API ↗ ](docs/API.md)** · **[ Security ↗ ](docs/SECURITY.md)**

</div>

Unseen makes private stablecoin payments on QDay's Aevum network. A payer types an ERC-8004 agent number, sees that agent's verified wallet and card, and pays. The tUSD8 lands at a **fresh one-time address that nobody else can link to the recipient**, using the post-quantum hybrid stealth-address scheme from ERC-8441 (ML-KEM-768 plus secp256k1). The recipient finds the payment with a key that never leaves its browser, withdraws it with **one signature and zero gas**, and the app **refuses every withdrawal pattern that a 2023 study used to de-anonymize 48.5% of payments** on the largest stealth-payment system on Ethereum. When the accountant asks, the recipient hands over March and only March: each disclosed payment is checked against the chain, and nothing else leaks.

```
SEEN BY THE PAYER  ≠  SEEN BY THE CHAIN  ≠  SEEN BY THE ACCOUNTANT
   verified name        a stranger's address      exactly the payments you chose
```

> **Watch the demo (3 min):** [youtu.be/QtsdY-NC6QM](https://youtu.be/QtsdY-NC6QM), paying agent #14 by its number, the agent finding and moving the money, and an accountant verifying one payment.
>
> **Try it live:** [unseen-xi-five.vercel.app/dashboard](https://unseen-xi-five.vercel.app/dashboard/). Connect any browser wallet; the app adds Aevum testnet (chain 44005) for you. You need a little tUSD8 from [QDay's faucet](https://faucet.qday.info) to pay, and **no tQDAY at all**: registering, paying and withdrawing are all gasless.

## Live status

| Surface | Status | The evidence |
|---|---|---|
| ERC-8441 implementation | Done | all 31 conformance checks against the standard's own published vectors pass (`packages/core/test/conformance.test.ts`) |
| Contracts (announcer, registry, UnseenPay) | Done, tested | 20 unit tests + 2 tests against the **live tUSD8 bytecode** on an Aevum fork |
| Relayer (HTTP API) | Done, tested, **live** | 17 unit tests + 3 end-to-end tests on an Aevum fork through HTTP, including two relayer instances racing for the same signer (`apps/relayer/test/e2e.fork.test.ts`) |
| Leak guard | Done, tested | every refusal code has a test; the relayer enforces the full-sweep rule too |
| Per-payment disclosure | Done, tested | verified against an on-chain announcement in the end-to-end run |
| Aevum testnet deployment | **Live** | [3 contracts and 15 testnet transactions below](#live-on-aevum-testnet) |
| Demo video | **Published** | [youtu.be/QtsdY-NC6QM](https://youtu.be/QtsdY-NC6QM), recorded on the live site and live testnet |
| Landing page + web app + relayer | **Live on Vercel** | [unseen-xi-five.vercel.app](https://unseen-xi-five.vercel.app) (landing), [/dashboard/](https://unseen-xi-five.vercel.app/dashboard/) (app), [/v1/health](https://unseen-xi-five.vercel.app/v1/health) (relayer). The full flow passes through the real UI against this deployment and live testnet (`apps/web/e2e/flow.mjs`) |

## Live on Aevum testnet

| Contract | Address | Deploy tx |
|---|---|---|
| `ERC5564Announcer` | [`0x4fe2C1373Ab3D2d5E4fC33cfc9B95AEe9B941B88`](https://explorer-test.qday.info/address/0x4fe2C1373Ab3D2d5E4fC33cfc9B95AEe9B941B88) | [`0xc725a0df…fe17`](https://explorer-test.qday.info/tx/0xc725a0dfccedf7b5126f6adab66908ba26a00cc04605435e1f9f139774cdfe17) |
| `ERC6538Registry` | [`0x2a9892B9c8171416651b0ff230A64341BADaa347`](https://explorer-test.qday.info/address/0x2a9892B9c8171416651b0ff230A64341BADaa347) | [`0xa30f73b9…981e`](https://explorer-test.qday.info/tx/0xa30f73b93e4c74d4ff66d01f0569fc4590743366452fdd38010834ab5f8a981e) |
| `UnseenPay` | [`0x41770Fb497156db403Dbce9c08D9783B366088F1`](https://explorer-test.qday.info/address/0x41770Fb497156db403Dbce9c08D9783B366088F1) | [`0x34668c38…6435`](https://explorer-test.qday.info/tx/0x34668c38189ef92195b9e80399f63e13b86c76f47e7afd1644ea7d5ab2d16435) |
| tUSD8 (QDay) | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) | — |
| ERC-8004 identity (QDay) | [`0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b`](https://explorer-test.qday.info/address/0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b) | — |

One full run on live testnet through the relayer (`apps/relayer/scripts/live-run.ts`, record in `contracts/deployments/live-run.json`):

| # | What happened | Transaction | Result |
|---|---|---|---|
| 1 | Recipient registers its payment address; relayer pays the gas, the wallet holds 0 tQDAY | [`0x05785693…1236`](https://explorer-test.qday.info/tx/0x0578569331424b9b27a534e5bdcf203e81449f96455e1b35fda1469252e01236) | success |
| 2 | Supplier registers the same way | [`0xc6980be6…4c7c`](https://explorer-test.qday.info/tx/0xc6980be659b84e4789d44d867acc5aba5543ff53ade04c8758b67db055934c7c) | success |
| 3 | Private payment, 2 tUSD8, to a one-time address | [`0x10dde1d9…8d12`](https://explorer-test.qday.info/tx/0x10dde1d9115176e7b60d3e238e3ec220b20d88828a452a06d0351062a3bb8d12) | success |
| 4 | **Rogue relayer redirects a signed withdrawal to itself: tUSD8 reverts it** (balance untouched) | [`0x338665e0…6b07`](https://explorer-test.qday.info/tx/0x338665e09fbfcc3650e903d6af42369259772ccf1b3faf97241b17ea088f6b07) | reverted (by design) |
| 5 | Withdrawal to the supplier: one signature, the one-time address holds 0 gas and ends at 0 tUSD8 | [`0xdca51c5f…2005`](https://explorer-test.qday.info/tx/0xdca51c5f17c2dc89056233cda70304c9d741121e8b0509572b2119ff4f0c2005) | success |
| 6 | Second private payment, 1 tUSD8 | [`0x09aa27d2…2f1d`](https://explorer-test.qday.info/tx/0x09aa27d2521814fa693845cbc44b0e6ef4cfb22562dd48a1fb2cc61fca102f1d) | success |
| 7 | Pay onward: one-time address → the supplier's own one-time address (stranger to stranger) | [`0x93143246…261c`](https://explorer-test.qday.info/tx/0x9314324685737c7be276e62e64872424ea47a1c806c2173ceadbac068fb1261c) | success |

Checked off chain in the same run: a relayer request that swapped the one-time address was refused with `SIGNATURE_MISMATCH` before any gas was spent; the recipient's scan found the payment in 18 ms; the leak guard refused withdrawing to the recipient's own wallet (`REFUSE_REGISTRANT`) and back to the payer (`REFUSE_SENDER_ROUNDTRIP`); the accountant's check of the disclosed payment returned `ok`.

Paying an agent **by its number**, end to end (`apps/relayer/scripts/demo-agent.ts` against the production relayer, record in `contracts/deployments/demo-agent.json`). Agent **#14, "Unseen Demo Desk"**, is ours, so anyone can try it from the Pay page:

| What happened | Transaction |
|---|---|
| Mint ERC-8004 agent #14 on QDay's identity registry | [`0xc176101d…bc08`](https://explorer-test.qday.info/tx/0xc176101d4cbe642786515958dfc668f625ce10c2f7051cdbc4d8222906e0bc08) |
| Register its private payment address (relayer paid the gas) | [`0xa33ce6af…b761`](https://explorer-test.qday.info/tx/0xa33ce6afcfab0476745858f4c89a9b630272623db4a1f11bc5a04812a569b761) |
| Pay "agent #14" 0.25 tUSD8; it lands at a fresh one-time address, and the agent's keys find it in 55 ms | [`0x562dae06…cdc3`](https://explorer-test.qday.info/tx/0x562dae06b7d14b9b243bf55f19495b694ef3b5b1f388d4e69f8bd70b46c6cdc3) |

And one run through the **real web app on the production deployment** (`apps/web/e2e/flow.mjs` against `unseen-xi-five.vercel.app`, record in `apps/web/e2e/last-run.json`), with a browser wallet clicking through the pages:

| What happened | Transaction |
|---|---|
| Payer pays 0.50 tUSD8 privately from the Pay page | [`0x6dce2251…edf6`](https://explorer-test.qday.info/tx/0x6dce2251f5d42ff78120b96753934b62b34d2739d47961e1a04b0b2e339aedf6) |
| Recipient withdraws from the Payments page: one signature, no gas | [`0x1d05d1f7…91c8`](https://explorer-test.qday.info/tx/0x1d05d1f7e93477f0e71f842c729423453c040ca98a1694242ff8cbdcebc291c8) |

In between, the app's leak guard refused the recipient's own wallet, the payer's wallet, and a wallet that had already received from another one-time address; afterwards the recipient downloaded a disclosure and the Verify page checked it **7/7** against the chain.

## What is post-quantum here, and what is not

| Part | Today |
|---|---|
| **Who got paid.** Linking a one-time address to its recipient | **Post-quantum.** ML-KEM-768 (FIPS 203) in a hybrid with ECDH, per ERC-8441: an attacker must break **both**. A ledger copied today can't be de-anonymized later with a quantum computer. |
| **Spending from a one-time address** | secp256k1 ECDSA, like every Aevum account today. Each one-time key signs **exactly once** and that signature empties the address (the leak guard enforces it), so a public key harvested from a withdrawal guards nothing afterwards. |
| **Payer and amount** | Public, as with any tUSD8 transfer. |

The quantum-safe part is the privacy, and it holds from the first payment. Signatures become post-quantum when Aevum accounts can sign with ML-DSA; the one-sign-and-empty rule is what keeps that gap small until then.

## The 20-second pitch

On a public chain every payment you receive is a public record: who paid you, how much, and everything else that wallet ever did. A freelancer's whole client list, a shop's daily takings and an agent's suppliers are one explorer search away. Aevum is a post-quantum network, so "hidden today" isn't enough either: anyone can store today's chain and break the elliptic-curve parts later.

**Unseen fixes who-got-paid, with three things existing stealth payments get wrong:**

1. **People leak themselves.** Withdrawing to the wallet that registered the keys, paying the sender back, emptying several payments into one wallet: these habits exposed about half the payments on the biggest deployment. Unseen **refuses** those withdrawals with a reason in plain language.
2. **Relayers become custodians.** A relayer that can redirect funds is a honeypot. Unseen's relayer submits only what the user signed. The payer's signature **commits to the exact one-time address**, so a relayer that swaps it gets the transaction rejected by tUSD8 itself.
3. **Privacy fails the accountant.** All-or-nothing viewing keys mean either no bookkeeping or no privacy. Unseen discloses **per payment**, verifiable on chain.

```
payer types "agent #12" ──► verified wallet + card (ERC-8004) ──► fresh one-time address (ERC-8441)
        │                                                              │
        └── signs once (EIP-3009, nonce = commitment) ──► UnseenPay: pay + announce, atomically
                                                                       │
recipient's browser scans ◄────────────────────────────────────────────┘
        │
        ├── withdraw: one signature, zero gas, leak guard first
        └── disclose March: per-payment secrets, checked against the chain
```

## Table of contents

- [Live status](#live-status)
- [Live on Aevum testnet](#live-on-aevum-testnet)
- [What is post-quantum here, and what is not](#what-is-post-quantum-here-and-what-is-not)
- [The 20-second pitch](#the-20-second-pitch)
- [▶ Watch the demo](#-watch-the-demo)
- [▶ See it in one command](#-see-it-in-one-command)
- [▶ Open the app](#-open-the-app)
- [What Unseen is NOT](#what-unseen-is-not)
- [The problem I set out to solve](#the-problem-i-set-out-to-solve)
- [What I built](#what-i-built)
- [Architecture](#architecture)
- [A payment, step by step](#a-payment-step-by-step)
- [Where the guarantee is enforced](#where-the-guarantee-is-enforced)
- [What the leak guard refuses](#what-the-leak-guard-refuses)
- [Who controls what](#who-controls-what)
- [How it uses QDay Aevum](#how-it-uses-qday-aevum)
- [Engineering decisions & the traps that taught me something](#engineering-decisions--the-traps-that-taught-me-something)
- [What's real and what's pending: the honesty table](#whats-real-and-whats-pending-the-honesty-table)
- [Attack → test](#attack--test)
- [Limitations](#limitations)
- [Security](#security)
- [Who pays for this](#who-pays-for-this)
- [Roadmap](#roadmap)
- [Tech stack](#tech-stack)
- [Project layout](#project-layout)
- [Configuration](#configuration)
- [Full command reference](#full-command-reference)
- [How I'd deploy it](#how-id-deploy-it)
- [Results and supporting records](#results-and-supporting-records)
- [Tests](#tests)
- [License](#license)

## ▶ Watch the demo

[![Unseen demo: the agent's Payments page, with what the chain sees beside what the agent sees](docs/media/demo-poster.jpg)](https://youtu.be/QtsdY-NC6QM)

Recorded on the live site against Aevum testnet, with two browser wallets (a payer and agent #14):

| Time | What happens |
|---|---|
| 0:00 | The problem: every payment you receive is public |
| 0:22 | Pay page: look up agent #14 by its number, see its verified name and wallet, pay 0.50 tUSD8 with one signature |
| 0:39 | What you saw beside what the chain saw, then the transaction on the explorer: a fresh address nothing links to the agent |
| 0:52 | The agent unlocks its keys with one signature and scans: its payments, each at its own one-time address |
| 1:36 | It moves one payment onward to another one-time address, no gas, one signature |
| 2:08 | Disclose: one payment with an invoice note, downloaded for the accountant |
| 2:29 | Verify: the accountant's check against the chain passes |
| 2:38 | Overview |

Three short stretches where the browser wallet showed its own warning about the new site were cut; nothing else was edited.

## ▶ See it in one command

Prerequisites: Node 24+, pnpm, Foundry.

```bash
git clone https://github.com/subheeksh5599/unseen && cd unseen
pnpm install
pnpm test:fork
```

`pnpm test:fork` forks Aevum testnet locally, runs our contracts against the real tUSD8 bytecode, then runs the whole product through the relayer's HTTP API. The contract half prints:

```
Ran 2 tests for test/UnseenPay.fork.t.sol:UnseenPayForkTest
[PASS] test_fork_liveDomainMatches() (gas: 15767)
[PASS] test_fork_payAndSweepWithRealTUSD8() (gas: 665455)
Suite result: ok. 2 passed; 0 failed; 0 skipped; finished in 9.85s (3.34s CPU time)
```

The end-to-end half registers keys gaslessly, pays privately, has a relayer try to swap the destination (refused), scans, refuses withdrawals to the recipient's own wallet and to the payer, withdraws to a supplier with zero gas, has a rogue relayer edit the recipient on chain (tUSD8 rejects it), discloses one payment and verifies it, then pays a supplier's own one-time address from a one-time address.

Scan speed:

```bash
pnpm bench
```

```
{
  announcements: 1000,
  matches: 10,
  viewTagSkips: 987,
  scanMs: 1538,
  perAnnouncementMs: 1.538,
  senderMsPerPayment: 2.084,
  machine: 'Apple M5 x10, node v26.12.1'
}
```

## ▶ Open the app

Live: **https://unseen-xi-five.vercel.app/dashboard/**. Locally:

```bash
pnpm relayer        # terminal 1: needs apps/relayer/.env (RELAYER_PRIVATE_KEY with a little tQDAY)
pnpm web:build      # builds apps/web into site/dashboard
pnpm site           # terminal 2: landing at http://127.0.0.1:4174, app at /dashboard/
```

Deploying is one Vercel project: the landing and app as static files, the relayer as one Node function at `/v1/*`. The only secret is `RELAYER_PRIVATE_KEY`, set as a sensitive Vercel env var.

```bash
pnpm deploy:vercel  # builds .vercel/output (static + function) and runs vercel deploy --prebuilt --prod
```

Connect any browser wallet on Aevum testnet (the app adds the network for you). The app has five pages:

| Page | What you do there |
|---|---|
| Overview | your private balance and payments (only after you unlock), your public wallet, the relayer's gas left, and public Unseen activity read from the contracts |
| Payments | sign once to unlock your keys, register for free, see your private payments, move one with the leak guard checking the destination as you type, or pay a supplier privately straight from it |
| Pay | type an agent number or a wallet, or pick from the ERC-8004 agents listed from QDay's registry; see who it is, pay; the result shows what the chain sees beside what you see |
| Disclose | pick a month or single payments, add invoice numbers, download one file |
| Verify | drop that file in; every payment is checked against Aevum and the recipient's published key |

`pnpm test:ui` drives all of it in two headless browsers (a recipient and a payer, each with a wallet whose key stays in Node) against live testnet. Last run:

| Step | Result |
|---|---|
| recipient connected | address: 0xdf8Bea825303e6f2577B51b46fA3DC50FdaF9BF2 |
| recipient inbox open | paymentsBefore: 3 |
| payer paid 0.50 tUSD8 privately | [tx](https://explorer-test.qday.info/tx/0x341072cfda5b561887df775d9591bec998ae0ec56ea43f1b49e4cc48e4bc86bd) |
| recipient found the payment | privateBalance: 1.00 tUSD8 |
| leak guard refused the recipient's own wallet | passed |
| leak guard refused paying the payer back | passed |
| leak guard refused a second payment into the same wallet | passed |
| recipient withdrew with one signature and no gas | [tx](https://explorer-test.qday.info/tx/0xace607bfef37a77798029c1c9ff4b238ceede353f111b3c817b34ef596aa3cfb) |
| recipient downloaded a disclosure | payments: 4 |
| accountant verified the disclosure | verified: 4/4 |

## What Unseen is NOT

- **Not a mixer or a shielded pool.** No deposits are pooled. Each payment is one ordinary tUSD8 transfer to an address only the recipient can recognize.
- **Not amount privacy.** Amounts and payers are public, as with any tUSD8 transfer. The payer is hidden only when the payer is itself a one-time address (see [pay onward](#a-payment-step-by-step)).
- **Not a new cryptographic scheme.** The scheme is ERC-8441 (a draft standard), implemented from the spec and checked against its vectors. Stealth addresses as such have existed on Ethereum since 2021. What's new here is the layer around them: identity-bound payee lookup, the signature commitment, the leak guard, per-payment disclosure and gasless one-signature withdrawal on QDay.
- **Not custodial.** No server ever holds a key or a balance. The relayer pays gas and nothing else.

## The problem I set out to solve

| Who | What leaks today |
|---|---|
| A freelancer paid in stablecoins | every client, every rate, to anyone who knows one address |
| A shop | daily revenue and its customers, live |
| An AI agent selling a service | its whole customer and supplier graph, which is its business |
| Anyone, later | everything on chain today, once elliptic curves fall to a quantum computer |

Stealth addresses solve the first three on paper. In practice the largest deployment on Ethereum had **48.5% of its payments linked** to their owners (arXiv:2308.01703) through four withdrawal habits. And a stealth-address wallet whose relayer can move funds is only as safe as that relayer's servers.

## What I built

| Piece | What it does | Where |
|---|---|---|
| ERC-8441 core | keygen, meta-address decode with every validation, one-time address generation, scanning, spend-key derivation | `packages/core/src/erc8441.ts` |
| Wallet-derived keys | one signature rebuilds all keys on any device; nothing to store or back up | `packages/core/src/keys.ts` |
| Commitment-bound payments | the EIP-3009 nonce is a hash of the one-time address and announcement | `packages/core/src/authorization.ts`, `contracts/src/UnseenPay.sol` |
| Leak guard | refusal codes for every published linking heuristic | `packages/core/src/leakguard.ts` |
| Per-payment disclosure | build and verify proofs from public data only | `packages/core/src/disclosure.ts` |
| Client-side scanner | 1,000-block log reads, caller-filtered, priced from Transfer logs | `packages/core/src/scan.ts`, `packages/core/src/chain.ts` |
| ERC-8004 lookup | agent number → wallet → card → registered payment address | `packages/core/src/chain.ts` |
| Contracts | ERC-5564 announcer, ERC-6538 registry, UnseenPay | `contracts/src/` |
| Relayer | validates, simulates, queues, submits; refuses key material | `apps/relayer/src/` |

## Architecture

```mermaid
flowchart TB
  subgraph People["People and agents"]
    direction LR
    P["Payer"]
    R["Recipient<br/>person or ERC-8004 agent"]
    A["Accountant"]
  end
  subgraph Client["packages/core: runs where the keys are"]
    direction LR
    K["keys.ts<br/>signature → keys"]
    E["erc8441.ts<br/>one-time addresses"]
    G["leakguard.ts<br/>refuses linking"]
    D["disclosure.ts<br/>per-payment proofs"]
  end
  subgraph Relay["apps/relayer: pays gas, holds no user keys"]
    direction LR
    V["validate.ts<br/>signature + commitment"]
    S["sender.ts<br/>simulate, queue, submit"]
  end
  subgraph Aevum["Aevum testnet 44005"]
    direction LR
    UP["UnseenPay"]
    AN["ERC5564Announcer"]
    RG["ERC6538Registry"]
    T["tUSD8"]
    ID["ERC-8004 identity"]
  end
  P -->|signed authorization| V
  R -->|signed withdrawal| V
  S --> UP
  S --> T
  S --> RG
  UP --> T
  UP --> AN
  Client -->|eth_getLogs, reads| Aevum
  D -->|one file| A
```

Only signatures cross from the client to the relayer, and only transactions a user signed cross from the relayer to the chain. The relayer decides *whether* to submit, never *what*. Full detail, including the sequence diagram of a payment, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Relayer HTTP surface

| Method | Path | Does |
|---|---|---|
| GET | `/v1/health` | chain, block, relayer gas |
| GET | `/v1/config` | contract addresses for clients |
| GET | `/v1/agents/:id` | ERC-8004 agent → wallet, card, `acceptsPrivatePayments` |
| POST | `/v1/register` | gasless ERC-6538 registration |
| POST | `/v1/pay` | private payment |
| POST | `/v1/sweep` | withdrawal from a one-time address |

Request and response examples: [docs/API.md](docs/API.md).

## A payment, step by step

1. **Recipient registers once.** The wallet signs a fixed message; HKDF turns the signature into the 128-byte ERC-8441 seed. The 1,250-byte meta-address goes into the ERC-6538 registry through `registerKeysOnBehalf`, so the recipient pays no gas.
2. **Payer looks up the agent.** `resolveAgent` reads `getAgentWallet(id)` (falling back to `ownerOf`) and the agent card from Aevum's ERC-8004 registry, then the meta-address from the registry. The payer sees a verified name, not a raw address.
3. **Payer makes a one-time address.** `generateStealthAddress` runs ML-KEM-768 encapsulation and ECDH, combines them with SHA3-256, and derives an address only the recipient can recognize.
4. **Payer signs once.** A `ReceiveWithAuthorization` to UnseenPay, with `nonce = keccak256(PAY_TAG, oneTime, keccak(epk‖ct), keccak(viewTag))`.
5. **UnseenPay settles.** It recomputes the nonce from its own arguments, pulls the tUSD8, forwards it to the one-time address and announces it, all in one transaction.
6. **Recipient scans** announcements from UnseenPay only. The view tag drops 255 of 256 strangers' payments before the expensive check.
7. **Recipient withdraws.** The leak guard runs; the one-time key signs one whole-balance `TransferWithAuthorization`; the relayer submits it. The one-time address never needs gas.
8. **Or pays onward.** The one-time key signs a payment to a supplier's own one-time address through UnseenPay. On chain: one stranger paying another.
9. **Recipient discloses** chosen payments; the accountant verifies each against the chain.

## Where the guarantee is enforced

| Guarantee | Module | The test that covers it |
|---|---|---|
| Implementation matches ERC-8441 byte for byte | `erc8441.ts` | `conformance.test.ts` (V1-01 to V3-19) |
| A relayer cannot send a payment anywhere else | `UnseenPay.sol` + tUSD8 | `test_pay_relayerCannotRedirectToAnotherAddress`, `test_fork_payAndSweepWithRealTUSD8` |
| Payment and announcement are inseparable | `UnseenPay.sol` (receive-authorization) | `test_pay_cannotBeFrontRunAsABareTransfer` |
| A relayer cannot redirect a withdrawal | tUSD8 EIP-3009 | `test_sweep_editedRecipientIsRejectedByTheToken` |
| Bad requests cost no gas | `validate.ts` + simulation | `rejects a swapped one-time address before spending gas` |
| The relayer never takes keys | `validate.ts` | `the relayer never takes keys` suite |
| One signature per one-time key | `leakguard.ts` + `sender.ts` | `a partial withdrawal is refused (one signature per one-time key)`, e2e `PARTIAL_SWEEP` |
| A disclosure proves ownership and nothing more | `disclosure.ts` | `a disclosed payment verifies from public data; a different recipient's key does not` |
| Same wallet, same keys, any device | `keys.ts` | `the same wallet always rebuilds the same keys` |

## What the leak guard refuses

| Linking habit (arXiv:2308.01703, Section 5) | Code | Result |
|---|---|---|
| Withdrawing to the wallet that registered the keys | `REFUSE_REGISTRANT` | refused |
| Paying back the address that paid you | `REFUSE_SENDER_ROUNDTRIP` | refused |
| Several one-time addresses emptying into one wallet | `REFUSE_COLLECTOR` | refused |
| A personal gas-price habit | — | can't happen: one-time addresses never submit transactions |
| Leaving part of a balance behind | `REFUSE_PARTIAL_SWEEP` | refused (app and relayer) |
| Signing twice with a spent one-time key | `REFUSE_ALREADY_SPENT` | refused |
| Moving money within minutes of receiving it | `WARN_QUICK_EXIT` | warning |

Each refusal comes with a sentence a non-expert understands, for example: *"That's your public wallet. Sending there tells everyone this payment was yours, which is how most private payments get exposed. Pick a fresh address or pay a supplier directly."*

## Who controls what

| Party | Can | Cannot |
|---|---|---|
| Payer | choose amount, recipient, validity window; cancel an unused signature | see where the money goes next |
| Recipient | find, spend, disclose its own payments | — |
| Tracking-key holder | see all payments to that recipient | spend anything |
| Accountant | verify the disclosed payments | see any other payment |
| Relayer | refuse or delay | change a recipient, amount or announcement; touch funds; receive keys |
| Deployer | nothing after deploy | upgrade, pause, take fees: there is no owner role |

## How it uses QDay Aevum

| Platform piece | How Unseen uses it |
|---|---|
| tUSD8 EIP-3009 | gasless payments **and** gasless withdrawals; `receiveWithAuthorization` makes pay+announce atomic; the free `bytes32` nonce carries the commitment |
| ERC-8004 identity registry | "pay agent #N": wallet and card come from QDay's own deployment at `0x4Aa5…7Ba6b` |
| Post-quantum positioning | the who-got-paid link is protected by ML-KEM-768 (FIPS 203) in a hybrid with ECDH, so harvest-now-decrypt-later doesn't work on it |
| Low fees, 30M gas blocks | 1,121-byte announcements cost about 155,000 gas per payment (155,132 in the committed run) |
| RPC limits | log scans in 1,000-block chunks, as the starter kit advises |
| Shanghai rule set, legacy transactions | contracts compiled for Shanghai; relayer sends type-0 transactions |

There was no ERC-5564 announcer or ERC-6538 registry on Aevum (`eth_getCode` at both standard addresses returns `0x`). Unseen deploys both, so any stealth-address wallet can use them afterwards.

## Engineering decisions & the traps that taught me something

- **`receiveWithAuthorization`, not `transferWithAuthorization`, for payments.** A signed plain transfer to a one-time address can be front-run into a transfer without the announcement, and the recipient never finds the money. Only `to` may execute a receive-authorization, so routing through UnseenPay makes the two inseparable.
- **The nonce is the commitment.** EIP-3009 lets the signer choose any nonce. Using a hash of the destination and announcement gives commitment binding with no extra signature and no contract storage.
- **Trust announcements from one caller.** ERC-5564's announcer is permissionless, and every announcement costs a scanner an ML-KEM decapsulation. Filtering on `caller = UnseenPay`, which only announces real payments, makes spam free to ignore.
- **tUSD8 emits a three-topic event that isn't a Transfer.** `AuthorizationUsed(address indexed, bytes32 indexed)` has the same topic count and empty data; matching on topic count crashed the first fork run. The parser now matches the Transfer signature.
- **viem caches the block number.** A scan run right after a payment stopped one block short of it; the end-to-end test caught it. The scanner now reads the head uncached.
- **Vectors store addresses without `0x`.** The first conformance run failed two vectors on prefix alone; address comparison now normalizes.
- **Shanghai, not Cancun.** Aevum rejects Cancun opcodes, so contracts compile with `evm_version = "shanghai"`.

## What's real and what's pending: the honesty table

| Item | Status | Proof |
|---|---|---|
| ERC-8441 scheme 3 | Real | `packages/core/test/conformance.test.ts`, 31 checks against the ERC's vectors |
| Contracts | Real, deployed on testnet | `contracts/deployments/aevum-testnet.json`, `contracts/test/` |
| Pay / withdraw against live tUSD8 code | Real, on testnet and on a fork | `contracts/test/UnseenPay.fork.t.sol`, `apps/relayer/test/e2e.fork.test.ts` |
| Relayer API | Real | `apps/relayer/src/server.ts`, e2e test drives it over HTTP |
| ERC-8004 lookup and paying an agent by number | Real against Aevum's registry | agent #14, `contracts/deployments/demo-agent.json`; e2e `resolves a live ERC-8004 agent and reports whether it takes private payments` |
| Testnet deployment and transaction hashes | Real | [Live on Aevum testnet](#live-on-aevum-testnet), `contracts/deployments/live-run.json` |
| Web app | Real | `apps/web/`; driven end to end on testnet by `pnpm test:ui` |
| Hosted relayer and public site URL | Real, on Vercel | [unseen-xi-five.vercel.app](https://unseen-xi-five.vercel.app), [/v1/health](https://unseen-xi-five.vercel.app/v1/health); `apps/web/e2e/last-run.json` is a run against it |
| Demo video | Real | [youtu.be/QtsdY-NC6QM](https://youtu.be/QtsdY-NC6QM) |
| ML-DSA spending | **Not built** | spending is ECDSA; see Limitations |
| Amount privacy | **Not built** | out of scope; see Roadmap |

## Attack → test

| The abuse | The test that answers it |
|---|---|
| Relayer swaps the one-time address | `test_pay_relayerCannotRedirectToAnotherAddress` |
| Relayer swaps the ciphertext or view tag | `test_pay_relayerCannotSwapTheAnnouncement` |
| Relayer changes the amount | `test_pay_relayerCannotChangeTheAmount` |
| Observer front-runs the payer's signature | `test_pay_cannotBeFrontRunAsABareTransfer` |
| Signature replayed | `test_pay_replayIsRejected` |
| Expired signature | `test_pay_expiredAuthorizationIsRejected` |
| Compromised relayer edits a withdrawal | `test_sweep_editedRecipientIsRejectedByTheToken` |
| Registry signature replayed or malleated | `test_registerKeysOnBehalf_rejectsReplay`, `test_registerKeysOnBehalf_rejectsHighS` |
| Someone registers a meta-address for you with a different payload | `test_registerKeysOnBehalf_rejectsASwappedMetaAddress` |
| Request sneaks in a private key | `the relayer never takes keys` suite |
| Hostile announcements | conformance V3-15 and V3-18 (skips, never errors) |

## Limitations

- **Payer and amount are public** unless the payer is itself a one-time address.
- **Spending is ECDSA.** The one-sign-and-empty rule means a public key exposed by a withdrawal guards nothing afterwards, but the signature itself is not post-quantum. ML-DSA spending would need account support on Aevum.
- **The registry entry is signed with the wallet's ECDSA key**, so a future quantum attacker could forge one for an unregistered wallet. Existing payments stay private.
- **The relayer sees IP addresses.** Run your own, or submit directly; the signed data works without it.
- **Timing and exact amounts can correlate** a payment with its withdrawal. `WARN_QUICK_EXIT` flags the first; nothing hides the second.
- **ERC-8441 is a draft.** Its combiner vectors are marked provisional; this implementation reproduces them independently.
- **Not audited.**

## Security

Threat model, trust table and what is deliberately not protected: [docs/SECURITY.md](docs/SECURITY.md). Report vulnerabilities through a private GitHub security advisory.

## Who pays for this

- **Merchants and agent operators** pay a monthly fee for a hosted relayer with their own limits and an accounting export, so customers never need gas.
- **Accountants and auditors** pay per verified disclosure report, which is cheaper than reconciling private payments by hand.
- **Wallets** integrate the open library free; the registry and announcer are public goods on Aevum.

The contracts take no fee, by design: a fee switch is an owner key, and an owner key is a target.

## Roadmap

| Stage | Ships | Done when |
|---|---|---|
| Now | contracts on testnet, core, relayer, web app live on Vercel, demo video | 95 tests green in CI; 15 testnet transactions listed above; the full flow passes in the browser on the live site |
| Next | hosted relayer and a public URL for the site | a stranger pays agent #N from the web app and the explorer shows only the one-time address |
| Mainnet (QDay, February) | audited contracts, relayer with per-merchant keys and quotas | first merchant receives payments through it |
| Later | ML-DSA spending once Aevum accounts support it; amount privacy through a confidential-token standard | the signature on a withdrawal is post-quantum |

## Tech stack

Solidity 0.8.28 (Shanghai) · Foundry · TypeScript on Node 24 (native type stripping) · viem · React 19 + Vite + Tailwind v4 (shadcn base-ui components) · zustand · Playwright · `@noble/post-quantum` (ML-KEM-768) · `@noble/curves` (secp256k1) · `@noble/hashes` · Vitest · GitHub Actions. Third-party licenses: [NOTICE.md](NOTICE.md).

## Project layout

```
contracts/
  src/ERC5564Announcer.sol        announcement log (ERC-5564)
  src/ERC6538Registry.sol         meta-address registry (ERC-6538)
  src/UnseenPay.sol               pay + announce, commitment-bound
  src/interfaces/IERC3009.sol
  script/Deploy.s.sol             deploys all three, writes deployments/aevum-testnet.json
  deployments/                    live addresses + live-run.json (every testnet tx hash)
  test/UnseenPay.t.sol            11 tests
  test/ERC6538Registry.t.sol      9 tests (registry + announcer)
  test/UnseenPay.fork.t.sol       2 tests against live tUSD8
  test/mocks/MockTUSD8.sol        revert strings match the live token
packages/core/
  src/erc8441.ts  keys.ts  leakguard.ts  authorization.ts  disclosure.ts  chain.ts  scan.ts
  test/conformance.test.ts        31 tests, ERC-8441 vectors in test/vectors/
  test/product.test.ts            22 tests
  bench/scan.bench.ts
apps/relayer/
  scripts/live-run.ts             full flow on live testnet through the relayer
  src/config.ts  validate.ts  sender.ts  server.ts  main.ts
  test/validate.test.ts           16 tests
  test/e2e.fork.test.ts           2 tests, full product on an Aevum fork
bench/results/                    measured gas and scan numbers
apps/web/
  src/lib/store.ts                every chain read and relayer call; keys live in memory only
  src/lib/wallet.ts               EIP-6963 wallets, adds and switches to Aevum
  src/pages/                      receive, pay, disclose, verify
  e2e/flow.mjs                    the whole product through the UI on live testnet
site/                             landing page (built by scripts/site/reskin.py) + app in site/dashboard
scripts/site/                     reskin.py (landing words and art), serve.mjs (one origin + /v1 proxy)
docs/                             ARCHITECTURE, API, SECURITY, EVIDENCE
```

## Configuration

Relayer (`apps/relayer/.env.example`):

| Variable | Required | Default |
|---|---|---|
| `RELAYER_PRIVATE_KEY` | yes | — (fund with tQDAY only) |
| `AEVUM_RPC_URL` | no | `https://rpc-test.qday.info` |
| `ANNOUNCER_ADDRESS`, `REGISTRY_ADDRESS`, `UNSEEN_PAY_ADDRESS` | no | read from `contracts/deployments/aevum-testnet.json` |
| `TOKEN_ADDRESS` | no | tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` |
| `IDENTITY_ADDRESS` | no | `0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b` |
| `MAX_PAYMENT_UNITS` | no | `1000000000` (1,000 tUSD8) |
| `RATE_LIMIT_PER_MINUTE` | no | `30` |
| `CORS_ORIGINS` | no | `http://localhost:3000` |

Contracts (`contracts/.env.example`): `AEVUM_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, optional `TOKEN_ADDRESS`.

## Full command reference

```bash
pnpm install
pnpm test                 # contracts (fork tests skip without AEVUM_RPC_URL) + core + relayer
pnpm test:fork            # live-tUSD8 fork tests + end to end through the relayer
pnpm typecheck
pnpm bench                # scan speed, writes bench/results/scan.json
pnpm deploy:contracts     # needs AEVUM_RPC_URL and DEPLOYER_PRIVATE_KEY
pnpm relayer              # needs apps/relayer/.env
```

## How I'd deploy it

1. Get tQDAY from the faucet (`/faucet` in QDay's Discord or https://faucet.qday.info) for a deployer wallet and a relayer wallet.
2. `pnpm deploy:contracts` and commit `contracts/deployments/aevum-testnet.json`.
3. Create a Vercel project from the repo and add `RELAYER_PRIVATE_KEY` as a **sensitive** environment variable. `vercel.json` runs `scripts/vercel/build.mjs`, which builds the landing page and the app as static files and bundles the relayer into one Node function at `/v1/*`. Every push to `main` then deploys itself; `pnpm deploy:vercel` deploys from your machine.
4. Keep the relayer wallet topped up with tQDAY; `/v1/health` reports its balance and the Overview page shows how many payments it still covers.

The relayer also runs as a plain Node server anywhere (`pnpm relayer`, with `CORS_ORIGINS` pointed at the web app).

## Results and supporting records

| Record | File |
|---|---|
| Measured gas (`pay` 155,132 · withdrawal 98,214 · registration 996,446; ± a few dozen gas per run, since calldata cost depends on the random ciphertext's zero bytes) | `bench/results/fork-e2e.json` |
| Scan speed (1.54 ms per announcement) | `bench/results/scan.json` |
| Every platform fact, figure and source | [docs/EVIDENCE.md](docs/EVIDENCE.md) |
| Third-party code and licenses | [NOTICE.md](NOTICE.md) |

## Tests

**95 passing.**

| Suite | Runner | Tests |
|---|---|---|
| `contracts/test/UnseenPay.t.sol` | forge | 11 |
| `contracts/test/ERC6538Registry.t.sol` (registry + announcer) | forge | 9 |
| `contracts/test/UnseenPay.fork.t.sol` (live tUSD8) | forge | 2 |
| `packages/core/test/conformance.test.ts` (ERC-8441 vectors) | vitest | 31 |
| `packages/core/test/product.test.ts` | vitest | 22 |
| `apps/relayer/test/validate.test.ts` | vitest | 17 |
| `apps/relayer/test/e2e.fork.test.ts` (Aevum fork, HTTP) | vitest | 3 |
| **Total** | | **95** |

Plus one browser run of the whole product: `apps/web/e2e/flow.mjs` drives the real app with an injected wallet through ten steps on live testnet (`pnpm test:ui`).

The fork suites need `AEVUM_RPC_URL`; without it they report as skipped. The `the relayer never takes keys` suite is table-driven: each forbidden field name is its own test.

## License

MIT, see [LICENSE](LICENSE). ERC-8441 test vectors are the standard's own (CC0).
