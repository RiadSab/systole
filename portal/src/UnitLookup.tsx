import { useState, type FormEvent } from "react";
import { useI18n, type I18n } from "./i18n";
import type { Key } from "./lang/en";
import {
  bloodGroupNames,
  daysBetween,
  DISCARD_EXPIRED,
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

interface Answer {
  tone: "ok" | "neutral" | "warn";
  text: string;
  detail?: string;
}

export function UnitLookup({ ledger, query }: { ledger: Ledger; query: string }) {
  const { t } = useI18n();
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
      <h2>{t("check.title")}</h2>
      <p className="muted">{t("check.hint")}</p>
      <form onSubmit={submit} className="lookup">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="0x…"
          spellCheck={false}
          dir="ltr"
          aria-label={t("check.idLabel")}
        />
        <button type="submit">{t("check.button")}</button>
        <button type="button" className="secondary" onClick={() => setScanning(!scanning)}>
          {t("check.scan")}
        </button>
      </form>
      {scanning && <Scanner onFound={scanned} onClose={() => setScanning(false)} />}
      {notSystole && <p className="alert">{t("check.notSystole")}</p>}

      {Object.keys(ledger.deployment.examples).length > 0 && (
        <div className="demo">
          <p>
            <strong>{t("demo.title")}</strong> <span className="muted">{t("demo.hint")}</span>
          </p>
          <div className="examples">
            {Object.entries(ledger.deployment.examples).map(([label, example]) => (
              <a key={label} className="chip" href={unitHref(example)}>
                {t(`example.${label}` as Key)}
              </a>
            ))}
          </div>
        </div>
      )}

      {query && !id && <p className="alert">{t("check.invalid")}</p>}
      {id && !unit && (
        <>
          <Headline answer={{ tone: "warn", text: t("answer.notFound"), detail: t("answer.notFoundDetail") }} />
          <ReportBox subject={t("report.subjectUnknown", { id })} quote={t("report.quoteBag")} />
        </>
      )}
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
  const i18n = useI18n();
  const { t, date, dateTime } = i18n;
  const answer = answerFor(i18n, ledger, unit);
  return (
    <div className="history">
      <Headline answer={answer} />
      {answer.tone === "warn" && <ReportBox subject={t("report.subjectUnit", { id: unit.id })} quote={t("report.quoteUnit")} />}

      <div className="facts">
        <span className="badge" dir="ltr">
          {bloodGroupNames[unit.bloodGroup]}
        </span>
        <span>{t(`component.${unit.component}` as Key)}</span>
        <span className="muted">{t("unit.expires", { date: date(unit.expiresAt) })}</span>
      </div>

      <ol className="timeline">
        {unit.steps.map((step, i) => (
          <li key={i}>
            <time>{dateTime(step.at)}</time>
            <span>{describe(i18n, ledger, step)}</span>
          </li>
        ))}
      </ol>

      <details className="proof">
        <summary>{t("proof.title")}</summary>
        <p className="muted">
          {t("proof.text")} <span className="mono">{ledger.deployment.address}</span>
        </p>
        <p>
          <a href="#/about">{t("proof.checkYourself")}</a>
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("proof.step")}</th>
                <th>{t("proof.block")}</th>
                <th>{t("proof.tx")}</th>
              </tr>
            </thead>
            <tbody>
              {unit.steps.map((step, i) => (
                <tr key={i}>
                  <td>{t(`kind.${step.kind}` as Key)}</td>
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

const reason = (t: I18n["t"], value: number) => t(`reason.${value}` as Key);

/** One sentence that answers "what happened to this unit?", before the details. */
function answerFor({ t, date }: I18n, ledger: Ledger, unit: Unit): Answer {
  const name = (a: Parameters<typeof institutionName>[1]) => institutionName(ledger, a);
  const last = unit.steps[unit.steps.length - 1];

  if (isOverdue(unit, ledger.now)) {
    return {
      tone: "warn",
      text: t("answer.overdue", { date: date(unit.expiresAt), holder: name(unit.holder) }),
      detail: t("answer.overdueDetail"),
    };
  }
  if (isStuck(unit, ledger.now)) {
    return {
      tone: "warn",
      text: t("answer.stuck", { to: name(unit.recipient!) }),
      detail: t("answer.stuckDetail", {
        from: name(unit.holder),
        date: date(unit.dispatchedAt!),
        days: t("days", { n: daysBetween(unit.dispatchedAt!, ledger.now) }),
      }),
    };
  }
  if (last.kind === "transfused") {
    return { tone: "ok", text: t("answer.transfused", { name: name(last.by), date: date(last.at) }) };
  }
  if (last.kind === "discarded") {
    return last.reason === DISCARD_EXPIRED
      ? { tone: "neutral", text: t("answer.expired", { name: name(last.by), date: date(last.at) }) }
      : {
          tone: "neutral",
          text: t("answer.discarded", { name: name(last.by), date: date(last.at), reason: reason(t, last.reason) }),
        };
  }
  if (unit.status === "in-transit") {
    return {
      tone: "neutral",
      text: t("answer.inTransit", { from: name(unit.holder), to: name(unit.recipient!), date: date(unit.dispatchedAt!) }),
    };
  }
  return { tone: "neutral", text: t("answer.inStock", { name: name(unit.holder), date: date(unit.expiresAt) }) };
}

function describe({ t }: I18n, ledger: Ledger, step: Step) {
  const name = (a: Parameters<typeof institutionName>[1]) => institutionName(ledger, a);
  switch (step.kind) {
    case "collected":
      return t("step.collected", { name: name(step.by) });
    case "dispatched":
      return t("step.dispatched", { from: name(step.from), to: name(step.to) });
    case "received":
      return t("step.received", { name: name(step.to) });
    case "rejected":
      return t("step.rejected", { to: name(step.to), from: name(step.from) });
    case "transfused":
      return t("step.transfused", { name: name(step.by) });
    case "discarded":
      return t("step.discarded", { name: name(step.by), reason: reason(t, step.reason) });
  }
}
