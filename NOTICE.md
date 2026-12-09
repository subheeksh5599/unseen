# Third-party notices

Unseen's own code is MIT (see `LICENSE`). It builds on the following.

## Standards implemented

| Standard | What Unseen uses | Status |
|---|---|---|
| ERC-8441 | Scheme 3: hybrid ML-KEM-768 + secp256k1 stealth addresses. `packages/core/src/erc8441.ts` implements it from the spec; the conformance vectors in `packages/core/test/vectors/` are copied unmodified from the ERC's assets directory (CC0, like all EIP/ERC content). | Draft |
| ERC-5564 | Announcement event and `announce()` interface (`contracts/src/ERC5564Announcer.sol`) | Final |
| ERC-6538 | Registry interface, EIP-712 type hash and domain (`contracts/src/ERC6538Registry.sol`, written for this project against the spec) | Final |
| EIP-3009 | `transferWithAuthorization` / `receiveWithAuthorization` on tUSD8 | Final |
| ERC-8004 | Agent identity lookup on Aevum's deployed registry | Draft |
| FIPS 203 | ML-KEM-768 | NIST standard |

## Libraries

| Package | Used for | License |
|---|---|---|
| `@noble/post-quantum` | ML-KEM-768 | MIT |
| `@noble/curves` | secp256k1 | MIT |
| `@noble/hashes` | SHA-256, SHA3-256, Keccak-256, HKDF | MIT |
| `viem` | EVM RPC, ABI, EIP-712 | MIT |
| `forge-std` (vendored in `contracts/lib/forge-std`) | Foundry tests and scripts | MIT OR Apache-2.0 |
| `vitest`, `typescript`, `@types/node` | tests and type checking (dev only) | MIT / Apache-2.0 |

## Interface

| Part | Source | License |
|---|---|---|
| `site/` landing layout, styles and illustrations | adapted from the author's own earlier landing; words and art lettering rewritten by `scripts/site/reskin.py` | MIT |
| `apps/web/src/kit/*` (widgets, charts, page header, segmented control, status badge) | same template, recoloured to one accent with chart glows removed | MIT |
| `apps/web/src/components/ui/*` | shadcn dashboard + landing template (shadcnstore), base-ui flavour; license kept in that folder | MIT |
| `apps/web/src/styles/shadcn-variants.css` | `shadcn` package `dist/tailwind.css` | MIT |
| `@base-ui/react`, `react`, `zustand`, `lucide-react`, `tailwindcss`, `class-variance-authority`, `clsx`, `tailwind-merge` | app runtime | MIT / ISC |
| Alibaba PuHuiTi 2.0 | interface and display face | Alibaba PuHuiTi free license |
| Geist Mono | figures and addresses | SIL OFL 1.1 (`apps/web/public/fonts/OFL.txt`) |
| `playwright` | UI end-to-end harness (dev only) | Apache-2.0 |

No code is copied from other projects. Where a design follows a public reference, the file says so in its header.
