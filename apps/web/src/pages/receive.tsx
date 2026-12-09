import { useMemo, useState } from "react";
import { getAddress, isAddress } from "viem";
import { Check, Copy, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageTitle, Panel, TwoViews, TxLink } from "@/components/mark";
import { useApp, type Row, type Submitted, type Target } from "@/lib/store";
import { short, tusd, when } from "@/lib/format";
import { TargetCard } from "@/pages/pay";

export function ReceivePage() {
  const { account, keys, registration } = useApp();
  const ready = !!keys && registration === "registered";
  return (
    <>
      <PageTitle title="Receive">Payments sent to you land at one-time addresses. Only your keys can find them.</PageTitle>
      {ready ? <Inbox /> : <Setup step={!account ? 1 : !keys ? 2 : 3} />}
    </>
  );
}

const STEPS = [
  { title: "Connect a wallet", body: "Use the button at the top right. Your wallet only signs; it never needs gas for Unseen." },
  {
    title: "Unlock your keys",
    body: "Your wallet signs one fixed message and this page turns the signature into your payment keys. Nothing is sent or stored, and it costs nothing.",
  },
  {
    title: "Register your payment address",
    body: "This publishes the public half of your keys, so anyone can pay you privately by your wallet address or agent number. The relayer pays the gas.",
  },
];

