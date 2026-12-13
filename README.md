# DEPOT

**A marketplace for buying and supplying liquidity on Cardano.**

DEPOT lets a token project fund a reward budget in exchange for a defined commitment of LP tokens. Providers can review what they would earn, how long their tokens will be locked, and what it will cost to settle before they sign.

[Live application](https://depotlp.vercel.app/app) · [Completed Preprod campaign](https://depotlp.vercel.app/app?campaign=43ee5047614a7db94b60dcd508ce3985f98b34a379ad67423ab5322d52175a47) · [Protocol documentation](spec/liquidity-commitments.md)

![DEPOT Overview showing the live campaign grid, verified Minswap pools, and recent Preprod transactions](docs/images/dashboard.webp)

## The problem

Token teams need usable trading markets. Funding a pool from their own treasury ties up capital. Paying incentives to attract other providers can be more flexible, but a team may struggle to tell how much liquidity actually stayed or what each commitment cost.

DEPOT gives a project a budget, a quantity of eligible LP tokens, and a term it can publish in advance. Providers choose whether those terms are worth committing to. The project can then compare the compensation it paid with the LP time delivered.

## What DEPOT does

An approved issuer chooses a supported pool, escrows rewards, and sets a minimum commitment, capacity, and lock period. The campaign report tracks what providers committed, what the campaign paid, and what came back to the issuer.

Providers browse funded campaigns, deposit test ADA through Minswap to acquire eligible LP if needed, and commit those LP units through DEPOT. Their portfolio shows vested rewards and maturity dates. They can claim vested rewards during the term and redeem principal at maturity.

Issuer approval applies to new campaign funding. Providers participate with an ordinary Preprod wallet and the eligible LP asset. DEPOT supports ADA / MIN, ADA / HOSKY, and ADA / INDY on Minswap V2.

## How it works

The [two-week ADA / MIN campaign](https://depotlp.vercel.app/app?opportunity=0ded2cf56a43489a4250cb539ee0b529c6f8296cd820965745594030f7d46354) holds **20 test ADA** in reward budget for up to **10 million LP units**. The minimum commitment is 500,000 LP units. Enrollment runs for two weeks, and each provider's commitment records its own 14-day lock. [Funding receipt](https://preprod.cardanoscan.io/transaction/9b55211791434e41d2b167bf92667e558585ba976a184cc6660211ef61867e80)

1. The issuer funds the campaign and a refundable 4 ADA campaign deposit.
2. A provider committing 1 million LP units reserves 2 ADA in gross rewards and posts a refundable 4 ADA position deposit.
3. At maturity the provider can recover their LP principal and deposit and collect the remaining vested reward. The 3% fee on 2 ADA is 0.06 ADA, leaving 1.94 ADA in net compensation before network fees and any required ADA top-ups.
4. After enrollment closes, the issuer can reclaim the unused reward balance and campaign deposit. Funded provider rewards stay with the positions.

The validator enforces the LP quantity, term, and reward. The market value of those LP units can change. For a completed example, the linked Preprod report records two providers, 40 test ADA in gross payouts, 1.2 test ADA in fees, and a 20 test ADA refund. [Completed campaign funding receipt](https://preprod.cardanoscan.io/transaction/10533892e3590273f59805ce19b91f21c461a658a1d67e3286b9d3d37ddb6e60)

## Business model

Token issuers, protocols, and ecosystem organizations already spend money to attract liquidity. A project would pay for DEPOT to find providers, publish funded terms, and see how much of its incentive budget translated into delivered liquidity.

The current contract collects **3% of distributed rewards** in the reward asset. That fee comes out of the gross payout. The issuer can set a higher gross budget if it wants providers to receive a particular net amount. As a unit economics example, a campaign that distributes 5,000 units of a reward asset yields 150 units in gross service fees before operating costs.

Managed campaigns, paid reporting, and private procurement are proposed services. The Preprod fees demonstrate settlement behavior and do not represent customer revenue. [Commercial strategy](spec/depot-v2-commercial-strategy.md) · [Pitch](pitch.pdf)

## Why Cardano

A campaign and each provider position are individually identifiable eUTxOs. When a provider commits, the transaction reserves part of the campaign budget in a new position. Later claims can spend that position independently of the original campaign output. This lets issuers reclaim unused campaign funds while already reserved rewards remain available to providers.

## Smart contracts

| Source | Responsibility |
| --- | --- |
| [Issuer registry](on-chain/validators/issuer_registry.ak) | Authenticates the issuer roster and bounds administrator changes. |
| [Issuer permissions](on-chain/lib/depot/permissions.ak) | Checks the issuer key, credential expiry, limits, and suspension during funding. |
| [DEPOT validator](on-chain/validators/depot.ak) | Mints campaign and position identities, verifies the eligible LP asset, reserves funded rewards, and enforces claims, refunds, and redemptions. |

DEPOT reuses ContractsLibrary v0.2.0 for signature authorization and linear vesting. DEPOT's own Aiken code binds those checks to the campaign and position data, calculates reserve limits, and verifies settlement outputs. The first repository commit was generated by cardano-init. [ContractsLibrary](https://github.com/input-output-hk/contracts-library)

## Testing and security

The Aiken tests cover counterfeit LP assets, unauthorized funding and spending, expired or revoked credentials, excessive commitments and early redemption. The Yaci test funds a campaign, opens two positions, revokes the issuer, and checks that the providers can still claim and redeem. It also checks fee collection and the issuer refund. [Validator tests](on-chain/validators/depot.ak) · [Registry tests](on-chain/validators/issuer_registry.ak) · [Devnet lifecycle test](off-chain/src/contract.integration.test.ts)

Use Node.js 22 or later, npm, Just, Aiken v1.1.24, and Yaci DevKit v0.12.0 for the full devnet suite.

```sh
npm install -g @bloxbean/yaci-devkit@0.12.0
just build
just test
```

## Getting started

Clone the repository and select the product branch. Install Node.js 22 or later, Aiken v1.1.24, and Just. Then run the frontend against Preprod.

```sh
cp .env.example .env.local
just frontend
```

Set `DEMETER_BLOCKFROST_API_KEY` for a Demeter Blockfrost port or `BLOCKFROST_PROJECT_ID` for standard Preprod Blockfrost. Leave both blank to use Koios Preprod. Set `DEPOT_ISSUER_REGISTRY_POLICY` to the registry policy below to enable the curated deployment and approved funding. Provider keys are server-side.

Open `/app`, connect a CIP-30 wallet set to Preprod, and choose **View terms** on a campaign. Use **Pools** to get eligible LP tokens. Signing requires test ADA and a suitable collateral UTxO. [Preprod faucet](https://docs.cardano.org/cardano-testnets/tools/faucet/)

## Preprod deployments

| Scope | Address | Policy ID |
| --- | --- | --- |
| Issuer registry | [`addr_test1wzgm6u8y6usr6t8a30e206cn4mvknkcveaa4l07vu62qecsdgpvrh`](https://preprod.cardanoscan.io/address/addr_test1wzgm6u8y6usr6t8a30e206cn4mvknkcveaa4l07vu62qecsdgpvrh) | `91bd70e4d7203d2cfd8bf2a7eb13aed969db0ccf7b5fbfcce6940ce2` |
| Curated ADA / MIN | [`addr_test1wr7dteejw93w7v2802fqnxlarrfahq9wnklasa4gxy20wfg9hn3d7`](https://preprod.cardanoscan.io/address/addr_test1wr7dteejw93w7v2802fqnxlarrfahq9wnklasa4gxy20wfg9hn3d7) | `fcd5e7327162ef31477a92099bfd18d3db80ae9dbfd876a83114f725` |
| Original ADA / MIN | [`addr_test1wz873y98w6x3c59u57e0xt6qejegjtdyp7cytu3zweszh0sexnq8p`](https://preprod.cardanoscan.io/address/addr_test1wz873y98w6x3c59u57e0xt6qejegjtdyp7cytu3zweszh0sexnq8p) | `8fe890a7768d1c50bca7b2f32f40ccb2892da40fb045f22276602bbe` |

[Registry initialization](https://preprod.cardanoscan.io/transaction/979e7dd709b1f219632d33279e4841081731dd60d358abdb679d8ad7b4d43705) · [Issuer approval](https://preprod.cardanoscan.io/transaction/5cdb31340e39ef9ef2ccff0edbc9238e4ee7be8e12753782db589652bb910d43) · [Original reference script](https://preprod.cardanoscan.io/transaction/8fa776038b1cdfdf35369c2bf2cbf79031be5c37a1f055868ce6c2c6f2dc22e1)

## Project status

Wallet connections, approved campaign creation, eligible LP commitments, payout previews, settlements, and reporting work on Preprod. Issuer applications export a wallet-signed packet for manual review. Private RFQs, subscription billing, an independent audit, and mainnet deployment are pending.

The hosted site comes from `product/editorial-landing`. The judged submission remains pinned to the [submitted commit](https://github.com/greyw0rks/depot/tree/743a51a5d9f0a0cde666abef8f91feae1921d550).

## Links and contact

Built by **Greylabs**. Team member **Greyw0rks**. [Contact on GitHub](https://github.com/greyw0rks) · [Issuer operations](spec/issuer-authorization.md) · [Liquidity terms and transaction rules](spec/liquidity-commitments.md)
