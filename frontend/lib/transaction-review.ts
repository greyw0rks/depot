import type { BuiltTx } from "@meshsdk/core";
import { cumulativeFee, decodeState, DEPOSIT } from "depot-off-chain";

export function reviewTransaction(tx: BuiltTx, walletAddress: string, contractAddress: string) {
  const outputs = tx.outputs.filter(output => !output.change).map(output => ({
    address: output.address,
    label: output.label,
    assets: Object.fromEntries(Object.entries(output.value)
      .filter(([, amount]) => amount > 0n)
      .map(([unit, amount]) => [unit, String(amount)])),
  }));
  return {
    tx: tx.tx, networkFee: String(tx.fee), expiresAt: tx.validity?.until,
    walletAddress, contractAddress, outputs,
    collateralAtRisk: tx.collateral ? String(tx.collateral.total) : undefined,
  };
}

export function reviewFundedCampaign(tx: BuiltTx) {
  const datum = tx.outputs.find(output => output.label === "campaign")?.datum;
  if (datum?.type !== "inline") throw new Error("The transaction has no campaign terms to review.");
  const state = decodeState(datum.data.content);
  if (state.kind !== "campaign") throw new Error("The transaction did not create a campaign.");
  return {
    rewardUnit: state.rewardUnit, budget: String(state.budget), capacity: String(state.capacity),
    minimum: String(state.minimum), closesAt: state.closesAt, duration: state.duration, deposit: String(DEPOSIT),
  };
}

export function reviewNewPosition(tx: BuiltTx) {
  const datum = tx.outputs.find(output => output.label === "position")?.datum;
  if (datum?.type !== "inline") throw new Error("The transaction has no commitment terms to review.");
  const state = decodeState(datum.data.content);
  if (state.kind !== "position") throw new Error("The transaction did not create a position.");
  return {
    units: String(state.units), rewardUnit: state.rewardUnit, gross: String(state.gross),
    startsAt: state.startsAt, maturesAt: state.maturesAt, deposit: String(DEPOSIT),
    feeAtMaturity: String(cumulativeFee(state.gross)),
  };
}
