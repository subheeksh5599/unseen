// The app's one store. Keys live here, in memory only: they are rebuilt from one wallet
// signature per visit and never written to storage or sent anywhere.

import { create } from "zustand";
import { getAddress, isAddress, type Address, type Hex, type PublicClient } from "viem";
import {
  AEVUM_IDENTITY_REGISTRY,
  TUSD8,
  announcementInTx,
  assertDeterministic,
  balanceOf,
  bytesToHex,
  checkSweep,
  computeStealthKey,
  decodeMeta,
  equalBytes,
  generateStealthAddress,
  hexToBytes,
  keyMessage,
  keysFromSignature,
  makeClient,
  metaAddressOf,
  paymentCommitment,
  paymentDetails,
  registryAbi,
  resolveAgent,
  scanForPayments,
  signAuthorization,
  sweepAuthorization,
  transfersFrom,
  typedData,
  verifyDisclosedPayment,
  type DisclosurePackage,
  type FoundPayment,
  type KeySet,
  type LeakContext,
  type LeakFinding,
  type UnseenConfig,
} from "@unseen/core";
import deployment from "../../../../contracts/deployments/aevum-testnet.json";
import { CHAIN_ID, discoverWallets, ensureAevum, walletClient, walletMessage, type WalletOption } from "./wallet";

// ------------------------------------------------------------------ config

const RPC_URL = "https://rpc-test.qday.info";
const EXPLORER = "https://explorer-test.qday.info";

export const cfg: UnseenConfig = {
  rpcUrl: RPC_URL,
  chainId: CHAIN_ID,
  token: getAddress(deployment.token),
  announcer: getAddress(deployment.announcer),
  registry: getAddress(deployment.registry),
  unseenPay: getAddress(deployment.unseenPay),
  identity: getAddress(deployment.identity ?? AEVUM_IDENTITY_REGISTRY),
  fromBlock: BigInt(deployment.startBlock),
  explorer: EXPLORER,
};

