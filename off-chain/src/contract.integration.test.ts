import { deserializeAddress, mint, output, resolveNativeScriptHash, TxBuilder, YaciProvider, type BuiltTx } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { Depot } from "./contract.js";
import { IssuerRegistry, readIssuerRegistry, type IssuerRoster } from "./issuer-registry.js";
import { cumulativeFee, type Live, type Position } from "./data.js";
import { localNetwork, testWallet } from "./node.js";

const indexer = process.env.INDEXER_URL?.trim();
const admin = process.env.YACI_ADMIN_URL?.trim() || "http://localhost:10000";

async function waitFor<T>(read: () => Promise<T | undefined>, detail: string, timeout = 90_000): Promise<T> {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const found = await read();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Timed out waiting for " + detail);
}

describe.skipIf(!indexer)("DEPOT lifecycle on Yaci", () => {
  it("reserves two positions, pays vested incentives and fees, then releases LP and refunds the remainder", async () => {
    const provider = new YaciProvider(indexer!, admin);
    const network = await localNetwork(provider);
    const [issuer, providerA, providerB, treasury] = await Promise.all([
      testWallet(provider), testWallet(provider), testWallet(provider), testWallet(provider),
    ]);
    const [issuerAddress, addressA, addressB, feeReceiver] = await Promise.all([
      issuer.getChangeAddress(), providerA.getChangeAddress(), providerB.getChangeAddress(), treasury.getChangeAddress(),
    ]);
    for (const address of [issuerAddress, addressA, addressB, feeReceiver]) {
      for (const ada of ["10", "500"]) {
        let submitted = false;
        const lovelace = (BigInt(ada) * 1_000_000n).toString();
        await waitFor(async () => {
          const outputs = await provider.fetchAddressUTxOs(address);
          if (outputs.some((u) => u.output.amount.some((a) =>
            a.unit === "lovelace" && a.quantity === lovelace))) return true;
          if (!submitted) {
            // The previous faucet transaction can still be indexing its change.
            submitted = await provider.addressTopup(address, ada).then(() => true, () => false);
          }
          return undefined;
        }, ada + " test ADA at " + address);
      }
    }

    async function submit(tx: BuiltTx) {
      await tx.sign();
      await tx.submit();
      return waitFor(async () => {
        try {
          const outputs = await provider.fetchUTxOs(tx.txHash);
          return outputs.length ? outputs : undefined;
        } catch {
          return undefined;
        }
      }, tx.txHash);
    }

    const fixturePolicy = { type: "sig" as const, keyHash: deserializeAddress(issuerAddress).pubKeyHash };
    const policy = resolveNativeScriptHash(fixturePolicy);
    const lp = "4c50";
    const reward = "74555344";
    const lpUnit = policy + lp;
    const rewardUnit = policy + reward;
    const builder = new TxBuilder({ network, provider });
    await submit(await builder.build([
      mint.native({ script: fixturePolicy, assets: { [lp]: 120n, [reward]: 100_000_000n } }),
      output({ address: issuerAddress, value: { [rewardUnit]: 100_000_000n } }),
      output({ address: addressA, value: { [lpUnit]: 60n } }),
      output({ address: addressB, value: { [lpUnit]: 60n } }),
    ], { payer: issuer }));

    const adminOutputs = await provider.fetchAddressUTxOs(feeReceiver);
    const seed = adminOutputs.find(utxo => utxo.output.amount.some(asset => asset.unit === "lovelace" && BigInt(asset.quantity) >= 500_000_000n))!.input;
    const registry = new IssuerRegistry(deserializeAddress(feeReceiver).pubKeyHash, seed, provider, network);
    const depot = new Depot({ lpUnit, feeReceiver, issuerRegistry: { policyId: registry.policyId, rewardUnit } },
      provider, { network, ttlSlots: 25 });
    const roster: IssuerRoster = { suspended: false, credentials: [{
      organization: "11".repeat(32), issuer: deserializeAddress(issuerAddress).pubKeyHash,
      level: 2, issuedAt: 0, expiresAt: (await depot.tip()).time + 600_000,
      maxCapacity: 100n, maxBudget: 100_000_000n,
    }] };
    await submit(await registry.initialize(treasury, roster));
    const activeRegistry = await readIssuerRegistry(provider, registry.policyId);
    expect(activeRegistry.roster).toEqual(roster);
    const terms = {
      rewardUnit, budget: 100_000_000n, capacity: 100n, minimum: 10n,
      closesAt: (await depot.tip()).time + 130_000, duration: 75_000,
    };
    await submit(await depot.fund(issuer, terms));
    const campaign = await waitFor(async () => (await depot.list()).campaigns[0], "the funded campaign");
    expect(campaign.availableReward).toBe(100_000_000n);

    await submit(await depot.commit(providerA, campaign, 30n));
    const afterA = await waitFor(async () => {
      const next = (await depot.list()).campaigns[0];
      return next?.availableUnits === 70n ? next : undefined;
    }, "provider A’s reservation");
    await submit(await depot.commit(providerB, afterA, 20n));
    const market = await waitFor(async () => {
      const next = await depot.list();
      return next.campaigns[0]?.availableUnits === 50n && next.positions.length === 2 ? next : undefined;
    }, "both positions");
    expect(market.campaigns[0].availableReward).toBe(50_000_000n);

    await submit(await registry.update(treasury, activeRegistry.utxo, { suspended: false, credentials: [] }));
    expect((await readIssuerRegistry(provider, registry.policyId)).roster.credentials).toEqual([]);
    await expect(depot.fund(issuer, terms)).rejects.toThrow("active issuer credential");

    expect(market.positions.map((position) => position.gross).sort()).toEqual([20_000_000n, 30_000_000n]);

    const posA = market.positions.find((position) => position.owner === addressA)!;
    const posB = market.positions.find((position) => position.owner === addressB)!;
    await expect(depot.redeem(providerA, posA)).rejects.toThrow("has not reached maturity");
    await waitFor(async () => (await depot.tip()).time >= posA.startsAt + 20_000 ? true : undefined,
      "partial vesting");
    const review = await depot.prepareSettlement(providerA, posA, false);
    expect(review.rewardUnit).toBe(rewardUnit);
    expect(review.protocolFee).toBe(cumulativeFee(review.gross));
    expect(review.providerTopUp).toBe(2_000_000n);
    expect(review.feeTopUp).toBe(2_000_000n);
    expect(review.depositReturned).toBe(0n);
    expect(review.tx.fee).toBeGreaterThan(0n);
    const claim = await submit(review.tx);
    const updatedA = await waitFor(async () => {
      const next = (await depot.list()).positions.find((position) => position.id === posA.id);
      return next && next.claimed > 0n ? next : undefined;
    }, "the claimed position");
    expect(updatedA.claimed).toBeLessThan(updatedA.gross);
    const feePaid = (outs: typeof claim) => BigInt(outs
      .find((u) => u.output.address === feeReceiver)?.output.amount
      .find((asset) => asset.unit === rewardUnit)?.quantity ?? "0");
    expect(feePaid(claim)).toBe(cumulativeFee(updatedA.claimed));

    await waitFor(async () => (await depot.tip()).time >= terms.closesAt ? true : undefined,
      "enrollment to close", 150_000);
    const refund = await submit(await depot.refund(issuer, market.campaigns[0]));
    expect(refund.some((u) => u.output.address === issuerAddress &&
      u.output.amount.some((a) => a.unit === rewardUnit && a.quantity === "50000000"))).toBe(true);
    expect((await depot.list()).positions).toHaveLength(2);

    async function redeem(position: Live<Position>, wallet: typeof providerA) {
      await waitFor(async () => (await depot.tip()).time >= position.maturesAt ? true : undefined, "maturity");
      const redeemed = await submit(await depot.redeem(wallet, position));
      expect(redeemed.some((u) => u.output.address === position.owner &&
        u.output.amount.some((a) => a.unit === lpUnit && a.quantity === position.units.toString()))).toBe(true);
      return feePaid(redeemed);
    }
    const totalFees = feePaid(claim) + await redeem(updatedA, providerA) + await redeem(posB, providerB);
    expect(totalFees).toBe(1_500_000n);
    await waitFor(async () => {
      const final = await depot.list();
      return final.campaigns.length === 0 && final.positions.length === 0 ? final : undefined;
    }, "all positions and the campaign to close");
  }, 360_000);
});
