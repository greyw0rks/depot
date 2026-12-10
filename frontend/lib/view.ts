export type Ref = { txHash: string; outputIndex: number };
export type CampaignView = {
  id: string;
  issuer: string;
  rewardUnit: string;
  budget: string;
  capacity: string;
  minimum: string;
  availableUnits: string;
  availableReward: string;
  closesAt: number;
  duration: number;
  ref: Ref;
};
export type PositionView = {
  id: string;
  campaignId: string;
  owner: string;
  rewardUnit: string;
  units: string;
  gross: string;
  claimed: string;
  startsAt: number;
  maturesAt: number;
  ref: Ref;
};
export type MarketView = {
  tip: { slot: number; time: number };
  pool: { pair: string; dex: string; lpUnit: string; ref: Ref };
  addresses: { script: string; policy: string; feeReceiver: string; reference?: Ref };
  rewards: { USDC: string };
  campaigns: CampaignView[];
  positions: PositionView[];
  history: string[];
};

export const explorer = "https://preprod.cardanoscan.io";
