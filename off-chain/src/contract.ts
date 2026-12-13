import {
  applyParamsToScript, deserializeAddress, guard, mConStr0, mConStr1, mConStr2, mConStr3,
  mint, output, referenceInput, resolveScriptHash, serializePlutusScript, spend, TxBuilder, validity,
  type BuiltTx, type IFetcher, type ISubmitter, type NetworkInput, type TxPart, type TxWallet, type UTxO,
} from "@meshsdk/core";
import { bundledBlueprint, legacyDepotCode } from "./blueprint.generated.js";
import { readIssuerRegistry } from "./issuer-registry.js";
import {
  ADA, DEPOSIT, addressData, assetData, cumulativeFee, decodeState, encodeState,
  escrowValue, makeValue, receiptData, refData, reservedReward, stateName, vestedReward,
  type Campaign, type CampaignTerms, type Live, type OutRef, type Position, type State, type Value,
} from "./data.js";

export const LANGUAGE_VERSION = "V3" as const;
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};
export type DepotConfig = {
  lpUnit: string;
  feeReceiver: string;
  issuerRegistry?: { policyId: string; rewardUnit: string };
};
export type ChainProvider = IFetcher & ISubmitter;

export function depotScript(config: DepotConfig) {
  const code = config.issuerRegistry
    ? bundledBlueprint?.validators.find(v => v.title === "depot.curated.spend")?.compiledCode
    : legacyDepotCode;
  if (!code) throw new Error("Build the DEPOT blueprint with just build-on-chain first.");
  if (config.lpUnit === ADA) throw new Error("The eligible LP position must be a native asset.");
  const base = mConStr0([assetData(config.lpUnit), addressData(config.feeReceiver)]);
  const applied = applyParamsToScript(code, config.issuerRegistry
    ? [base, config.issuerRegistry.policyId, assetData(config.issuerRegistry.rewardUnit)]
    : [base]);
  const script = { code: applied, version: LANGUAGE_VERSION };
  return {
    script,
    address: serializePlutusScript(script, undefined, 0).address,
    policyId: resolveScriptHash(applied, LANGUAGE_VERSION),
  };
}

export const RECEIPT_ADA_FLOOR = 2_000_000n;

type Clock = { slot: number; time: number };

export class Depot {
  readonly deployment: ReturnType<typeof depotScript>;
  private readonly builder: TxBuilder;
  private readonly ttlSlots: number;

  constructor(
    readonly config: DepotConfig,
    readonly provider: ChainProvider,
    options: { network?: NetworkInput; ttlSlots?: number } = {},
  ) {
    this.deployment = depotScript(config);
    this.builder = new TxBuilder({ network: options.network ?? "preprod", provider });
    this.ttlSlots = options.ttlSlots ?? 90;
  }

  async tip(): Promise<Clock> {
    const block = await this.provider.fetchLatestBlock?.();
    const slot = Number(block?.slot);
    const time = Number(block?.time) * 1000;
    if (!Number.isSafeInteger(slot) || slot < 0 || !Number.isSafeInteger(time) || time <= 0) {
      throw new Error("The chain provider did not return a usable tip.");
    }
    return { slot, time };
  }

  private window(tip: Clock, until = Infinity) {
    // Preprod and the scaffold's Yaci devnet both produce one-second slots.
    const slots = Math.min(this.ttlSlots, Math.floor((until - tip.time) / 1000));
    if (slots < 1) throw new Error("Enrollment has closed.");
    return {
      part: validity({ invalidBefore: tip.slot, invalidHereafter: tip.slot + slots }),
      upper: tip.time + slots * 1000,
    };
  }

  private stateOutput(state: State) {
    return output({
      address: this.deployment.address,
      value: escrowValue(state, this.deployment.policyId, this.config.lpUnit),
      datum: { type: "inline", data: encodeState(state) },
      label: state.kind,
    });
  }

  private spendState(utxo: UTxO, data: ReturnType<typeof mConStr0> | ReturnType<typeof mConStr1> | ReturnType<typeof mConStr2> | ReturnType<typeof mConStr3>) {
    return spend.plutus({ utxo, script: this.deployment.script, redeemer: { data } });
  }

  private receipt(
    address: string, value: Value, source: OutRef, kind: "provider" | "fee" | "issuer",
  ): TxPart[] {
    if (Object.keys(value).length === 0) return [];
    // A Cardano output holding a receipt datum needs min ADA. Even an ADA
    // reward can be smaller than that minimum. Any top-up comes from the payer.
    const coin = value[ADA] ?? 0n;
    return [output({
      address,
      value: { ...value, [ADA]: coin >= RECEIPT_ADA_FLOOR ? coin : RECEIPT_ADA_FLOOR },
      datum: { type: "inline", data: receiptData(source, kind) },
      label: kind,
    })];
  }

