import { useState } from "react";
import { BadgeCheck, CircleX, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageTitle, Panel, TxLink } from "@/components/mark";
import { addressUrl, checkDisclosure, type CheckedPayment } from "@/lib/store";
import { short, tusd, when } from "@/lib/format";
import { disclosureFromJson, type DisclosurePackage } from "@unseen/core";

const CHECKS = [
  { title: "The payment was announced on chain", body: "The transaction in the file holds an Unseen announcement for this exact one-time address, made by UnseenPay as the money moved." },
  { title: "The secret matches the announcement", body: "The per-payment secret in the file reproduces the announcement's view tag. A guessed or edited secret fails here." },
  { title: "The address belongs to this recipient", body: "The recipient's published key plus that secret derives this one-time address. Claiming someone else's payment would mean breaking elliptic curves." },
];

function Checks({ result }: { result: { registryMatches: boolean; payments: CheckedPayment[] } | null }) {
  const n = result?.payments.length ?? 0;
  const ok = result?.payments.filter((p) => p.ok).length ?? 0;
  return (
    <Panel className="p-0">
      <div className="border-b px-5 py-3">
        <h2 className="font-medium">What gets checked</h2>
        <p className="text-sm text-muted-foreground">You learn the payments in the file. Nothing about any other payment to the same person.</p>
      </div>
      <ol>
        {CHECKS.map((c, i) => (
          <li key={c.title} className="flex gap-4 border-b px-5 py-4 last:border-b-0">
            <span className="figure flex size-7 shrink-0 items-center justify-center rounded-md border text-sm text-muted-foreground">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{c.title}</span>
                {result && <span className={`figure text-xs ${ok === n && result.registryMatches ? "text-mint" : "text-muted-foreground"}`}>{ok}/{n} passed</span>}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{c.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function VerifyPage() {
  const [file, setFile] = useState<DisclosurePackage | null>(null);
  const [result, setResult] = useState<{ registryMatches: boolean; payments: CheckedPayment[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const open = async (f: File) => {
    setError(null);
    setResult(null);
    try {
      const d = disclosureFromJson(await f.text());
      setFile(d);
      setChecking(true);
      setResult(await checkDisclosure(d));
    } catch (e) {
      setFile(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const verified = result?.payments.filter((p) => p.ok) ?? [];
  const total = verified.reduce((s, p) => s + (p.amount ?? 0n), 0n);
  const allGood = !!result && result.registryMatches && verified.length === result.payments.length;

  return (
    <>
      <PageTitle title="Verify">Open a disclosure file. Every payment in it is checked against Aevum, using public data only.</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Panel className="grid content-start gap-4">
          <label
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-input px-4 py-10 text-center text-sm text-muted-foreground transition-colors hover:bg-muted/60 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) open(f);
            }}
          >
            <Upload className="size-5" strokeWidth={1.5} />
            <span>Drop a disclosure file, or choose one</span>
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} data-testid="verify-file" />
          </label>
          {error && <p className="text-sm text-refuse">{error}</p>}
          {file && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-faint">Label</dt>
              <dd>{file.label}</dd>
              <dt className="text-faint">Recipient</dt>
              <dd>
                <a className="figure hover:text-mint" href={addressUrl(file.recipient.registrant)} target="_blank" rel="noreferrer">
                  {short(file.recipient.registrant, 10, 8)}
                </a>
              </dd>
              <dt className="text-faint">Made</dt>
              <dd>{new Date(file.createdAt).toLocaleString("en-GB")}</dd>
            </dl>
          )}
        </Panel>

        <div className="grid content-start gap-4">
          {checking && <Panel className="text-sm text-muted-foreground">Checking each payment on Aevum</Panel>}
          {result && (
            <Panel className={allGood ? "border-mint/30" : "border-refuse/30"} data-testid="verdict">
              <div className="flex items-start gap-3">
                {allGood ? <BadgeCheck className="mt-1 size-5 text-mint" strokeWidth={1.5} /> : <CircleX className="mt-1 size-5 text-refuse" strokeWidth={1.5} />}
                <div>
                  <div className="text-lg font-medium">
                    {allGood ? `${verified.length} of ${result.payments.length} payments verified` : `${verified.length} of ${result.payments.length} payments verified`}
                  </div>
                  <div className="figure mt-1 text-2xl text-mint">{tusd(total)} tUSD8</div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {result.registryMatches
                      ? "The key in this file is the one this recipient published, so these payments belong to them."
                      : "The key in this file is not the one this recipient published. Treat every payment in it as unproven."}
                  </p>
                </div>
              </div>
            </Panel>
          )}
          {result && (
            <Panel className="p-0">
              <ul data-testid="verify-list">
                {result.payments.map((p) => (
                  <li key={p.stealthAddress} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-5 py-3 text-sm last:border-b-0">
                    {p.ok ? <BadgeCheck className="size-4 text-mint" strokeWidth={1.5} /> : <CircleX className="size-4 text-refuse" strokeWidth={1.5} />}
                    <span className="w-28 text-muted-foreground">{p.timestamp ? when(p.timestamp) : "-"}</span>
                    <span className="figure w-28">{short(p.stealthAddress)}</span>
                    <span className="figure w-24 text-right">{p.amount !== undefined ? tusd(p.amount) : "-"}</span>
                    <span className="min-w-0 flex-1 text-muted-foreground">{p.ok ? p.memo ?? "" : p.reason}</span>
                    <TxLink hash={p.txHash} label="Transaction" />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Checks result={result} />
        </div>
      </div>
    </>
  );
}
