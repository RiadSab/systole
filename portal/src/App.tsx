import { useCallback, useEffect, useState } from "react";
import { formatDate, loadLedger, type Ledger } from "./ledger";
import { Institutions } from "./Institutions";
import { UnitLookup } from "./UnitLookup";

/** The unit being viewed lives in the URL (#unit=0x…), so a receipt QR code can link straight to it. */
function readHash() {
  return new URLSearchParams(window.location.hash.slice(1)).get("unit") ?? "";
}

export function App() {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(readHash);

  useEffect(() => {
    loadLedger().then(setLedger, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(() => {
    const onHash = () => setQuery(readHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const lookUp = useCallback((q: string) => {
    window.location.hash = q ? `unit=${q.trim()}` : "";
    setQuery(q.trim());
  }, []);

  return (
    <main>
      <header>
        <h1>Systole</h1>
        <p className="muted">
          The public record of every blood unit, signed by the institution that held it. Simulation of the
          Casablanca-Settat region; the clinic is fictional.
        </p>
      </header>

      {error && <p className="alert">Could not read the ledger: {error}</p>}
      {!ledger && !error && <p className="muted">Reading the ledger from the chain…</p>}

      {ledger && (
        <>
          <p className="muted small">
            {ledger.units.size} units · chain time {formatDate(ledger.now)} · block {ledger.latestBlock.toString()} ·
            contract {ledger.deployment.address}
          </p>
          <UnitLookup key={query} ledger={ledger} query={query} onQuery={lookUp} />
          <Institutions
            ledger={ledger}
            onLookUp={(id) => {
              lookUp(id);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </>
      )}
    </main>
  );
}
