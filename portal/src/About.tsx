import { formatDate, type Ledger } from "./ledger";

export function About({ ledger }: { ledger: Ledger }) {
  const { deployment } = ledger;
  return (
    <>
      <section className="card prose">
        <h2>How it works</h2>
        <p>
          Every blood unit gets a random ID when a blood centre records it. From then on, each institution that handles
          the unit records what it did: dispatching it, signing for a delivery, refusing it, transfusing it or
          discarding it.
        </p>
        <p>
          Each record is signed with the institution's own key and added to a shared ledger (a blockchain). Once a
          record is added, nobody can change or delete it: not the institution that wrote it, and not the health
          authority.
        </p>
        <p>
          This portal reads the ledger directly from a node. It has no server or database of its own, so what you see
          is exactly what the institutions signed.
        </p>
        <p>Donor and patient identities never go on the ledger. Each institution keeps them in its own private records.</p>
      </section>

      <section className="card prose">
        <h2>What the record proves, and what it does not</h2>
        <h3>It proves</h3>
        <ul>
          <li>which institution recorded each step, and when;</li>
          <li>that a bag whose ID is not on the ledger did not come from a registered blood centre;</li>
          <li>that a delivery was never signed for, or that a unit expired with no outcome recorded.</li>
        </ul>
        <h3>It does not prove</h3>
        <ul>
          <li>
            that a recorded step really happened. An institution could record a transfusion that never took place, so
            the portal also looks for patterns, such as unusually many units written off;
          </li>
          <li>anything about what an institution never records.</li>
        </ul>
      </section>

      <section className="card prose">
        <h2>Check it yourself</h2>
        <p>
          Anyone running a node of this chain can read the same events from the contract below, starting at its
          deployment block, and rebuild every number on this site.
        </p>
        <dl className="details">
          <dt>Contract</dt>
          <dd className="mono">{deployment.address}</dd>
          <dt>Chain ID</dt>
          <dd>{deployment.chainId}</dd>
          <dt>Node read by this portal</dt>
          <dd className="mono">{deployment.rpcUrl}</dd>
          <dt>Deployment block</dt>
          <dd>{deployment.deployBlock}</dd>
          <dt>Latest block</dt>
          <dd>{ledger.latestBlock.toString()}</dd>
          <dt>Chain date</dt>
          <dd>{formatDate(ledger.now)}</dd>
          <dt>Units recorded</dt>
          <dd>{ledger.units.size}</dd>
        </dl>
      </section>
    </>
  );
}
