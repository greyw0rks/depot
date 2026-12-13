import { bech32 } from "@scure/base";

export function asAddress(hex: string) {
  if (hex.startsWith("addr_test1")) return hex;
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("The wallet returned an invalid address.");
  const input = Uint8Array.from(hex.match(/../g)!, (byte) => Number.parseInt(byte, 16));
  if ((input[0] & 15) !== 0) throw new Error("Switch your wallet to Cardano Preprod.");
  return bech32.encode("addr_test", bech32.toWords(input), 200);
}
