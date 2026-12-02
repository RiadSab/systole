import { useMemo, useState } from "react";
import type { Address } from "viem";
import { roleNames, shortId, type Ledger } from "./ledger";
import { institutionHref, unitHref } from "./route";
import { buildRows, percent, stockDays, USAGE_WINDOW_DAYS, warningsFor, type Row, type Warning } from "./stats";

type List = "overdue" | "unsigned";

const warningTitles: Record<Warning, string> = {
  unsigned: "Never signed for",
  writtenOff: "Written off",
  unaccounted: "Unaccounted",
};

const warningMeanings: Record<Warning, string> = {
  unsigned:
    "Units dispatched to the institution that it has neither signed for nor refused within 24 hours. The delivery either never arrived, or was taken in without being recorded.",
  writtenOff:
    "Units discarded for a reason other than expiry: damaged, failed test or other. Flagged above 10% of units received. A few are normal; many can hide units leaving the system.",
  unaccounted:
    "Units past their expiry date that the institution still holds, with no transfusion or discard recorded. Where they went is unknown.",
};

const units = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

function warningText(warning: Warning, row: Row) {
  if (warning === "unsigned") return `${units(row.unsigned.length)} delivered and never signed for`;
  if (warning === "writtenOff") return `${percent(row.writtenOff, row.received)} of units received were written off`;
  return `${units(row.overdue.length)} past expiry with no outcome recorded`;
}

export function Institutions({ ledger }: { ledger: Ledger }) {
  const rows = useMemo(() => buildRows(ledger), [ledger]);
  const [open, setOpen] = useState<{ address: Address; list: List } | null>(null);
  const toggle = (address: Address, list: List) =>
    setOpen(open?.address === address && open.list === list ? null : { address, list });
  const openRow = open && rows.find((r) => r.address === open.address);
  const flagged = rows.filter((row) => warningsFor(row).length > 0);

  return (
    <>
      <section className="card">
        <h2>Institutions</h2>
        <p className="muted">
          Every count comes from records the institution signed itself. Deliveries never signed for, units past expiry
          with no outcome, and many write-offs are the signs worth asking about.
        </p>

        <p className={`summary ${flagged.length ? "warn" : "ok"}`}>
          {flagged.length ? (
            <>
              <span aria-hidden="true">⚠ </span>
              {flagged.length} of {rows.length} institutions show warning signs: {flagged.map((r) => r.name).join(", ")}.
            </>
          ) : (
            <>
              <span aria-hidden="true">✓ </span>No institution shows warning signs.
            </>
          )}
        </p>

        <div className="table-wrap wide-only">
          <table>
            <thead>
              <tr>
                <th>Institution</th>
                <th>Received</th>
                <th>Refused</th>
                <th>Never signed for</th>
                <th>In stock</th>
                <th>Stock lasts</th>
                <th>Transfused</th>
                <th>Expired</th>
                <th>Written off</th>
                <th>Unaccounted</th>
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
                      <span className="muted block">{roleNames[row.role]}</span>
                    </td>
                    <td>
                      {row.received}
                      {row.role === 1 && <span className="muted block">collected</span>}
                    </td>
                    <td>{row.refused}</td>
                    <td className={flag("unsigned")}>
                      <ListToggle count={row.unsigned.length} onClick={() => toggle(row.address, "unsigned")} />
                    </td>
                    <td>{row.inStock}</td>
                    <td>{stockDays(row)}</td>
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
        <h2>What the warning signs mean</h2>
        <dl className="meanings">
          {(Object.keys(warningMeanings) as Warning[]).map((w) => (
            <div key={w}>
              <dt>
                <span aria-hidden="true">⚠ </span>
                {warningTitles[w]}
              </dt>
              <dd>{warningMeanings[w]}</dd>
            </div>
          ))}
        </dl>
        <details className="proof">
          <summary>The other columns</summary>
          <dl className="meanings">
            <dt>Received</dt>
            <dd>Deliveries signed for. For a blood centre: units collected from donors.</dd>
            <dt>Refused</dt>
            <dd>Deliveries refused on arrival and sent back to the sender.</dd>
            <dt>In stock</dt>
            <dd>Units held and still before their expiry date.</dd>
            <dt>Stock lasts</dt>
            <dd>Units in stock divided by the hospital's transfusions per day over the last {USAGE_WINDOW_DAYS} days.</dd>
            <dt>Transfused, Expired</dt>
            <dd>Units given to patients; units discarded because they reached their expiry date.</dd>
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
  const warnings = warningsFor(row);
  const listFor: Partial<Record<Warning, List>> = { unsigned: "unsigned", unaccounted: "overdue" };
  return (
    <article className={`inst-card ${warnings.length ? "flagged" : ""}`}>
      <h3>
        <a href={institutionHref(row.address)}>{row.name}</a>
        <span className="muted block">{roleNames[row.role]}</span>
      </h3>
      {warnings.length > 0 && (
        <ul className="warnings">
          {warnings.map((w) => {
            const list = listFor[w];
            return (
              <li key={w}>
                <span aria-hidden="true">⚠ </span>
                {warningText(w, row)}
                {list && (
                  <>
                    {" "}
                    <button className="link" type="button" onClick={() => onToggle(list)}>
                      {openList === list ? "Hide" : "Show"}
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
        <dt>{row.role === 1 ? "Collected" : "Received"}</dt>
        <dd>{row.received}</dd>
        <dt>Refused</dt>
        <dd>{row.refused}</dd>
        <dt>In stock</dt>
        <dd>{row.inStock}</dd>
        {row.role === 2 && (
          <>
            <dt>Stock lasts</dt>
            <dd>{stockDays(row)}</dd>
            <dt>Transfused</dt>
            <dd>{row.transfused}</dd>
          </>
        )}
        <dt>Expired</dt>
        <dd>{row.expired}</dd>
        <dt>Written off</dt>
        <dd>
          {row.writtenOff} ({percent(row.writtenOff, row.received)})
        </dd>
      </dl>
    </article>
  );
}

function UnitList({ row, list }: { row: Row; list: List }) {
  return (
    <div className="overdue">
      <h3>
        {list === "overdue" ? "Unaccounted units at" : "Deliveries never signed for by"} {row.name}
      </h3>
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
  if (count === 0) return <>0</>;
  return (
    <button className="link" type="button" onClick={onClick}>
      <span aria-hidden="true">⚠ </span>
      {count} units
    </button>
  );
}
