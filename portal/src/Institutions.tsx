import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { DISCARD_EXPIRED, isOverdue, roleNames, shortId, type Ledger } from "./ledger";

const DAY = 86_400;
const USAGE_WINDOW_DAYS = 14;
/** Write-offs other than expiry above this share of received units are flagged. */
const WRITE_OFF_ALERT = 0.1;

interface Row {
  address: Address;
  name: string;
  role: number;
  received: number;
  inStock: number;
  overdue: Hex[];
  transfused: number;
  expired: number;
  writtenOff: number;
  recentTransfusions: number;
}

function buildRows(ledger: Ledger): Row[] {
  const rows = new Map<Address, Row>();
  for (const inst of ledger.institutions.values()) {
    rows.set(inst.address, {
      ...inst,
      received: 0,
      inStock: 0,
      overdue: [],
      transfused: 0,
      expired: 0,
      writtenOff: 0,
      recentTransfusions: 0,
    });
  }
  const since = ledger.now - USAGE_WINDOW_DAYS * DAY;

  for (const unit of ledger.units.values()) {
    for (const step of unit.steps) {
      if (step.kind === "collected") rows.get(step.by)!.received++;
      if (step.kind === "transferred") rows.get(step.to)!.received++;
      if (step.kind === "transfused") {
        const row = rows.get(step.by)!;
        row.transfused++;
        if (step.at >= since) row.recentTransfusions++;
      }
      if (step.kind === "discarded") {
        const row = rows.get(step.by)!;
        if (step.reason === DISCARD_EXPIRED) row.expired++;
        else row.writtenOff++;
      }
    }
    if (unit.status === "available") {
      const row = rows.get(unit.holder)!;
      if (isOverdue(unit, ledger.now)) row.overdue.push(unit.id);
      else row.inStock++;
    }
  }
  return [...rows.values()];
}

function percent(part: number, whole: number) {
  return whole === 0 ? "–" : `${Math.round((100 * part) / whole)}%`;
}

/** How many days the current stock lasts at the institution's own recent transfusion rate. */
function stockDays(row: Row) {
  if (row.role !== 2) return "–";
  const perDay = row.recentTransfusions / USAGE_WINDOW_DAYS;
  return perDay === 0 ? (row.inStock > 0 ? "∞" : "–") : `${Math.round(row.inStock / perDay)} d`;
}

export function Institutions({ ledger, onLookUp }: { ledger: Ledger; onLookUp: (id: Hex) => void }) {
  const rows = useMemo(() => buildRows(ledger), [ledger]);
  const [open, setOpen] = useState<Address | null>(null);

  return (
    <section className="card">
      <h2>Institutions</h2>
      <p className="muted">
        Every count comes from records the institution signed itself. Units past expiry with no outcome, write-offs
        and stock that never gets used are the signs worth asking about.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Institution</th>
              <th>Received</th>
              <th>In stock</th>
              <th title={`Stock divided by transfusions per day over the last ${USAGE_WINDOW_DAYS} days`}>
                Stock lasts
              </th>
              <th>Transfused</th>
              <th>Expired</th>
              <th title="Discarded for a reason other than expiry">Written off</th>
              <th title="Past expiry, still held, no transfusion or discard recorded">Unaccounted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const writeOffRate = row.received ? row.writtenOff / row.received : 0;
              return (
                <tr key={row.address}>
                  <td>
                    <strong>{row.name}</strong>
                    <span className="muted block">{roleNames[row.role]}</span>
                  </td>
                  <td>{row.received}</td>
                  <td>{row.inStock}</td>
                  <td>{stockDays(row)}</td>
                  <td>{row.transfused}</td>
                  <td>{row.expired}</td>
                  <td className={writeOffRate > WRITE_OFF_ALERT ? "flag" : ""}>
                    {row.writtenOff} <span className="muted">({percent(row.writtenOff, row.received)})</span>
                  </td>
                  <td className={row.overdue.length ? "flag" : ""}>
                    {row.overdue.length > 0 ? (
                      <button className="link" type="button" onClick={() => setOpen(open === row.address ? null : row.address)}>
                        {row.overdue.length} units
                      </button>
                    ) : (
                      0
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {open && (
        <div className="overdue">
          <h3>Unaccounted units at {ledger.institutions.get(open)?.name}</h3>
          <div className="examples">
            {rows
              .find((r) => r.address === open)!
              .overdue.map((id) => (
                <button key={id} className="chip mono" type="button" onClick={() => onLookUp(id)}>
                  {shortId(id)}
                </button>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}
