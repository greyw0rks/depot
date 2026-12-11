import { deserializeAddress, deserializeDatum, mConStr, mConStr0, mConStr1, mScriptAddress, message, output, serializeAddressObj, serializeData, TxBuilder, validity, type IFetcher, type ScriptAddress, type TxWallet } from "@meshsdk/core";
import type { ChainProvider } from "./contract.js";
import { sha3_256 } from "@noble/hashes/sha3";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { ADA, addressData, assetData, datumFields, decodeAsset } from "./data.js";

const lpPolicy = "d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b";
const testTokenPolicy = "e16c2dc8ae937e8d3790c7fd7168d7b994621ba14ca11415f39fed72";

export const MIN_POOL = {
  id: "ada-min",
  pair: "ADA / MIN",
  dex: "Minswap V2",
  address: "addr_test1zrtt4xm4p84vse3g3l6swtf2rqs943t0w39ustwdszxt3l5rajt8r8wqtygrfduwgukk73m5gcnplmztc5tl5ngy0upqhns793",
  marker: lpPolicy + "4d5350",
  assets: [ADA, testTokenPolicy + "4d494e"],
  lpUnit: lpPolicy + "6c3ea488e6ff940bb6fb1b18fd605b5931d9fefde6440117015ba484cf321200",
};

export const PREPROD_POOLS = [
  MIN_POOL,
  {
    ...MIN_POOL, id: "ada-hosky", pair: "ADA / HOSKY",
    assets: [ADA, "63f9a5fc96d4f87026e97af4569975016b50eef092a46859b61898e50014df10484f534b59"],
    lpUnit: lpPolicy + "fe571eb73de1c018606191bb55dc4acebd48fae910ba21f2b7eab622b3049310",
  },
  {
    ...MIN_POOL, id: "ada-indy", pair: "ADA / INDY",
    assets: [ADA, "63f9a5fc96d4f87026e97af4569975016b50eef092a46859b61898e50014df10494e4459"],
    lpUnit: lpPolicy + "a0355aac7d1abaeb835d7d5da18e8cbb860961389b0c9c429b771ee9691b30b1",
  },
] satisfies (typeof MIN_POOL)[];

export function preprodPool(id?: string | null) {
  if (!id) return MIN_POOL;
  const pool = PREPROD_POOLS.find(pool => pool.id === id);
  if (!pool) throw new Error("Select a supported Preprod market.");
  return pool;
}

export const TEST_USDC_UNIT = testTokenPolicy + "7455534443";
export const PREPROD_CONFIG = {
  lpUnit: MIN_POOL.lpUnit,
  feeReceiver: "addr_test1qrawws33vgal9yupsva7fwmfehklme898yfrgrvk6hj3hjtzf8hnwdk3y65u3qkzds80psve4rhcjatw7phg37y70jpqzcrxus",
};

async function authenticatedPool(provider: Pick<IFetcher, "fetchAddressUTxOs">, pool: typeof MIN_POOL) {
  // Minswap V2 derives the LP name from the ordered pair's asset hashes.
  const pairHash = pool.assets.map((unit) => sha3_256(hexToBytes(unit === ADA ? "" : unit)));
  const hashInput = new Uint8Array(64);
  hashInput.set(pairHash[0]);
  hashInput.set(pairHash[1], 32);
  const lpName = bytesToHex(sha3_256(hashInput));
  if (lpPolicy + lpName !== pool.lpUnit) throw new Error("The configured Minswap LP name does not match the pool pair.");
  const candidates = await provider.fetchAddressUTxOs(pool.address, pool.lpUnit);
  for (const utxo of candidates) {
    if (!utxo.output.plutusData || utxo.output.address !== pool.address ||
      !utxo.output.amount.some((a) => a.unit === pool.marker && a.quantity === "1") ||
      !utxo.output.amount.some((a) => a.unit === pool.lpUnit && BigInt(a.quantity) > 0n)) continue;
    const fields = datumFields(deserializeDatum(utxo.output.plutusData), 0);
    if (decodeAsset(fields[1]) === pool.assets[0] && decodeAsset(fields[2]) === pool.assets[1]) {
      return { utxo, fields };
    }
  }
  throw new Error("The provider could not find the authenticated " + pool.pair + " Minswap V2 pool.");
}

export async function verifyPreprodPool(provider: Pick<IFetcher, "fetchAddressUTxOs">, pool = MIN_POOL) {
  return (await authenticatedPool(provider, pool)).utxo.input;
}

