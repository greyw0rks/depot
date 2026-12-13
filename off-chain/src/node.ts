import {
  BlockfrostProvider, customNetwork, KoiosProvider, MeshWallet, YaciProvider,
  type UTxO,
} from "@meshsdk/core";

type KoiosOutput = {
  tx_hash: string;
  tx_index: number;
  address: string;
  value: string;
  asset_list: { policy_id: string; asset_name: string; quantity: string }[];
  inline_datum: { bytes: string } | null;
  datum_hash: string | null;
  reference_script: { hash: string } | null;
};

class PreprodKoios extends KoiosProvider {
  async fetchAddressUTxOs(address: string, asset?: string): Promise<UTxO[]> {
    // Koios's address_info method truncates pools with large UTxO sets. Query
    // the chosen asset at the ledger endpoint when verifying a pool.
    const url = asset ? "asset_utxos?address=eq." + encodeURIComponent(address) : "address_utxos";
    const body = asset
      ? { _asset_list: [[asset.slice(0, 56), asset.slice(56)]], _extended: true }
      : { _addresses: [address], _extended: true };
    const rows = await this.post(url, body) as KoiosOutput[];
    if (!Array.isArray(rows)) throw new Error("Koios returned no UTxO list.");
    return rows.map((row) => ({
      input: { txHash: row.tx_hash, outputIndex: row.tx_index },
      output: {
        address: row.address,
        amount: [
          { unit: "lovelace", quantity: row.value },
          ...row.asset_list.map((item) => ({ unit: item.policy_id + item.asset_name, quantity: item.quantity })),
        ],
        plutusData: row.inline_datum?.bytes,
        dataHash: row.datum_hash ?? undefined,
        scriptHash: row.reference_script?.hash,
      },
    }));
  }
}

export async function localNetwork(provider: YaciProvider) {
  const block = await provider.fetchLatestBlock();
  const time = Number(block.time);
  const slot = Number(block.slot);
  if (!Number.isFinite(time) || !Number.isFinite(slot)) throw new Error("Yaci returned no usable block.");
  return customNetwork({
    name: "depot-devnet",
    systemStart: time * 1000 - slot * 1000,
    slotLengthMs: 1000,
    epochLength: 432000,
  });
}

export function redactProviderCredentials(message: string) {
  const credentials = [process.env.DEMETER_BLOCKFROST_API_KEY, process.env.BLOCKFROST_PROJECT_ID];
  for (const credential of credentials) {
    const key = credential?.trim();
    if (key) message = message.replaceAll(key, "[redacted]").replaceAll(key.toLowerCase(), "[redacted]");
  }
  return message;
}

export function nodePreprodProvider() {
  const demeterKey = process.env.DEMETER_BLOCKFROST_API_KEY?.trim();
  if (demeterKey) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(demeterKey)) {
      throw new Error("Enter a valid Demeter Blockfrost port key.");
    }
    // Mesh's custom-URL constructor has no auth header option. Demeter accepts the port key as a DNS label.
    return new BlockfrostProvider(`https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`);
  }
  const key = process.env.BLOCKFROST_PROJECT_ID?.trim();
  if (key && !key.startsWith("preprod")) throw new Error("Use a Cardano Preprod Blockfrost project ID.");
  return key
    ? new BlockfrostProvider(key)
    : new PreprodKoios("preprod");
}

export async function testWallet(
  provider: BlockfrostProvider | KoiosProvider | YaciProvider,
  words?: string[],
) {
  const seed = words ?? MeshWallet.brew();
  const wallet = new MeshWallet({
    networkId: 0, fetcher: provider, submitter: provider,
    key: { type: "mnemonic", words: Array.isArray(seed) ? seed : seed.split(" ") },
  });
  await wallet.init();
  return wallet;
}
