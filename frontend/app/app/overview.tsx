"use client";

import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, CalendarDays, CircleCheck, Wallet } from "lucide-react";
import { DashboardHero, DashboardRail } from "./dashboard";
import { explorer, type MarketView, type ReportingView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel } from "./display";

const overviewPanels = ["Campaigns", "Positions", "Analytics"] as const;
type OverviewPanel = typeof overviewPanels[number];

const eventLabels = {
  fund: "Campaign funded",
  commit: "Liquidity committed",
  claim: "Rewards claimed",
  redeem: "Position redeemed",
  refund: "Budget refunded",
};

type Props = {
  market?: MarketView;
  catalog: MarketView[];
  marketId: string;
  reporting?: ReportingView;
  reportError: boolean;
  motion: boolean;
  busy: boolean;
  choose: (id: string) => void;
  campaigns: ReactNode;
  poolTools: ReactNode;
  portfolio: () => void;
  activity: () => void;
  reports: () => void;
};

export function Overview({ market, catalog, marketId, reporting, reportError, motion,
  busy, choose, campaigns, poolTools, portfolio, activity, reports }: Props) {
  const [panel, setPanel] = useState<OverviewPanel>("Campaigns");
  const positions = [...(market?.positions ?? [])].sort((a, b) => a.maturesAt - b.maturesAt);
  const locking = positions.find(position => market && position.maturesAt > market.tip.time);
  const locked = positions.reduce((sum, p) => sum + BigInt(p.units), 0n);
  const available = (market?.campaigns ?? []).reduce((sum, campaign) =>
    market && campaign.closesAt > market.tip.time && BigInt(campaign.availableUnits) >= BigInt(campaign.minimum)
      ? sum + BigInt(campaign.availableUnits) : sum, 0n);
  const recent = reporting?.activity.slice(0, 4) ?? [];

  return <div className="overview">
    <DashboardHero title="Overview" motion={motion} metrics={[
      ["Committed liquidity", market ? format.format(locked) + " LP" : "—"],
      ["Remaining open capacity", market ? format.format(available) + " LP" : "—"],
    ]} meta={<>
      <div><Wallet size={17} aria-hidden /><span>Selected pool<strong>{market?.pool.pair ?? "—"}</strong></span></div>
      <div><CircleCheck size={17} aria-hidden /><span>DEX<strong>{market?.pool.dex ?? "—"}</strong></span></div>
    </>} extra={{
      label: "Next maturity", value: locking && market ? timeLabel(locking.maturesAt - market.tip.time) : positions.length ? "Ready to redeem" : "—",
      open: () => setPanel("Positions"),
    }} action={<a className="overview-commit button primary" href="#pools">
      Explore pools <ArrowRight size={15} aria-hidden />
    </a>} />

    <div className="overview-panels">
      <section className="overview-work" aria-label="Overview panels">
        <div className="folder-nav overview-tabs" role="group" aria-label="Overview sections">
          {overviewPanels.map(name => <button type="button" key={name}
            aria-pressed={panel === name} disabled={busy && panel !== name} onClick={() => setPanel(name)}>{name}</button>)}
          <button type="button" disabled={busy} onClick={reports}>Reports <ArrowUpRight size={14} aria-hidden /></button>
        </div>
        <div className="overview-panel motion-panel market-dashboard-panel" hidden={panel !== "Campaigns"}>
          {campaigns}
        </div>
        {(panel === "Positions" || panel === "Analytics") && <div className="overview-panel motion-panel" key={panel}>
          {panel === "Positions" && <>
            <div className="overview-toolbar"><h2>{positions.length} Unredeemed positions</h2>
              <button type="button" className="button neutral" disabled={busy} onClick={portfolio}>Your portfolio <ArrowUpRight size={14} aria-hidden /></button></div>
            {positions.length ? <ul className="overview-positions">{positions.slice(0, 8).map(position => <li key={position.id}>
              <strong>{format.format(BigInt(position.units))} LP</strong>
              <small title={position.id}>{abbreviated(position.id)}</small>
              <time dateTime={new Date(position.maturesAt).toISOString()}>{dateLabel(position.maturesAt)}</time>
            </li>)}</ul> : <p className="overview-empty">No unredeemed positions in this pool.</p>}
          </>}
          {panel === "Analytics" && <>
            <div className="overview-toolbar"><h2>{market?.pool.pair ?? "Pool"} analytics</h2></div>
            {market ? <dl className="overview-analytics">
              <div><dt>Pool ADA reserve</dt><dd>{reward(market.pool.reserveAda, "lovelace", market)}</dd></div>
              <div><dt>Pool LP supply</dt><dd>{format.format(BigInt(market.pool.lpSupply))} LP</dd></div>
              <div><dt>Current network slot</dt><dd>{format.format(market.tip.slot)}</dd></div>
            </dl> : <p className="overview-empty">Pool data is unavailable.</p>}
          </>}
        </div>}
      </section>
      <div className="overview-rail-stack">
        <DashboardRail title="Pools" id="pools">
          <div className="overview-activity-heading"><span>Verified Minswap pools</span><strong>{catalog.length}</strong></div>
          {catalog.length ? <ul className="overview-pool-list">
            {catalog.map(entry => {
              const { pool } = entry;
              const active = pool.id === marketId;
              return <li key={pool.id}>
                <button type="button" className="overview-pool-option" disabled={busy} aria-pressed={active}
                  onClick={() => choose(pool.id)}>
                  <span className="issuer-pair" aria-hidden><i>₳</i><i>{pool.pair.split(" / ")[1]}</i></span>
                  <span><strong>{pool.pair}</strong><small>{reward(pool.reserveAda, "lovelace", entry)} reserve</small></span>
                  {active ? <CircleCheck size={16} aria-hidden /> : <ArrowRight size={16} aria-hidden />}
                </button>
              </li>;
            })}
          </ul> : <p className="overview-empty">Waiting for pool snapshots…</p>}
          {poolTools}
        </DashboardRail>
        <DashboardRail title="Activity">
          <div className="overview-activity-heading"><span><CalendarDays size={16} aria-hidden />Recent transactions</span><strong>{recent.length}</strong></div>
          {recent.length ? <ul className="activity-stack">{recent.map(event => <li key={event.tx} data-tone={event.action}>
            <a href={explorer + "/transaction/" + event.tx} target="_blank" rel="noreferrer">{eventLabels[event.action]} <ArrowUpRight size={15} aria-hidden /></a>
            <time dateTime={new Date(event.time).toISOString()}>{dateLabel(event.time)}</time>
          </li>)}</ul> : <p className="overview-empty">{reportError ? "Activity is temporarily unavailable." :
            reporting ? "No transactions indexed for this pool yet." : "Loading Preprod activity…"}</p>}
          <button type="button" className="button text" disabled={busy} onClick={activity}>All activity <ArrowRight size={14} aria-hidden /></button>
        </DashboardRail>
      </div>
    </div>
  </div>;
}
