import { useState } from "react";
import { BadgeCheck, CircleSlash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageTitle, Panel, TwoViews, TxLink } from "@/components/mark";
import { addressUrl, useApp, type Submitted, type Target } from "@/lib/store";
import { parseTusd, short, tusd } from "@/lib/format";

export function TargetCard({ target }: { target: Target }) {
  return (
    <div className="rounded-lg border p-4" data-testid="target">
      <div className="flex items-start gap-3">
        {target.meta ? (
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-mint" strokeWidth={1.5} />
        ) : (
          <CircleSlash className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
        )}
        <div className="min-w-0">
          <div className="font-medium">
            {target.kind === "agent" ? `Agent #${target.agentId}${target.name ? `, ${target.name}` : ""}` : "Wallet"}
          </div>
          <a className="figure text-sm text-muted-foreground hover:text-foreground" href={addressUrl(target.wallet)} target="_blank" rel="noreferrer">
            {short(target.wallet, 10, 8)}
          </a>
          {target.kind === "agent" && target.description && <p className="mt-1 text-sm text-muted-foreground">{target.description}</p>}
          <p className="mt-2 text-sm text-muted-foreground">
            {target.meta
              ? target.kind === "agent"
                ? "Verified on the ERC-8004 identity registry and set up for private payments."
                : "Set up for private payments."
              : "Has not set up private payments yet, so Unseen cannot pay it privately."}
          </p>
        </div>
      </div>
    </div>
  );
}

export function PayPage() {
  const { account, tusd8, resolve, pay, busy } = useApp();
  const [who, setWho] = useState("");
  const [amount, setAmount] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<{ sent: Submitted; oneTime: string; amount: bigint } | null>(null);
  const units = parseTusd(amount);
  const tooMuch = units !== null && tusd8 !== null && units > tusd8;

  return (
    <>
      <PageTitle title="Pay">Pay a QDay agent by its number, or any wallet that uses Unseen. You see who you pay; the chain does not.</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel className="grid content-start gap-5">
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setLookupError(null);
              setTarget(null);
              setResult(null);
              resolve(who).then(setTarget, (err) => setLookupError(err.message));
            }}
          >
            <Label htmlFor="who">Pay to</Label>
            <div className="flex gap-2">
              <Input id="who" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Agent number, like 12, or 0x…" data-testid="pay-to" />
              <Button type="submit" variant="outline" data-testid="lookup">
                Look up
              </Button>
            </div>
            {lookupError && <p className="text-sm text-refuse">{lookupError}</p>}
          </form>
          {target && <TargetCard target={target} />}
          <div className="grid gap-2">
            <Label htmlFor="amount">Amount</Label>
            <div className="relative">
              <Input id="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className="figure pr-16" data-testid="amount" />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">tUSD8</span>
            </div>
            <p className={`text-sm ${tooMuch ? "text-refuse" : "text-faint"}`}>
              {account ? `You have ${tusd(tusd8)} tUSD8` : "Connect a wallet to pay"}
            </p>
          </div>
          <Button
            className="h-10"
            disabled={!account || !target?.meta || !units || units === 0n || tooMuch || !!busy}
            onClick={() =>
              pay(target!, units!)
                .then((r) => setResult({ ...r, amount: units! }))
                .catch(() => undefined)
            }
            data-testid="pay"
          >
            {units ? `Pay ${tusd(units)} tUSD8` : "Pay"}
          </Button>
          <p className="text-sm text-faint">You sign once. The relayer pays the gas, and it cannot change where the money goes.</p>
        </Panel>

        <div className="grid content-start gap-4">
          {result ? (
            <TwoViews
              chain={[
                { label: "To", value: result.oneTime },
                { label: "From", value: account },
                { label: "Amount", value: `${tusd(result.amount)} tUSD8` },
                { label: "Owner", value: null, unknown: true },
              ]}
              link={<TxLink hash={result.sent.txHash} />}
              amount={tusd(result.amount)}
              you={<>Paid to {target?.kind === "agent" ? `agent #${target.agentId}${target.name ? `, ${target.name}` : ""}` : short(target?.wallet, 10, 8)}. Nobody else can tell.</>}
            />
          ) : (
            <TwoViews
              chain={[
                { label: "To", value: "a fresh address, made when you pay" },
                { label: "From", value: account ?? "your wallet" },
                { label: "Amount", value: units ? `${tusd(units)} tUSD8` : "what you enter" },
                { label: "Owner", value: null, unknown: true },
              ]}
              amount={units ? tusd(units) : undefined}
              you={target ? <>To {target.kind === "agent" ? `agent #${target.agentId}` : short(target.wallet, 10, 8)}, verified before you sign.</> : <>The recipient's verified name and wallet, before you sign.</>}
            />
          )}
        </div>
      </div>
    </>
  );
}
