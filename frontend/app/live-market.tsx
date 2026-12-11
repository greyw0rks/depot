"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Clock3 } from "lucide-react";
import { defaultMarket, type MarketView } from "../lib/view";

const numbers = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export default function LiveMarket() {
  const [markets, setMarkets] = useState<MarketView[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const sync = () => fetch("/api/market?all=true", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Market unavailable");
        setMarkets(await response.json() as MarketView[]);
        setFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    void sync();
    const timer = window.setInterval(() => { void sync(); }, 45_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  const campaigns = markets?.flatMap(market => market.campaigns
    .filter(c => c.closesAt > market.tip.time && BigInt(c.availableUnits) >= BigInt(c.minimum))
    .map(campaign => ({ market, campaign })))
    .sort((a, b) => a.campaign.closesAt - b.campaign.closesAt);
  return campaigns?.length ? <div className="landing-live-grid">
    {campaigns.map(({ market, campaign: c }) => {
      const unit = c.rewardUnit === "lovelace" ? "ADA" : c.rewardUnit === market.rewards.USDC ? "tUSDC" : "base units";
      const amount = BigInt(c.budget);
      const fraction = (amount % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
      const budget = unit === "base units" ? amount.toLocaleString("en")
        : (amount / 1_000_000n).toLocaleString("en") + (fraction ? "." + fraction : "");
      return <article className="landing-market-card" key={c.id}>
        <span>{market.pool.dex}</span><h3>{market.pool.pair}</h3>
        <dl><div><dt>Funded rewards</dt><dd>{budget} {unit}</dd></div>
          <div><dt>LP units available</dt><dd>{BigInt(c.availableUnits).toLocaleString("en")}</dd></div>
          <div><dt>Commitment term</dt><dd>{numbers.format(c.duration / 60_000)} min</dd></div></dl>
        <Link href={"/app?" + new URLSearchParams({ opportunity: c.id, ...(market.pool.id === defaultMarket ? {} : { market: market.pool.id }) }).toString()} className="landing-inline">View opportunity <ArrowRight size={16} aria-hidden /></Link>
      </article>;
    })}
  </div> : <div className="landing-market-empty">
    <span className="landing-stage-icon"><Clock3 size={22} aria-hidden /></span>
    <div role="status"><h3>{failed ? "Market data is temporarily unavailable" : markets ? "No campaigns open for enrollment" : "Loading Preprod campaigns…"}</h3>
      {markets && <p>Open DEPOT to launch a campaign or view past activity.</p>}</div>
    <Link className="landing-button landing-outline" href="/app">Open marketplace <ArrowRight size={16} aria-hidden /></Link>
  </div>;
}
