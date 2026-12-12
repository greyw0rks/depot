"use client";

import { useState } from "react";

export type FinancialMetric = readonly [label: string, value: string, detail: string];

export function FinancialSummary({ label, metrics }: { label: string; metrics: readonly FinancialMetric[] }) {
  const [selected, select] = useState(0);
  const [name, value, detail] = metrics[selected] ?? metrics[0];
  return <section className="financial-summary" aria-label={label}>
    <div className="financial-readout" aria-live="polite">
      <div><p>{name}</p><strong>{value}</strong></div>
      <p>{detail}</p>
    </div>
    <div className="financial-select" role="group" aria-label="Financial breakdown">
      {metrics.map(([metric, total], index) => <button key={metric} type="button"
        aria-pressed={selected === index} onClick={() => select(index)}>
        <span>{metric}</span><strong>{total}</strong>
      </button>)}
    </div>
  </section>;
}
