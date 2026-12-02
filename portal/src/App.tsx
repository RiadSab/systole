import { useEffect, useState } from "react";
import { About } from "./About";
import { InstitutionPage } from "./InstitutionPage";
import { Institutions } from "./Institutions";
import { loadLedger, type Ledger } from "./ledger";
import { useRoute, type Route } from "./route";
import { UnitLookup } from "./UnitLookup";

const pages: { page: Route["page"]; href: string; label: string }[] = [
  { page: "check", href: "#/", label: "Check a unit" },
  { page: "institutions", href: "#/institutions", label: "Institutions" },
  { page: "about", href: "#/about", label: "How it works" },
];

export function App() {
  const route = useRoute();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadLedger().then(setLedger, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <main>
      <header>
        <a className="brand" href="#/">
          <h1>Systole</h1>
        </a>
        <p className="muted">
          The public record of every blood unit, signed by the institution that held it. Simulation of the
          Casablanca-Settat region; the clinic is fictional.
        </p>
        <nav>
          {pages.map((p) => (
            <a key={p.page} href={p.href} aria-current={route.page === p.page || (route.page === "institution" && p.page === "institutions") ? "page" : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
      </header>

      {error && <p className="alert">Could not read the ledger: {error}</p>}
      {!ledger && !error && <p className="muted">Reading the ledger from the chain…</p>}

      {ledger && route.page === "check" && <UnitLookup key={route.unit} ledger={ledger} query={route.unit} />}
      {ledger && route.page === "institutions" && <Institutions ledger={ledger} />}
      {ledger && route.page === "institution" && <InstitutionPage ledger={ledger} address={route.address} />}
      {ledger && route.page === "about" && <About ledger={ledger} />}
    </main>
  );
}
