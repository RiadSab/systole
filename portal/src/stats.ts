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

/** How many days the current stock lasts at the hospital's own recent transfusion rate; null when it does not apply. */
export function stockDays(row: Row): number | "∞" | null {
  if (row.role !== 2) return null;
  const perDay = row.recentTransfusions / USAGE_WINDOW_DAYS;
  if (perDay === 0) return row.inStock > 0 ? "∞" : null;
  return Math.round(row.inStock / perDay);
}

export const WEEK = 7 * DAY;

export interface Weekly {
  /** Start time of each week, from the first collection on the ledger. */
  starts: number[];
  received: number[];
  writtenOff: number[];
  transfused: number[];
}

/** Week-by-week counts for a group of institutions (one, or all its peers). */
export function weekly(ledger: Ledger, addresses: Address[]): Weekly {
  const units = [...ledger.units.values()];
  const start = Math.min(...units.map((u) => u.collectedAt));
  const count = units.length ? Math.floor((ledger.now - start) / WEEK) + 1 : 0;
  const zeros = () => Array.from({ length: count }, () => 0);
  const result: Weekly = {
    starts: Array.from({ length: count }, (_, i) => start + i * WEEK),
    received: zeros(),
    writtenOff: zeros(),
    transfused: zeros(),
  };
  const mine = new Set(addresses);

  for (const unit of units) {
    for (const step of unit.steps) {
      const week = Math.floor((step.at - start) / WEEK);
      if (step.kind === "collected" && mine.has(step.by)) result.received[week]++;
      if (step.kind === "received" && mine.has(step.to)) result.received[week]++;
      if (step.kind === "transfused" && mine.has(step.by)) result.transfused[week]++;
      if (step.kind === "discarded" && step.reason !== DISCARD_EXPIRED && mine.has(step.by)) result.writtenOff[week]++;
    }
  }
  return result;
}

/** Write-offs as a percentage of units received, week by week; empty weeks have no value. */
export const weeklyWriteOffRate = (w: Weekly) =>
  w.received.map((received, i) => (received ? (100 * w.writtenOff[i]) / received : null));
