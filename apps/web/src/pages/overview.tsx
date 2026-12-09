import { useMemo, useState } from "react";
import { ArrowDownToLine, Boxes, Fuel, Network, RefreshCw, Send, ShieldCheck, UserPlus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/kit/ui/page-header";
import { Segmented } from "@/kit/ui/segmented";
import { StatusBadge } from "@/kit/ui/status-badge";
import { PeriodHeader, Widget, WidgetHeader, WidgetValue } from "@/kit/widgets/widget";
import { PillBars } from "@/kit/charts/pill-bars";
import { StepLines } from "@/kit/charts/step-lines";
import { addressUrl, cfg, txUrl, useApp, type Row } from "@/lib/store";
import { go } from "@/lib/router";
import { short, tqday, tusd, when } from "@/lib/format";
import { Setup } from "@/pages/receive";

const DAY = 86_400;
const dayKey = (t: number) => Math.floor(t / DAY);
const dayLabel = (k: number, long = false) =>
  new Date(k * DAY * 1000).toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "short" } : { day: "numeric", month: "short" });

/** The last `n` days ending today, each with a value (0 for quiet days). */
function lastDays<T>(items: T[], at: (x: T) => number, value: (xs: T[]) => number, n: number) {
  const today = dayKey(Date.now() / 1000);
  return Array.from({ length: n }, (_, i) => {
    const k = today - (n - 1 - i);
    const xs = items.filter((x) => dayKey(at(x)) === k);
    return { key: k, value: value(xs) };
  });
}

