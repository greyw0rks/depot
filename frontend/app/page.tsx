"use client";

import { bech32 } from "@scure/base";
import {
  ArrowRight, ArrowUpRight, Boxes, CircleCheck, Clock3, History, Landmark, Layers3,
  Plus, RotateCw, Wallet, X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { explorer, type CampaignView, type MarketView, type PositionView, type Ref } from "../lib/view";

type WalletApi = {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUtxos(): Promise<string[] | null>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
};
type Extension = { name?: string; enable(): Promise<WalletApi> };
type Account = { name: string; api: WalletApi; address: string; addresses: Set<string> };
type Page = "Market" | "Positions" | "Issuer desk" | "Activity";
type Action = "fund" | "commit" | "claim" | "redeem" | "refund";

const nav = [
  { name: "Market", icon: Boxes },
  { name: "Positions", icon: Layers3 },
  { name: "Issuer desk", icon: Landmark },
  { name: "Activity", icon: History },
] as const;
const subtitles: Record<Page, string> = {
  Market: "Find funded campaigns for the ADA / MIN pool.",
  Positions: "Track your locked LP units, vested rewards, and maturity dates.",
  "Issuer desk": "Set a budget and buy a defined number of LP unit-days.",
  Activity: "Follow submitted transactions and verify them on Cardano.",
};
const actions: Record<Action, string> = {
  fund: "Fund campaign", commit: "Commit LP units", claim: "Claim vested rewards",
  redeem: "Redeem LP and rewards", refund: "Refund unused rewards",
};
const format = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function abbreviated(value: string, length = 9) {
  return value.slice(0, length) + "…" + value.slice(-5);
}
function dateLabel(time: number) {
  return date.format(time) + " UTC";
}
function timeLabel(ms: number) {
  const minutes = ms / 60_000;
  if (minutes < 1) return format.format(ms / 1000) + " sec";
  if (minutes < 60) return format.format(minutes) + " min";
  if (minutes < 1440) return new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(minutes / 60) + " hr";
  return new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(minutes / 1440) + " days";
}
function reward(amount: string | bigint, unit: string, market: MarketView) {
  const n = BigInt(amount);
  const label = unit === "lovelace" ? "ADA" : unit === market.rewards.USDC ? "tUSDC" : "";
  if (!label) return format.format(n) + " units";
  const fraction = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return format.format(n / 1_000_000n) + (fraction ? "." + fraction : "") + " " + label;
}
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
  const [market, setMarket] = useState<MarketView>();
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<Account>();
  const [walletMenu, setWalletMenu] = useState(false);
  const [wallets, setWallets] = useState<[string, Extension][]>([]);
  const [selected, setSelected] = useState<string>();
  const [units, setUnits] = useState("");
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState<{ text: string; error?: boolean; hash?: string }>();
  const [sent, setSent] = useState<{ tx: string; label: string }[]>([]);
  const refresh = useCallback(async (manual = false) => {
    if (manual) setLoading(true);
    try {
      setMarket(await request<MarketView>("/api/market"));
      setLoadError("");
    } catch (error) {
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 35_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  function navigate(next: Page) {
    setPage(next);
    setSelected(undefined);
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
      setPending("Checking Preprod inputs…");
      const [changeAddress, networkId, utxos] = await Promise.all([
        account.api.getChangeAddress(), account.api.getNetworkId(), account.api.getUtxos(),
      ]);
      const { tx } = await request<{ tx: string }>("/api/transactions", {
        action, ...args, wallet: { changeAddress, networkId, utxos },
      });
      setPending("Review the transaction in your wallet…");
      const witnesses = await account.api.signTx(tx, false);
      setPending("Submitting to Preprod…");
      const { txHash } = await request<{ txHash: string }>("/api/transactions", { action: "submit", tx, witnesses });
      setSent((items) => [{ tx: txHash, label: actions[action] }, ...items]);
      setNotice({ text: "Submitted. The update will appear after Preprod indexes the transaction.", hash: txHash });
      setSelected(undefined);
      await refresh();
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
  const issued = market?.campaigns.filter((campaign) => account?.addresses.has(campaign.issuer)) ?? [];
  const active = open.find((campaign) => campaign.id === selected);
  const history = [...sent, ...(market?.history ?? []).filter((tx) => !sent.some((entry) => entry.tx === tx))
    .map((tx) => ({ tx, label: "DEPOT on-chain transaction" }))];

  function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!market) return;
    const fields = new FormData(event.currentTarget);
    const budget = String(fields.get("budget"));
    if (!/^\d+(?:\.\d{1,6})?$/.test(budget)) {
      setNotice({ text: "Enter the reward budget with up to six decimal places.", error: true });
      return;
    }
    const [whole, decimal = ""] = budget.split(".");
    void transact("fund", {
      rewardUnit: fields.get("rewardUnit"),
      budget: String(BigInt(whole) * 1_000_000n + BigInt(decimal.padEnd(6, "0"))),
      capacity: fields.get("capacity"), minimum: fields.get("minimum"),
      closesAt: market.tip.time + Number(fields.get("enrollment")) * 60_000,
      duration: Number(fields.get("duration")) * 60_000,
    });
  }

  return <div className="shell">
    <aside className="sidebar">
      <a href="/" className="brand" aria-label="DEPOT home"><span className="mark" aria-hidden><i /><i /><i /></span>DEPOT</a>
      <nav aria-label="DEPOT workspace">
        {nav.map(({ name, icon: Icon }) => <button key={name} className={page === name ? "nav active" : "nav"}
          aria-current={page === name ? "page" : undefined} onClick={() => navigate(name)}>
          <Icon size={17} /><span>{name}</span>
        </button>)}
      </nav>
      <div className="side-foot">
        <a href="https://github.com/greyw0rks/depot#readme" target="_blank" rel="noreferrer">Project guide <ArrowUpRight size={13} /></a>
      </div>
    </aside>

    <main>
      <header className="topbar">
        <div className="top-label environment"><i /> Cardano Preprod</div>
        <div className="top-actions">
          <button className="icon-button" onClick={() => void refresh(true)} aria-label="Refresh Preprod data" title="Refresh Preprod data" disabled={loading}><RotateCw size={17} /></button>
          <div className="wallet-area">
            <button className="button neutral" aria-expanded={walletMenu} onClick={() => {
              setWallets(installedWallets());
              setWalletMenu(!walletMenu);
            }}><Wallet size={17} />{account ? abbreviated(account.address, 11) : "Connect wallet"}</button>
            {walletMenu && <section className="wallet-menu" aria-label="Wallet connection">
              <div className="wallet-menu-title"><strong>{account ? account.name : "Choose a wallet"}</strong>
                <button className="icon-button" aria-label="Close wallet menu" onClick={() => setWalletMenu(false)}><X size={16} /></button>
              </div>
              {account ? <button className="button neutral" onClick={() => { setAccount(undefined); setWalletMenu(false); }}>Disconnect</button> :
                wallets.length ? wallets.map(([id, extension]) =>
                  <button key={id} className="button neutral" onClick={() => void connect(extension.name ?? id, extension)}>
                    {extension.name ?? id}<ArrowRight size={15} />
                  </button>) : <p>Install a CIP-30 wallet such as Lace or Eternl and select Preprod in the extension.</p>}
            </section>}
          </div>
        </div>
      </header>
      <div className="content">
        <div className="page-title">
          <div><h1>{page === "Market" ? "Liquidity marketplace" : page}</h1><p>{subtitles[page]}</p></div>
          {page === "Market" && <button className="button primary" onClick={() => navigate("Issuer desk")}><Plus size={18} />Create campaign</button>}
        </div>

        {pending && <div className="callout" role="status"><Clock3 size={17} />{pending}</div>}
        {notice && <div className={notice.error ? "callout error" : "callout"} role={notice.error ? "alert" : "status"}>
          {!notice.error && <CircleCheck size={17} />}<span>{notice.text}</span>{notice.hash && <TxLink tx={notice.hash} />}
          <button className="icon-button" aria-label="Dismiss update" onClick={() => setNotice(undefined)}><X size={16} /></button>
        </div>}
        {loadError && <div className="callout error" role="alert"><span>Preprod could not be refreshed. {loadError}</span>
          <button className="button neutral" onClick={() => void refresh(true)}>Retry</button>
        </div>}
        {!market && loading && <section className="skeleton" aria-busy="true" aria-label="Loading Cardano Preprod" />}

        {page === "Market" && market && <>
          <section className="pool-bar" aria-label="Supported pool">
            <div className="pool-symbol" aria-hidden><span>₳</span><span>MIN</span></div>
            <div><h2>{market.pool.pair}</h2><p>{market.pool.dex} <span className="separator">·</span> <span className="positive">Verified pool</span></p></div>
            <dl className="pool-stats">
              <div><dt>Open campaigns</dt><dd>{open.length}</dd></div>
              <div><dt>LP units locked</dt><dd>{format.format(poolUnits)}</dd></div>
              <div><dt>Positions</dt><dd>{market.positions.length}</dd></div>
            </dl>
            <OpenOutput refData={market.pool.ref} />
          </section>
          <div className="section-title"><h2>Funded campaigns</h2></div>
          {open.length === 0 ? <div className="empty">
            <Boxes size={23} aria-hidden /><div><h3>No campaigns are open</h3><p>Fund a reward budget for this pool to start accepting LP commitments.</p></div>
            <button className="button text" onClick={() => navigate("Issuer desk")}>Create the first campaign <ArrowRight size={17} /></button>
          </div> : <div className="table-wrap"><table>
            <thead><tr><th>Campaign</th><th>Reward remaining</th><th>LP capacity left</th><th>Lock period</th><th><span className="sr">Action</span></th></tr></thead>
            <tbody>{open.map((campaign) => <tr key={campaign.id}>
              <td><strong>{market.pool.pair}</strong><small className="mono">{abbreviated(campaign.id)}</small></td>
              <td>{reward(campaign.availableReward, campaign.rewardUnit, market)}</td>
              <td>{format.format(BigInt(campaign.availableUnits))} LP</td><td>{timeLabel(campaign.duration)}</td>
              <td><button className="button neutral" onClick={() => { setSelected(campaign.id); setUnits(campaign.minimum); }}>View terms <ArrowRight size={15} /></button></td>
            </tr>)}</tbody>
          </table></div>}
          {active && <CommitPanel campaign={active} market={market} units={units} setUnits={setUnits} busy={Boolean(pending)}
            close={() => setSelected(undefined)} submit={() => void transact("commit", { id: active.id, units })} />}
          <section className="verified">
            <div><h2>Verify DEPOT on-chain</h2><p>Campaign budgets and LP positions are held by the same Preprod validator.</p></div>
            <div className="verified-links">
              <a href={explorer + "/address/" + market.addresses.script} target="_blank" rel="noreferrer" className="explorer-link">Script address <ArrowUpRight size={14} /></a>
              {market.addresses.reference ? <OpenOutput refData={market.addresses.reference} /> : <span>Reference publication pending</span>}
            </div>
          </section>
        </>}

        {page === "Issuer desk" && market && <>
          <form onSubmit={fund} className="surface fund-form">
            <div className="section-title"><div><h2>Fund a campaign</h2><p>LP eligibility is fixed to the verified {market.pool.pair} pool.</p></div></div>
            <div className="fields">
              <label>Reward asset<select name="rewardUnit"><option value="lovelace">ADA</option><option value={market.rewards.USDC}>tUSDC</option></select></label>
              <label>Gross reward budget<input name="budget" placeholder="300" type="text" inputMode="decimal" required /></label>
              <label>LP capacity<input name="capacity" placeholder="1000000" type="number" min="1" step="1" required /></label>
              <label>Minimum LP per commitment<input name="minimum" placeholder="50000" type="number" min="1" step="1" required /></label>
              <label>Enrollment window (minutes)<input name="enrollment" type="number" min="2" defaultValue="20" step="1" required /></label>
              <label>Commitment duration (minutes)<input name="duration" type="number" min="1" defaultValue="15" step="1" required /></label>
            </div>
            <div className="form-foot"><p>Rewards are reserved at the published rate. The issuer recovers the remaining budget and the 4 ADA deposit when enrollment closes.</p>
              <button className="button primary" disabled={Boolean(pending)} type="submit">Review funding <ArrowRight size={16} /></button></div>
          </form>
          <div className="section-title"><h2>Your campaigns</h2></div>
          {issued.length ? <div className="table-wrap"><table><thead><tr><th>Campaign</th><th>Unused rewards</th><th>Enrollment closes</th><th><span className="sr">Action</span></th></tr></thead>
            <tbody>{issued.map((campaign) => <tr key={campaign.id}>
              <td><OpenOutput refData={campaign.ref} /></td><td>{reward(campaign.availableReward, campaign.rewardUnit, market)}</td>
              <td>{dateLabel(campaign.closesAt)}</td>
              <td><button className="button neutral" disabled={Boolean(pending) || market.tip.time < campaign.closesAt}
                onClick={() => void transact("refund", { id: campaign.id })}>Refund</button></td>
            </tr>)}</tbody></table></div> : <div className="empty"><Landmark size={23} /><div><h3>{account ? "No funded campaigns from this wallet" : "Connect to see your campaigns"}</h3><p>Campaigns created by the connected wallet appear here.</p></div></div>}
        </>}

        {page === "Positions" && market && (owned.length ? <div className="table-wrap"><table>
          <thead><tr><th>Position</th><th>Locked units</th><th>Claimable</th><th>Maturity</th><th><span className="sr">Action</span></th></tr></thead>
          <tbody>{owned.map((position) => <PositionRow key={position.id} position={position} market={market}
            busy={Boolean(pending)} transact={(action) => void transact(action, { id: position.id })} />)}</tbody>
        </table></div> : <div className="empty"><Layers3 size={23} /><div><h3>{account ? "No active positions" : "Connect to see your positions"}</h3>
          <p>{account ? "Choose a funded campaign and lock an eligible LP position." : "Your commitments are indexed by the wallet that owns them."}</p></div>
          <button className="button text" onClick={() => navigate("Market")}>See campaigns <ArrowRight size={16} /></button>
        </div>)}

        {page === "Activity" && (history.length ? <div className="table-wrap"><table>
          <thead><tr><th>Action</th><th>Transaction</th><th>Status</th></tr></thead>
          <tbody>{history.map(({ tx, label }) => <tr key={tx}><td>{label}</td><td><TxLink tx={tx} /></td>
            <td><span className="tag">{market?.history.includes(tx) ? "On-chain" : "Submitted"}</span></td></tr>)}</tbody>
        </table></div> : <div className="empty"><History size={23} /><div><h3>No transactions yet</h3><p>Fund a campaign or commit LP units to create a record on Preprod.</p></div></div>)}
      </div>
      <footer className="footer">{market ? <span>Preprod slot <span className="mono">{format.format(market.tip.slot)}</span></span> : <span>Cardano Preprod</span>}
        <span>Greylabs · Cardano DevX Hackathon</span></footer>
    </main>
  </div>;
}

function CommitPanel({ campaign, market, units, setUnits, busy, close, submit }: {
  campaign: CampaignView; market: MarketView; units: string; setUnits: (units: string) => void;
  busy: boolean; close: () => void; submit: () => void;
}) {
  const quantity = /^\d{1,20}$/.test(units) ? BigInt(units) : 0n;
  const gross = BigInt(campaign.budget) * quantity / BigInt(campaign.capacity);
  const valid = quantity >= BigInt(campaign.minimum) && quantity <= BigInt(campaign.availableUnits) && gross > 0n;
  return <form className="surface terms-form" onSubmit={(event) => { event.preventDefault(); if (valid) submit(); }}>
    <div className="section-title"><div><h2>Commit to {market.pool.pair}</h2><p>Enrollment closes {dateLabel(campaign.closesAt)}.</p></div>
      <button type="button" className="icon-button" aria-label="Close commitment terms" onClick={close}><X size={16} /></button></div>
    <label>LP units<input inputMode="numeric" type="text" value={units} onChange={(event) => setUnits(event.target.value)} required /></label>
    <dl className="terms-summary"><div><dt>Lock period</dt><dd>{timeLabel(campaign.duration)}</dd></div><div><dt>Gross reward reserved</dt><dd>{reward(gross, campaign.rewardUnit, market)}</dd></div>
      <div><dt>Net reward at maturity</dt><dd>{reward(gross - gross * 3n / 100n, campaign.rewardUnit, market)}</dd></div></dl>
    <div className="form-foot"><p>There is a 3% fee on rewards. You get your LP units and the 4 ADA deposit back at maturity. Settlement outputs also require minimum ADA.</p>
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
  const netDue = vested > claimed ? vested - claimed - (vested * 3n / 100n - claimed * 3n / 100n) : 0n;
  const mature = market.tip.time >= position.maturesAt;
  return <tr><td><strong>{market.pool.pair}</strong><small><OpenOutput refData={position.ref} /></small></td>
    <td>{format.format(BigInt(position.units))} LP</td><td>{reward(netDue, position.rewardUnit, market)}</td>
    <td>{dateLabel(position.maturesAt)}<small>{mature ? "Matured" : market.tip.time < position.startsAt ? "Reserved" : "Vesting"}</small></td>
    <td><button className="button neutral" disabled={busy || (!mature && vested <= claimed)}
      onClick={() => transact(mature ? "redeem" : "claim")}>{mature ? "Redeem" : "Claim"}</button></td></tr>;
}
