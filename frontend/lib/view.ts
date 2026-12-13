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
export const defaultMarket = "ada-min";
export type MarketChoice = { id: string; pair: string };
export type MarketView = {
  markets: MarketChoice[];
  tip: { slot: number; time: number };
  pool: MarketChoice & { dex: string; lpUnit: string; ref: Ref; lpSupply: string; reserveAda: string; reserveToken: string };
  addresses: { script: string; policy: string; feeReceiver: string; reference?: Ref };
  rewards: { USDC: string };
  terms: { deposit: string; receiptFloor: string; feeBps: string };
  campaigns: CampaignView[];
  positions: PositionView[];
};

export const explorer = "https://preprod.cardanoscan.io";

export type ReviewOutput = {
  address: string;
  label?: string;
  assets: Record<string, string>;
};

export type TransactionReview = {
  walletAddress: string;
  contractAddress: string;
  outputs: ReviewOutput[];
  collateralAtRisk?: string;
  funding?: { rewardUnit: string; budget: string; capacity: string; minimum: string; closesAt: number; duration: number; deposit: string };
  commitment?: { units: string; rewardUnit: string; gross: string; feeAtMaturity: string; startsAt: number; maturesAt: number; deposit: string };
  refund?: { rewardUnit: string; rewards: string; depositReturned: string };
  position?: { units: string; maturesAt: number };
  tx: string;
  networkFee: string;
  expiresAt?: number;
  settlement?: {
    rewardUnit: string;
    gross: string;
    protocolFee: string;
    providerTopUp: string;
    feeTopUp: string;
    depositReturned: string;
  };
  acquisition?: {
    amount: string;
    expected: string;
    minimum: string;
    batcherFee: string;
    deposit: string;
    outputIndex: number;
  };
};

export type ChainActivity = {
  tx: string;
  time: number;
  campaignId: string;
  action: "fund" | "commit" | "claim" | "redeem" | "refund";
  positionId?: string;
  gross?: string;
  protocolFee?: string;
};

export type PositionHistory = Omit<PositionView, "ref"> & {
  committedAt: number;
  committedTx: string;
  redeemedAt?: number;
  redeemedTx?: string;
  grossPaid: string;
  protocolFee: string;
};

export type CampaignReport = {
  id: string;
  issuer: string;
  initialTx: string;
  rewardUnit: string;
  budget: string;
  capacity: string;
  closesAt: number;
  duration: number;
  activePositions: number;
  redeemedPositions: number;
  providers: number;
  committedUnits: string;
  lockedUnits: string;
  allocated: string;
  reserved: string;
  grossPaid: string;
  protocolFee: string;
  unallocated: string;
  refunded: string;
  deliveredLpMillis: string;
  status: "Enrolling" | "Settling" | "Closed";
};

export type ReportingView = {
  asOf: number;
  pair: string;
  marketId: string;
  rewards: { USDC: string };
  campaigns: CampaignReport[];
  activity: ChainActivity[];
  positions: PositionHistory[];
};

export type MarketHistories = { reports: ReportingView[]; unavailable: string[] };

export type LpOrderStatus = { status: "submitted" | "pending" | "filled" | "returned" | "processed"; tx?: string; units?: string };
