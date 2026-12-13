use aiken/collection/list
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{VerificationKey, from_script}
use cardano/assets.{PolicyId, quantity_of}
use cardano/transaction.{InlineDatum, Transaction}
use depot/types.{Asset, CampaignTerms}

pub const marker = #"4445504f545f49535355455253"

pub type Credential {
  organization: ByteArray,
  issuer: ByteArray,
  level: Int,
  issued_at: Int,
  expires_at: Int,
  max_capacity: Int,
  max_budget: Int,
}

pub type Registry {
  suspended: Bool,
  credentials: List<Credential>,
}

pub fn valid_registry(registry: Registry) -> Bool {
  let credentials = registry.credentials
  list.length(credentials) <= 32 && list.all(
    credentials,
    fn(credential) {
      and {
        bytearray.length(credential.organization) == 32,
        bytearray.length(credential.issuer) == 28,
        credential.level >= 2,
        credential.level <= 4,
        credential.issued_at >= 0,
        credential.expires_at > credential.issued_at,
        credential.max_capacity > 0,
        credential.max_budget > 0,
        list.length(
          list.filter(
            credentials,
            fn(other) { other.issuer == credential.issuer },
          ),
        ) == 1,
      }
    },
  )
}

pub fn permits(
  policy: PolicyId,
  reward: Asset,
  terms: CampaignTerms,
  tx: Transaction,
) -> Bool {
  expect VerificationKey(issuer) = terms.issuer.payment_credential
  expect Finite(lower) = tx.validity_range.lower_bound.bound_type
  expect Finite(upper) = tx.validity_range.upper_bound.bound_type
  expect [reference] = list.filter(
    tx.reference_inputs,
    fn(input) {
      input.output.address == from_script(policy) && quantity_of(
        input.output.value,
        policy,
        marker,
      ) == 1
    },
  )
  expect InlineDatum(data) = reference.output.datum
  expect registry: Registry = data
  expect Some(credential) = list.find(
    registry.credentials,
    fn(credential) { credential.issuer == issuer },
  )
  and {
    !registry.suspended,
    list.has(tx.extra_signatories, issuer),
    credential.level >= 2,
    lower >= credential.issued_at,
    upper <= credential.expires_at,
    terms.budget <= credential.max_budget,
    terms.capacity <= credential.max_capacity,
    terms.duration <= 2_592_000_000,
    terms.closes_at <= upper + 2_592_000_000,
    terms.reward == reward || terms.reward == Asset { policy: #"", name: #"" },
  }
}
