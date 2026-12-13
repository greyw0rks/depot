import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, CircleCheck, Clock3, Layers3, LockKeyhole, ShieldCheck, Wallet,
} from "lucide-react";
import LiveMarket from "./live-market";
import { SiteBrand, SiteHeader } from "./site-header";
import "./landing.css";
import { PricingCalculator, ProductPreview, ProductShowcase } from "./product-preview";

const docs = "https://github.com/greyw0rks/depot#readme";
const report = "/app?campaign=43ee5047614a7db94b60dcd508ce3985f98b34a379ad67423ab5322d52175a47";

const stages = [
  { icon: Wallet, title: "Fund a campaign", detail: "Choose an LP target, a reward budget, and the length of the commitment. The budget is escrowed on Cardano.", link: "/app?view=issuer", action: "Become an Issuer" },
  { icon: Layers3, title: "Commit liquidity", detail: "Find a funded campaign and lock eligible Minswap LP units. DEPOT reserves your share of the rewards when you commit.", link: "/app?view=markets", action: "Explore opportunities" },
  { icon: CircleCheck, title: "Settle rewards", detail: "Claim vested rewards as they accrue and recover your LP units at maturity. Every settlement has a public receipt.", link: report, action: "See a settled campaign" },
];
const questions = [
  { q: "What am I committing?", a: "Eligible LP units from the campaign’s verified Minswap V2 pool. The commitment fixes the quantity and duration. The market value of the underlying position can change." },
  { q: "Who can withdraw the LP tokens?", a: "The recorded position owner can redeem them at maturity. DEPOT has no unilateral withdrawal authority." },
  { q: "When are rewards available?", a: "Rewards vest over the commitment term. You can claim vested rewards during the term and collect the remainder when you redeem." },
  { q: "What does DEPOT charge?", a: "The protocol collects 3% of distributed rewards. Claims and redemptions can also require Cardano network fees and ADA top-ups. The app shows those costs before you sign." },
  { q: "Which network and markets are supported?", a: "DEPOT operates on Cardano Preprod with verified ADA / MIN, ADA / HOSKY, and ADA / INDY Minswap V2 pools. Use test ADA and a CIP-30 wallet configured for Preprod." },
];

