import { readFile } from "node:fs/promises";
import { config as dotEnv } from "dotenv";
import { output, TxBuilder } from "@meshsdk/core";
import { depotScript } from "./contract.js";
import { nodePreprodProvider, redactProviderCredentials, testWallet } from "./node.js";
import { PREPROD_CONFIG, verifyPreprodPool } from "./preprod.js";

dotEnv({ path: "../.env.local" });
async function main() {
  const provider = nodePreprodProvider();
  const deployment = depotScript(PREPROD_CONFIG);
  console.log("Script address:", deployment.address);
  console.log("State token policy:", deployment.policyId);
  console.log("Authenticated Minswap pool:", await verifyPreprodPool(provider));

  if (process.argv.includes("--publish")) {
    const path = process.env.DEPOT_PREPROD_WALLET_FILE;
    if (!path) throw new Error("Set DEPOT_PREPROD_WALLET_FILE to the private Preprod wallet JSON file.");
    const { words } = JSON.parse(await readFile(path, "utf8")) as { words: string[] };
    const wallet = await testWallet(provider, words);

    const findReference = async () => (await provider.fetchAddressUTxOs(deployment.address))
      .find((u) => u.output.scriptHash === deployment.policyId)?.input;
    const existing = await findReference();
    if (existing) {
      console.log("Reference script already published:", existing);
    } else {
      const builder = new TxBuilder({ network: "preprod", provider });
      const tx = await builder.build([
        output({ address: deployment.address, value: {}, scriptRef: deployment.script, label: "DEPOT reference script" }),
      ], { payer: wallet });
      await tx.sign();
      await tx.submit();
      console.log("Submitted:", tx.txHash);
      const deadline = Date.now() + 180_000;
      let reference: Awaited<ReturnType<typeof findReference>>;
      while (!reference && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        reference = await findReference().catch(() => undefined);
      }
      if (!reference) throw new Error("The reference output is still awaiting indexing. Check the submitted transaction in Cardanoscan.");
      console.log("Verified Preprod reference output:", reference);
    }
  }
}

await main().catch((error: unknown) => {
  console.error(redactProviderCredentials(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
