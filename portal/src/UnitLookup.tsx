import { useState, type FormEvent } from "react";
import {
  bloodGroupNames,
  componentNames,
  daysBetween,
  DISCARD_EXPIRED,
  discardReasonNames,
  formatDate,
  formatDateTime,
  institutionName,
  isOverdue,
  isStuck,
  normaliseUnitId,
  type Ledger,
  type Step,
  type Unit,
} from "./ledger";
import { ReportBox } from "./ReportBox";
import { unitHref } from "./route";
import { Scanner } from "./Scanner";

const exampleLabels: Record<string, string> = {
  transfusedAtChu: "Transfused",
  expiredAtChu: "Expired, discarded",
  damagedAtClinic: "Written off as damaged",
  divertedAtClinic: "No outcome recorded",
  rejectedByChu: "Refused on delivery",
  unsignedAtClinic: "Never signed for",
};

const stepLabels: Record<Step["kind"], string> = {
  collected: "Collected",
  dispatched: "Dispatched",
  received: "Signed for",
  rejected: "Refused",
  transfused: "Transfused",
  discarded: "Discarded",
};

interface Answer {
  tone: "ok" | "neutral" | "warn";
  text: string;
  detail?: string;
}

export function UnitLookup({ ledger, query }: { ledger: Ledger; query: string }) {
  const [draft, setDraft] = useState(query);
  const [scanning, setScanning] = useState(false);
  const [notSystole, setNotSystole] = useState(false);
  const id = normaliseUnitId(query);
  const unit = id ? ledger.units.get(id) : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    window.location.hash = draft.trim() ? unitHref(draft.trim()) : "#/";
  }

  /** A receipt QR code holds a portal link; a bag label may hold the bare ID. Either way, find the ID. */
  function scanned(text: string) {
    const found = text.match(/0x[0-9a-fA-F]{64}/);
    setScanning(false);
    setNotSystole(!found);
    if (found) window.location.hash = unitHref(found[0]);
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
        <button type="button" className="secondary" onClick={() => setScanning(!scanning)}>
          Scan
        </button>
      </form>
      {scanning && <Scanner onFound={scanned} onClose={() => setScanning(false)} />}
      {notSystole && <p className="alert">This QR code does not contain a Systole unit ID.</p>}

      {Object.keys(ledger.deployment.examples).length > 0 && (
        <div className="demo">
          <p>
            <strong>Demo</strong> <span className="muted">Units from the simulation, one for each kind of result:</span>
          </p>
          <div className="examples">
            {Object.entries(ledger.deployment.examples).map(([label, example]) => (
              <a key={label} className="chip" href={unitHref(example)}>
                {exampleLabels[label] ?? label}
              </a>
            ))}
          </div>
        </div>
      )}

      {query && !id && <p className="alert">That is not a valid unit ID (it should be 64 hexadecimal characters).</p>}
      {id && !unit && (
        <Headline
          answer={{
            tone: "warn",
            text: "Warning: this ID is not on the ledger.",
            detail:
              "No registered blood centre recorded a unit with this ID, so a bag carrying it did not come from the public blood system.",
          }}
        />
      )}
      {id && !unit && <ReportBox subject={`Systole: unknown unit ${id}`} quote="the ID printed on the bag" />}
      {unit && <UnitHistory ledger={ledger} unit={unit} />}
    </section>
  );
}

function Headline({ answer }: { answer: Answer }) {
  return (
    <div className={`headline ${answer.tone}`} role={answer.tone === "warn" ? "alert" : undefined}>
      <p>
        <span aria-hidden="true">{answer.tone === "warn" ? "⚠ " : answer.tone === "ok" ? "✓ " : ""}</span>
        {answer.text}
      </p>
      {answer.detail && <p className="detail">{answer.detail}</p>}
    </div>
  );
}

