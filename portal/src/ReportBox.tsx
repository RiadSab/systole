/** Fictional address for the simulation; a real deployment puts the health directorate's here. */
export const REPORT_EMAIL = "signalement@sante-casablanca-settat.example";

/** What a citizen can do after seeing a warning sign. */
export function ReportBox({ subject, quote }: { subject: string; quote: string }) {
  const href = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(window.location.href)}`;
  return (
    <div className="report">
      <h3>What you can do</h3>
      <ol>
        <li>Keep a copy: take a screenshot, or copy this page's link.</li>
        <li>
          Write to the regional health directorate at <a href={href}>{REPORT_EMAIL}</a>, quoting {quote}.
        </li>
        <li>A warning sign is a question the institution must answer, not proof of wrongdoing.</li>
      </ol>
      <p className="muted small">This address is fictional, for the simulation.</p>
    </div>
  );
}
