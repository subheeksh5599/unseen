# Evidence

Every figure in the README, with where it came from and how to re-read it.

## Platform facts (read from Aevum testnet)

| Fact | Value | How it was read |
|---|---|---|
| Chain id | 44005 (`0xabe5`) | `eth_chainId` on `https://rpc-test.qday.info` |
| tUSD8 address | `0x456569838f1d43009A91ebA4263147Afd7233483` | QDay starter kit |
| tUSD8 EIP-712 domain | name `tUSD8`, version `2`, decimals 6 | `cast call … "name()(string)"`, `version()`, `decimals()` |
| tUSD8 `DOMAIN_SEPARATOR` | `0x7838e6c46f8f9874236c9747d9896552a03d22c7c3e701b198879de2cb658022` | read on chain, and recomputed from the domain above (test: `the domain hashes to the separator read from the live contract`) |
| tUSD8 supports `receiveWithAuthorization` | yes; non-payee caller reverts `FiatTokenV2: caller must be the payee` | `cast call` against the live contract; fork test `test_fork_payAndSweepWithRealTUSD8` |
| tUSD8 bad signature | reverts `FiatTokenV2: invalid signature` | same |
| ERC-8004 identity registry | `0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b`, `name()` = `AgentIdentity`, `getAgentWallet(1)` and `ownerOf(1)` answer | `cast call` |
| ERC-5564 announcer at its usual singleton address `0x55649E01B5Df198D18D95b5cc5051630cfD45564` | **no code** on Aevum | `eth_getCode` returned `0x` |
| ERC-6538 registry at its usual singleton address `0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538` | **no code** on Aevum | `eth_getCode` returned `0x` |
| EVM rule set | Shanghai (Cancun opcodes give `invalid opcode`), legacy transactions | QDay starter kit; our contracts compile with `evm_version = "shanghai"` |
| Gas price | 1 gwei | `eth_gasPrice` |
| Block gas limit | 30,000,000 (`0x1c9c380`) | `eth_getBlockByNumber` |

## Our measurements

| Figure | Value | Source |
|---|---|---|
| `UnseenPay.pay` gas | 155,132 (± a few dozen per run: calldata cost depends on the random ciphertext's zero bytes) | `bench/results/fork-e2e.json` (anvil fork of Aevum, live tUSD8 bytecode) |
| withdrawal (`transferWithAuthorization`) gas | 98,214 | same |
| `registerKeysOnBehalf` gas (1,250-byte entry) | 996,446 | same |
| deploy all three contracts | 1,978,787 gas (simulated) | `forge script script/Deploy.s.sol --fork-url …` |
| scan cost | 1.54 ms per announcement (1,000 announcements, Apple M5, Node 26) | `bench/results/scan.json`, `pnpm bench` |
| sender cost | 2.1 ms per payment (ML-KEM encapsulation + ECDH + hashing) | same |
| view-tag filtering | 987 of 990 non-matching announcements skipped at the tag (expected 1/256 false pass) | same |
| announcement size | 1,121 B `ephemeralPubKey` + 1 B view tag | ERC-8441 wire shape, conformance V3-08 |
| tests | 95 passing: 22 contract (20 unit + 2 live-token fork), 53 core (31 ERC-8441 conformance + 22 product), 20 relayer (17 unit + 3 end-to-end on a fork) | `forge test --json`, `vitest --reporter=json` |
| two relayer instances, one signer | 4 concurrent withdrawals split across two instances all land, 4 distinct transactions | fork test `two relayer instances sharing one key both land their transactions` |

## Live runs on Aevum testnet

| Run | Record | Transactions |
|---|---|---|
| Relayer script: register ×2, pay, rogue redirect (reverts), withdraw, pay, pay onward | `contracts/deployments/live-run.json` | listed in the README under "Live on Aevum testnet" |
| Pay an agent by number: mint ERC-8004 agent #14, register its payment address, pay it, agent scans | `contracts/deployments/demo-agent.json` | mint `0xc176101d4cbe642786515958dfc668f625ce10c2f7051cdbc4d8222906e0bc08`, register `0xa33ce6afcfab0476745858f4c89a9b630272623db4a1f11bc5a04812a569b761`, pay `0x562dae06b7d14b9b243bf55f19495b694ef3b5b1f388d4e69f8bd70b46c6cdc3` |
| Real web app on the production deployment (`https://unseen-xi-five.vercel.app/dashboard/`), 10 steps through the UI | `apps/web/e2e/last-run.json` | pay `0x6dce2251f5d42ff78120b96753934b62b34d2739d47961e1a04b0b2e339aedf6`, withdraw `0x1d05d1f7e93477f0e71f842c729423453c040ca98a1694242ff8cbdcebc291c8`; disclosure verified 7/7 |

## The withdrawal-linking study

"Anonymity analysis" of the largest stealth-address deployment on Ethereum, arXiv:2308.01703 (2023), https://arxiv.org/abs/2308.01703.

- Section 5 defines the four linking heuristics that `leakguard.ts` turns into rules: registrant address reuse (5.1), sender-receiver interaction (5.2), many stealth addresses withdrawing to one address (5.3), and unique gas-price fingerprints (5.4).
- Linked share of payments reported: 48.5% on Ethereum, 25.8% on Polygon, 65.7% on Arbitrum, 52.6% on Optimism.

## The standard

ERC-8441, https://eips.ethereum.org/EIPS/eip-8441 (draft). The conformance vectors in `packages/core/test/vectors/` are the ERC's own `section-1.json` and `section-2.json`, unmodified. `conformance.test.ts` checks every non-provisional vector plus the provisional combiner vectors V3-05 to V3-07, which this implementation reproduces independently.
