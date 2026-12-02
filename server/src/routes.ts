import { randomBytes } from "node:crypto";
import { Router, type Response } from "express";
import { isAddress, type Hex } from "viem";
import { account, events, publicClient, read, revertName, send } from "./chain.js";
import { config } from "./config.js";
import { actions, records, type PrivateRecord, type Staff } from "./db.js";
import { receiptHtml } from "./receipt.js";

// Names in contract enum order.
const components = ["RedCells", "Platelets", "Plasma"];
const bloodGroups = ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"];
const discardReasons = ["Expired", "Damaged", "FailedTest", "Other"];
const statuses = ["None", "Available", "InTransit", "Transfused", "Discarded"];

const DAY = 86_400;
const shelfLifeDays: Record<string, number> = { RedCells: 42, Platelets: 5, Plasma: 365 };

/** HTTP status for each contract error. Anything else is a 400. */
const statusForError: Record<string, number> = {
  WrongRole: 403,
  NotHolder: 403,
  NotRecipient: 403,
  UnknownUnit: 404,
  UnitExists: 409,
  NotAvailable: 409,
  NotInTransit: 409,
  UnitExpired: 422,
  NotYetExpired: 422,
  InvalidExpiry: 422,
  UnknownRecipient: 422,
  SelfTransfer: 422,
};

const isUnitId = (value: string): value is Hex => /^0x[0-9a-fA-F]{64}$/.test(value);

export const routes = Router();

/**
 * Records one step of a unit's life: logs it as pending, sends the transaction,
 * then marks it confirmed (and saves the private record, if any) or failed.
 */
async function record(
  res: Response,
  kind: string,
  unitId: Hex,
  functionName: string,
  args: unknown[],
  privateRecord?: Pick<PrivateRecord, "kind" | "ref">,
) {
  const member = res.locals.staff as Staff;
  const { insertedId } = await actions.insertOne({
    staffId: member._id!,
    staffName: member.name,
    unitId,
    kind,
    status: "pending",
    createdAt: new Date(),
  });

  try {
    const tx = await send(functionName, args);
    await actions.updateOne({ _id: insertedId }, { $set: { status: "confirmed", ...tx } });
    if (privateRecord) {
      await records.insertOne({ ...privateRecord, unitId, staffId: member._id!, createdAt: new Date() });
    }
    res.status(201).json({ unitId, ...tx });
  } catch (err) {
    const error = revertName(err);
    await actions.updateOne({ _id: insertedId }, { $set: { status: "failed", error: error ?? "Transaction failed" } });
    if (!error) throw err;
    res.status(statusForError[error] ?? 400).json({ error });
  }
}

function badRequest(res: Response, error: string) {
  res.status(400).json({ error });
}

// A blood centre records a new unit. Body: { component, bloodGroup, donorRef }.
routes.post("/units", async (req, res) => {
  const { component, bloodGroup, donorRef } = req.body ?? {};
  if (!components.includes(component)) return badRequest(res, `component must be one of ${components.join(", ")}`);
  if (!bloodGroups.includes(bloodGroup)) return badRequest(res, `bloodGroup must be one of ${bloodGroups.join(", ")}`);
  if (typeof donorRef !== "string" || !donorRef) return badRequest(res, "donorRef is required");

  // Expiry is counted from chain time, which the simulator moves forward.
  const now = Number((await publicClient.getBlock()).timestamp);
  const expiresAt = BigInt(now + shelfLifeDays[component] * DAY);
  const unitId = `0x${randomBytes(32).toString("hex")}` as Hex;

  await record(
    res,
    "collect",
    unitId,
    "collect",
    [unitId, components.indexOf(component), bloodGroups.indexOf(bloodGroup), expiresAt],
    { kind: "donor", ref: donorRef },
  );
});

// Body: { to } — the receiving institution's address.
routes.post("/units/:id/dispatch", async (req, res) => {
  const { id } = req.params;
  const { to } = req.body ?? {};
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  if (typeof to !== "string" || !isAddress(to)) return badRequest(res, "to must be an address");
  await record(res, "dispatch", id, "dispatch", [id, to]);
});

