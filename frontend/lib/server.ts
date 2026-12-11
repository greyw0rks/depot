import { DEPOSIT, FEE_BPS, RECEIPT_ADA_FLOOR, Depot, PREPROD_POOLS, preprodPool, PREPROD_CONFIG, TEST_USDC_UNIT, verifyPreprodPool } from "depot-off-chain";
import { nodePreprodProvider, redactProviderCredentials } from "depot-off-chain/node";
import type { MarketView } from "./view";

export function chain(marketId?: string | null) {
  const pool = preprodPool(marketId);
  const provider = nodePreprodProvider();
  return { provider, pool, depot: new Depot({ ...PREPROD_CONFIG, lpUnit: pool.lpUnit }, provider) };
}

export function apiError(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : "The Preprod provider could not complete this request.";
  return Response.json({ error: redactProviderCredentials(message).slice(0, 450) }, { status });
}

export async function readMarket(marketId?: string | null): Promise<MarketView> {
  const { provider, depot, pool } = chain(marketId);
  const [market, tip, poolRef, outputs] = await Promise.all([
    depot.list(), depot.tip(), verifyPreprodPool(provider, pool),
    provider.fetchAddressUTxOs(depot.deployment.address),
  ]);
  return {
    tip,
    pool: { id: pool.id, pair: pool.pair, dex: pool.dex, lpUnit: pool.lpUnit, ref: poolRef },
    markets: PREPROD_POOLS.map(({ id, pair }) => ({ id, pair })),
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


export async function readMarkets() {
  const results = await Promise.allSettled(PREPROD_POOLS.map(({ id }) => readMarket(id)));
  const markets = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  if (!markets.length) throw new Error("Preprod market data is unavailable.");
  return markets;
}
