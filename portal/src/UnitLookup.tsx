import { useState, type FormEvent } from "react";
import type { Hex } from "viem";
import {
  bloodGroupNames,
  componentNames,
  discardReasonNames,
  formatDate,
  institutionName,
  isOverdue,
  normaliseUnitId,
  type Ledger,
  type Step,
  type Unit,
} from "./ledger";

const exampleLabels: Record<string, string> = {
  transfusedAtChu: "Transfused",
  expiredAtChu: "Expired, discarded",
  damagedAtClinic: "Written off as damaged",
  divertedAtClinic: "No outcome recorded",
};

export function UnitLookup({ ledger, query, onQuery }: { ledger: Ledger; query: string; onQuery: (q: string) => void }) {
  const [draft, setDraft] = useState(query);
  const id = normaliseUnitId(query);
  const unit = id ? ledger.units.get(id) : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    onQuery(draft);
  }

  function pick(example: Hex) {
    setDraft(example);
    onQuery(example);
  }

  return (
    <section className="card">
      <h2>Check a blood unit</h2>
      <p className="muted">Enter the unit ID printed on a donation receipt or a bag label.</p>
      <form onSubmit={submit} className="lookup">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="0x…"
          spellCheck={false}
          aria-label="Unit ID"
        />
        <button type="submit">Check</button>
      </form>

      <div className="examples">
        <span className="muted">Examples from the simulation:</span>
        {Object.entries(ledger.deployment.examples).map(([label, example]) => (
          <button key={label} className="chip" type="button" onClick={() => pick(example)}>
            {exampleLabels[label] ?? label}
          </button>
        ))}
      </div>

      {query && !id && <p className="alert">That is not a valid unit ID (it should be 64 hexadecimal characters).</p>}
      {id && !unit && (
        <p className="alert">
          This ID is not on the ledger. No registered blood centre recorded a unit with this label, so a bag carrying
          it did not come from the public blood system.
        </p>
      )}
      {unit && <UnitHistory ledger={ledger} unit={unit} />}
    </section>
  );
}

function UnitHistory({ ledger, unit }: { ledger: Ledger; unit: Unit }) {
  const overdue = isOverdue(unit, ledger.now);
  return (
    <div className="history">
      <div className="facts">
        <span className="badge">{bloodGroupNames[unit.bloodGroup]}</span>
        <span>{componentNames[unit.component]}</span>
        <span className="muted">expires {formatDate(unit.expiresAt)}</span>
        <StatusBadge unit={unit} overdue={overdue} />
      </div>

      <ol className="timeline">
        {unit.steps.map((step, i) => (
          <li key={i}>
            <time>{formatDate(step.at)}</time>
            <span>{describe(ledger, step)}</span>
            <span className="muted block">block {step.block.toString()}</span>
          </li>
        ))}
      </ol>

      {overdue && (
        <p className="alert">
          This unit expired on {formatDate(unit.expiresAt)} while held by {institutionName(ledger, unit.holder)}, and
          no transfusion or discard was ever recorded. Its whereabouts are unaccounted for.
        </p>
      )}
    </div>
  );
}

function StatusBadge({ unit, overdue }: { unit: Unit; overdue: boolean }) {
  if (overdue) return <span className="status warn">Unaccounted for</span>;
  if (unit.status === "available") return <span className="status">In stock</span>;
  if (unit.status === "transfused") return <span className="status ok">Transfused</span>;
  return <span className="status">Discarded</span>;
}

function describe(ledger: Ledger, step: Step) {
  const name = (a: Parameters<typeof institutionName>[1]) => institutionName(ledger, a);
  switch (step.kind) {
    case "collected":
      return `Collected and released by ${name(step.by)}`;
    case "transferred":
      return `Sent from ${name(step.from)} to ${name(step.to)}`;
    case "transfused":
      return `Transfused at ${name(step.by)}`;
    case "discarded":
      return `Discarded by ${name(step.by)}: ${discardReasonNames[step.reason].toLowerCase()}`;
  }
}
