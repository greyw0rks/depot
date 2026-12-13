// Koios exposes the resolved inputs of historical Preprod transactions.
export type IndexedAsset = { policy_id: string; asset_name: string; quantity: string };
export type IndexedOutput = {
  tx_hash: string;
  tx_index: number;
  payment_addr: { bech32: string };
  inline_datum?: { bytes: string };
  asset_list?: IndexedAsset[];
};
export type IndexedTx = {
  tx_hash: string;
  tx_timestamp: number;
  block_height: number;
  absolute_slot: number;
  tx_block_index: number;
  inputs: IndexedOutput[];
  outputs: IndexedOutput[];
};

export async function preprodQuery<T>(path: string, body: object): Promise<T[]> {
  const response = await fetch("https://preprod.koios.rest/api/v1/" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000), cache: "no-store",
  });
  if (!response.ok) throw new Error("The Preprod history index is temporarily unavailable.");
  const rows: T[] = await response.json();
  if (!Array.isArray(rows)) throw new Error("The Preprod history index did not return a list.");
  return rows;
}

export async function addressTxHashes(address: string, afterBlock?: number) {
  const hashes: string[] = [];
  const limit = 200;
  for (let offset = 0; ; offset += limit) {
    const page = await preprodQuery<{ tx_hash: string }>(
      `address_txs?limit=${limit}&offset=${offset}&order=block_height.asc,tx_hash.asc`,
      { _addresses: [address], ...(afterBlock === undefined ? {} : { _after_block_height: afterBlock }) },
    );
    hashes.push(...page.map(row => row.tx_hash));
    if (page.length < limit) return [...new Set(hashes)];
  }
}

export async function indexedTransactions(hashes: string[]) {
  const transactions: IndexedTx[] = [];
  for (let offset = 0; offset < hashes.length; offset += 35) {
    const batch = hashes.slice(offset, offset + 35);
    const rows = await preprodQuery<IndexedTx>("tx_info", { _tx_hashes: batch, _inputs: true, _assets: true, _scripts: true, _bytecode: true });
    if (rows.length !== batch.length) throw new Error("Some Preprod transactions are still being indexed. Try again shortly.");
    transactions.push(...rows);
  }
  return transactions.sort((a, b) => a.block_height - b.block_height || a.tx_block_index - b.tx_block_index);
}
