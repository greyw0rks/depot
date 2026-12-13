import { ArrowRight, Boxes } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { CampaignView, MarketView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel, usage } from "./display";

const comparisonKey = "depot-preprod-comparison";
type Opportunity = { market: MarketView; campaign: CampaignView };

function storedComparison() {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(comparisonKey) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^[a-f0-9]{64}$/.test(id)) : [];
  } catch {
    return [];
  }
}

export function Marketplace({ markets, selected, busy, loading, unavailable, select, create, commitment }: {
  markets: MarketView[];
  selected?: string;
  busy: boolean;
  loading: boolean;
  unavailable: boolean;
  select: (market: MarketView, campaign: CampaignView) => void;
  create: () => void;
  commitment: ReactNode;
}) {
  const [compare, setCompare] = useState<string[]>([]);

  useEffect(() => {
    setCompare(storedComparison().slice(0, 3));
  }, []);

  function updateComparison(ids: string[]) {
    setCompare(ids);
    try { sessionStorage.setItem(comparisonKey, JSON.stringify(ids)); } catch { /* Keep the in-memory comparison. */ }
  }

  const open = markets.flatMap(market => market.campaigns
    .filter(campaign => campaign.closesAt > market.tip.time && BigInt(campaign.availableUnits) >= BigInt(campaign.minimum))
    .map(campaign => ({ market, campaign })))
    .sort((a, b) => a.campaign.closesAt - b.campaign.closesAt);
  const compared = open.filter(({ campaign }) => compare.includes(campaign.id));
  function controls({ market, campaign }: Opportunity) {
    const comparing = compare.includes(campaign.id);
    return <div className="workspace-actions">
      <label className="compare-choice"><input type="checkbox" checked={comparing} disabled={!comparing && compare.length >= 3}
        aria-label={"Compare campaign " + abbreviated(campaign.id)} onChange={() => {
          updateComparison(comparing ? compare.filter(id => id !== campaign.id) : [...compare, campaign.id]);
        }} />Compare</label>
      <button className="button neutral" disabled={busy} aria-expanded={selected === campaign.id} aria-controls={selected === campaign.id ? "commitment-terms" : undefined}
        onClick={() => select(market, campaign)}>View terms <ArrowRight size={15} aria-hidden /></button>
    </div>;
  }

  return <section aria-label="Campaign opportunities">
    {unavailable && <p className="market-results" role="status">Some markets could not be refreshed.</p>}
    {loading && markets.length === 0 ? <section className="skeleton" aria-busy="true" aria-label="Loading funded campaigns" /> : open.length === 0 ? <div className="empty workspace-card">
      <Boxes size={23} aria-hidden /><div>
        <h3>{unavailable ? "No open campaigns in the available markets" : "No campaigns are open"}</h3>
        <p>New campaigns appear here once the issuer funds an open enrollment window.</p>
      </div>
      <button className="button text" disabled={busy} onClick={create}>Become an Issuer <ArrowRight size={17} aria-hidden /></button>
    </div> : <>
      {compare.length > 0 && <section className="surface workspace-card comparison" aria-label="Campaign comparison">
        <div className="section-title"><div><h3>Compare campaigns</h3><p>Select up to three open campaigns.</p></div>
          <button className="button text" onClick={() => updateComparison([])}>Clear comparison</button></div>
        {compared.length > 0 && <CampaignTable opportunities={compared} />}
        {compared.length < compare.length && <p>Some selected campaigns are closed or temporarily unavailable.</p>}
      </section>}
      <div className="opportunity-grid">{open.map(({ market, campaign }) => <article className="workspace-card opportunity-card" key={campaign.id}>
        <div className="opportunity-top"><div><h3>{market.pool.pair}</h3><p>{market.pool.dex} · <span className="mono" title={campaign.id}>{abbreviated(campaign.id)}</span></p></div>
          <span className="tag">Verified pool</span></div>
        <p className="opportunity-budget"><strong>{reward(campaign.budget, campaign.rewardUnit, market)}</strong> Funded reward budget</p>
        <Capacity campaign={campaign} />
        <dl className="opportunity-terms">
          <div><dt>Lock period</dt><dd>{timeLabel(campaign.duration)}</dd></div>
          <div><dt>Minimum</dt><dd>{format.format(BigInt(campaign.minimum))} LP</dd></div>
          <div><dt>Enrollment closes</dt><dd>{dateLabel(campaign.closesAt)}</dd></div>
        </dl>
        {controls({ market, campaign })}
      </article>)}</div>
      {commitment}
    </>}
    <details className="workspace-card market-risk">
      <summary>Eligibility and risks</summary>
      <p>Only LP tokens from a campaign’s verified Minswap V2 pool qualify. Rewards accrue at the campaign’s fixed rate. Your LP tokens stay locked until maturity. Their value can change with pool prices, and providing liquidity can result in impermanent loss.</p>
    </details>
  </section>;
}

function Capacity({ campaign }: { campaign: CampaignView }) {
  const used = usage(BigInt(campaign.capacity) - BigInt(campaign.availableUnits), campaign.capacity);
  return <div className="capacity">
    <div><span>{format.format(BigInt(campaign.availableUnits))} LP available</span><span>{used}% filled</span></div>
    <progress value={used} max={100} aria-label="Campaign capacity filled" />
  </div>;
}

function CampaignTable({ opportunities }: { opportunities: Opportunity[] }) {
  return <div className="table-wrap workspace-card" tabIndex={0} role="region" aria-label="Compared campaign terms"><table>
    <thead><tr><th scope="col">Campaign</th><th scope="col">Funded budget</th><th scope="col">Rewards left</th><th scope="col">Capacity</th>
      <th scope="col">Lock period</th><th scope="col">Minimum</th><th scope="col">Enrollment closes</th></tr></thead>
    <tbody>{opportunities.map(({ market, campaign }) => <tr key={campaign.id}>
      <td><strong>{market.pool.pair}</strong><small>{market.pool.dex} · Verified</small><small className="mono" title={campaign.id}>{abbreviated(campaign.id)}</small></td>
      <td>{reward(campaign.budget, campaign.rewardUnit, market)}</td><td>{reward(campaign.availableReward, campaign.rewardUnit, market)}</td>
      <td><Capacity campaign={campaign} /></td><td>{timeLabel(campaign.duration)}</td><td>{format.format(BigInt(campaign.minimum))} LP</td>
      <td>{dateLabel(campaign.closesAt)}</td>
    </tr>)}</tbody>
  </table></div>;
}
