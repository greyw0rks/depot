import { DEPOSIT, FEE_BPS, RECEIPT_ADA_FLOOR, Depot, MIN_POOL, PREPROD_CONFIG, TEST_USDC_UNIT, verifyPreprodPool } from "depot-off-chain";
import { nodePreprodProvider } from "depot-off-chain/node";
import type { MarketView } from "./view";

export function chain() {
  const provider = nodePreprodProvider();
  return { provider, depot: new Depot(PREPROD_CONFIG, provider) };
}

export function apiError(error: unknown, status = 400) {
  const key = process.env.BLOCKFROST_PROJECT_ID;
  const message = error instanceof Error ? error.message : "The Preprod provider could not complete this request.";
  return Response.json({ error: (key ? message.replaceAll(key, "[redacted]") : message).slice(0, 450) }, { status });
}

export async function readMarket(): Promise<MarketView> {
  const { provider, depot } = chain();
  const [market, tip, poolRef, outputs] = await Promise.all([
    depot.list(), depot.tip(), verifyPreprodPool(provider),
    provider.fetchAddressUTxOs(depot.deployment.address),
  ]);
  return {
    tip,
    pool: { pair: MIN_POOL.pair, dex: MIN_POOL.dex, lpUnit: MIN_POOL.lpUnit, ref: poolRef },
    addresses: {
      script: depot.deployment.address, policy: depot.deployment.policyId, feeReceiver: PREPROD_CONFIG.feeReceiver,
      reference: outputs.find((u) => u.output.scriptHash === depot.deployment.policyId)?.input,
    },
    rewards: { USDC: TEST_USDC_UNIT },
    terms: { deposit: String(DEPOSIT), receiptFloor: String(RECEIPT_ADA_FLOOR), feeBps: String(FEE_BPS) },
    campaigns: market.campaigns.map(({ utxo, budget, capacity, minimum, availableUnits, availableReward, ...campaign }) => ({
      ...campaign, ref: utxo.input, budget: String(budget), capacity: String(capacity), minimum: String(minimum),
      availableUnits: String(availableUnits), availableReward: String(availableReward),
    })),
    positions: market.positions.map(({ utxo, units, gross, claimed, ...position }) => ({
      ...position, units: String(units), gross: String(gross), claimed: String(claimed), ref: utxo.input,
    })),
  };
}