export default async function Home({ searchParams }: {
  searchParams: Promise<{ campaign?: string | string[] }>;
}) {
  const { campaign } = await searchParams;
  if (typeof campaign === "string" && /^[a-f0-9]{64}$/.test(campaign)) redirect("/app?campaign=" + campaign);

  return <div className="landing chromatic">
    <a href="#main" className="landing-skip">Skip to content</a>
    <SiteHeader className="landing-width" label="Main navigation"
      navigation={<><a href="#products">Products</a><a href="#market">Markets</a><a href="#solutions">Solutions</a><a href="#pricing">Pricing</a></>}
      actions={<Link className="landing-button landing-header-action" href="/app">Launch DEPOT <ArrowUpRight size={17} aria-hidden /></Link>} />

    <main id="main" className="landing-width">
      <section className="landing-hero" aria-labelledby="hero-title">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow"><span aria-hidden /> The liquidity operating system</p>
          <h1 id="hero-title">Liquidity.<br /><span className="landing-hero-accent">On your terms.</span></h1>
          <div className="landing-hero-details">
            <p>Acquire, commit, and manage liquidity through transparent financial agreements on Cardano.</p>
            <div className="landing-actions">
              <Link className="landing-button landing-primary" href="/app">Launch DEPOT <ArrowUpRight size={17} aria-hidden /></Link>
              <a className="landing-button landing-outline" href="#market">Explore markets <ArrowRight size={17} aria-hidden /></a>
            </div>
          </div>
          <ul className="landing-proof" aria-label="Protocol capabilities">
            <li><ShieldCheck size={18} aria-hidden /> Owner-controlled redemption</li>
            <li><CircleCheck size={18} aria-hidden /> On-chain settlement</li>
          </ul>
        </div>

        <ProductPreview />
      </section>

      <div className="landing-integrations" aria-label="Live infrastructure">
        <span>Live infrastructure</span>
        <strong>Cardano Preprod</strong><strong>Minswap V2</strong><strong>Aiken</strong>
      </div>

      <section className="landing-section" id="how" aria-labelledby="how-title">
        <div className="landing-section-heading"><p className="landing-eyebrow"><span aria-hidden /> How DEPOT works</p>
          <h2 id="how-title">A defined term. A funded reward.</h2>
          <p>Issuers buy a commitment they can measure. Providers know what they’ll earn and when they can redeem.</p></div>
        <div className="landing-stages">
          {stages.map(({ icon: Icon, title, detail, link, action }) => <article className="landing-stage" key={title}>
            <span className="landing-stage-icon"><Icon size={24} aria-hidden /></span>
            <h3>{title}</h3><p>{detail}</p>
            <Link href={link} className="landing-inline">{action} <ArrowUpRight size={16} aria-hidden /></Link>
          </article>)}
        </div>
      </section>

      <section className="landing-section landing-market" id="market" aria-labelledby="market-title">
        <div className="landing-section-heading"><p className="landing-eyebrow"><span aria-hidden /> Marketplace</p>
          <h2 id="market-title">Find a funded opportunity.</h2><p>Explore open campaigns on Cardano Preprod or verify a completed settlement.</p></div>
        <LiveMarket />
      </section>

      <section className="landing-roles" id="solutions" aria-label="Issuer and provider workspaces">
        <article><p className="landing-eyebrow"><span aria-hidden /> For issuers</p><h2>Buy liquidity with confidence.</h2>
          <p>Set your budget, duration, and LP capacity. Follow what was committed, paid, and refunded in the campaign report.</p>
          <Link className="landing-inline" href="/app?view=issuer">Become an Issuer <ArrowUpRight size={16} aria-hidden /></Link></article>
        <article><p className="landing-eyebrow"><span aria-hidden /> For providers</p><h2>Put your liquidity to work.</h2>
          <p>Acquire eligible LP tokens, see your payout and costs before signing, and track when your positions unlock.</p>
          <Link className="landing-inline" href="/app?view=positions">Open positions <ArrowUpRight size={16} aria-hidden /></Link></article>
      </section>

      <section className="landing-section" id="products" aria-labelledby="products-title">
        <div className="landing-section-heading"><h2 id="products-title">From budget to settlement.</h2></div>
        <ProductShowcase />
      </section>

      <section className="landing-section landing-pricing" id="pricing" aria-labelledby="pricing-title">
        <div className="landing-section-heading"><h2 id="pricing-title">Pay as rewards settle.</h2>
          <p>DEPOT collects 3% of distributed campaign rewards. Estimate the fee for a planned payout.</p></div>
        <PricingCalculator />
      </section>

      <section className="landing-section landing-security" id="security" aria-labelledby="security-title">
        <div className="landing-section-heading"><p className="landing-eyebrow"><span aria-hidden /> Contract safeguards</p>
          <h2 id="security-title">See what the contract enforces.</h2><p>Aiken validators check the eligible asset, reserve funded rewards, and enforce maturity on Cardano.</p></div>
        <div className="landing-security-list">
          <div><ShieldCheck size={24} aria-hidden /><h3>Verified LP identity</h3><p>Commitments accept the exact native asset of the approved Minswap pool.</p></div>
          <div><Clock3 size={24} aria-hidden /><h3>Funded reward reserves</h3><p>Your allocation is reserved when you commit, then vests over the agreed term.</p></div>
          <div><LockKeyhole size={24} aria-hidden /><h3>Owner-controlled redemption</h3><p>The recorded owner can recover the LP principal at maturity.</p></div>
        </div>
      </section>

      <section className="landing-section landing-faq" id="faq" aria-labelledby="faq-title">
        <div className="landing-section-heading"><p className="landing-eyebrow"><span aria-hidden /> FAQ</p><h2 id="faq-title">Before you commit.</h2></div>
        <div>{questions.map(({ q, a }) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
      </section>

      <section className="landing-cta" aria-labelledby="cta-title">
        <div><p className="landing-eyebrow"><span aria-hidden /> DEPOT on Preprod</p><h2 id="cta-title">Build a deeper market.</h2></div>
        <Link className="landing-button landing-primary" href="/app">Open DEPOT <ArrowRight size={18} aria-hidden /></Link>
      </section>
    </main>

    <footer className="landing-footer landing-width">
      <SiteBrand />
      <p>Capital meets opportunity.</p>
      <div><Link href={report}>Campaign report</Link><a href={docs} target="_blank" rel="noreferrer">Documentation <ArrowUpRight size={14} aria-hidden /></a></div>
    </footer>
  </div>;
}
