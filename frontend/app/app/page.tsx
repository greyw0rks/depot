"use client";

import { bech32 } from "@scure/base";
import {
  ArrowRight, ArrowUpRight, CircleCheck, Clock3, Layers3,
  Plus, RotateCw, Wallet, X, ClipboardList,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { abbreviated, dateLabel, format, reward, timeLabel } from "./display";
import { IssuerDashboard } from "./issuer";
import { Marketplace } from "./marketplace";
import { SiteHeader } from "../site-header";
import "./workspace.css";
import { defaultMarket, explorer, type MarketChoice, type CampaignView, type MarketView, type PositionView, type Ref, type CampaignReport, type LpOrderStatus, type ReportingView, type TransactionReview } from "../../lib/view";

type WalletApi = {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUtxos(): Promise<string[] | null>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
};
type Extension = { name?: string; enable(): Promise<WalletApi> };
type Account = { name: string; api: WalletApi; address: string; addresses: Set<string> };
type Page = "Market" | "Positions" | "Issuer desk" | "Campaign reports" | "Activity";
type Action = "fund" | "commit" | "claim" | "redeem" | "refund" | "acquire";

const nav: Page[] = ["Market", "Positions", "Issuer desk", "Campaign reports", "Activity"];
const subtitles: Record<Page, string> = {
  Market: "Explore funded campaigns and compare rewards, available capacity, and lock periods.",
  Positions: "Track your locked LP units, vested rewards, and maturity dates.",
  "Issuer desk": "Fund liquidity campaigns and track commitments, reward balances, and settlement.",
  "Campaign reports": "Review campaign commitments and settlement history.",
  Activity: "Follow submitted transactions and verify them on Cardano.",
};
const actions: Record<Action, string> = {
  fund: "Fund campaign", commit: "Commit LP units", claim: "Claim vested rewards",
  redeem: "Redeem LP and rewards", refund: "Refund unused rewards", acquire: "Acquire Minswap LP",
};
function decimalUnits(text: string) {
  if (!/^\d{1,14}(?:\.\d{1,6})?$/.test(text)) return undefined;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}

async function walletInput(account: Account) {
  const [changeAddress, networkId, utxos] = await Promise.all([
    account.api.getChangeAddress(), account.api.getNetworkId(), account.api.getUtxos(),
  ]);
  if (asAddress(changeAddress) !== account.address) throw new Error("Your wallet address changed. Reconnect the wallet.");
  return { changeAddress, networkId, utxos };
}

const orderStorageKey = (address: string, marketId: string) =>
  marketId === defaultMarket ? "depot-preprod-order:" + address : "depot-preprod-order:" + marketId + ":" + address;
const orderText: Record<LpOrderStatus["status"], string> = {
  submitted: "Order submitted. Waiting for Preprod confirmation.",
  pending: "Order confirmed. Waiting for Minswap to settle.",
  filled: "LP tokens delivered to your wallet.",
  returned: "Order settled without an LP delivery. Check the returned ADA.",
  processed: "Order spent. Its settlement is still being located.",
};

function asAddress(hex: string) {
  if (hex.startsWith("addr_test1")) return hex;
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error("The wallet returned an invalid address.");
  const input = Uint8Array.from(hex.match(/../g)!, (byte) => Number.parseInt(byte, 16));
  if ((input[0] & 15) !== 0) throw new Error("Switch your wallet to Cardano Preprod.");
  return bech32.encode("addr_test", bech32.toWords(input), 200);
}
function installedWallets() {
  const cardano = (window as unknown as { cardano?: Record<string, Partial<Extension>> }).cardano ?? {};
  return Object.entries(cardano).filter((entry): entry is [string, Extension] => typeof entry[1]?.enable === "function");
}
async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The Preprod request failed. Try again.");
  return result as T;
}
function messageOf(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "info" in error && typeof error.info === "string") return error.info;
  return "The wallet did not complete the request.";
}
function TxLink({ tx, children }: { tx: string; children?: React.ReactNode }) {
  return <a href={explorer + "/transaction/" + tx} target="_blank" rel="noreferrer" className="explorer-link">
    {children ?? <span className="mono">{abbreviated(tx)}</span>} <ArrowUpRight size={14} />
  </a>;
}
function OpenOutput({ refData }: { refData: Ref }) {
  return <TxLink tx={refData.txHash}>View output <span className="mono">#{refData.outputIndex}</span></TxLink>;
}