export const client: PublicClient = makeClient(cfg);
export const txUrl = (h: string) => `${EXPLORER}/tx/${h}`;
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`;

// ------------------------------------------------------------------ relayer

export class RelayerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface Submitted {
  txHash: Hex;
  status: "success" | "reverted" | "pending";
  gasUsed?: string;
  explorer: string;
}

async function relay<T = Submitted>(path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new RelayerError("RELAYER_DOWN", "The relayer is not reachable. Start it with `pnpm relayer` and try again.");
  }
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new RelayerError(json?.error?.code ?? `HTTP_${r.status}`, json?.error?.message ?? `The relayer answered ${r.status}.`);
  return json as T;
}

// ------------------------------------------------------------------ types

export type Target =
  | { kind: "agent"; agentId: string; name?: string; description?: string; wallet: Address; meta: Hex | null }
  | { kind: "wallet"; wallet: Address; meta: Hex | null };

export interface Row extends FoundPayment {
  balance: bigint;
  /** Where the one-time address was emptied to, if it was. */
  spentTo?: Address;
  spentTx?: Hex;
}

export type Busy = { label: string } | null;

interface State {
  // network
  block: bigint | null;
  relayerUp: boolean | null;
  // wallet
  wallets: WalletOption[];
  wallet: WalletOption | null;
  account: Address | null;
  tusd8: bigint | null;
  tqday: bigint | null;
  error: string | null;
  busy: Busy;
  // keys and inbox
  keys: KeySet | null;
  registration: "unknown" | "none" | "registered" | "other-keys";
  rows: Row[];
  scanned: { to: bigint; ms: number; announcements: number } | null;

  init(): void;
  dismissError(): void;
  connect(w: WalletOption): Promise<void>;
  disconnect(): void;
  refreshBalances(): Promise<void>;
  unlock(): Promise<void>;
  register(): Promise<Submitted | null>;
  scan(): Promise<void>;
  leakContext(): LeakContext;
  checkWithdraw(row: Row, to: string): LeakFinding[];
  withdraw(row: Row, to: Address): Promise<Submitted>;
  payOnward(row: Row, target: Target): Promise<Submitted>;
  resolve(input: string): Promise<Target>;
  pay(target: Target, amount: bigint): Promise<{ sent: Submitted; oneTime: Address }>;
}

const run = async <T,>(set: (p: Partial<State>) => void, label: string, fn: () => Promise<T>): Promise<T> => {
  set({ busy: { label }, error: null });
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof RelayerError ? e.message : walletMessage(e);
    set({ error: msg });
    throw e;
  } finally {
    set({ busy: null });
  }
};

export const useApp = create<State>((set, get) => ({
  block: null,
  relayerUp: null,
  wallets: [],
  wallet: null,
  account: null,
  tusd8: null,
  tqday: null,
  error: null,
  busy: null,
  keys: null,
  registration: "unknown",
  rows: [],
  scanned: null,

  init() {
    const tick = async () => {
      try {
        set({ block: await client.getBlockNumber({ cacheTime: 0 }) });
      } catch {
        /* keep the last height */
      }
    };
    tick();
    setInterval(tick, 6_000);
    fetch("/v1/health")
      .then((r) => set({ relayerUp: r.ok }))
      .catch(() => set({ relayerUp: false }));
    discoverWallets((w) => {
      set({ wallets: [...get().wallets.filter((x) => x.id !== w.id), w] });
      // Restore a wallet that is already connected, without a prompt.
      if (!get().account && localStorage.getItem("unseen.wallet") === w.id) {
        w.provider.request({ method: "eth_accounts" }).then((a: string[]) => {
          if (a?.[0]) get().connect(w).catch(() => undefined);
        });
      }
    });
  },

  dismissError: () => set({ error: null }),

  async connect(w) {
    await run(set, "Connecting your wallet", async () => {
      const [a] = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
      if (!a) throw new Error("The wallet returned no account.");
      await ensureAevum(w.provider);
      const account = getAddress(a);
      if (get().account && get().account !== account) set({ keys: null, rows: [], scanned: null, registration: "unknown" });
      set({ wallet: w, account });
      localStorage.setItem("unseen.wallet", w.id);
      w.provider.on?.("accountsChanged", (accs: string[]) => {
        const next = accs?.[0] ? getAddress(accs[0]) : null;
        if (next !== get().account) set({ account: next, keys: null, rows: [], scanned: null, registration: "unknown", tusd8: null, tqday: null });
        if (next) get().refreshBalances();
      });
      await get().refreshBalances();
      const meta = await metaAddressOf(client, cfg.registry, account);
      set({ registration: meta && meta !== "0x" ? "registered" : "none" });
    });
  },

  disconnect() {
    localStorage.removeItem("unseen.wallet");
    set({ wallet: null, account: null, keys: null, rows: [], scanned: null, registration: "unknown", tusd8: null, tqday: null });
  },

  async refreshBalances() {
    const a = get().account;
    if (!a) return;
    const [t, q] = await Promise.all([balanceOf(client, cfg.token, a), client.getBalance({ address: a })]);
    set({ tusd8: t, tqday: q });
  },

  async unlock() {
    const { wallet, account } = get();
    if (!wallet || !account) throw new Error("Connect a wallet first.");
    await run(set, "Waiting for your signature", async () => {
      const wc = walletClient(wallet.provider, account);
      const sig = await wc.signMessage({ account, message: keyMessage(CHAIN_ID) });
      const keys = keysFromSignature(sig);
      const onChain = await metaAddressOf(client, cfg.registry, account);
      if (onChain && onChain !== "0x") {
        set({ keys, registration: equalBytes(hexToBytes(onChain), keys.meta) ? "registered" : "other-keys" });
      } else {
        set({ keys, registration: "none" });
      }
    });
    if (get().registration === "registered") await get().scan();
  },

  async register() {
    const { wallet, account, keys } = get();
    if (!wallet || !account || !keys) throw new Error("Unlock first.");
    return run(set, "Registering your payment address", async () => {
      const wc = walletClient(wallet.provider, account);
      // A wallet that signs the same message differently each time could never rebuild the keys.
      set({ busy: { label: "Sign once more to confirm your wallet rebuilds the same keys" } });
      const again = await wc.signMessage({ account, message: keyMessage(CHAIN_ID) });
      assertDeterministic(bytesToHex(keysFromSignature(again).meta), bytesToHex(keys.meta));
      const nonce = await client.readContract({ address: cfg.registry, abi: registryAbi, functionName: "nonceOf", args: [account] });
      set({ busy: { label: "Sign the registration (no gas)" } });
      const signature = await wc.signTypedData({
        account,
        domain: { name: "ERC6538Registry", version: "1.0", chainId: CHAIN_ID, verifyingContract: cfg.registry },
        types: { Erc6538RegistryEntry: [{ name: "schemeId", type: "uint256" }, { name: "stealthMetaAddress", type: "bytes" }, { name: "nonce", type: "uint256" }] },
        primaryType: "Erc6538RegistryEntry",
        message: { schemeId: 3n, stealthMetaAddress: bytesToHex(keys.meta), nonce },
      });
      set({ busy: { label: "Relayer is submitting the registration" } });
      const sent = await relay("/v1/register", { registrant: account, metaAddress: bytesToHex(keys.meta), signature });
      if (sent.status === "success") set({ registration: "registered" });
      return sent;
    });
  },

  async scan() {
    const { keys } = get();
    if (!keys) return;
    await run(set, "Looking for your payments", async () => {
      const t0 = performance.now();
      const { payments, stats, scannedTo } = await scanForPayments(client, cfg, keys.tracking, keys.meta);
      const addrs = payments.map((p) => p.stealthAddress);
      const outs = await transfersFrom(client, cfg.token, addrs, cfg.fromBlock, scannedTo);
      const rows: Row[] = await Promise.all(
        payments.map(async (p) => {
          const out = outs.find((o) => o.from.toLowerCase() === p.stealthAddress.toLowerCase());
          return { ...p, balance: await balanceOf(client, cfg.token, p.stealthAddress), spentTo: out?.to, spentTx: out?.txHash };
        }),
      );
      rows.sort((a, b) => Number(b.blockNumber - a.blockNumber));
      set({ rows, scanned: { to: scannedTo, ms: Math.round(performance.now() - t0), announcements: stats.announcements } });
    });
  },

  leakContext() {
    const { rows, account } = get();
    const destinationsUsed: Record<string, Address[]> = {};
    for (const r of rows) if (r.spentTo) (destinationsUsed[r.spentTo.toLowerCase()] ??= []).push(r.stealthAddress);
    return {
      registrant: account ?? "0x0000000000000000000000000000000000000000",
      publicWallets: account ? [account] : [],
      payersByStealth: Object.fromEntries(rows.map((r) => [r.stealthAddress, r.payer ? [r.payer] : []])),
      destinationsUsed,
      spent: rows.filter((r) => r.spentTo).map((r) => r.stealthAddress),
    };
  },

  checkWithdraw(row, to) {
    if (!isAddress(to, { strict: false })) return [];
    return checkSweep(
      { from: row.stealthAddress, to, amount: row.balance, balance: row.balance, now: Math.floor(Date.now() / 1000) },
      { ...get().leakContext(), destinationsUsed: Object.fromEntries(Object.entries(get().leakContext().destinationsUsed)), receivedAt: row.timestamp },
    );
  },

  async withdraw(row, to) {
    const { keys } = get();
    if (!keys) throw new Error("Unlock first.");
    if (get().checkWithdraw(row, to).some((f) => f.severity === "refuse")) throw new Error("This withdrawal is refused.");
    return run(set, "Relayer is submitting your withdrawal", async () => {
      const sk = bytesToHex(computeStealthKey(keys.master, hexToBytes(row.ss), row.stealthAddress));
      const now = Number((await client.getBlock()).timestamp);
      const a = await signAuthorization(sk, "TransferWithAuthorization", sweepAuthorization(row.stealthAddress, to, row.balance, now, 1800));
      const sent = await relay("/v1/sweep", {
        from: a.from, to: a.to, value: a.value.toString(), validAfter: "0", validBefore: a.validBefore.toString(), nonce: a.nonce, signature: a.signature,
      });
      await get().scan();
      return sent;
    });
  },

  async payOnward(row, target) {
    const { keys } = get();
    if (!keys) throw new Error("Unlock first.");
    if (!target.meta) throw new Error("That recipient has not set up private payments.");
    return run(set, "Relayer is submitting the private payment", async () => {
      const sk = bytesToHex(computeStealthKey(keys.master, hexToBytes(row.ss), row.stealthAddress));
      const p = generateStealthAddress(hexToBytes(target.meta!));
      const now = Number((await client.getBlock()).timestamp);
      const nonce = paymentCommitment(p.stealthAddress, p.ephemeralPubKey, p.metadata);
      const a = await signAuthorization(sk, "ReceiveWithAuthorization", {
        from: row.stealthAddress, to: cfg.unseenPay, value: row.balance, validAfter: 0n, validBefore: BigInt(now + 1800), nonce,
      });
      const sent = await relay("/v1/pay", {
        from: row.stealthAddress, value: row.balance.toString(), validAfter: "0", validBefore: String(now + 1800),
        stealthAddress: p.stealthAddress, ephemeralPubKey: bytesToHex(p.ephemeralPubKey), metadata: bytesToHex(p.metadata), signature: a.signature,
      });
      await get().scan();
      return sent;
    });
  },

  async resolve(input) {
    const s = input.trim().replace(/^agent\s*/i, "").replace(/^#/, "");
    if (/^\d{1,20}$/.test(s)) {
      let p;
      try {
        p = await resolveAgent(client, cfg.identity, BigInt(s));
      } catch {
        throw new Error(`There is no agent #${s} on Aevum testnet.`);
      }
      const meta = await metaAddressOf(client, cfg.registry, p.wallet);
      return { kind: "agent", agentId: s, name: p.name, description: p.description, wallet: p.wallet, meta: usableMeta(meta) };
    }
    if (isAddress(s, { strict: false })) {
      const wallet = getAddress(s);
      return { kind: "wallet", wallet, meta: usableMeta(await metaAddressOf(client, cfg.registry, wallet)) };
    }
    throw new Error("Enter an agent number like 12, or a wallet address starting with 0x.");
  },

  async pay(target, amount) {
    const { wallet, account } = get();
    if (!wallet || !account) throw new Error("Connect a wallet first.");
    if (!target.meta) throw new Error("This recipient has not set up private payments yet.");
    return run(set, "Waiting for your signature", async () => {
      const p = generateStealthAddress(hexToBytes(target.meta!));
      const now = Number((await client.getBlock()).timestamp);
      const auth = {
        from: account, to: cfg.unseenPay, value: amount, validAfter: 0n, validBefore: BigInt(now + 1800),
        nonce: paymentCommitment(p.stealthAddress, p.ephemeralPubKey, p.metadata),
      };
      const signature = await walletClient(wallet.provider, account).signTypedData({ account, ...typedData("ReceiveWithAuthorization", auth) } as any);
      set({ busy: { label: "Relayer is submitting your payment" } });
      const sent = await relay("/v1/pay", {
        from: account, value: amount.toString(), validAfter: "0", validBefore: auth.validBefore.toString(),
        stealthAddress: p.stealthAddress, ephemeralPubKey: bytesToHex(p.ephemeralPubKey), metadata: bytesToHex(p.metadata), signature,
      });
      await get().refreshBalances();
      return { sent, oneTime: p.stealthAddress };
    });
  },
}));

