import { useI18n } from "./i18n";
import type { Ledger } from "./ledger";

export function About({ ledger }: { ledger: Ledger }) {
  const { t, date } = useI18n();
  const { deployment } = ledger;
  return (
    <>
      <section className="card prose">
        <h2>{t("nav.about")}</h2>
        <p>{t("about.p1")}</p>
        <p>{t("about.p2")}</p>
        <p>{t("about.p3")}</p>
        <p>{t("about.p4")}</p>
      </section>

      <section className="card prose">
        <h2>{t("about.provesTitle")}</h2>
        <h3>{t("about.proves")}</h3>
        <ul>
          <li>{t("about.proves1")}</li>
          <li>{t("about.proves2")}</li>
          <li>{t("about.proves3")}</li>
        </ul>
        <h3>{t("about.notProves")}</h3>
        <ul>
          <li>{t("about.notProves1")}</li>
          <li>{t("about.notProves2")}</li>
        </ul>
      </section>

      <section className="card prose">
        <h2>{t("about.checkTitle")}</h2>
        <p>{t("about.checkText")}</p>
        <dl className="details">
          <dt>{t("about.contract")}</dt>
          <dd className="mono">{deployment.address}</dd>
          <dt>{t("about.chainId")}</dt>
          <dd>{deployment.chainId}</dd>
          <dt>{t("about.node")}</dt>
          <dd className="mono">{deployment.rpcUrl}</dd>
          <dt>{t("about.deployBlock")}</dt>
          <dd>{deployment.deployBlock}</dd>
          <dt>{t("about.latestBlock")}</dt>
          <dd>{ledger.latestBlock.toString()}</dd>
          <dt>{t("about.chainDate")}</dt>
          <dd>{date(ledger.now)}</dd>
          <dt>{t("about.units")}</dt>
          <dd>{ledger.units.size}</dd>
        </dl>
      </section>
    </>
  );
}
