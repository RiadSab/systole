import { MongoClient, type ObjectId } from "mongodb";
import { config } from "./config.js";

export interface Staff {
  _id?: ObjectId;
  name: string;
  role: string;
  /** SHA-256 of the staff member's token; the token itself is never stored. */
  tokenHash: string;
}

/** Audit log: who asked for which step, and what happened on the chain. */
export interface Action {
  staffId: ObjectId;
  staffName: string;
  unitId: string;
  kind: string;
  status: "pending" | "confirmed" | "failed";
  txHash?: string;
  block?: number;
  error?: string;
  createdAt: Date;
}

/** Private link between a unit and a donor or patient reference. Never leaves this database. */
export interface PrivateRecord {
  unitId: string;
  kind: "donor" | "patient";
  ref: string;
  staffId: ObjectId;
  createdAt: Date;
}

const client = new MongoClient(config.mongoUrl);
const db = client.db(config.dbName);

export const staff = db.collection<Staff>("staff");
export const actions = db.collection<Action>("actions");
export const records = db.collection<PrivateRecord>("records");

export async function connectDb() {
  await client.connect();
  await staff.createIndex({ tokenHash: 1 }, { unique: true });
}

export async function closeDb() {
  await client.close();
}
