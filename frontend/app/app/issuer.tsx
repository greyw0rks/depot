import { useState } from "react";
import { FinancialSummary, type FinancialMetric } from "../financial-summary";
import { ArrowUpRight, CalendarDays, Landmark } from "lucide-react";
import type { MarketView, ReportingView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel, usage } from "./display";
import { IssuerAnalytics } from "./issuer-analytics";

export function IssuerDashboard({ market, markets, addresses, reporting, reportError, busy, retry, reports, refund }: {
  market: MarketView;
  markets: MarketView[];
  addresses?: Set<string>;
  reporting?: ReportingView;
  reportError: string;
  busy: boolean;
  retry: () => void;
  reports: (id?: string) => void;
  refund: (id: string) => void;
}) {
  const [panel, setPanel] = useState<"Campaigns" | "Analytics">("Campaigns");
  if (!addresses) return <section className="empty workspace-card">
    <Landmark size={23} aria-hidden /><div><h2>Connect to see your campaigns</h2><p>Your wallet identifies the campaigns you’ve funded on Preprod.</p></div>
  </section>;

  const live = new Map(market.campaigns.filter((campaign) => addresses.has(campaign.issuer)).map((campaign) => [campaign.id, campaign]));
  const indexed = new Map(reporting?.campaigns.filter((campaign) => addresses.has(campaign.issuer)).map((campaign) => [campaign.id, campaign]));
  const ids = new Set([...live.keys(), ...indexed.keys()]);
  const positions = market.positions.filter((position) => ids.has(position.campaignId));
  const positionCampaigns = new Set(positions.map((position) => position.campaignId));
  const activeIds = new Set([...live.keys(), ...positionCampaigns]);
  const assets = new Map<string, { funded: bigint; paid: bigint; reserved: bigint; lpMillis: bigint }>();
  function totals(unit: string) {
    const existing = assets.get(unit);
    if (existing) return existing;
    const total = { funded: 0n, paid: 0n, reserved: 0n, lpMillis: 0n };
    assets.set(unit, total);
    return total;
  }
  for (const id of ids) {
    const campaign = live.get(id) ?? indexed.get(id)!;
    const total = totals(campaign.rewardUnit);
    total.funded += BigInt(campaign.budget);
    const report = indexed.get(id);
    total.paid += BigInt(report?.grossPaid ?? "0");
    total.lpMillis += BigInt(report?.deliveredLpMillis ?? "0");
  }
  for (const position of positions) {
    totals(position.rewardUnit).reserved += BigInt(position.gross) - BigInt(position.claimed);
  }
  function byAsset(field: "funded" | "paid" | "reserved") {
    if (field !== "reserved" && !reporting) return "—";
    return [...assets].map(([unit, total]) => reward(total[field], unit, market)).join(" · ") || "0";
  }

  const locked = positions.reduce((sum, position) => sum + BigInt(position.units), 0n);
  const maturities = [...positions].sort((a, b) => a.maturesAt - b.maturesAt);
  const metrics: FinancialMetric[] = [
    ["Committed liquidity", format.format(locked) + " LP", "Currently locked"],
    ["Incentive budget", byAsset("funded"), "Original funded budgets"],
    ["Distributed incentives", byAsset("paid"), "Gross rewards, including fees"],
    ["Reserved rewards", byAsset("reserved"), "Outstanding rewards on live positions"],
  ];

  return <>
    <section className="issuer-metrics" aria-labelledby="issuer-overview">
      <h2 id="issuer-overview" className="sr">Campaign overview</h2>
      <FinancialSummary label="Issuer balances for the selected market" metrics={metrics} />
      <p className="issuer-counts">{format.format(activeIds.size)} active campaigns · {format.format(new Set(positions.map(position => position.owner)).size)} active providers</p>
      {reportError ? <div className="callout error" role="alert"><span>Campaign history could not be refreshed. {reportError}</span>
        <button className="button neutral" onClick={retry}>Retry</button></div>
        : !reporting && <p className="market-results" role="status">Loading campaign history…</p>}
    </section>
    <div className="issuer-workspace">
      <div className="issuer-main">
        <div className="folder-nav" aria-label="Issuer dashboard sections" role="group">
          {(["Campaigns", "Analytics"] as const).map(name => <button type="button" key={name}
            aria-pressed={panel === name} aria-controls={name === "Campaigns" ? "issuer-campaign-panel" : "issuer-analysis-panel"}
            onClick={() => setPanel(name)}>{name}</button>)}
          <button type="button" disabled={busy} onClick={() => reports()}>Reports <ArrowUpRight size={14} aria-hidden /></button>
        </div>
        <div id="issuer-campaign-panel" className="issuer-folder" hidden={panel !== "Campaigns"}>
          <section aria-labelledby="issuer-campaigns">
            <div className="section-title"><h2 id="issuer-campaigns">Your campaigns</h2></div>
            {ids.size ? <div className="table-wrap workspace-card" tabIndex={0} role="region" aria-label="Your campaign balances and status"><table>
              <thead><tr><th scope="col">Campaign</th><th scope="col">DEX</th><th scope="col">Capacity</th><th scope="col">Budget</th>
                <th scope="col">Duration</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>{[...ids].map((id) => {
                const current = live.get(id);
                const report = indexed.get(id);
                const campaign = current ?? report!;
                const deposited = current ? BigInt(current.capacity) - BigInt(current.availableUnits) : BigInt(report!.committedUnits);
                const status = current ? current.closesAt > market.tip.time ? "Enrolling" : "Settling" :
                  positionCampaigns.has(id) ? "Settling" : report?.status === "Closed" ? "Closed" : "Indexing";
                return <tr key={id}>
                  <td><button className="button text issuer-report-link" disabled={busy} aria-label={"View report for " + id} onClick={() => reports(id)}>
                    {market.pool.pair} <ArrowUpRight size={14} aria-hidden /></button><small className="mono" title={id}>{abbreviated(id)}</small></td>
                  <td>{market.pool.dex}</td>
                  <td>{usage(deposited, campaign.capacity)}% filled<small>{format.format(BigInt(campaign.capacity))} LP total</small></td>
                  <td>{reward(campaign.budget, campaign.rewardUnit, market)}
                    {current && <small>{reward(current.availableReward, current.rewardUnit, market)} unused</small>}</td>
                  <td>{timeLabel(campaign.duration)}<small>Enrollment ends {dateLabel(campaign.closesAt)}</small></td>
                  <td><span className="tag campaign-status" data-status={status}>{status}</span></td>
                  <td>{current && market.tip.time >= current.closesAt
                    ? <button className="button neutral" disabled={busy} onClick={() => refund(id)}>Refund</button>
                    : <button className="button neutral" disabled={busy} onClick={() => reports(id)}>View report</button>}</td>
                </tr>;
              })}</tbody>
            </table></div> : <div className="empty workspace-card"><Landmark size={23} aria-hidden /><div>
              <h3>{reporting ? "No funded campaigns from this wallet" : "No live campaigns from this wallet"}</h3>
              <p>Use the funding form to start accepting LP commitments.</p></div></div>}
          </section>
        </div>
        <div id="issuer-analysis-panel" className="issuer-folder" hidden={panel !== "Analytics"}>
          {reporting && indexed.size > 0 && <section className="surface workspace-card maturity-panel" aria-labelledby="issuer-spend">
            <div className="section-title"><div><h2 id="issuer-spend">Incentive expenditure</h2><p>Gross payout against funded budgets by reward asset.</p></div></div>
            <dl className="expense-grid">{[...assets].map(([unit, total]) => {
              const paid = usage(total.paid, String(total.funded));
              const cost = total.lpMillis > 0n ? total.paid * 86_400_000n * 1_000_000n / total.lpMillis : undefined;
              return <div key={unit}>
                <dt>{reward(total.paid, unit, market)} paid of {reward(total.funded, unit, market)} funded</dt>
                <dd className="capacity"><progress max={100} value={paid} aria-label={"Share paid of " + reward(total.funded, unit, market)} /></dd>
                <dd>{cost === undefined ? "No indexed LP time yet." : reward(cost, unit, market) + " paid per million delivered LP unit-days"}</dd>
              </div>;
            })}</dl>
          </section>}
          <IssuerAnalytics market={market} markets={markets} reporting={reporting} campaignIds={ids} livePositions={positions} />
        </div>
      </div>
      <section className="issuer-activity" aria-labelledby="issuer-maturities">
        <div className="section-title"><div><h2 id="issuer-maturities">Activity</h2><p>Upcoming maturities and unredeemed positions.</p></div>
          <CalendarDays size={22} aria-hidden /></div>
        {maturities.length ? <ul className="maturity-list">{maturities.slice(0, 5).map((position) => <li key={position.id}>
          <div><strong>{format.format(BigInt(position.units))} LP</strong><small title={position.campaignId}>{abbreviated(position.campaignId)}</small></div>
          <div><time dateTime={new Date(position.maturesAt).toISOString()}>{dateLabel(position.maturesAt)}</time>
            <small>{position.maturesAt <= market.tip.time ? "Awaiting redemption" : "Locked"}</small></div>
        </li>)}</ul> : <p>No unredeemed positions.</p>}
        {maturities.length > 5 && <p className="market-results">Showing five of {format.format(maturities.length)} unredeemed positions.</p>}
      </section>
    </div>
  </>;
}
