"use client";

import {
  ArrowRight, ArrowUpRight, CircleCheck, Clock3,
  Plus, RotateCw, Wallet, X, ClipboardList,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { abbreviated, dateLabel, format, reward, timeLabel } from "./display";
import { IssuerDashboard } from "./issuer";
import { Marketplace } from "./marketplace";
import { Portfolio } from "./portfolio";
import { ReviewPanel } from "./review";
import { SiteHeader } from "../site-header";
import { FinancialSummary } from "../financial-summary";
import { AmbientScene } from "../ambient-scene";
import { IssuerApplication } from "./issuer-application";
import { Overview } from "./overview";
import { DashboardHero, DashboardPoolPicker, DashboardRail } from "./dashboard";
import { workspaceViews, WorkspaceLauncher, type Page } from "./launcher";
import { ThemePicker, useWorkspaceTheme } from "./theme";
import { asAddress } from "../../lib/wallet-address";
import "./workspace.css";
import { defaultMarket, explorer, type MarketChoice, type CampaignView, type MarketView, type MarketHistories, type Ref, type CampaignReport, type LpOrderStatus, type ReportingView, type TransactionReview } from "../../lib/view";

type WalletApi = {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUtxos(): Promise<string[] | null>;
  signData?(address: string, payload: string): Promise<{ signature: string; key: string }>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
};
type Extension = { name?: string; enable(): Promise<WalletApi> };
type Account = { name: string; api: WalletApi; address: string; addresses: Set<string> };
type Action = "fund" | "commit" | "claim" | "redeem" | "refund" | "acquire";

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
  const [theme, changeTheme] = useWorkspaceTheme();
  const [page, setPage] = useState<Page>("Overview");
  const [marketId, setMarketId] = useState(defaultMarket);
  const currentMarket = useRef(defaultMarket);
  const [markets, setMarkets] = useState<MarketChoice[]>([]);
  const [market, setMarket] = useState<MarketView>();
  const [catalog, setCatalog] = useState<MarketView[]>();
  const [catalogError, setCatalogError] = useState(false);
  const [histories, setHistories] = useState<MarketHistories>();
  const [lpHoldings, setLpHoldings] = useState<Record<string, string>>();
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<Account>();
  const [issuerAccess, setIssuerAccess] = useState<{
    address: string; status: "approved" | "unverified" | "unavailable" | "suspended";
  }>();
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

  const refreshCatalog = useCallback(async () => {
    try {
      setCatalog(await request<MarketView[]>("/api/market?all=true"));
      setCatalogError(false);
    } catch {
      setCatalogError(true);
    }
  }, []);

  useEffect(() => {
    if (page !== "Overview" && page !== "Market" && page !== "Positions" && page !== "Issuer desk") return;
    void refreshCatalog();
    const timer = window.setInterval(() => { void refreshCatalog(); }, 35_000);
    return () => window.clearInterval(timer);
  }, [page, refreshCatalog]);

  const refreshHistories = useCallback(async () => {
    try {
      setHistories(await request<MarketHistories>("/api/reports?all=true"));
    } catch {
      setHistories({ reports: [], unavailable: ["History"] });
    }
  }, []);

  useEffect(() => {
    if (page !== "Positions" || !account) return;
    void refreshHistories();
    const timer = window.setInterval(() => { void refreshHistories(); }, 35_000);
    return () => window.clearInterval(timer);
  }, [page, account, refreshHistories]);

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
        setPage(view === "issuer" ? "Issuer desk" : view === "positions" ? "Positions" : view === "reports" ? "Campaign reports" : view === "activity" ? "Activity" : view === "markets" || opportunity ? "Market" : "Overview");
      }
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [selectMarket]);

  const needReports = page === "Overview" || page === "Campaign reports" || page === "Activity" || (page === "Issuer desk" && Boolean(account));
  useEffect(() => {
    if (!needReports) return;
    void refreshReports();
    const timer = window.setInterval(() => { void refreshReports(); }, 35_000);
    return () => window.clearInterval(timer);
  }, [needReports, refreshReports]);

  useEffect(() => {
    if (!account || (page !== "Market" && page !== "Positions") || !market) return;
    let ignore = false;
    async function readBalance(wallet: Account) {
      try {
        const result = await request<{ units: string; byMarket: Record<string, string> }>("/api/transactions", { action: "balance", market: marketId, wallet: await walletInput(wallet) });
        if (!ignore) {
          setLpBalance(result.units);
          setLpHoldings(result.byMarket);
        }
      } catch {
        if (!ignore) {
          setLpBalance(undefined);
          setLpHoldings(undefined);
        }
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

  function navigate(next: Page, id = "", nextMarket = marketId, opportunity?: string) {
    selectMarket(nextMarket);
    setPage(next);
    setSelected(opportunity);
    setUnits(undefined);
    setPrepared(undefined);
    const url = new URL(window.location.href);
    url.hash = "";
    if (opportunity) url.searchParams.set("opportunity", opportunity);
    else url.searchParams.delete("opportunity");
    if (id) url.searchParams.set("campaign", id);
    else url.searchParams.delete("campaign");
    if (nextMarket === defaultMarket) url.searchParams.delete("market");
    else url.searchParams.set("market", nextMarket);
    const view = next === "Market" && !opportunity ? "markets" : next === "Issuer desk" ? "issuer" : next === "Positions" ? "positions" :
      next === "Campaign reports" && !id ? "reports" : next === "Activity" ? "activity" : "";
    if (view) url.searchParams.set("view", view);
    else url.searchParams.delete("view");
    setReportId(id);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  }

  function disconnect() {
    setAccount(undefined);
    setLpHoldings(undefined);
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

  async function transact(action: Action, args: object, targetMarket = marketId) {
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
        action, ...args, market: targetMarket, wallet: await walletInput(account),
      });
      if (review.expiresAt && Date.now() >= review.expiresAt) throw new Error("The chain tip moved. Review the transaction again.");
      if (currentMarket.current === targetMarket) setPrepared({ action, address: account.address, marketId: targetMarket, review });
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
      void refreshCatalog();
      if (page === "Positions") void refreshHistories();
      if (needReports) void refreshReports();
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally {
      setPending("");
    }
  }

  const open = market?.campaigns.filter((campaign) => campaign.closesAt > market.tip.time &&
    BigInt(campaign.availableUnits) >= BigInt(campaign.minimum)) ?? [];
  const discoveryMarkets = new Map((catalog ?? []).map(entry => [entry.pool.id, entry]));
  if (market) discoveryMarkets.set(market.pool.id, market);
  const availableMarkets = [...discoveryMarkets.values()];
  const poolUnits = market?.positions.reduce((total, position) => total + BigInt(position.units), 0n) ?? 0n;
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
    if (!market || !canFund) return;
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

  const issuerAddress = account?.address;
  useEffect(() => {
    if (!issuerAddress || page !== "Issuer desk") return;
    let current = true;
    const refreshAccess = async () => {
      const result = await request<{ status: NonNullable<typeof issuerAccess>["status"] }>(
        "/api/issuer?address=" + encodeURIComponent(issuerAddress),
      ).catch(() => ({ status: "unavailable" as const }));
      if (current) setIssuerAccess({ address: issuerAddress, status: result.status });
    };
    void refreshAccess();
    const timer = window.setInterval(() => void refreshAccess(), 30_000);
    return () => { current = false; window.clearInterval(timer); };
  }, [issuerAddress, page]);

  const access = issuerAccess?.address === issuerAddress ? issuerAccess?.status : undefined;
  const canFund = access === "approved";
  const dashboard = page === "Overview" || page === "Market" || page === "Positions" || page === "Issuer desk";
  const motion = theme !== "terminal";
  const poolPicker = <DashboardPoolPicker choices={markets} marketId={marketId} disabled={transactionBusy}
    choose={id => navigate(page, "", id)} />;
  const businessAction = canFund
    ? <a className="overview-commit button primary" href="#fund-campaign"><Plus size={17} aria-hidden />Create campaign</a>
    : account
      ? <a className="overview-commit button primary" href="#issuer-application" onClick={() => {
        document.querySelector<HTMLDetailsElement>("#issuer-application")?.setAttribute("open", "");
      }}>Become an Issuer</a>
      : <button type="button" className="overview-commit button primary" onClick={() => {
        setWallets(installedWallets());
        setWalletMenu(true);
        document.querySelector(".wallet-area button")?.scrollIntoView({ block: "nearest" });
      }}>Become an Issuer</button>;
  function openAcquisition() {
    setShowAcquisition(true);
    document.getElementById("acquire-heading")?.focus();
  }

  return <div className="shell editorial-workspace chromatic" data-theme={theme} data-view={dashboard ? "overview" : undefined}>
    <a href="#workspace-content" className="workspace-skip">Skip to content</a>
    <div className="workspace-header-bar">
      <SiteHeader className="workspace-header" label="DEPOT workspace"
        navigation={workspaceViews.map(({ page: name, label }) => <button key={name} type="button" disabled={Boolean(pending)}
          aria-current={page === name ? "page" : undefined} onClick={() => navigate(name)}>{label}</button>)}
        actions={<div className="top-actions">
          <ThemePicker theme={theme} change={changeTheme} />
          <WorkspaceLauncher disabled={Boolean(pending)} navigate={navigate} terminal={() => changeTheme("terminal")} />
          <button className="icon-button" onClick={() => {
            void refresh(true);
            if (page === "Overview" || page === "Market" || page === "Positions" || page === "Issuer desk") void refreshCatalog();
            if (page === "Positions") void refreshHistories();
            if (needReports) void refreshReports();
          }} aria-label="Refresh Preprod data" title="Refresh Preprod data" disabled={loading}><RotateCw size={17} /></button>
          <div className="wallet-area">
            <button className="button primary" disabled={Boolean(pending)} aria-expanded={walletMenu} onClick={() => {
              setWallets(installedWallets());
              setWalletMenu(!walletMenu);
            }}><Wallet size={17} /><span className="wallet-label">{account ? abbreviated(account.address, 11) : "Connect wallet"}</span></button>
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
        {!dashboard && <div className="page-title workspace-title motion-stage">
          {theme !== "terminal" && <AmbientScene className="workspace-wave" />}
          <div className="motion-enter" key={page}>
            <h1>{workspaceViews.find(view => view.page === page)?.label}</h1><p>{page === "Activity" ? "Follow submitted transactions and verify them on Cardano." : "Review campaign commitments and settlement history."}</p>
          </div>
        </div>}

        {!dashboard && markets.length > 0 && <div className="workspace-market-picker overview-meta">{poolPicker}</div>}

        {pending && <div className="callout" role="status"><Clock3 size={17} />{pending}</div>}
        {notice && <div className={notice.error ? "callout error" : "callout"} role={notice.error ? "alert" : "status"}>
          {!notice.error && <CircleCheck size={17} />}<span>{notice.text}</span>{notice.hash && <TxLink tx={notice.hash} />}
          <button className="icon-button" aria-label="Dismiss update" onClick={() => setNotice(undefined)}><X size={16} /></button>
        </div>}
        {loadError && <div className="callout error" role="alert"><span>Preprod could not be refreshed. {loadError}</span>
          <button className="button neutral" onClick={() => void refresh(true)}>Retry</button>
          {marketId !== defaultMarket && <button className="button neutral" onClick={() => navigate(page, "", defaultMarket)}>Open ADA / MIN</button>}
        </div>}
        {prepared && market && <ReviewPanel action={prepared.action} title={actions[prepared.action]} review={prepared.review}
          market={market} busy={Boolean(pending)} cancel={() => setPrepared(undefined)} confirm={() => void confirmPrepared()} />}
        {!market && loading && page !== "Overview" && <section className="skeleton" aria-busy="true" aria-label="Loading Cardano Preprod" />}

        {page === "Overview" && <Overview market={market} catalog={availableMarkets} choices={markets} marketId={marketId}
          reporting={reporting} reportError={Boolean(reportError)} catalogIncomplete={!catalog && !catalogError}
          motion={theme !== "terminal"} busy={transactionBusy} choose={id => navigate("Overview", "", id)}
          browse={() => navigate("Market")} portfolio={() => navigate("Positions")} activity={() => navigate("Activity")}
          reports={() => navigate("Campaign reports")} select={(target, campaign) => navigate("Market", "", target.pool.id, campaign.id)} />}

        {page === "Market" && <>
          <DashboardHero title="Markets" motion={motion} metrics={[
            ["Committed liquidity", market ? format.format(poolUnits) + " LP" : "—"],
            ["Open campaigns in this pool", market ? format.format(open.length) : "—"],
            ["Unredeemed positions", market ? format.format(market.positions.length) : "—"],
          ]} meta={poolPicker} action={<button type="button" className="overview-commit button primary"
            disabled={!market || transactionBusy} onClick={openAcquisition}>Get LP tokens <ArrowRight size={15} aria-hidden /></button>} />
          <div className="overview-panels">
            <section className="overview-work" aria-label="Campaign marketplace">
              <div className="folder-nav overview-tabs"><h2 className="dashboard-panel-heading">Campaigns</h2></div>
              <div className="overview-panel market-dashboard-panel">
                <Marketplace markets={availableMarkets} selected={selected} busy={transactionBusy}
                  loading={!catalog && !catalogError} unavailable={catalogError || Boolean(catalog && availableMarkets.length < markets.length)}
                  create={() => navigate("Issuer desk")}
                  select={(target, campaign) => navigate("Market", "", target.pool.id, campaign.id)}
                  commitment={active && market && <CommitPanel key={active.id} campaign={active} market={market} units={units ?? active.minimum}
                    setUnits={setUnits} balance={lpBalance}
                    acquire={() => { setSelected(undefined); openAcquisition(); }}
                    busy={transactionBusy} close={() => setSelected(undefined)}
                    submit={() => void transact("commit", { id: active.id, units: units ?? active.minimum })} />} />
              </div>
            </section>
            <DashboardRail title="Pool tools">
              {market ? <>
                <div className="overview-rail-item">
                  <div className="overview-activity-heading"><span className="pool-symbol" aria-hidden><span>₳</span><span>{market.pool.pair.split(" / ")[1]}</span></span>
                    <div><h3>{market.pool.pair}</h3><p>{market.pool.dex}</p></div></div>
                  <OpenOutput refData={market.pool.ref} />
                </div>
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
                <section className="verified workspace-card">
                  <div><h2>Verify DEPOT on-chain</h2><p>Inspect the original market deployment and its reference output.</p></div>
                  <div className="verified-links">
                    <a href={explorer + "/address/" + market.addresses.script} target="_blank" rel="noreferrer" className="explorer-link">Script address <ArrowUpRight size={14} /></a>
                    {market.addresses.reference ? <OpenOutput refData={market.addresses.reference} /> : <span>Reference publication pending</span>}
                  </div>
                </section>
              </> : <p className="overview-empty">Pool tools appear when the market snapshot loads.</p>}
            </DashboardRail>
          </div>
        </>}

        {page === "Issuer desk" && market && <>
          <IssuerDashboard market={market} markets={availableMarkets} addresses={account?.addresses} reporting={reporting}
            motion={motion} meta={poolPicker} action={businessAction} reportError={reportError} busy={transactionBusy} retry={() => void refreshReports()}
            reports={(id) => navigate("Campaign reports", id)} refund={(id) => void transact("refund", { id })} />
          {account && !canFund && <>
            <p role="status">{access === "suspended" ? "New campaign funding is suspended." :
              access === "unavailable" ? "New campaign funding is paused until the issuer registry is available." :
              access === "unverified" ? "Issuer approval is required to fund a campaign." : "Checking issuer authorization…"}</p>
            <IssuerApplication address={account.address} addressHex={async () => {
              const addressHex = await account.api.getChangeAddress();
              if (asAddress(addressHex) !== account.address) throw new Error("Reconnect the original treasury wallet.");
              return addressHex;
            }} signData={account.api.signData?.bind(account.api)} />
          </>}
          {canFund && <form id="fund-campaign" onSubmit={fund} className="surface fund-form workspace-card">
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
          </form>}
        </>}

        {page === "Positions" && <Portfolio markets={availableMarkets} histories={histories} balances={lpHoldings}
          addresses={account?.addresses} motion={motion} busy={transactionBusy} browse={() => navigate("Market")}
          incompleteMarkets={!catalog || catalogError || availableMarkets.length < markets.length}
          transact={(action, id, target) => {
            if (target !== marketId) navigate("Positions", "", target);
            void transact(action, { id }, target);
          }} />}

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
      <FinancialSummary label="Campaign reward breakdown" metrics={[
        ["Reward budget", money(report.budget), "Original campaign funding"],
        ["Gross rewards paid", money(report.grossPaid), "Includes protocol fees"],
        ["Reserved and unpaid", money(report.reserved), "Outstanding rewards"],
        ["Refunded rewards", money(report.refunded), "Returned to the issuer"],
      ]} />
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
