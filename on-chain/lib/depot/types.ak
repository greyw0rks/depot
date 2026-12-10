use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

pub type Asset {
  policy: PolicyId,
  name: AssetName,
}

pub type Config {
  lp: Asset,
  fee_receiver: Address,
}

pub type CampaignTerms {
  issuer: Address,
  reward: Asset,
  budget: Int,
  capacity: Int,
  minimum: Int,
  closes_at: Int,
  duration: Int,
}

pub type CampaignDatum {
  id: AssetName,
  terms: CampaignTerms,
  available_units: Int,
  available_reward: Int,
}

pub type PositionDatum {
  id: AssetName,
  campaign_id: AssetName,
  owner: Address,
  reward: Asset,
  units: Int,
  gross: Int,
  claimed: Int,
  starts_at: Int,
  matures_at: Int,
}

pub type State {
  Campaign(CampaignDatum)
  Position(PositionDatum)
}

pub type Issue {
  Open(OutputReference)
  Reserve(OutputReference)
  Burn(OutputReference)
}

pub type Action {
  Commit { owner: Address, units: Int }
  Refund
  Claim
  Redeem
}

pub type ReceiptKind {
  ProviderPayment
  ProtocolFee
  IssuerRefund
}

pub type Receipt {
  source: OutputReference,
  kind: ReceiptKind,
}