export async function readPreprodPool(provider: Pick<IFetcher, "fetchAddressUTxOs">, pool = MIN_POOL) {
  const { utxo, fields } = await authenticatedPool(provider, pool);
  const integer = (field: unknown) => String((field as { int: number | bigint }).int);
  return {
    ref: utxo.input,
    lpSupply: integer(fields[3]),
    reserveAda: integer(fields[4]),
    reserveToken: integer(fields[5]),
  };
}

export const MINSWAP_ORDER_ENTERPRISE = "addr_test1wrdf2f2x8pq3wwk3yv936ksmt59rz94mm66yzge8zj9pk7s0kjph3";
export const MINSWAP_BATCHER_FEE = 2_000_000n;
export const MINSWAP_ORDER_DEPOSIT = 2_000_000n;

function squareRoot(value: bigint): bigint {
  if (value < 2n) return value;
  let root = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  for (let next = (root + value / root) / 2n; next < root; next = (root + value / root) / 2n) {
    root = next;
  }
  return root;
}

export function quoteSingleAssetDeposit(amount: bigint, reserveADA: bigint, supply: bigint, fee: bigint) {
  // The Minswap V2 deposit formula with token B's deposit amount fixed at zero.
  const basis = 10_000n;
  if (amount <= 0n || reserveADA <= 0n || supply <= 0n || fee < 0n || fee >= basis) {
    throw new Error("Minswap could not quote this deposit.");
  }
  const b = (2n * basis - fee) * reserveADA;
  const denominator = 2n * (basis - fee);
  const swap = squareRoot(b * b + 4n * amount * reserveADA * basis * (basis - fee)) - b;
  return (amount * denominator - swap) * supply / (reserveADA * denominator + swap);
}

export async function buildMinswapDeposit(provider: ChainProvider, wallet: TxWallet, amount: bigint, pool = MIN_POOL) {
  if (amount < 1_000_000n) throw new Error("Enter at least 1 test ADA for liquidity.");
  const [{ fields }, tip] = await Promise.all([authenticatedPool(provider, pool), provider.fetchLatestBlock?.()]);
  const slot = Number(tip?.slot);
  if (!Number.isSafeInteger(slot) || slot < 0) throw new Error("Preprod did not return a usable chain tip.");
  const readInt = (index: number) => BigInt((fields[index] as { int: number | bigint }).int);
  const reserveADA = readInt(4);
  if (amount > reserveADA / 20n) throw new Error("Use at most 5% of the pool's ADA reserve per order.");
  const expected = quoteSingleAssetDeposit(amount, reserveADA, readInt(3), readInt(6));
  const minimum = expected * 95n / 100n;
  if (minimum < 1n) throw new Error("The deposit is too small to receive LP tokens.");
  const builder = new TxBuilder({ network: "preprod", provider });
  const { changeAddress } = await builder.readPayer(wallet);
  const { pubKeyHash, stakeCredentialHash, stakeScriptCredentialHash } = deserializeAddress(changeAddress);
  if (!changeAddress.startsWith("addr_test1") || !pubKeyHash) throw new Error("Use a Preprod payment-key wallet.");
  const orderHash = deserializeAddress(MINSWAP_ORDER_ENTERPRISE).scriptHash;
  // Use Mesh's script credential at the wallet's stake credential, like the V2 SDK.
  const address = stakeCredentialHash || stakeScriptCredentialHash
    ? serializeAddressObj(deserializeDatum<ScriptAddress>(serializeData(
      mScriptAddress(orderHash, stakeCredentialHash || stakeScriptCredentialHash, Boolean(stakeScriptCredentialHash)),
    )))
    : MINSWAP_ORDER_ENTERPRISE;
  const recipient = addressData(changeAddress);
  const datum = mConStr0([
    mConStr0([pubKeyHash]), recipient, mConStr0([]), recipient, mConStr0([]), assetData(pool.lpUnit),
    mConStr(4, [mConStr0([amount, 0n]), minimum, mConStr1([])]), MINSWAP_BATCHER_FEE, mConStr1([]),
  ]);
  const tx = await builder.build([
    output({
      address, value: { lovelace: amount + MINSWAP_BATCHER_FEE + MINSWAP_ORDER_DEPOSIT },
      datum: { type: "inline", data: datum }, label: "minswap-order",
    }),
    validity({ invalidBefore: slot, invalidHereafter: slot + 180 }),
    message({ text: "SDK Minswap: Zap Order" }),
  ], { payer: wallet });
  const order = tx.outputs.find(out => out.label === "minswap-order");
  if (!order) throw new Error("The Minswap order output could not be built.");
  return { tx, expected, minimum, outputIndex: order.outputIndex, orderAddress: address };
}
