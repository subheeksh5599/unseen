import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageTitle, Panel } from "@/components/mark";
import { cfg, useApp } from "@/lib/store";
import { month, short, tusd, when } from "@/lib/format";
import { buildDisclosure, bytesToHex, disclosureToJson } from "@unseen/core";
import { go } from "@/lib/router";

export function DisclosePage() {
  const { keys, rows, account, registration } = useApp();
  const months = useMemo(() => [...new Set(rows.map((r) => month(r.timestamp)))], [rows]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [label, setLabel] = useState("");
  const [memos, setMemos] = useState<Record<string, string>>({});
  const chosen = rows.filter((r) => picked.has(r.stealthAddress));
  const total = chosen.reduce((s, r) => s + r.amount, 0n);

  if (!keys || registration !== "registered") {
    return (
      <>
        <PageTitle title="Disclose">Give your accountant chosen payments, and nothing else.</PageTitle>
        <Panel className="max-w-2xl text-sm text-muted-foreground">
          Unlock your keys on the{" "}
          <button className="text-foreground underline underline-offset-4" onClick={() => go("receive")}>
            Receive
          </button>{" "}
          page first. Disclosure files are made in this page from your keys and never leave it until you download one.
        </Panel>
      </>
    );
  }

  const download = () => {
    const d = buildDisclosure({
      chainId: cfg.chainId,
      announcer: cfg.announcer,
      token: cfg.token,
      recipient: { registrant: account!, spendingPk: bytesToHex(keys.spendingPk) },
      label: label.trim() || months.join(", "),
      payments: chosen.map((r) => ({ txHash: r.txHash, stealthAddress: r.stealthAddress, ss: r.ss, ...(memos[r.stealthAddress] ? { memo: memos[r.stealthAddress] } : {}) })),
    });
    const blob = new Blob([disclosureToJson(d)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `unseen-disclosure-${(label.trim() || "payments").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const toggle = (addr: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(addr)) n.delete(addr);
      else n.add(addr);
      return n;
    });

  return (
    <>
      <PageTitle title="Disclose">Give your accountant chosen payments, and nothing else. Each one can be checked against the chain.</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel className="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
            <span className="mr-2 text-sm text-muted-foreground">Select a month</span>
            {months.map((m) => (
              <Button
                key={m}
                size="sm"
                variant="outline"
                onClick={() => setPicked(new Set(rows.filter((r) => month(r.timestamp) === m).map((r) => r.stealthAddress)))}
              >
                {m}
              </Button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">No payments to disclose yet.</p>
          ) : (
            <ul data-testid="disclose-list">
              {rows.map((r) => (
                <li key={r.stealthAddress} className="flex flex-wrap items-center gap-4 border-b px-5 py-3 last:border-b-0">
                  <Checkbox checked={picked.has(r.stealthAddress)} onCheckedChange={() => toggle(r.stealthAddress)} aria-label={`Include ${short(r.stealthAddress)}`} />
                  <span className="w-28 text-sm text-muted-foreground">{when(r.timestamp)}</span>
                  <span className="figure w-28 text-sm">{short(r.stealthAddress)}</span>
                  <span className="figure w-24 text-right text-sm">{tusd(r.amount)}</span>
                  <Input
                    className="h-8 min-w-0 flex-1 basis-40 text-sm"
                    placeholder="Invoice or note"
                    aria-label="Invoice or note"
                    value={memos[r.stealthAddress] ?? ""}
                    onChange={(e) => setMemos((m) => ({ ...m, [r.stealthAddress]: e.target.value }))}
                  />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="grid content-start gap-4 lg:sticky lg:top-20">
          <div>
            <div className="text-sm text-muted-foreground">In this file</div>
            <div className="figure mt-2 text-3xl text-mint">{tusd(total)}</div>
            <div className="mt-1 text-sm text-faint">
              {chosen.length} of {rows.length} payments
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="label">Label</Label>
            <Input id="label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={months[0] ?? "December 2026"} />
          </div>
          <Button disabled={chosen.length === 0} onClick={download} data-testid="download-disclosure">
            <Download className="size-4" strokeWidth={1.5} />
            Download disclosure
          </Button>
          <p className="text-sm text-faint">
            The file holds one secret per chosen payment. It proves those payments are yours and reveals nothing about the others. Your accountant opens it on the
            Verify page.
          </p>
        </Panel>
      </div>
    </>
  );
}
