import { deserializeAddress } from "@meshsdk/core";
import { readIssuerRegistry } from "depot-off-chain";
import { nodePreprodProvider } from "depot-off-chain/node";
import { apiError, registryPolicy } from "../../../lib/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const policy = registryPolicy();
    if (!policy) return Response.json({ status: "unavailable" });
    const address = new URL(request.url).searchParams.get("address") ?? "";
    if (!address.startsWith("addr_test1") || address.length > 130) throw new Error("A Preprod wallet address is required.");
    const { pubKeyHash } = deserializeAddress(address);
    if (!pubKeyHash) throw new Error("A payment-key wallet is required.");
    const provider = nodePreprodProvider();
    const { roster } = await readIssuerRegistry(provider, policy);
    if (roster.suspended) return Response.json({ status: "suspended" });
    const now = Date.now();
    const credential = roster.credentials.find(entry => entry.issuer === pubKeyHash && entry.issuedAt <= now && now < entry.expiresAt);
    return Response.json(credential ? {
      status: "approved", level: credential.level, expiresAt: credential.expiresAt,
      maxCapacity: String(credential.maxCapacity), maxBudget: String(credential.maxBudget),
    } : { status: "unverified" });
  } catch (error) {
    return apiError(error, 503);
  }
}
