use aiken/collection/dict
use aiken/collection/list
use cardano/address.{Script, from_script}
use cardano/assets.{PolicyId, quantity_of, tokens}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use depot/permissions.{Registry, marker, valid_registry}

fn continuing(tx: Transaction, policy: PolicyId) -> Output {
  expect [output] = list.filter(
    tx.outputs,
    fn(output) { quantity_of(output.value, policy, marker) != 0 },
  )
  expect output.address == from_script(policy)
  expect quantity_of(output.value, policy, marker) == 1
  expect output.reference_script == None
  expect InlineDatum(data) = output.datum
  expect registry: Registry = data
  expect valid_registry(registry)
  output
}

validator issuer_registry(admin: ByteArray, seed: OutputReference) {
  mint(_redeemer: Data, policy: PolicyId, tx: Transaction) {
    expect list.has(tx.extra_signatories, admin)
    expect Some(_) = transaction.find_input(tx.inputs, seed)
    expect tokens(tx.mint, policy) == dict.singleton(marker, 1)
    let output = continuing(tx, policy)
    quantity_of(output.value, policy, marker) == 1
  }

  spend(
    _datum: Option<Data>,
    _redeemer: Data,
    source: OutputReference,
    tx: Transaction,
  ) {
    expect list.has(tx.extra_signatories, admin)
    expect Some(input) = transaction.find_input(tx.inputs, source)
    expect Script(policy) = input.output.address.payment_credential
    expect input.output.address == from_script(policy)
    expect quantity_of(input.output.value, policy, marker) == 1
    expect dict.is_empty(tokens(tx.mint, policy))
    let output = continuing(tx, policy)
    output.value == input.output.value
  }

  else(_) {
    fail
  }
}

const test_admin = #"11111111111111111111111111111111111111111111111111111111"

const test_policy = #"22222222222222222222222222222222222222222222222222222222"

const test_seed =
  OutputReference {
    transaction_id: #"3333333333333333333333333333333333333333333333333333333333333333",
    output_index: 0,
  }

const registry_ref = OutputReference { ..test_seed, output_index: 1 }

fn fixture_output(registry: Registry) -> Output {
  let datum: Data = registry
  Output {
    address: from_script(test_policy),
    value: assets.from_asset(test_policy, marker, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn empty_registry() -> Registry {
  Registry { suspended: False, credentials: [] }
}

fn create_tx() -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [
      transaction.Input {
        output_reference: test_seed,
        output: fixture_output(empty_registry()),
      },
    ],
    outputs: [fixture_output(empty_registry())],
    mint: assets.from_asset(test_policy, marker, 1),
    extra_signatories: [test_admin],
  }
}

test registry_admin_mints_the_singleton_from_the_original_seed() {
  issuer_registry.mint(test_admin, test_seed, 0, test_policy, create_tx())
}

test registry_mint_requires_administrator() fail {
  issuer_registry.mint(
    test_admin,
    test_seed,
    0,
    test_policy,
    Transaction { ..create_tx(), extra_signatories: [] },
  )
}

test registry_marker_cannot_be_minted_twice_or_forked() fail {
  issuer_registry.mint(
    test_admin,
    test_seed,
    0,
    test_policy,
    Transaction {
      ..create_tx(),
      mint: assets.from_asset(test_policy, marker, 2),
    },
  )
}

test registry_marker_cannot_be_reminted_without_the_seed() fail {
  issuer_registry.mint(
    test_admin,
    test_seed,
    0,
    test_policy,
    Transaction { ..create_tx(), inputs: [] },
  )
}

fn suspension_tx() -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [
      transaction.Input {
        output_reference: registry_ref,
        output: fixture_output(empty_registry()),
      },
    ],
    outputs: [fixture_output(Registry { suspended: True, credentials: [] })],
    extra_signatories: [test_admin],
  }
}

test registry_admin_can_suspend_new_campaigns() {
  issuer_registry.spend(
    test_admin,
    test_seed,
    None,
    0,
    registry_ref,
    suspension_tx(),
  )
}

test registry_update_requires_administrator() fail {
  issuer_registry.spend(
    test_admin,
    test_seed,
    None,
    0,
    registry_ref,
    Transaction { ..suspension_tx(), extra_signatories: [] },
  )
}

test issuer_registry_rejects_duplicate_wallet_credentials() {
  let entry = permissions.Credential {
    organization: test_seed.transaction_id,
    issuer: test_admin,
    level: 2,
    issued_at: 0,
    expires_at: 10_000,
    max_capacity: 100,
    max_budget: 100,
  }
  !valid_registry(Registry { suspended: False, credentials: [entry, entry] })
}
