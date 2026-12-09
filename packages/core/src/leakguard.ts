// The leak guard: refuse withdrawals that undo the privacy.
//
// A 2023 anonymity study of the largest stealth-address deployment on Ethereum
// (arXiv:2308.01703) linked 48.5% of its payments there with four heuristics,
// all caused by how people withdrew, not by the cryptography. Each heuristic is a rule here:
//
//   5.1 registrant address reuse   -> REFUSE_REGISTRANT
//   5.2 paying back the sender     -> REFUSE_SENDER_ROUNDTRIP
//   5.3 many stealth -> one wallet -> REFUSE_COLLECTOR
//   5.4 unique gas-price habits    -> impossible by design: a stealth address never sends its
//                                     own transaction. It signs an EIP-3009 authorization and a
//                                     relayer submits it, so there is no fee setting to fingerprint.
//
// Two further rules keep the one-time-key property:
//   REFUSE_PARTIAL_SWEEP  a stealth key signs once, and that signature moves everything.
//   REFUSE_ALREADY_SPENT  a second signature from the same one-time key is never produced.
// And one warning, because timing links are statistical rather than certain:
//   WARN_QUICK_EXIT       leaving within minutes of being paid makes the hop easy to match.

export type Address = string;

export type LeakCode =
  | "REFUSE_REGISTRANT"
  | "REFUSE_SENDER_ROUNDTRIP"
  | "REFUSE_COLLECTOR"
  | "REFUSE_PARTIAL_SWEEP"
  | "REFUSE_ALREADY_SPENT"
  | "REFUSE_SELF"
  | "WARN_QUICK_EXIT";

export interface LeakFinding {
  code: LeakCode;
  severity: "refuse" | "warn";
  /** Plain-language reason shown to the user. */
  message: string;
}

export interface SweepPlan {
  from: Address; // the one-time address being emptied
  to: Address;
  amount: bigint;
  /** Balance of `from` right now, read from the token. */
  balance: bigint;
  /** Unix seconds. */
  now: number;
}

export interface LeakContext {
  /** The wallet that registered the meta-address. Public on chain. */
  registrant: Address;
  /** Other wallets the user has shown publicly (the one they connected to pay from, for example). */
  publicWallets: Address[];
  /** For each of the user's one-time addresses, who paid into it. Public in tUSD8 Transfer logs. */
  payersByStealth: Record<Address, Address[]>;
  /** For each destination already used, which of the user's one-time addresses paid it. */
  destinationsUsed: Record<Address, Address[]>;
  /** One-time addresses that have already signed their single sweep. */
  spent: Address[];
  /** Unix seconds the payment into `plan.from` landed. */
  receivedAt?: number;
  /** Seconds below which a quick exit is flagged. Default 30 minutes. */
  quickExitSeconds?: number;
}

const norm = (a: string) => a.toLowerCase();
const has = (list: string[], a: string) => list.some((x) => norm(x) === norm(a));

export function checkSweep(plan: SweepPlan, ctx: LeakContext): LeakFinding[] {
  const out: LeakFinding[] = [];
  const to = norm(plan.to);

  if (norm(plan.from) === to) {
    out.push({ code: "REFUSE_SELF", severity: "refuse", message: "The destination is the same one-time address." });
  }
  if (has(ctx.spent, plan.from)) {
    out.push({
      code: "REFUSE_ALREADY_SPENT",
      severity: "refuse",
      message: "This one-time address has already signed its single withdrawal. Unseen never signs twice with the same key.",
    });
  }
  if (to === norm(ctx.registrant) || has(ctx.publicWallets, plan.to)) {
    out.push({
      code: "REFUSE_REGISTRANT",
      severity: "refuse",
      message:
        "That's your public wallet. Sending there tells everyone this payment was yours, which is how most private payments get exposed. Pick a fresh address or pay a supplier directly.",
    });
  }
  const payers = Object.values(ctx.payersByStealth).flat();
  if (has(payers, plan.to)) {
    out.push({
      code: "REFUSE_SENDER_ROUNDTRIP",
      severity: "refuse",
      message:
        "That address paid you privately before. Sending money back to it links the two payments in public. Refund through a fresh address instead.",
    });
  }
  const priorSources = (ctx.destinationsUsed[to] ?? ctx.destinationsUsed[plan.to] ?? []).filter(
    (s) => norm(s) !== norm(plan.from),
  );
  if (priorSources.length > 0) {
    out.push({
      code: "REFUSE_COLLECTOR",
      severity: "refuse",
      message: `Another of your private payments already went to that address (${priorSources.length} so far). Sending more there groups them together in public. Use a different destination for each.`,
    });
  }
  if (plan.amount !== plan.balance) {
    out.push({
      code: "REFUSE_PARTIAL_SWEEP",
      severity: "refuse",
      message:
        "Each one-time address signs exactly once, so a withdrawal must move the whole balance. To split money, pay it onward in one go and split from there.",
    });
  }
  if (ctx.receivedAt !== undefined) {
    const limit = ctx.quickExitSeconds ?? 30 * 60;
    const age = plan.now - ctx.receivedAt;
    if (age >= 0 && age < limit) {
      out.push({
        code: "WARN_QUICK_EXIT",
        severity: "warn",
        message: `This payment arrived ${Math.max(1, Math.round(age / 60))} min ago. Moving it right away makes the two transfers easy to match by time. Waiting a while helps.`,
      });
    }
  }
  return out;
}

export function isRefused(findings: LeakFinding[]): boolean {
  return findings.some((f) => f.severity === "refuse");
}
