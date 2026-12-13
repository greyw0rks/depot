import { addWitnesses, core, resolveTxHash, toUtxo, type BuiltTx, type TxWallet } from "@meshsdk/core";
import { buildMinswapDeposit, decodeState, DEPOSIT, depotScript, PREPROD_CONFIG, PREPROD_POOLS, MINSWAP_BATCHER_FEE, MINSWAP_ORDER_DEPOSIT } from "depot-off-chain";
import { legacyCampaigns } from "../../../lib/legacy-campaigns";
import { apiError, chain } from "../../../lib/server";
import { reviewFundedCampaign, reviewNewPosition, reviewTransaction } from "../../../lib/transaction-review";
import type { TransactionReview } from "../../../lib/view";
import { asAddress } from "../../../lib/wallet-address";

export const runtime = "nodejs";

type RequestBody = {
  action?: "fund" | "commit" | "claim" | "redeem" | "refund" | "submit" | "acquire" | "balance";
  id?: string;
  market?: string;
  wallet?: { changeAddress?: string; networkId?: number; utxos?: string[] };
  rewardUnit?: string;
  budget?: string;
  capacity?: string;
  minimum?: string;
  closesAt?: number;
  duration?: number;
  units?: string;
  amount?: string;
  tx?: string;
  witnesses?: string;
};

function hex(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && /^(?:[0-9a-f]{2})+$/i.test(value);
}

function quantity(value: unknown): bigint {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value)) throw new Error("Enter a whole quantity in base units.");
  return BigInt(value);
}

