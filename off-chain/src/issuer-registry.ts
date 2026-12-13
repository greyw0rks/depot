import {
  applyParamsToScript, deserializeAddress, deserializeDatum, guard, mConStr0, mConStr1, mScriptAddress, mint,
  output, resolveScriptHash, serializeAddressObj, serializeData, serializePlutusScript, spend, TxBuilder, type NetworkInput,
  type ScriptAddress, type TxWallet, type UTxO,
} from "@meshsdk/core";
import { bundledBlueprint } from "./blueprint.generated.js";
import { ADA, datumFields, makeValue, refData, type OutRef } from "./data.js";
import type { ChainProvider } from "./contract.js";

const marker = "4445504f545f49535355455253";
export type IssuerCredential = {
  organization: string;
  issuer: string;
  level: number;
  issuedAt: number;
  expiresAt: number;
  maxCapacity: bigint;
  maxBudget: bigint;
};
export type IssuerRoster = { suspended: boolean; credentials: IssuerCredential[] };

function integer(data: unknown): bigint {
  if (data && typeof data === "object" && "int" in data &&
    (typeof data.int === "string" || typeof data.int === "number" || typeof data.int === "bigint")) {
    return BigInt(data.int);
  }
  throw new Error("Invalid issuer registry integer.");
}

function bytes(data: unknown): string {
  if (data && typeof data === "object" && "bytes" in data && typeof data.bytes === "string") return data.bytes;
  throw new Error("Invalid issuer registry bytes.");
}

function decodeRoster(data: string): IssuerRoster {
  const [suspended, entries] = datumFields(deserializeDatum(data), 0, 2);
  if (!entries || typeof entries !== "object" || !("list" in entries) || !Array.isArray(entries.list)) {
    throw new Error("Invalid issuer registry credential list.");
  }
  const paused = Boolean(suspended && typeof suspended === "object" && "constructor" in suspended && Number(suspended.constructor) === 1);
  datumFields(suspended, paused ? 1 : 0, 0);
  const credentials = entries.list.map(value => {
    const [organization, issuer, level, issuedAt, expiresAt, maxCapacity, maxBudget] = datumFields(value, 0, 7);
    return {
      organization: bytes(organization), issuer: bytes(issuer), level: Number(integer(level)),
      issuedAt: Number(integer(issuedAt)), expiresAt: Number(integer(expiresAt)),
      maxCapacity: integer(maxCapacity), maxBudget: integer(maxBudget),
    };
  });
  return { suspended: paused, credentials };
}

function encodeRoster(roster: IssuerRoster) {
  return mConStr0([roster.suspended ? mConStr1([]) : mConStr0([]), roster.credentials.map(credential =>
    mConStr0([credential.organization, credential.issuer, credential.level, credential.issuedAt,
      credential.expiresAt, credential.maxCapacity, credential.maxBudget]))]);
}

export async function readIssuerRegistry(provider: ChainProvider, policyId: string) {
  if (!/^[0-9a-f]{56}$/.test(policyId)) throw new Error("Invalid issuer registry policy ID.");
  const registryAddress = serializeAddressObj(deserializeDatum<ScriptAddress>(serializeData(mScriptAddress(policyId))), 0);
  const unit = policyId + marker;
  const outputs = (await provider.fetchAddressUTxOs(registryAddress, unit)).filter(output =>
    output.output.address === registryAddress && output.output.amount.some(asset => asset.unit === unit && asset.quantity === "1"));
  if (outputs.length !== 1 || !outputs[0].output.plutusData) throw new Error("The Preprod issuer registry is unavailable.");
  return { utxo: outputs[0], roster: decodeRoster(outputs[0].output.plutusData) };
}

export class IssuerRegistry {
  readonly script;
  readonly policyId;
  readonly address;
  private readonly builder;

  constructor(
    readonly admin: string, readonly seed: OutRef, readonly provider: ChainProvider,
    network: NetworkInput = "preprod",
  ) {
    const code = bundledBlueprint?.validators.find(validator => validator.title === "issuer_registry.issuer_registry.spend")?.compiledCode;
    if (!code) throw new Error("Build the DEPOT issuer registry blueprint first.");
    if (!/^[0-9a-f]{56}$/.test(admin)) throw new Error("Invalid registry administrator payment key hash.");
    this.script = { code: applyParamsToScript(code, [admin, refData(seed)]), version: "V3" as const };
    this.policyId = resolveScriptHash(this.script.code, this.script.version);
    this.address = serializePlutusScript(this.script, undefined, 0).address;
    this.builder = new TxBuilder({ network, provider });
  }

  async initialize(wallet: TxWallet, roster: IssuerRoster, deposit = 24_000_000n) {
    const { changeAddress, utxos } = await this.builder.readPayer(wallet);
    const seed = utxos.find(utxo => utxo.txHash === this.seed.txHash && utxo.outputIndex === this.seed.outputIndex);
    if (!seed || deserializeAddress(changeAddress).pubKeyHash !== this.admin) {
      throw new Error("Connect the registry administrator with the original seed UTxO.");
    }
    return this.builder.build([
      spend.pubKey({ utxo: seed }), guard.pubKey({ address: changeAddress }),
      mint.plutus({ script: this.script, redeemer: { data: mConStr0([]) }, assets: { [marker]: 1n } }),
      output({
        address: this.address, value: { [ADA]: deposit, [this.policyId + marker]: 1n },
        datum: { type: "inline", data: encodeRoster(roster) },
      }),
    ], { payer: wallet });
  }

  async update(wallet: TxWallet, current: UTxO, roster: IssuerRoster) {
    const address = await wallet.getChangeAddress();
    if (deserializeAddress(address).pubKeyHash !== this.admin) throw new Error("Connect the registry administrator.");
    if (current.output.address !== this.address ||
      !current.output.amount.some(asset => asset.unit === this.policyId + marker && asset.quantity === "1")) {
      throw new Error("Load the current authenticated registry before changing issuer permissions.");
    }
    return this.builder.build([
      spend.plutus({ utxo: current, script: this.script, redeemer: { data: mConStr0([]) } }),
      guard.pubKey({ address }),
      output({
        address: this.address, value: makeValue(...current.output.amount.map<[string, bigint]>(asset => [asset.unit, BigInt(asset.quantity)])),
        datum: { type: "inline", data: encodeRoster(roster) },
      }),
    ], { payer: wallet });
  }
}
