use aiken/builtin
use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{blake2b_256}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey, from_script}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use contracts_library/authorization
use contracts_library/vesting/linear
use depot/permissions
use depot/types.{
  Action, Asset, Burn, Campaign, CampaignDatum, CampaignTerms, Claim, Commit,
  Config, Issue, IssuerRefund, Open, Position, PositionDatum, ProtocolFee,
  ProviderPayment, Receipt, ReceiptKind, Redeem, Refund, Reserve, State,
}

const deposit = 4_000_000

const fee_bps = 300

const max_validity_ms = 600_000

fn signed_by(address: Address, tx: Transaction) -> Bool {
  expect VerificationKey(_) = address.payment_credential
  authorization.is_authorized(
    address.payment_credential,
    tx.extra_signatories,
    tx.withdrawals,
  )
}

fn bounds(tx: Transaction) -> (Int, Int) {
  expect Finite(lower) = tx.validity_range.lower_bound.bound_type
  expect Finite(upper) = tx.validity_range.upper_bound.bound_type
  expect lower >= 0 && upper > lower && upper - lower <= max_validity_ms
  (lower, upper)
}

fn token_name(tag: ByteArray, source: OutputReference) -> AssetName {
  blake2b_256(
    tag
      |> bytearray.concat(source.transaction_id)
      |> bytearray.concat(
          builtin.integer_to_bytearray(True, 8, source.output_index),
        ),
  )
}

fn with_asset(value: Assets, asset: Asset, quantity: Int) -> Assets {
  assets.add(value, asset.policy, asset.name, quantity)
}

fn campaign_value(campaign: CampaignDatum, policy: PolicyId) -> Assets {
  assets.from_lovelace(deposit)
    |> assets.add(policy, campaign.id, 1)
    |> with_asset(campaign.terms.reward, campaign.available_reward)
}

fn position_value(
  position: PositionDatum,
  policy: PolicyId,
  lp: Asset,
) -> Assets {
  assets.from_lovelace(deposit)
    |> assets.add(policy, position.id, 1)
    |> with_asset(lp, position.units)
    |> with_asset(position.reward, position.gross - position.claimed)
}

fn state_output(tx: Transaction, policy: PolicyId, id: AssetName) -> Output {
  expect [output] = list.filter(
    tx.outputs,
    fn(out) { assets.quantity_of(out.value, policy, id) != 0 },
  )
  expect output.address == from_script(policy)
  expect output.reference_script == None
  output
}

fn continues(
  tx: Transaction,
  policy: PolicyId,
  id: AssetName,
  state: State,
  value: Assets,
) -> Bool {
  let out = state_output(tx, policy, id)
  let datum: Data = state
  out.value == value && out.datum == InlineDatum(datum)
}

fn paid(
  tx: Transaction,
  source: OutputReference,
  kind: ReceiptKind,
  recipient: Address,
  value: Assets,
) -> Bool {
  if value == assets.zero {
    True
  } else {
    let evidence: Data = Receipt { source, kind }
    list.any(
      tx.outputs,
      fn(out) {
        out.address == recipient && out.datum == InlineDatum(evidence) && list.all(
          assets.flatten(value),
          fn(entry) {
            let (policy, name, quantity) = entry
            assets.quantity_of(out.value, policy, name) >= quantity
          },
        )
      },
    )
  }
}

fn own_inputs(tx: Transaction, policy: PolicyId) -> List<Input> {
  list.filter(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == Script(policy) },
  )
}

fn only_policy_change(
  tx: Transaction,
  policy: PolicyId,
  name: AssetName,
  quantity: Int,
) -> Bool {
  assets.tokens(tx.mint, policy) == dict.singleton(name, quantity)
}

