# DEPOT

**Buy liquidity. Commit capital. Build deeper markets.**

When a token team needs liquidity, it can put its treasury into a pool or pay other people to supply it. DEPOT gives the second option a contract. An issuer funds a budget for a specific pool and publishes how many LP units it wants to keep there and for how long. Providers lock those units, earn the posted reward over time, and recover their LP tokens at maturity.

DEPOT supports **ADA / MIN, ADA / HOSKY, and ADA / INDY on Minswap V2**, on Cardano Preprod. Use the market selector in the app to view campaigns, LP positions, or issuer reports for a pool. Minswap handles trading. DEPOT handles the commitment and settlement.

Built by **Greylabs** for the Cardano DevX Hackathon. Team member **Greyw0rks**.


Issuer funding on the product branch requires an on-chain credential. Existing Preprod campaigns, LP commitments, and settlements remain accessible. See the [issuer authorization and operations guide](spec/issuer-authorization.md).
## Try it on Preprod

You’ll need Node.js 22+, Aiken v1.1.24, and Just. Run the frontend from the repository root.

```sh
just frontend
```

Open the local URL printed by Next.js for the public landing page. Choose **Open app** to use the marketplace and issuer desk. The app lives at `/app`. To use a **Demeter Blockfrost** port on Preprod, copy `.env.example` to `.env.local` and set `DEMETER_BLOCKFROST_API_KEY` to the port key. DEPOT uses the Demeter Preprod endpoint for live balances, pool verification, and transactions. Campaign history and Minswap order status use Koios history queries.

For a standard Blockfrost Preprod project, leave the Demeter variable blank and set `BLOCKFROST_PROJECT_ID`. With both keys blank, DEPOT uses Koios Preprod. Both keys stay on the server. [Demeter Blockfrost documentation](https://demeter.run/docs/blockfrost)

Connect a CIP-30 wallet set to Preprod. Keep some test ADA in a separate UTxO for collateral. Providers can add test ADA to the verified ADA / MIN V2 pool from **Market → Add liquidity**. DEPOT shows the order fees and minimum LP amount before signing, then follows the order until Minswap delivers the LP tokens. [Cardano test ADA faucet](https://docs.cardano.org/cardano-testnets/tools/faucet/)

1. **Fund.** In **Issuer desk**, choose ADA or tUSDC, enter the gross budget, LP capacity, minimum commitment, enrollment window, and term. Review and sign the funding transaction.
2. **Commit.** Switch to the provider wallet, find the funded campaign in **Market**, and enter the LP units to lock. Review the gross allocation, net reward, and estimated fee-output top-up for a single redemption before committing.
3. **Settle.** From **Positions**, claim vested rewards as they accrue. At maturity, redeem the LP units, the 4 ADA position deposit, and any outstanding reward. The issuer can refund the unused budget and its own 4 ADA deposit after enrollment closes. Each settlement preview shows the network fee, protocol fee, and ADA top-ups before signing. **Campaign reports** shows paid, reserved, and refunded rewards and delivered LP unit-days for live and closed campaigns. **Activity** links the indexed transactions to Cardanoscan.

For a quick run, set a short commitment term and leave enough time in the enrollment window to fund and sign. Confirmations and vesting use the indexed Preprod chain tip.

## What a commitment buys

Say an issuer funds **6,000 tUSDC** for **1,000,000 LP units**. A provider locking **100,000 LP units** gets **600 tUSDC** reserved at acceptance. At maturity, the provider earns **582 tUSDC** and DEPOT earns **18 tUSDC**. The formula and accepted term stay the same as more providers join.

The 3% fee is calculated on gross rewards in base units. Cardano settlement outputs may need a separate minimum ADA top-up from the transaction payer. Pool prices and reserves can change while the LP tokens are locked, so the contract guarantees the LP quantity and term. Dollar value and market depth depend on the pool.

## Verify on Cardano

| Preprod identifier | Value |
| --- | --- |
| DEPOT spending address | `addr_test1wz873y98w6x3c59u57e0xt6qejegjtdyp7cytu3zweszh0sexnq8p` |
| Campaign and position token policy | `8fe890a7768d1c50bca7b2f32f40ccb2892da40fb045f22276602bbe` |
| Minswap V2 ADA / MIN LP unit | `d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b6c3ea488e6ff940bb6fb1b18fd605b5931d9fefde6440117015ba484cf321200` |
| Reference-script publication | [Confirmed Preprod transaction, output #0](https://preprod.cardanoscan.io/transaction/8fa776038b1cdfdf35369c2bf2cbf79031be5c37a1f055868ce6c2c6f2dc22e1) |

The spending address and policy come from the same Plutus V3 script. Its parameters fix the eligible LP asset and the fee receiver. The first authenticated pool output checked against Preprod is linked here. [Minswap ADA / MIN pool output #1](https://preprod.cardanoscan.io/transaction/07d1f9edd377a4a8fe300b9b5cc1edaa8cae3437376e4d0d797f095a380a7c7f)

## Build and test

Install Yaci DevKit 0.12 for the integration test. The first run can download the Cardano node and indexer and take a few minutes.

```sh
npm install -g @bloxbean/yaci-devkit@0.12.0
just build
just test
```

The devnet test takes a funded campaign through two independent LP commitments, a partial reward claim and fee, the issuer’s refund, and both redemptions. It uses Yaci-only fixture tokens so it can run without funded public wallets. The team’s Aiken cases cover the accepted transitions and protections around signatures, deadlines, LP identity, and payouts.

The first commit was generated with **cardano-init v0.6.1**, with Aiken, MeshJS, and Yaci DevKit. DEPOT calls **ContractsLibrary v0.2.0** on-chain for authorization and linear vesting. The Minswap adapter derives the LP name from the ordered pair and checks the live pool output against the official V2 deployment. [cardano-init](https://github.com/input-output-hk/cardano-init) · [ContractsLibrary](https://github.com/input-output-hk/contracts-library) · [Minswap V2](https://github.com/minswap/minswap-dex-v2)

## The business

DEPOT earns revenue when customers pay for liquidity. The pitch shows how the campaign fee and a proposed reporting subscription could cover operating costs, and what Greylabs would test with its first issuers. [Profitability pitch (PDF)](pitch.pdf)

[Liquidity commitment specification](spec/liquidity-commitments.md)
