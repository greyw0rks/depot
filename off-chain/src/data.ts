import {
  deserializeAddress,
  deserializeDatum,
  mConStr0,
  mConStr1,
  mConStr2,
  mPubKeyAddress,
  serializeAddressObj,
  type PubKeyAddress,
  type UTxO,
} from "@meshsdk/core";
import { blake2b } from "@noble/hashes/blake2b";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

export const DEPOSIT = 4_000_000n;
export const FEE_BPS = 300n;
export const ADA = "lovelace";

export type OutRef = { txHash: string; outputIndex: number };
export type CampaignTerms = {
  issuer: string;
  rewardUnit: string;
  budget: bigint;
  capacity: bigint;
  minimum: bigint;
  closesAt: number;
  duration: number;
};

export type Campaign = CampaignTerms & {
  kind: "campaign";
  id: string;
  availableUnits: bigint;
  availableReward: bigint;
};

export type Position = {
  kind: "position";
  id: string;
  campaignId: string;
  owner: string;
  rewardUnit: string;
  units: bigint;
  gross: bigint;
  claimed: bigint;
  startsAt: number;
  maturesAt: number;
};

export type State = Campaign | Position;
export type Live<T extends State> = T & { utxo: UTxO };
export type Value = Record<string, bigint>;

export function assetData(unit: string) {
  if (unit === ADA) return mConStr0(["", ""]);
  if (!/^[0-9a-f]{56}(?:[0-9a-f]{2}){0,32}$/.test(unit)) {
    throw new Error("Enter a policy ID followed by the hexadecimal asset name.");
  }
  return mConStr0([unit.slice(0, 56), unit.slice(56)]);
}

export function addressData(address: string) {
  const parsed = deserializeAddress(address);
  if (!parsed.pubKeyHash) throw new Error("DEPOT requires a payment-key address.");
  return mPubKeyAddress(
    parsed.pubKeyHash,
    parsed.stakeCredentialHash || parsed.stakeScriptCredentialHash || undefined,
    Boolean(parsed.stakeScriptCredentialHash),
  );
}

export function refData(ref: OutRef) {
  return mConStr0([ref.txHash, ref.outputIndex]);
}

export function stateName(tag: "00" | "01", ref: OutRef): string {
  const index = ref.outputIndex.toString(16).padStart(16, "0");
  return bytesToHex(blake2b(hexToBytes(tag + ref.txHash + index), { dkLen: 32 }));
}

export function encodeState(state: State) {
  if (state.kind === "campaign") {
    const terms = mConStr0([
      addressData(state.issuer), assetData(state.rewardUnit), state.budget,
      state.capacity, state.minimum, state.closesAt, state.duration,
    ]);
    return mConStr0([mConStr0([
      state.id, terms, state.availableUnits, state.availableReward,
    ])]);
  }
  return mConStr1([mConStr0([
    state.id, state.campaignId, addressData(state.owner), assetData(state.rewardUnit),
    state.units, state.gross, state.claimed, state.startsAt, state.maturesAt,
  ])]);
}

type DataConstructor = { constructor: bigint | number; fields: unknown[] };

export function datumFields(value: unknown, tag: number, length?: number): unknown[] {
  const data = value as DataConstructor;
  if (!data || Number(data.constructor) !== tag || !Array.isArray(data.fields) ||
    (length !== undefined && data.fields.length !== length)) {
    throw new Error("Unexpected on-chain datum.");
  }
  return data.fields;
}

function bytes(value: unknown): string {
  const raw = (value as { bytes?: unknown })?.bytes;
  if (typeof raw !== "string" || !/^(?:[0-9a-f]{2})*$/.test(raw)) {
    throw new Error("Unexpected byte string.");
  }
  return raw;
}

function integer(value: unknown): bigint {
  const raw = (value as { int?: unknown })?.int;
  if (typeof raw !== "bigint" && typeof raw !== "number") {
    throw new Error("Unexpected integer.");
  }
  return BigInt(raw);
}

function timestamp(value: unknown): number {
  const parsed = Number(integer(value));
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("Unexpected chain time.");
  return parsed;
}

export function decodeAsset(value: unknown): string {
  const [policy, name] = datumFields(value, 0, 2).map(bytes);
  return policy === "" && name === "" ? ADA : policy + name;
}

function decodeAddress(value: unknown): string {
  // Mesh's address decoder consumes its deserialized Plutus JSON at runtime.
  return serializeAddressObj(value as PubKeyAddress, 0);
}

export function decodeState(cbor: string): State {
  const value = deserializeDatum<DataConstructor>(cbor);
  if (Number(value.constructor) === 0) {
    const [id, terms, units, reward] = datumFields(datumFields(value, 0, 1)[0], 0, 4);
    const [issuer, asset, budget, capacity, minimum, closesAt, duration] = datumFields(terms, 0, 7);
    return {
      kind: "campaign", id: bytes(id), issuer: decodeAddress(issuer), rewardUnit: decodeAsset(asset),
      budget: integer(budget), capacity: integer(capacity), minimum: integer(minimum),
      closesAt: timestamp(closesAt), duration: timestamp(duration),
      availableUnits: integer(units), availableReward: integer(reward),
    };
  }
  const [id, campaign, owner, asset, units, gross, claimed, starts, matures] =
    datumFields(datumFields(value, 1, 1)[0], 0, 9);
  return {
    kind: "position", id: bytes(id), campaignId: bytes(campaign), owner: decodeAddress(owner),
    rewardUnit: decodeAsset(asset), units: integer(units), gross: integer(gross),
    claimed: integer(claimed), startsAt: timestamp(starts), maturesAt: timestamp(matures),
  };
}

export function makeValue(...entries: [string, bigint][]): Value {
  const amounts: Value = {};
  for (const [unit, amount] of entries) {
    if (amount !== 0n) amounts[unit] = (amounts[unit] ?? 0n) + amount;
  }
  return amounts;
}

export function escrowValue(state: State, policy: string, lpUnit: string): Value {
  const identity: [string, bigint] = [policy + state.id, 1n];
  const deposit: [string, bigint] = [ADA, DEPOSIT];
  return state.kind === "campaign"
    ? makeValue(deposit, identity, [state.rewardUnit, state.availableReward])
    : makeValue(deposit, identity, [lpUnit, state.units], [state.rewardUnit, state.gross - state.claimed]);
}

export function reservedReward(campaign: Pick<CampaignTerms, "budget" | "capacity">, units: bigint) {
  return campaign.budget * units / campaign.capacity;
}

export function vestedReward(position: Position, time: number): bigint {
  const elapsed = Math.min(Math.max(0, time - position.startsAt), position.maturesAt - position.startsAt);
  return position.gross * BigInt(elapsed) / BigInt(position.maturesAt - position.startsAt);
}

export function cumulativeFee(gross: bigint): bigint {
  return gross * FEE_BPS / 10_000n;
}

export function receiptData(source: OutRef, kind: "provider" | "fee" | "issuer") {
  const evidence = kind === "provider" ? mConStr0([]) : kind === "fee" ? mConStr1([]) : mConStr2([]);
  return mConStr0([refData(source), evidence]);
}