function UnitHistory({ ledger, unit }: { ledger: Ledger; unit: Unit }) {
  const answer = answerFor(ledger, unit);
  return (
    <div className="history">
      <Headline answer={answer} />
      {answer.tone === "warn" && <ReportBox subject={`Systole: unit ${unit.id}`} quote="the unit ID" />}

      <div className="facts">
        <span className="badge">{bloodGroupNames[unit.bloodGroup]}</span>
        <span>{componentNames[unit.component]}</span>
        <span className="muted">expires {formatDate(unit.expiresAt)}</span>
      </div>

      <ol className="timeline">
        {unit.steps.map((step, i) => (
          <li key={i}>
            <time>{formatDateTime(step.at)}</time>
            <span>{describe(ledger, step)}</span>
          </li>
        ))}
      </ol>

      <details className="proof">
        <summary>Proof on the chain</summary>
        <p className="muted">
          Each step is a transaction signed by the institution named in it, stored in contract{" "}
          <span className="mono">{ledger.deployment.address}</span>. Anyone can look these up on a node: see{" "}
          <a href="#/about">How it works</a>.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Step</th>
                <th>Block</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {unit.steps.map((step, i) => (
                <tr key={i}>
                  <td>{stepLabels[step.kind]}</td>
                  <td>{step.block.toString()}</td>
                  <td className="mono">{step.tx}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** One sentence that answers "what happened to this unit?", before the details. */
function answerFor(ledger: Ledger, unit: Unit): Answer {
  const name = (a: Parameters<typeof institutionName>[1]) => institutionName(ledger, a);
  const last = unit.steps[unit.steps.length - 1];

  if (isOverdue(unit, ledger.now)) {
    return {
      tone: "warn",
      text: `Warning: this unit expired on ${formatDate(unit.expiresAt)} at ${name(unit.holder)}, and nothing has been recorded since.`,
      detail: "No transfusion or discard was ever recorded, so where the unit went is unaccounted for.",
    };
  }
  if (isStuck(unit, ledger.now)) {
    return {
      tone: "warn",
      text: `Warning: ${name(unit.recipient!)} never signed for this unit.`,
      detail: `${name(unit.holder)} dispatched it on ${formatDate(unit.dispatchedAt!)}, ${daysBetween(unit.dispatchedAt!, ledger.now)} days ago, and it has been neither signed for nor refused. Either the delivery never arrived, or it was taken in without being recorded.`,
    };
  }
  if (last.kind === "transfused") {
    return { tone: "ok", text: `This unit was transfused at ${name(last.by)} on ${formatDate(last.at)}.` };
  }
  if (last.kind === "discarded") {
    return last.reason === DISCARD_EXPIRED
      ? { tone: "neutral", text: `This unit expired and was discarded by ${name(last.by)} on ${formatDate(last.at)}.` }
      : {
          tone: "neutral",
          text: `This unit was discarded by ${name(last.by)} on ${formatDate(last.at)}: ${discardReasonNames[last.reason].toLowerCase()}.`,
        };
  }
  if (unit.status === "in-transit") {
    return {
      tone: "neutral",
      text: `This unit is on its way from ${name(unit.holder)} to ${name(unit.recipient!)}. It was dispatched on ${formatDate(unit.dispatchedAt!)}.`,
    };
  }
  return {
    tone: "neutral",
    text: `This unit is in stock at ${name(unit.holder)} and can be used until ${formatDate(unit.expiresAt)}.`,
  };
}

function describe(ledger: Ledger, step: Step) {
  const name = (a: Parameters<typeof institutionName>[1]) => institutionName(ledger, a);
  switch (step.kind) {
    case "collected":
      return `Collected and released by ${name(step.by)}`;
    case "dispatched":
      return `Dispatched by ${name(step.from)} to ${name(step.to)}`;
    case "received":
      return `Signed for by ${name(step.to)}`;
    case "rejected":
      return `Refused on delivery by ${name(step.to)}; back in ${name(step.from)}'s stock`;
    case "transfused":
      return `Transfused at ${name(step.by)}`;
    case "discarded":
      return `Discarded by ${name(step.by)}: ${discardReasonNames[step.reason].toLowerCase()}`;
  }
}