function checksLegacyPublication(tx: string) {
  const { body } = core.deserializeTx(tx).toCore();
  if (!body.mint?.size) return;
  for (const pool of PREPROD_POOLS) {
    const { policyId, address } = depotScript({ ...PREPROD_CONFIG, lpUnit: pool.lpUnit });
    if (![...body.mint].some(([unit, amount]) => unit.startsWith(policyId) && amount > 0n)) continue;
    for (const output of body.outputs) {
      if (output.address !== address || !output.datum) continue;
      const state = decodeState(core.PlutusData.fromCore(output.datum).toCbor());
      if (state.kind === "campaign" && (!legacyCampaigns.has(state.id) || body.mint.get(core.AssetId(policyId + state.id)) === 1n)) {
        throw new Error("New campaigns require the issuer registry. Only previously published campaigns use the legacy contract.");
      }
    }
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as RequestBody;
    const { provider, depot, curated, pool } = chain(body.market);
    if (body.action === "fund" && !curated) return apiError(new Error("New funding requires a configured issuer registry."), 403);
    if (body.action === "submit") {
      if (!hex(body.tx, 32768) || !hex(body.witnesses, 32768)) throw new Error("A signed Cardano transaction is required.");
      checksLegacyPublication(body.tx);
      const signed = await addWitnesses(body.tx, body.witnesses);
      const hash = resolveTxHash(signed);
      try {
        const txHash = await provider.submitTx(signed);
        return Response.json({ txHash });
      } catch (error) {
        const previous = await provider.fetchTxInfo(hash).catch(() => null);
        if (previous) return Response.json({ txHash: hash });
        throw error;
      }
    }

    const account = body.wallet;
    if (!account || account.networkId !== 0 || !hex(account.changeAddress, 160) ||
      !Array.isArray(account.utxos) || account.utxos.length === 0 ||
      account.utxos.length > 200 || !account.utxos.every((entry) => hex(entry, 32768))) {
      throw new Error("Connect a funded Cardano Preprod wallet.");
    }
    const walletOutputs = account.utxos.map(toUtxo);
    const addresses = [...new Set(walletOutputs.map((utxo) => utxo.address))];
    const onPreprod = (await Promise.all(addresses.map((address) => provider.fetchAddressUTxOs(address)))).flat();
    const references = new Map(onPreprod.map((u) => [u.input.txHash + "#" + u.input.outputIndex, u]));
    const requested = new Set(walletOutputs.map(u => u.txHash + "#" + u.outputIndex));
    const unspent = [...requested].flatMap(ref => {
      const indexed = references.get(ref);
      return indexed ? [indexed] : [];
    });
    if (!unspent.length) throw new Error("These wallet outputs were not found on Preprod. Check the wallet network and refresh.");
    const changeAddress = asAddress(account.changeAddress);
    const payer: TxWallet = {
      getChangeAddress: async () => changeAddress,
      getNetworkId: async () => 0,
      getUtxos: async () => unspent,
    };

    if (body.action === "balance") {
      const balances = new Map(PREPROD_POOLS.map(({ lpUnit }) => [lpUnit, 0n]));
      for (const { output } of unspent) {
        for (const asset of output.amount) {
          const existing = balances.get(asset.unit);
          if (existing !== undefined) balances.set(asset.unit, existing + BigInt(asset.quantity));
        }
      }
      const byMarket = Object.fromEntries(PREPROD_POOLS.map(({ id, lpUnit }) => [id, String(balances.get(lpUnit) ?? 0n)]));
      return Response.json({ units: byMarket[pool.id], byMarket });
    }

    const preview = (tx: BuiltTx, details: Partial<TransactionReview> = {}, destination = depot.deployment.address) =>
      Response.json({ ...reviewTransaction(tx, changeAddress, destination), ...details });

    if (body.action === "acquire") {
      const amount = quantity(body.amount);
      const { tx, expected, minimum, outputIndex, orderAddress } = await buildMinswapDeposit(provider, payer, amount, pool);
      return preview(tx, {
        acquisition: {
          amount: String(amount), expected: String(expected), minimum: String(minimum),
          batcherFee: String(MINSWAP_BATCHER_FEE), deposit: String(MINSWAP_ORDER_DEPOSIT), outputIndex,
        },
      }, orderAddress);
    }

    const authorized = body.action === "fund" ? undefined : await curated?.list();
    const curatedCampaign = authorized?.campaigns.find(entry => entry.id === body.id);
    const curatedPosition = authorized?.positions.find(entry => entry.id === body.id);
    const legacy = !curatedCampaign && !curatedPosition && body.action !== "fund" ? await depot.list() : undefined;
    const campaign = curatedCampaign ?? legacy?.campaigns.find(entry =>
      entry.id === body.id && (body.action !== "commit" || legacyCampaigns.has(entry.id)));
    const position = curatedPosition ?? legacy?.positions.find(entry => entry.id === body.id);
    const contract = curatedCampaign || curatedPosition ? curated! : depot;
    switch (body.action) {
      case "fund": {
        if (!curated) throw new Error("The issuer registry is unavailable.");
        const tx = await curated.fund(payer, {
          rewardUnit: typeof body.rewardUnit === "string" ? body.rewardUnit : "",
          budget: quantity(body.budget), capacity: quantity(body.capacity), minimum: quantity(body.minimum),
          closesAt: Number(body.closesAt), duration: Number(body.duration),
        });
        return preview(tx, { funding: reviewFundedCampaign(tx) }, curated.deployment.address);
      }
      case "commit":
      case "refund":
        if (campaign) {
          const tx = body.action === "commit"
            ? await contract.commit(payer, campaign, quantity(body.units))
            : await contract.refund(payer, campaign);
          return body.action === "commit" ? preview(tx, { commitment: reviewNewPosition(tx) }, contract.deployment.address) : preview(tx, {
            refund: { rewardUnit: campaign.rewardUnit, rewards: String(campaign.availableReward), depositReturned: String(DEPOSIT) },
          }, contract.deployment.address);
        }
        break;
      case "claim":
      case "redeem":
        if (position) {
          const { tx, rewardUnit, ...amounts } = await contract.prepareSettlement(payer, position, body.action === "redeem");
          return preview(tx, {
            settlement: {
              rewardUnit, gross: String(amounts.gross), protocolFee: String(amounts.protocolFee),
              providerTopUp: String(amounts.providerTopUp), feeTopUp: String(amounts.feeTopUp),
              depositReturned: String(amounts.depositReturned),
            },
            position: { units: String(position.units), maturesAt: position.maturesAt },
          }, contract.deployment.address);
        }
        break;
    }
    throw new Error("This campaign or position is no longer available. Refresh to load its current state.");
  } catch (error) {
    return apiError(error);
  }
}
