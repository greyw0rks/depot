import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { MarketView, TransactionReview } from "../../lib/view";
import { dateLabel, format, reward, timeLabel } from "./display";

const outputLabels: Record<string, string> = {
  campaign: "Campaign escrow", position: "Position escrow", provider: "Provider payout",
  fee: "DEPOT fee", issuer: "Issuer refund", "minswap-order": "Minswap order",
};

export function ReviewPanel({ action, title, review, market, busy, cancel, confirm }: {
  action: string; title: string; review: TransactionReview; market: MarketView; busy: boolean; cancel: () => void; confirm: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const ada = (value: string | bigint) => reward(value, "lovelace", market);
  const settlement = review.settlement;
  const order = review.acquisition;
  const { funding, commitment, refund, position } = review;
  return <section ref={panel} tabIndex={-1} className="surface review-panel" aria-labelledby="review-heading">
    <div className="section-title"><div><h2 id="review-heading">Review {title.toLowerCase()}</h2>
      <p>{market.pool.pair} · Cardano Preprod{review.expiresAt ? " · Sign by " + dateLabel(review.expiresAt) : ""}</p></div>
      <button type="button" className="icon-button" aria-label="Cancel transaction review" onClick={cancel} disabled={busy}><X size={16} /></button>
    </div>
    <dl className="review-addresses">
      <div><dt>Signing wallet</dt><dd className="mono">{review.walletAddress}</dd></div>
      <div><dt>{order ? "Minswap order address" : "DEPOT contract"}</dt><dd className="mono">{review.contractAddress}</dd></div>
    </dl>
    <dl className="terms-summary">
      {funding && <>
        <div><dt>Reward budget escrowed</dt><dd>{reward(funding.budget, funding.rewardUnit, market)}</dd></div>
        <div><dt>LP capacity</dt><dd>{format.format(BigInt(funding.capacity))} LP</dd></div>
        <div><dt>Minimum commitment</dt><dd>{format.format(BigInt(funding.minimum))} LP</dd></div>
        <div><dt>Enrollment closes</dt><dd>{dateLabel(funding.closesAt)}</dd></div>
        <div><dt>Commitment term</dt><dd>{timeLabel(funding.duration)}</dd></div>
        <div><dt>Refundable campaign deposit</dt><dd>{ada(funding.deposit)}</dd></div>
      </>}
      {commitment && <>
        <div><dt>LP units locked</dt><dd>{format.format(BigInt(commitment.units))} LP</dd></div>
        <div><dt>Gross reward reserved</dt><dd>{reward(commitment.gross, commitment.rewardUnit, market)}</dd></div>
        <div><dt>Total protocol fee from rewards</dt><dd>{reward(commitment.feeAtMaturity, commitment.rewardUnit, market)}</dd></div>
        <div><dt>Net contractual reward</dt><dd>{reward(BigInt(commitment.gross) - BigInt(commitment.feeAtMaturity), commitment.rewardUnit, market)}</dd></div>
        <div><dt>Lock period</dt><dd>{timeLabel(commitment.maturesAt - commitment.startsAt)}</dd></div>
        <div><dt>Maturity</dt><dd>{dateLabel(commitment.maturesAt)}</dd></div>
        <div><dt>Refundable position deposit</dt><dd>{ada(commitment.deposit)}</dd></div>
      </>}
      {refund && <>
        <div><dt>Unused rewards returned</dt><dd>{reward(refund.rewards, refund.rewardUnit, market)}</dd></div>
        <div><dt>Campaign deposit returned</dt><dd>{ada(refund.depositReturned)}</dd></div>
      </>}
      {order && <>
        <div><dt>Liquidity deposit</dt><dd>{ada(order.amount)}</dd></div>
        <div><dt>Estimated LP units</dt><dd>{format.format(BigInt(order.expected))}</dd></div>
        <div><dt>Minimum LP units</dt><dd>{format.format(BigInt(order.minimum))}</dd></div>
        <div><dt>Minswap batcher fee</dt><dd>{ada(order.batcherFee)}</dd></div>
        <div><dt>Order ADA deposit</dt><dd>{ada(order.deposit)}</dd></div>
        <div><dt>Wallet ADA needed</dt><dd>{ada(BigInt(order.amount) + BigInt(order.batcherFee) + BigInt(order.deposit) + BigInt(review.networkFee))}</dd></div>
      </>}
      {settlement && <>
        {position && <>
          <div><dt>{action === "redeem" ? "LP units returned" : "LP units still locked"}</dt><dd>{format.format(BigInt(position.units))} LP</dd></div>
          {action === "claim" && <div><dt>Maturity</dt><dd>{dateLabel(position.maturesAt)}</dd></div>}
        </>}
        <div><dt>Net reward</dt><dd>{reward(BigInt(settlement.gross) - BigInt(settlement.protocolFee), settlement.rewardUnit, market)}</dd></div>
        <div><dt>Protocol fee from reward</dt><dd>{reward(settlement.protocolFee, settlement.rewardUnit, market)}</dd></div>
        <div><dt>ADA added to fee output</dt><dd>{ada(settlement.feeTopUp)}</dd></div>
        <div><dt>ADA added to your payout</dt><dd>{ada(settlement.providerTopUp)}</dd></div>
        {BigInt(settlement.depositReturned) > 0n && <div><dt>Position deposit returned</dt><dd>{ada(settlement.depositReturned)}</dd></div>}
        <div><dt>ADA paid from your wallet</dt><dd>{ada(BigInt(settlement.feeTopUp) + BigInt(settlement.providerTopUp) + BigInt(review.networkFee))}</dd></div>
      </>}
      <div><dt>Network fee</dt><dd>{ada(review.networkFee)}</dd></div>
      {review.collateralAtRisk && <div><dt>Collateral if script fails</dt><dd>{ada(review.collateralAtRisk)}</dd></div>}
    </dl>
    {review.outputs?.length > 0 && <details className="review-outputs">
      <summary>Exact transaction outputs</summary>
      <ul>{review.outputs.map(({ address, label, assets }, index) => <li key={index}>
        <strong>{outputLabels[label ?? ""] ?? "Payment output"}</strong><span className="mono">{address}</span>
        <ul>{Object.entries(assets).map(([unit, amount]) => <li key={unit}>
          {unit === market.pool.lpUnit ? format.format(BigInt(amount)) + " LP" : reward(amount, unit, market)}
          {unit !== "lovelace" && <code className="mono">{unit}</code>}
        </li>)}</ul>
      </li>)}</ul>
      <p>Wallet change is excluded.</p>
    </details>}
    <div className="form-foot">
      {order ? <p>The minimum applies a 5% slippage tolerance. Minswap can return the order if the minimum cannot be met.</p>
        : commitment ? <p>LP cannot be withdrawn before maturity. Pool prices can change during the lock. Settlement may require additional network fees and ADA top-ups.</p>
        : settlement ? <p>Your payout includes any ADA added to it. The protocol fee is deducted from rewards.</p> : <span />}
      <button type="button" className="button primary" onClick={confirm} disabled={busy}>Sign in wallet <ArrowRight size={16} /></button>
    </div>
  </section>;
}
