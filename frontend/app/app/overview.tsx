"use client";

import { useState } from "react";
import { ArrowRight, ArrowUpRight, CalendarDays, CircleCheck, Clock3, Grid2X2, Layers3, List, Radio, Search, Wallet } from "lucide-react";
import { AmbientScene } from "../ambient-scene";
import { explorer, type CampaignView, type MarketChoice, type MarketView, type ReportingView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel, usage } from "./display";
import "./overview.css";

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
  choices: MarketChoice[];
  marketId: string;
  reporting?: ReportingView;
  reportError: boolean;
  catalogIncomplete: boolean;
  motion: boolean;
  busy: boolean;
  choose: (id: string) => void;
  browse: () => void;
  portfolio: () => void;
  activity: () => void;
  reports: () => void;
  select: (market: MarketView, campaign: CampaignView) => void;
};

export function Overview({ market, catalog, choices, marketId, reporting, reportError, catalogIncomplete, motion,
  busy, choose, browse, portfolio, activity, reports, select }: Props) {
  const [panel, setPanel] = useState<"Campaigns" | "Positions" | "Analytics">("Campaigns");
  const [metric, setMetric] = useState<"locked" | "available">("locked");
  const [list, setList] = useState(false);
  const [query, setQuery] = useState("");
  const positions = [...(market?.positions ?? [])].sort((a, b) => a.maturesAt - b.maturesAt);
  const locking = positions.find(position => market && position.maturesAt > market.tip.time);
  const open = catalog.flatMap(entry => entry.campaigns
    .filter(c => c.closesAt > entry.tip.time && BigInt(c.availableUnits) >= BigInt(c.minimum))
    .map(campaign => ({ entry, campaign }))).sort((a, b) => a.campaign.closesAt - b.campaign.closesAt);
  const matches = open.filter(({ entry, campaign }) =>
    (entry.pool.pair + " " + entry.pool.dex + " " + campaign.id).toLowerCase().includes(query.trim().toLowerCase()));
  const locked = positions.reduce((sum, p) => sum + BigInt(p.units), 0n);
  const available = open.filter(({ entry }) => entry.pool.id === marketId)
    .reduce((sum, { campaign }) => sum + BigInt(campaign.availableUnits), 0n);
  const recent = reporting?.activity.slice(0, 4) ?? [];
  const value = market ? format.format(metric === "locked" ? locked : available) : "—";

  return <div className="overview">
    <section className="overview-hero motion-stage" aria-labelledby="overview-title">
      {motion && <AmbientScene className="workspace-wave" />}
      <h1 id="overview-title">Overview</h1>
      <div className="overview-readout">
        <div className="overview-total">
          <span className="overview-icon" aria-hidden><Layers3 size={24} /></span>
          <div aria-live="polite">
            <p>{metric === "locked" ? "Committed liquidity" : "Remaining open capacity"}</p>
            <div key={metric} className="overview-amount motion-enter"><strong>{value}</strong><small>LP</small></div>
          </div>
        </div>
        <div className="overview-meta">
          <label><Wallet size={17} aria-hidden /><span>Selected pool<select aria-label="Preprod market" value={marketId}
            disabled={busy || !choices.length} onChange={event => choose(event.target.value)}>
            {choices.length ? choices.map(({ id, pair }) => <option key={id} value={id}>{pair}</option>) : <option value={marketId}>Loading pool…</option>}
          </select></span></label>
          <div><Radio size={17} aria-hidden /><span>Network<strong>Cardano Preprod</strong></span></div>
          <div><CircleCheck size={17} aria-hidden /><span>DEX<strong>{market?.pool.dex ?? "—"}</strong></span></div>
        </div>
      </div>
      <div className="overview-allocation" role="group" aria-label="LP allocation for the selected pool">
        <button type="button" className="overview-segment" data-tone="locked" aria-pressed={metric === "locked"}
          onClick={() => setMetric("locked")}><span>Locked now</span><strong><CircleCheck size={15} aria-hidden />{market ? format.format(locked) + " LP" : "—"}</strong></button>
        <button type="button" className="overview-segment" data-tone="available" aria-pressed={metric === "available"}
          onClick={() => setMetric("available")}><span>Open capacity</span><strong><Layers3 size={15} aria-hidden />{market ? format.format(available) + " LP" : "—"}</strong></button>
        <button type="button" className="overview-segment" data-tone="maturity" onClick={() => setPanel("Positions")}>
          <span>Next maturity</span><strong><Clock3 size={15} aria-hidden />{locking && market ? timeLabel(locking.maturesAt - market.tip.time) : "—"}</strong></button>
        <button type="button" className="overview-commit button primary" disabled={busy} onClick={browse}>Explore markets <ArrowRight size={15} aria-hidden /></button>
      </div>
    </section>

    <div className="overview-panels">
      <section className="overview-work" aria-label="Overview panels">
        <div className="folder-nav overview-tabs" role="group" aria-label="Overview sections">
          {(["Campaigns", "Positions", "Analytics"] as const).map(name => <button type="button" key={name}
            aria-pressed={panel === name} onClick={() => setPanel(name)}>{name}</button>)}
          <button type="button" disabled={busy} onClick={reports}>Reports <ArrowUpRight size={14} aria-hidden /></button>
        </div>
        <div className="overview-panel motion-panel" key={panel}>
          {panel === "Campaigns" && <>
            <div className="overview-toolbar">
              <h2><strong>{open.length}</strong> Open campaigns</h2>
              <label className="overview-search"><Search size={15} aria-hidden /><span className="sr">Search campaigns</span>
                <input type="search" value={query} placeholder="Search campaigns" onChange={event => setQuery(event.target.value)} /></label>
              <div className="overview-views" role="group" aria-label="Campaign layout">
                <button type="button" className="icon-button" aria-label="Grid view" aria-pressed={!list} onClick={() => setList(false)}><Grid2X2 size={16} /></button>
                <button type="button" className="icon-button" aria-label="List view" aria-pressed={list} onClick={() => setList(true)}><List size={17} /></button>
              </div>
            </div>
            {catalogIncomplete && <p className="overview-empty" role="status">Loading all market snapshots…</p>}
            {matches.length ? <div className={"overview-cards" + (list ? " overview-list" : "")}>
              {matches.map(({ entry, campaign }) => {
                const paid = usage(BigInt(campaign.capacity) - BigInt(campaign.availableUnits), campaign.capacity);
                return <article className="overview-card issuer-card" key={campaign.id}>
                  <header><span className="issuer-pair" aria-hidden><i>₳</i><i>{entry.pool.pair.split(" / ")[1]}</i></span>
                    <div><h3>{entry.pool.pair}</h3><p>{entry.pool.dex} · <span className="mono" title={campaign.id}>{abbreviated(campaign.id)}</span></p></div></header>
                  <div className="overview-card-budget"><strong>{reward(campaign.budget, campaign.rewardUnit, entry)}</strong>
                    <small>{timeLabel(campaign.duration)} lock</small></div>
                  <div className="capacity"><progress max={100} value={paid} aria-label="Campaign capacity filled" />
                    <div><span>{format.format(BigInt(campaign.availableUnits))} LP left</span><span>{paid}% filled</span></div></div>
                  <button className="button neutral" type="button" disabled={busy} onClick={() => select(entry, campaign)}>
                    View terms <ArrowUpRight size={14} aria-hidden /></button>
                </article>;
              })}
            </div> : !catalogIncomplete && <p className="overview-empty">{open.length ? "No matching campaigns." : "No campaigns are enrolling right now."}</p>}
          </>}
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
        </div>
      </section>
      <aside className="overview-activity" aria-labelledby="overview-activity-title">
        <div className="overview-activity-tab"><h2 id="overview-activity-title">Activity</h2></div>
        <div className="overview-panel">
          <div className="overview-activity-heading"><span><CalendarDays size={16} aria-hidden />Recent transactions</span><strong>{recent.length}</strong></div>
          {recent.length ? <ul className="activity-stack">{recent.map(event => <li key={event.tx} data-tone={event.action}>
            <a href={explorer + "/transaction/" + event.tx} target="_blank" rel="noreferrer">{eventLabels[event.action]} <ArrowUpRight size={15} aria-hidden /></a>
            <time dateTime={new Date(event.time).toISOString()}>{dateLabel(event.time)}</time>
          </li>)}</ul> : <p className="overview-empty">{reportError ? "Activity is temporarily unavailable." :
            reporting ? "No transactions indexed for this pool yet." : "Loading Preprod activity…"}</p>}
          <button type="button" className="button text" disabled={busy} onClick={activity}>All activity <ArrowRight size={14} aria-hidden /></button>
        </div>
      </aside>
    </div>
  </div>;
}