routes.post("/units/:id/receipt", async (req, res) => {
  const { id } = req.params;
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  await record(res, "receipt", id, "confirmReceipt", [id]);
});

routes.post("/units/:id/rejection", async (req, res) => {
  const { id } = req.params;
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  await record(res, "rejection", id, "rejectDelivery", [id]);
});

// Body: { patientFileRef } — kept in this database only.
routes.post("/units/:id/transfusion", async (req, res) => {
  const { id } = req.params;
  const { patientFileRef } = req.body ?? {};
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  if (typeof patientFileRef !== "string" || !patientFileRef) return badRequest(res, "patientFileRef is required");
  await record(res, "transfusion", id, "transfuse", [id], { kind: "patient", ref: patientFileRef });
});

// Body: { reason } — one of Expired, Damaged, FailedTest, Other.
routes.post("/units/:id/discard", async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body ?? {};
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  if (!discardReasons.includes(reason)) return badRequest(res, `reason must be one of ${discardReasons.join(", ")}`);
  await record(res, "discard", id, "discard", [id, discardReasons.indexOf(reason)]);
});

// ------------------------------------------------------------------ reads

interface ChainUnit {
  status: number;
  component: number;
  bloodGroup: number;
  holder: string;
  recipient: string;
  collectedAt: bigint;
  expiresAt: bigint;
}

async function getUnit(id: Hex) {
  const u = (await read("getUnit", [id])) as ChainUnit;
  return {
    unitId: id,
    status: statuses[u.status],
    component: components[u.component],
    bloodGroup: bloodGroups[u.bloodGroup],
    holder: u.holder,
    recipient: u.status === 2 ? u.recipient : null,
    collectedAt: Number(u.collectedAt),
    expiresAt: Number(u.expiresAt),
  };
}

/** Current state of every unit named in these events, without duplicates. */
async function unitsFrom(logs: { args: unknown }[]) {
  const ids = [...new Set(logs.map((log) => (log.args as { unitId: Hex }).unitId))];
  return Promise.all(ids.map(getUnit));
}

const me = () => account.address.toLowerCase();

routes.get("/units/:id", async (req, res) => {
  const { id } = req.params;
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  const unit = await getUnit(id);
  if (unit.status === "None") {
    res.status(404).json({ error: "UnknownUnit" });
    return;
  }
  res.json(unit);
});

// A printable donation receipt whose QR code opens the unit in the citizen portal.
routes.get("/units/:id/donation-receipt", async (req, res) => {
  const { id } = req.params;
  if (!isUnitId(id)) return badRequest(res, "Invalid unit ID");
  const unit = await getUnit(id);
  if (unit.status === "None") {
    res.status(404).json({ error: "UnknownUnit" });
    return;
  }
  const institution = (await read("getInstitution", [account.address])) as { name: string };
  const html = await receiptHtml({
    institution: institution.name,
    unitId: id,
    component: unit.component,
    bloodGroup: unit.bloodGroup,
    collectedAt: unit.collectedAt,
    link: `${config.portalUrl}/#/unit/${id}`,
  });
  res.type("html").send(html);
});

// Deliveries addressed to this institution that still wait for a signature.
routes.get("/inbox", async (_req, res) => {
  const units = await unitsFrom(await events("Dispatched", { to: account.address }));
  res.json(units.filter((u) => u.status === "InTransit" && u.recipient?.toLowerCase() === me()));
});

// Units this institution holds and can use.
routes.get("/stock", async (_req, res) => {
  const [collected, received] = await Promise.all([
    events("Collected", { centre: account.address }),
    events("Received", { to: account.address }),
  ]);
  const units = await unitsFrom([...collected, ...received]);
  res.json(units.filter((u) => u.status === "Available" && u.holder.toLowerCase() === me()));
});

// The latest 50 entries of this institution's audit log.
routes.get("/actions", async (_req, res) => {
  res.json(await actions.find().sort({ createdAt: -1 }).limit(50).toArray());
});
