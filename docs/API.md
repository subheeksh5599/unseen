# Relayer HTTP API

Base URL: `https://unseen-xi-five.vercel.app` (the Vercel function in `apps/relayer/src/vercel.ts`), or wherever you run `apps/relayer` (default `http://localhost:8787`). JSON in, JSON out. Integers that can exceed 2^53 (amounts, timestamps) travel as decimal strings.

The relayer never accepts keys. Any body with a field named like `privateKey`, `seed`, `mnemonic`, `trackingKey`, `spendingKey` or `stealthKey`, at any depth, is refused with `400 KEY_MATERIAL_REFUSED` before anything else happens.

Every request is fully validated (shape, lengths, signature recovery, payment commitment) and then simulated before the relayer spends gas. A request that would fail on chain fails here, for free.

Errors always look like:

```json
{ "error": { "code": "SIGNATURE_MISMATCH", "message": "The signature does not match this payment. ..." } }
```

## `GET /v1/health`

```json
{ "ok": true, "chainId": 44005, "block": "5273236", "relayer": "0x…", "gasBalanceWei": "…" }
```

## `GET /v1/config`

Contract addresses and limits for the web app: `chainId`, `rpcUrl`, `explorer`, `token`, `announcer`, `registry`, `unseenPay`, `identity`, `fromBlock`, `maxPayment`, `relayer`.

## `GET /v1/agents/:agentId`

Resolves an ERC-8004 agent on Aevum's identity registry (`0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b`) to its wallet and card, and reports whether that wallet has registered a valid Unseen payment address.

```json
{
  "agentId": "1",
  "owner": "0xb0b3Fc13a4c02e6805De79796090cadDD12D3822",
  "wallet": "0xb0b3Fc13a4c02e6805De79796090cadDD12D3822",
  "name": "…from the agent card…",
  "walletExplorer": "https://explorer-test.qday.info/address/0xb0b3…",
  "acceptsPrivatePayments": false,
  "metaAddress": null
}
```

`404 NO_SUCH_AGENT` when the id does not exist.

## `POST /v1/register`

Registers a scheme-3 meta-address for a wallet; the relayer pays the gas.

```json
{
  "registrant": "0x…",
  "metaAddress": "0x…1250 bytes…",
  "signature": "0x…EIP-712 signature…"
}
```

The signature is over ERC-6538's `Erc6538RegistryEntry(uint256 schemeId, bytes stealthMetaAddress, uint256 nonce)` with domain `{ name: "ERC6538Registry", version: "1.0", chainId: 44005, verifyingContract: <registry> }`, `schemeId = 3` and the registrant's current `nonceOf`.

Signing with viem:

```ts
const signature = await wallet.signTypedData({
  domain: { name: "ERC6538Registry", version: "1.0", chainId: 44005, verifyingContract: registry },
  types: { Erc6538RegistryEntry: [
    { name: "schemeId", type: "uint256" },
    { name: "stealthMetaAddress", type: "bytes" },
    { name: "nonce", type: "uint256" },
  ] },
  primaryType: "Erc6538RegistryEntry",
  message: { schemeId: 3n, stealthMetaAddress: meta, nonce },
});
```

Rejections: `BAD_META` (fails ERC-8441 decode: wrong length, a point off the curve, or an `ek` failing the FIPS 203 modulus check), `SIGNATURE_MISMATCH`.

## `POST /v1/pay`

Submits a private payment.

```json
{
  "from": "0xPayer",
  "value": "12500000",
  "validAfter": "0",
  "validBefore": "1796976000",
  "stealthAddress": "0xOneTime",
  "ephemeralPubKey": "0x…1121 bytes: epk (33) || ML-KEM-768 ciphertext (1088)…",
  "metadata": "0x7c",
  "signature": "0x…65 bytes…"
}
```

Building it with `@unseen/core`:

```ts
import { generateStealthAddress, paymentCommitment, signAuthorization, hexToBytes, bytesToHex } from "@unseen/core";

const p = generateStealthAddress(hexToBytes(recipientMeta));
const nonce = paymentCommitment(p.stealthAddress, p.ephemeralPubKey, p.metadata);
const auth = { from: payer, to: unseenPay, value: 12_500_000n, validAfter: 0n, validBefore, nonce };
// in a browser wallet: walletClient.signTypedData(typedData("ReceiveWithAuthorization", auth))
```

Response:

```json
{ "txHash": "0x…", "status": "success", "blockNumber": "…", "gasUsed": "155132", "explorer": "https://explorer-test.qday.info/tx/0x…" }
```

`status` is `pending` if no receipt arrived within `RECEIPT_TIMEOUT_MS`; the hash is still valid.

Rejections: `SIGNATURE_MISMATCH` (anything differs from what was signed, including a swapped one-time address), `EXPIRED`, `NOT_YET_VALID`, `WINDOW_TOO_LONG` (over 7 days), `OVER_LIMIT`, `ZERO_AMOUNT`, `ALREADY_USED` (409), `INSUFFICIENT_FUNDS` (422), `BAD_FIELD`.

## `POST /v1/sweep`

Submits a withdrawal signed by a one-time key.

```json
{
  "from": "0xOneTime",
  "to": "0xDestination",
  "value": "12500000",
  "validAfter": "0",
  "validBefore": "1796976000",
  "nonce": "0x…32 random bytes…",
  "signature": "0x…"
}
```

`value` must equal the one-time address's whole balance (`422 PARTIAL_SWEEP` otherwise). The leak guard runs in the client before signing; the relayer does not know which addresses belong to whom, so it cannot run it.

## Limits

| Variable | Default | Effect |
|---|---|---|
| `MAX_PAYMENT_UNITS` | `1000000000` (1,000 tUSD8) | largest single `/v1/pay` |
| `RATE_LIMIT_PER_MINUTE` | `30` | POSTs per client IP per minute (`429 RATE_LIMITED`) |
| `RECEIPT_TIMEOUT_MS` | `90000` | how long a request waits for its receipt |
| request body | 16 KiB | `413 TOO_LARGE` |

## Without the relayer

The relayer is a convenience, not a gatekeeper. Every signed payload can be submitted by anyone with tQDAY:

```bash
cast send $UNSEEN_PAY "pay(address,uint256,uint256,uint256,address,bytes,bytes,uint8,bytes32,bytes32)" \
  $FROM $VALUE 0 $VALID_BEFORE $ONE_TIME $EPK_CT $VIEW_TAG $V $R $S --legacy --rpc-url $AEVUM_RPC_URL
```
