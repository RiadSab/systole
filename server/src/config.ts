import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Address, Hex } from "viem";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

/** Without CONTRACT_ADDRESS, use the contract the simulator last deployed. */
function contractAddress(): Address {
  if (process.env.CONTRACT_ADDRESS) return process.env.CONTRACT_ADDRESS as Address;
  const file = resolve(import.meta.dirname, "../../portal/public/deployment.json");
  return JSON.parse(readFileSync(file, "utf8")).address;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  rpcUrl: process.env.RPC_URL ?? "http://127.0.0.1:8545",
  privateKey: required("PRIVATE_KEY") as Hex,
  mongoUrl: process.env.MONGO_URL ?? "mongodb://127.0.0.1:27017",
  dbName: required("DB_NAME"),
  /** Where citizens open the portal; receipt QR codes link there. */
  portalUrl: process.env.PORTAL_URL ?? "http://localhost:5173",
  contractAddress: contractAddress(),
};
