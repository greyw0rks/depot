import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { checkSignature, deserializeAddress } from "@meshsdk/core";
import { IssuerRegistry, readIssuerRegistry } from "../dist/index.js";
import { nodePreprodProvider, redactProviderCredentials, testWallet } from "../dist/node.js";

const [action, target, organization, expiry, capacity, budget, level = "2"] = process.argv.slice(2);
const env = process.env;

function positive(value) {
  if (!/^\d{1,20}$/.test(value ?? "") || BigInt(value) < 1n) throw new Error("Enter a positive quantity in base units.");
  return BigInt(value);
}

async function verifyApplication(path) {
  if (!path) throw new Error("Pass the signed application packet path.");
  const { payload, signature, key } = JSON.parse(await readFile(path, "utf8"));
  if (typeof payload !== "string" || payload.length > 16_000 || !signature || !key) throw new Error("Invalid application packet.");
  const form = JSON.parse(payload);
  const required = ["project", "website", "email", "social", "liquidity", "budget", "dex", "description", "fundingSource", "nonce"];
  if (form.purpose !== "DEPOT Preprod issuer application" || form.version !== 1 || form.consent !== "accepted" ||
    !form.wallet?.startsWith("addr_test1") || required.some(name => typeof form[name] !== "string" || !form[name].trim()) ||
    new URL(form.website).protocol !== "https:" || !Number.isFinite(Date.parse(form.preparedAt)) ||
    !await checkSignature(Buffer.from(payload).toString("hex"), { key, signature }, form.wallet)) {
    throw new Error("The wallet proof or application fields are invalid.");
  }
  return form;
}

async function main() {
  if (action === "verify") {
    const form = await verifyApplication(target);
    console.log(JSON.stringify({ proof: "verified", wallet: form.wallet }));
    return;
  }
  if (!["initialize", "status", "approve", "revoke", "suspend", "resume"].includes(action)) {
    throw new Error("Select verify, initialize, status, approve, revoke, suspend, or resume.");
  }
  const provider = nodePreprodProvider();
  const seed = /^([a-f0-9]{64})#(\d{1,4})$/.exec(env.DEPOT_ISSUER_REGISTRY_SEED ?? "");
  if (!seed) throw new Error("Set DEPOT_ISSUER_REGISTRY_SEED to the registry seed transaction hash and output index.");
  const admin = env.DEPOT_ISSUER_ADMIN_KEY_HASH;
  if (!admin) throw new Error("Set DEPOT_ISSUER_ADMIN_KEY_HASH.");
  const registry = new IssuerRegistry(admin, { txHash: seed[1], outputIndex: Number(seed[2]) }, provider);
  if (env.DEPOT_ISSUER_REGISTRY_POLICY && registry.policyId !== env.DEPOT_ISSUER_REGISTRY_POLICY) {
    throw new Error("The derived registry policy does not match DEPOT_ISSUER_REGISTRY_POLICY.");
  }
  console.log(JSON.stringify({ policy: registry.policyId, address: registry.address }));
  const current = action === "initialize" ? undefined : await readIssuerRegistry(provider, registry.policyId);
  if (action === "status") {
    console.log(JSON.stringify(current.roster, (_, value) => typeof value === "bigint" ? String(value) : value));
    return;
  }
  if (!env.DEPOT_ISSUER_ADMIN_WALLET_FILE) throw new Error("Set DEPOT_ISSUER_ADMIN_WALLET_FILE to a private Preprod wallet file.");
  const { words } = JSON.parse(await readFile(env.DEPOT_ISSUER_ADMIN_WALLET_FILE, "utf8"));
  if (!Array.isArray(words) || !words.length) throw new Error("Invalid administrator wallet file.");
  const wallet = await testWallet(provider, words);
  let next = current?.roster ?? { suspended: false, credentials: [] };
  if (action === "approve") {
    const form = await verifyApplication(target);
    const expiresAt = Date.parse(expiry ?? "");
    const issuedAt = Number((await provider.fetchLatestBlock()).time) * 1000;
    if (!organization || !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) ||
      expiresAt <= issuedAt || !/^[234]$/.test(level)) throw new Error("Supply an organization ID, future ISO expiry, limits, and level 2–4.");
    const { pubKeyHash: issuer } = deserializeAddress(form.wallet);
    if (issuer === admin) throw new Error("Use a separate payment wallet for the issuer role.");
    const entry = {
      issuer, organization: createHash("sha256").update(organization).digest("hex"),
      level: Number(level), issuedAt, expiresAt, maxCapacity: positive(capacity), maxBudget: positive(budget),
    };
    next = { ...next, credentials: [...next.credentials.filter(credential => credential.issuer !== issuer), entry] };
  } else if (action === "revoke") {
    if (!/^[a-f0-9]{56}$/.test(target ?? "") || !next.credentials.some(entry => entry.issuer === target)) {
      throw new Error("Pass the currently approved issuer payment key hash.");
    }
    next = { ...next, credentials: next.credentials.filter(entry => entry.issuer !== target) };
  } else if (action === "suspend" || action === "resume") {
    next = { ...next, suspended: action === "suspend" };
  }
  const tx = current ? await registry.update(wallet, current.utxo, next) : await registry.initialize(wallet, next);
  console.log(JSON.stringify({ action, hash: tx.txHash, fee: String(tx.fee), signed: false }));
  if (env.DEPOT_SUBMIT_REGISTRY_TX === "yes") {
    await tx.sign();
    await tx.submit();
    console.log(JSON.stringify({ action, hash: tx.txHash, submitted: true }));
  }
}

try {
  await main();
} catch (error) {
  console.error(redactProviderCredentials(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
