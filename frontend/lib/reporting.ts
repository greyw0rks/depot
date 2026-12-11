import { cumulativeFee, decodeState, MIN_POOL, TEST_USDC_UNIT, type Campaign, type Position, type State } from "depot-off-chain";
import { chain } from "./server";
import { addressTxHashes, indexedTransactions, type IndexedOutput, type IndexedTx } from "./preprod-index";
import type { CampaignReport, ChainActivity, ReportingView } from "./view";

type TrackedPosition = { state: Position; redeemed: boolean };
type TrackedCampaign = {
  state: Campaign; positions: Map<string, TrackedPosition>; initialTx: string; refunded: boolean;
};

function authenticatedState(output: IndexedOutput, address: string, policy: string): State | undefined {
  if (output.payment_addr.bech32 !== address || !output.inline_datum?.bytes) return;
  const marker = output.asset_list?.find(asset => asset.policy_id === policy && asset.quantity === "1");
  if (!marker) return;
  try {
    const state = decodeState(output.inline_datum.bytes);
    if (state.id === marker.asset_name) return state;
  } catch {
    // Only outputs with an authenticated DEPOT state datum are relevant here.
  }
}

export function summarizeCampaigns(txs: IndexedTx[], address: string, policy: string, asOf: number, pair = MIN_POOL.pair): ReportingView {
  const campaigns = new Map<string, TrackedCampaign>();
  const states = new Map<string, State>();
  const activity: ChainActivity[] = [];
  for (const tx of txs) {
    const spent = (tx.inputs ?? []).map(input => states.get(input.tx_hash + "#" + input.tx_index)).find(Boolean);
    const continuing = new Map<string, State>();
    for (const output of tx.outputs ?? []) {
      const state = authenticatedState(output, address, policy);
      if (state) {
        states.set(tx.tx_hash + "#" + output.tx_index, state);
        continuing.set(state.id, state);
      }
    }
    const track = (action: ChainActivity["action"], campaignId: string, positionId?: string, gross?: bigint) => {
      activity.push({ tx: tx.tx_hash, time: tx.tx_timestamp * 1000, action, campaignId, positionId, gross: gross?.toString() });
    };
    if (!spent) {
      for (const state of continuing.values()) {
        if (state.kind !== "campaign" || campaigns.has(state.id)) continue;
        campaigns.set(state.id, { state, initialTx: tx.tx_hash, positions: new Map(), refunded: false });
        track("fund", state.id, undefined, state.budget);
      }
    } else if (spent.kind === "campaign") {
      const campaign = campaigns.get(spent.id);
      if (!campaign) continue;
      const next = continuing.get(spent.id);
      if (next?.kind === "campaign") {
        campaign.state = next;
        const position = [...continuing.values()].find(s => s.kind === "position" && s.campaignId === spent.id);
        if (position?.kind !== "position") continue;
        campaign.positions.set(position.id, { state: position, redeemed: false });
        track("commit", spent.id, position.id, position.gross);
      } else {
        campaign.refunded = true;
        track("refund", spent.id, undefined, spent.availableReward);
      }
    } else {
      const position = campaigns.get(spent.campaignId)?.positions.get(spent.id);
      if (!position) continue;
      const next = continuing.get(spent.id);
      if (next?.kind === "position") {
        position.state = next;
        track("claim", spent.campaignId, spent.id, next.claimed - spent.claimed);
      } else {
        position.redeemed = true;
        track("redeem", spent.campaignId, spent.id, spent.gross - spent.claimed);
      }
    }
  }

  const summaries: CampaignReport[] = [...campaigns.values()].reverse().map(({ state, positions, initialTx, refunded }) => {
    let committedUnits = 0n, lockedUnits = 0n, allocated = 0n, grossPaid = 0n, fee = 0n, deliveredLpMillis = 0n;
    let redeemedPositions = 0;
    const owners = new Set<string>();
    for (const { state: position, redeemed } of positions.values()) {
      committedUnits += position.units;
      allocated += position.gross;
      const paid = redeemed ? position.gross : position.claimed;
      grossPaid += paid;
      fee += cumulativeFee(paid);
      const until = redeemed ? position.maturesAt : Math.min(asOf, position.maturesAt);
      deliveredLpMillis += position.units * BigInt(Math.max(0, until - position.startsAt));
      owners.add(position.owner);
      if (redeemed) redeemedPositions++;
      else lockedUnits += position.units;
    }
    const activePositions = positions.size - redeemedPositions;
    return {
      id: state.id, issuer: state.issuer, initialTx, rewardUnit: state.rewardUnit, budget: String(state.budget),
      capacity: String(state.capacity), closesAt: state.closesAt, duration: state.duration,
      activePositions, redeemedPositions, providers: owners.size, committedUnits: String(committedUnits), lockedUnits: String(lockedUnits),
      allocated: String(allocated), reserved: String(allocated - grossPaid), grossPaid: String(grossPaid),
      protocolFee: String(fee), unallocated: String(refunded ? 0n : state.availableReward),
      refunded: String(refunded ? state.availableReward : 0n), deliveredLpMillis: String(deliveredLpMillis),
      status: refunded && !activePositions ? "Closed" : asOf < state.closesAt ? "Enrolling" : "Settling",
    };
  });
  return { asOf, pair, rewards: { USDC: TEST_USDC_UNIT }, campaigns: summaries, activity: activity.reverse() };
}

const cache = new Map<string, { expires: number; value: Promise<ReportingView> }>();
export function readReports(marketId?: string | null) {
  const { depot, pool } = chain(marketId);
  const cached = cache.get(pool.id);
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = (async () => {
    const { address, policyId } = depot.deployment;
    const [tip, hashes] = await Promise.all([depot.tip(), addressTxHashes(address)]);
    const transactions = await indexedTransactions(hashes);
    return summarizeCampaigns(transactions.filter(tx => tx.absolute_slot <= tip.slot), address, policyId, tip.time, pool.pair);
  })();
  cache.set(pool.id, { expires: Date.now() + 20_000, value });
  void value.catch(() => { if (cache.get(pool.id)?.value === value) cache.delete(pool.id); });
  return value;
}