const tusdNumber = (u: bigint) => Number(u) / 1e6;
const clock = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function OverviewPage() {
  const { account, keys, registration, rows, scan, busy, network } = useApp();
  const ready = !!keys && registration === "registered";
  return (
    <>
      <PageHeader
        title="Overview"
        description={
          ready ? (
            <>
              Your private payments on Aevum testnet. <span className="figure text-foreground">{rows.length}</span> found by your keys.
            </>
          ) : (
            "Get paid in tUSD8 at addresses nobody can link to you."
          )
        }
        actions={
          <>
            {ready && (
              <Button variant="outline" onClick={() => scan()} disabled={!!busy} data-testid="overview-scan">
                <RefreshCw data-icon="inline-start" />
                Scan for payments
              </Button>
            )}
            <Button onClick={() => go("pay")}>
              <Send data-icon="inline-start" />
              Pay privately
            </Button>
          </>
        }
      />
      {!ready && <Setup step={!account ? 1 : !keys ? 2 : 3} />}
      <div className="grid gap-4 xl:grid-cols-3">
        <BalanceWidget ready={ready} rows={rows} />
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-1">
          <WalletWidget />
          <RelayerWidget />
        </div>
      </div>
      {/* Four small cards: two by two until there is room for a row of four, so none is ever left alone. */}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-4">
        <NetworkPaymentsWidget />
        <RegistrationsWidget />
        <MovedWidget ready={ready} rows={rows} />
        <ScanWidget ready={ready} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <RecentWidget ready={ready} rows={rows} />
        <ContractsWidget loaded={!!network} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- hero

type BalanceView = "payments" | "daily" | "payers";

function BalanceWidget({ ready, rows }: { ready: boolean; rows: Row[] }) {
  const [view, setView] = useState<BalanceView>("payments");
  const unspent = rows.reduce((s, r) => s + r.balance, 0n);
  const now = Date.now() / 1000;
  const thisMonth = rows.filter((r) => new Date(r.timestamp * 1000).getMonth() === new Date().getMonth() && now - r.timestamp < 32 * DAY);
  const received = (xs: Row[]) => xs.reduce((s, r) => s + r.amount, 0n);
  const days = lastDays(rows, (r) => r.timestamp, (xs) => tusdNumber(received(xs)), 14);
  const payers = useMemo(() => {
    const m = new Map<string, bigint>();
    for (const r of rows) if (r.payer) m.set(r.payer, (m.get(r.payer) ?? 0n) + r.amount);
    return [...m.entries()].sort((a, b) => (b[1] > a[1] ? 1 : -1));
  }, [rows]);
  const total = received(rows);

  return (
    <Widget className="xl:col-span-2">
      <WidgetHeader title="Private balance" icon={ShieldCheck} />
      {!ready ? (
        <div className="flex h-72 flex-col items-center justify-center gap-2 px-(--card-spacing) text-center">
          <p className="font-medium">Only your keys can see this</p>
          <p className="max-w-sm text-sm text-muted-foreground">Unlock with one signature and Unseen finds every payment sent to you, in this page, from public data.</p>
        </div>
      ) : (
        <>
          <PeriodHeader
            columns={[
              { label: "Ready to move", value: `${tusd(unspent)}`, delta: null, caption: `tUSD8 across ${rows.filter((r) => r.balance > 0n).length} one-time addresses` },
              { label: "Received this month", value: tusd(received(thisMonth)), delta: null, caption: `${thisMonth.length} payments` },
              { label: "Received in total", value: tusd(total), delta: null, caption: `${rows.length} payments since you registered` },
            ]}
          />
          <div className="flex items-center justify-between gap-3 px-(--card-spacing)">
            <span className="text-xs text-muted-foreground">
              {view === "payments" ? "Each payment as it arrived, latest highlighted" : view === "daily" ? "tUSD8 received per day, last 14 days" : "Who paid you, largest first"}
            </span>
            <Segmented<BalanceView>
              aria-label="Balance view"
              value={view}
              onChange={setView}
              className="w-auto shrink-0"
              options={[
                { value: "payments", label: "Payments" },
                { value: "daily", label: "14 days" },
                { value: "payers", label: "By payer" },
              ]}
            />
          </div>
          <div className="h-64 px-(--card-spacing)">
            {view === "payments" ? (
              rows.length === 0 ? (
                <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                <PillBars
                  data={[...rows].reverse().slice(-24).map((r) => ({ label: clock(r.timestamp), title: `${when(r.timestamp)} · ${short(r.stealthAddress)}`, value: tusdNumber(r.amount) }))}
                  highlight="last"
                  format={(v) => `${v.toLocaleString("en-US", { minimumFractionDigits: 2 })} tUSD8`}
                  className="h-full"
                  barSize={28}
                />
              )
            ) : view === "daily" ? (
              <PillBars
                data={days.map((d) => ({ label: dayLabel(d.key), title: dayLabel(d.key, true), value: d.value }))}
                highlight="last"
                spotlight
                format={(v) => `${v.toLocaleString("en-US", { minimumFractionDigits: 2 })} tUSD8`}
                className="h-full"
                barSize={18}
              />
            ) : payers.length === 0 ? (
              <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <ul className="flex h-full flex-col justify-center gap-3 text-sm">
                {payers.slice(0, 6).map(([who, amt]) => (
                  <li key={who} className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-3">
                    <a className="figure text-muted-foreground hover:text-foreground" href={addressUrl(who)} target="_blank" rel="noreferrer">
                      {short(who)}
                    </a>
                    <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span className="block h-full rounded-full bg-chart-lead" style={{ width: `${(Number(amt) / Number(payers[0][1])) * 100}%` }} />
                    </span>
                    <span className="figure text-xs">{tusd(amt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Widget>
  );
}

// ---------------------------------------------------------------- right column

function WalletWidget() {
  const { account, tusd8, tqday: gas } = useApp();
  return (
    <Widget>
      <WidgetHeader title="Public wallet" icon={Wallet} />
      {account ? (
        <>
          <WidgetValue value={`${tusd(tusd8)}`} delta={null} caption="tUSD8 anyone can see, ready to pay with" />
          <dl className="grid grid-cols-2 gap-3 px-(--card-spacing) text-xs">
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Address</dt>
              <dd>
                <a className="figure hover:text-mint" href={addressUrl(account)} target="_blank" rel="noreferrer">
                  {short(account)}
                </a>
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Gas held</dt>
              <dd className="figure">{tqday(gas)} tQDAY</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="px-(--card-spacing) text-sm text-muted-foreground">Connect a wallet to pay and to unlock your private payments. It only signs; Unseen never needs it to hold gas.</p>
      )}
    </Widget>
  );
}

function RelayerWidget() {
  const { relayer } = useApp();
  const gas = relayer?.gasBalanceWei ? BigInt(relayer.gasBalanceWei) : null;
  // At 1 gwei a payment costs about 155k gas, so one tQDAY covers about 6,400 payments.
  const payments = gas !== null ? Number(gas / (155_000n * 1_000_000_000n)) : null;
  return (
    <Widget>
      <WidgetHeader
        title={
          <span className="flex items-center gap-2">
            Relayer
            {relayer && <StatusBadge tone={relayer.ok ? "success" : "danger"}>{relayer.ok ? "Online" : "Offline"}</StatusBadge>}
          </span>
        }
        icon={Fuel}
      />
      {relayer === null ? (
        <Skeleton className="mx-(--card-spacing) h-16" />
      ) : relayer.ok ? (
        <>
          <WidgetValue value={payments === null ? "-" : payments.toLocaleString("en-US")} delta={null} caption="more payments its gas can cover" />
          <p className="px-(--card-spacing) text-xs text-muted-foreground">
            Pays gas for every signature you send. It cannot change a recipient or an amount.{" "}
            {relayer.relayer && (
              <a className="figure hover:text-foreground" href={addressUrl(relayer.relayer)} target="_blank" rel="noreferrer">
                {short(relayer.relayer)}
              </a>
            )}
          </p>
        </>
      ) : (
        <p className="px-(--card-spacing) text-sm text-muted-foreground">Not reachable. Reading still works; paying, registering and moving wait until it is back.</p>
      )}
    </Widget>
  );
}

// ---------------------------------------------------------------- small widgets

function NetworkPaymentsWidget() {
  const { network, networkError } = useApp();
  // A staircase over the real payments: one step per payment, at the time it happened.
  const series = useMemo(() => (network ? network.payments.map((p, i) => ({ at: when(p.timestamp), payments: i + 1 })) : []), [network]);
  const lastWeek = network?.payments.filter((p) => Date.now() / 1000 - p.timestamp < 7 * DAY).length ?? 0;
  return (
    <Widget>
      <WidgetHeader title="Private payments on Unseen" icon={Network} />
      {!network ? (
        <NetworkPending error={networkError} />
      ) : (
        <>
          <WidgetValue value={network.payments.length.toLocaleString("en-US")} delta={null} caption={`${lastWeek} in the last 7 days, from everyone using Unseen`} />
          <StepLines
            data={series}
            xKey="at"
            xFormat={(v) => v.split(", ")[1] ?? v}
            series={[{ key: "payments", label: "Payments to date", color: "var(--chart-lead)" }]}
            format={(v) => `${v} payments`}
            className="h-28 px-(--card-spacing)"
          />
        </>
      )}
    </Widget>
  );
}

function RegistrationsWidget() {
  const { network, networkError } = useApp();
  const days = network ? lastDays(network.registrations, (r) => r.timestamp, (xs) => xs.length, 7) : [];
  return (
    <Widget>
      <WidgetHeader title="Payment addresses registered" icon={UserPlus} />
      {!network ? (
        <NetworkPending error={networkError} />
      ) : (
        <>
          <WidgetValue value={network.registrations.length.toLocaleString("en-US")} delta={null} caption="wallets anyone can pay privately" />
          <PillBars
            data={days.map((d) => ({ label: dayLabel(d.key).split(" ")[0], title: dayLabel(d.key, true), value: d.value }))}
            highlight="last"
            spotlight
            format={(v) => `${v} registered`}
            className="h-28 px-(--card-spacing)"
            barSize={14}
          />
        </>
      )}
    </Widget>
  );
}

function MovedWidget({ ready, rows }: { ready: boolean; rows: Row[] }) {
  const moved = rows.filter((r) => r.spentTo).length;
  const waiting = rows.filter((r) => r.balance > 0n && !r.spentTo).length;
  const destinations = new Set(rows.filter((r) => r.spentTo).map((r) => r.spentTo!.toLowerCase())).size;
  const lines = [
    { label: "Moved", n: moved, tone: "bg-chart-lead" },
    { label: "Waiting", n: waiting, tone: "bg-chart-2" },
  ];
  const max = Math.max(1, moved + waiting);
  return (
    <Widget>
      <WidgetHeader title="Your one-time addresses" icon={ArrowDownToLine} />
      {!ready ? (
        <LockedNote />
      ) : (
        <>
          <WidgetValue value={rows.length.toString()} delta={null} caption={`${destinations} destinations, each used once`} />
          <ul className="flex flex-col gap-2.5 px-(--card-spacing) text-sm">
            {lines.map((l) => (
              <li key={l.label} className="grid grid-cols-[5rem_1fr_auto] items-center gap-3">
                <span className="text-muted-foreground">{l.label}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className={`block h-full rounded-full ${l.tone}`} style={{ width: `${(l.n / max) * 100}%` }} />
                </span>
                <span className="figure text-xs">{l.n}</span>
              </li>
            ))}
          </ul>
          <p className="px-(--card-spacing) text-xs text-muted-foreground">
            {destinations === moved ? "No two payments went to the same place, so none can be grouped together." : "Some payments share a destination."}
          </p>
        </>
      )}
    </Widget>
  );
}

function ScanWidget({ ready }: { ready: boolean }) {
  const { scanned } = useApp();
  return (
    <Widget>
      <WidgetHeader title="Last scan" icon={Boxes} />
      {!ready || !scanned ? (
        <LockedNote />
      ) : (
        <>
          <WidgetValue value={`${scanned.ms.toLocaleString("en-US")} ms`} delta={null} caption={`${scanned.announcements} announcements checked in this browser`} />
          <dl className="grid grid-cols-2 gap-3 px-(--card-spacing) text-xs">
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Up to block</dt>
              <dd className="figure">{scanned.to.toLocaleString("en-US")}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Sent to a server</dt>
              <dd className="figure">Nothing</dd>
            </div>
          </dl>
        </>
      )}
    </Widget>
  );
}

function LockedNote() {
  return <p className="px-(--card-spacing) text-sm text-muted-foreground">Unlock your keys to see this. Only you can.</p>;
}

function NetworkPending({ error }: { error: string | null }) {
  return error ? (
    <p className="px-(--card-spacing) text-sm text-muted-foreground">Could not read Aevum right now: {error.slice(0, 120)}</p>
  ) : (
    <div className="flex flex-col gap-2 px-(--card-spacing)">
      <Skeleton className="h-8 w-24" />
      <Skeleton className="h-24" />
    </div>
  );
}

// ---------------------------------------------------------------- bottom row

function RecentWidget({ ready, rows }: { ready: boolean; rows: Row[] }) {
  return (
    <Widget className="gap-0 xl:col-span-2">
      <WidgetHeader
        title="Recent payments"
        action={
          <Button variant="ghost" size="sm" onClick={() => go("receive")}>
            Open payments
          </Button>
        }
      />
      <p className="px-(--card-spacing) pt-1 pb-3 text-sm text-muted-foreground">Each one landed at its own address. Moving one checks the destination first.</p>
      {!ready ? (
        <p className="border-t px-(--card-spacing) py-8 text-center text-sm text-muted-foreground">Unlock your keys to list your payments.</p>
      ) : rows.length === 0 ? (
        <p className="border-t px-(--card-spacing) py-8 text-center text-sm text-muted-foreground">No payments yet. Share your wallet address; payers type it on the Pay page.</p>
      ) : (
        <ul className="flex flex-col border-t">
          {rows.slice(0, 6).map((r) => (
            <li key={r.stealthAddress} className="flex items-center gap-3 border-b px-(--card-spacing) py-3 last:border-b-0">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                <ArrowDownToLine className="size-4 text-muted-foreground" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <a className="figure truncate text-sm hover:underline" href={txUrl(r.txHash)} target="_blank" rel="noreferrer">
                  {short(r.stealthAddress, 10, 6)}
                </a>
                <span className="truncate text-xs text-muted-foreground">
                  {when(r.timestamp)} · from <span className="figure">{short(r.payer)}</span>
                </span>
              </div>
              <div className="hidden lg:block">
                {r.spentTo ? <StatusBadge tone="muted">Moved</StatusBadge> : r.balance > 0n ? <StatusBadge tone="success">Ready</StatusBadge> : <StatusBadge tone="muted">Empty</StatusBadge>}
              </div>
              <div className="figure w-24 text-end text-sm">{tusd(r.amount)}</div>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function ContractsWidget({ loaded }: { loaded: boolean }) {
  const { network } = useApp();
  const items = [
    { name: "UnseenPay", addr: cfg.unseenPay, note: "pays and announces in one step" },
    { name: "Announcer", addr: cfg.announcer, note: "ERC-5564 announcement log" },
    { name: "Registry", addr: cfg.registry, note: "ERC-6538 payment addresses" },
    { name: "tUSD8", addr: cfg.token, note: "QDay's test dollar" },
    { name: "Agent identity", addr: cfg.identity, note: "QDay's ERC-8004 registry" },
  ];
  return (
    <Widget>
      <WidgetHeader title="On chain" icon={Network} />
      <ul className="flex flex-col gap-3 px-(--card-spacing) text-sm">
        {items.map((i) => (
          <li key={i.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
            <span className="min-w-0">
              <span className="font-medium">{i.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{i.note}</span>
            </span>
            <a className="figure text-xs text-muted-foreground hover:text-mint" href={addressUrl(i.addr)} target="_blank" rel="noreferrer">
              {short(i.addr)}
            </a>
          </li>
        ))}
      </ul>
      <p className="px-(--card-spacing) text-xs text-muted-foreground">
        Live since block <span className="figure text-foreground">{cfg.fromBlock.toLocaleString("en-US")}</span>
        {loaded && network && (
          <>
            {" "}
            · read {Math.max(0, Math.round((Date.now() - network.readAt) / 1000))} s ago
          </>
        )}
      </p>
    </Widget>
  );
}
