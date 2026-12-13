import type { MarketView } from "../../lib/view";

export const format = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function abbreviated(value: string, length = 9) {
  return value.slice(0, length) + "…" + value.slice(-5);
}

export function dateLabel(time: number) {
  return date.format(time) + " UTC";
}

export function timeLabel(ms: number) {
  const minutes = ms / 60_000;
  if (minutes < 1) return format.format(ms / 1000) + " sec";
  if (minutes < 60) return format.format(minutes) + " min";
  if (minutes < 1440) return decimal.format(minutes / 60) + " hr";
  return decimal.format(minutes / 1440) + " days";
}

export function reward(amount: string | bigint, unit: string, market: Pick<MarketView, "rewards">) {
  const n = BigInt(amount);
  const label = unit === "lovelace" ? "ADA" : unit === market.rewards.USDC ? "tUSDC" : "";
  if (!label) return format.format(n) + " units";
  const fraction = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return format.format(n / 1_000_000n) + (fraction ? "." + fraction : "") + " " + label;
}

export function usage(used: bigint, capacity: string) {
  const total = BigInt(capacity);
  return total > 0n ? Number(used * 1000n / total) / 10 : 0;
}