fn open_campaign(
  config: Config,
  policy: PolicyId,
  source: OutputReference,
  tx: Transaction,
) -> Bool {
  let (_, upper) = bounds(tx)
  let id = token_name(#"00", source)
  expect Some(seed) = transaction.find_input(tx.inputs, source)
  let out = state_output(tx, policy, id)
  expect InlineDatum(data) = out.datum
  expect Campaign(campaign): State = data
  let terms = campaign.terms
  expect VerificationKey(_) = config.fee_receiver.payment_credential
  and {
    list.is_empty(own_inputs(tx, policy)),
    only_policy_change(tx, policy, id, 1),
    seed.output.address.payment_credential == terms.issuer.payment_credential,
    signed_by(terms.issuer, tx),
    config.lp.policy != assets.ada_policy_id,
    config.lp.policy != policy,
    terms.reward != config.lp,
    terms.reward.policy != policy,
    if terms.reward.policy == assets.ada_policy_id {
      terms.reward.name == assets.ada_asset_name
    } else {
      bytearray.length(terms.reward.policy) == 28 && bytearray.length(
        terms.reward.name,
      ) <= 32
    },
    terms.budget > 0,
    terms.capacity >= terms.minimum,
    terms.minimum > 0,
    terms.budget * terms.minimum >= terms.capacity,
    terms.closes_at > upper,
    terms.duration >= 1_000,
    campaign.id == id,
    campaign.available_units == terms.capacity,
    campaign.available_reward == terms.budget,
    out.value == campaign_value(campaign, policy),
  }
}

fn commit_position(
  config: Config,
  tx: Transaction,
  policy: PolicyId,
  source: OutputReference,
  campaign: CampaignDatum,
  owner: Address,
  units: Int,
  upper: Int,
) -> Bool {
  let terms = campaign.terms
  let gross = terms.budget * units / terms.capacity
  let id = token_name(#"01", source)
  let next = CampaignDatum {
    ..campaign,
    available_units: campaign.available_units - units,
    available_reward: campaign.available_reward - gross,
  }
  let position = PositionDatum {
    id,
    campaign_id: campaign.id,
    owner,
    reward: terms.reward,
    units,
    gross,
    claimed: 0,
    starts_at: upper,
    matures_at: upper + terms.duration,
  }
  and {
    signed_by(owner, tx),
    upper <= terms.closes_at,
    units >= terms.minimum,
    units <= campaign.available_units,
    gross > 0 && gross <= campaign.available_reward,
    only_policy_change(tx, policy, id, 1),
    continues(
      tx,
      policy,
      campaign.id,
      Campaign(next),
      campaign_value(next, policy),
    ),
    continues(
      tx,
      policy,
      id,
      Position(position),
      position_value(position, policy, config.lp),
    ),
  }
}

fn settle(
  config: Config,
  tx: Transaction,
  source: OutputReference,
  position: PositionDatum,
  vested: Int,
  principal: Assets,
) -> Bool {
  let gross_due = vested - position.claimed
  let fee = vested * fee_bps / 10_000 - position.claimed * fee_bps / 10_000
  let net = with_asset(principal, position.reward, gross_due - fee)
  let protocol_fee = with_asset(assets.zero, position.reward, fee)
  signed_by(position.owner, tx) && paid(
    tx,
    source,
    ProviderPayment,
    position.owner,
    net,
  ) && paid(tx, source, ProtocolFee, config.fee_receiver, protocol_fee)
}

fn mint_state(
  config: Config,
  redeemer: Issue,
  policy: PolicyId,
  tx: Transaction,
) {
  when redeemer is {
    Open(source) -> open_campaign(config, policy, source, tx)
    Reserve(source) -> {
      // The matching spend handler verifies the complete state transition.
      expect [input] = own_inputs(tx, policy)
      input.output_reference == source && only_policy_change(
        tx,
        policy,
        token_name(#"01", source),
        1,
      )
    }
    Burn(source) -> {
      expect [input] = own_inputs(tx, policy)
      expect InlineDatum(data) = input.output.datum
      expect state: State = data
      let id = when state is {
        Campaign(campaign) -> campaign.id
        Position(position) -> position.id
      }
      input.output_reference == source && only_policy_change(tx, policy, id, -1)
    }
  }
}

fn spend_state(
  config: Config,
  datum: Option<State>,
  action: Action,
  source: OutputReference,
  tx: Transaction,
) {
  expect Some(state) = datum
  expect Some(input) = transaction.find_input(tx.inputs, source)
  expect Script(policy) = input.output.address.payment_credential
  expect input.output.address == from_script(policy)
  expect [own] = own_inputs(tx, policy)
  expect own.output_reference == source
  let data: Data = state
  expect input.output.datum == InlineDatum(data)
  let (lower, upper) = bounds(tx)
  when state is {
    Campaign(campaign) -> {
      expect input.output.value == campaign_value(campaign, policy)
      when action is {
        Commit { owner, units } ->
          commit_position(
            config,
            tx,
            policy,
            source,
            campaign,
            owner,
            units,
            upper,
          )
        Refund -> and {
            lower >= campaign.terms.closes_at,
            signed_by(campaign.terms.issuer, tx),
            only_policy_change(tx, policy, campaign.id, -1),
            paid(
              tx,
              source,
              IssuerRefund,
              campaign.terms.issuer,
              assets.from_lovelace(deposit)
                |> with_asset(campaign.terms.reward, campaign.available_reward),
            ),
          }
        _ -> False
      }
    }
    Position(position) -> {
      expect input.output.value == position_value(position, policy, config.lp)
      when action is {
        Claim -> {
          let vested = linear.vested_quantity(
            position.gross,
            position.starts_at,
            position.matures_at,
            lower,
          )
          let next = PositionDatum { ..position, claimed: vested }
          and {
            lower < position.matures_at,
            vested > position.claimed,
            dict.is_empty(assets.tokens(tx.mint, policy)),
            continues(
              tx,
              policy,
              position.id,
              Position(next),
              position_value(next, policy, config.lp),
            ),
            settle(config, tx, source, position, vested, assets.zero),
          }
        }
        Redeem -> and {
            lower >= position.matures_at,
            only_policy_change(tx, policy, position.id, -1),
            settle(
              config,
              tx,
              source,
              position,
              position.gross,
              assets.from_lovelace(deposit)
                |> with_asset(config.lp, position.units),
            ),
          }
        _ -> False
      }
    }
  }
}

validator depot(config: Config) {
  mint(redeemer: Issue, policy: PolicyId, tx: Transaction) {
    mint_state(config, redeemer, policy, tx)
  }

  spend(
    datum: Option<State>,
    action: Action,
    source: OutputReference,
    tx: Transaction,
  ) {
    spend_state(config, datum, action, source, tx)
  }

  else(_) {
    fail
  }
}

validator curated(
  config: Config,
  registry_policy: PolicyId,
  approved_reward: Asset,
) {
  mint(redeemer: Issue, policy: PolicyId, tx: Transaction) {
    let authorized = when redeemer is {
      Open(source) -> {
        let out = state_output(tx, policy, token_name(#"00", source))
        expect InlineDatum(data) = out.datum
        expect Campaign(campaign): State = data
        permissions.permits(
          registry_policy,
          approved_reward,
          campaign.terms,
          tx,
        )
      }
      _ -> True
    }
    authorized && mint_state(config, redeemer, policy, tx)
  }

  spend(
    datum: Option<State>,
    action: Action,
    source: OutputReference,
    tx: Transaction,
  ) {
    spend_state(config, datum, action, source, tx)
  }

  else(_) {
    fail
  }
}

const test_policy = #"11111111111111111111111111111111111111111111111111111111"

const test_issuer = #"22222222222222222222222222222222222222222222222222222222"

const test_provider =
  #"33333333333333333333333333333333333333333333333333333333"

const test_fee = #"44444444444444444444444444444444444444444444444444444444"

const test_lp =
  Asset {
    policy: #"55555555555555555555555555555555555555555555555555555555",
    name: #"4c50",
  }

const test_reward =
  Asset {
    policy: #"66666666666666666666666666666666666666666666666666666666",
    name: #"555344",
  }

const test_seed =
  OutputReference {
    transaction_id: #"7777777777777777777777777777777777777777777777777777777777777777",
    output_index: 0,
  }

const test_campaign_ref = OutputReference { ..test_seed, output_index: 1 }

const test_position_ref = OutputReference { ..test_seed, output_index: 2 }

fn sample_config() -> Config {
  Config { lp: test_lp, fee_receiver: address.from_verification_key(test_fee) }
}

fn sample_campaign() -> CampaignDatum {
  CampaignDatum {
    id: token_name(#"00", test_seed),
    terms: CampaignTerms {
      issuer: address.from_verification_key(test_issuer),
      reward: test_reward,
      budget: 100_000_000,
      capacity: 100,
      minimum: 10,
      closes_at: 30_000,
      duration: 20_000,
    },
    available_units: 100,
    available_reward: 100_000_000,
  }
}

fn sample_position() -> PositionDatum {
  PositionDatum {
    id: token_name(#"01", test_campaign_ref),
    campaign_id: sample_campaign().id,
    owner: address.from_verification_key(test_provider),
    reward: test_reward,
    units: 50,
    gross: 50_000_000,
    claimed: 0,
    starts_at: 1_000,
    matures_at: 21_000,
  }
}

fn locked(state: State, value: Assets) -> Output {
  let data: Data = state
  Output {
    address: from_script(test_policy),
    value,
    datum: InlineDatum(data),
    reference_script: None,
  }
}

fn payout(
  source: OutputReference,
  kind: ReceiptKind,
  recipient: Address,
  value: Assets,
) -> Output {
  let data: Data = Receipt { source, kind }
  Output {
    address: recipient,
    value,
    datum: InlineDatum(data),
    reference_script: None,
  }
}

fn funding_tx() -> Transaction {
  let campaign = sample_campaign()
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input {
        output_reference: test_seed,
        output: Output {
          address: campaign.terms.issuer,
          value: assets.from_lovelace(8_000_000),
          datum: transaction.NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [locked(Campaign(campaign), campaign_value(campaign, test_policy))],
    mint: assets.from_asset(test_policy, campaign.id, 1),
    extra_signatories: [test_issuer],
    validity_range: interval.between(0, 1_000),
  }
}

test an_issuer_can_fund_an_authenticated_campaign() {
  depot.mint(sample_config(), Open(test_seed), test_policy, funding_tx())
}

test funding_requires_the_issuer_signature() fail {
  let tx = Transaction { ..funding_tx(), extra_signatories: [] }
  depot.mint(sample_config(), Open(test_seed), test_policy, tx)
}

test funding_requires_the_unique_seed_input() fail {
  let tx = Transaction { ..funding_tx(), inputs: [] }
  depot.mint(sample_config(), Open(test_seed), test_policy, tx)
}

fn commitment_tx(lp: Asset) -> Transaction {
  let campaign = sample_campaign()
  let position = sample_position()
  let next = CampaignDatum {
    ..campaign,
    available_units: 50,
    available_reward: 50_000_000,
  }
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input {
        output_reference: test_campaign_ref,
        output: locked(
          Campaign(campaign),
          campaign_value(campaign, test_policy),
        ),
      },
    ],
    outputs: [
      locked(Campaign(next), campaign_value(next, test_policy)),
      locked(Position(position), position_value(position, test_policy, lp)),
    ],
    mint: assets.from_asset(test_policy, position.id, 1),
    extra_signatories: [test_provider],
    validity_range: interval.between(0, 1_000),
  }
}

test a_commitment_reserves_rewards_and_locks_the_approved_lp() {
  let tx = commitment_tx(test_lp)
  let action = Commit { owner: sample_position().owner, units: 50 }
  depot.mint(sample_config(), Reserve(test_campaign_ref), test_policy, tx) && depot.spend(
    sample_config(),
    Some(Campaign(sample_campaign())),
    action,
    test_campaign_ref,
    tx,
  )
}

test a_same_name_lp_from_a_different_policy_is_rejected() fail {
  let counterfeit = Asset { ..test_lp, policy: test_fee }
  let action = Commit { owner: sample_position().owner, units: 50 }
  depot.spend(
    sample_config(),
    Some(Campaign(sample_campaign())),
    action,
    test_campaign_ref,
    commitment_tx(counterfeit),
  )
}

test campaign_capacity_cannot_be_exceeded() fail {
  let action = Commit { owner: sample_position().owner, units: 101 }
  depot.spend(
    sample_config(),
    Some(Campaign(sample_campaign())),
    action,
    test_campaign_ref,
    commitment_tx(test_lp),
  )
}

fn claim_tx() -> Transaction {
  let position = sample_position()
  let next = PositionDatum { ..position, claimed: 25_000_000 }
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input {
        output_reference: test_position_ref,
        output: locked(
          Position(position),
          position_value(position, test_policy, test_lp),
        ),
      },
    ],
    outputs: [
      locked(Position(next), position_value(next, test_policy, test_lp)),
      payout(
        test_position_ref,
        ProviderPayment,
        position.owner,
        with_asset(assets.zero, test_reward, 24_250_000),
      ),
      payout(
        test_position_ref,
        ProtocolFee,
        sample_config().fee_receiver,
        with_asset(assets.zero, test_reward, 750_000),
      ),
    ],
    extra_signatories: [test_provider],
    validity_range: interval.between(11_000, 12_000),
  }
}

test a_claim_pays_vested_rewards_and_the_protocol_fee() {
  depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Claim,
    test_position_ref,
    claim_tx(),
  )
}

test unvested_rewards_cannot_be_paid() fail {
  let tx = Transaction {
    ..claim_tx(),
    validity_range: interval.between(6_000, 7_000),
  }
  depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Claim,
    test_position_ref,
    tx,
  )
}

test a_different_signer_cannot_claim_rewards() fail {
  let tx = Transaction { ..claim_tx(), extra_signatories: [test_issuer] }
  depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Claim,
    test_position_ref,
    tx,
  )
}

test a_claim_cannot_omit_the_protocol_fee() fail {
  expect [continuing, provider, _] = claim_tx().outputs
  let tx = Transaction { ..claim_tx(), outputs: [continuing, provider] }
  depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Claim,
    test_position_ref,
    tx,
  )
}

