import { useMemo, useState } from "react";
import { InstitutionCard } from "./Institutions";
import { formatDay, type Ledger } from "./ledger";
import { LineChart, type Series } from "./LineChart";
import { ReportBox } from "./ReportBox";
import { buildRows, warningsFor, weekly, weeklyWriteOffRate, WRITE_OFF_ALERT } from "./stats";

const peerNames: Record<number, string> = { 1: "Other blood centres", 2: "Other hospitals" };

export function InstitutionPage({ ledger, address }: { ledger: Ledger; address: string }) {
  const rows = useMemo(() => buildRows(ledger), [ledger]);
  const row = rows.find((r) => r.address === address);
  const peers = rows.filter((r) => row && r.role === row.role && r.address !== row.address);
  const [openList, setOpenList] = useState<"overdue" | "unsigned" | null>(null);

  // Cheap enough to recompute: a few thousand steps.
  const charts = (() => {
    if (!row) return null;
    const mine = weekly(ledger, [row.address]);
    const others = weekly(ledger, peers.map((p) => p.address));
    const labels = mine.starts.map(formatDay);
    const writeOff: Series[] = [{ label: row.name, color: "var(--series-1)", values: weeklyWriteOffRate(mine) }];
    if (peers.length) {
      writeOff.push({
        label: peers.length === 1 ? peers[0].name : peerNames[row.role],
        color: "var(--series-2)",
        values: weeklyWriteOffRate(others),
      });
    }
    const usage: Series[] = [
      { label: "Received", color: "var(--series-1)", values: mine.received },
      { label: "Transfused", color: "var(--series-2)", values: mine.transfused },
    ];
    return { labels, writeOff, usage };
  })();

  if (!row || !charts) {
    return (
      <section className="card">
        <p className="alert">This address is not a registered institution.</p>
        <a href="#/institutions">← All institutions</a>
      </section>
    );
  }

  return (
    <>
      <a className="back" href="#/institutions">
        ← All institutions
      </a>
      <section className="card">
        <InstitutionCard
          row={row}
          openList={openList}
          onToggle={(list) => setOpenList(openList === list ? null : list)}
        />
        {warningsFor(row).length > 0 && (
          <ReportBox subject={`Systole: ${row.name}`} quote="the institution's name and the warning signs shown here" />
        )}
      </section>

      <section className="card">
        <h2>Week by week</h2>
        <p className="muted">
          A total can hide a change. These charts show whether the warning signs are steady or growing. The last week
          is still in progress.
        </p>
        <LineChart
          title="Units written off, as a share of units received"
          labels={charts.labels}
          series={charts.writeOff}
          format={(v) => `${Math.round(v)}%`}
          threshold={{ value: 100 * WRITE_OFF_ALERT, label: `Alert above ${100 * WRITE_OFF_ALERT}%` }}
        />
        {row.role === 2 && (
          <LineChart
            title="Units received and transfused"
            labels={charts.labels}
            series={charts.usage}
            format={(v) => String(Math.round(v))}
          />
        )}
      </section>
    </>
  );
}
