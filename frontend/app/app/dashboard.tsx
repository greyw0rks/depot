"use client";

import { useId, useState, type ReactNode } from "react";
import { CircleCheck, Clock3, Layers3, Radio, Wallet } from "lucide-react";
import { AmbientScene } from "../ambient-scene";
import type { MarketChoice } from "../../lib/view";
import "./overview.css";

export type DashboardMetric = readonly [label: string, value: string, detail?: string];
const tones = ["locked", "available", "maturity", "reserved"];
const icons = [CircleCheck, Layers3, Clock3, Wallet];

export function DashboardHero({ title, metrics, meta, motion, action, extra }: {
  title: string;
  metrics: readonly DashboardMetric[];
  meta?: ReactNode;
  motion: boolean;
  action?: ReactNode;
  extra?: { label: string; value: string; open: () => void };
}) {
  const heading = useId();
  const [selected, select] = useState(0);
  const [label, value, detail] = metrics[selected] ?? metrics[0];
  const suffix = value.match(/^(.*) (LP|ADA|tUSDC)$/);
  const singleAmount = suffix && !value.includes(" · ");
  return <section className="overview-hero motion-stage" aria-labelledby={heading}>
    {motion && <AmbientScene className="workspace-wave" />}
    <h1 id={heading}>{title}</h1>
    <div className="overview-readout">
      <div className="overview-total">
        <span className="overview-icon" aria-hidden><Layers3 size={24} /></span>
        <div aria-live="polite">
          <p>{label}</p>
          <div key={label} className="overview-amount motion-enter">
            <strong>{singleAmount ? suffix[1] : value}</strong>{singleAmount && <small>{suffix[2]}</small>}
          </div>
          {detail && <p className="dashboard-metric-detail">{detail}</p>}
        </div>
      </div>
      <div className="overview-meta">
        {meta}
        <div><Radio size={17} aria-hidden /><span>Network<strong>Cardano Preprod</strong></span></div>
      </div>
    </div>
    <div className="overview-allocation" data-segments={metrics.length + Number(Boolean(extra))}
      data-action={Boolean(action)} role="group" aria-label={title + " financial breakdown"}>
      {metrics.map(([name, amount], index) => {
        const Icon = icons[index % icons.length];
        return <button key={name} type="button" className="overview-segment" data-tone={tones[index % tones.length]}
          aria-pressed={selected === index} onClick={() => select(index)}>
          <span>{name}</span><strong><Icon size={15} aria-hidden />{amount}</strong>
        </button>;
      })}
      {extra && <button type="button" className="overview-segment" data-tone="maturity" onClick={extra.open}>
        <span>{extra.label}</span><strong><Clock3 size={15} aria-hidden />{extra.value}</strong>
      </button>}
      {action}
    </div>
  </section>;
}

export function DashboardPoolPicker({ choices, marketId, disabled, choose }: {
  choices: MarketChoice[]; marketId: string; disabled: boolean; choose: (id: string) => void;
}) {
  return <label><Wallet size={17} aria-hidden /><span>Selected pool<select aria-label="Preprod market" value={marketId}
    disabled={disabled || !choices.length} onChange={event => choose(event.target.value)}>
    {choices.length ? choices.map(({ id, pair }) => <option key={id} value={id}>{pair}</option>)
      : <option value={marketId}>Loading pool…</option>}
  </select></span></label>;
}

export function DashboardRail({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  const heading = useId();
  return <aside id={id} className="overview-activity" aria-labelledby={heading}>
    <div className="overview-activity-tab"><h2 id={heading}>{title}</h2></div>
    <div className="overview-panel">{children}</div>
  </aside>;
}
