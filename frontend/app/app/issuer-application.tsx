"use client";

import { useState, type FormEvent } from "react";

type SignData = (address: string, payload: string) => Promise<{ signature: string; key: string }>;

function hex(text: string) {
  return Array.from(new TextEncoder().encode(text), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function IssuerApplication({ address, addressHex, signData }: {
  address: string; addressHex: () => Promise<string>; signData?: SignData;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [failure, setFailure] = useState("");

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signData || busy) return;
    setBusy(true);
    setFailure("");
    setResult("");
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const website = new URL(String(fields.website));
      if (website.protocol !== "https:") throw new Error("Use an HTTPS project website.");
      const payload = JSON.stringify({
        purpose: "DEPOT Preprod issuer application", version: 1, wallet: address,
        preparedAt: new Date().toISOString(), nonce: crypto.randomUUID(), ...fields,
      });
      const proof = await signData(await addressHex(), hex(payload));
      const url = URL.createObjectURL(new Blob([JSON.stringify({ payload, ...proof }, null, 2)], { type: "application/json" }));
      const download = document.createElement("a");
      download.href = url;
      download.download = "depot-issuer-application.json";
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setResult("Application downloaded. Share the packet privately with your DEPOT reviewer.");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "The wallet did not sign the application.");
    } finally {
      setBusy(false);
    }
  }

  return <details id="issuer-application" className="surface workspace-card fund-form">
    <summary>Become an Issuer</summary>
    <p>Prepare a wallet-signed application for manual DEPOT review. Use a treasury payment-key wallet that can sign messages.</p>
    <form onSubmit={prepare}>
      <div className="fields">
        <label>Project name<input name="project" maxLength={100} required /></label>
        <label>Official website<input name="website" type="url" maxLength={240} required /></label>
        <label>Business email<input name="email" type="email" maxLength={240} required /></label>
        <label>Public social accounts<input name="social" maxLength={240} required /></label>
        <label>Token policy ID<input name="tokenPolicy" pattern="[a-fA-F0-9]{56}" maxLength={56} placeholder="If applicable" /></label>
        <label>Requested liquidity<input name="liquidity" maxLength={240} required /></label>
        <label>Estimated incentive budget<input name="budget" maxLength={120} required /></label>
        <label>Preferred DEX<input name="dex" defaultValue="Minswap V2" maxLength={100} required /></label>
        <label>Project description<input name="description" maxLength={500} required /></label>
        <label>Source of incentive funds<input name="fundingSource" maxLength={240} required /></label>
      </div>
      <label><input type="checkbox" name="consent" value="accepted" required /> I authorize DEPOT to review the information I provide. I will share it privately.</label>
      <div className="form-foot">
        <p>{address}</p>
        <button className="button primary" type="submit" disabled={!signData || busy}>{busy ? "Waiting for wallet…" : "Sign and download"}</button>
      </div>
      {!signData && <p>This wallet does not support message signing.</p>}
      {failure && <p role="alert">{failure}</p>}
      {result && <p role="status">{result}</p>}
    </form>
  </details>;
}
