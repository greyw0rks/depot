import { ArrowRight, Bookmark, Boxes, Grid2X2, List, Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { CampaignView, MarketView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel, usage } from "./display";

const watchlistKey = "depot-preprod-watchlist";
const comparisonKey = "depot-preprod-comparison";
type Opportunity = { market: MarketView; campaign: CampaignView };

function storedIds(key: string, storage: "localStorage" | "sessionStorage") {
  try {
    const value: unknown = JSON.parse(window[storage].getItem(key) ?? "[]");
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
  const [search, setSearch] = useState("");
  const [asset, setAsset] = useState("");
  const [marketFilter, setMarketFilter] = useState("");
  const [sort, setSort] = useState("closing");
  const [layout, setLayout] = useState<"grid" | "table">("grid");
  const [saved, setSaved] = useState<string[]>([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);

  useEffect(() => {
    setSaved(storedIds(watchlistKey, "localStorage"));
    setCompare(storedIds(comparisonKey, "sessionStorage").slice(0, 3));
  }, []);

  function updateComparison(ids: string[]) {
    setCompare(ids);
    try { sessionStorage.setItem(comparisonKey, JSON.stringify(ids)); } catch { /* Keep the in-memory comparison. */ }
  }

  function toggleSave(id: string) {
    const next = saved.includes(id) ? saved.filter((item) => item !== id) : [...saved, id];
    setSaved(next);
    try { localStorage.setItem(watchlistKey, JSON.stringify(next)); } catch { /* Keep the session watchlist. */ }
  }

  const open = markets.flatMap(market => market.campaigns
    .filter(campaign => campaign.closesAt > market.tip.time && BigInt(campaign.availableUnits) >= BigInt(campaign.minimum))
    .map(campaign => ({ market, campaign })));
  const compared = open.filter(({ campaign }) => compare.includes(campaign.id));
  const query = search.trim().toLowerCase();
  const visible = open.filter(({ market, campaign }) => {
    const symbol = campaign.rewardUnit === "lovelace" ? "ADA" : campaign.rewardUnit === market.rewards.USDC ? "tUSDC" : campaign.rewardUnit;
    return (!marketFilter || market.pool.id === marketFilter) && (!asset || campaign.rewardUnit === asset) &&
      (!savedOnly || saved.includes(campaign.id)) &&
      [campaign.id, market.pool.pair, market.pool.dex, symbol].some(field => field.toLowerCase().includes(query));
  }).sort(({ campaign: a }, { campaign: b }) => {
    if (sort === "shortest") return a.duration - b.duration;
    if (sort === "capacity") {
      const delta = BigInt(b.availableUnits) * BigInt(a.capacity) - BigInt(a.availableUnits) * BigInt(b.capacity);
      if (delta !== 0n) return delta > 0n ? 1 : -1;
    }
    return a.closesAt - b.closesAt;
  });
  const testUsdc = markets[0]?.rewards.USDC;

  function controls({ market, campaign }: Opportunity) {
    const watched = saved.includes(campaign.id);
    const comparing = compare.includes(campaign.id);
    return <div className="workspace-actions">
      <button className="icon-button" type="button" title={watched ? "Remove from watchlist" : "Save to watchlist"}
        aria-label={"Watchlist for campaign " + abbreviated(campaign.id)} aria-pressed={watched} onClick={() => toggleSave(campaign.id)}>
        <Bookmark size={17} fill={watched ? "currentColor" : "none"} aria-hidden />
      </button>
      <label className="compare-choice"><input type="checkbox" checked={comparing} disabled={!comparing && compare.length >= 3}
        aria-label={"Compare campaign " + abbreviated(campaign.id)} onChange={() => {
          updateComparison(comparing ? compare.filter(id => id !== campaign.id) : [...compare, campaign.id]);
        }} />Compare</label>
      <button className="button neutral" disabled={busy} aria-expanded={selected === campaign.id} aria-controls={selected === campaign.id ? "commitment-terms" : undefined}
        onClick={() => select(market, campaign)}>View terms <ArrowRight size={15} aria-hidden /></button>
    </div>;
  }

  return <section aria-labelledby="opportunities-heading" className="opportunities">
    <div className="section-title"><div><h2 id="opportunities-heading">Funded campaigns</h2>
      <p>Search and compare fixed-rate liquidity campaigns across Preprod markets.</p></div>
    </div>
    {unavailable && <p className="market-results" role="status">Some markets could not be refreshed.</p>}
    {loading && markets.length === 0 ? <section className="skeleton" aria-busy="true" aria-label="Loading funded campaigns" /> : open.length === 0 ? <div className="empty workspace-card">
      <Boxes size={23} aria-hidden /><div>
        <h3>{unavailable ? "No open campaigns in the available markets" : "No campaigns are open"}</h3>
        <p>New campaigns appear here once the issuer funds an open enrollment window.</p>
      </div>
      <button className="button text" disabled={busy} onClick={create}>Create a campaign <ArrowRight size={17} aria-hidden /></button>
    </div> : <>
      <div className="market-controls">
        <label className="market-search">Search<span><Search size={17} aria-hidden /><input type="search" value={search}
          onChange={(event) => setSearch(event.target.value)} placeholder="Pair, DEX or campaign ID" /></span></label>
        <label>Trading pair<select aria-label="Trading pair" value={marketFilter} onChange={(event) => setMarketFilter(event.target.value)}>
          <option value="">All markets</option>
          {markets.map(({ pool }) => <option key={pool.id} value={pool.id}>{pool.pair}</option>)}
        </select></label>
        <label>Reward asset<select aria-label="Reward asset" value={asset} onChange={(event) => setAsset(event.target.value)}>
          <option value="">All assets</option><option value="lovelace">ADA</option>{testUsdc && <option value={testUsdc}>tUSDC</option>}
        </select></label>
        <label>Sort by<select aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="closing">Closing soon</option><option value="shortest">Shortest lock</option><option value="capacity">Most capacity left (%)</option>
        </select></label>
        <div className="workspace-actions">
          <button className="button neutral" aria-pressed={savedOnly} onClick={() => setSavedOnly(!savedOnly)}><Bookmark size={16} aria-hidden />Watchlist</button>
          <div className="market-layout" role="group" aria-label="Campaign layout">
            <button className="icon-button" aria-label="Grid view" title="Grid view" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}><Grid2X2 size={17} aria-hidden /></button>
            <button className="icon-button" aria-label="Table view" title="Table view" aria-pressed={layout === "table"} onClick={() => setLayout("table")}><List size={18} aria-hidden /></button>
          </div>
        </div>
      </div>
      {compare.length > 0 && <section className="surface workspace-card comparison" aria-label="Campaign comparison">
        <div className="section-title"><div><h3>Compare campaigns</h3><p>Select up to three open campaigns.</p></div>
          <button className="button text" onClick={() => updateComparison([])}>Clear comparison</button></div>
        {compared.length > 0 && <CampaignTable opportunities={compared} />}
        {compared.length < compare.length && <p>Some selected campaigns are closed or temporarily unavailable.</p>}
      </section>}
      <p role="status" className="market-results">{visible.length} {visible.length === 1 ? "campaign" : "campaigns"}</p>
      {visible.length === 0 ? <div className="empty workspace-card">
        <div><h3>No matching campaigns</h3><p>Change your filters or switch off the watchlist.</p></div>
        <button className="button neutral" onClick={() => { setSearch(""); setAsset(""); setMarketFilter(""); setSavedOnly(false); }}>Clear filters</button>
      </div> : layout === "table" ? <CampaignTable opportunities={visible} controls={controls} /> :
        <div className="opportunity-grid">{visible.map(({ market, campaign }) => <article className="workspace-card opportunity-card" key={campaign.id}>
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
        </article>)}</div>}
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

function CampaignTable({ opportunities, controls }: {
  opportunities: Opportunity[];
  controls?: (opportunity: Opportunity) => ReactNode;
}) {
  return <div className="table-wrap workspace-card" tabIndex={0} role="region" aria-label={controls ? "Open campaigns" : "Compared campaign terms"}><table>
    <thead><tr><th scope="col">Campaign</th><th scope="col">Funded budget</th><th scope="col">Rewards left</th><th scope="col">Capacity</th>
      <th scope="col">Lock period</th><th scope="col">Minimum</th><th scope="col">Enrollment closes</th>{controls && <th scope="col">Actions</th>}</tr></thead>
    <tbody>{opportunities.map(({ market, campaign }) => <tr key={campaign.id}>
      <td><strong>{market.pool.pair}</strong><small>{market.pool.dex} · Verified</small><small className="mono" title={campaign.id}>{abbreviated(campaign.id)}</small></td>
      <td>{reward(campaign.budget, campaign.rewardUnit, market)}</td><td>{reward(campaign.availableReward, campaign.rewardUnit, market)}</td>
      <td><Capacity campaign={campaign} /></td><td>{timeLabel(campaign.duration)}</td><td>{format.format(BigInt(campaign.minimum))} LP</td>
      <td>{dateLabel(campaign.closesAt)}</td>{controls && <td>{controls({ market, campaign })}</td>}
    </tr>)}</tbody>
  </table></div>;
}
