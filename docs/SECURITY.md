# Security

## Who controls what

| Party | Can | Cannot |
|---|---|---|
| Payer | choose the amount, the recipient and the validity window; cancel an unused signature with tUSD8's `cancelAuthorization` | learn where the recipient later moves the money |
| Recipient | find, spend and disclose its own payments | spend a payment without its spending key, even with the tracking key |
| Holder of the tracking key (a scanner the recipient trusts) | see every payment to that recipient | spend anything |
| Accountant holding a disclosure file | verify the listed payments and follow those addresses forward | see any payment not in the file |
| Relayer operator | refuse or delay a submission; spend its own tQDAY on gas | change a recipient, amount or announcement (tUSD8 rejects the signature); spend user funds; see keys (requests containing key fields are refused with `KEY_MATERIAL_REFUSED`) |
| Contract deployer | nothing after deployment | upgrade, pause, take fees or move funds: no owner role exists |
| Anyone on chain | see payer, amount and the one-time address of every payment | link a one-time address to its recipient without breaking both ML-KEM-768 and ECDH |

## Threat model

| Threat | What happens | Where it is handled | Test |
|---|---|---|---|
| Relayer swaps the one-time address | the commitment nonce changes, tUSD8 rejects the signature | `UnseenPay.pay`, relayer `parsePay` | `test_pay_relayerCannotRedirectToAnotherAddress`, `rejects a swapped one-time address before spending gas` |
| Relayer swaps the announcement bytes | same | same | `test_pay_relayerCannotSwapTheAnnouncement` |
| Relayer changes the amount | the signed `value` no longer matches | tUSD8 | `test_pay_relayerCannotChangeTheAmount` |
| Mempool observer submits the payer's signature as a bare transfer | only `to` (UnseenPay) may execute a receive-authorization | tUSD8 | `test_pay_cannotBeFrontRunAsABareTransfer`, fork test on live tUSD8 |
| Compromised relayer edits a withdrawal recipient | invalid signature | tUSD8 | `test_sweep_editedRecipientIsRejectedByTheToken`, e2e step 5a against the forked live token |
| Replay of any signature | EIP-3009 nonces are single-use | tUSD8 | `test_pay_replayIsRejected` |
| Double click / retried request | in-flight map returns the first submission; `authorizationState` checked first | `Sender.once` | e2e `double submit never pays twice` |
| Spam announcements slow scanners | scanners filter on `caller = UnseenPay`, which only announces real payments | `fetchAnnouncements` | e2e scan finds exactly one payment |
| Malformed or hostile announcement (bad point, wrong length) | skipped, never an error | `scanAnnouncement` | conformance V3-15, V3-18 |
| Invalid meta-address registered for someone | rejected before announcing (point and FIPS 203 modulus checks) | `decodeMeta`, relayer `parseRegister` | V3-03, V3-11, V3-12, V3-19 |
| Registry signature replay or malleability | per-registrant nonce, low-s rule | `ERC6538Registry` | `test_registerKeysOnBehalf_rejectsReplay`, `..._rejectsHighS` |
| User links their own payments by withdrawing carelessly | refused with a plain-language reason | `checkSweep` | leak guard suite |
| Harvest-now, decrypt-later on announcements | needs ML-KEM-768 **and** ECDH broken | ERC-8441 hybrid combiner | conformance V3-05 to V3-07 |
| A user's key-derivation signature is phished | the attacker can rebuild all keys | the message says so in plain words and names the app | `the message warns what the signature controls` |

## Things that are not protected

- **Payer and amount are public.** Unseen hides who was paid, not who paid or how much. When the payer is also an Unseen one-time address, the payer is hidden too.
- **Network metadata.** The relayer sees the IP address a request came from. Run your own relayer or use a network-level privacy tool if that matters.
- **Timing and amount correlation.** A full sweep moves the exact amount that arrived. `WARN_QUICK_EXIT` flags fast exits; it cannot hide amounts.
- **Disclosed payments are followable.** An accountant can trace the disclosed one-time addresses forward to where they were withdrawn.
- **`ss` plus a one-time private key reveals the spending key.** `stealth_sk - H(ss) = spending_sk`. Unseen never exports one-time private keys; a user who exports one manually and also discloses that payment's `ss` exposes everything.
- **The relayer is a liveness dependency, not a trust dependency.** If it is down, anyone can submit the same signed data directly to UnseenPay or tUSD8 with their own gas.
- **The hosted relayer's rate limit is per instance.** On Vercel each function instance counts requests in its own memory, and a cold start resets the count. Abuse costs the relayer's tQDAY, never a user's funds, because every transaction it can send is already signed by the user. A shared store (Redis or similar) would make the limit global.
- **Parallel relayer instances race for nonces.** Several Vercel instances share one signer. A send that loses the race takes the next free nonce and retries (up to four times); a lost race can't send a user's authorization twice, because tUSD8 marks each authorization nonce used.
- **Not audited.** This is testnet software written during a build window.

## Reporting

Open a private security advisory on the GitHub repository. Please don't file public issues for vulnerabilities.
