import { useCallback, useEffect, useState } from "react";
import { About } from "./About";
import { languages, useI18n, type Lang } from "./i18n";
import { InstitutionPage } from "./InstitutionPage";
import { Institutions } from "./Institutions";
import type { Key } from "./lang/en";
import { loadLedger, type Ledger } from "./ledger";
import { useRoute, type Route } from "./route";
import { UnitLookup } from "./UnitLookup";

const pages: { page: Route["page"]; href: string; label: Key }[] = [
  { page: "check", href: "#/", label: "nav.check" },
  { page: "institutions", href: "#/institutions", label: "nav.institutions" },
  { page: "about", href: "#/about", label: "nav.about" },
];

export function App() {
  const { t, lang, setLang, clock } = useI18n();
  const route = useRoute();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);

  // Refreshing keeps the current page on screen until the new ledger is read.
  const load = useCallback(() => {
    setLoading(true);
    loadLedger()
      .then(
        (next) => {
          setLedger(next);
          setError(null);
          setLoadedAt(new Date());
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const current = route.page === "institution" ? "institutions" : route.page;

  return (
    <main>
      <header>
        <div className="top">
          <a className="brand" href="#/">
            <h1>Systole</h1>
          </a>
          <label className="lang">
            <span className="sr-only">{t("app.language")}</span>
            <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
              {languages.map((l) => (
                <option key={l.code} value={l.code} lang={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted">{t("app.tagline")}</p>
        <nav>
          {pages.map((p) => (
            <a key={p.page} href={p.href} aria-current={current === p.page ? "page" : undefined}>
              {t(p.label)}
            </a>
          ))}
        </nav>
        {loadedAt && (
          <p className="freshness muted small">
            {t("app.readAt", { time: clock(loadedAt) })} ·{" "}
            <button className="link" type="button" onClick={load} disabled={loading}>
              {loading ? t("app.refreshing") : t("app.refresh")}
            </button>
          </p>
        )}
      </header>

      {error && <p className="alert">{t("app.loadError", { error })}</p>}
      {!ledger && !error && <p className="muted">{t("app.loading")}</p>}

      {ledger && route.page === "check" && <UnitLookup key={route.unit} ledger={ledger} query={route.unit} />}
      {ledger && route.page === "institutions" && <Institutions ledger={ledger} />}
      {ledger && route.page === "institution" && <InstitutionPage ledger={ledger} address={route.address} />}
      {ledger && route.page === "about" && <About ledger={ledger} />}
    </main>
  );
}
