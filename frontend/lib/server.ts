import { DEPOSIT, FEE_BPS, RECEIPT_ADA_FLOOR, Depot, PREPROD_POOLS, preprodPool, PREPROD_CONFIG, TEST_USDC_UNIT, readPreprodPool } from "depot-off-chain";
import { nodePreprodProvider, redactProviderCredentials } from "depot-off-chain/node";
import { legacyCampaigns } from "./legacy-campaigns";
import type { MarketView } from "./view";

export function registryPolicy() {
  const policy = process.env.DEPOT_ISSUER_REGISTRY_POLICY?.trim();
  if (policy && !/^[0-9a-f]{56}$/.test(policy)) throw new Error("Invalid Preprod issuer registry policy configuration.");
  return policy;
}

export function chain(marketId?: string | null) {
  const pool = preprodPool(marketId);
  const provider = nodePreprodProvider();
  const config = { ...PREPROD_CONFIG, lpUnit: pool.lpUnit };
  const depot = new Depot(config, provider);
  const policy = registryPolicy();
  const curated = policy ? new Depot({
    ...config, issuerRegistry: { policyId: policy, rewardUnit: TEST_USDC_UNIT },
  }, provider) : undefined;
  return { provider, pool, depot, curated };
}

export function apiError(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : "The Preprod provider could not complete this request.";
  return Response.json({ error: redactProviderCredentials(message).slice(0, 450) }, { status });
}

export async function readMarket(marketId?: string | null): Promise<MarketView> {
  const { provider, depot, curated, pool } = chain(marketId);
  const [market, tip, poolState, outputs, authorized] = await Promise.all([
    depot.list(), depot.tip(), readPreprodPool(provider, pool),
    provider.fetchAddressUTxOs(depot.deployment.address),
    curated?.list(),
  ]);
  return {
    tip,
    pool: { id: pool.id, pair: pool.pair, dex: pool.dex, lpUnit: pool.lpUnit, ...poolState },
    markets: PREPROD_POOLS.map(({ id, pair }) => ({ id, pair })),
    addresses: {
      script: depot.deployment.address, policy: depot.deployment.policyId, feeReceiver: PREPROD_CONFIG.feeReceiver,
      reference: outputs.find((u) => u.output.scriptHash === depot.deployment.policyId)?.input,
    },
    rewards: { USDC: TEST_USDC_UNIT },
    terms: { deposit: String(DEPOSIT), receiptFloor: String(RECEIPT_ADA_FLOOR), feeBps: String(FEE_BPS) },
    campaigns: [...market.campaigns.filter(campaign => legacyCampaigns.has(campaign.id)), ...(authorized?.campaigns ?? [])].map(({ utxo, budget, capacity, minimum, availableUnits, availableReward, ...campaign }) => ({
      ...campaign, ref: utxo.input, budget: String(budget), capacity: String(capacity), minimum: String(minimum),
      availableUnits: String(availableUnits), availableReward: String(availableReward),
    })),
    positions: [...market.positions, ...(authorized?.positions ?? [])].map(({ utxo, units, gross, claimed, ...position }) => ({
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
