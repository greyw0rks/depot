"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ClipboardList, Clock3, Grid2X2, LayoutDashboard, Landmark, Layers3, Search, X } from "lucide-react";

export const workspaceViews = [
  { page: "Overview", label: "Overview", detail: "See liquidity, campaigns and recent activity", icon: LayoutDashboard },
  { page: "Market", label: "Markets", detail: "Search and compare funded campaigns", icon: Grid2X2 },
  { page: "Positions", label: "Portfolio", detail: "Manage positions and claim rewards", icon: Layers3 },
  { page: "Issuer desk", label: "Business", detail: "Apply for issuer access or manage campaigns", icon: Landmark },
  { page: "Campaign reports", label: "Reports", detail: "Inspect settlement and transaction receipts", icon: ClipboardList },
  { page: "Activity", label: "Activity", detail: "Follow transaction history", icon: Clock3 },
] as const;

export type Page = typeof workspaceViews[number]["page"];

const previews = [
  { href: "/#procurement", label: "Procurement", detail: "Compare illustrative liquidity quotes" },
  { href: "/#treasury", label: "Treasury", detail: "Explore an illustrative incentive budget" },
];

export function WorkspaceLauncher({ disabled, navigate, terminal }: {
  disabled: boolean;
  navigate: (page: Page) => void;
  terminal: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase());
  const views = workspaceViews.filter(({ label, detail }) => matches(label + " " + detail));
  const showTerminal = matches("Terminal Compact layout for live Preprod data");
  const examples = previews.filter(({ label, detail }) => matches(label + " " + detail));

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || (!event.ctrlKey && !event.metaKey) || disabled) return;
      event.preventDefault();
      if (!dialog.current?.open) dialog.current?.showModal();
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [disabled]);

  return <>
    <button ref={trigger} type="button" className="icon-button" title="Search workspace (Ctrl+K)"
      aria-label="Search workspace" aria-haspopup="dialog" disabled={disabled}
      onClick={() => dialog.current?.showModal()}><Search size={17} /></button>
    <dialog ref={dialog} className="workspace-launcher" aria-labelledby="launcher-title"
      onClose={() => { setQuery(""); trigger.current?.focus(); }}>
      <div className="section-title"><h2 id="launcher-title">Find a workspace</h2>
        <button type="button" className="icon-button" aria-label="Close search" onClick={() => dialog.current?.close()}><X size={18} /></button></div>
      <input aria-label="Search workspaces" placeholder="Search apps and features" type="search" autoFocus
        value={query} onChange={event => setQuery(event.target.value)} />
      <div className="launcher-items">
        {views.map(({ page, label, detail, icon: Icon }) => <button type="button" key={page} onClick={() => {
          navigate(page);
          dialog.current?.close();
        }}><Icon size={19} aria-hidden /><span><strong>{label}</strong><small>{detail}</small></span></button>)}
        {examples.map(({ href, label, detail }) => <Link href={href} key={label}
          onClick={() => dialog.current?.close()}><span><strong>{label}</strong><small>{detail}</small></span></Link>)}
        {showTerminal && <button type="button" onClick={() => {
          terminal();
          dialog.current?.close();
        }}><span><strong>Terminal</strong><small>Compact layout for live Preprod data</small></span></button>}
        {!views.length && !examples.length && !showTerminal && <p role="status">No matching workspaces.</p>}
      </div>
    </dialog>
  </>;
}