test a_receipt_for_another_position_cannot_cover_this_payment() fail {
  expect [continuing, provider, fee] = claim_tx().outputs
  let other = payout(
    test_campaign_ref,
    ProviderPayment,
    provider.address,
    provider.value,
  )
  let tx = Transaction { ..claim_tx(), outputs: [continuing, other, fee] }
  depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Claim,
    test_position_ref,
    tx,
  )
}

fn redemption_tx() -> Transaction {
  let position = sample_position()
  Transaction {
    ..claim_tx(),
    outputs: [
      payout(
        test_position_ref,
        ProviderPayment,
        position.owner,
        assets.from_lovelace(deposit)
          |> with_asset(test_lp, 50)
          |> with_asset(test_reward, 48_500_000),
      ),
      payout(
        test_position_ref,
        ProtocolFee,
        sample_config().fee_receiver,
        with_asset(assets.zero, test_reward, 1_500_000),
      ),
    ],
    mint: assets.from_asset(test_policy, position.id, -1),
    validity_range: interval.between(21_000, 22_000),
  }
}

test maturity_releases_the_full_lp_principal() {
  let tx = redemption_tx()
  depot.mint(sample_config(), Burn(test_position_ref), test_policy, tx) && depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Redeem,
    test_position_ref,
    tx,
  )
}

