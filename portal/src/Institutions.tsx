import { useMemo, useState } from "react";
import type { Address } from "viem";
import { useI18n, type I18n } from "./i18n";
import type { Key } from "./lang/en";
import { shortId, type Ledger } from "./ledger";
import { institutionHref, unitHref } from "./route";
import {
  buildRows,
  percent,
  stockDays,
  USAGE_WINDOW_DAYS,
  warningsFor,
  WRITE_OFF_ALERT,
  type Row,
  type Warning,
} from "./stats";

type List = "overdue" | "unsigned";

const warningTitles: Record<Warning, Key> = {
  unsigned: "col.unsigned",
  writtenOff: "col.writtenOff",
  unaccounted: "col.unaccounted",
};

const role = (t: I18n["t"], value: number) => t(`role.${value}` as Key);

function warningText(t: I18n["t"], warning: Warning, row: Row) {
  if (warning === "unsigned") return t("warning.unsigned.text", { n: row.unsigned.length });
  if (warning === "writtenOff") return t("warning.writtenOff.text", { percent: percent(row.writtenOff, row.received) });
  return t("warning.unaccounted.text", { n: row.overdue.length });
}

function formatStockDays(t: I18n["t"], row: Row) {
  const days = stockDays(row);
  return days === null ? "–" : days === "∞" ? "∞" : t("inst.daysShort", { n: days });
}

