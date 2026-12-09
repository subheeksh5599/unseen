import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The landing's mark: a U holding something out of sight. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" fill="none" className={className} aria-hidden="true">
      <path d="M20 12 V52 A30 30 0 0 0 80 52 V12" stroke="var(--foreground)" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="50" cy="50" r="11" fill="var(--mint)" />
    </svg>
  );
}

/** Same header as the template's PageHeader, so every page starts the same way. */
export function PageTitle({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="truncate font-heading text-2xl font-semibold">{title}</h1>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ className, children, ...rest }: React.ComponentProps<"section">) {
  return (
    <section className={cn("rounded-2xl bg-card p-5 shadow-(--surface-shadow)", className)} {...rest}>
      {children}
    </section>
  );
}

export interface LedgerLine {
  label: string;
  value: ReactNode;
  /** A value nobody outside can know: drawn as a blank on the ledger. */
  unknown?: boolean;
}

/**
 * The signature, and the screen's one bright element: a payment shown twice.
 * Left, the public ledger line exactly as the explorer prints it, with the owner blank.
 * Right, the same payment as only its owner reads it.
 */
export function TwoViews({
  chain,
  amount,
  you,
  link,
  className,
}: {
  chain: LedgerLine[];
  amount?: string;
  you: ReactNode;
  link?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid overflow-hidden rounded-2xl shadow-(--surface-shadow) sm:grid-cols-2", className)} data-testid="two-views">
      <div className="bg-background p-5">
        <div className="mb-4 text-sm text-faint">The chain sees</div>
        <dl className="grid gap-0">
          {chain.map((l) => (
            <div key={l.label} className="grid grid-cols-[88px_minmax(0,1fr)] items-baseline gap-3 border-b border-dashed py-2 last:border-b-0">
              <dt className="text-sm text-faint">{l.label}</dt>
              <dd className={cn("figure truncate text-sm", l.unknown ? "text-faint" : "text-muted-foreground")}>
                {l.unknown ? <span className="inline-block h-2 w-28 rounded-sm bg-muted align-middle" aria-label="unknown" /> : l.value}
              </dd>
            </div>
          ))}
        </dl>
        {link && <div className="mt-4">{link}</div>}
      </div>
      <div className="border-t bg-card p-5 sm:border-t-0 sm:border-l">
        <div className="mb-4 text-sm text-faint">You see</div>
        {amount && (
          <div className="figure text-3xl text-mint">
            {amount} <span className="text-base text-muted-foreground">tUSD8</span>
          </div>
        )}
        <div className="mt-3 text-sm text-foreground">{you}</div>
      </div>
    </div>
  );
}

export function TxLink({ hash, label = "View transaction" }: { hash: string; label?: string }) {
  return (
    <a
      className="text-sm text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground"
      href={`https://explorer-test.qday.info/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
    >
      {label}
    </a>
  );
}
