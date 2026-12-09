import { formatUnits, parseUnits } from "viem";

/** tUSD8 has 6 decimals. Always two places, grouped: 1,250.00 */
export function tusd(units: bigint | null | undefined): string {
  if (units === null || units === undefined) return "-";
  const [i, f = ""] = formatUnits(units, 6).split(".");
  return `${BigInt(i).toLocaleString("en-US")}.${(f + "00").slice(0, Math.max(2, f.replace(/0+$/, "").length))}`;
}

export function tqday(wei: bigint | null | undefined): string {
  if (wei === null || wei === undefined) return "-";
  return Number(formatUnits(wei, 18)).toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function parseTusd(input: string): bigint | null {
  const s = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{0,6})?$/.test(s)) return null;
  return parseUnits(s, 6);
}

export function short(a: string | null | undefined, head = 6, tail = 4): string {
  if (!a) return "-";
  return `${a.slice(0, head)}…${a.slice(-tail)}`;
}

export function when(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function month(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString("en-GB", { month: "long", year: "numeric" });
}
