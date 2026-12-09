// Submits transactions for users. One signer, one queue: Aevum transactions are sent strictly
// in order so nonces never collide inside one process. On Vercel several instances can share
// the signer, so a send that loses a nonce race takes the next free nonce and tries again; every call is simulated first so a bad request costs no
// gas, and receipts are awaited with a timeout so a slow block never hangs a request.

import {
  BaseError,
  ContractFunctionRevertedError,
  createWalletClient,
  http,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { aevumTestnet, makeClient, registryAbi, tokenAbi, unseenPayAbi } from "@unseen/core";
import type { RelayerConfig } from "./config.ts";
import { BadRequest, type PayRequest, type RegisterRequest, type SweepRequest } from "./validate.ts";

export interface Submitted {
  txHash: Hex;
  status: "success" | "reverted" | "pending";
  blockNumber?: string;
  gasUsed?: string;
}

/** Turn a token or contract revert into something a person can act on. */
export function plainRevert(err: unknown): BadRequest {
  const text = err instanceof BaseError ? err.shortMessage + " " + (err.details ?? "") : String(err);
  let reason = "";
  if (err instanceof BaseError) {
    const r = err.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    reason = r?.data?.errorName ?? r?.reason ?? "";
  }
  const all = `${reason} ${text}`;
  const map: [RegExp, string, string][] = [
    [/invalid signature/i, "SIGNATURE_REJECTED", "tUSD8 rejected the signature: something in the request differs from what was signed."],
    [/used or canceled|authorization is used/i, "ALREADY_USED", "This signature was already used or cancelled. Nothing was sent twice."],
    [/expired/i, "EXPIRED", "This signature expired before it reached the chain. Sign again."],
    [/not yet valid/i, "NOT_YET_VALID", "This signature is not valid yet."],
    [/exceeds balance|insufficient/i, "INSUFFICIENT_FUNDS", "Not enough tUSD8 in the paying address."],
    [/caller must be the payee/i, "WRONG_CALLER", "That authorization can only be used through UnseenPay."],
    [/BadEphemeralPubKeyLength|EmptyMetadata|ZeroStealthAddress/, "BAD_ANNOUNCEMENT", "The private payment data is malformed."],
    [/blacklist|paused/i, "TOKEN_BLOCKED", "The token refused this transfer."],
  ];
  for (const [re, code, msg] of map) if (re.test(all)) return new BadRequest(code, msg, 422);
  return new BadRequest("CHAIN_REJECTED", "The chain rejected this transaction: " + (reason || text).slice(0, 200), 422);
}

const MAX_NONCE_ATTEMPTS = 4;

/** True when the node refused a send only because another sender took that nonce first. */
export function isNonceClash(err: unknown): boolean {
  const text = err instanceof BaseError ? `${err.shortMessage} ${err.details ?? ""} ${err.message}` : String(err);
  return /nonce too low|nonce has already been used|already known|replacement transaction underpriced|nonce.*(lower|higher) than/i.test(text);
}

export class Sender {
  readonly account: PrivateKeyAccount;
  readonly pub: PublicClient;
  readonly wallet: WalletClient;
  private queue: Promise<unknown> = Promise.resolve();
  private inFlight = new Map<string, Promise<Submitted>>();

  private cfg: RelayerConfig;

  constructor(cfg: RelayerConfig) {
    this.cfg = cfg;
    this.account = privateKeyToAccount(cfg.relayerKey);
    this.pub = makeClient(cfg);
    this.wallet = createWalletClient({
      account: this.account,
      chain: { ...aevumTestnet, id: cfg.chainId, rpcUrls: { default: { http: [cfg.rpcUrl] } } },
      transport: http(cfg.rpcUrl, { retryCount: 2, timeout: 20_000 }),
    });
  }

  /** Run `fn` after every earlier submission has been handed to the node. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Same authorization twice (a double-click, a retry) returns the first submission. */
  private once(key: string, fn: () => Promise<Submitted>): Promise<Submitted> {
    const existing = this.inFlight.get(key);
    if (existing) return existing;
    const p = fn().finally(() => setTimeout(() => this.inFlight.delete(key), 60_000));
    this.inFlight.set(key, p);
    return p;
  }

  private async send(address: Address, abi: any, functionName: string, args: readonly unknown[]): Promise<Submitted> {
    let request: any;
    try {
      ({ request } = await this.pub.simulateContract({ account: this.account, address, abi, functionName, args }));
    } catch (e) {
      throw plainRevert(e);
    }
    const txHash = await this.serial(async () => {
      const gasPrice = await this.pub.getGasPrice();
      for (let attempt = 1; ; attempt++) {
        const nonce = await this.pub.getTransactionCount({ address: this.account.address, blockTag: "pending" });
        try {
          // Aevum: legacy (type 0) transactions.
          return await this.wallet.writeContract({ ...request, type: "legacy", gasPrice, nonce, chain: this.wallet.chain, account: this.account });
        } catch (e) {
          if (!isNonceClash(e) || attempt >= MAX_NONCE_ATTEMPTS) throw e;
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
    });
    try {
      const r = await this.pub.waitForTransactionReceipt({ hash: txHash, timeout: this.cfg.receiptTimeoutMs, pollingInterval: 1_000 });
      return { txHash, status: r.status, blockNumber: r.blockNumber.toString(), gasUsed: r.gasUsed.toString() };
    } catch {
      return { txHash, status: "pending" };
    }
  }

  async pay(req: PayRequest): Promise<Submitted> {
    const a = req.auth;
    return this.once(`pay:${a.from}:${a.nonce}`, async () => {
      const used = await this.pub.readContract({ address: this.cfg.token, abi: tokenAbi, functionName: "authorizationState", args: [a.from, a.nonce] });
      if (used) throw new BadRequest("ALREADY_USED", "This payment was already sent.", 409);
      const bal = await this.pub.readContract({ address: this.cfg.token, abi: tokenAbi, functionName: "balanceOf", args: [a.from] });
      if (bal < a.value) throw new BadRequest("INSUFFICIENT_FUNDS", "Not enough tUSD8 in the paying wallet.", 422);
      return this.send(this.cfg.unseenPay, unseenPayAbi, "pay", [
        a.from, a.value, a.validAfter, a.validBefore, req.stealthAddress, req.ephemeralPubKey, req.metadata, a.v, a.r, a.s,
      ]);
    });
  }

  async sweep(req: SweepRequest): Promise<Submitted> {
    const a = req.auth;
    return this.once(`sweep:${a.from}:${a.nonce}`, async () => {
      const bal = await this.pub.readContract({ address: this.cfg.token, abi: tokenAbi, functionName: "balanceOf", args: [a.from] });
      // The one-signature rule, enforced here as well as in the app.
      if (bal !== a.value) {
        throw new BadRequest(
          "PARTIAL_SWEEP",
          `A one-time address must be emptied in one go. It holds ${bal} units; the signature moves ${a.value}.`,
          422,
        );
      }
      return this.send(this.cfg.token, tokenAbi, "transferWithAuthorization", [
        a.from, a.to, a.value, a.validAfter, a.validBefore, a.nonce, a.v, a.r, a.s,
      ]);
    });
  }

  async register(req: RegisterRequest): Promise<Submitted> {
    return this.once(`reg:${req.registrant}:${req.signature}`, () =>
      this.send(this.cfg.registry, registryAbi, "registerKeysOnBehalf", [req.registrant, 3n, req.signature, req.metaAddress]),
    );
  }

  async status() {
    const [block, gas, chainId] = await Promise.all([
      this.pub.getBlockNumber(),
      this.pub.getBalance({ address: this.account.address }),
      this.pub.getChainId(),
    ]);
    return { chainId, block: block.toString(), relayer: this.account.address, gasBalanceWei: gas.toString() };
  }
}