test early_redemption_is_rejected() fail {
  let tx = Transaction {
    ..redemption_tx(),
    validity_range: interval.between(20_000, 21_000),
  }
  depot.spend(
    sample_config(),
    Some(Position(sample_position())),
    Redeem,
    test_position_ref,
    tx,
  )
}

test refunds_require_enrollment_to_close_and_pay_only_the_issuer() {
  let campaign = sample_campaign()
  let tx = Transaction {
    ..funding_tx(),
    inputs: [
      Input {
        output_reference: test_campaign_ref,
        output: locked(
          Campaign(campaign),
          campaign_value(campaign, test_policy),
        ),
      },
    ],
    outputs: [
      payout(
        test_campaign_ref,
        IssuerRefund,
        campaign.terms.issuer,
        assets.from_lovelace(deposit)
          |> with_asset(test_reward, campaign.available_reward),
      ),
    ],
    mint: assets.from_asset(test_policy, campaign.id, -1),
    validity_range: interval.between(30_000, 31_000),
  }
  depot.spend(
    sample_config(),
    Some(Campaign(campaign)),
    Refund,
    test_campaign_ref,
    tx,
  )
}

const test_registry =
  #"88888888888888888888888888888888888888888888888888888888"

fn credential() -> permissions.Credential {
  permissions.Credential {
    organization: test_seed.transaction_id,
    issuer: test_issuer,
    level: 2,
    issued_at: 0,
    expires_at: 10_000,
    max_capacity: 100,
    max_budget: 100_000_000,
  }
}

