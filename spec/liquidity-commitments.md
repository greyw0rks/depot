# Fixed-term liquidity procurement

An issuer escrows a reward budget for commitments of one specific LP token. Providers hold contractual rights to their LP tokens while the tokens sit at the DEPOT script. The underlying pool continues operating normally. The contract measures LP units and time. Any estimate of the position’s market value or the pool’s trading depth uses external market data.

## Campaign terms

A campaign fixes the eligible capacity in LP units, the minimum size of a single commitment, the gross reward budget, the enrollment deadline, and the duration of each position. The selected Preprod pool’s LP policy and asset name are immutable script parameters. On Preprod, ADA / MIN, ADA / HOSKY, and ADA / INDY have separate deployments of the same validator. Each pool uses the LP token authenticated by its Minswap V2 pool output. Campaigns, LP balances, orders, positions, and reports are scoped to the selected market. The fee receiver is fixed in the same deployment. ADA and Cardano native assets can fund rewards. The reward asset must differ from the LP token and DEPOT’s state tokens.

The gross reward reserved for a position is `floor(budget × committed LP units ÷ original capacity)`. A provider earns that amount linearly from the accepting transaction’s upper validity bound to maturity. Each claim uses the claiming transaction’s lower validity bound. The protocol receives 3% of gross rewards, rounded down in the smallest reward unit. Every claim pays the difference between the cumulative fee before and after that claim. The provider receives the balance. The issuer pays for the campaign’s 4 ADA output deposit and the provider pays for the position’s 4 ADA output deposit. Both deposits are returned on closing their respective outputs. Wallets pay Cardano transaction fees.

## Lifecycle

| Transaction | Authorized by | Effect |
| --- | --- | --- |
| Fund | Issuer | Spend a wallet UTxO to mint the campaign’s unique state token and escrow the full budget. |
| Commit | Provider | Before enrollment closes, lock eligible LP units, mint a unique position token, and move its reserved gross reward out of the campaign budget. |
| Claim | Position owner | Before maturity, release the newly vested reward and its fee. Keep the LP units and remaining gross reward in the position. |
| Redeem | Position owner | At or after maturity, burn the position token and return the LP units, the remaining net reward, and the deposit. Pay the remaining fee. |
| Refund | Issuer | At or after the enrollment deadline, burn the campaign token and return the unused reward budget and deposit. Reserved rewards stay with their positions. |

Commitments spend the campaign UTxO to enforce shared budget and capacity. Claims and redemptions spend only the provider’s position. The position cannot be transferred or withdrawn before maturity. DEPOT has no special permission to spend escrowed funds.

## Verification

- Campaign and position names are BLAKE2b-256 hashes of a one-byte domain tag, the seed transaction ID, and its eight-byte big-endian output index. A position uses the campaign output consumed by its `Commit`. The minting rules tie each mint or burn to the corresponding authorized state transition.
- Continuing script outputs require the exact expected inline datum, state token, address, and asset quantities. Each transaction spends at most one input controlled by this deployment. Settlement outputs identify both the source UTxO and the obligation, and pay the required value to the recorded full address.
- ContractsLibrary’s authorization and linear vesting predicates determine who may act and how much they may claim. DEPOT implements the LP lock, reward reservations, fee accounting, state authentication, and principal redemption.

## Preprod wallet flow and reporting

A provider can place an ADA-only liquidity order for the verified Minswap V2 pool. DEPOT quotes the estimated and minimum LP output, the batcher fee, the order deposit, and the Cardano fee before wallet signing. The Minswap batcher settles the order to the provider's wallet. The provider then commits the received LP tokens in a separate DEPOT transaction.

The claim and redemption previews use the same balanced transaction the wallet signs. They show gross-derived net rewards, the fee deducted from rewards, the two ADA output top-ups, and the network fee. The commitment preview estimates the fee output top-up for a single redemption. Partial claims can add more top-ups.

Campaign reports reconstruct funding, commitment, claim, redemption, and refund events from authenticated state outputs and spent inputs on Preprod. Reserved rewards are the outstanding gross allocation. Delivered LP unit-days count elapsed time from each commitment's contractual start up to maturity. The reported unit cost uses gross rewards already paid. Pool prices, market depth, and price impact require separate market data.

The final signing review uses the balanced transaction’s non-change outputs, network fee, and collateral. Campaign and commitment terms come from the state datum in that transaction. Funding, commitments, settlements, and refunds show their obligations and proceeds before signing.

Discovery and comparison span the supported Preprod pools. The portfolio combines a wallet’s positions and history across those pools, with realized rewards separated by reward asset. Portfolio estimates value both sides of an LP share at the latest verified pool price before fees or price impact.

Issuer analytics reconstruct the balance of locked LP from indexed commitments and redemptions. Provider concentration uses live LP balances by owner address. Retention measures how much eligible LP remained in DEPOT escrow at set intervals after maturity. The retention measurement ends at redemption. The depth comparison uses current authenticated pool reserves and estimates constant-product price impact for an ADA swap before trading fees.
