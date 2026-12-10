import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";

const root = resolve(import.meta.dirname, "..");
const envFile = resolve(root, ".env.local");
if (existsSync(envFile)) loadEnvFile(envFile);

export default {
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: { root },
  outputFileTracingRoot: root,
  serverExternalPackages: ["depot-off-chain", "@meshsdk/core"],
};
