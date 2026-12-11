import { addWitnesses, resolveTxHash, toUtxo, type TxWallet } from "@meshsdk/core";
import { buildMinswapDeposit, MINSWAP_BATCHER_FEE, MINSWAP_ORDER_DEPOSIT } from "depot-off-chain";
import { apiError, chain } from "../../../lib/server";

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
    const changeAddress = account.changeAddress;
    const payer: TxWallet = {
      getChangeAddress: async () => changeAddress,
      getNetworkId: async () => 0,
      getUtxos: async () => unspent,
    };

    if (body.action === "balance") {
      const balance = unspent.flatMap(utxo => utxo.output.amount)
        .filter(asset => asset.unit === pool.lpUnit)
        .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
      return Response.json({ units: String(balance) });
    }
    if (body.action === "acquire") {
      const amount = quantity(body.amount);
      const { tx, expected, minimum, outputIndex } = await buildMinswapDeposit(provider, payer, amount, pool);
      return Response.json({
        tx: tx.tx, networkFee: String(tx.fee), expiresAt: tx.validity?.until,
        acquisition: {
          amount: String(amount), expected: String(expected), minimum: String(minimum),
          batcherFee: String(MINSWAP_BATCHER_FEE), deposit: String(MINSWAP_ORDER_DEPOSIT), outputIndex,
        },
      });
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
        return Response.json({ tx: tx.tx, networkFee: String(tx.fee), expiresAt: tx.validity?.until });
      }
      case "commit":
      case "refund":
        if (campaign) {
          const tx = body.action === "commit"
            ? await depot.commit(payer, campaign, quantity(body.units))
            : await depot.refund(payer, campaign);
          return Response.json({ tx: tx.tx, networkFee: String(tx.fee), expiresAt: tx.validity?.until });
        }
        break;
      case "claim":
      case "redeem":
        if (position) {
          const { tx, rewardUnit, ...amounts } = await depot.prepareSettlement(payer, position, body.action === "redeem");
          return Response.json({
            tx: tx.tx, networkFee: String(tx.fee), expiresAt: tx.validity?.until,
            settlement: { rewardUnit, ...Object.fromEntries(Object.entries(amounts).map(([key, amount]) => [key, String(amount)])) },
          });
        }
        break;
    }
    throw new Error("This campaign or position is no longer available. Refresh to load its current state.");
  } catch (error) {
    return apiError(error);
  }
}
