import { deserializeAddress, deserializeDatum, serializeAddressObj, type PubKeyAddress } from "@meshsdk/core";
import { datumFields, decodeAsset, preprodPool, MINSWAP_ORDER_ENTERPRISE } from "depot-off-chain";
import { addressTxHashes, indexedTransactions, preprodQuery, type IndexedTx } from "../../../lib/preprod-index";
import { apiError } from "../../../lib/server";
import type { LpOrderStatus } from "../../../lib/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const hash = params.get("tx");
  const index = params.get("output");
  if (!hash || !/^[a-f0-9]{64}$/.test(hash) || !index || !/^\d{1,3}$/.test(index)) {
    return apiError(new Error("Enter a valid order output reference."));
  }

  try {
    const pool = preprodPool(params.get("market"));
    const [original] = await preprodQuery<IndexedTx>("tx_info", { _tx_hashes: [hash], _scripts: true, _bytecode: true });
    const respond = (status: LpOrderStatus) => Response.json(status);
    if (!original) return respond({ status: "submitted" });
    const order = original.outputs.find(out => out.tx_index === Number(index));
    if (!order?.inline_datum?.bytes ||
      deserializeAddress(order.payment_addr.bech32).scriptHash !== deserializeAddress(MINSWAP_ORDER_ENTERPRISE).scriptHash) {
      return apiError(new Error("This transaction output is not a Minswap V2 order."));
    }
    const fields = datumFields(deserializeDatum(order.inline_datum.bytes), 0, 9);
    datumFields(fields[6], 4, 3);
    if (decodeAsset(fields[5]) !== pool.lpUnit) return apiError(new Error("This order is for a different pool."));
    const receiver = serializeAddressObj(fields[3] as PubKeyAddress);
    const refundReceiver = serializeAddressObj(fields[1] as PubKeyAddress);
    const [utxo] = await preprodQuery<{ is_spent: boolean }>("utxo_info", { _utxo_refs: [hash + "#" + Number(index)] });
    if (!utxo?.is_spent) return respond({ status: "pending" });
    const related = await Promise.all([...new Set([receiver, refundReceiver])]
      .map(address => addressTxHashes(address, original.block_height - 1)));
    const transactions = await indexedTransactions([...new Set(related.flat())]);
    const settlement = transactions.find(tx => (tx.inputs ?? []).some(input => input.tx_hash === hash && input.tx_index === Number(index)));
    if (!settlement) return respond({ status: "processed" });
    const units = settlement.outputs.filter(out => out.payment_addr.bech32 === receiver)
      .flatMap(out => out.asset_list ?? []).filter(asset => asset.policy_id + asset.asset_name === pool.lpUnit)
      .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
    return respond(units > 0n
      ? { status: "filled", units: String(units), tx: settlement.tx_hash }
      : { status: "returned", tx: settlement.tx_hash });
  } catch (error) {
    return apiError(error, 503);
  }
}
