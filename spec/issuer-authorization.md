# Permissioned issuer funding

DEPOT distinguishes issuer eligibility from wallet access. A connected payment-key wallet can browse, acquire eligible LP, commit to published campaigns, and claim or redeem its own position. Issuer credentials are checked only when creating a new campaign. Revocation and suspension leave existing escrow obligations and refund rights intact.

## New deployments

The registry holds a single authenticated native marker, minted from a unique consumed seed and locked at the registry policy’s own address. An administrator payment signature is required to initialize or update it. An update must preserve its entire value and produce one continuing registry output. The roster is limited to 32 unique payment keys. Each entry has an organization digest, verification level, issue and expiry times, and campaign budget and capacity limits. The administrator can remove a credential or suspend new funding globally.

A curated campaign validator checks the registry reference input at funding time. The payment credential must match the issuer’s signature and an active roster entry for the entire transaction validity range. Funding also enforces eligible reward assets, objective term limits, and the existing exact escrow and identity requirements. Approval does not grant an administrator access to any campaign or position output.

The original policy is immutable. The app keeps reading legacy positions and lets their owners settle. Only campaigns documented at cutover remain discoverable and available for new commitments through DEPOT under the legacy policy. Previously funded campaigns are not migrated. A transaction submitted directly to the historical policy can still meet that policy’s original rules. The bundled legacy script preserves its deployed hash.

## Manual Preprod operations

Applicants use **Become an Issuer** to export a CIP-30 signed packet for private review. Downloading a packet does not send it to DEPOT. Keep the packet off-chain. A reviewer checks the organization, wallet, and commercial terms before approving it. The registry stores a digest of the operator’s organization identifier and never stores the packet or business email.

Build the blueprint and client with `just build-on-chain` and `just build-off-chain`. Set the existing Preprod provider configuration. For registry operations, set `DEPOT_ISSUER_ADMIN_KEY_HASH`, `DEPOT_ISSUER_ADMIN_WALLET_FILE`, and `DEPOT_ISSUER_REGISTRY_SEED` to the chosen administrator, private Preprod signing file, and unique ADA-only UTxO formatted as `transactionHash#outputIndex`. The application only needs the confirmed registry policy in `DEPOT_ISSUER_REGISTRY_POLICY`. An unset policy pauses new funding.

Run `node off-chain/scripts/manage-issuers.mjs initialize` to preview a registry initialization. The script signs and submits only when `DEPOT_SUBMIT_REGISTRY_TX=yes` is present. Confirm the result on Preprod before setting the application policy. Use a dedicated administrator wallet and keep its signing file outside the repo and the frontend environment.

The operator commands are:

- `verify application.json` verifies the wallet proof.
- `approve application.json org-id 2027-01-01T00:00:00Z 30000000 60000000 2` verifies the packet and prepares a roster update. Limits are in LP base units and reward base units. Set dates and limits appropriate to the review.
- `status` reads the current roster.
- `revoke payment-key-hash`, `suspend`, and `resume` prepare bounded registry actions.

This release uses manual issuer review followed by objective on-chain approval rules for standard campaigns. Hosted application intake, campaign-by-campaign review queues, organization multisig support, RFQs, higher-tier features and pricing changes require additional implementation.
