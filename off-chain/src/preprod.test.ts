import { describe, expect, it } from "vitest";
import { quoteSingleAssetDeposit } from "./preprod.js";

describe("Minswap V2 ADA-only deposit quote", () => {
  it("matches the settled ADA/MIN Preprod order at its quoted pool state", () => {
    // Pool output e2f889c8…#1 and the first order filled in e5bb93a5….
    expect(quoteSingleAssetDeposit(20_000_000n, 403_508_869_882n, 1_966_607_671_705n, 100n)).toBe(48_492_142n);
  });
});
