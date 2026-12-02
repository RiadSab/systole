import { useCallback, useEffect, useState } from "react";
import { About } from "./About";
import { languages, useI18n, type Lang } from "./i18n";
import { InstitutionPage } from "./InstitutionPage";
import { Institutions } from "./Institutions";
import type { Key } from "./lang/en";
import { loadLedger, type Ledger } from "./ledger";
import { useRoute, type Route } from "./route";
import { useTheme } from "./theme";
import { UnitLookup } from "./UnitLookup";

const pages: { page: Route["page"]; href: string; label: Key }[] = [
  { page: "check", href: "#/", label: "nav.check" },
  { page: "institutions", href: "#/institutions", label: "nav.institutions" },
  { page: "about", href: "#/about", label: "nav.about" },
];

export function App() {
  const { t, lang, setLang, clock } = useI18n();
  const route = useRoute();
  const { theme, toggle: toggleTheme } = useTheme();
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
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2.2c-.35 0-.68.17-.9.46C9.2 5.2 4.8 10.9 4.8 14.8a7.2 7.2 0 0 0 14.4 0c0-3.9-4.4-9.6-6.3-12.14a1.1 1.1 0 0 0-.9-.46Z" />
            </svg>
            <h1>Systole</h1>
            <span className="note">{t("app.note")}</span>
          </a>
          <div className="controls">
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
            <button
              type="button"
              className="icon-button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? t("app.themeLight") : t("app.themeDark")}
              title={theme === "dark" ? t("app.themeLight") : t("app.themeDark")}
            >
              {theme === "dark" ? (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
                </svg>
              )}
            </button>
          </div>
        </div>
        <p className="tagline">{t("app.tagline")}</p>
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