fn with_registry(
  policy: PolicyId,
  suspended: Bool,
  credentials: List<permissions.Credential>,
) -> Transaction {
  let datum: Data = permissions.Registry { suspended, credentials }
  Transaction {
    ..funding_tx(),
    reference_inputs: [
      Input {
        output_reference: test_position_ref,
        output: Output {
          address: from_script(test_registry),
          value: assets.from_asset(policy, permissions.marker, 1),
          datum: InlineDatum(datum),
          reference_script: None,
        },
      },
    ],
  }
}

fn curated_open(tx: Transaction) -> Bool {
  curated.mint(
    sample_config(),
    test_registry,
    test_reward,
    Open(test_seed),
    test_policy,
    tx,
  )
}

test curated_funding_requires_an_active_wallet_bound_credential() {
  curated_open(with_registry(test_registry, False, [credential()]))
}

test curated_funding_rejects_no_registry() fail {
  curated_open(funding_tx())
}

test curated_funding_rejects_a_counterfeit_registry_token() fail {
  curated_open(with_registry(test_policy, False, [credential()]))
}

test curated_funding_rejects_another_organization_signer() fail {
  curated_open(
    with_registry(
      test_registry,
      False,
      [permissions.Credential { ..credential(), issuer: test_provider }],
    ),
  )
}

