import { useMemo, useState } from "react";
import { useI18n } from "./i18n";
import { InstitutionCard } from "./Institutions";
import type { Ledger } from "./ledger";
import { LineChart, type Series } from "./LineChart";
import { ReportBox } from "./ReportBox";
import { buildRows, warningsFor, weekly, weeklyWriteOffRate, WRITE_OFF_ALERT } from "./stats";

export function InstitutionPage({ ledger, address }: { ledger: Ledger; address: string }) {
  const { t, day } = useI18n();
  const rows = useMemo(() => buildRows(ledger), [ledger]);
  const row = rows.find((r) => r.address === address);
  const peers = rows.filter((r) => row && r.role === row.role && r.address !== row.address);
  const [openList, setOpenList] = useState<"overdue" | "unsigned" | null>(null);

  if (!row) {
    return (
      <section className="card">
        <p className="alert">{t("page.notInstitution")}</p>
        <a href="#/institutions">{t("page.back")}</a>
      </section>
    );
  }

  // Cheap enough to recompute: a few thousand steps.
  const mine = weekly(ledger, [row.address]);
  const others = weekly(ledger, peers.map((p) => p.address));
  const labels = mine.starts.map((s) => day(s));
  const writeOff: Series[] = [{ label: row.name, color: "var(--series-1)", values: weeklyWriteOffRate(mine) }];
  if (peers.length) {
    writeOff.push({
      label: peers.length === 1 ? peers[0].name : t(row.role === 1 ? "page.otherCentres" : "page.otherHospitals"),
      color: "var(--series-2)",
      values: weeklyWriteOffRate(others),
    });
  }
  const usage: Series[] = [
    { label: t("col.received"), color: "var(--series-1)", values: mine.received },
    { label: t("col.transfused"), color: "var(--series-2)", values: mine.transfused },
  ];

  return (
    <>
      <a className="back" href="#/institutions">
        {t("page.back")}
      </a>
      <section className="card">
        <InstitutionCard
          row={row}
          openList={openList}
          onToggle={(list) => setOpenList(openList === list ? null : list)}
        />
        {warningsFor(row).length > 0 && (
          <ReportBox
            subject={t("report.subjectInstitution", { name: row.name })}
            quote={t("report.quoteInstitution")}
          />
        )}
      </section>

      <section className="card">
        <h2>{t("page.weekly")}</h2>
        <p className="muted">{t("page.weeklyIntro")}</p>
        <LineChart
          title={t("page.writeOffChart")}
          labels={labels}
          series={writeOff}
          format={(v) => `${Math.round(v)}%`}
          threshold={{ value: 100 * WRITE_OFF_ALERT, label: t("page.alertLine", { n: 100 * WRITE_OFF_ALERT }) }}
        />
        {row.role === 2 && (
          <LineChart title={t("page.usageChart")} labels={labels} series={usage} format={(v) => String(Math.round(v))} />
        )}
      </section>
    </>
  );
}