export function Institutions({ ledger }: { ledger: Ledger }) {
  const { t } = useI18n();
  const rows = useMemo(() => buildRows(ledger), [ledger]);
  const [open, setOpen] = useState<{ address: Address; list: List } | null>(null);
  const toggle = (address: Address, list: List) =>
    setOpen(open?.address === address && open.list === list ? null : { address, list });
  const openRow = open && rows.find((r) => r.address === open.address);
  const flagged = rows.filter((row) => warningsFor(row).length > 0);

  return (
    <>
      <section className="card">
        <h2>{t("nav.institutions")}</h2>
        <p className="muted">{t("inst.intro")}</p>

        <p className={`summary ${flagged.length ? "warn" : "ok"}`}>
          <span aria-hidden="true">{flagged.length ? "⚠ " : "✓ "}</span>
          {flagged.length
            ? t("inst.flagged", { n: flagged.length, total: rows.length, names: flagged.map((r) => r.name).join(", ") })
            : t("inst.noneFlagged")}
        </p>

        <div className="table-wrap wide-only">
          <table>
            <thead>
              <tr>
                <th>{t("col.institution")}</th>
                <th>{t("col.received")}</th>
                <th>{t("col.refused")}</th>
                <th>{t("col.unsigned")}</th>
                <th>{t("col.inStock")}</th>
                <th>{t("col.stockLasts")}</th>
                <th>{t("col.transfused")}</th>
                <th>{t("col.expired")}</th>
                <th>{t("col.writtenOff")}</th>
                <th>{t("col.unaccounted")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const warnings = warningsFor(row);
                const flag = (w: Warning) => (warnings.includes(w) ? "flag" : "");
                return (
                  <tr key={row.address}>
                    <td>
                      <a href={institutionHref(row.address)}>
                        <strong>{row.name}</strong>
                      </a>
                      <span className="muted block">{role(t, row.role)}</span>
                    </td>
                    <td>
                      {row.received}
                      {row.role === 1 && <span className="muted block">{t("inst.collected")}</span>}
                    </td>
                    <td>{row.refused}</td>
                    <td className={flag("unsigned")}>
                      <ListToggle count={row.unsigned.length} onClick={() => toggle(row.address, "unsigned")} />
                    </td>
                    <td>{row.inStock}</td>
                    <td>{formatStockDays(t, row)}</td>
                    <td>{row.transfused}</td>
                    <td>{row.expired}</td>
                    <td className={flag("writtenOff")}>
                      {warnings.includes("writtenOff") && <span aria-hidden="true">⚠ </span>}
                      {row.writtenOff} <span className="muted">({percent(row.writtenOff, row.received)})</span>
                    </td>
                    <td className={flag("unaccounted")}>
                      <ListToggle count={row.overdue.length} onClick={() => toggle(row.address, "overdue")} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {open && openRow && (
          <div className="wide-only">
            <UnitList row={openRow} list={open.list} />
          </div>
        )}

        <div className="cards narrow-only">
          {rows.map((row) => (
            <InstitutionCard
              key={row.address}
              row={row}
              openList={open?.address === row.address ? open.list : null}
              onToggle={(list) => toggle(row.address, list)}
            />
          ))}
        </div>
      </section>

      <section className="card">
        <h2>{t("inst.meaningsTitle")}</h2>
        <dl className="meanings">
          {(Object.keys(warningTitles) as Warning[]).map((w) => (
            <div key={w}>
              <dt>
                <span aria-hidden="true">⚠ </span>
                {t(warningTitles[w])}
              </dt>
              <dd>{t(`warning.${w}.meaning` as Key, { limit: 100 * WRITE_OFF_ALERT })}</dd>
            </div>
          ))}
        </dl>
        <details className="proof">
          <summary>{t("inst.otherColumns")}</summary>
          <dl className="meanings">
            <dt>{t("col.received")}</dt>
            <dd>{t("meaning.received")}</dd>
            <dt>{t("col.refused")}</dt>
            <dd>{t("meaning.refused")}</dd>
            <dt>{t("col.inStock")}</dt>
            <dd>{t("meaning.inStock")}</dd>
            <dt>{t("col.stockLasts")}</dt>
            <dd>{t("meaning.stockLasts", { days: USAGE_WINDOW_DAYS })}</dd>
            <dt>{t("col.transfusedExpired")}</dt>
            <dd>{t("meaning.transfusedExpired")}</dd>
          </dl>
        </details>
      </section>
    </>
  );
}

export function InstitutionCard({
  row,
  openList,
  onToggle,
}: {
  row: Row;
  openList: List | null;
  onToggle: (list: List) => void;
}) {
  const { t } = useI18n();
  const warnings = warningsFor(row);
  const listFor: Partial<Record<Warning, List>> = { unsigned: "unsigned", unaccounted: "overdue" };
  return (
    <article className={`inst-card ${warnings.length ? "flagged" : ""}`}>
      <h3>
        <a href={institutionHref(row.address)}>{row.name}</a>
        <span className="muted block">{role(t, row.role)}</span>
      </h3>
      {warnings.length > 0 && (
        <ul className="warnings">
          {warnings.map((w) => {
            const list = listFor[w];
            return (
              <li key={w}>
                <span aria-hidden="true">⚠ </span>
                {warningText(t, w, row)}
                {list && (
                  <>
                    {" "}
                    <button className="link" type="button" onClick={() => onToggle(list)}>
                      {openList === list ? t("inst.hide") : t("inst.show")}
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {openList && <UnitList row={row} list={openList} />}
      <dl className="numbers">
        <dt>{row.role === 1 ? t("inst.collectedLabel") : t("col.received")}</dt>
        <dd>{row.received}</dd>
        <dt>{t("col.refused")}</dt>
        <dd>{row.refused}</dd>
        <dt>{t("col.inStock")}</dt>
        <dd>{row.inStock}</dd>
        {row.role === 2 && (
          <>
            <dt>{t("col.stockLasts")}</dt>
            <dd>{formatStockDays(t, row)}</dd>
            <dt>{t("col.transfused")}</dt>
            <dd>{row.transfused}</dd>
          </>
        )}
        <dt>{t("col.expired")}</dt>
        <dd>{row.expired}</dd>
        <dt>{t("col.writtenOff")}</dt>
        <dd>
          {row.writtenOff} ({percent(row.writtenOff, row.received)})
        </dd>
      </dl>
    </article>
  );
}

function UnitList({ row, list }: { row: Row; list: List }) {
  const { t } = useI18n();
  return (
    <div className="overdue">
      <h3>{t(list === "overdue" ? "inst.unaccountedAt" : "inst.unsignedBy", { name: row.name })}</h3>
      <div className="examples">
        {row[list].map((id) => (
          <a key={id} className="chip mono" href={unitHref(id)}>
            {shortId(id)}
          </a>
        ))}
      </div>
    </div>
  );
}

function ListToggle({ count, onClick }: { count: number; onClick: () => void }) {
  const { t } = useI18n();
  if (count === 0) return <>0</>;
  return (
    <button className="link" type="button" onClick={onClick}>
      <span aria-hidden="true">⚠ </span>
      {t("inst.units", { n: count })}
    </button>
  );
}