function Setup({ step }: { step: 1 | 2 | 3 }) {
  const { unlock, register, busy, registration } = useApp();
  const [sent, setSent] = useState<Submitted | null>(null);
  return (
    <Panel className="max-w-2xl p-0" data-testid="setup">
      <ol>
        {STEPS.map((st, i) => {
          const n = i + 1;
          const state = n < step ? "done" : n === step ? "current" : "later";
          return (
            <li key={st.title} className="flex gap-4 border-b px-5 py-4 last:border-b-0">
              <span
                className={`figure flex size-7 shrink-0 items-center justify-center rounded-md border text-sm ${
                  state === "done" ? "border-mint/40 text-mint" : state === "current" ? "text-foreground" : "text-faint"
                }`}
              >
                {state === "done" ? <Check className="size-4" strokeWidth={1.5} /> : n}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <h2 className={state === "later" ? "text-faint" : "font-medium"}>
                  {n === 3 && registration === "other-keys" ? "Replace your payment address" : st.title}
                </h2>
                {state === "current" && (
                  <>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {n === 3 && registration === "other-keys"
                        ? "This wallet registered different keys before. Registering again points new payments at the keys you just unlocked."
                        : st.body}
                    </p>
                    {n === 2 && (
                      <Button className="mt-4" onClick={() => unlock().catch(() => undefined)} disabled={!!busy} data-testid="unlock">
                        Sign to unlock
                      </Button>
                    )}
                    {n === 3 && (
                      <div className="mt-4 flex flex-wrap items-center gap-4">
                        <Button onClick={() => register().then(setSent).catch(() => undefined)} disabled={!!busy} data-testid="register">
                          Register, no gas
                        </Button>
                        {sent && <TxLink hash={sent.txHash} />}
                      </div>
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function Inbox() {
  const { rows, scanned, scan, busy, account } = useApp();
  const [open, setOpen] = useState<Row | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const unspent = rows.filter((r) => r.balance > 0n);
  const total = unspent.reduce((s, r) => s + r.balance, 0n);
  const focus = rows.find((r) => r.stealthAddress === selected) ?? rows[0];

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Panel>
          <div className="text-sm text-muted-foreground">Private balance</div>
          <div className="figure mt-2 text-3xl text-mint" data-testid="private-balance">
            {tusd(total)} <span className="text-base text-muted-foreground">tUSD8</span>
          </div>
          <div className="mt-1 text-sm text-faint">
            across {unspent.length} one-time {unspent.length === 1 ? "address" : "addresses"}
          </div>
        </Panel>
        <Panel>
          <div className="text-sm text-muted-foreground">Payments found</div>
          <div className="figure mt-2 text-3xl">{rows.length}</div>
          <div className="mt-1 text-sm text-faint">{scanned ? `${scanned.announcements} announcements checked` : "Not scanned yet"}</div>
        </Panel>
        <Panel>
          <div className="text-sm text-muted-foreground">Pay me at</div>
          <button
            className="figure mt-2 flex items-center gap-2 text-left text-lg hover:text-mint"
            onClick={() => navigator.clipboard.writeText(account!)}
            title="Copy"
          >
            {short(account, 8, 6)}
            <Copy className="size-4 text-muted-foreground" strokeWidth={1.5} />
          </button>
          <div className="mt-1 text-sm text-faint">Each payment lands somewhere new</div>
        </Panel>
      </div>

      <Panel className="p-0">
        <div className="flex items-center justify-between gap-4 border-b px-5 py-3">
          <h2 className="font-medium">Payments</h2>
          <div className="flex items-center gap-3">
            {scanned && <span className="figure hidden text-sm text-faint sm:inline">to block {scanned.to.toLocaleString("en-US")} in {scanned.ms} ms</span>}
            <Button variant="outline" size="sm" onClick={() => scan()} disabled={!!busy} data-testid="rescan">
              <RefreshCw className="size-4" strokeWidth={1.5} />
              Scan
            </Button>
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            No payments yet. Share your wallet address, or ask someone to pay you from the Pay page.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm" data-testid="payments">
              <thead>
                <tr className="text-left text-faint">
                  <th className="px-5 py-2.5 font-normal">Received</th>
                  <th className="px-5 py-2.5 font-normal">One-time address</th>
                  <th className="px-5 py-2.5 font-normal">From</th>
                  <th className="px-5 py-2.5 text-right font-normal">Amount</th>
                  <th className="px-5 py-2.5 font-normal">Status</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.stealthAddress}
                    className={`cursor-pointer border-t transition-colors hover:bg-muted/60 ${focus?.stealthAddress === r.stealthAddress ? "bg-muted/60" : ""}`}
                    onClick={() => setSelected(r.stealthAddress)}
                  >
                    <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">{when(r.timestamp)}</td>
                    <td className="figure px-5 py-3">{short(r.stealthAddress)}</td>
                    <td className="figure px-5 py-3 text-muted-foreground">{short(r.payer)}</td>
                    <td className="figure px-5 py-3 text-right">{tusd(r.amount)}</td>
                    <td className="px-5 py-3 text-muted-foreground">
                      {r.spentTo ? (
                        <a className="hover:text-foreground" href={`https://explorer-test.qday.info/tx/${r.spentTx}`} target="_blank" rel="noreferrer">
                          Moved to <span className="figure">{short(r.spentTo)}</span>
                        </a>
                      ) : r.balance > 0n ? (
                        "Waiting"
                      ) : (
                        "Empty"
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {r.balance > 0n && !r.spentTo && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(r);
                          }}
                          data-testid="withdraw"
                        >
                          Move
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {focus && (
        <TwoViews
          chain={[
            { label: "To", value: focus.stealthAddress },
            { label: "From", value: focus.payer ?? "-" },
            { label: "Amount", value: `${tusd(focus.amount)} tUSD8` },
            { label: "Owner", value: null, unknown: true },
          ]}
          link={<TxLink hash={focus.txHash} label="See it on the explorer" />}
          amount={tusd(focus.amount)}
          you={<>Paid to you on {when(focus.timestamp)}. Only your keys found it, and only your keys can move it.</>}
        />
      )}

      {open && <MoveDialog row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function MoveDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const { checkWithdraw, withdraw, payOnward, resolve, busy } = useApp();
  const [to, setTo] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [lookup, setLookup] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [done, setDone] = useState<Submitted | null>(null);
  const findings = useMemo(() => checkWithdraw(row, to.trim()), [row, to, checkWithdraw]);
  const refused = findings.some((f) => f.severity === "refuse");
  const valid = isAddress(to.trim(), { strict: false });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Move {tusd(row.balance)} tUSD8</DialogTitle>
          <DialogDescription>One signature moves the whole balance. The one-time address never needs gas.</DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="grid gap-3 text-sm">
            <p>{done.status === "success" ? "Done. The one-time address is now empty." : "Submitted. Waiting for the block."}</p>
            <TxLink hash={done.txHash} />
          </div>
        ) : (
          <Tabs defaultValue="private">
            <TabsList className="w-full">
              <TabsTrigger value="private">Pay privately</TabsTrigger>
              <TabsTrigger value="address">To an address</TabsTrigger>
            </TabsList>
            <TabsContent value="private" className="grid gap-3 pt-3">
              <p className="text-sm text-muted-foreground">
                Pay a supplier who uses Unseen. On chain it reads as one stranger paying another.
              </p>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setLookupError(null);
                  setTarget(null);
                  resolve(lookup).then(setTarget, (err) => setLookupError(err.message));
                }}
              >
                <Input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="Agent number or wallet" aria-label="Agent number or wallet" />
                <Button type="submit" variant="outline">
                  Look up
                </Button>
              </form>
              {lookupError && <p className="text-sm text-refuse">{lookupError}</p>}
              {target && <TargetCard target={target} />}
              <DialogFooter>
                <Button
                  disabled={!target?.meta || !!busy}
                  onClick={() => payOnward(row, target!).then(setDone).catch(() => undefined)}
                  data-testid="pay-onward"
                >
                  Pay {tusd(row.balance)} tUSD8 privately
                </Button>
              </DialogFooter>
            </TabsContent>
            <TabsContent value="address" className="grid gap-3 pt-3">
              <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" aria-label="Destination address" className="figure" data-testid="destination" />
              {findings.length > 0 && (
                <ul className="grid gap-2" data-testid="leak-findings">
                  {findings.map((f) => (
                    <li
                      key={f.code}
                      className={`rounded-lg border p-3 text-sm ${f.severity === "refuse" ? "border-refuse/30 bg-refuse-quiet" : "border-warn/30"}`}
                    >
                      <div className={f.severity === "refuse" ? "text-refuse" : "text-warn"}>{f.severity === "refuse" ? "Refused" : "Careful"}</div>
                      <div className="mt-1 text-foreground">{f.message}</div>
                    </li>
                  ))}
                </ul>
              )}
              <DialogFooter>
                <Button
                  disabled={!valid || refused || !!busy}
                  onClick={() => withdraw(row, getAddress(to.trim())).then(setDone).catch(() => undefined)}
                  data-testid="confirm-withdraw"
                >
                  Move to {valid ? short(to.trim()) : "address"}
                </Button>
              </DialogFooter>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
