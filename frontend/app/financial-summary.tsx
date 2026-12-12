"use client";

import { useState, type ReactNode } from "react";
import { ChartNoAxesColumnIncreasing, CircleCheck, Hourglass, Layers3 } from "lucide-react";

export type FinancialMetric = readonly [label: string, value: string, detail: string];

const indicators = [Layers3, CircleCheck, ChartNoAxesColumnIncreasing, Hourglass];

export function FinancialSummary({ label, metrics, meta }: { label: string; metrics: readonly FinancialMetric[]; meta?: ReactNode }) {
  const [selected, select] = useState(0);
  const [name, value, detail] = metrics[selected] ?? metrics[0];
  return <section className="financial-summary" aria-label={label}>
    <div className="financial-readout" aria-live="polite">
      <div className="min-w-0"><p>{name}</p><strong className="motion-enter" key={name}>{value}</strong></div>
      {meta ?? <p>{detail}</p>}
    </div>
    {meta && <p className="financial-detail">{detail}</p>}
    <div className="financial-select gap-1.5" role="group" aria-label="Financial breakdown">
      {metrics.map(([metric, total], index) => {
        const Icon = indicators[index % indicators.length];
        return <button key={metric} type="button" aria-pressed={selected === index} onClick={() => select(index)}>
          <span>{metric}</span><strong><Icon size={15} aria-hidden />{total}</strong>
        </button>;
      })}
    </div>
  </section>;
}