  private settlement(position: Live<Position>, vested: bigint, redeem: boolean) {
    const due = vested - position.claimed;
    const fee = cumulativeFee(vested) - cumulativeFee(position.claimed);
    const providerValue = makeValue(
      [ADA, redeem ? DEPOSIT : 0n],
      [this.config.lpUnit, redeem ? position.units : 0n],
      [position.rewardUnit, due - fee],
    );
    const feeValue = makeValue([position.rewardUnit, fee]);
    return {
      gross: due, fee, rewardUnit: position.rewardUnit, providerValue, feeValue,
      parts: [
        ...this.receipt(position.owner, providerValue, position.utxo.input, "provider"),
        ...this.receipt(this.config.feeReceiver, feeValue, position.utxo.input, "fee"),
      ],
    };
  }

  private settlementReview(tx: BuiltTx, settlement: ReturnType<Depot["settlement"]>, redeem: boolean) {
    const lovelace = (label: string) => tx.outputs.find(out => out.label === label)?.value[ADA] ?? 0n;
    return {
      tx, rewardUnit: settlement.rewardUnit, gross: settlement.gross, protocolFee: settlement.fee,
      providerTopUp: lovelace("provider") - (settlement.providerValue[ADA] ?? 0n),
      feeTopUp: lovelace("fee") - (settlement.feeValue[ADA] ?? 0n),
      depositReturned: redeem ? DEPOSIT : 0n,
    };
  }

  async fund(wallet: TxWallet, input: Omit<CampaignTerms, "issuer">) {
    const { changeAddress: issuer, utxos } = await this.builder.readPayer(wallet);
    const issuerKey = deserializeAddress(issuer).pubKeyHash;
    const seed = utxos.find((u) => !u.script && deserializeAddress(u.address).pubKeyHash === issuerKey);
    if (!seed) throw new Error("Fund this Preprod wallet with test ADA before creating a campaign.");
    assetData(input.rewardUnit);
    if (input.rewardUnit === this.config.lpUnit || input.rewardUnit.startsWith(this.deployment.policyId)) {
      throw new Error("Use ADA or a reward token different from the LP and DEPOT state tokens.");
    }
    if (input.minimum <= 0n || input.capacity < input.minimum || input.budget <= 0n ||
      input.budget * input.minimum < input.capacity) {
      throw new Error("Set a positive minimum, capacity and budget that pays at least one reward unit per commitment.");
    }
    if (!Number.isSafeInteger(input.duration) || input.duration < 1000 ||
      !Number.isSafeInteger(input.closesAt)) throw new Error("Enter a valid term and enrollment deadline.");
    const tip = await this.tip();
    const { part, upper } = this.window(tip);
    const authority = this.config.issuerRegistry;
    const approval: TxPart[] = [];
    if (authority) {
      const { roster, utxo } = await readIssuerRegistry(this.provider, authority.policyId);
      const credential = roster.credentials.find(entry => entry.issuer === issuerKey);
      if (roster.suspended || !credential || credential.issuedAt > tip.time || credential.expiresAt < upper) {
        throw new Error("An active issuer credential is required to fund a campaign.");
      }
      if (input.capacity > credential.maxCapacity || input.budget > credential.maxBudget) {
        throw new Error("Campaign capacity or budget exceeds this issuer credential’s limit.");
      }
      const maxTerm = 30 * 86_400_000;
      if (input.duration > maxTerm || input.closesAt > upper + maxTerm) {
        throw new Error("Enrollment and lock periods may be at most 30 days.");
      }
      if (input.rewardUnit !== ADA && input.rewardUnit !== authority.rewardUnit) {
        throw new Error("This campaign reward asset is not approved.");
      }
      approval.push(referenceInput({ utxo: utxo.input }));
    }
    if (input.closesAt <= upper) throw new Error("The enrollment deadline must allow time for wallet signing.");
    const id = stateName("00", seed);
    const campaign: Campaign = {
      ...input, issuer, kind: "campaign", id, availableUnits: input.capacity, availableReward: input.budget,
    };
    return this.builder.build([
      spend.pubKey({ utxo: seed, label: "campaign seed" }),
      guard.pubKey({ address: issuer }), part, ...approval,
      mint.plutus({ script: this.deployment.script, redeemer: { data: mConStr0([refData(seed)]) }, assets: { [id]: 1n } }),
      this.stateOutput(campaign),
    ], { payer: wallet });
  }

