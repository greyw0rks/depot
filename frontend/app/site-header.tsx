import Link from "next/link";
import type { ReactNode } from "react";

export function SiteBrand() {
  return <Link className="site-brand" href="/" aria-label="DEPOT home">
    <span className="site-mark" aria-hidden><i /><i /><i /></span>DEPOT
  </Link>;
}

export function SiteHeader({ className, label, navigation, actions }: {
  className: string;
  label: string;
  navigation: ReactNode;
  actions: ReactNode;
}) {
  return <header className={"site-header " + className}>
    <SiteBrand />
    <nav className="site-nav" aria-label={label}>{navigation}</nav>
    <div className="site-header-actions">{actions}</div>
  </header>;
}