function usableMeta(meta: Hex): Hex | null {
  if (!meta || meta === "0x") return null;
  try {
    decodeMeta(hexToBytes(meta));
    return meta;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ disclosure check (public data only)

export type CheckedPayment = DisclosurePackage["payments"][number] & {
  ok: boolean;
  reason?: string;
  amount?: bigint;
  timestamp?: number;
};

const REASONS: Record<string, string> = {
  NO_ANNOUNCEMENT: "No Unseen announcement for this address in that transaction",
  WRONG_SCHEME: "Announced under a different scheme",
  ADDRESS_MISMATCH: "The announcement names a different address",
  VIEW_TAG: "The secret does not match the announcement",
  NOT_THIS_RECIPIENT: "This payment does not belong to this recipient",
  BAD_SECRET: "The secret is malformed",
  MALFORMED: "The announcement is malformed",
};

export async function checkDisclosure(d: DisclosurePackage): Promise<{ registryMatches: boolean; payments: CheckedPayment[] }> {
  if (d.chainId !== CHAIN_ID) throw new Error(`This file is for chain ${d.chainId}, not Aevum testnet.`);
  // The spending key in the file must be the one the registrant published, or the file could
  // claim anyone's payments for a key the recipient never registered.
  const onChain = await metaAddressOf(client, cfg.registry, d.recipient.registrant);
  const registryMatches = !!onChain && onChain !== "0x" && onChain.slice(0, 68).toLowerCase() === d.recipient.spendingPk.toLowerCase();
  const payments = await Promise.all(
    d.payments.map(async (p): Promise<CheckedPayment> => {
      try {
        const ann = await announcementInTx(client, cfg, p.txHash, p.stealthAddress);
        const r = verifyDisclosedPayment(d.recipient.spendingPk, p, ann);
        if (!r.ok) return { ...p, ok: false, reason: REASONS[r.reason] ?? r.reason };
        const det = await paymentDetails(client, cfg, p.txHash, p.stealthAddress);
        return { ...p, ok: true, amount: det.amount, timestamp: det.timestamp };
      } catch {
        return { ...p, ok: false, reason: "That transaction was not found on Aevum testnet" };
      }
    }),
  );
  return { registryMatches, payments };
}

export const TOKEN = TUSD8;
