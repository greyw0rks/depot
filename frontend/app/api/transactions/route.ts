import { addWitnesses, resolveTxHash, toUtxo, type BuiltTx, type TxWallet } from "@meshsdk/core";
import { buildMinswapDeposit, DEPOSIT, PREPROD_POOLS, MINSWAP_BATCHER_FEE, MINSWAP_ORDER_DEPOSIT } from "depot-off-chain";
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

export async function POST(request: Request) {
  try {
    const body = await request.json() as RequestBody;
    const { provider, depot, pool } = chain(body.market);
    if (body.action === "submit") {
      if (!hex(body.tx, 32768) || !hex(body.witnesses, 32768)) throw new Error("A signed Cardano transaction is required.");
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

    const { campaigns, positions } = await depot.list();
    const campaign = campaigns.find((entry) => entry.id === body.id);
    const position = positions.find((entry) => entry.id === body.id);
    switch (body.action) {
      case "fund": {
        const tx = await depot.fund(payer, {
          rewardUnit: typeof body.rewardUnit === "string" ? body.rewardUnit : "",
          budget: quantity(body.budget), capacity: quantity(body.capacity), minimum: quantity(body.minimum),
          closesAt: Number(body.closesAt), duration: Number(body.duration),
        });
        return preview(tx, { funding: reviewFundedCampaign(tx) });
      }
      case "commit":
      case "refund":
        if (campaign) {
          const tx = body.action === "commit"
            ? await depot.commit(payer, campaign, quantity(body.units))
            : await depot.refund(payer, campaign);
          return body.action === "commit" ? preview(tx, { commitment: reviewNewPosition(tx) }) : preview(tx, {
            refund: { rewardUnit: campaign.rewardUnit, rewards: String(campaign.availableReward), depositReturned: String(DEPOSIT) },
          });
        }
        break;
      case "claim":
      case "redeem":
        if (position) {
          const { tx, rewardUnit, ...amounts } = await depot.prepareSettlement(payer, position, body.action === "redeem");
          return preview(tx, {
            settlement: {
              rewardUnit, gross: String(amounts.gross), protocolFee: String(amounts.protocolFee),
              providerTopUp: String(amounts.providerTopUp), feeTopUp: String(amounts.feeTopUp),
              depositReturned: String(amounts.depositReturned),
            },
            position: { units: String(position.units), maturesAt: position.maturesAt },
          });
        }
        break;
    }
    throw new Error("This campaign or position is no longer available. Refresh to load its current state.");
  } catch (error) {
    return apiError(error);
  }
}
