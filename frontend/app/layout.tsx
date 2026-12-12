import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/space-grotesk";
import "./utilities.css";
import "./styles.css";
import "./site-header.css";
import "./chromatic.css";
import "./interface-motion.css";

export const metadata: Metadata = {
  title: "DEPOT | Cardano Liquidity Marketplace",
  description: "Fund fixed-term liquidity agreements and commit LP units on Cardano Preprod.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
