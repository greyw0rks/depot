import { explorer, type MarketView, type PositionView, type ReportingView } from "../../lib/view";
import { abbreviated, dateLabel, format, reward, usage } from "./display";

const retentionWindows = [
  { title: "5 minutes", duration: 300_000 },
  { title: "1 hour", duration: 3_600_000 },
  { title: "24 hours", duration: 86_400_000 },
];

export function IssuerAnalytics({ market, markets, reporting, campaignIds, livePositions }: {
  market: MarketView;
  markets: MarketView[];
  reporting?: ReportingView;
  campaignIds: Set<string>;
  livePositions: PositionView[];
}) {
  const history = reporting?.positions.filter(position => campaignIds.has(position.campaignId)) ?? [];
  const changes = new Map<number, bigint>();
  for (const position of history) {
    const units = BigInt(position.units);
    changes.set(position.committedAt, (changes.get(position.committedAt) ?? 0n) + units);
    if (position.redeemedAt !== undefined) {
      changes.set(position.redeemedAt, (changes.get(position.redeemedAt) ?? 0n) - units);
    }
  }
  let locked = 0n;
  const samples = [...changes].sort(([a], [b]) => a - b).map(([time, change]) => {
    locked += change;
    return { time, locked };
  });
  const peak = samples.reduce((max, point) => point.locked > max ? point.locked : max, 0n);
  const providerUnits = new Map<string, bigint>();
  for (const position of livePositions) {
    providerUnits.set(position.owner, (providerUnits.get(position.owner) ?? 0n) + BigInt(position.units));
  }
  const providers = [...providerUnits].sort(([, left], [, right]) => left === right ? 0 : left > right ? -1 : 1);
  const total = providers.reduce((sum, [, units]) => sum + units, 0n);
  const otherUnits = providers.slice(5).reduce((sum, [, units]) => sum + units, 0n);
  const asOf = reporting?.asOf ?? 0;

  return <section className="issuer-analytics" aria-labelledby="issuer-analytics">
    <div className="section-title"><div><h2 id="issuer-analytics">Liquidity analytics</h2>
      <p>Campaign activity for {market.pool.pair} and live depth across verified pools.</p></div></div>
    <div className="analytics-grid">
      <section className="surface workspace-card" aria-labelledby="locked-history">
        <div className="section-title"><div><h3 id="locked-history">Historical locked liquidity</h3>
          <p>DEPOT LP balances after each indexed commitment or redemption.</p></div></div>
        {samples.length ? <>
          <ul className="analytics-bars">{samples.slice(-8).map(point => <li key={point.time}>
            <span>{dateLabel(point.time)}</span><strong>{format.format(point.locked)} LP</strong>
            <progress value={usage(point.locked, String(peak))} max={100} aria-label={"Share of peak locked LP at " + dateLabel(point.time)} />
          </li>)}</ul>
          {samples.length > 8 && <details className="review-outputs"><summary>All {samples.length} changes</summary>
            <ul>{samples.map(point => <li key={point.time}>{dateLabel(point.time)} · {format.format(point.locked)} LP</li>)}</ul>
          </details>}
        </> : <p>{reporting ? "No indexed commitments for this wallet in this pool." : "Campaign history is still loading or unavailable."}</p>}
      </section>
      <section className="surface workspace-card" aria-labelledby="provider-concentration">
        <div className="section-title"><div><h3 id="provider-concentration">Provider concentration</h3>
          <p>Share of this issuer’s currently locked LP by owner address.</p></div></div>
        {providers.length ? <ul className="analytics-bars">
          {providers.slice(0, 5).map(([owner, units]) => <li key={owner}>
            <span className="mono" title={owner}>{abbreviated(owner, 12)}</span><strong>{usage(units, String(total))}% · {format.format(units)} LP</strong>
            <progress value={usage(units, String(total))} max={100} aria-label={"Share held by " + abbreviated(owner, 12)} />
          </li>)}
          {otherUnits > 0n && <li><span>{providers.length - 5} other owners</span><strong>{usage(otherUnits, String(total))}% · {format.format(otherUnits)} LP</strong>
            <progress value={usage(otherUnits, String(total))} max={100} aria-label="Share held by other owners" /></li>}
        </ul> : <p>No active provider balances for this market.</p>}
      </section>
      <section className="surface workspace-card" aria-labelledby="liquidity-retention">
        <div className="section-title"><div><h3 id="liquidity-retention">Post-maturity retention</h3>
          <p>LP still in DEPOT after maturity. This measures escrow retention up to redemption.</p></div></div>
        {reporting ? <ul className="analytics-bars">{retentionWindows.map(({ title, duration }) => {
          const eligible = history.filter(position => position.maturesAt + duration <= asOf);
          const matured = eligible.reduce((sum, position) => sum + BigInt(position.units), 0n);
          const retained = eligible.reduce((sum, position) =>
            position.redeemedAt === undefined || position.redeemedAt >= position.maturesAt + duration ? sum + BigInt(position.units) : sum, 0n);
          const percent = usage(retained, String(matured));
          return <li key={title}><span>{title} after maturity</span>
            <strong>{matured > 0n ? percent + "% · " + format.format(retained) + " of " + format.format(matured) + " LP" : "No observable positions yet"}</strong>
            {matured > 0n && <progress value={percent} max={100} aria-label={"Share retained " + title + " after maturity"} />}</li>;
        })}</ul> : <p>Campaign history is still loading or unavailable.</p>}
      </section>
      <section className="surface workspace-card depth-panel" aria-labelledby="pool-depth">
        <div className="section-title"><div><h3 id="pool-depth">Market depth comparison</h3>
          <p>Estimated curve impact for a 1,000 ADA swap, before trading fees. Based on the latest authenticated pool reserves.</p></div></div>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Verified Preprod pool depth"><table>
          <thead><tr><th scope="col">Pool</th><th scope="col">ADA reserve</th><th scope="col">ADA at 1% impact</th><th scope="col">Impact at 1,000 ADA</th></tr></thead>
          <tbody>{markets.map(entry => {
            const reserve = BigInt(entry.pool.reserveAda);
            const depth = reserve / 99n;
            const impact = usage(1_000_000_000n, String(reserve + 1_000_000_000n));
            return <tr key={entry.pool.id}>
              <td><a className="explorer-link" href={explorer + "/transaction/" + entry.pool.ref.txHash} target="_blank" rel="noreferrer">{entry.pool.pair}</a></td>
              <td>{reward(reserve, "lovelace", entry)}</td><td>{reward(depth, "lovelace", entry)}</td>
              <td>{impact < 0.1 ? "< 0.1" : impact}%</td>
            </tr>;
          })}</tbody>
        </table></div>
        {markets.length < market.markets.length && <p className="market-results">Some pool snapshots are unavailable.</p>}
      </section>
    </div>
  </section>;
}
