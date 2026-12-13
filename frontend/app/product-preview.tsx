"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, ChartNoAxesColumnIncreasing, CircleCheck, Landmark, Layers3, Radio } from "lucide-react";
import { FinancialSummary } from "./financial-summary";
import { AmbientScene } from "./ambient-scene";

const report = "/app?campaign=43ee5047614a7db94b60dcd508ce3985f98b34a379ad67423ab5322d52175a47";
const offers = [
  { name: "Provider A", amount: 1800, term: 30 },
  { name: "Provider B", amount: 1500, term: 21 },
  { name: "Provider C", amount: 2100, term: 45 },
];
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

export function ProductPreview() {
  return <section className="product-preview motion-stage motion-enter" aria-labelledby="preview-title">
    <AmbientScene />
    <header><h2 id="preview-title"><Layers3 size={18} aria-hidden /> Liquidity overview</h2><span>Illustrative preview</span></header>
    <FinancialSummary label="Example financial breakdown" metrics={[
      ["Committed liquidity", "$284,750", "Example value across two markets"],
      ["Reserved rewards", "$24,000", "Example rewards allocated to commitments"],
      ["Available incentives", "$16,000", "Example budget still available to allocate"],
    ]} />
    <div className="preview-workspace">
      <div><h3>Campaigns</h3><ul>
        <li><span className="preview-pool" aria-hidden>₳</span><span>ADA / MIN<small>Minswap V2</small></span><strong>$120,000</strong></li>
        <li><span className="preview-pool" aria-hidden>₳</span><span>ADA / INDY<small>Minswap V2</small></span><strong>$164,750</strong></li>
      </ul></div>
      <aside aria-label="Example activity"><h3>Activity</h3>
        <p><Radio size={15} aria-hidden /> Commitment received</p>
        <p><CircleCheck size={15} aria-hidden /> Rewards distributed</p>
      </aside>
    </div>
    <Link className="landing-inline" href={report}>Open a Preprod settlement <ArrowUpRight size={15} aria-hidden /></Link>
  </section>;
}

export function ProductShowcase() {
  const [selected, select] = useState(0);
  const offer = offers[selected];
  return <div className="product-bento">
    <article id="procurement">
      <h3><Layers3 size={19} aria-hidden /> Competitive procurement</h3>
      <p>Illustrative quotes for a $50,000 liquidity commitment.</p>
      <div className="offer-options" role="group" aria-label="Example provider quotes">
        {offers.map((quote, index) => <button key={quote.name} type="button" aria-pressed={selected === index}
          onClick={() => select(index)}>{quote.name}</button>)}
      </div>
      <p className="comparison-value" aria-live="polite"><strong>{usd.format(offer.amount)}</strong> for {offer.term} days
        <small>{usd.format(offer.amount / offer.term)} per day</small></p>
    </article>
    <article id="treasury">
      <h3><Landmark size={19} aria-hidden /> Treasury</h3>
      <p>Illustrative reward budget</p>
      <FinancialSummary label="Example treasury budget" metrics={[
        ["Funded", "$40,000", "Total incentive budget"],
        ["Reserved", "$24,000", "Allocated to commitments"],
        ["Available", "$16,000", "Ready to allocate"],
      ]} />
    </article>
    <article id="intelligence">
      <h3><ChartNoAxesColumnIncreasing size={19} aria-hidden /> Market intelligence</h3>
      <p>See pool depth and estimated price impact for supported Preprod markets.</p>
      <Link className="landing-inline" href="/app?view=issuer">Open issuer analytics <ArrowUpRight size={15} aria-hidden /></Link>
    </article>
    <article id="terminal">
      <h3>Institutional terminal</h3>
      <p>Use the Terminal theme to see more market and campaign data at once.</p>
      <Link className="landing-inline" href="/app?theme=terminal">Open Terminal theme <ArrowUpRight size={15} aria-hidden /></Link>
    </article>
  </div>;
}

export function PricingCalculator() {
  const [amount, setAmount] = useState("10000");
  const valid = /^\d{1,12}(\.\d{1,2})?$/.test(amount);
  const estimate = valid ? usd.format((Number(amount) * 0.03)) : "—";
  return <div className="pricing-calculator">
    <label htmlFor="estimate-budget">Gross rewards distributed (USD equivalent)</label>
    <input id="estimate-budget" inputMode="decimal" type="text" value={amount}
      onChange={event => setAmount(event.target.value)} aria-describedby="estimate-note" />
    <p>Estimated campaign fee <output htmlFor="estimate-budget">{estimate}</output></p>
    <small id="estimate-note">Illustration at 3%. The fee is collected in the reward asset. On-chain previews show network fees and any ADA top-ups separately.</small>
  </div>;
}