  async commit(wallet: TxWallet, campaign: Live<Campaign>, units: bigint) {
    if (units < campaign.minimum || units > campaign.availableUnits) {
      throw new Error("Choose an LP quantity within this campaign’s remaining capacity.");
    }
    const gross = reservedReward(campaign, units);
    if (gross <= 0n || gross > campaign.availableReward) throw new Error("The campaign has insufficient rewards.");
    const { changeAddress: owner } = await this.builder.readPayer(wallet);
    const { part, upper } = this.window(await this.tip(), campaign.closesAt);
    const source = campaign.utxo.input;
    const id = stateName("01", source);
    const next: Campaign = {
      ...campaign, availableUnits: campaign.availableUnits - units, availableReward: campaign.availableReward - gross,
    };
    const position: Position = {
      kind: "position", id, campaignId: campaign.id, owner, rewardUnit: campaign.rewardUnit,
      units, gross, claimed: 0n, startsAt: upper, maturesAt: upper + campaign.duration,
    };
    return this.builder.build([
      this.spendState(campaign.utxo, mConStr0([addressData(owner), units])),
      guard.pubKey({ address: owner }), part,
      mint.plutus({ script: this.deployment.script, redeemer: { data: mConStr1([refData(source)]) }, assets: { [id]: 1n } }),
      this.stateOutput(next), this.stateOutput(position),
    ], { payer: wallet });
  }

  private burn(state: Live<State>) {
    return mint.plutus({
      script: this.deployment.script,
      redeemer: { data: mConStr2([refData(state.utxo.input)]) },
      assets: { [state.id]: -1n },
    });
  }

  async claim(wallet: TxWallet, position: Live<Position>) {
    return (await this.prepareSettlement(wallet, position, false)).tx;
  }

  async redeem(wallet: TxWallet, position: Live<Position>) {
    return (await this.prepareSettlement(wallet, position, true)).tx;
  }

  async prepareSettlement(wallet: TxWallet, position: Live<Position>, redeem: boolean) {
    const tip = await this.tip();
    if (redeem && tip.time < position.maturesAt) {
      throw new Error("This position has not reached maturity at the indexed chain tip.");
    }
    if (!redeem && tip.time >= position.maturesAt) {
      throw new Error("This position has matured. Redeem it to receive its remaining rewards.");
    }
    const vested = redeem ? position.gross : vestedReward(position, tip.time);
    if (!redeem && vested <= position.claimed) {
      throw new Error("No new rewards have vested at the indexed chain tip.");
    }
    const settlement = this.settlement(position, vested, redeem);
    const tx = await this.builder.build([
      this.spendState(position.utxo, redeem ? mConStr3([]) : mConStr2([])),
      guard.pubKey({ address: position.owner }), this.window(tip).part,
      redeem ? this.burn(position) : this.stateOutput({ ...position, claimed: vested }),
      ...settlement.parts,
    ], { payer: wallet });
    return this.settlementReview(tx, settlement, redeem);
  }

  async refund(wallet: TxWallet, campaign: Live<Campaign>) {
    const tip = await this.tip();
    if (tip.time < campaign.closesAt) throw new Error("Enrollment is still open at the indexed chain tip.");
    return this.builder.build([
      this.spendState(campaign.utxo, mConStr1([])), guard.pubKey({ address: campaign.issuer }), this.window(tip).part,
      this.burn(campaign),
      ...this.receipt(campaign.issuer, makeValue([ADA, DEPOSIT], [campaign.rewardUnit, campaign.availableReward]), campaign.utxo.input, "issuer"),
    ], { payer: wallet });
  }

  async list(): Promise<{ campaigns: Live<Campaign>[]; positions: Live<Position>[] }> {
    const campaigns: Live<Campaign>[] = [];
    const positions: Live<Position>[] = [];
    const outputs = await this.provider.fetchAddressUTxOs(this.deployment.address);
    for (const utxo of outputs) {
      const marker = utxo.output.amount.find((a) =>
        a.unit.startsWith(this.deployment.policyId) && a.unit.length === 120 && a.quantity === "1");
      if (!marker || !utxo.output.plutusData) continue;
      const state = decodeState(utxo.output.plutusData);
      if (marker.unit !== this.deployment.policyId + state.id) continue;
      if (state.kind === "campaign") campaigns.push({ ...state, utxo });
      else positions.push({ ...state, utxo });
    }
    return { campaigns, positions };
  }
}
