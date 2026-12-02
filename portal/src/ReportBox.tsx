import { useI18n } from "./i18n";

/** Fictional address for the simulation; a real deployment puts the health directorate's here. */
export const REPORT_EMAIL = "signalement@sante-casablanca-settat.example";

/** What a citizen can do after seeing a warning sign. */
export function ReportBox({ subject, quote }: { subject: string; quote: string }) {
  const { t } = useI18n();
  const href = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(window.location.href)}`;
  return (
    <div className="report">
      <h3>{t("report.title")}</h3>
      <ol>
        <li>{t("report.keep")}</li>
        <li>
          {t("report.write", { quote })}{" "}
          <a href={href} dir="ltr">
            {REPORT_EMAIL}
          </a>
        </li>
        <li>{t("report.notProof")}</li>
      </ol>
      <p className="muted small">{t("report.fictional")}</p>
    </div>
  );
}
