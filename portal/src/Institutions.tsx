import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { DISCARD_EXPIRED, isOverdue, isStuck, roleNames, shortId, type Ledger } from "./ledger";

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
  /** Delivered to this institution and never signed for or refused. */
  unsigned: Hex[];
  refused: number;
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
      unsigned: [],
      refused: 0,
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
      if (step.kind === "received") rows.get(step.to)!.received++;
      if (step.kind === "rejected") rows.get(step.to)!.refused++;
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
    if (isStuck(unit, ledger.now)) rows.get(unit.recipient!)!.unsigned.push(unit.id);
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
  const [open, setOpen] = useState<{ address: Address; list: "overdue" | "unsigned" } | null>(null);
  const toggle = (address: Address, list: "overdue" | "unsigned") =>
    setOpen(open?.address === address && open.list === list ? null : { address, list });
  const openRow = open && rows.find((r) => r.address === open.address);

  return (
    <section className="card">
      <h2>Institutions</h2>
      <p className="muted">
        Every count comes from records the institution signed itself. Deliveries never signed for, units past expiry
        with no outcome, write-offs and stock that never gets used are the signs worth asking about.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Institution</th>
              <th title="Deliveries signed for (units collected, for a blood centre)">Received</th>
              <th title="Deliveries refused on arrival and sent back">Refused</th>
              <th title="Delivered to this institution, not signed for or refused within 24 hours">Unsigned</th>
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
                  <td>{row.refused}</td>
                  <td className={row.unsigned.length ? "flag" : ""}>
                    <ListToggle count={row.unsigned.length} onClick={() => toggle(row.address, "unsigned")} />
                  </td>
                  <td>{row.inStock}</td>
                  <td>{stockDays(row)}</td>
                  <td>{row.transfused}</td>
                  <td>{row.expired}</td>
                  <td className={writeOffRate > WRITE_OFF_ALERT ? "flag" : ""}>
                    {row.writtenOff} <span className="muted">({percent(row.writtenOff, row.received)})</span>
                  </td>
                  <td className={row.overdue.length ? "flag" : ""}>
                    <ListToggle count={row.overdue.length} onClick={() => toggle(row.address, "overdue")} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {open && openRow && (
        <div className="overdue">
          <h3>
            {open.list === "overdue" ? "Unaccounted units at" : "Deliveries never signed for by"} {openRow.name}
          </h3>
          <div className="examples">
            {openRow[open.list].map((id) => (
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

function ListToggle({ count, onClick }: { count: number; onClick: () => void }) {
  if (count === 0) return <>0</>;
  return (
    <button className="link" type="button" onClick={onClick}>
      {count} units
    </button>
  );
}
