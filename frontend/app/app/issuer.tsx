import { useState, type ReactNode } from "react";
import { DashboardHero, DashboardRail, type DashboardMetric } from "./dashboard";
import { ArrowUpRight, Grid2X2, Landmark, Layers3, List, Search, Users } from "lucide-react";
import { explorer, type MarketView, type ReportingView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel, usage } from "./display";
import { IssuerAnalytics } from "./issuer-analytics";

const eventLabels = {
  fund: "Campaign funded",
  commit: "Liquidity committed",
  claim: "Rewards claimed",
  redeem: "Position redeemed",
  refund: "Budget refunded",
};

export function IssuerDashboard({ market, markets, addresses, reporting, reportError, busy, retry, reports, refund, motion, meta, action }: {
  market: MarketView;
  markets: MarketView[];
  addresses?: Set<string>;
  reporting?: ReportingView;
  reportError: string;
  busy: boolean;
  retry: () => void;
  reports: (id?: string) => void;
  refund: (id: string) => void;
  motion: boolean;
  meta: ReactNode;
  action: ReactNode;
}) {
  const [panel, setPanel] = useState<"Campaigns" | "Analytics">("Campaigns");
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const live = new Map(market.campaigns.filter((campaign) => addresses?.has(campaign.issuer)).map((campaign) => [campaign.id, campaign]));
  const indexed = new Map(reporting?.campaigns.filter((campaign) => addresses?.has(campaign.issuer)).map((campaign) => [campaign.id, campaign]));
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
  const metrics: DashboardMetric[] = [
    ["Committed liquidity", addresses ? format.format(locked) + " LP" : "—"],
    ["Incentive budget", byAsset("funded"), "Original funded budgets"],
    ["Distributed incentives", byAsset("paid"), "Gross rewards, including fees"],
    ["Reserved rewards", addresses ? byAsset("reserved") : "—", "Outstanding rewards on live positions"],
  ];

  const providerCount = new Set(positions.map(position => position.owner)).size;
  const recent = (reporting?.activity ?? []).filter(row => ids.has(row.campaignId))
    .sort((a, b) => b.time - a.time).slice(0, 4);
  const [base, quote] = market.pool.pair.split(" / ");
  const search = query.trim().toLowerCase();
  const rows = [...ids].map(id => {
    const current = live.get(id);
    const report = indexed.get(id);
    const campaign = current ?? report!;
    const deposited = current ? BigInt(current.capacity) - BigInt(current.availableUnits) : BigInt(report!.committedUnits);
    const status = current ? current.closesAt > market.tip.time ? "Enrolling" : "Settling" :
      positionCampaigns.has(id) ? "Settling" : report?.status === "Closed" ? "Closed" : "Indexing";
    return { id, current, campaign, filled: usage(deposited, campaign.capacity), status };
  }).filter(row => [row.id, market.pool.pair, market.pool.dex, row.status].some(value => value.toLowerCase().includes(search)));

  return <>
    <DashboardHero title="Business" metrics={metrics} motion={motion} action={action} meta={<>
      {meta}
      <div><Layers3 size={17} aria-hidden /><span>Active campaigns<strong>{addresses ? format.format(activeIds.size) : "—"}</strong></span></div>
      <div><Users size={17} aria-hidden /><span>Active providers<strong>{addresses ? format.format(providerCount) : "—"}</strong></span></div>
    </>} />
    {reportError ? <div className="callout error" role="alert"><span>Campaign history could not be refreshed. {reportError}</span>
      <button className="button neutral" onClick={retry}>Retry</button></div>
      : addresses && !reporting && <p className="market-results" role="status">Loading campaign history…</p>}
    <div className="overview-panels motion-enter">
      <div className="issuer-main">
        <div className="folder-nav" aria-label="Issuer dashboard sections" role="group">
          {(["Campaigns", "Analytics"] as const).map(name => <button type="button" key={name}
            aria-pressed={panel === name} aria-controls={name === "Campaigns" ? "issuer-campaign-panel" : "issuer-analysis-panel"}
            onClick={() => setPanel(name)}>{name}</button>)}
          <button type="button" disabled={busy} onClick={() => reports()}>Reports <ArrowUpRight size={14} aria-hidden /></button>
        </div>
        <div id="issuer-campaign-panel" className="overview-panel motion-panel" hidden={panel !== "Campaigns"}>
          <section aria-labelledby="issuer-campaigns">
            <div className="issuer-toolbar flex flex-wrap items-center gap-3">
              <h2 id="issuer-campaigns">Your campaigns</h2>
              {ids.size > 0 && <>
                <label className="issuer-search relative min-w-0 flex-1">
                  <span className="sr">Search your campaigns</span><Search size={16} aria-hidden />
                  <input type="search" placeholder="Search by ID or status" value={query} onChange={event => setQuery(event.target.value)} />
                </label>
                <div className="issuer-layout flex items-center gap-1" role="group" aria-label="Issuer campaign layout">
                  <button className="icon-button" type="button" aria-label="Campaign grid" aria-pressed={layout === "grid"}
                    onClick={() => setLayout("grid")}><Grid2X2 size={17} /></button>
                  <button className="icon-button" type="button" aria-label="Campaign list" aria-pressed={layout === "list"}
                    onClick={() => setLayout("list")}><List size={18} /></button>
                </div>
              </>}
            </div>
            {!addresses ? <div className="empty workspace-card"><Landmark size={23} aria-hidden />
              <div><h3>Connect to see your campaigns</h3><p>Your wallet identifies the campaigns you’ve funded on Preprod.</p></div></div>
              : ids.size === 0 ? <div className="empty workspace-card"><Landmark size={23} aria-hidden /><div>
              <h3>{reporting ? "No funded campaigns from this wallet" : "No live campaigns from this wallet"}</h3>
              <p>Funded campaigns for this wallet will appear here.</p></div></div>
              : rows.length === 0 ? <p role="status">No campaigns match your search.</p> :
              <div className={layout === "grid" ? "issuer-cards grid gap-2.5 md:grid-cols-2" : "issuer-cards issuer-list grid gap-2.5"}>
                {rows.map(({ id, current, campaign, filled, status }) => <article className="issuer-card grid content-start gap-3" key={id}>
                  <header className="flex flex-wrap items-start gap-2">
                    <span className="issuer-pair" aria-hidden><i>{base === "ADA" ? "₳" : base}</i><i>{quote}</i></span>
                    <div className="min-w-0 flex-1"><h3>{market.pool.pair}</h3><p>{market.pool.dex} · <span className="mono" title={id}>{abbreviated(id)}</span></p></div>
                    <span className="tag campaign-status" data-status={status}>{status}</span>
                  </header>
                  <dl className="issuer-card-terms grid grid-cols-2 gap-2">
                    <div><dt>Reward budget</dt><dd>{reward(campaign.budget, campaign.rewardUnit, market)}</dd>
                      {current && <small>{reward(current.availableReward, current.rewardUnit, market)} unused</small>}</div>
                    <div><dt>Lock period</dt><dd>{timeLabel(campaign.duration)}</dd></div>
                  </dl>
                  <div className="capacity">
                    <progress max={100} value={filled} aria-label={"Percentage of campaign LP capacity filled for " + abbreviated(id)} />
                    <div><span>{format.format(BigInt(campaign.capacity))} LP capacity</span><span>{filled}% filled</span></div>
                  </div>
                  <footer className="flex flex-wrap items-center justify-between gap-2">
                    <small>Enrollment ends <time dateTime={new Date(campaign.closesAt).toISOString()}>{dateLabel(campaign.closesAt)}</time></small>
                    <div className="flex flex-wrap gap-1.5">
                      <button className="button neutral" disabled={busy} onClick={() => reports(id)}>View report <ArrowUpRight size={14} aria-hidden /></button>
                      {current && market.tip.time >= current.closesAt && <button className="button primary" disabled={busy}
                        onClick={() => refund(id)}>Refund</button>}
                    </div>
                  </footer>
                </article>)}
              </div>}
          </section>
        </div>
        <div id="issuer-analysis-panel" className="overview-panel motion-panel" hidden={panel !== "Analytics"}>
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
          {addresses ? <IssuerAnalytics market={market} markets={markets} reporting={reporting} campaignIds={ids} livePositions={positions} /> : <p className="overview-empty">Connect a wallet to see your campaign analytics.</p>}
        </div>
      </div>
      <DashboardRail title="Activity">
        <div className="activity-group">
          <h3>Position maturities <span>{format.format(maturities.length)}</span></h3>
          {maturities.length ? <ul className="activity-stack">{maturities.slice(0, 4).map((position) => <li key={position.id} data-tone="pending">
            <strong>{format.format(BigInt(position.units))} LP</strong>
            <span>{position.maturesAt <= market.tip.time ? "Ready to redeem" : "Locked"}</span>
            <time dateTime={new Date(position.maturesAt).toISOString()}>{dateLabel(position.maturesAt)}</time>
          </li>)}</ul> : <p>No unredeemed positions.</p>}
        </div>
        <div className="activity-group">
          <h3>Recent transactions</h3>
          {recent.length ? <ul className="activity-stack">{recent.map(event => <li key={event.tx} data-tone={event.action}>
            <a href={explorer + "/transaction/" + event.tx} target="_blank" rel="noreferrer">
              {eventLabels[event.action]} <ArrowUpRight size={15} aria-hidden />
            </a>
            <time dateTime={new Date(event.time).toISOString()}>{dateLabel(event.time)}</time>
          </li>)}</ul> : <p>{reportError ? "Transaction history unavailable." : reporting ? "No indexed transactions for this wallet." : addresses ? "Loading transaction history…" : "Connect to see issuer activity."}</p>}
        </div>
      </DashboardRail>
    </div>
  </>;
}