export default function DepotApp() {
  const [page, setPage] = useState<Page>("Market");
  const [marketId, setMarketId] = useState(defaultMarket);
  const currentMarket = useRef(defaultMarket);
  const [markets, setMarkets] = useState<MarketChoice[]>([]);
  const [market, setMarket] = useState<MarketView>();
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<Account>();
  const [walletMenu, setWalletMenu] = useState(false);
  const [wallets, setWallets] = useState<[string, Extension][]>([]);
  const [selected, setSelected] = useState<string>();
  const [units, setUnits] = useState<string>();
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState<{ text: string; error?: boolean; hash?: string }>();
  const [prepared, setPrepared] = useState<{ action: Action; address: string; marketId: string; review: TransactionReview }>();
  const [showAcquisition, setShowAcquisition] = useState(false);
  const [acquireAmount, setAcquireAmount] = useState("20");
  const [lpBalance, setLpBalance] = useState<string>();
  const [orderRef, setOrderRef] = useState<Ref>();
  const [order, setOrder] = useState<LpOrderStatus>();
  const [orderError, setOrderError] = useState("");
  const [reporting, setReporting] = useState<ReportingView>();
  const [reportError, setReportError] = useState("");
  const [reportId, setReportId] = useState("");
  const [sent, setSent] = useState<{ tx: string; label: string; marketId: string }[]>([]);
  const refresh = useCallback(async (manual = false) => {
    if (currentMarket.current !== marketId) return;
    if (manual) setLoading(true);
    try {
      const data = await request<MarketView>("/api/market?market=" + encodeURIComponent(marketId));
      if (currentMarket.current !== marketId) return;
      setMarket(data);
      setMarkets(data.markets);
      setLoadError("");
    } catch (error) {
      if (currentMarket.current === marketId) setLoadError(messageOf(error));
    } finally {
      if (currentMarket.current === marketId) setLoading(false);
    }
  }, [marketId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 35_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const refreshReports = useCallback(async () => {
    try {
      const data = await request<ReportingView>("/api/reports?market=" + encodeURIComponent(marketId));
      if (currentMarket.current !== marketId) return;
      setReporting(data);
      setReportError("");
    } catch (error) {
      if (currentMarket.current === marketId) setReportError(messageOf(error));
    }
  }, [marketId]);

  const selectMarket = useCallback((id: string) => {
    if (currentMarket.current === id) return;
    currentMarket.current = id;
    setMarketId(id);
    setMarket(undefined);
    setReporting(undefined);
    setSelected(undefined);
    setUnits(undefined);
    setPrepared(undefined);
    setNotice(undefined);
    setLpBalance(undefined);
    setOrderRef(undefined);
    setOrder(undefined);
    setOrderError("");
    setLoadError("");
    setReportError("");
    setLoading(true);
  }, []);

  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      selectMarket(params.get("market") || defaultMarket);
      const id = params.get("campaign");
      const opportunity = params.get("opportunity");
      setSelected(opportunity && /^[a-f0-9]{64}$/.test(opportunity) ? opportunity : undefined);
      setUnits(undefined);
      if (id && /^[a-f0-9]{64}$/.test(id)) {
        setReportId(id);
        setPage("Campaign reports");
      } else {
        setReportId("");
        const view = params.get("view");
        setPage(view === "issuer" ? "Issuer desk" : view === "positions" ? "Positions" : view === "reports" ? "Campaign reports" : view === "activity" ? "Activity" : "Market");
      }
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [selectMarket]);

  const needReports = page === "Campaign reports" || page === "Activity" || (page === "Issuer desk" && Boolean(account));
  useEffect(() => {
    if (!needReports) return;
    void refreshReports();
    const timer = window.setInterval(() => { void refreshReports(); }, 35_000);
    return () => window.clearInterval(timer);
  }, [needReports, refreshReports]);

  useEffect(() => {
    if (!account || page !== "Market" || !market) return;
    let ignore = false;
    async function readBalance(wallet: Account) {
      try {
        const result = await request<{ units: string }>("/api/transactions", { action: "balance", market: marketId, wallet: await walletInput(wallet) });
        if (!ignore) setLpBalance(result.units);
      } catch {
        if (!ignore) setLpBalance(undefined);
      }
    }
    void readBalance(account);
    return () => { ignore = true; };
  }, [account, page, market, marketId, order?.status]);

  const accountAddress = account?.address;
  useEffect(() => {
    if (!accountAddress) return;
    try {
      const ref: Ref | null = JSON.parse(window.localStorage.getItem(orderStorageKey(accountAddress, marketId)) ?? "null");
      if (ref && /^[a-f0-9]{64}$/.test(ref.txHash) && Number.isInteger(ref.outputIndex)) setOrderRef(ref);
    } catch {
      // The order can still be verified from its transaction link.
    }
  }, [accountAddress, marketId]);

  const terminalOrder = order?.status === "filled" || order?.status === "returned";
  useEffect(() => {
    if (!orderRef || terminalOrder) return;
    let ignore = false;
    async function check(ref: Ref) {
      try {
        const result = await request<LpOrderStatus>(`/api/lp-order?tx=${ref.txHash}&output=${ref.outputIndex}&market=${encodeURIComponent(marketId)}`);
        if (!ignore) { setOrder(result); setOrderError(""); }
      } catch (error) {
        if (!ignore) setOrderError(messageOf(error));
      }
    }
    void check(orderRef);
    const timer = window.setInterval(() => { void check(orderRef); }, 20_000);
    return () => { ignore = true; window.clearInterval(timer); };
  }, [orderRef, terminalOrder, marketId]);

  function navigate(next: Page, id = "", nextMarket = marketId) {
    selectMarket(nextMarket);
    setPage(next);
    setSelected(undefined);
    setPrepared(undefined);
    const url = new URL(window.location.href);
    url.hash = "";
    url.searchParams.delete("opportunity");
    if (id) url.searchParams.set("campaign", id);
    else url.searchParams.delete("campaign");
    if (nextMarket === defaultMarket) url.searchParams.delete("market");
    else url.searchParams.set("market", nextMarket);
    const view = next === "Issuer desk" ? "issuer" : next === "Positions" ? "positions" :
      next === "Campaign reports" && !id ? "reports" : next === "Activity" ? "activity" : "";
    if (view) url.searchParams.set("view", view);
    else url.searchParams.delete("view");
    setReportId(id);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  }

  function disconnect() {
    setAccount(undefined);
    setWalletMenu(false);
    setPrepared(undefined);
    setLpBalance(undefined);
    setOrderRef(undefined);
    setOrder(undefined);
    setOrderError("");
  }

  async function connect(name: string, extension: Extension) {
    try {
      setNotice(undefined);
      const api = await extension.enable();
      if (await api.getNetworkId() !== 0) throw new Error("Switch the wallet extension to Preprod and reconnect.");
      const address = asAddress(await api.getChangeAddress());
      const used = (await api.getUsedAddresses()).map(asAddress);
      setAccount({ name, api, address, addresses: new Set([address, ...used]) });
      setWalletMenu(false);
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    }
  }

  async function transact(action: Action, args: object) {
    if (!account) {
      setWallets(installedWallets());
      setWalletMenu(true);
      setNotice({ text: "Connect a Preprod wallet to continue." });
      return;
    }
    try {
      setNotice(undefined);
      setPrepared(undefined);
      setPending("Preparing transaction and fees…");
      const review = await request<TransactionReview>("/api/transactions", {
        action, ...args, market: marketId, wallet: await walletInput(account),
      });
      if (review.expiresAt && Date.now() >= review.expiresAt) throw new Error("The chain tip moved. Review the transaction again.");
      if (currentMarket.current === marketId) setPrepared({ action, address: account.address, marketId, review });
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally {
      setPending("");
    }
  }

  async function confirmPrepared() {
    if (!prepared || !account || prepared.address !== account.address || prepared.marketId !== marketId) return;
    const { action, review } = prepared;
    if (review.expiresAt && Date.now() >= review.expiresAt) {
      setPrepared(undefined);
      setNotice({ text: "The transaction expired. Build a fresh review and try again.", error: true });
      return;
    }
    try {
      setPending("Review the transaction in your wallet…");
      if (asAddress(await account.api.getChangeAddress()) !== prepared.address || await account.api.getNetworkId() !== 0) {
        setPrepared(undefined);
        throw new Error("Your wallet changed. Reconnect it and build a fresh review.");
      }
      const witnesses = await account.api.signTx(review.tx, false);
      setPending("Submitting to Preprod…");
      const { txHash } = await request<{ txHash: string }>("/api/transactions", { action: "submit", tx: review.tx, witnesses });
      setSent((items) => [{ tx: txHash, label: actions[action], marketId }, ...items]);
      if (review.acquisition) {
        const ref = { txHash, outputIndex: review.acquisition.outputIndex };
        if (currentMarket.current === marketId) {
          setOrderRef(ref);
          setOrder({ status: "submitted" });
          setOrderError("");
        }
        try { window.localStorage.setItem(orderStorageKey(account.address, marketId), JSON.stringify(ref)); } catch { /* Session still tracks it. */ }
      }
      setNotice({ text: "Submitted. The update will appear after Preprod indexes the transaction.", hash: txHash });
      setPrepared(undefined);
      setSelected(undefined);
      await refresh();
      if (needReports) void refreshReports();
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally {
      setPending("");
    }
  }

  const open = market?.campaigns.filter((campaign) => campaign.closesAt > market.tip.time &&
    BigInt(campaign.availableUnits) >= BigInt(campaign.minimum)) ?? [];
  const poolUnits = market?.positions.reduce((total, position) => total + BigInt(position.units), 0n) ?? 0n;
  const owned = market?.positions.filter((position) => account?.addresses.has(position.owner)) ?? [];
  const active = open.find((campaign) => campaign.id === selected);
  const indexed = reporting?.activity ?? [];
  const history = [
    ...sent.filter(item => item.marketId === marketId && !indexed.some(row => row.tx === item.tx)).map(item => ({
      ...item, confirmed: item.tx === orderRef?.txHash && Boolean(order && order.status !== "submitted"), campaignId: undefined,
    })),
    ...indexed.map(item => ({ tx: item.tx, label: actions[item.action], confirmed: true, campaignId: item.campaignId })),
  ];
  const acquisitionAmount = decimalUnits(acquireAmount);
  const orderPending = Boolean(orderRef && !terminalOrder);
  const transactionBusy = Boolean(pending || prepared);

  function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!market) return;
    const fields = new FormData(event.currentTarget);
    const budget = decimalUnits(String(fields.get("budget")));
    if (budget === undefined) {
      setNotice({ text: "Enter the reward budget with up to six decimal places.", error: true });
      return;
    }
    void transact("fund", {
      rewardUnit: fields.get("rewardUnit"),
      budget: String(budget),
      capacity: fields.get("capacity"), minimum: fields.get("minimum"),
      closesAt: market.tip.time + Number(fields.get("enrollment")) * 60_000,
      duration: Number(fields.get("duration")) * 60_000,
    });
  }

  const editorial = page === "Market" || page === "Issuer desk";

  return <div className="shell editorial-workspace">
    <a href="#workspace-content" className="workspace-skip">Skip to content</a>
    <div className="workspace-header-bar">
      <SiteHeader className="workspace-header" label="DEPOT workspace"
        navigation={nav.map((name) => <button key={name} type="button" disabled={Boolean(pending)}
          aria-current={page === name ? "page" : undefined} onClick={() => navigate(name)}>{name}</button>)}
        actions={<div className="top-actions">
          <div className="workspace-network"><i aria-hidden /> Cardano Preprod</div>
          <button className="icon-button" onClick={() => {
            void refresh(true);
            if (needReports) void refreshReports();
          }} aria-label="Refresh Preprod data" title="Refresh Preprod data" disabled={loading}><RotateCw size={17} /></button>
          <div className="wallet-area">
            <button className="button primary" disabled={Boolean(pending)} aria-expanded={walletMenu} onClick={() => {
              setWallets(installedWallets());
              setWalletMenu(!walletMenu);
            }}><Wallet size={17} />{account ? abbreviated(account.address, 11) : "Connect wallet"}</button>
            {walletMenu && <section className="wallet-menu" aria-label="Wallet connection">
              <div className="wallet-menu-title"><strong>{account ? account.name : "Choose a wallet"}</strong>
                <button className="icon-button" aria-label="Close wallet menu" onClick={() => setWalletMenu(false)}><X size={16} /></button>
              </div>
              {account ? <button className="button neutral" onClick={disconnect}>Disconnect</button> :
                wallets.length ? wallets.map(([id, extension]) =>
                  <button key={id} className="button neutral" onClick={() => void connect(extension.name ?? id, extension)}>
                    {extension.name ?? id}<ArrowRight size={15} />
                  </button>) : <p>Install a CIP-30 wallet such as Lace or Eternl and select Preprod in the extension.</p>}
            </section>}
          </div>
        </div>} />
    </div>

    <main id="workspace-content" tabIndex={-1}>
      <div className="content">
        <div className={page === "Market" ? "page-title workspace-title workspace-market-title" : editorial ? "page-title workspace-title" : "page-title"}>
          <div>
            {editorial && <p className="workspace-eyebrow">{page === "Market" ? "Provider marketplace" : "Issuer dashboard"}</p>}
            <h1>{page === "Market" ? "Discover liquidity opportunities" : page}</h1><p>{subtitles[page]}</p>
          </div>
          {page === "Issuer desk" && market && <a className="button primary" href="#fund-campaign"><Plus size={17} aria-hidden />Create campaign</a>}
        </div>

        {markets.length > 0 && <div className="workspace-market-picker">
          <label htmlFor="preprod-market">Preprod market</label>
          <select id="preprod-market" value={marketId} disabled={transactionBusy} onChange={(event) => navigate(page, "", event.target.value)}>
            {markets.map(({ id, pair }) => <option key={id} value={id}>{pair}</option>)}
          </select>
        </div>}

        {pending && <div className="callout" role="status"><Clock3 size={17} />{pending}</div>}
        {notice && <div className={notice.error ? "callout error" : "callout"} role={notice.error ? "alert" : "status"}>
          {!notice.error && <CircleCheck size={17} />}<span>{notice.text}</span>{notice.hash && <TxLink tx={notice.hash} />}
          <button className="icon-button" aria-label="Dismiss update" onClick={() => setNotice(undefined)}><X size={16} /></button>
        </div>}
        {loadError && <div className="callout error" role="alert"><span>Preprod could not be refreshed. {loadError}</span>
          <button className="button neutral" onClick={() => void refresh(true)}>Retry</button>
          {marketId !== defaultMarket && <button className="button neutral" onClick={() => navigate(page, "", defaultMarket)}>Open ADA / MIN</button>}
        </div>}
        {prepared && market && <ReviewPanel action={prepared.action} review={prepared.review}
          market={market} busy={Boolean(pending)} cancel={() => setPrepared(undefined)} confirm={() => void confirmPrepared()} />}
        {!market && loading && <section className="skeleton" aria-busy="true" aria-label="Loading Cardano Preprod" />}

        {page === "Market" && market && <>
          <section className="pool-bar workspace-card" aria-label="Supported pool">
            <div className="pool-symbol" aria-hidden><span>₳</span><span>{market.pool.pair.split(" / ")[1]}</span></div>
            <div><h2>{market.pool.pair}</h2><p>{market.pool.dex} <span className="separator">·</span> <span className="positive">Verified pool</span></p></div>
            <dl className="pool-stats">
              <div><dt>Open campaigns</dt><dd>{open.length}</dd></div>
              <div><dt>LP units locked</dt><dd>{format.format(poolUnits)}</dd></div>
              <div><dt>Positions</dt><dd>{market.positions.length}</dd></div>
            </dl>
            <OpenOutput refData={market.pool.ref} />
          </section>
          <section className="surface acquire-panel workspace-card" aria-labelledby="acquire-heading">
            <div className="section-title">
              <div><h2 id="acquire-heading" tabIndex={-1}>Get Minswap LP tokens</h2>
                <p>{lpBalance === undefined ? "Provide test ADA to the verified " + market.pool.pair + " pool." : format.format(BigInt(lpBalance)) + " eligible LP units in your wallet"}</p></div>
              <button type="button" className="button neutral" aria-expanded={showAcquisition}
                onClick={() => setShowAcquisition(!showAcquisition)}>{showAcquisition ? "Hide form" : "Add liquidity"}</button>
            </div>
            {showAcquisition && <form onSubmit={event => {
              event.preventDefault();
              if (acquisitionAmount !== undefined && acquisitionAmount >= 1_000_000n) void transact("acquire", { amount: String(acquisitionAmount) });
            }}>
              <label>Test ADA to deposit<input inputMode="decimal" required value={acquireAmount}
                onChange={event => setAcquireAmount(event.target.value)} disabled={transactionBusy || orderPending} /></label>
              <div className="form-foot"><p>Minswap settles the order separately. Once LP tokens arrive, you can commit them to a campaign.</p>
                <button className="button primary" disabled={transactionBusy || orderPending || acquisitionAmount === undefined || acquisitionAmount < 1_000_000n}>
                  Review LP order <ArrowRight size={16} />
                </button>
              </div>
            </form>}
            {orderRef && <div className="order-status" role="status">
              <p>{orderError || orderText[order?.status ?? "submitted"]} {order?.units && format.format(BigInt(order.units)) + " LP units."}</p>
              <div className="verified-links"><TxLink tx={orderRef.txHash}>View order</TxLink>
                {order?.tx && <TxLink tx={order.tx}>View settlement</TxLink>}
                {orderPending && <a className="explorer-link" href="https://testnet-preprod.minswap.org/orders" target="_blank" rel="noreferrer">Manage on Minswap <ArrowUpRight size={14} /></a>}
              </div>
            </div>}
          </section>
          <Marketplace market={market} open={open} selected={selected} busy={transactionBusy}
            create={() => navigate("Issuer desk")}
            select={(campaign) => {
              setSelected(campaign.id);
              setUnits(campaign.minimum);
            }}
            commitment={active && <CommitPanel key={active.id} campaign={active} market={market} units={units ?? active.minimum}
              setUnits={setUnits} balance={lpBalance}
              acquire={() => {
                setSelected(undefined);
                setShowAcquisition(true);
                document.getElementById("acquire-heading")?.focus();
              }}
              busy={transactionBusy} close={() => setSelected(undefined)}
              submit={() => void transact("commit", { id: active.id, units: units ?? active.minimum })} />} />
          <section className="verified workspace-card">
            <div><h2>Verify DEPOT on-chain</h2><p>Campaign budgets and LP positions are held by the same Preprod validator.</p></div>
            <div className="verified-links">
              <a href={explorer + "/address/" + market.addresses.script} target="_blank" rel="noreferrer" className="explorer-link">Script address <ArrowUpRight size={14} /></a>
              {market.addresses.reference ? <OpenOutput refData={market.addresses.reference} /> : <span>Reference publication pending</span>}
            </div>
          </section>
        </>}

        {page === "Issuer desk" && market && <>
          <IssuerDashboard market={market} addresses={account?.addresses} reporting={reporting}
            reportError={reportError} busy={transactionBusy} retry={() => void refreshReports()}
            reports={(id) => navigate("Campaign reports", id)} refund={(id) => void transact("refund", { id })} />
          <form id="fund-campaign" onSubmit={fund} className="surface fund-form workspace-card">
            <div className="section-title"><div><h2>Fund a campaign</h2><p>LP eligibility is fixed to the verified {market.pool.pair} pool.</p></div></div>
            <div className="fields">
              <label>Reward asset<select name="rewardUnit"><option value="lovelace">ADA</option><option value={market.rewards.USDC}>tUSDC</option></select></label>
              <label>Gross reward budget<input name="budget" placeholder="300" type="text" inputMode="decimal" required /></label>
              <label>LP capacity<input name="capacity" placeholder="1000000" type="number" min="1" step="1" required /></label>
              <label>Minimum LP per commitment<input name="minimum" placeholder="50000" type="number" min="1" step="1" required /></label>
              <label>Enrollment window (minutes)<input name="enrollment" type="number" min="2" defaultValue="20" step="1" required /></label>
              <label>Commitment duration (minutes)<input name="duration" type="number" min="1" defaultValue="15" step="1" required /></label>
            </div>
            <div className="form-foot"><p>Rewards are reserved at the published rate. The issuer recovers the remaining budget and the {reward(market.terms.deposit, "lovelace", market)} deposit when enrollment closes.</p>
              <button className="button primary" disabled={transactionBusy} type="submit">Review funding <ArrowRight size={16} /></button></div>
          </form>
        </>}

        {page === "Positions" && market && (owned.length ? <div className="table-wrap"><table>
          <thead><tr><th>Position</th><th>Locked units</th><th>Claimable</th><th>Maturity</th><th><span className="sr">Action</span></th></tr></thead>
          <tbody>{owned.map((position) => <PositionRow key={position.id} position={position} market={market}
            busy={transactionBusy} transact={(action) => void transact(action, { id: position.id })} />)}</tbody>
        </table></div> : <div className="empty"><Layers3 size={23} /><div><h3>{account ? "No active positions" : "Connect to see your positions"}</h3>
          <p>{account ? "Choose a funded campaign and lock an eligible LP position." : "Your commitments are indexed by the wallet that owns them."}</p></div>
          <button className="button text" onClick={() => navigate("Market")}>See campaigns <ArrowRight size={16} /></button>
        </div>)}

        {(page === "Campaign reports" || page === "Activity") && reportError &&
          <div className="callout error" role="alert"><span>{reportError}</span>
            <button className="button neutral" onClick={() => void refreshReports()}>Retry</button></div>}
        {page === "Campaign reports" && (reporting
          ? <Reports reporting={reporting} selected={reportId} select={id => navigate("Campaign reports", id)} />
          : !reportError && <p role="status">Loading campaign history…</p>)}

        {page === "Activity" && (history.length ? <div className="table-wrap"><table>
          <thead><tr><th>Action</th><th>Transaction</th><th>Campaign</th><th>Status</th></tr></thead>
          <tbody>{history.map(({ tx, label, confirmed, campaignId }) => <tr key={tx}><td>{label}</td><td><TxLink tx={tx} /></td>
            <td>{campaignId ? <button className="button text mono" onClick={() => navigate("Campaign reports", campaignId)}>{abbreviated(campaignId)}</button> : "—"}</td>
            <td><span className="tag">{confirmed ? "On-chain" : "Submitted"}</span></td></tr>)}</tbody>
        </table></div> : !reportError && <p role="status">{reporting ? "No campaign transactions yet." : "Loading transaction history…"}</p>)}

      </div>
      <footer className="footer">{market ? <span>Preprod slot <span className="mono">{format.format(market.tip.slot)}</span></span> : <span>Cardano Preprod</span>}
        <a href="https://github.com/greyw0rks/depot#readme" target="_blank" rel="noreferrer">Project guide <ArrowUpRight size={13} aria-hidden /></a>
        <span>Greylabs · Cardano DevX Hackathon</span></footer>
    </main>
  </div>;
}

function CommitPanel({ campaign, market, units, setUnits, balance, acquire, busy, close, submit }: {
  campaign: CampaignView; market: MarketView; units: string; setUnits: (units: string) => void;
  balance?: string; acquire: () => void; busy: boolean; close: () => void; submit: () => void;
}) {
  const quantity = /^\d{1,20}$/.test(units) ? BigInt(units) : 0n;
  const gross = BigInt(campaign.budget) * quantity / BigInt(campaign.capacity);
  const fee = gross * BigInt(market.terms.feeBps) / 10_000n;
  const floor = BigInt(market.terms.receiptFloor);
  const adaFee = campaign.rewardUnit === "lovelace" ? fee : 0n;
  const maturityTopUp = fee > 0n && adaFee < floor ? floor - adaFee : 0n;
  const insufficient = balance !== undefined && quantity > BigInt(balance);
  const valid = !insufficient && quantity >= BigInt(campaign.minimum) && quantity <= BigInt(campaign.availableUnits) && gross > 0n;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <form id="commitment-terms" className="surface terms-form workspace-card" onSubmit={(event) => { event.preventDefault(); if (valid) submit(); }}>
    <div className="section-title"><div><h2 ref={heading} tabIndex={-1}>Commit to {market.pool.pair}</h2><p>Enrollment closes {dateLabel(campaign.closesAt)}.</p></div>
      <button type="button" className="icon-button" aria-label="Close commitment terms" onClick={close}><X size={16} /></button></div>
    <label>LP units<input inputMode="numeric" type="text" value={units} onChange={(event) => setUnits(event.target.value)} required /></label>
    {insufficient && <p>Your wallet has {format.format(BigInt(balance!))} eligible LP units. <button type="button" className="button text" onClick={acquire}>Get LP tokens</button></p>}
    <dl className="terms-summary"><div><dt>Lock period</dt><dd>{timeLabel(campaign.duration)}</dd></div><div><dt>Gross reward reserved</dt><dd>{reward(gross, campaign.rewardUnit, market)}</dd></div>
      <div><dt>Net reward at maturity</dt><dd>{reward(gross - fee, campaign.rewardUnit, market)}</dd></div>
      <div><dt>Protocol fee from reward</dt><dd>{reward(fee, campaign.rewardUnit, market)}</dd></div>
      <div><dt>ADA added to fee output if you only redeem</dt><dd>{reward(maturityTopUp, "lovelace", market)}</dd></div></dl>
    <div className="form-foot"><p>The position deposit returns at maturity. Partial claims can require extra ADA top-ups. Each settlement shows its exact costs before signing.</p>
      <button className="button primary" type="submit" disabled={busy || !valid}>Review commitment <ArrowRight size={16} /></button></div>
  </form>;
}

function PositionRow({ position, market, busy, transact }: {
  position: PositionView; market: MarketView; busy: boolean; transact: (action: "claim" | "redeem") => void;
}) {
  const duration = position.maturesAt - position.startsAt;
  const elapsed = Math.min(duration, Math.max(0, market.tip.time - position.startsAt));
  const vested = BigInt(position.gross) * BigInt(elapsed) / BigInt(duration);
  const claimed = BigInt(position.claimed);
  const feeBps = BigInt(market.terms.feeBps);
  const netDue = vested > claimed ? vested - claimed - (vested * feeBps / 10_000n - claimed * feeBps / 10_000n) : 0n;
  const mature = market.tip.time >= position.maturesAt;
  return <tr><td><strong>{market.pool.pair}</strong><small><OpenOutput refData={position.ref} /></small></td>
    <td>{format.format(BigInt(position.units))} LP</td><td>{reward(netDue, position.rewardUnit, market)}</td>
    <td>{dateLabel(position.maturesAt)}<small>{mature ? "Matured" : market.tip.time < position.startsAt ? "Reserved" : "Vesting"}</small></td>
    <td><button className="button neutral" disabled={busy || (!mature && vested <= claimed)}
      onClick={() => transact(mature ? "redeem" : "claim")}>{mature ? "Redeem" : "Claim"}</button></td></tr>;
}

function ReviewPanel({ action, review, market, busy, cancel, confirm }: {
  action: Action; review: TransactionReview; market: MarketView; busy: boolean; cancel: () => void; confirm: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const ada = (value: string | bigint) => reward(value, "lovelace", market);
  const settlement = review.settlement;
  const order = review.acquisition;
  return <section ref={panel} tabIndex={-1} className="surface review-panel" aria-labelledby="review-heading">
    <div className="section-title"><div><h2 id="review-heading">Review {actions[action].toLowerCase()}</h2>
      {review.expiresAt && <p>Sign by {dateLabel(review.expiresAt)}.</p>}</div>
      <button type="button" className="icon-button" aria-label="Cancel transaction review" onClick={cancel} disabled={busy}><X size={16} /></button>
    </div>
    <dl className="terms-summary">
      {order && <>
        <div><dt>Liquidity deposit</dt><dd>{ada(order.amount)}</dd></div>
        <div><dt>Estimated LP units</dt><dd>{format.format(BigInt(order.expected))}</dd></div>
        <div><dt>Minimum LP units</dt><dd>{format.format(BigInt(order.minimum))}</dd></div>
        <div><dt>Minswap batcher fee</dt><dd>{ada(order.batcherFee)}</dd></div>
        <div><dt>Order ADA deposit</dt><dd>{ada(order.deposit)}</dd></div>
        <div><dt>Wallet ADA needed</dt><dd>{ada(BigInt(order.amount) + BigInt(order.batcherFee) + BigInt(order.deposit) + BigInt(review.networkFee))}</dd></div>
      </>}
      {settlement && <>
        <div><dt>Net reward</dt><dd>{reward(BigInt(settlement.gross) - BigInt(settlement.protocolFee), settlement.rewardUnit, market)}</dd></div>
        <div><dt>Protocol fee from reward</dt><dd>{reward(settlement.protocolFee, settlement.rewardUnit, market)}</dd></div>
        <div><dt>ADA added to fee output</dt><dd>{ada(settlement.feeTopUp)}</dd></div>
        <div><dt>ADA added to your payout</dt><dd>{ada(settlement.providerTopUp)}</dd></div>
        {BigInt(settlement.depositReturned) > 0n && <div><dt>Position deposit returned</dt><dd>{ada(settlement.depositReturned)}</dd></div>}
        <div><dt>ADA paid from your wallet</dt><dd>{ada(BigInt(settlement.feeTopUp) + BigInt(settlement.providerTopUp) + BigInt(review.networkFee))}</dd></div>
      </>}
      {action === "commit" && <div><dt>Refundable position deposit</dt><dd>{ada(market.terms.deposit)}</dd></div>}
      {action === "fund" && <div><dt>Refundable campaign deposit</dt><dd>{ada(market.terms.deposit)}</dd></div>}
      <div><dt>Network fee</dt><dd>{ada(review.networkFee)}</dd></div>
    </dl>
    <div className="form-foot">
      {order ? <p>The minimum applies a 5% slippage tolerance. Minswap can return the order if the minimum cannot be met.</p>
        : settlement ? <p>Your payout includes any ADA added to it. The protocol fee is deducted from rewards.</p> : <span />}
      <button type="button" className="button primary" onClick={confirm} disabled={busy}>Sign in wallet <ArrowRight size={16} /></button>
    </div>
  </section>;
}

function Reports({ reporting, selected, select }: {
  reporting: ReportingView; selected: string; select: (id: string) => void;
}) {
  const report = reporting.campaigns.find(item => item.id === selected);
  if (!report && selected) return <div className="empty"><ClipboardList size={23} />
    <div><h3>Campaign report unavailable</h3><p>Check the campaign ID or return to all campaigns.</p></div>
    <button className="button neutral" onClick={() => select("")}>All campaigns</button></div>;
  if (!report) return reporting.campaigns.length ? <div className="table-wrap"><table>
    <thead><tr><th>Campaign</th><th>State</th><th>Providers</th><th>Reward budget</th><th>Gross rewards paid</th><th><span className="sr">Report</span></th></tr></thead>
    <tbody>{reporting.campaigns.map(item => <tr key={item.id}>
      <td className="mono">{abbreviated(item.id)}</td><td><span className="tag">{item.status}</span></td>
      <td>{item.providers}</td><td>{reward(item.budget, item.rewardUnit, reporting)}</td><td>{reward(item.grossPaid, item.rewardUnit, reporting)}</td>
      <td><button className="button neutral" onClick={() => select(item.id)}>Open report <ArrowRight size={16} /></button></td>
    </tr>)}</tbody>
  </table></div> : <p>No campaigns have been recorded on Preprod.</p>;
  return <CampaignReportPanel report={report} reporting={reporting} close={() => select("")} />;
}

function CampaignReportPanel({ report, reporting, close }: {
  report: CampaignReport; reporting: ReportingView; close: () => void;
}) {
  const delivered = BigInt(report.deliveredLpMillis);
  const days = delivered / 86_400_000n;
  const cost = delivered > 0n ? BigInt(report.grossPaid) * 86_400_000n * 1_000_000n / delivered : undefined;
  const money = (value: string | bigint) => reward(value, report.rewardUnit, reporting);
  const stats = [
    ["Reward budget", money(report.budget)], ["Allocated rewards", money(report.allocated)], ["Reserved and unpaid", money(report.reserved)],
    ["Gross rewards paid", money(report.grossPaid)], ["Protocol fees", money(report.protocolFee)],
    ["Unused budget", money(report.unallocated)], ["Refunded rewards", money(report.refunded)],
    ["LP capacity", format.format(BigInt(report.capacity))], ["LP units committed", format.format(BigInt(report.committedUnits))],
    ["LP units still locked", format.format(BigInt(report.lockedUnits))],
    ["Delivered LP unit-days", days === 0n && delivered > 0n ? "< 1" : format.format(days)],
    ["Paid per million LP unit-days", cost === undefined ? "—" : money(cost)],
  ];
  return <>
    <section className="surface report-panel">
      <div className="section-title"><div><h2>{reporting.pair} campaign <span className="tag">{report.status}</span></h2>
        <p><span className="mono">{abbreviated(report.id, 16)}</span> · {timeLabel(report.duration)} term · <TxLink tx={report.initialTx}>Funding transaction</TxLink></p></div>
        <button type="button" className="button neutral" onClick={close}>All campaigns</button>
      </div>
      <dl className="report-metrics">{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p>{report.providers} {report.providers === 1 ? "provider" : "providers"} · {report.activePositions} open · {report.redeemedPositions} redeemed · Indexed {dateLabel(reporting.asOf)}</p>
      <p>Cost uses gross rewards paid and elapsed contracted LP time. Market depth and price impact require separate market data.</p>
    </section>
    <div className="section-title"><h2>Campaign transactions</h2></div>
    <div className="table-wrap"><table>
      <thead><tr><th>Action</th><th>Time</th><th>Reward amount</th><th>Transaction</th></tr></thead>
      <tbody>{reporting.activity.filter(row => row.campaignId === report.id).map(row => <tr key={row.tx}>
        <td>{actions[row.action]}{row.positionId && <small className="mono">{abbreviated(row.positionId)}</small>}</td>
        <td>{dateLabel(row.time)}</td><td>{row.gross === undefined ? "—" : money(row.gross)}</td><td><TxLink tx={row.tx} /></td>
      </tr>)}</tbody>
    </table></div>
  </>;
}
