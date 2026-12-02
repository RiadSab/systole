# Systole

A public ledger of blood units. Blood centres and hospitals sign every step of a unit's
life (collected, dispatched, signed for or refused, transfused, discarded) on an EVM chain, and anyone can check a
unit's history or spot institutions whose records do not add up.

This first version is simulated for the Casablanca-Settat region of Morocco. The regions
and institution types are real; the behaviour is invented and the misbehaving clinic is
fictional.

## What is on the chain

Only institutions and random unit IDs. No donor, patient or staff data is stored. A unit
ID is printed on the donor's receipt and on the bag label.

The contract (`contracts/src/BloodLedger.sol`) enforces:

- only the registry authority (the AMSD in the simulation) registers institutions;
- only blood centres record new units, and every unit ID is used once;
- only the current holder can dispatch, transfuse or discard a unit;
- a dispatched unit stays the sender's responsibility until the named recipient signs
  for it or refuses it; a refused unit returns to the sender's stock, and nobody can use
  or discard a unit while it is in transit;
- only hospitals transfuse, and never after expiry;
- an expired unit cannot be sent on;
- "expired" is accepted as a discard reason only after the real expiry date.

## Layout

| Folder | What it is |
|---|---|
| `contracts/` | Foundry project: the contract and its tests |
| `simulator/` | TypeScript + viem script that plays 60 days against a local anvil chain |
| `portal/` | React + Vite citizen portal that rebuilds everything from the chain's event logs |

## Run it

Requirements: Foundry and Node 22.

```bash
git submodule update --init
```

```bash
anvil
```

Start MongoDB and install the institution servers once:

```bash
docker compose up -d
```

```bash
cd server && npm install
```

In a second terminal:

```bash
cd simulator && npm install && npm run simulate
```

The simulator plays the AMSD: it deploys the contract and registers a regional
transfusion centre, a CHU and a fictional clinic. It then starts the three institution
servers (ports 4001–4003), creates a simulation staff member for each, and runs 60 days.
Every institution step goes over HTTP to that institution's server, which signs it and
writes its audit log in MongoDB. The CHU signs for deliveries, refuses a few
(broken cold chain), uses its stock and discards expired units honestly. The clinic
leaves some deliveries unsigned, records a few transfusions, writes many units off as
"damaged" and records nothing for the rest. On day 10 it also tries to cheat through its server; each
attempt is refused, printed, and logged as failed in its audit log. The script writes `portal/public/deployment.json`.

Then start the portal:

```bash
cd portal && npm install && npm run dev
```

Open http://localhost:5173. The portal has three pages:

- **Check a unit**: type or scan (phone camera) a unit ID and get one sentence saying what
  happened to it, its timeline, and a "Proof on the chain" section with each step's block and
  transaction. A warning says what the citizen can do about it. Demo units from the
  simulation are offered. A unit links directly as `#/unit/0x…`, which is what receipt QR
  codes open.
- **Institutions**: a summary of which institutions show warning signs, the table (cards on
  a phone), and what each warning sign means. Each institution has its own page
  (`#/institution/0x…`) with week-by-week charts of its write-off rate against its peers,
  and of units received against units transfused.
- **How it works**: what the record proves and does not, and the contract, node and blocks
  to check it yourself.

The portal is in Arabic (right to left), French and English; the choice is remembered in the
browser. The camera needs a secure origin, so scanning works on `localhost` or over HTTPS.

## Institution servers

Each institution runs its own Express server. It holds that institution's key, signs its
transactions and keeps private data in its own MongoDB database: staff, an audit log of
who did what, and donor or patient references. Citizens never go through these servers;
the portal reads the chain directly.

The simulator starts and stops these servers itself. To run one by hand, run the
simulator once first, so the contract is deployed and the institutions are registered.

Create a staff member for an institution. The token is printed once:

```bash
npm run chu:add-staff -- "Test Nurse" nurse
```

Start a server (`centre` on port 4001, `chu` on 4002, `clinic` on 4003):

```bash
npm run chu
```

Every request needs `Authorization: Bearer <token>`.

| Method and path | Body | Contract call |
|---|---|---|
| `POST /units` | `{ component, bloodGroup, donorRef }` | `collect` (blood centre) |
| `POST /units/:id/dispatch` | `{ to }` | `dispatch` |
| `POST /units/:id/receipt` | | `confirmReceipt` |
| `POST /units/:id/rejection` | | `rejectDelivery` |
| `POST /units/:id/transfusion` | `{ patientFileRef }` | `transfuse` |
| `POST /units/:id/discard` | `{ reason }` | `discard` |
| `GET /units/:id` | | current state from the chain |
| `GET /inbox` | | deliveries waiting for this institution's signature |
| `GET /stock` | | units this institution holds |
| `GET /actions` | | latest 50 audit log entries |
| `GET /units/:id/donation-receipt` | | printable donor receipt (HTML) with a QR code to the portal |

Components: `RedCells`, `Platelets`, `Plasma`. Blood groups: `O+`, `O-`, `A+`, `A-`, `B+`,
`B-`, `AB+`, `AB-`. Discard reasons: `Expired`, `Damaged`, `FailedTest`, `Other`.
Contract errors come back as `{ "error": "<name>" }` with 403, 404, 409 or 422.
Receipt QR codes link to `PORTAL_URL` (default `http://localhost:5173`).

## Tests

```bash
cd contracts && forge test
```

## Not built yet

Two-person discards, a separate lab role, recalls, private
record commitments for inspectors, institution servers with per-staff login,
a multisig registry, and deployment to a testnet or consortium chain.
