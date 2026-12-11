import { ArrowUpRight, Layers3 } from "lucide-react";
import { explorer, type MarketHistories, type MarketView, type PositionView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, timeLabel } from "./display";

export function Portfolio({ markets, histories, balances, addresses, incompleteMarkets, busy, transact, browse }: {
  markets: MarketView[];
  histories?: MarketHistories;
  balances?: Record<string, string>;
  addresses?: Set<string>;
  incompleteMarkets: boolean;
  busy: boolean;
  transact: (action: "claim" | "redeem", id: string, marketId: string) => void;
  browse: () => void;
}) {
  if (!addresses) return <div className="empty workspace-card"><Layers3 size={23} aria-hidden /><div>
    <h2>Connect to see your portfolio</h2><p>Your wallet identifies your eligible holdings and on-chain commitments.</p>
  </div></div>;

  const positions = markets.flatMap(market => market.positions
    .filter(position => addresses.has(position.owner)).map(position => ({ market, position })))
    .sort((a, b) => a.position.maturesAt - b.position.maturesAt);
  const history = (histories?.reports ?? []).flatMap(report => report.positions
    .filter(position => addresses.has(position.owner)).map(position => ({
      report, position, lpUnit: markets.find(market => market.pool.id === report.marketId)?.pool.lpUnit,
      events: report.activity.filter(event => event.positionId === position.id).reverse(),
    }))).sort((a, b) => b.position.committedAt - a.position.committedAt);
  const claimable = new Map<string, bigint>();
  const realized = new Map<string, bigint>();
  for (const { position, market } of positions) {
    claimable.set(position.rewardUnit, (claimable.get(position.rewardUnit) ?? 0n) + claimableReward(position, market).net);
  }
  for (const { position } of history) {
    const paid = BigInt(position.grossPaid) - BigInt(position.protocolFee);
    realized.set(position.rewardUnit, (realized.get(position.rewardUnit) ?? 0n) + paid);
  }
  const rewards = markets[0] ?? histories?.reports[0];
  const totalByAsset = (amounts: Map<string, bigint>) => rewards && amounts.size
    ? [...amounts].map(([unit, amount]) => reward(amount, unit, rewards)).join(" · ") : "0";
  const balancesAvailable = balances !== undefined && !incompleteMarkets;
  const exposure = markets.map(market => {
    const locked = positions.filter(entry => entry.market.pool.id === market.pool.id)
      .reduce((sum, { position }) => sum + BigInt(position.units), 0n);
    const available = balances?.[market.pool.id];
    const units = locked + BigInt(available ?? "0");
    const supply = BigInt(market.pool.lpSupply);
    const estimated = supply > 0n && BigInt(market.pool.reserveToken) > 0n ? units * BigInt(market.pool.reserveAda) * 2n / supply : undefined;
    return { market, locked, available, estimated };
  });
  const estimate = balancesAvailable && exposure.every(row => row.estimated !== undefined) && rewards
    ? reward(exposure.reduce((sum, row) => sum + (row.estimated ?? 0n), 0n), "lovelace", rewards) : "—";
  const nextMaturity = positions.find(({ market, position }) => position.maturesAt > market.tip.time);

  return <>
    <section aria-labelledby="portfolio-overview">
      <div className="section-title"><div><h2 id="portfolio-overview">Wallet overview</h2><p>Eligible holdings and rewards across supported Preprod pools.</p></div></div>
      <dl className="metric-grid">
        <div className="workspace-card metric-card"><dt>Estimated portfolio value</dt><dd>{estimate}</dd><dd className="metric-note">Available and locked LP at current pool spot prices</dd></div>
        <div className="workspace-card metric-card"><dt>Claimable rewards</dt><dd>{totalByAsset(claimable)}</dd><dd className="metric-note">Vested rewards after the protocol fee</dd></div>
        <div className="workspace-card metric-card"><dt>Realized rewards</dt><dd>{histories?.reports.length ? totalByAsset(realized) : "—"}</dd><dd className="metric-note">Indexed payouts after the protocol fee</dd></div>
        <div className="workspace-card metric-card"><dt>Unredeemed positions</dt><dd>{positions.length}</dd><dd className="metric-note">Across loaded markets</dd></div>
        <div className="workspace-card metric-card"><dt>Next maturity</dt><dd>{nextMaturity ? dateLabel(nextMaturity.position.maturesAt) : "—"}</dd><dd className="metric-note">{nextMaturity?.market.pool.pair ?? "No upcoming unlock"}</dd></div>
      </dl>
      {incompleteMarkets && <p className="market-results" role="status">Some live markets are unavailable. Position totals can be incomplete.</p>}
      {Boolean(histories?.unavailable.length) && <p className="market-results" role="status">Some position histories are unavailable. Realized rewards can be incomplete.</p>}
    </section>
    <section aria-labelledby="portfolio-exposure">
      <div className="section-title"><div><h2 id="portfolio-exposure">Pool exposure</h2>
        <p>Estimates use the verified pool reserves and current pool price before fees or price impact. The contract enforces LP quantities.</p></div></div>
      <div className="table-wrap workspace-card" tabIndex={0} role="region" aria-label="Wallet LP exposure across markets"><table>
        <thead><tr><th scope="col">Pool</th><th scope="col">Available LP</th><th scope="col">Locked LP</th><th scope="col">Estimated ADA value</th></tr></thead>
        <tbody>{exposure.map(({ market, locked, available, estimated }) => <tr key={market.pool.id}>
          <td><strong>{market.pool.pair}</strong><small>{market.pool.dex}</small></td>
          <td>{available === undefined ? "—" : format.format(BigInt(available))}</td><td>{format.format(locked)}</td>
          <td>{available === undefined || estimated === undefined ? "—" : reward(estimated, "lovelace", market)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <section aria-labelledby="portfolio-positions">
      <div className="section-title"><h2 id="portfolio-positions">Positions and maturities</h2></div>
      {positions.length ? <div className="table-wrap workspace-card" tabIndex={0} role="region" aria-label="Active positions across markets"><table>
        <thead><tr><th scope="col">Position</th><th scope="col">Locked units</th><th scope="col">Claimable</th><th scope="col">Maturity</th><th scope="col">Action</th></tr></thead>
        <tbody>{positions.map(({ position, market }) => {
          const mature = market.tip.time >= position.maturesAt;
          const claim = claimableReward(position, market);
          return <tr key={position.id}>
            <td><strong>{market.pool.pair}</strong><small><TxLink tx={position.ref.txHash} label={abbreviated(position.id) + " · Output #" + position.ref.outputIndex} /></small></td>
            <td>{format.format(BigInt(position.units))} LP</td><td>{reward(claim.net, position.rewardUnit, market)}</td>
            <td>{dateLabel(position.maturesAt)}<small>{mature ? "Ready to redeem" : market.tip.time < position.startsAt ? "Reserved" : "Vesting"}</small></td>
            <td><button className="button neutral" disabled={busy || (!mature && claim.gross <= 0n)}
              onClick={() => transact(mature ? "redeem" : "claim", position.id, market.pool.id)}>{mature ? "Redeem" : "Claim"}</button></td>
          </tr>;
        })}</tbody>
      </table></div> : <div className="empty workspace-card"><div><h3>No active positions in the loaded markets</h3><p>Choose a funded campaign and commit eligible LP tokens.</p></div>
        <button className="button neutral" onClick={browse}>See campaigns</button></div>}
    </section>
    <section aria-labelledby="portfolio-history">
      <div className="section-title"><div><h2 id="portfolio-history">Position history</h2><p>Commitments, claims, and redemptions linked to on-chain receipts.</p></div></div>
      {!histories ? <p role="status">Loading position history…</p> : history.length ? <div className="position-history">
        {history.map(({ report, position, lpUnit, events }) => <details className="workspace-card" key={position.id}>
          <summary>{report.pair} · {format.format(BigInt(position.units))} LP · {position.redeemedAt !== undefined ? "Redeemed" : "Unredeemed"}
            <small>{dateLabel(position.committedAt)}</small></summary>
          <dl className="expense-grid">
            <div><dt>Commitment term</dt><dd>{timeLabel(position.maturesAt - position.startsAt)}</dd></div>
            <div><dt>Maturity</dt><dd>{dateLabel(position.maturesAt)}</dd></div>
            <div><dt>Gross reward reserved</dt><dd>{reward(position.gross, position.rewardUnit, report)}</dd></div>
            <div><dt>Realized reward after protocol fees</dt><dd>{reward(BigInt(position.grossPaid) - BigInt(position.protocolFee), position.rewardUnit, report)}</dd></div>
          </dl>
          {lpUnit && <p className="position-asset">LP asset <code className="mono">{lpUnit}</code></p>}
          <ul className="maturity-list">{events.map(event => <li key={event.tx}>
            <div><strong>{event.action === "commit" ? "Committed" : event.action === "claim" ? "Claimed" : "Redeemed"}</strong><small>{dateLabel(event.time)}</small></div>
            {event.protocolFee !== undefined && <span>{reward(BigInt(event.gross ?? "0") - BigInt(event.protocolFee), position.rewardUnit, report)} net reward</span>}
            <TxLink tx={event.tx} label="View transaction" />
          </li>)}</ul>
        </details>)}
      </div> : <div className="empty workspace-card"><p>{histories.unavailable.length
        ? "No positions found in the available histories." : "No indexed positions for this wallet."}</p></div>}
    </section>
  </>;
}

function claimableReward(position: PositionView, market: MarketView) {
  const duration = position.maturesAt - position.startsAt;
  if (duration <= 0) return { gross: 0n, net: 0n };
  const elapsed = Math.min(duration, Math.max(0, market.tip.time - position.startsAt));
  const vested = BigInt(position.gross) * BigInt(elapsed) / BigInt(duration);
  const claimed = BigInt(position.claimed);
  const feeBps = BigInt(market.terms.feeBps);
  if (vested <= claimed) return { gross: 0n, net: 0n };
  const gross = vested - claimed;
  const fee = vested * feeBps / 10_000n - claimed * feeBps / 10_000n;
  return { gross, net: gross - fee };
}

function TxLink({ tx, label }: { tx: string; label: string }) {
  return <a href={explorer + "/transaction/" + tx} target="_blank" rel="noreferrer" className="explorer-link">{label} <ArrowUpRight size={14} aria-hidden /></a>;
}