test curated_funding_rejects_a_stolen_credential_without_the_payment_signature() fail {
  let tx = with_registry(test_registry, False, [credential()])
  curated_open(Transaction { ..tx, extra_signatories: [test_provider] })
}

test curated_funding_rejects_expired_credentials() fail {
  curated_open(
    with_registry(
      test_registry,
      False,
      [permissions.Credential { ..credential(), expires_at: 999 }],
    ),
  )
}

test curated_funding_rejects_revoked_credentials() fail {
  curated_open(with_registry(test_registry, False, []))
}

test curated_funding_rejects_while_suspended() fail {
  curated_open(with_registry(test_registry, True, [credential()]))
}

test curated_funding_respects_issuer_limits() fail {
  curated_open(
    with_registry(
      test_registry,
      False,
      [permissions.Credential { ..credential(), max_capacity: 99 }],
    ),
  )
}

test curated_claim_needs_no_issuer_credential() {
  curated.spend(
    sample_config(),
    test_registry,
    test_reward,
    Some(Position(sample_position())),
    Claim,
    test_position_ref,
    claim_tx(),
  )
}

test curated_redemption_needs_no_issuer_credential() {
  curated.spend(
    sample_config(),
    test_registry,
    test_reward,
    Some(Position(sample_position())),
    Redeem,
    test_position_ref,
    redemption_tx(),
  )
}

test registry_administrator_cannot_redeem_for_a_provider() fail {
  let tx = Transaction { ..redemption_tx(), extra_signatories: [test_fee] }
  curated.spend(
    sample_config(),
    test_registry,
    test_reward,
    Some(Position(sample_position())),
    Redeem,
    test_position_ref,
    tx,
  )
}
