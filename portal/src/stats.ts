// Per-institution counts and warning signs, all computed from the public ledger.

import type { Address, Hex } from "viem";
import { DISCARD_EXPIRED, isOverdue, isStuck, type Ledger } from "./ledger";

export const DAY = 86_400;
export const USAGE_WINDOW_DAYS = 14;
/** Write-offs other than expiry above this share of received units are flagged. */
export const WRITE_OFF_ALERT = 0.1;

export interface Row {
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

export type Warning = "unsigned" | "writtenOff" | "unaccounted";

export function buildRows(ledger: Ledger): Row[] {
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

export const writeOffRate = (row: Row) => (row.received ? row.writtenOff / row.received : 0);

export function warningsFor(row: Row): Warning[] {
  const warnings: Warning[] = [];
  if (row.unsigned.length) warnings.push("unsigned");
  if (writeOffRate(row) > WRITE_OFF_ALERT) warnings.push("writtenOff");
  if (row.overdue.length) warnings.push("unaccounted");
  return warnings;
}

export function percent(part: number, whole: number) {
  return whole === 0 ? "–" : `${Math.round((100 * part) / whole)}%`;
}

/** How many days the current stock lasts at the institution's own recent transfusion rate. */
export function stockDays(row: Row) {
  if (row.role !== 2) return "–";
  const perDay = row.recentTransfusions / USAGE_WINDOW_DAYS;
  return perDay === 0 ? (row.inStock > 0 ? "∞" : "–") : `${Math.round(row.inStock / perDay)} d`;
}
