import { deserializeDatum, type IFetcher } from "@meshsdk/core";
import { sha3_256 } from "@noble/hashes/sha3";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { ADA, datumFields, decodeAsset } from "./data.js";

const lpPolicy = "d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b";
const testTokenPolicy = "e16c2dc8ae937e8d3790c7fd7168d7b994621ba14ca11415f39fed72";

export const MIN_POOL = {
  pair: "ADA / MIN",
  dex: "Minswap V2",
  address: "addr_test1zrtt4xm4p84vse3g3l6swtf2rqs943t0w39ustwdszxt3l5rajt8r8wqtygrfduwgukk73m5gcnplmztc5tl5ngy0upqhns793",
  marker: lpPolicy + "4d5350",
  assets: [ADA, testTokenPolicy + "4d494e"],
  lpUnit: lpPolicy + "6c3ea488e6ff940bb6fb1b18fd605b5931d9fefde6440117015ba484cf321200",
};

export const TEST_USDC_UNIT = testTokenPolicy + "7455534443";
export const PREPROD_CONFIG = {
  lpUnit: MIN_POOL.lpUnit,
  feeReceiver: "addr_test1qrawws33vgal9yupsva7fwmfehklme898yfrgrvk6hj3hjtzf8hnwdk3y65u3qkzds80psve4rhcjatw7phg37y70jpqzcrxus",
};

export async function verifyPreprodPool(provider: Pick<IFetcher, "fetchAddressUTxOs">) {
  // Minswap V2 derives the LP name from the ordered pair's asset hashes.
  const pairHash = MIN_POOL.assets.map((unit) => sha3_256(hexToBytes(unit === ADA ? "" : unit)));
  const hashInput = new Uint8Array(64);
  hashInput.set(pairHash[0]);
  hashInput.set(pairHash[1], 32);
  const lpName = bytesToHex(sha3_256(hashInput));
  if (lpPolicy + lpName !== MIN_POOL.lpUnit) throw new Error("The configured Minswap LP name does not match the pool pair.");
  const candidates = await provider.fetchAddressUTxOs(MIN_POOL.address, MIN_POOL.lpUnit);
  for (const utxo of candidates) {
    if (!utxo.output.plutusData || utxo.output.address !== MIN_POOL.address ||
      !utxo.output.amount.some((a) => a.unit === MIN_POOL.marker && a.quantity === "1") ||
      !utxo.output.amount.some((a) => a.unit === MIN_POOL.lpUnit && BigInt(a.quantity) > 0n)) continue;
    const fields = datumFields(deserializeDatum(utxo.output.plutusData), 0);
    if (decodeAsset(fields[1]) === MIN_POOL.assets[0] && decodeAsset(fields[2]) === MIN_POOL.assets[1]) {
      return utxo.input;
    }
  }
  throw new Error("The provider could not find an authenticated ADA / MIN Minswap V2 pool.");
}
